import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {chromium,webkit} from 'playwright';

const base=process.env.CAMP_BASE||'http://127.0.0.1:4173/';
const before=process.env.PLACEMENT_BASELINE;
const output=process.env.PROOF_DIR||'browser-proof/field-store';
const engines={chromium,webkit};
const published='https://stusaurus.github.io/sotojitaku/data/products.json';
const maxAge=7*86400000;
fs.mkdirSync(output,{recursive:true});
const catalog=await (await fetch(new URL('data/products.json',base))).json();

async function walk(browser,engine,width,revision){
 const baseline=revision==='before';
 const root=baseline?before:base;
 const height=width===320?700:width===390?844:900;
 const ctx=await browser.newContext({viewport:{width,height},hasTouch:width<500,locale:'ja-JP',timezoneId:'Asia/Tokyo',reducedMotion:'reduce'});
 const dir=path.join(output,engine,revision,String(width));
 fs.mkdirSync(dir,{recursive:true});
 try{
  await ctx.route(/google-analytics|googletagmanager|fonts\.(googleapis|gstatic)/,r=>r.abort());
  if(process.env.PHOTO_CACHE)await ctx.route('https://thumbnail.image.rakuten.co.jp/**',r=>{
   const file=path.join(process.env.PHOTO_CACHE,createHash('sha256').update(r.request().url()).digest('hex'));
   return fs.existsSync(file)?r.fulfill({path:file,contentType:'image/jpeg'}):r.fulfill({status:404});
  });
  const page=await ctx.newPage(),errors=[];
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(e.message));
  const first=selector=>page.locator(selector).first();
  const click=selector=>first(selector).click();
  const go=route=>click('#main [data-go="'+route+'"]');
  const events=name=>page.evaluate(n=>window.dataLayer.filter(x=>x[0]==='event'&&x[1]===n).map(x=>x[2]),name);
  const widthFits=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  async function capture(label){
   await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
   await page.waitForTimeout(150);
   assert(await widthFits(),'overflow at '+label);
   await page.screenshot({path:path.join(dir,label+'.jpg'),quality:90});
  }
  const result={engine,version:browser.version(),width,height,revision,started:new Date().toISOString(),checks:[]};
  await page.goto(new URL('camp/?test=1',root).href);
  await click('#main [data-start]');
  await click('[data-answer="couple"]');
  await click('[data-next]');await click('[data-next]');
  if(!baseline){
   await click('[data-scene-answer="autumn"]');
   assert.equal(await first('.sim-visual .world-frame').getAttribute('data-season'),'autumn');
  }
  await click('[data-answer="spring"]');await click('[data-next]');
  await capture('diagnosis');
  await click('[data-place-stay]');
  assert(await first('[data-scene-preview="night"]').isDisabled());
  await click('[data-answer="one_night"]');await click('[data-next]');
  if(!baseline){
   await click('[data-scene-answer="no_car"]');
   assert.match(await first('.sim-visual .world-pack').getAttribute('src'),/pack.webp/);
   await click('[data-answer="car"]');
  }
  await click('[data-next]');await click('[data-next]');await click('[data-next]');
  assert.equal((await events('journey_step_complete')).length,7);
  await go('owned');await capture('owned');
  await click('[data-owned="chair"]');await go('gear');
  assert.equal(await first('[data-status="chair"]').inputValue(),'owned');
  await first('[data-status="chair"]').selectOption('buy');await capture('gear');
  if(!baseline){
   await first('[data-status="tent"]').selectOption('rent');
   assert.equal(await page.locator('[data-product="tent"]').count(),0);
   await first('[data-status="tent"]').selectOption('buy');
   await click('[data-product="tent"]');await click('[data-shop-return]');
   assert.equal(await page.evaluate(()=>document.activeElement.dataset.product),'tent');
  }
  await go('cooking');await capture('cooking');
  await click('[data-meal="breakfast"]');await click('[data-recipe="hot_sandwich"]');await go('budget');
  assert.equal(await first('[data-status="hot_sandwich_maker"]').inputValue(),'buy');
  await go('cooking');await click('[data-recipe="hot_sandwich"]');await go('budget');await capture('budget');
  await first('[data-status="mat"]').selectOption('skip');
  assert(await first('[data-complete]').isDisabled());
  await first('[data-status="mat"]').selectOption('buy');await click('[data-complete]');
  await go('missing');await capture('missing');await click('[data-product="tent"]');
  result.checks.push('7-step diagnosis, ownership, recipe-to-gear, essential gear block/recovery, budget and completion');
  if(baseline){
   result.nativeOffers=await page.locator('[data-select-product]').count();
   await capture('original-catalog');
   // For the visual A/B only, put exactly the candidate's verified file under the old UI.
   await ctx.route('**/data/products.json',r=>r.fulfill({json:catalog}));
   await page.reload();
  }
  await first('[data-shop-category]').waitFor();
  const firstImage=first('.shop-photo img');
  assert(await firstImage.count(),'No current eligible tent. Refresh the real catalog before recording purchase proof.');
  await firstImage.evaluate(im=>im.decode());await capture('shop');
  const position=selector=>first(selector).evaluate(el=>Math.round(scrollY+el.getBoundingClientRect().top));
  const y=await position('[data-affiliate]');
  result.firstPriceY=await position('.shop-price');result.firstPurchaseY=y;
  result.purchaseVisible=await first('[data-affiliate]').evaluate(el=>{
   const b=el.getBoundingClientRect(),bottom=document.querySelector('#bottom-nav').getBoundingClientRect().top;
   return b.bottom<=bottom&&el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
  });
  result.photo=await firstImage.evaluate(im=>({width:im.naturalWidth,height:im.naturalHeight}));
  result.codes=await page.locator('[data-select-product]').evaluateAll(els=>els.map(e=>e.dataset.selectProduct));
  if(!baseline){
   assert(result.purchaseVisible,'First purchase action is below viewport at '+width);
   const offers=catalog.products.filter(p=>result.codes.includes(p.itemCode));
   const now=Date.now();
   for(const p of offers){
    assert(p.available&&p.audited&&p.bodyConfirmed&&p.priceAudit);
    const age=now-Date.parse(p.verifiedAt);assert(age>=0&&age<=maxAge);
    assert.equal(new URL(new URL(p.affiliateUrl).searchParams.get('pc')).pathname,new URL(p.itemUrl).pathname);
   }
   assert.equal(offers.length,result.codes.length);
   result.offers=offers.map(({name,itemCode,itemUrl,verifiedAt,price})=>({name,itemCode,itemUrl,verifiedAt,price}));
   assert.match(await first('.shop-heading').innerText(),/12:00/);
   await click('[data-shop-enlarge]');await first('.shop-viewer img').evaluate(im=>im.decode());
   await click('.shop-viewer button');assert.equal(await page.evaluate(()=>document.activeElement.hasAttribute('data-shop-enlarge')),true);
   await click('[data-shop-compare]');assert.equal(await page.locator('.shop-compare thead th').count(),result.codes.length);
   await first('.shop-compare').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(dir,'comparison.jpg'),quality:88});
   const views=(await events('product_view')).length;await click('[data-product-pref="comfort"]');
   assert.equal((await events('product_view')).length,views);
   await click('[data-select-product]');
   const selected=(await events('product_select')).at(-1);
   assert.equal(selected.planned_buy,1);
   async function checkAffiliate(selector,source){
    const link=first(selector);
    assert.equal(await link.getAttribute('data-affiliate'),selected.product_id);
    assert.equal(await link.getAttribute('target'),'_blank');
    assert.match(await link.getAttribute('rel'),/sponsored/);
    const expected=catalog.products.find(p=>p.itemCode===selected.product_id);
    assert.equal(await link.getAttribute('href'),expected.affiliateUrl);
    // Run the production click tracking locally, without sending affiliate or GA traffic.
    await page.evaluate(()=>document.addEventListener('click',function stop(e){
     if(e.target.closest('[data-affiliate]')){e.preventDefault();document.removeEventListener('click',stop,true);}
    },true));
    const count=(await events('affiliate_click')).length;await link.click();
    const tracked=await events('affiliate_click');assert.equal(tracked.length,count+1);assert.equal(tracked.at(-1).conversion_source,source);
   }
   await checkAffiliate('.shop-feature [data-affiliate]','camp_product_card');
   await go('shopping');await page.reload();await checkAffiliate('.shopping-item [data-affiliate]','camp_shopping_list');await capture('shopping');
   result.chosen=selected.product_id;
   await click('.shopping-item [data-product]');
   result.categories={};
   const selector=first('[data-shop-category]');
   for(const id of await selector.locator('option').evaluateAll(els=>els.map(e=>e.value))){
    await selector.selectOption(id);
    const count=await page.locator('[data-select-product]').count();
    assert.equal(await page.locator('[data-product-pref]').count()>0,count>1);
    assert.equal(await page.locator('[data-choice-single]').count(),Number(count===1));
    assert.equal(await page.locator('.shop-empty').count(),Number(count===0));
    assert.equal(await page.locator('[data-affiliate]').count(),count);
    assert(await widthFits(),'overflow at '+id);
    let missingPhotos=0;
    for(const im of await page.locator('.shop-photo img').all()){
     await im.locator('..').scrollIntoViewIfNeeded();
     await im.evaluate(el=>el.decode().catch(()=>{}));
     await page.waitForFunction(el=>(el.complete&&el.naturalWidth>0)||el.hidden,await im.elementHandle());
     if(await im.isHidden()){missingPhotos++;assert.match(await im.locator('..').innerText(),/読み込めません/);}
    }
    result.categories[id]={count,missingPhotos};
    if(['sleeping_bag','chair','fire_pit','mat'].includes(id))await capture(id);
   }
   const lastCategory=await selector.inputValue();
   await page.reload();assert.equal(await first('[data-shop-category]').inputValue(),lastCategory);
   await click('[data-shop-return]');assert.equal(new URL(page.url()).hash,'#shopping');
   result.checks.push('in-scene season/transport, gear-to-shop round trip, same code and safe seller destination, full photo/compare, preferences, save/restore, single GA event per affiliate action, category reload/return, all 10 categories and photo failure');
  }
  assert.deepEqual(errors,[]);result.ended=new Date().toISOString();
  fs.writeFileSync(path.join(dir,'result.json'),JSON.stringify(result,null,2)+'\n');
  return result;
 }finally{await ctx.close();}
}

// The clock stays real. Only these supplemental cases alter the input catalog or party size.
async function limits(browser){
 const ctx=await browser.newContext({viewport:{width:390,height:844},locale:'ja-JP',reducedMotion:'reduce'});
 try{
  await ctx.route(/google-analytics|googletagmanager|fonts\.(googleapis|gstatic)/,r=>r.abort());
  const page=await ctx.newPage();page.setDefaultTimeout(6500);
  const visit=hash=>page.goto(new URL('camp/?test=1#'+hash,base).href);
  const click=s=>page.locator(s).first().click();
  const freshCode=catalog.products.find(p=>p.category==='tent'&&Date.now()-Date.parse(p.verifiedAt)<=maxAge)?.itemCode;
  assert(freshCode,'A current catalog is required');
  const oldStamp=new Date(Date.now()-8*86400000).toISOString();
  const expired={...catalog,updatedAt:oldStamp,products:catalog.products.map(p=>({...p,verifiedAt:oldStamp}))};
  await ctx.route('**/data/products.json',r=>r.fulfill({json:expired}));
  await ctx.route(published,r=>r.fulfill({json:catalog}));
  await visit('products');await page.locator('[data-affiliate]').first().waitFor();
  await ctx.route(published,r=>r.abort());await page.reload();
  await page.locator('.shop-empty').waitFor();assert.equal(await page.locator('[data-affiliate],[data-select-product]').count(),0);
  await ctx.unroute('**/data/products.json');await page.reload();await page.locator('[data-affiliate]').first().waitFor();await visit('home');
  await click('#main [data-start]');await click('[data-answer="family"]');await click('[data-next]');await click('[data-step="adults"][data-delta="1"]');
  await visit('products');await page.locator('.shop-empty').waitFor();assert.equal(await page.locator('[data-affiliate]').count(),0);
  return ['expired preview recovers current official snapshot','expired snapshot + offline official source has zero purchase controls','five people have zero eligible offers'];
 }finally{await ctx.close();}
}

for(const engine of (process.env.ENGINES||'chromium,webkit').split(',')){
 const browser=await engines[engine].launch();
 try{
  const results=[];
  for(const width of (process.env.WIDTHS||'320,390,1440').split(',').map(Number)){
   const previous=before?await walk(browser,engine,width,'before'):null;
   const current=await walk(browser,engine,width,'after');
   if(previous){assert.deepEqual(previous.codes,current.codes);results.push(previous);}
   results.push(current);
   console.log(engine,width,current.codes.length,current.firstPurchaseY);
  }
  const supplemental=await limits(browser);
  fs.writeFileSync(path.join(output,engine+'.json'),JSON.stringify({results,supplemental},null,2)+'\n');
 }finally{await browser.close();}
}
