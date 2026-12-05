import test from "node:test";
import assert from "node:assert/strict";
import worker from "../scripts/cloudflare-preview-worker.mjs";
const secret="test-only-24-character-password";
const req=(path="/camp/",password=null,method="GET")=>new Request("https://test.pages.dev"+path,{method,headers:password===null?{}:{Authorization:"Basic "+btoa("preview:"+password)}});
function setup(password=secret){
 let calls=0;
 const env={PREVIEW_PASSWORD:password,ASSETS:{fetch:async r=>{calls++;assert.equal(r.headers.has("Authorization"),false);return new Response(r.method==="HEAD"?null:"asset",{headers:{"Cache-Control":"public, max-age=999"}})}}};
 return {env,calls:()=>calls};
}
test("missing and short secrets deny every path",async()=>{
 for(const password of ["","weak"]){
  const s=setup(password);
  for(const path of ["/","/camp/","/data/products.json","/assets/scene-0.webp"]) assert.equal((await worker.fetch(req(path,secret),s.env)).status,503);
  assert.equal(s.calls(),0);
 }
});
test("unauthenticated or invalid credentials cannot reach assets",async()=>{
 const s=setup();
 for(const path of ["/","/camp/","/camp/app.js","/data/products.json","/assets/scene-0.webp"]){
  for(const password of [null,"wrong"]){
   const r=await worker.fetch(req(path,password),s.env);
   assert.equal(r.status,401);
   assert.match(r.headers.get("WWW-Authenticate"),/^Basic/);
   assert.equal(r.headers.get("Cache-Control"),"private, no-store");
  }
 }
 assert.equal(s.calls(),0);
});
test("valid credentials authorize only the requested asset without forwarding credentials",async()=>{
 const s=setup();
 for(const method of ["GET","HEAD"]){
  const r=await worker.fetch(req("/camp/",secret,method),s.env);
  assert.equal(r.status,200);
  assert.equal(r.headers.get("Cache-Control"),"private, no-store");
  assert.match(r.headers.get("X-Robots-Tag"),/noindex/);
 }
 assert.equal(s.calls(),2);
});
test("unsupported methods, build internals and HTTP are denied",async()=>{
 const s=setup();
 assert.equal((await worker.fetch(req("/camp/",secret,"POST"),s.env)).status,405);
 for(const path of ["/_worker.js","/_routes.json","/_headers"])assert.equal((await worker.fetch(req(path,secret),s.env)).status,404);
 assert.equal((await worker.fetch(new Request("http://test.pages.dev/"),s.env)).status,403);
 assert.equal(s.calls(),0);
});
test("asset binding errors fail closed",async()=>{
 const r=await worker.fetch(req("/",secret),{PREVIEW_PASSWORD:secret,ASSETS:{fetch(){throw Error("test error")}}});
 assert.equal(r.status,503);
 assert.equal(await r.text(),"Preview temporarily unavailable.");
});
