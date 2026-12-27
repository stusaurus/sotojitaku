import {productEligible} from "../engine.js";
import {mountPicks} from "../../guides/picks.js";

const TIERS=["low","balanced","long_term"];
/** Adult gear only: child life jackets depend on weight, so they stay in the diagnosis. */
export const FISHING_PICKS={
  sabiki:{title:"手ぶらから始めるなら、竿のセット・エサ・ライフジャケット",lead:"竿とリールに仕掛けまで入ったセットなら、足す物はマキエと安全用品が中心です。",
    items:[["sabiki","rod_reel","竿・リール・仕掛けのセット"],["sabiki","bait","チューブ型のマキエ"],["sabiki","life_jacket_adult","大人用ライフジャケット"]],
    caution:"子ども用のライフジャケットは体重で選ぶ必要があるため、ここには出していません。診断から選んでください。"},
  "choi-nage":{title:"竿が使えるなら、仕掛けとエサから",lead:"手持ちの竿で軽いオモリを投げられるか確認したうえで、足りない物だけをそろえます。",
    items:[["choi_nage","rig","投げ釣りの仕掛け"],["choi_nage","bait","虫を使わない人工エサ"],["choi_nage","life_jacket_adult","大人用ライフジャケット"]],
    caution:"竿とリールは別に必要です。子ども用のライフジャケットは体重に合わせ、診断から選んでください。"},
  beginner:{title:"最初の1回は、サビキのセットとライフジャケット",lead:"竿・リール・仕掛けが入ったサビキのセットなら、別々に選ぶ手間を減らせます。",
    items:[["sabiki","rod_reel","竿・リール・仕掛けのセット"],["sabiki","life_jacket_adult","大人用ライフジャケット"]],
    caution:"エサは別に必要です。子ども用のライフジャケットは体重に合わせ、診断から選んでください。"},
  gear:{title:"サビキなら、セットに足す小物はこの2つ",lead:"竿のセットに、水くみバケツと魚つかみを足す例です。家に代わりの物があれば、買い足さなくて大丈夫です。",
    items:[["sabiki","rod_reel","竿・リール・仕掛けのセット"],["sabiki","bucket","水くみバケツ"],["sabiki","fish_grip","魚つかみ"]],
    caution:"エサと、全員分のライフジャケットは別に必要です。"},
  "no-worm":{title:"虫エサなしで選ぶなら、この2つ",lead:"サビキはチューブ型のマキエ、ちょい投げは人工エサ。釣り方に合うほうを1つ選びます。",
    items:[["sabiki","bait","サビキなら：チューブ型のマキエ"],["choi_nage","bait","ちょい投げなら：人工エサ"]],
    caution:"狙う魚・仕掛け・釣り場によって相性が変わります。"}
};
export function shortName(name){
  const text=String(name||"").replace(/【[^】]*】/g," ").replace(/\s+/g," ").trim();
  if(text.length<=45)return text;
  const cut=text.lastIndexOf(" ",45);
  return cut>10?text.slice(0,cut):text.slice(0,45);
}
export function fishingPicks(products,slug,now=Date.now()){
  return (FISHING_PICKS[slug]?.items||[]).flatMap(([methodId,categoryId,label])=>{
    const audience=categoryId==="life_jacket_adult"?"adult":null;
    const baitPreference=categoryId==="bait"?"no_worm":null;
    const best=(products||[]).filter(p=>TIERS.some(budgetTier=>productEligible(p,{methodId,categoryId,budgetTier,audience,baitPreference,now})))
      .sort((a,b)=>a.price-b.price)[0];
    return best?[{id:best.productId,category:categoryId,label,name:shortName(best.name),detail:"",price:best.price,url:best.affiliateUrl,image:best.image,verifiedAt:best.verifiedAt}]:[];
  });
}
const target=globalThis.document?.querySelector("[data-fishing-picks]");
if(target){
  const slug=target.dataset.fishingPicks;
  fetch(new URL("../data/audited-products.json",import.meta.url),{cache:"no-cache"})
    .then(r=>r.ok?r.json():Promise.reject(new Error("catalog")))
    .then(c=>mountPicks(target,FISHING_PICKS[slug],fishingPicks(c.products,slug),"sotojitaku_fishing",slug))
    .catch(()=>{});
}
