"""Run one bounded seller-first CAMP supply pass; stage independently verified files."""
import argparse
import fcntl
import io
import json
import math
import os
import re
import subprocess
import tempfile
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

from acquire import ROOT
from probe_camp_new_merchant import seller_data
from refresh_verified_camp_offer import parse_time, refresh_snapshot, valid_existing
from refresh_worker import identity_gate, parse_listing
from stage_camp_api_evidence import MAX_QUERIES, SHARED_FAILURE_STATUSES, canonical_item_url, request_exact, validate_candidate

RESEARCH = ROOT / "research/camp-supply"
PREFLIGHT_VERSION = 2
SELLER_LIMIT = 3
FOCUS = ("mat", "fire_pit", "cooler")
TTL = timedelta(days=7)


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def save(path, doc):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as out:
        json.dump(doc, out, ensure_ascii=False, indent=2, allow_nan=False)
        out.write("\n")
    os.replace(out.name, path)


def normalize(text):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", text)).casefold()


def seller_page(url):
    with urlopen(url, timeout=20) as response:
        raw = response.read(3_000_001)
        if len(raw) > 3_000_000:
            raise ValueError("oversized_seller_page")
        charset = re.search(br"""charset\s*=\s*["']?([\w-]+)""", raw[:10000], re.I)
        encoding = charset[1].decode() if charset else "utf-8"
        return response.geturl(), raw.decode(encoding, errors="replace")


def image_path(url, shop):
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.username or parts.password or parts.port:
        return None
    prefixes = {"tshop.r10s.jp": "/" + shop + "/", "shop.r10s.jp": "/" + shop + "/", "image.rakuten.co.jp": "/" + shop + "/",
                "thumbnail.image.rakuten.co.jp": "/@0_mall/" + shop + "/"}
    prefix = prefixes.get(parts.netloc)
    if prefix and parts.path.startswith(prefix):
        relative = parts.path[len(prefix):]
        if relative.startswith(("cabinet/", "gold/")) and ".." not in relative:
            return relative
    return None


def same_image(source, destination):
    parts = urlsplit(source)
    segments = parts.path.strip("/").split("/")
    if len(segments) < 2:
        return False
    shop = segments[1] if segments[0] == "@0_mall" else segments[0]
    expected = image_path(source, shop)
    return bool(expected and image_path(destination, shop) == expected)


def image_loads(url):
    from PIL import Image
    with urlopen(url, timeout=15) as response:
        if not same_image(url, response.geturl()):
            return False
        raw = response.read(5_000_001)
    if len(raw) > 5_000_000:
        return False
    with Image.open(io.BytesIO(raw)) as img:
        if min(img.size) < 40 or max(img.size) > 6000:
            return False
        img.load()
        return True


def preflight(audit, url, equipment, browse, load_image):
    if url != canonical_item_url(url):
        raise ValueError("invalid_seller_url")
    try:
        visited, html = browse(url)
    except Exception:
        raise ValueError("seller_page_unavailable") from None
    if canonical_item_url(visited) != url:
        raise ValueError("seller_redirect")
    info = seller_data(html)
    if not info or info.get("manageNumber", "").lower() != url.split("/")[4].lower():
        raise ValueError("seller_item_identity_unknown")
    name = re.sub("<[^>]*>", " ", info.get("title", ""))
    if (not identity_gate(name, audit, equipment) or normalize(audit["model"]) not in normalize(name)
            or not all(normalize(t) in normalize(name) for t in audit.get("identityTerms", []))
            or re.search(r"セット|[2-9２-９]個組|本体なし|パーツのみ", name)):
        raise ValueError("body_or_model_unverified")
    if info.get("shipping", {}).get("postageIncluded") is not True:
        raise ValueError("postage_inclusion_unverified")
    price = info.get("purchaseInfo", {}).get("purchaseBySellType", {}).get("normalPurchase", {}).get("price", {}).get("minPrice")
    if type(price) not in (int, float) or not math.isfinite(price) or price <= 0 or int(price) != price:
        raise ValueError("seller_price_unknown")
    parse_listing(html, audit["model"], int(price), info["itemId"])
    shop = url.split("/")[3]
    media = info.get("media", {}).get("images") or []
    first = media[0].get("location", "") if media else ""
    path = image_path(first, shop)
    try:
        decoded = bool(path and load_image(first))
    except (OSError, ValueError, TimeoutError):
        raise ValueError("seller_image_unavailable") from None
    if not decoded:
        raise ValueError("seller_image_unverified")
    return {**audit, "itemUrl":url, "itemCode":f'{shop}:{info["itemId"]}'}, int(price), path, html


def matching_api_image(url, shop, expected, load_image):
    try:
        return image_path(url, shop) == expected and load_image(url)
    except (OSError, ValueError, TimeoutError):
        return False


def candidates(audits, catalog, seeds, coverage, equipment, now):
    active = {(p["category"], p["model"]) for p in catalog["products"] if valid_existing(p, now)}
    blocked = {normalize(m) for m in seeds["closedModels"]}
    rank = {d["category"]: d for d in coverage["summary"]}
    ordered = sorted(rank, key=lambda c: (FOCUS.index(c) if c in FOCUS else len(FOCUS),
                                           -rank[c]["empty"], -rank[c]["single"], c))
    pools = {c: [] for c in ordered}
    for seed in seeds["models"]:
        category = seed["category"]
        if (category, seed["model"]) in active or normalize(seed["model"]) in blocked:
            continue
        required = next(c["required_fields"] for c in equipment["categories"] if c["id"] == category)
        for listing in seed["listings"]:
            if listing["reviewed"] is not True or not all(seed.get("spec", {}).get(k) for k in required):
                continue
            if category == "fire_pit" and not seed["spec"].get("capacity"):
                continue
            audit = {k:seed[k] for k in ("category","brand","model","family","name","referencePrice","spec","specSummary","identityTerms","traits","scores")}
            url = listing["url"]
            audit.update(query=seed["model"], itemUrl=url, evidence={"listing":url, "specification":seed["source"],
                         "fields":{k:seed["source"] for k in required}}, condition="new", quantityPerListing=1)
            pools[category].append((audit, True))
    for audit in audits["products"]:
        c = audit["category"]
        if (c not in pools or (c, audit["model"]) in active or normalize(audit["model"]) in blocked
                or not all(audit.get(k) is True for k in ("audited","bodyConfirmed","priceAudit","fixedVariant","available"))
                or audit.get("condition") != "new" or audit.get("quantityPerListing") != 1):
            continue
        if c in FOCUS and ((c == "mat" and audit["spec"]["weight"] > 1500) or
                           (c == "fire_pit" and audit["spec"].get("capacity", 0) < 4) or
                           (c == "cooler" and audit["spec"]["capacity_l"] < 24)):
            continue
        pools[c].append((audit, False))
    # Rank research leads by uncovered price/weight bands; list price is only a
    # planning estimate. Eligibility and payable price still require live proof.
    for category, entries in pools.items():
        rows = [r for r in coverage.get("rows", []) if r["category"] == category]
        def opportunity(entry):
            audit, reviewed_seed = entry
            weight = audit["spec"].get("weight")
            wbin = sum(weight > edge for edge in coverage["weightPerUnitGramsUpperBounds"]) if weight else -1
            score = 0
            for row in rows:
                units = math.ceil(row["quantity"] / max(1, audit["spec"].get("persons_per_unit", 1)))
                pbin = sum(audit["referencePrice"] * units > edge for edge in coverage["priceTotalYenUpperBounds"])
                score += int(row["price"][pbin] == 0) + int(wbin >= 0 and row["weight"][wbin] == 0)
            return (not reviewed_seed, -score)
        if rows:
            entries.sort(key=opportunity)
    # One seller per category on each pass before considering alternates.
    for i in range(max(map(len, pools.values()), default=0)):
        for c in ordered:
            if (rank[c]["empty"] or rank[c]["single"]) and i < len(pools[c]):
                yield pools[c][i]


def cooldown(status):
    if status in SHARED_FAILURE_STATUSES or status in {"seller_page_unavailable","seller_image_unverified","seller_image_unavailable","reserved"}:
        return timedelta(days=1)
    if status in {"unavailable","inventory_unknown","verified","proof_ready"}:
        return TTL
    return timedelta(days=30)


def run(queue, audits, catalog, equipment, events, now, persist, *, fetch=request_exact,
        browse=seller_page, load_image=image_loads, run_id=None):
    recent = [e for e in events if now - parse_time(e["at"]) < timedelta(days=1)]
    remaining = MAX_QUERIES - sum(e["status"] == "reserved" for e in recent)
    summary = {"sellerPages":0,"exactCalls":0,"results":[],"added":[]}
    if any(e["status"] in SHARED_FAILURE_STATUSES for e in recent):
        summary["stop"] = "shared_cooldown"
        return audits, catalog, summary
    last = {(e["model"],e["url"]):e for e in events}
    proven = set()
    for audit, new in queue:
        if (audit["category"], audit["model"]) in proven:
            continue
        if remaining <= 0 or summary["sellerPages"] >= SELLER_LIMIT:
            break
        key = (audit["model"],audit["itemUrl"])
        old = last.get(key)
        fixed_image_check = old and old["status"] == "seller_image_unverified" and old.get("preflightVersion", 1) < 2
        if old and not fixed_image_check and now - parse_time(old["at"]) < cooldown(old["status"]):
            continue
        base = {"preflightVersion":PREFLIGHT_VERSION,"at":now.isoformat(),"category":audit["category"],"model":key[0],"url":key[1]}
        def record(status, **proof):
            event = {**base,"status":status,**proof}
            events.append(event)
            last[key] = event
            persist(events)
        summary["sellerPages"] += 1
        try:
            candidate, price, photo, html = preflight(audit, key[1], equipment, browse, load_image)
            if not new and candidate["itemCode"] != audit["itemCode"]:
                raise ValueError("changed_item_code_needs_manual_audit")
            # These listing flags derive from the exact seller preflight and reviewed body.
            candidate.update(audited=True, bodyConfirmed=True, priceAudit=True, fixedVariant=True, available=True)
            record("reserved")
            remaining -= 1
            summary["exactCalls"] += 1
            try:
                live = fetch(candidate)
            except Exception:
                live = {"error":"worker_unavailable"}
            status = validate_candidate(candidate, live, equipment, now.isoformat())["status"]
            if status == "api_confirmed_seller_variant_audit_required":
                if live["price"] != price:
                    status = "price_mismatch"
                elif not matching_api_image(live["image"], key[1].split("/")[3], photo, load_image):
                    status = "api_image_unverified"
                elif run_id is None:
                    status = "proof_ready"
                else:
                    # Reuse the complete existing renewal gate with this run's two independent responses.
                    proposed = {**audits, "products":[candidate] + [a for a in audits["products"] if
                        (a["category"],a["model"]) != (candidate["category"],candidate["model"])]}
                    revised, snapshot, outcome = refresh_snapshot(proposed,catalog,equipment, now=now,
                        run_id=run_id,target_category=candidate["category"],target_model=candidate["model"],
                        api_fetch=lambda _:live,browser_get=lambda _:(key[1],html))
                    if outcome["result"] == "renewed":
                        audits, catalog = revised, snapshot
                        summary["added"].append(candidate["itemCode"])
                        status = "verified"
                    else:
                        status = outcome["sellerStatus"]
        except (ValueError,TypeError,KeyError,AttributeError,IndexError,OSError) as err:
            known = {"invalid_seller_url","seller_page_unavailable","seller_redirect","seller_item_identity_unknown",
                     "body_or_model_unverified","postage_inclusion_unverified","seller_price_unknown",
                     "wrong_listing","unavailable","price_mismatch","inventory_unknown","variable_listing",
                     "selectable_listing","unknown_model","variant_unknown","model_missing","seller_image_unverified",
                     "changed_item_code_needs_manual_audit","seller_image_unavailable"}
            status = str(err) if str(err) in known else "unreadable_evidence"
        if status in {"verified", "proof_ready"}:
            proven.add((audit["category"], audit["model"]))
        record(status, **({"itemCode":candidate["itemCode"], "run":run_id} if status == "verified" else {}))
        summary["results"].append({**base,"status":status})
        if status in SHARED_FAILURE_STATUSES:
            summary["stop"] = status
            break
    return audits, catalog, summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT/"reports/camp-supply")
    args = parser.parse_args()
    dest = args.output
    dest.mkdir(parents=True, exist_ok=True)
    with (dest/".lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        coverage = dest/"coverage.json"
        subprocess.run(["node",str(ROOT/"scripts/report_camp_supply.mjs"),str(coverage)],check=True)
        audits, catalog, equipment = (read(ROOT/"data"/name) for name in ("audited-products.json","products.json","equipment.json"))
        history = dest/"history.json"
        saved = read(RESEARCH/"history.json") + (read(history) if history.exists() else [])
        events = sorted({(r["at"],r["model"],r["url"],r["status"]): r for r in saved}.values(),
                        key=lambda r:parse_time(r["at"]))
        now = datetime.now(timezone.utc)
        queue = candidates(audits,catalog,read(RESEARCH/"models.json"),read(coverage),equipment,now)
        run_id = os.getenv("GITHUB_RUN_ID") if os.getenv("GITHUB_ACTIONS") == "true" else None
        revised, snapshot, report = run(queue,audits,catalog,equipment,events,now,
            lambda rows:save(history,rows),run_id=run_id)
        save(history, events)
        save(dest/"result.json", {**report,"at":now.isoformat(),"runId":run_id,"preflightVersion":PREFLIGHT_VERSION})
        if report["added"]:
            save(dest/"audited-products.json",revised)
            save(dest/"products.json",snapshot)
        else:
            for filename in ("audited-products.json","products.json"):
                (dest/filename).unlink(missing_ok=True)
        print(json.dumps(report,ensure_ascii=False))


if __name__ == "__main__":
    main()
