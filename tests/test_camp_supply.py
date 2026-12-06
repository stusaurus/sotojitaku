import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import camp_supply as s


class Supply(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026,12,6,tzinfo=timezone.utc)
        self.seed = s.read(s.RESEARCH/"models.json")
        self.gear = s.read(s.ROOT/"data/equipment.json")
        self.audits = s.read(s.ROOT/"data/audited-products.json")
        self.empty = {"products":[]}
        coverage = {"summary":[dict(category=c["id"],empty=1,single=0) for c in self.gear["categories"]]}
        self.queue = list(s.candidates(self.audits,self.empty,self.seed,coverage,self.gear,self.now))
        self.audit = self.queue[0][0]
        self.url = self.audit["itemUrl"]
        self.info = dict(title=self.audit["name"], manageNumber="30670", itemId=123,
            sellType="NORMAL",inventoryType="single",sku=[],shipping={"postageIncluded":True},
            media={"images":[{"location":"https://tshop.r10s.jp/sportsx/cabinet/m.jpg"}]},
            purchaseInfo={"purchaseBySellType":{"purchaseCondition":"enabled","normalPurchase":{"price":{"minPrice":11550}}},
                          "variantMappedInventories":[{"quantity":2}]})
        self.events = []
        self.photo = "https://thumbnail.image.rakuten.co.jp/@0_mall/sportsx/cabinet/m.jpg"
        self.live = dict(found=True,lookup_method="exact_item_code_only",item_url=self.url,
            affiliate_url="https://hb.afl.rakuten.co.jp/hgc/test/?pc="+quote(self.url,safe=""),
            item_code="sportsx:123",name=self.audit["name"],availability=1,tax_flag=0,postage_flag=0,
            price=11550,purchasable_min_price=11550,purchasable_max_price=11550,image=self.photo)
    def run_pass(self, **options):
        args = dict(fetch=lambda _:self.live,browse=lambda url:(url,'"itemInfoSku":'+json.dumps(self.info,ensure_ascii=False)),
                    load_image=lambda _:True,run_id="offline-test")
        return s.run(options.pop("queue",self.queue[:1]),self.audits,self.empty,self.gear,self.events,
                     self.now,lambda _:None,**{**args,**options})
    def test_stock_shipping_identity_and_image_fail_before_api(self):
        for edit in (lambda i:i.update(shipping={"postageIncluded":False}),lambda i:i.update(title="交換用 30670"),
                     lambda i:i["purchaseInfo"].update(variantMappedInventories=[]),lambda i:i.update(media={})):
            with self.subTest(edit=edit):
                self.setUp()
                edit(self.info)
                a,c,r=self.run_pass(fetch=lambda _:self.fail("unexpected external call"))
                self.assertEqual((r["exactCalls"],c["products"]),(0,[]))
                self.assertEqual(self.run_pass()[2]["sellerPages"],0)
    def test_only_complete_same_listing_can_stage_and_expiry_is_not_faked(self):
        a,c,r=self.run_pass()
        self.assertEqual(r["added"],["sportsx:123"])
        self.assertEqual(c["products"][0]["verifiedAt"],self.now.isoformat())
        self.assertEqual([e["status"] for e in self.events],["reserved","verified"])
        self.setUp()
        self.live["image"]=self.photo.replace("m.jpg","another.jpg")
        self.assertEqual(self.run_pass()[2]["added"],[])
    def test_image_cdn_redirect_must_preserve_shop_and_exact_asset(self):
        original="https://tshop.r10s.jp/sportsx/cabinet/m.jpg"
        self.assertTrue(s.same_image(original,original.replace("tshop.","shop.")))
        self.assertTrue(s.same_image(original,self.photo))
        for wrong in [self.photo.replace("sportsx","other"),self.photo.replace("m.jpg","other.jpg"),
                      self.photo.replace("thumbnail.image.rakuten.co.jp","example.com")]:
            self.assertFalse(s.same_image(original,wrong))
    def test_scheduled_renewal_requires_the_same_independently_proven_merchant(self):
        from refresh_verified_camp_alternates import supply_renewals, prioritize_recovery_targets
        from datetime import timedelta
        a,c,r = self.run_pass(run_id="1234")
        authorized = supply_renewals(a,self.events)
        self.assertIn(("mat","30670"),authorized)
        self.assertIn(("mat","30670"),prioritize_recovery_targets(c,self.now+timedelta(days=5),authorized))
        mismatch = [{**e,"itemCode":"another:123"} for e in self.events]
        self.assertNotIn(("mat","30670"),supply_renewals(a,mismatch))
    def test_shared_failures_and_interrupted_reservations_survive_runs(self):
        self.run_pass(fetch=lambda _:{"error":"down","worker_status":429})
        self.assertEqual(self.run_pass(queue=self.queue)[2]["stop"],"shared_cooldown")
        self.events[:] = [dict(at=self.now.isoformat(),url=str(i),model="x",status="reserved") for i in range(s.MAX_QUERIES)]
        self.assertEqual(self.run_pass(queue=self.queue)[2]["sellerPages"],0)
    def test_closed_models_and_unreviewed_sources_never_enter_queue(self):
        self.assertEqual({r[0]["category"] for r in self.queue},{c["id"] for c in self.gear["categories"]})
        self.assertEqual([r[0]["category"] for r in self.queue[:3]],list(s.FOCUS))
        self.assertFalse(any(r[0]["model"] in ("UB-3005","683040") for r in self.queue))
        self.assertEqual(self.run_pass(run_id=None)[2]["results"][0]["status"],"proof_ready")
        self.assertEqual(self.empty,{"products":[]})
