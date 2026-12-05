import json, sys, unittest
from pathlib import Path
from urllib.parse import quote
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"scripts"))
import probe_camp_ub3005 as p

class TestUB3005(unittest.TestCase):
    def setUp(self):
        self.gear=json.loads((ROOT/"data/equipment.json").read_text())
        self.price=3900
    def browser(self,url):
        info={"itemId":12345,"sellType":"NORMAL","inventoryType":"single",
              "purchaseInfo":{"purchaseBySellType":{"purchaseCondition":"enabled","normalPurchase":{"price":{"minPrice":self.price}}},
                              "variantMappedInventories":[{"quantity":5}]}}
        return url, '"itemInfoSku":'+json.dumps(info)+' UB-3005'
    def live(self):
        url=p.URLS[0]
        return {"found":True,"lookup_method":"exact_item_code_only","item_code":"naturum:12345",
                "item_url":url,"affiliate_url":"https://hb.afl.rakuten.co.jp/hgc/test/?pc="+quote(url,safe=""),
                "name":"キャプテンスタッグ インフレーティングマット UB-3005","availability":1,
                "tax_flag":0,"postage_flag":0,"price":self.price,"purchasable_min_price":self.price,
                "purchasable_max_price":self.price,"image":"https://thumbnail.image.rakuten.co.jp/test.jpg"}
    def test_proof_still_research_only(self):
        r=p.probe(self.gear,browse=self.browser,fetch=lambda req:self.live())
        self.assertEqual(r["apiCalls"],1)
        self.assertEqual(r["results"][0]["status"],p.SUCCESS)
        self.assertFalse(r["results"][0]["verifiedForPublication"])
        self.assertTrue(r["results"][0]["remainingChecks"])
    def test_rate_limit_stops(self):
        r=p.probe(self.gear,browse=self.browser,fetch=lambda req:{"error":"worker_unavailable","upstream_status":429})
        self.assertEqual(r["apiCalls"],1)
        self.assertEqual(r["results"][0]["status"],"rate_limited")
    def test_reject_inexact_and_bound_calls(self):
        live=self.live();live["postage_flag"]=1
        r=p.probe(self.gear,browse=self.browser,fetch=lambda req:live)
        self.assertEqual(r["apiCalls"],2)
        self.assertTrue(all(x["status"]!="sales_evidence_ready_for_manual_model_audit" for x in r["results"]))
    def test_reasons_distinguish_shipping_and_identity(self):
        live=self.live()
        live["postage_flag"]=1
        self.assertEqual(p.api_failure_reasons(live,p.URLS[0],"naturum:12345",self.gear),
                         ["postage_inclusion_unverified"])
        live["name"]="収納袋 UB-3005"
        self.assertEqual(p.api_failure_reasons(live,p.URLS[0],"naturum:12345",self.gear),
                         ["wrong_model_or_accessory","postage_inclusion_unverified"])
        report=p.probe(self.gear,browse=self.browser,fetch=lambda req:live)
        self.assertEqual(report["results"][0]["failureReasons"],
                         ["wrong_model_or_accessory","postage_inclusion_unverified"])
    def test_each_mandatory_api_gate_retained(self):
        cases = [
            ("lookup_method","fuzzy","untrusted_lookup_method"),
            ("item_code","wrong:999","wrong_item_code"),
            ("item_url","https://example.com/","wrong_item_url"),
            ("affiliate_url","https://example.com/","affiliate_destination_mismatch"),
            ("name","収納袋 UB-3005","wrong_model_or_accessory"),
            ("availability",0,"availability_unverified"),
            ("tax_flag",1,"tax_inclusion_unverified"),
            ("postage_flag",1,"postage_inclusion_unverified"),
            ("price",100,"price_unverified"),
            ("purchasable_min_price",None,"purchasable_range_unverified"),
            ("purchasable_max_price",None,"purchasable_range_unverified"),
            ("purchasable_max_price",4100,"variable_purchasable_price"),
            ("image","https://example.com/a.jpg","image_unverified"),
        ]
        for field,value,reason in cases:
            with self.subTest(field=field):
                live=self.live()
                live[field]=value
                reasons=p.api_failure_reasons(live,p.URLS[0],"naturum:12345",self.gear)
                self.assertIn(reason,reasons)
        self.assertEqual(p.api_failure_reasons(self.live(),p.URLS[0],"naturum:12345",self.gear),[])
    def test_invalid_found_type_stops_shared_request(self):
        r=p.probe(self.gear,browse=self.browser,fetch=lambda req:{"found":1})
        self.assertEqual(r["apiCalls"],1)
        self.assertEqual(r["results"][0]["status"],"invalid_response")
    def test_redirect_spends_no_api(self):
        r=p.probe(self.gear,browse=lambda url:("https://example.com",""),fetch=lambda req:self.fail("unexpected API"))
        self.assertEqual(r["apiCalls"],0)
