import {reject} from '../products.js';

/** Same audited, seven-day gate as the CAMP diagnosis. Lowest price first; pay rates are never used. */
export const FAMILY={adults:2,children:2,season:'spring',stay:'one_night',transport:'car',experiences:[],budget:'50000'};
export const PAIR={...FAMILY,children:0};
export const CAMP_PICKS={
 tent:{title:'4人までなら、まず定員と重さで比べる',lead:'大人2人・子ども2人で車移動の例です。設営に自信がなければ、軽さより組み立て方を優先します。',answers:FAMILY,items:[['tent',3]],caution:'初回はレンタルで広さと設営を試してから買う方法もあります。'},
 'sleeping-bag':{title:'寝袋は快適使用温度、マットは一緒に',lead:'春・秋の計画で、快適使用温度が5℃までと確認できた寝袋と、地面の冷えをへだてるマットです。',answers:PAIR,items:[['sleeping_bag',2],['mat',1]],caution:'現地の最低気温が5℃を下回る予報なら、この寝袋だけでは足りません。余裕のある日を選んでください。'},
 gear:{title:'泊まるなら、先に決めるのはこの4つ',lead:'寝る場所・寝袋・マット・明かり。料理や焚き火の道具は、やりたいことが決まってからで間に合います。',answers:FAMILY,items:[['tent',1],['sleeping_bag',1],['mat',1],['led_lantern',1]],caution:'寝袋とマットは人数分が必要です。家にある物や借りられる物は、買う前に除いてください。'},
 family:{title:'家族4人なら、広さ・食卓・明かりから',lead:'大人2人・子ども2人で車移動の例です。4人で使えると確認できた物だけを出しています。',answers:FAMILY,items:[['tent',1],['table',1],['led_lantern',1]],caution:'高価なテントは、まず借りて広さを試す方法もあります。寝袋とマットは人数分が必要です。'},
 budget:{title:'買うのは、次も使う寝袋と明かりから',lead:'テントのように高くて場所を取る物は借り、長く使える小さめの物から買う例です。',answers:PAIR,items:[['sleeping_bag',1],['led_lantern',1]],caution:'寝袋は快適使用温度5℃までの物です。現地の最低気温を必ず確認してください。家にある物で足りるなら、買わなくて大丈夫です。'},
 cooking:{title:'買うなら、熱源とテーブルから',lead:'湯をわかす・焼くための熱源と、安定した作業場所です。鍋やフライパンは家の物で足りることがあります。',answers:PAIR,items:[['burner',1],['table',1]],caution:'バーナーは屋外専用です。対応する燃料と、使う鍋の大きさをメーカーの説明で確認してください。'},
 breakfast:{title:'道具を1つ足すなら、ホットサンドメーカー',lead:'パンと具をはさんで焼くだけなので、朝の洗い物を減らしやすい道具です。熱源がなければ一緒に用意します。',answers:PAIR,items:[['hot_sandwich_maker',1],['burner',1]],caution:'火を使わない朝ごはんなら、どちらも買わなくて大丈夫です。'},
 bbq:{title:'食材を冷やす箱と、置く場所を先に',lead:'4人・1泊の保冷を目安にしたクーラーボックスと、食材や皿を置くテーブルです。',answers:PAIR,items:[['cooler',1],['table',1]],caution:'BBQコンロは、キャンプ場で借りられるかを先に確認してください。保冷剤も必要です。'},
 bonfire:{title:'1人で始めるなら、片付けやすい小さめから',lead:'1人で使う例です。火ばさみ・耐熱グローブ・消火用の水も一緒に準備します。2人以上なら、人数に合う大きさを診断で確かめてください。',answers:{...PAIR,adults:1},items:[['fire_pit',1]],caution:'キャンプ場の焚き火ルールと、保護シートの要否を先に確認してください。風が強い日は中止します。'}
};
export function campPicks(products,equipment,slug,now=Date.now()){
 const cfg=CAMP_PICKS[slug];if(!cfg)return [];
 return cfg.items.flatMap(([category,limit])=>(products||[]).filter(p=>reject(p,category,cfg.answers,equipment,now)===null)
  .sort((a,b)=>a.price-b.price).slice(0,limit)
  .map(p=>({id:p.itemCode,category,label:equipment.categories.find(c=>c.id===category).label,name:p.name,detail:p.specSummary||'',price:p.price,url:p.affiliateUrl,image:p.image,verifiedAt:p.verifiedAt})));
}
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=v=>new Intl.DateTimeFormat('ja-JP',{month:'numeric',day:'numeric',timeZone:'Asia/Tokyo'}).format(new Date(v));
export function picksHtml(cfg,picks){
 if(!picks.length)return '';
 return `<p class="guide-picks-pr">PR・先に答え</p><h2>${esc(cfg.title)}</h2><p>${esc(cfg.lead)}</p><ul class="guide-picks-list">${picks.map(p=>`<li><img src="${esc(p.image)}" alt="" width="96" height="96" loading="lazy"><div><small>${esc(p.label)}</small><h3>${esc(p.name)}</h3>${p.detail?`<p>${esc(p.detail)}</p>`:''}<p class="guide-picks-price"><strong>¥${Number(p.price).toLocaleString('ja-JP')}</strong><span>${day(p.verifiedAt)}確認の参考価格</span></p><a class="guide-picks-buy" href="${esc(p.url)}" target="_blank" rel="sponsored nofollow noopener" data-product="${esc(p.id)}" data-category="${esc(p.category)}">楽天で確認</a></div></li>`).join('')}</ul><p class="guide-picks-note">${esc(cfg.caution)} 仕様と販売状態を確認できた掲載商品だけを、価格の安い順に選んでいます。送料・在庫・最終金額は楽天で確認してください。楽天アフィリエイト広告を利用しています。</p>`;
}
export function mountPicks(target,cfg,picks,siteId,slug){
 const markup=picksHtml(cfg,picks);if(!markup)return false;
 target.innerHTML=markup;target.hidden=false;
 target.querySelectorAll('img').forEach(i=>i.addEventListener('error',()=>{i.style.visibility='hidden';}));
 target.querySelectorAll('.guide-picks-buy').forEach(a=>a.addEventListener('click',()=>window.gtag?.('event','affiliate_click',{site_id:siteId,affiliate:'rakuten',category_id:a.dataset.category,product_id:a.dataset.product,guide_id:slug,conversion_source:'guide_picks',transport_type:'beacon'})));
 return true;
}
async function load(target){
 const slug=target.dataset.guidePicks;
 const [catalog,equipment]=await Promise.all(['../data/products.json','../data/equipment.json'].map(async p=>{const r=await fetch(new URL(p,import.meta.url),{cache:'no-cache'});if(!r.ok)throw new Error(p);return r.json();}));
 mountPicks(target,CAMP_PICKS[slug],campPicks(catalog.products,equipment,slug),'sotojitaku_camp',slug);
}
/* No confirmed product, or no catalog: the block stays hidden and the guide reads as before. */
const target=globalThis.document?.querySelector('[data-guide-picks]');
if(target)load(target).catch(()=>{});
