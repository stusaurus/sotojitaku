import {estimateBlanketPower} from "../power-calculator.js";
import {matchPowerProducts,shortProductName,usableHours} from "./products.js";

const form=document.getElementById("powerForm");
const error=document.getElementById("powerError");
const panel=document.getElementById("powerResult");
const whEl=document.getElementById("requiredWh");
const wEl=document.getElementById("outputW");
const eq=document.getElementById("powerEquation");
const assessment=document.getElementById("ownedAssessment");
const shop=document.getElementById("powerProducts");
let latest=null;
let catalog=null; // null until loaded; [] when the audited catalog cannot be read
const viewed=new Set();
const num=new Intl.NumberFormat("ja-JP");

function numeric(id,{optional=false,min=1,max=100000}={}){
  const el=document.getElementById(id);
  const raw=el.value.trim();
  if(optional&&!raw)return null;
  const n=Number(raw);
  if(!raw||!Number.isFinite(n)||n<min||n>max)return NaN;
  return n;
}
function track(status){
  if(window.SOTOJITAKU_ANALYTICS?.optedOut||typeof window.gtag!=="function")return;
  // Do not log exact power needs, owned capacities or device information.
  window.gtag("event","car_stay_power_calculation",{
    site_id:"sotojitaku_car_stay",
    service_id:"car_stay",
    source_page:"power_calculator",
    estimate_status:status,
    operator_test:window.SOTOJITAKU_ANALYTICS?.operatorTest?"1":"0",
  });
}
function show({trackInteraction=true}={}){
  const watts=numeric("watts",{min:1,max:300});
  const hours=numeric("hours",{min:0.5,max:24});
  const count=numeric("count",{min:1,max:4});
  const ownedWh=numeric("ownedWh",{optional:true,min:1,max:100000});
  const ownedOutput=numeric("ownedOutput",{optional:true,min:1,max:100000});
  const valid=[watts,hours,count,ownedWh,ownedOutput].every(v=>v===null||Number.isFinite(v));
  if(!valid||!Number.isInteger(count)){
    panel.hidden=true;
    shop.hidden=true;
    error.textContent="消費電力は1〜300W、使用時間は0.5〜24時間、枚数は1〜4枚で入力してください。手持ちの電源は正の数値、または空欄にしてください。";
    error.hidden=false;
    return;
  }
  const need=estimateBlanketPower({watts,hours,count});
  if(need.requiredWh===null||need.requiredOutputW===null){
    panel.hidden=true;
    shop.hidden=true;
    error.textContent="必要容量を計算できません。入力値を確認してください。";
    error.hidden=false;
    return;
  }
  error.hidden=true;
  panel.hidden=false;
  whEl.textContent=num.format(need.requiredWh)+" Wh";
  wEl.textContent=num.format(need.requiredOutputW)+" W";
  eq.textContent=`${num.format(watts)}W × ${hours}時間 × ${count}枚 = ${num.format(need.consumptionWh)}Wh。利用可能容量を80%と仮定し、${num.format(need.consumptionWh)} ÷ 0.8 = 約${num.format(need.requiredWh)}Wh。`;

  let status="unknown";
  if(ownedWh===null||ownedOutput===null){
    assessment.textContent="手持ち電源の容量Whと定格出力Wがそろっていないため、適合は判定できません。製品の仕様を確認してください。";
  }else{
    const capacityOk=ownedWh>=need.requiredWh;
    const outputOk=ownedOutput>=need.requiredOutputW;
    if(capacityOk&&outputOk){
      status="estimate_met";
      assessment.textContent="入力された手持ち電源は、容量と定格出力の計算上の目安を満たしています。ただし実際の稼働・安全性は未検証です。取扱説明書と接続条件を確認してください。";
    }else{
      status="estimate_shortfall";
      const gaps=[!capacityOk?"容量Wh":"",!outputOk?"定格出力W":""].filter(Boolean).join("と");
      assessment.textContent=`手持ち電源は${gaps}が計算上の目安を下回ります。使用時間の短縮や電気毛布を使わない寝具など、買わずに解決する方法も検討してください。`;
    }
  }
  latest={need,watts,count,met:status==="estimate_met"};
  renderProducts();
  if(trackInteraction)track(status);
}

function trackOffer(name,product){
  if(window.SOTOJITAKU_ANALYTICS?.optedOut||typeof window.gtag!=="function")return;
  window.gtag("event",name,{
    site_id:"sotojitaku_car_stay",service_id:"car_stay",source_page:"power_calculator",
    conversion_source:"car_stay_power",affiliate:"rakuten",gap_id:"power_capacity",
    product_id:product.productId,price:Number(product.price)||0,
    operator_test:window.SOTOJITAKU_ANALYTICS?.operatorTest?"1":"0",
    transport_type:"beacon",
  });
}
function node(tag,className,text){
  const el=document.createElement(tag);
  if(className)el.className=className;
  if(text!==undefined)el.textContent=text;
  return el;
}
function offerCard(product){
  const spec=product.powerSpec;
  const card=node("article","offer");
  const image=node("img");
  Object.assign(image,{src:product.image,alt:"",width:96,height:96,loading:"lazy"});
  image.addEventListener("error",()=>{image.style.visibility="hidden";});
  const body=node("div","offer-body");
  body.append(
    node("h4","",shortProductName(product.name)),
    node("p","offer-spec",`${num.format(spec.capacityWh)}Wh・定格${num.format(spec.ratedOutputW)}W`),
    node("p","offer-fit",`この条件なら約${usableHours(product,latest)}時間分`),
    node("p","offer-price",`${num.format(product.price)}円`),
    node("p","offer-date",`${product.verifiedAt.slice(0,10)} 確認`),
  );
  const link=node("a","offer-link","楽天で価格と在庫を見る →");
  Object.assign(link,{href:product.affiliateUrl,target:"_blank",rel:"nofollow sponsored noopener"});
  Object.assign(link.dataset,{product:product.productId,wh:spec.capacityWh,w:spec.ratedOutputW});
  link.addEventListener("click",()=>trackOffer("affiliate_click",product));
  card.append(image,body,link);
  return card;
}
function renderProducts(){
  if(!latest||catalog===null)return;
  shop.replaceChildren();
  shop.hidden=false;
  if(latest.met){
    shop.dataset.state="owned";
    shop.append(node("p","offer-note","手持ちの電源で足りる計算なので、買い足しは不要です。"));
    return;
  }
  const items=matchPowerProducts(catalog,latest.need);
  if(!items.length){
    shop.dataset.state="empty";
    shop.append(node("p","offer-note","この条件を満たす商品は、いま確認できていません。使う時間や枚数を減らして計算し直すか、上のWhとWの両方を満たす製品を探してください。"));
    return;
  }
  shop.dataset.state="offers";
  const heading=node("h3","","この条件を満たすポータブル電源");
  heading.prepend(node("span","pr","PR"));
  const list=node("div","offer-list");
  list.append(...items.map(offerCard));
  const brands=[...new Set(items.map(p=>p.brand).filter(Boolean))].join("・");
  shop.append(heading,
    node("p","offer-lead","買うなら、足りる中でいちばん小さいもので十分です。容量の小さい順に並べています。"),
    list,
    node("p","fine-print",`容量・出力・価格を確認できた商品だけを載せています（いまは${brands}の${items.length}商品）。ほかのメーカーでも、上のWhとWの両方を満たせば同じように選べます。クーポンと送料は計算に入れていません。楽天アフィリエイト広告を利用しています。`));
  for(const product of items){
    if(viewed.has(product.productId))continue;
    viewed.add(product.productId);
    trackOffer("car_stay_power_product_view",product);
  }
}
async function loadCatalog(){
  try{
    const response=await fetch("../data/audited-products.json",{cache:"no-store"});
    catalog=response.ok?(await response.json()).products||[]:[];
  }catch{catalog=[];}
  renderProducts();
}
form.addEventListener("submit",event=>{event.preventDefault();show();});
show({trackInteraction:false});
loadCatalog();
