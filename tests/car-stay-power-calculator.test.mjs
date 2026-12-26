import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {estimateBlanketPower, POWER_EFFICIENCY_ESTIMATE} from "../car-stay/power-calculator.js";
import {evaluate} from "../car-stay/engine.js";
import {matchPowerProducts,shortProductName} from "../car-stay/power/products.js";

const read=(path)=>fs.readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("Wh formula is the same as the existing CAR STAY Builder",()=>{
  assert.equal(POWER_EFFICIENCY_ESTIMATE,0.8);
  assert.deepEqual(estimateBlanketPower({watts:50,hours:2,count:1}),{
    requiredWh:125,requiredOutputW:50,consumptionWh:100,estimatedEfficiency:0.8
  });
  const vehicle={vehicleId:"demo",geometry:{usableLengthMm:2200,usableWidthMm:1200},floorGrade:"flat"};
  const result=evaluate({
    people:[{type:"adult",height:171}],weather:{status:"known",minC:12,maxC:20},
    placeType:"rv_park",tripStyle:"sleep_only",gear:[],devices:["electric_blanket"],
    powerUse:{blanketW:50,hours:2},floorObservation:"flat",
    measurements:{lengthMm:2200,widthMm:1200},sleepEngineOn:false,openFlameInside:false
  },vehicle);
  assert.equal(result.power.requiredWh,125);
  assert.equal(result.power.requiredOutputW,50);
});

test("Multiple simultaneous blankets add both W output and Wh capacity requirements",()=>{
  const result=estimateBlanketPower({watts:50,hours:8,count:2});
  assert.equal(result.consumptionWh,800);
  assert.equal(result.requiredWh,1000);
  assert.equal(result.requiredOutputW,100);
  assert.equal(estimateBlanketPower({watts:50,hours:1,count:1}).requiredWh,63);
});

test("Unspecified or invalid device data never becomes a zero-capacity recommendation",()=>{
  for(const input of [
    {watts:0,hours:8,count:1},
    {watts:50,hours:0,count:1},
    {watts:50,hours:8,count:0},
    {watts:50,hours:8,count:1.5},
    {watts:-20,hours:8,count:1},
    {watts:Infinity,hours:8,count:1},
  ])assert.equal(estimateBlanketPower(input).requiredWh,null,JSON.stringify(input));
  assert.equal(estimateBlanketPower({watts:55,hours:0}).requiredOutputW,55);
});

test("Power landing page has one indexable canonical and a direct Builder handoff",()=>{
  const html=read("car-stay/power/index.html");
  const parent=read("car-stay/index.html");
  const hub=read("car-stay/car/index.html");
  const sitemap=read("sitemap.xml");
  const target="https://choice-kurashi.com/sotojitaku/car-stay/power/";
  assert.equal((html.match(/rel="canonical"/g)||[]).length,1);
  assert.ok(html.includes(`rel="canonical" href="${target}"`));
  assert.ok(sitemap.includes(`<loc>${target}</loc><lastmod>2026-12-26</lastmod>`));
  assert.ok(parent.includes('href="./power/"'));
  assert.ok(hub.includes('href="../power/"'));
  assert.ok(html.includes('href="../?from=power-calculator&amp;entry=blanket-power"'));
  assert.match(html,/name="description"/);
  assert.match(html,/BreadcrumbList/);
  assert.match(html,/WebApplication/);
  assert.match(html,/NITE/);
  assert.match(html,/www\.nite\.go\.jp/);
  assert.match(html,/www\.jackery\.jp/);
  assert.ok(!html.includes('href="https://hb.afl.rakuten.co.jp/'),"offers come only from the audited catalog, never the static page");
});

test("Power landing page keeps explicit safety caveats and actionable unknown state",()=>{
  const html=read("car-stay/power/index.html");
  const js=read("car-stay/power/app.js");
  assert.match(html,/就寝中はスイッチを切る/);
  assert.match(html,/定格出力/);
  assert.match(html,/計算上/);
  assert.match(js,/ownedWh===null\|\|ownedOutput===null/);
  assert.match(js,/SOTOJITAKU_ANALYTICS\?\.optedOut/);
  assert.match(js,/operator_test/);
  assert.ok(!js.includes("localStorage"),"no personal power inputs persisted");
});

const NOW=Date.parse("2026-12-26T00:00:00Z");
const station=(capacityWh,ratedOutputW,extra={})=>({
  productId:"p"+capacityWh,name:"【クーポン利用で9円 12/25まで】Maker 電源 "+capacityWh+"Wh リン酸鉄 長寿命",brand:"Maker",
  gapIds:["power_capacity"],fitStrategy:"power",price:capacityWh*100,
  itemUrl:"https://item.rakuten.co.jp/shop/"+capacityWh+"/",
  affiliateUrl:"https://hb.afl.rakuten.co.jp/hgc/x/?pc="+encodeURIComponent("https://item.rakuten.co.jp/shop/"+capacityWh+"/"),
  image:"https://thumbnail.image.rakuten.co.jp/x.jpg",verifiedAt:"2026-12-25T00:00:00Z",
  audit:{status:"verified_live"},powerSpec:{capacityWh,ratedOutputW},...extra
});

test("Answer table is the shared formula, rounded down to a half hour",()=>{
  const html=read("car-stay/power/index.html");
  const rows=[...html.matchAll(/<tr data-size="(\d+)">.*?data-hours="([\d.]+)".*?data-hours="([\d.]+)"/g)];
  assert.deepEqual(rows.map(r=>r[1]),["300","500","1000"]);
  for(const [,size,one,two] of rows){
    for(const [count,shown] of [[1,Number(one)],[2,Number(two)]]){
      assert.ok(estimateBlanketPower({watts:50,hours:shown,count}).requiredWh<=Number(size),size+" fits "+shown);
      assert.ok(estimateBlanketPower({watts:50,hours:shown+0.5,count}).requiredWh>Number(size),size+" is not understated");
    }
  }
  assert.ok(html.includes("寝る前の2時間なら、300Whで足ります"));
  assert.ok(html.indexOf('id="answer-heading"')<html.indexOf('id="calculator-heading"'));
});

test("Only audited stations meeting both Wh and W are offered, smallest first",()=>{
  const need={requiredWh:250,requiredOutputW:100};
  const list=[station(512,500),station(288,300),station(200,300),station(400,90),
    station(600,500,{verifiedAt:"2026-12-10T00:00:00Z"}),station(700,500,{audit:{status:"stale"}}),
    station(800,500,{affiliateUrl:"https://hb.afl.rakuten.co.jp/hgc/x/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Fother%2F1%2F"})];
  assert.deepEqual(matchPowerProducts(list,need,NOW).map(p=>p.productId),["p288","p512"]);
  assert.deepEqual(matchPowerProducts(list,{requiredWh:900,requiredOutputW:100},NOW),[]);
  assert.deepEqual(matchPowerProducts(list,{requiredWh:null,requiredOutputW:null},NOW),[]);
});

test("Expiring coupon claims in seller titles are not repeated",()=>{
  assert.equal(shortProductName("【クーポン利用で26392円 12/25 23:59まで】Jackery ポータブル電源 300 D 288Wh リン酸鉄 長寿命"),"Jackery ポータブル電源 300 D 288Wh");
  assert.equal(shortProductName("EcoFlow RIVER 3 Plus"),"EcoFlow RIVER 3 Plus");
});
