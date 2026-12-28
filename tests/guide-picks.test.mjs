import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {CAMP_PICKS,campPicks,picksHtml} from '../guides/picks.js';
import {FISHING_PICKS,fishingPicks,shortName} from '../fishing/guides/picks.js';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const equipment=JSON.parse(read('data/equipment.json')),camp=JSON.parse(read('data/products.json')).products,fishing=JSON.parse(read('fishing/data/audited-products.json')).products;
const newest=list=>Math.max(...list.map(p=>Date.parse(p.verifiedAt)));
test('camp guide picks reuse the diagnosis gate and hide stale products',()=>{
 const now=newest(camp);
 for(const slug of Object.keys(CAMP_PICKS)){
  for(const p of campPicks(camp,equipment,slug,now)){assert.ok(now-Date.parse(p.verifiedAt)<=7*86400000);assert.ok(p.url.startsWith('https://hb.afl.rakuten.co.jp/'));}
  assert.deepEqual(campPicks(camp,equipment,slug,now+8*86400000),[]);
 }
 assert.equal(picksHtml(CAMP_PICKS.tent,[]),'');
});
// A fixed, in-memory tent: the live catalog may legitimately list no tent on a given day.
function tentFixture(now){
 const itemUrl='https://item.rakuten.co.jp/test-fixture/test-tent/',source='https://example.com/spec';
 return {category:'tent',itemCode:'test-fixture:1',family:'test-tent',name:'TEST テント',audited:true,bodyConfirmed:true,condition:'new',fixedVariant:true,available:true,quantityPerListing:1,priceAudit:true,referencePrice:30000,price:30000,
  spec:{capacity:4,weight:9000,packed_size:'70cm'},evidence:{listing:itemUrl,specification:source,fields:{capacity:source,weight:source,packed_size:source}},
  scores:{fit:.9,beginner:.9,comfort:.9,portability:.5,value:.8,trust:.9},itemUrl,affiliateUrl:'https://hb.afl.rakuten.co.jp/hgc/test/?pc='+encodeURIComponent(itemUrl),image:'https://thumbnail.image.rakuten.co.jp/test.jpg',verifiedAt:new Date(now-3600000).toISOString()};
}
test('unsuitable tents and unaudited products are never picked',()=>{
 const now=Date.parse('2026-12-28T00:00:00Z'),fresh=tentFixture(now),pick=p=>campPicks([p],equipment,'tent',now).length;
 assert.equal(pick(fresh),1);
 assert.equal(pick({...fresh,spec:{...fresh.spec,capacity:2}}),0);
 assert.equal(pick({...fresh,audited:false}),0);
 assert.equal(pick({...fresh,affiliateUrl:'https://example.com/'}),0);
 assert.equal(pick({...fresh,verifiedAt:new Date(now-8*86400000).toISOString()}),0);
});
test('fishing picks stay with the method, adult size and freshness',()=>{
 const now=newest(fishing);
 for(const slug of Object.keys(FISHING_PICKS)){
  const picks=fishingPicks(fishing,slug,now);
  assert.ok(picks.every(p=>p.category!=='life_jacket_child'));
  assert.deepEqual(fishingPicks(fishing,slug,now+8*86400000),[]);
 }
});
test('seller titles are cut between words',()=>{assert.equal(shortName('【PR】マルキュー　アミ姫 キララ'),'マルキュー アミ姫 キララ');const long='あいうえお '.repeat(12).trim();assert.ok(shortName(long).length<=45);assert.ok(long.startsWith(shortName(long)+' '));});
test('markup labels advertising, escapes text and names the price date',()=>{
 const html=picksHtml(CAMP_PICKS.tent,[{id:'a"b',category:'tent',label:'テント',name:'<b>x</b>',detail:'',price:1000,url:'https://hb.afl.rakuten.co.jp/hgc/x',image:'https://thumbnail.image.rakuten.co.jp/x',verifiedAt:'2026-12-27T00:00:00Z'}]);
 assert.match(html,/PR/);assert.match(html,/rel="sponsored nofollow noopener"/);assert.match(html,/12\/27確認の参考価格/);assert.ok(!html.includes('<b>x</b>'));
});
test('each guide has one hidden block and its module',()=>{
 for(const slug of Object.keys(CAMP_PICKS)){const p=read('guides/'+slug+'/index.html');assert.equal(p.split('data-guide-picks="'+slug+'"').length,2);assert.ok(p.includes('src="../picks.js"'));}
 for(const slug of Object.keys(FISHING_PICKS)){const p=read('fishing/guides/'+slug+'/index.html');assert.equal(p.split('data-fishing-picks="'+slug+'"').length,2);assert.ok(p.includes('src="../picks.js"'));}
});
