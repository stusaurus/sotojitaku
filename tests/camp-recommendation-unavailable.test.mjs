import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {unavailableProductCopy} from '../camp/recommendation-unavailable.js';
const now=Date.parse('2026-12-03T00:00:00Z');
const product=(age,category='tent')=>({category,verifiedAt:new Date(now-age*86400000).toISOString()});
test('expired category explicitly reports freshness, not purchase necessity',()=>{
 const copy=unavailableProductCopy([product(8),product(0,'chair')],'tent',now);
 assert.equal(copy.status,'stale');
 assert.match(copy.note,/購入が不要という診断ではありません/);
});
test('empty, mixed and exactly seven-day catalogs do not falsely claim all listings stale',()=>{
 for(const items of [[],[product(7)],[product(8),product(0)],[product(8,'chair')]]) {
   const copy=unavailableProductCopy(items,'tent',now);
   assert.equal(copy.status,'unavailable');
   assert.match(copy.note,/購入が不要という診断ではありません/);
 }
});
test('both CAMP renderers use the unavailable state and retain the gear route',()=>{
 for(const path of ['../app.js','../camp/app.js']){
  const code=readFileSync(new URL(path,import.meta.url),'utf8');
  assert.match(code,/unavailableProductCopy\(data\.products\.products,c\.id\)/);
  assert.doesNotMatch(code,/今は、無理に買わない方がいい。/);
  assert.match(code,/data-go="gear">準備方法を確認する/);
 }
});
