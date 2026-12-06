// Cloudflare Pages preview only. Never imported by the public website.
// Every asset, including JSON and images, requires the runtime secret.
const headers = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "script-src 'self' 'unsafe-inline'; connect-src 'self' https://stusaurus.github.io"
};
const reply = (body, status, extra = {}) => new Response(body, {
  status, headers: {...headers, "Content-Type": "text/plain; charset=utf-8", ...extra}
});
const challenge = () => reply("Authentication required.", 401, {
  "WWW-Authenticate": 'Basic realm="SOTOJITAKU private preview"'
});
async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}
async function matches(a,b) {
  const [x,y] = await Promise.all([digest(a),digest(b)]);
  let diff=0;
  for(let i=0;i<x.length;i++) diff |= x[i]^y[i];
  return diff===0;
}
export default {
  async fetch(request, env) {
    try {
      // No default credentials. Missing or weak secret must never serve assets.
      const secret = env.PREVIEW_PASSWORD;
      if(typeof secret!=="string" || !/^[!-~]{24,128}$/.test(secret)) {
        return reply("Preview not configured.",503);
      }
      if(new URL(request.url).protocol!=="https:") return reply("HTTPS required.",403);
      const auth=request.headers.get("Authorization")||"";
      const token=/^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(auth);
      if(!token || token[1].length>256) return challenge();
      let credentials;
      try { credentials=atob(token[1]); } catch { return challenge(); }
      if(!await matches(credentials,"preview:"+secret)) return challenge();
      if(!["GET","HEAD"].includes(request.method)) return reply("Method not allowed.",405,{Allow:"GET, HEAD"});
      const path=new URL(request.url).pathname;
      // Keep build internals unavailable even to signed-in visitors.
      if(/\/(?:_worker\.js|_routes\.json|_headers)(?:\/|$)/i.test(path)) return reply("Not found.",404);
      const assetHeaders=new Headers(request.headers);
      assetHeaders.delete("Authorization");
      assetHeaders.delete("Cookie");
      const upstream=await env.ASSETS.fetch(new Request(request,{headers:assetHeaders}));
      const result=new Response(upstream.body,upstream);
      for(const [key,value] of Object.entries(headers)) result.headers.set(key,value);
      result.headers.delete("Set-Cookie");
      return result;
    } catch {
      // No exception, secret, or upstream body in errors.
      return reply("Preview temporarily unavailable.",503);
    }
  }
};
