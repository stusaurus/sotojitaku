import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {chromium,webkit} from 'playwright';

const out=process.env.PROOF_DIR||'browser-proof/shop';
fs.mkdirSync(out,{recursive:true});
const records=[];
const replay=new Date('2026-11-19T12:00:00Z');
const bases={before:process.env.PLACEMENT_BASELINE,after:process.env.CAMP_BASE||'http://localhost:4173/'};
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  for(const width of [390,1440]){
   for(const [revision,base] of Object.entries(bases)){
    if(!base)continue;
    const context=await browser.newContext({viewport:{width,height:width===390?844:900},hasTouch:width===390,locale:'ja-JP',reducedMotion:'reduce'});
    try{
     await context.route(/googletagmanager|google-analytics|fonts.googleapis|fonts.gstatic/,r=>r.abort());
     if(process.env.PHOTO_CACHE)await context.route('https://thumbnail.image.rakuten.co.jp/**',r=>{
      const key=createHash('sha256').update(r.request().url()).digest('hex');
      const cached=path.join(process.env.PHOTO_CACHE,key);
      return fs.existsSync(cached)?r.fulfill({path:cached,contentType:'image/jpeg'}):r.fulfill({status:404});
     });
     const page=await context.newPage(), errors=[];
     page.setDefaultTimeout(7000);
     page.on('pageerror',e=>errors.push(e.message));
     const visit=hash=>page.goto(new URL('camp/?test=1#'+hash,base).href);
     const click=selector=>page.locator(selector).first().click();
     const events=name=>page.evaluate(n=>window.dataLayer.filter(x=>x[0]==='event'&&x[1]===n).map(x=>x[2]),name);
     await page.clock.setFixedTime(replay);
     await visit('home');
     await click('#main [data-start]');
     assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('/shop.css'))),false);
     for(let step=0;step<7;step++)await click('[data-next]');
     for(const stage of ['owned','gear','cooking','budget'])await click('#main [data-go="'+stage+'"]');
     await click('[data-complete]');
     await click('#main [data-go="missing"]');
     await click('[data-product="tent"]');
     const photos=page.locator(revision==='after'?'.shop-photo img':'.product-card img');
     const count=await photos.count();
     assert(count>=2);
     const photoY=Math.round((await photos.first().boundingBox()).y);
     await photos.first().scrollIntoViewIfNeeded();
     await photos.first().evaluate(img=>img.decode());
     const photoWidth=await photos.first().evaluate(img=>img.naturalWidth);
     const capture=async(label)=>{
      await page.waitForTimeout(150);
      await page.screenshot({path:path.join(out,engine.name()+'-'+width+'-'+revision+'-'+label+'.png')});
     };
     await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
     await capture('entry');
     await photos.first().evaluate(el=>el.scrollIntoView({block:'start',behavior:'instant'}));
     await capture('product');
     const baselineIds=await page.locator('[data-select-product]').evaluateAll(els=>els.map(x=>x.dataset.selectProduct));
     let categoryChecks={};
     if(revision==='after'){
      assert(photoWidth>=500);
      assert(await page.locator('.shop-heading').innerText().then(t=>t.includes('12:00')));
      await click('[data-shop-enlarge]');
      assert(await page.locator('.shop-viewer').isVisible());
      await page.locator('.shop-viewer img').evaluate(e=>e.decode());
      await click('.shop-viewer button');
      assert.equal(await page.locator('.shop-viewer').isVisible(),false);
      assert.equal(await page.evaluate(()=>document.activeElement.hasAttribute('data-shop-enlarge')),true);
      await click('[data-shop-compare]');
      assert.equal(await page.locator('.shop-compare thead th').count(),count);
      await capture('compare');
      await click('.shop-compare summary');
      const prefViews=(await events('product_view')).length;
      await click('[data-product-pref="comfort"]');
      const preferred=page.locator('[data-product-pref="comfort"]');
      assert.equal(await preferred.getAttribute('aria-pressed'),'true');
      assert.equal((await events('product_view')).length,prefViews);
      assert.equal((await events('product_preference')).length,1);
      const selection=page.locator('[data-select-product]').first(),code=await selection.getAttribute('data-select-product');
      await selection.click();
      assert.equal((await events('product_select')).at(-1).product_id,code);
      assert.equal(await selection.getAttribute('aria-pressed'),'true');
      // Exercise the live click handlers while suppressing the external navigation.
      await page.evaluate(()=>document.addEventListener('click',e=>{if(e.target.closest('[data-affiliate]'))e.preventDefault();},true));
      await click('[data-affiliate]');
      assert.equal((await events('affiliate_click')).at(-1).conversion_source,'camp_product_card');
      await click('.shop-item [data-go="shopping"]');
      assert.equal(await page.locator('.shopping-item [data-affiliate]').first().getAttribute('data-affiliate'),code);
      await click('.shopping-item [data-affiliate]');
      assert.equal((await events('affiliate_click')).at(-1).conversion_source,'camp_shopping_list');
      await page.reload();
      assert.equal(await page.locator('.shopping-item [data-affiliate]').first().getAttribute('data-affiliate'),code);
      await click('.shopping-item [data-product]');
      for(const id of await page.locator('[data-shop-category] option').evaluateAll(els=>els.map(e=>e.value))){
       if(id!=='tent')await page.locator('[data-shop-category]').selectOption(id);
       const n=await page.locator('[data-select-product]').count();
       assert.equal(await page.locator('[data-product-pref]').count()>0,n>1);
       assert.equal(await page.locator('[data-choice-single]').count(),Number(n===1));
       assert.equal(await page.locator('.shop-empty').count(),Number(n===0));
       assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
       for(const img of await page.locator('.shop-photo img').all()){
        await img.locator('..').scrollIntoViewIfNeeded();
        await img.evaluate(e=>e.decode().catch(()=>{}));
        if(await img.isHidden())assert.match(await img.locator('..').innerText(),/読み込めません/);
        else assert(await img.evaluate(e=>e.naturalWidth>0));
       }
       categoryChecks[id]=n;
      }
      await page.clock.setFixedTime(new Date('2026-12-04T00:00:00+09:00'));
      await page.locator('[data-shop-category]').selectOption('tent');
      assert.equal(await page.locator('.shop-empty').count(),1);
      assert.equal(await page.locator('[data-affiliate],[data-select-product]').count(),0);
      await capture('empty');
      await click('.shop-nav [data-go="store"]');
      await page.locator('.shop-departments img').first().evaluate(e=>e.decode());
      await capture('store');
      await click('[data-dept="relax"]');
      assert.equal(await page.locator('[data-shop-category]').inputValue(),'chair');
     }
     assert.deepEqual(errors,[]);
     records.push({engine:engine.name(),version:browser.version(),width,revision,count,photoY,photoWidth,baselineIds,categoryChecks});
     console.log(engine.name(),width,revision,photoY,photoWidth);
    }finally{await context.close();}
   }
  }
 }finally{await browser.close();}
}
for(const r of records.filter(r=>r.revision==='after')){
 const before=records.find(x=>x.engine===r.engine&&x.width===r.width&&x.revision==='before');
 if(before)assert.deepEqual(r.baselineIds,before.baselineIds);
}
fs.writeFileSync(path.join(out,'shop.json'),JSON.stringify(records,null,2)+'\n');
