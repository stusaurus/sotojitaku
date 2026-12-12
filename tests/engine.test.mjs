import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {DEFAULT,plan,readiness,costs,adjust,budgetProposal,schedule,validateStored,gearDecision,purchaseDecisionSummary} from '../engine.js';
import {reject,recommend,safeUrl,defaultPreference} from '../products.js';
const data=Object.fromEntries(['questions','equipment','abilities','recipes','recommendation-rules'].map(k=>[k==='recommendation-rules'?'rules':k,JSON.parse(fs.readFileSync(new URL(`../data/${k}.json`,import.meta.url)))]));
const state=a=>({version:1,answers:{...structuredClone(DEFAULT),...a},gear:{},recipes:[]});
const A=()=>state({party_type:'couple',experiences:['bbq'],budget:'50000'});
const B=()=>state({party_type:'family',adults:2,children:2,season:'autumn',experiences:['bbq','bonfire','coffee'],budget:'100000'});
const C=()=>state({party_type:'solo',adults:1,season:'summer',stay:'daytrip',transport:'no_car',experiences:['easy'],budget:'30000'});
test('A: couple BBQ, overnight basics, no forced bonfire',()=>{const s=A();s.recipes=['bbq'];const p=plan(s,data);for(const id of ['tent','sleeping_bag','mat','led_lantern','headlight','cooler','fire_sheet'])assert(p.some(g=>g.id===id));assert(readiness(s,data).unlocked.includes('bbq'));assert(!readiness(s,data).unlocked.includes('bonfire'));assert(schedule(s,data).some(m=>m.title.includes('BBQ')));assert(!schedule(s,data).some(m=>m.title.includes('焚き火')));assert.equal(p.find(g=>g.id==='sleeping_bag').quantity,2);assert(costs(adjust(s,data),data).rent>0);});
test('B: family BBQ, bonfire and coffee remain unlocked',()=>{const s=B();s.recipes=['bbq'];const p=plan(s,data);assert.equal(p.find(g=>g.id==='chair').quantity,4);for(const id of ['heat_gloves','extinguish_water','fire_tongs','kettle'])assert(p.some(g=>g.id===id));const r=readiness(s,data);for(const id of ['bbq','bonfire','coffee','shelter','sleep','walk_night'])assert(r.unlocked.includes(id));assert(r.canComplete);assert(schedule(s,data).some(m=>m.title.includes('朝コーヒー')));});
test('C: daytrip solo no car no cooking: no tent sleeping cooking cooler forced',()=>{const s=C();s.recipes=['no_cook'];for(const id of ['tent','sleeping_bag','mat','burner','cooler','fire_pit'])assert(!plan(s,data).some(g=>g.id===id));assert(readiness(s,data).canComplete);assert(!schedule(s,data).some(m=>m.time.startsWith('翌')));});
test('D: owned tent excludes purchase cost, retains shelter ability',()=>{const s=B();s.answers.budget='50000';const before=costs(s,data).buy;s.gear.tent='owned';assert.equal(before-costs(s,data).buy,18000);assert(readiness(s,data).unlocked.includes('shelter'));assert(!plan(s,data).some(g=>g.id==='tent'&&g.status==='buy'));const a=adjust(s,data);assert.equal(a.gear.tent,'owned');assert(readiness(a,data).canComplete);});
test('safety core cannot be skipped into completion',()=>{const s=A();s.gear.mat='skip';assert(!readiness(s,data).canComplete);assert(!readiness(s,data).unlocked.includes('sleep'));});
test('bonfire blocked when supporting items deferred',()=>{const s=B();s.gear.heat_gloves='skip';assert(!readiness(s,data).unlocked.includes('bonfire'));assert(!schedule(s,data).some(m=>m.title.includes('焚き火')));});
test('recipe adds cooking vessels, fuel and refrigerated food',()=>{const s=C();s.recipes=['pancake'];s.answers.stay='one_night';for(const id of ['burner','frying_pan','cooler','fuel'])assert(plan(s,data).some(g=>g.id===id));});
test('valid storage survives; corrupted answers rejected',()=>{const s=B();s.gear.tent='owned';assert.deepEqual(validateStored(structuredClone(s),data),s);assert.equal(validateStored({...s,answers:{...s.answers,adults:-1}},data),null);assert.equal(validateStored({...s,version:9},data),null);});
const now=Date.now();const product=(category='tent')=>{const c=data.equipment.categories.find(x=>x.id===category);return {category,name:c.include_any[0]+' 初心者 本体',itemCode:'test:1',family:'test-one',audited:true,bodyConfirmed:true,condition:'new',fixedVariant:true,available:true,quantityPerListing:1,itemUrl:'https://item.rakuten.co.jp/test/1/',affiliateUrl:'https://hb.afl.rakuten.co.jp/hgc/test/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Ftest%2F1%2F',image:'https://thumbnail.image.rakuten.co.jp/test.jpg',verifiedAt:new Date(now).toISOString(),price:20000,referencePrice:25000,priceAudit:true,childStable:true,spec:{capacity:4,weight:2000,packed_size:'40 x 20 cm',comfort_temperature:0,table_size:'100 x 60',table_capacity:4,heat_source:'direct_flame',capacity_l:40,fuel_type:'CB',ignition_type:'piezo'},scores:{fit:.9,beginner:.8,comfort:.8,portability:.8,value:.8,trust:.8},evidence:{listing:'https://item.rakuten.co.jp/test/1/',specification:'https://manufacturer.example/spec',fields:Object.fromEntries(c.required_fields.map(f=>[f,'documented in audit']))}};};
test('valid audited four person tent passes then two person rejects',()=>{const p=product();assert.equal(reject(p,'tent',B().answers,data.equipment,now),null);p.spec.capacity=2;assert.equal(reject(p,'tent',B().answers,data.equipment,now),'capacity');});
for(const [label,id,modify,reason] of [['unknown sleeping temperature','sleeping_bag',p=>delete p.spec.comfort_temperature,'missing_critical_field'],['electric hot sandwich','hot_sandwich_maker',p=>p.spec.heat_source='electric','heat_source'],['accessory fire pit','fire_pit',p=>p.name='焚き火台 収納ケース','excluded'],['lantern stand only','led_lantern',p=>p.name='LEDランタン スタンド','excluded'],['variable price','tent',p=>p.fixedVariant=false,'listing_conditions'],['rental','tent',p=>p.name+=' レンタル','excluded'],['unknown category','wrong',()=>{},'unknown_category']])test(label,()=>{const p=product(id==='wrong'?'tent':id);modify(p);assert.equal(reject(p,id,B().answers,data.equipment,now),reason);});
test('old listings fail closed and extreme low price not ranked',()=>{const p=product();p.verifiedAt=new Date(now-8*86400000).toISOString();assert.equal(reject(p,'tent',B().answers,data.equipment,now),'stale');p.verifiedAt=new Date(now).toISOString();p.price=50;assert.equal(reject(p,'tent',B().answers,data.equipment,now),'price_audit');});
test('zero products has zero recommendations; no invented cards',()=>assert.deepEqual(recommend([],'tent',B().answers,data.equipment,data.rules,now),[]));
test('same URL tracking and same family deduplicated, max three products',()=>{const p=product();const arr=Array.from({length:6},(_,i)=>({...p,itemCode:'test:'+i,itemUrl:`https://item.rakuten.co.jp/test/${i}/`,affiliateUrl:`https://hb.afl.rakuten.co.jp/hgc/x/?pc=${encodeURIComponent('https://item.rakuten.co.jp/test/'+i+'/')}`,family:'family-'+Math.floor(i/2)}));const r=recommend(arr,'tent',B().answers,data.equipment,data.rules,now);assert.equal(r.length,3);assert.equal(new Set(r.map(p=>p.family)).size,3);assert.equal(recommend([p,{...p,affiliateUrl:p.affiliateUrl+'&x=2'}],'tent',B().answers,data.equipment,data.rules,now).length,1);});
test('no car rejects heavyweight even cheap',()=>{const p=product();p.spec.weight=15000;assert.equal(reject(p,'tent',C().answers,data.equipment,now),'portability');});
test('malicious external affiliate destination rejected',()=>assert(!safeUrl('https://hb.afl.rakuten.co.jp/hgc/x/?pc=https://example.com','affiliate')));
test('wrong affiliate item is rejected even on Rakuten',()=>{const p=product();p.affiliateUrl='https://hb.afl.rakuten.co.jp/hgc/x/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Ftest%2Fother%2F';assert.equal(reject(p,'tent',A().answers,data.equipment,now),'wrong_affiliate_destination');});
test('deferred recipe equipment produces a simple alternative meal',()=>{const s=A();s.recipes=['bbq'];s.gear.fire_pit='skip';assert(!schedule(s,data).some(m=>m.title.includes('BBQ')));assert(schedule(s,data).some(m=>m.title==='気楽なごはんの時間'));});
test('live audited catalog has safe exact links and each listing fits a compatible baseline profile',()=>{const catalog=JSON.parse(fs.readFileSync(new URL('../data/products.json',import.meta.url)));for(const p of catalog.products){const season=p.category==='sleeping_bag'&&Number(p.spec?.comfort_temperature)>5?'summer':'spring';const solo=state({party_type:'solo',adults:1,children:0,season,stay:'one_night',transport:'car',experiences:['relax'],budget:'comfort'}).answers;assert.equal(reject(p,p.category,solo,data.equipment,now),null,`${p.category}:${p.model}`);assert.equal(new URL(new URL(p.affiliateUrl).searchParams.get('pc')).pathname,new URL(p.itemUrl).pathname);}});

test('D baseline owned tent stays within 50k by renting family chairs',()=>{const s=state({party_type:'family',adults:2,children:2,season:'autumn',budget:'50000',experiences:['relax']});s.gear.tent='owned';s.recipes=['no_cook'];const a=adjust(s,data);assert.equal(a.gear.tent,'owned');assert.equal(a.gear.chair,'rent');assert(costs(a,data).total<=50000);assert(readiness(a,data).canComplete);});

test('preference inference prioritizes transport and explicit comfort',()=>{assert.equal(defaultPreference('tent',C().answers),'compact');const a=B().answers;a.budget='comfort';assert.equal(defaultPreference('tent',a),'comfort');});
test('personalized recommendation can change top pick and calculates quantity total',()=>{const base=product('sleeping_bag');const comfy={...structuredClone(base),itemCode:'test:comfort',itemUrl:'https://item.rakuten.co.jp/test/comfort/',affiliateUrl:'https://hb.afl.rakuten.co.jp/hgc/x/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Ftest%2Fcomfort%2F',family:'comfort-family',price:9000,referencePrice:10000,scores:{fit:.92,beginner:.8,comfort:.99,portability:.35,value:.45,trust:.9}};const value={...structuredClone(base),itemCode:'test:value',itemUrl:'https://item.rakuten.co.jp/test/value/',affiliateUrl:'https://hb.afl.rakuten.co.jp/hgc/x/?pc=https%3A%2F%2Fitem.rakuten.co.jp%2Ftest%2Fvalue%2F',family:'value-family',price:4500,referencePrice:10000,scores:{fit:.9,beginner:.85,comfort:.6,portability:.7,value:.99,trust:.9}};const a=A().answers;const comfort=recommend([comfy,value],'sleeping_bag',a,data.equipment,data.rules,{preference:'comfort',quantity:2,targetBudget:0},now);const cheap=recommend([comfy,value],'sleeping_bag',a,data.equipment,data.rules,{preference:'value',quantity:2,targetBudget:10000},now);assert.equal(comfort[0].itemCode,'test:comfort');assert.equal(cheap[0].itemCode,'test:value');assert.equal(cheap[0].totalPrice,9000);});

test('real catalog covers core profiles and preference choices',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/products.json',import.meta.url)));
  const profiles=[
    ['solo-car',{...structuredClone(DEFAULT),party_type:'solo',adults:1,children:0,season:'spring',stay:'one_night',transport:'car',experiences:['easy'],budget:'50000'}],
    ['solo-no-car',{...structuredClone(DEFAULT),party_type:'solo',adults:1,children:0,season:'spring',stay:'one_night',transport:'no_car',experiences:['easy'],budget:'50000'}],
    ['family-four',{...structuredClone(DEFAULT),party_type:'family',adults:2,children:2,season:'autumn',stay:'one_night',transport:'car',experiences:['bbq','bonfire','coffee'],budget:'100000'}]
  ];
  const preferences=['easy','comfort','compact','value'];
  for(const [profile,answers] of profiles){
    const quantity=Number(answers.adults)+Number(answers.children);
    for(const category of data.equipment.categories.map(x=>x.id)){
      for(const preference of preferences){
        const picks=recommend(catalog.products,category,answers,data.equipment,data.rules,{preference,quantity,targetBudget:50000},Date.now());
        assert.ok(picks.length>0,profile+':'+category+':'+preference);
        assert.equal(picks[0].badge,'あなたなら、まずこれ');
        assert.ok(picks[0].matchReasons.length>=2);
      }
    }
  }
});

test('family tent preference choices produce distinct top picks',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/products.json',import.meta.url)));
  const answers={...structuredClone(DEFAULT),party_type:'family',adults:2,children:2,season:'autumn',stay:'one_night',transport:'car',experiences:['bbq','bonfire','coffee'],budget:'100000'};
  const expected={easy:'2000036439',comfort:'2000039087',compact:'2185614',value:'2000038429'};
  const tops={};
  for(const preference of Object.keys(expected)){
    const picks=recommend(catalog.products,'tent',answers,data.equipment,data.rules,{preference,quantity:1,targetBudget:25000},Date.now());
    assert.ok(picks.length>0,'tent:'+preference);
    tops[preference]=picks[0].model;
    assert.equal(tops[preference],expected[preference],preference);
  }
  assert.equal(new Set(Object.values(tops)).size,4);
});

test('family gear has multiple genuinely eligible purchase choices',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/products.json',import.meta.url)));
  const answers={...structuredClone(DEFAULT),party_type:'family',adults:2,children:2,season:'autumn',stay:'one_night',transport:'car',experiences:['bbq','bonfire','coffee'],budget:'100000'};
  for(const category of ['tent','table','cooler','fire_pit']){
    const picks=recommend(catalog.products,category,answers,data.equipment,data.rules,{preference:'comfort',quantity:category==='tent'?1:4,targetBudget:50000},Date.now());
    assert.ok(picks.length>=2,category+': needs at least two eligible family choices');
  }
  const firePicks=recommend(catalog.products,'fire_pit',answers,data.equipment,data.rules,{preference:'comfort',quantity:1,targetBudget:25000},Date.now());
  assert.ok(!firePicks.some(p=>p.model==='ST-033R'),'2-3 person fire pit must not be offered to family of four');
});


test('all CAMP categories keep meaningful preference diversity',()=>{
  const catalog=JSON.parse(fs.readFileSync(new URL('../data/products.json',import.meta.url)));
  const base={...structuredClone(DEFAULT),party_type:'couple',adults:2,children:0,season:'spring',stay:'one_night',transport:'car',experiences:['easy'],budget:'50000'};
  const family={...structuredClone(DEFAULT),party_type:'family',adults:2,children:2,season:'autumn',stay:'one_night',transport:'car',experiences:['bbq','bonfire','coffee'],budget:'100000'};
  for(const category of data.equipment.categories.map(x=>x.id)){
    const answers=category==='tent'?family:base;
    const quantity=category==='tent'?1:2;
    const targetBudget=category==='tent'?25000:20000;
    const tops=['easy','comfort','compact','value'].map(preference=>{
      const picks=recommend(catalog.products,category,answers,data.equipment,data.rules,{preference,quantity,targetBudget},Date.now());
      assert.ok(picks.length>0,category+':'+preference);
      return picks[0].model;
    });
    assert.ok(new Set(tops).size>=2,category+': preference buttons must materially change the top recommendation');
  }
});

test('CAMP: owned essentials are not rebought but suitability is explicitly unconfirmed',()=>{
  const s=B();s.gear.tent='owned';s.gear.sleeping_bag='owned';
  const before=readiness(s,data);
  const summary=purchaseDecisionSummary(s,data);
  const tent=summary.rows.find(g=>g.id==='tent');
  const bags=summary.rows.find(g=>g.id==='sleeping_bag');
  assert.equal(tent.decision.kind,'no_purchase');
  assert.match(tent.decision.detail,/定員/);
  assert.match(bags.decision.detail,/最低気温/);
  assert.equal(summary.counts.owned,2);
  assert.equal(summary.notBuying,2);
  assert.deepEqual(readiness(s,data),before); // advisory only, no readiness changes
});

test('CAMP: rental is never described as booked or confirmed savings',()=>{
  const s=A();s.gear.tent='rent';
  const selected=plan(s,data).find(g=>g.id==='tent');
  const d=gearDecision(selected);
  assert.equal(d.kind,'rent');
  assert.match(d.title,/未予約/);
  assert.match(d.detail,/計画用/);
  assert.match(d.detail,/貸出可否/);
  assert(!/実際に節約できる/.test(d.detail));
  assert.equal(purchaseDecisionSummary(s,data).counts.rent,1);
});

test('CAMP: skipping a core requirement is not mislabeled as safe no-buy',()=>{
  const s=A();s.gear.tent='skip';s.gear.first_aid='skip';
  const summary=purchaseDecisionSummary(s,data);
  assert.equal(summary.rows.find(g=>g.id==='tent').decision.kind,'blocked');
  assert(!readiness(s,data).canComplete);
  assert.equal(summary.rows.find(g=>g.id==='first_aid').decision.kind,'defer');
  assert.equal(summary.counts.blocked,1);
  assert.equal(summary.counts.optionalDeferred,1);
  assert.equal(summary.notBuying,1);
});

test('CAMP: rent suggestion remains optional and does not auto-change gear status',()=>{
  const s=A();
  const item=plan(s,data).find(g=>g.id==='tent');
  const before=structuredClone(s);
  const d=gearDecision(item);
  assert.equal(d.kind,'buy');
  assert.match(d.title,/レンタルも検討可能/);
  assert.match(d.detail,/実際の貸出価格・在庫は未確認/);
  assert.deepEqual(s,before);
});

test('CAMP: unknown stock/gear cannot be declared interchangeable or safe',()=>{
  const s=A();
  s.answers.experiences=['coffee'];
  s.gear.burner='owned';
  s.gear.fuel='owned';
  const summary=purchaseDecisionSummary(s,data);
  const burner=summary.rows.find(g=>g.id==='burner');
  const fuel=summary.rows.find(g=>g.id==='fuel');
  assert.equal(burner.decision.kind,'no_purchase');
  assert.match(burner.decision.detail,/指定/);
  assert.match(fuel.decision.detail,/代用品・異なる規格の接続はしない/);
  assert(!burner.decision.detail.includes('適合確認済み'));
});

test('CAMP page displays decision explanations and avoids unsupported savings totals',()=>{
  const app=fs.readFileSync(new URL('../camp/app.js',import.meta.url),'utf8');
  assert.match(app,/purchaseInsightStrip\(\)/);
  assert.match(app,/gearDecision\(g\)\.title/);
  assert.match(app,/gearDecision\(g\)\.detail/);
  assert.match(app,/節約額や安全・適合を確認した結果ではありません/);
  assert.match(app,/summary\.counts\.blocked/);
});

test('explicit zero allocation is over budget, while absent or null allocation stays open',()=>{
 const p=product(),a=B().answers;
 for(const [targetBudget,expected] of [[0,'over'],[undefined,'open'],[null,'open'],[-1,'open'],[20000,'within']]){
  const [r]=recommend([p],'tent',a,data.equipment,data.rules,{targetBudget,quantity:1},now);
  assert.equal(r.budgetStatus,expected);
  if(expected==='over')assert.ok(r.matchReasons.includes('必要条件を優先して予算超過を表示'));
 }
});
test('shared units use identical total in budget reason and displayed total',()=>{
 const p=product();p.spec.persons_per_unit=4;
 const [r]=recommend([p],'tent',B().answers,data.equipment,data.rules,{quantity:4,targetBudget:20000},now);
 assert.equal(r.units,1);assert.equal(r.totalPrice,20000);assert.equal(r.budgetStatus,'within');
 assert.ok(r.matchReasons.includes('この道具の予算目安内'));
});
test('lower-price alternative uses verified required total, excludes unsafe and stale offers',()=>{
 const offer=(id,price,comfort,value)=>{const p=product();p.itemCode='test:'+id;p.family=id;p.itemUrl='https://item.rakuten.co.jp/test/'+id+'/';p.affiliateUrl='https://hb.afl.rakuten.co.jp/hgc/x/?pc='+encodeURIComponent(p.itemUrl);p.evidence.listing=p.itemUrl;p.price=price;p.referencePrice=price;p.scores={fit:.9,beginner:.8,comfort,portability:.8,value,trust:.8};return p;};
 const top=offer('top',20000,1,.8),cheap=offer('cheap',9000,.1,.1),value=offer('value',15000,.2,1),unsafe=offer('unsafe',1000,1,1),stale=offer('stale',2000,1,1);
 unsafe.spec.capacity=1;stale.verifiedAt=new Date(now-8*86400000).toISOString();
 const r=recommend([top,cheap,value,unsafe,stale],'tent',B().answers,data.equipment,data.rules,{quantity:1,preference:'comfort',targetBudget:10000},now);
 assert.equal(r[0].itemCode,top.itemCode);assert.equal(r[0].budgetStatus,'over');
 assert.equal(r[1].itemCode,cheap.itemCode);assert.equal(r[1].budgetStatus,'within');assert.equal(r[1].badge,'価格を抑えるなら');
 assert.ok(r.every(p=>!['unsafe','stale'].includes(p.family)));assert.equal(new Set(r.map(p=>p.family)).size,r.length);
 const picks=recommend([cheap,value],'tent',B().answers,data.equipment,data.rules,{quantity:1,preference:'balanced',targetBudget:9000},now);
 assert.ok(picks.slice(1).every(p=>p.badge!=='価格を抑えるなら'||p.totalPrice<picks[0].totalPrice));
});

test('budget proposal previews purchase-to-rental changes without mutating state or skipping gear',()=>{
 const s=A();s.recipes=['bbq'];const before=structuredClone(s);
 const p=budgetProposal(s,data);
 assert.deepEqual(s,before);assert.ok(p.changed.length>0);
 assert.ok(p.changed.every(g=>g.savings>0&&g.buy>g.rent&&g.rent>0));
 assert.equal(p.savings,p.changed.reduce((sum,g)=>sum+g.savings,0));
 assert.equal(p.after.total,p.before.total-p.savings);
 const a=adjust(s,data);assert.deepEqual(costs(a,data),p.after);
 assert.deepEqual(readiness(a,data),readiness(s,data));assert.ok(!Object.values(a.gear).includes('skip'));
});
test('impossible budget retains necessary gear and reports remaining shortfall',()=>{
 const s=B();s.answers.budget='0';s.gear.tent='owned';s.selectedProducts={chair:'selected-chair'};
 const p=budgetProposal(s,data),a=adjust(s,data);
 assert.ok(p.remaining>0);assert.equal(p.remaining,p.after.total);
 assert.equal(a.gear.tent,'owned');assert.equal(plan(a,data).find(g=>g.id==='chair').status,'buy');
 assert.equal(plan(a,data).find(g=>g.id==='first_aid').status,'buy');
 assert.ok(!Object.values(a.gear).includes('skip'));
 assert.deepEqual(readiness(a,data),readiness(s,data));
});
test('unlimited and already affordable plans have no rental changes',()=>{
 for(const budget of ['comfort','999999']){
  const s=A();s.answers.budget=budget;const p=budgetProposal(s,data);
  assert.deepEqual(p.changed,[]);assert.equal(p.savings,0);assert.equal(p.remaining,0);
  assert.deepEqual(adjust(s,data),s);
 }
});
test('budget renderers present a proposal before applying it',()=>{
 for(const path of ['../app.js','../camp/app.js']){
 const code=fs.readFileSync(new URL(path,import.meta.url),'utf8');
 assert.match(code,/budgetProposal\(state,data\)/);assert.match(code,/このレンタル案を適用する/);
 assert.match(code,/適用するまでは現在の計画は変わりません/);
 assert.match(code,/必要装備は自動で削りません/);
 }
});
