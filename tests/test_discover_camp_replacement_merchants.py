import copy
import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import discover_camp_replacement_merchants as d

class BoundedMerchantDiscovery(unittest.TestCase):
    def setUp(self):
        rows = json.loads((ROOT / "data/audited-products.json").read_text())["products"]
        self.audit = next(p for p in rows if p["model"] == "2185614")
        self.audits = {"products": [self.audit]}
        self.catalog = {"products": []}
        self.gear = json.loads((ROOT / "data/equipment.json").read_text())
        self.now = datetime(2026, 12, 3, tzinfo=timezone.utc)

    def hit(self, url, title=None):
        return {"shipping_match_name": title or self.audit["name"],
                "shipping_included_url": "https://hb.afl.rakuten.co.jp/hgc/x/?pc=" + quote(url, safe="")}

    def test_bounded_deduplicated_seller_title_gate_and_read_only(self):
        before = copy.deepcopy((self.audits, self.catalog))
        a = "https://item.rakuten.co.jp/example/a/"
        b = "https://item.rakuten.co.jp/example/b/"
        c = "https://item.rakuten.co.jp/example/c/"
        hits = [self.hit(self.audit["itemUrl"]), self.hit(a, "収納ケース"),
                self.hit(a), self.hit(a), self.hit(b), self.hit(c)]
        calls = []
        def probe(audit, url, gear, **kwargs):
            calls.append(url)
            return {"status": "exact_api_evidence_insufficient", "officialApiAttempted": True,
                    "apiStatus": "exact_item_not_found"}
        r = d.discover(self.audits, self.catalog, self.gear, observed=self.now,
                       search=lambda model: {"products": hits}, probe=probe)
        self.assertEqual(calls, [a, b])
        self.assertEqual(r["searches"] + r["exactApiCalls"], 3)
        self.assertFalse(r["verifiedForPublication"])
        self.assertEqual((self.audits, self.catalog), before)

    def test_worker_limit_stops_before_seller(self):
        r = d.discover(self.audits, self.catalog, self.gear, observed=self.now,
                       search=lambda model: {"error": "worker_unavailable", "upstream_status": 429},
                       probe=lambda *a, **k: self.fail("must not probe"))
        self.assertEqual(r["status"], "rate_limited")
        self.assertEqual(r["sellerCandidates"], 0)

    def test_exact_limit_stops_second_probe_and_success_requires_review(self):
        hits = [self.hit("https://item.rakuten.co.jp/example/a/"),
                self.hit("https://item.rakuten.co.jp/example/b/")]
        for status, api, expected in [
            ("exact_api_evidence_insufficient", "rate_limited", "rate_limited"),
            (d.SUCCESS, "api_confirmed_seller_variant_audit_required", "manual_new_merchant_audit_required")]:
            with self.subTest(status=status):
                r = d.discover(self.audits, self.catalog, self.gear, observed=self.now,
                    search=lambda model: {"products": hits},
                    probe=lambda *a, **k: {"status": status, "apiStatus": api,
                                           "officialApiAttempted": True})
                self.assertEqual(r["status"], expected)
                self.assertEqual(r["sellerCandidates"], 1)
                self.assertFalse(r["results"][0]["verifiedForPublication"])

    def test_fresh_target_does_not_trigger_search(self):
        self.catalog["products"] = [{"category": "tent", "model": "2185614",
                                      "verifiedAt": self.now.isoformat()}]
        r = d.discover(self.audits, self.catalog, self.gear, observed=self.now,
                       search=lambda model: self.fail("fresh target"))
        self.assertEqual(r["searches"], 0)

    def test_explicit_target_is_allowlisted_missing_and_audited(self):
        for target, expected in [
            (("mat", "1124667"), "requested_target_not_missing_or_audited"),
            (("tent", "2185614"), "no_new_exact_model_seller")]:
            r = d.discover(self.audits, self.catalog, self.gear, observed=self.now,
                           target=target, search=lambda model: {"products": []})
            self.assertEqual(r["status"], expected)
        with self.assertRaisesRegex(ValueError, "unknown_research_target"):
            d.discover(self.audits, self.catalog, self.gear, observed=self.now,
                       target=("mat", "unknown"), search=lambda model: self.fail("unknown target"))

if __name__ == "__main__":
    unittest.main()
