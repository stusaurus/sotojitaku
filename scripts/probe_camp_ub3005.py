"""Read-only new model merchant evidence: UB-3005; not an audited product.
Manufacturer dimensions and weight are documented. Seasonal suitability and
recommendation scores are deliberately not assigned by this probe.
"""
import json
from datetime import datetime, timezone
from acquire import ROOT
from probe_camp_new_merchant import seller_data
from probe_camp_cooler_led import original_seller_browser_with_one_retry
from stage_camp_api_evidence import canonical_item_url, affiliate_destination, request_exact
from refresh_worker import identity_gate, parse_listing

MODEL = "UB-3005"
REFERENCE = 6380
URLS = (
    "https://item.rakuten.co.jp/kaola/4560464230536/",
    "https://item.rakuten.co.jp/barg-k/4560464230536/",
)
IDENTITY = {"category": "mat", "model": MODEL,
            "identityTerms": ["インフレーティングマット", MODEL]}
SUCCESS = "sales_evidence_ready_for_manual_model_audit"
SHARED = {"rate_limited", "worker_unavailable", "invalid_response"}

def api_failure_reasons(live, url, code, equipment):
    """Fixed diagnostic codes only. Never return untrusted raw API fields.
    Every original gate remains mandatory; multiple failures are visible.
    """
    price = live.get("price")
    minimum = live.get("purchasable_min_price")
    maximum = live.get("purchasable_max_price")
    checks = (
        ("untrusted_lookup_method", live.get("lookup_method") == "exact_item_code_only"),
        ("wrong_item_code", live.get("item_code") == code),
        ("wrong_item_url", canonical_item_url(live.get("item_url")) == url),
        ("affiliate_destination_mismatch", affiliate_destination(live.get("affiliate_url")) == url),
        ("wrong_model_or_accessory", identity_gate(live.get("name",""), IDENTITY, equipment)),
        ("availability_unverified", live.get("availability") == 1),
        ("tax_inclusion_unverified", live.get("tax_flag") == 0),
        ("postage_inclusion_unverified", live.get("postage_flag") == 0),
        ("price_unverified", type(price) is int and price >= REFERENCE * .35),
        ("purchasable_range_unverified", type(minimum) is int and type(maximum) is int),
        ("variable_purchasable_price", minimum == price and maximum == price),
        ("image_unverified", str(live.get("image","")).startswith("https://thumbnail.image.rakuten.co.jp/")),
    )
    return [reason for reason, passed in checks if not passed]


def probe(equipment, *, browse=None, fetch=None, observed=None):
    observed = observed or datetime.now(timezone.utc).isoformat()
    report = {"type": "research_only_new_model", "model": MODEL, "observedAt": observed,
              "maximumApiCalls": 2, "apiCalls": 0, "results": [], "verifiedForPublication": False}
    for url in URLS:
        row = {"url": url, "verifiedForPublication": False}
        report["results"].append(row)
        try:
            visited, html = (browse or original_seller_browser_with_one_retry)(url)
        except Exception:
            row["status"] = "seller_browser_failed"
            continue
        if canonical_item_url(visited) != url:
            row["status"] = "seller_redirect"
            continue
        info = seller_data(html)
        if not info or MODEL not in html:
            row["status"] = "seller_identity_insufficient"
            continue
        code = url.split("/")[3] + ":" + str(info["itemId"])
        report["apiCalls"] += 1
        try:
            live = request_exact({"itemUrl": url, "itemCode": code}, fetch=fetch)
        except Exception:
            row["status"] = "worker_unavailable"
            break
        if not isinstance(live, dict) or type(live.get("found")) is not bool and not live.get("error"):
            row["status"] = "invalid_response"
            break
        if live.get("error"):
            row["status"] = "rate_limited" if 429 in (live.get("worker_status"), live.get("upstream_status")) else "worker_unavailable"
            break
        if live.get("found") is not True:
            row["status"] = "exact_item_not_found"
            continue
        price = live.get("price")
        reasons = api_failure_reasons(live, url, code, equipment)
        if reasons:
            row["status"] = "api_evidence_insufficient"
            row["failureReasons"] = reasons
            continue
        try:
            parse_listing(html, MODEL, price, info["itemId"])
        except (ValueError, TypeError, KeyError):
            row["status"] = "fixed_sku_stock_or_price_unverified"
            continue
        row.update(status=SUCCESS, itemCode=code, price=price, image=live["image"],
                   affiliateUrl=live["affiliate_url"],
                   remainingChecks=["manufacturer seasonal suitability", "new-model recommendation scoring",
                                    "manual single-unit/new-condition review", "image rendering"])
        break
    return report

if __name__ == "__main__":
    gear=json.loads((ROOT/"data/equipment.json").read_text())
    report=probe(gear)
    dest=ROOT/"reports/camp-ub3005-sales-research.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(report,ensure_ascii=False,indent=2)+"\n")
    print("CAMP_UB3005_RESEARCH",json.dumps({"apiCalls":report["apiCalls"],
          "outcomes":[{"url":r["url"],"status":r["status"],"price":r.get("price"),"failureReasons":r.get("failureReasons",[])} for r in report["results"]],
          "verifiedForPublication":False},ensure_ascii=False))
