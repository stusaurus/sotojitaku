"""Bounded, read-only discovery of replacement merchants for known CAMP models.

One model search, at most two independent new-merchant probes. A search hit
is never a product. Never mutate audited-products.json or products.json.
"""
from __future__ import annotations
import json
import argparse
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone

from acquire import ROOT
from refresh_worker import WORKER, HEADERS, identity_gate
from stage_camp_api_evidence import affiliate_destination, SHARED_FAILURE_STATUSES
from refresh_verified_camp_offer import valid_existing
from probe_camp_new_merchant import probe_one, SUCCESS

TARGETS = (
    ("tent", "2185614"),
    ("tent", "2000038429"),
    ("mat", "1124667"),
    ("cooler", "2244060"),
    ("cooler", "2238145"),
    ("cooler", "2000037321"),
)
MAX_SEARCHES = 1
MAX_PROBES = 2
MAX_WORKER_CALLS = 3

def search_once(model):
    req = urllib.request.Request(WORKER + "?" + urllib.parse.urlencode(
        {"q": model, "hits": 20}), headers=HEADERS)
    try:
        with urllib.request.urlopen(req, timeout=30) as response:
            return json.loads(response.read(1_000_000).decode("utf-8"))
    except urllib.error.HTTPError as err:
        return {"error": "rate_limited" if err.code == 429 else "worker_unavailable"}
    except (urllib.error.URLError, TimeoutError, ValueError, UnicodeError):
        return {"error": "worker_unavailable"}

def discover(audits, catalog, equipment, *, observed=None, search=None, probe=None, target=None):
    now = observed or datetime.now(timezone.utc)
    if now.tzinfo is None:
        raise ValueError("observed_time_must_be_aware")
    now = now.astimezone(timezone.utc)
    active = {(p.get("category"), p.get("model")) for p in catalog.get("products", [])
              if valid_existing(p, now)}
    by_key = {(p.get("category"), p.get("model")): p for p in audits.get("products", [])}
    missing = [key for key in TARGETS if key not in active and key in by_key]
    report = {"schemaVersion": 1, "type": "research_only_not_for_publication",
              "observedAt": now.isoformat(), "maximumWorkerCalls": MAX_WORKER_CALLS,
              "searches": 0, "exactApiCalls": 0, "sellerCandidates": 0, "results": [],
              "verifiedForPublication": False, "status": "no_missing_target"}
    if target is not None and target not in TARGETS:
        raise ValueError("unknown_research_target")
    if target is not None and target not in missing:
        report["status"] = "requested_target_not_missing_or_audited"
        return report
    if not missing:
        return report
    key = target or missing[now.date().toordinal() % len(missing)]
    audit = by_key[key]
    report["target"] = {"category": key[0], "model": key[1]}
    if not all(audit.get(k) is True for k in
               ("audited", "bodyConfirmed", "fixedVariant", "available", "priceAudit")):
        report["status"] = "historical_audit_incomplete"
        return report
    report["searches"] = 1
    try:
        payload = (search or search_once)(key[1])
    except Exception:
        report["status"] = "worker_unavailable"
        return report
    if not isinstance(payload, dict) or not isinstance(payload.get("products"), list):
        error = payload.get("error") if isinstance(payload, dict) else None
        report["status"] = ("rate_limited" if error == "rate_limited" or
                            isinstance(payload, dict) and 429 in
                            (payload.get("worker_status"), payload.get("upstream_status"))
                            else "worker_unavailable" if error else "invalid_response")
        return report
    if payload.get("error"):
        report["status"] = "rate_limited" if payload.get("error") == "rate_limited" or 429 in (
            payload.get("worker_status"), payload.get("upstream_status")) else "worker_unavailable"
        return report
    urls = []
    for hit in payload["products"][:20]:
        if not isinstance(hit, dict):
            continue
        # Only the actual seller title counts, never the parent product's name.
        if not identity_gate(hit.get("shipping_match_name", ""), audit, equipment):
            continue
        url = affiliate_destination(hit.get("shipping_included_url"))
        if not url or url == audit.get("itemUrl") or url in urls:
            continue
        urls.append(url)
    report["status"] = "no_new_exact_model_seller"
    for url in urls[:MAX_PROBES]:
        report["sellerCandidates"] += 1
        row = (probe or probe_one)(audit, url, equipment, observed=now.isoformat())
        report["exactApiCalls"] += int(row.get("officialApiAttempted", False))
        # Store research evidence only; no fabricated listing flags or dates.
        report["results"].append({**row, "verifiedForPublication": False})
        report["status"] = "candidate_proof_insufficient"
        if row.get("apiStatus") in SHARED_FAILURE_STATUSES or row.get("status") == "official_api_unavailable":
            report["status"] = row.get("apiStatus") or "worker_unavailable"
            break
        if row.get("status") == SUCCESS:
            report["status"] = "manual_new_merchant_audit_required"
            break
    return report

if __name__ == "__main__":
    audits = json.loads((ROOT / "data/audited-products.json").read_text())
    catalog = json.loads((ROOT / "data/products.json").read_text())
    gear = json.loads((ROOT / "data/equipment.json").read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", choices=[model for _, model in TARGETS])
    args = parser.parse_args()
    target = next((key for key in TARGETS if key[1] == args.model), None)
    result = discover(audits, catalog, gear, target=target)
    dest = ROOT / "reports/camp-bounded-merchant-discovery.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print("CAMP_BOUNDED_MERCHANT_DISCOVERY", result["status"],
          "searches", result["searches"], "exact", result["exactApiCalls"])
