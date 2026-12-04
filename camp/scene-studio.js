/**
 * CAMP Scene Studio — plan projection and in-scene answer controls.
 * The authoritative seven-question answers and gear/safety engines remain in app.js/engine.js.
 * Time previews change the artwork. Placement controls use the shared answer pipeline.
 */
const PEOPLE = {solo:"ひとり",couple:"ふたり",family:"家族",friends:"友人"};
const SEASONS = {spring:"春",summer:"夏",autumn:"秋"};
const TRANSPORT = {car:"車で移動",no_car:"車なし"};
const EXPERIENCES = {relax:"のんびり",bonfire:"焚き火",bbq:"BBQ",stargazing:"星空",coffee:"朝コーヒー",cooking:"外ごはん",child_play:"外遊び",sleep_comfort:"心地よい眠り",easy:"気軽に"};
const TITLES = [
  "休日の景色は、ここから。",
  "一緒に行く人を、思い浮かべて。",
  "季節の空気まで、旅の一部。",
  "泊まるか、日帰りか。",
  "身軽な旅も、立派なキャンプ。",
  "過ごしたい時間を、選ぼう。",
  "あと少しで、あなたのキャンプ。"
];
const SCENE_TIMES = [
  {id:"morning",label:"朝"},
  {id:"evening",label:"夕方"},
  {id:"night",label:"夜"}
];
const label=(table,id,fallback)=>Object.hasOwn(table,id)?table[id]:fallback;
const safeStep=step=>Number.isInteger(step)?Math.max(0,Math.min(6,step)):0;

export function resolveCampStudio(answers={},step=0,previewTime=null){
  const a=answers||{},index=safeStep(step);
  const stay=a.stay==="daytrip"?"daytrip":"one_night";
  const experiences=Array.isArray(a.experiences)?a.experiences.filter(id=>Object.hasOwn(EXPERIENCES,id)):[];
  const natural=index<3?"morning":index>=5&&stay!=="daytrip"&&(experiences.includes("bonfire")||experiences.includes("stargazing"))?"night":"evening";
  const allowed=SCENE_TIMES.some(choice=>choice.id===previewTime)&&!(stay==="daytrip"&&previewTime==="night");
  const time=allowed?previewTime:natural;
  const variant=time==="night"&&stay==="one_night"&&experiences.includes("bonfire")?"bonfire":time;

  const adults=Number.isInteger(a.adults)?a.adults:2;
  const children=Number.isInteger(a.children)?a.children:0;
  const people=Math.max(1,Math.min(20,adults+children));
  const who=label(PEOPLE,a.party_type,"キャンプ")+ "・"+people+"人";
  const season=label(SEASONS,a.season,"季節を選ぶ");
  const duration=stay==="daytrip"?"日帰り":"1泊2日";
  const transport=label(TRANSPORT,a.transport,"移動手段を選ぶ");
  const interest=experiences.slice(0,2).map(id=>EXPERIENCES[id]);
  const chips=index===0?[who]:index===1?[who]:index===2?[who,season]:index===3?[who,season,duration]:index===4?[who,duration,transport]:[who,duration,...interest];
  const safeChips=chips.filter(Boolean).slice(0,4);
  const caption=index>=5&&interest.length?"やってみたいこと："+interest.join("・"):"選んだ内容が、少しずつ景色になっていきます。";
  return {index,time,variant,title:TITLES[index],chips:safeChips,caption,nightDisabled:stay==="daytrip"};
}

// Positions are contact points in a single camera frame (percent from top left).
const props = {
  tent: ["テント", "泊まる場所", 26, 73, 30],
  table: ["テーブル", "食事と調理の台", 52, 84, 15],
  fire_pit: ["焚き火台", "火を囲む場所", 68.5, 86, 9.6],
  led_lantern: ["ランタン", "足元の明かり", 43, 88, 2.6],
  kettle: ["ケトル", "お湯を沸かす道具", 52, 85, 3],
  chair: ["チェア", "くつろぐ場所", 33, 86, 10.5]
};
// The nearer seats open toward the table; the two rear seats are smaller on the same plane.
const seats = [[33,86,10.5,"mirrored-near"],[82,75,7.9,"original"],[16,80,8.6,"mirrored"],[91,88,10.8,"angled"]];
// The transparent WebPs are tightly cropped. Reserving their real aspect ratios
// keeps both the photographic prop and its cast shadow anchored before decode.
const dimensions = {tent:[435,282],chair:[270,321],table:[364,234],kettle:[315,420],fire_pit:[274,240],led_lantern:[195,420]};
// Positions on the ground use the existing contact points. Elevations are
// percentages of the camera width, like the photographed equipment.
const localLights = [
  {key:"fire", prop:"fire_pit", elevation:5.1, reach:39},
  {key:"lamp", prop:"led_lantern", elevation:2.3, reach:32}
];
function lightOnProp(light, item, onTable) {
  const [, , sourceX, sourceY] = props[light.prop];
  const dx = sourceX - item.x;
  const dy = (sourceY - item.y) * 1.45;
  const distance = Math.hypot(Math.max(0, Math.abs(dx) - item.width * .34), dy);
  const strength = Math.max(0, 1 - (distance / light.reach) ** 2) ** 2;
  const [artWidth, artHeight] = dimensions[item.id];
  const height = item.width * artHeight / artWidth;
  const lift = onTable ? props.table[4] * .49 : 0;
  const v = Math.max(14, Math.min(115, 100 - 100 * (light.elevation - lift) / height));
  // The near and left chairs use reversed photographs. Light arrives from
  // the same side in world space, irrespective of their texture orientation.
  const mirrored = item.id === "chair" && item.chairPose.startsWith("mirrored");
  const u = (dx > 0) !== mirrored ? 104 : -4;
  const length = Math.max(1, Math.hypot(dx, dy));
  const cast = onTable ? .29 : .80;
  const projection = `matrix(1,0,${(dx / length * cast).toFixed(3)},${(dy / length * cast * .42).toFixed(3)},0,0)`;
  const prefix = "--" + light.key;
  return {shadowStrength: item.id === light.prop ? 0 : strength, css:
    `${prefix}-weight:${strength.toFixed(3)};${prefix}-u:${u}%;${prefix}-v:${v.toFixed(1)}%;${prefix}-shadow:${projection}`};
}
// Put flags, steam and pools of light on the same coordinates as their props.
// Heights measured on a sprite use frame-width units; ground positions use frame-height percentages.
const anchors = [
  `--tent-x:${props.tent[2]}%;--tent-top:calc(${props.tent[3]}% - ${props.tent[4] * dimensions.tent[1] / dimensions.tent[0]}cqw)`,
  `--tabletop:calc(${props.table[3]}% - ${props.table[4] * .49}cqw)`,
  `--kettle-x:${props.kettle[2]}%;--kettle-ground:${props.kettle[3]}%;--kettle-size:${props.kettle[4]}cqw`,
  `--fire-x:${props.fire_pit[2]}cqw;--fire-base:${props.fire_pit[3]}cqh;--fire-height:${props.fire_pit[4] * dimensions.fire_pit[1] / dimensions.fire_pit[0]}cqw`,
  `--lantern-x:${props.led_lantern[2]}cqw;--lantern-base:${props.led_lantern[3]}cqh`
].join(";");
const siteChoices = ["coffee","bonfire"];
const statuses = {owned:"手持ち",rent:"レンタル予定・予約要確認",buy:"購入予定・未購入",skip:"今回は見送り",undecided:"用意の仕方は未定"};
const artVersion = {
  tent: "7d805c32c9af",
  table: "40f4fc3b20ac",
  chair: "730dd85cc087"
};
const asset = name => './world/'+name+'.webp'+(artVersion[name]?'?v='+artVersion[name]:'');
const escapeSceneText = value => String(value??"").replace(/[&<>"\']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));

export function projectWorld(answers,step,gear,partyChosen=false){
  const items=[];
  function add(id,x,y,width,chairPose="original"){
    const row=gear.find(item=>item.id===id);
    if(!row)return;
    const [name,role,px,py,size]=props[id];
    items.push({id,name,role,x:x??px,y:y??py,width:width??size,chairPose,quantity:row.quantity,detail:row.detail||"",deferred:row.status==="skip"||row.status==="undecided",statusKey:Object.hasOwn(statuses,row.status)?row.status:"undecided",status:statuses[row.status]||statuses.undecided});
  }
  if(step>=3 && answers.stay==="one_night"){add("tent");add("led_lantern");}
  if(step>0||partyChosen){
    const count=gear.find(row=>row.id==="chair")?.quantity||0;
    for(const seat of seats.slice(0,count))add("chair",...seat);
  }
  if(step>=5){add("fire_pit");add("table");add("kettle");}
  return items.sort((a,b)=>a.y-b.y);
}

export function renderCampStudioScene({answers={},step=0,previewTime=null,gear=[],unlocked=[],cost=null,partyChosen=false,review=false}={}){
  const view=resolveCampStudio(answers,step,previewTime);
  const items=projectWorld(answers,step,gear,partyChosen);
  const unique=[...new Map(items.map(item=>[item.id,item])).values()];
  // A proposed object does not certify safety or acquisition; deferred objects cannot cast light.
  const fireGlow=items.some(item=>item.id==="fire_pit"&&!item.deferred)&&
    ["bonfire","bbq","bonfire_food","marshmallow"].some(id=>unlocked.includes(id));
  const lanternGlow=items.some(item=>item.id==="led_lantern"&&!item.deferred);
  // Coffee steam is an aspirational scene detail, never a heat/safety claim.
  // Keep the layer mounted when toggling time so previews need no re-render.
  const coffeeSteam=unlocked.includes("coffee")&&Array.isArray(answers.experiences)&&answers.experiences.includes("coffee")&&
    items.some(item=>item.id==="kettle"&&!item.deferred);
  const controls=SCENE_TIMES.map(({id,label})=>
    `<button type="button" class="studio-time-option" data-scene-preview="${id}" aria-pressed="${id===view.time}"${id==="night"&&view.nightDisabled?" disabled":""}>${label}</button>`).join("");
  // The fire photograph contains a real flame. Keep the planning row, but never
  // put that photograph on the ground when the engine blocks the activity.
  const placed=items.filter(item=>!item.deferred&&(item.id!=="fire_pit"||fireGlow));
  const tablePlaced=placed.some(item=>item.id==="table");
  const objects=placed.map(item=>{
    const {id,name,x,y,width,chairPose,statusKey}=item;
    const [w,h]=dimensions[id];
    const photo=asset(id);
    const [fire,lamp]=localLights.map(light=>lightOnProp(light,item,id==="kettle"&&tablePlaced));
    const keyLight=fire.shadowStrength>lamp.shadowStrength?"fire":"lamp";
    return `<button class="world-object" data-deferred="false" data-plan-status="${statusKey}"${id==="chair"?` data-chair-pose="${chairPose}"`:""} type="button" data-inspect="${id}" aria-label="${name}の準備を確認" style="--x:${x}%;--y:${y}%;--w:${width}%;--visual-width:${width}cqw;--art:url('${photo}');--ratio:${w}/${h};${fire.css};${lamp.css};--key-shadow:var(--${keyLight}-shadow)"><span class="world-surface"><img alt="" src="${photo}" width="${w}" height="${h}"></span>${id==="fire_pit"?'<span class="world-flame-tip" aria-hidden="true"></span>':""}</button>`;
  }).join("");
  const editing=step===5&&!review;
  const placingTent=step===3&&!review;
  const choosingParty=step===0&&!review;
  const partyMenu=choosingParty?`<details class="world-party" data-site-step="party"><summary><span class="world-site-label">${partyChosen?label(PEOPLE,answers.party_type,"同行者")+"の椅子":"椅子を置く"}<span aria-hidden="true">⌄</span></span></summary><div class="world-party-options" role="group" aria-label="同行者を選ぶ">${Object.entries(PEOPLE).map(([id,name])=>
    `<button type="button" data-place-party="${id}" aria-pressed="${partyChosen&&answers.party_type===id}">${name}</button>`
  ).join("")}</div></details>`:"";
  const landscapeChoices=!review && (step===2?SEASONS:step===4?TRANSPORT:null);
  const scenePicker=landscapeChoices?`<div class="world-field-pick" data-site-step="${step}" role="group" aria-label="${step===2?'湖畔の季節':'荷物の運び方'}">${Object.entries(landscapeChoices).map(([id,name])=>
    `<button type="button" data-scene-answer="${id}" aria-pressed="${id===(step===2?answers.season:answers.transport)}">${name}</button>`
  ).join('')}</div>`:'';
  const markers=choosingParty?partyMenu:editing?`<div class="world-sites" data-site-step="experiences" role="group" aria-label="湖畔で体験を選ぶ">${siteChoices.map(id=>
    `<button type="button" class="world-site" data-place-experience="${id}" aria-pressed="${answers.experiences?.includes(id)===true}"><span class="world-site-label"><i aria-hidden="true"></i>${EXPERIENCES[id]}</span></button>`
  ).join("")}</div>`:placingTent?`<div class="world-sites" data-site-step="stay" role="group" aria-label="湖畔で宿泊を選ぶ"><button type="button" class="world-site" data-place-stay aria-pressed="${answers.stay==="one_night"}"><span class="world-site-label"><i aria-hidden="true"></i>テント泊</span></button></div>`:"";
  const season=step>=2 && Object.hasOwn(SEASONS,answers.season)?answers.season:"spring";
  const packing=step>=4 ? (answers.transport==="no_car"?"pack":"trunk") : null;
  const budget=step===6&&cost ? `道具の概算 ¥${cost.total.toLocaleString("ja-JP")} ／ ${cost.limit===null?"上限設定なし":"予算 ¥"+cost.limit.toLocaleString("ja-JP")}` : "";
  return `<section class="studio-scene" data-studio-time="${view.time}" data-studio-variant="${view.variant}" aria-label="キャンプ風景のプレビュー">
    <div class="world-frame" data-season="${season}" data-fire-glow="${fireGlow}" data-lantern-glow="${lanternGlow}" data-table-placed="${tablePlaced}" style="${anchors}">
      <div class="world-landscape">
        <img class="studio-image" src="./world/lake.webp?v=aa8b5e170fca" width="1536" height="1024" alt="松の木陰から、草地と湖の向こうに森と雪の残る山並みを望むキャンプサイト" decoding="async">
        <div class="world-shore-motion" aria-hidden="true">
          <div class="shore-photo-plane"><i class="shore-water"></i><i class="shore-pine"></i><i class="shore-reeds"></i></div>
        </div>
        <div class="world-tint"></div><div class="world-atmosphere" aria-hidden="true"></div>
      </div>
      <div class="world-light-spill world-sun-spill" aria-hidden="true"></div><div class="world-light-spill world-fire-spill" aria-hidden="true"></div><div class="world-light-spill world-lantern-spill" aria-hidden="true"></div>${coffeeSteam?'<div class="world-coffee-steam" aria-hidden="true"></div>':""}${step>=5&&answers.stay==="one_night"&&answers.experiences?.includes("stargazing")?'<div class="world-stars" aria-hidden="true"></div>':''}
      ${packing?`<img class="world-pack" src="${asset(packing)}" alt="${packing==="pack"?"背負って運ぶ荷物":"車に積む収納箱"}">`:""}
      ${objects}${markers}${scenePicker}
      <div class="world-caption"><span>湖畔のサイト</span><small class="studio-chip-row">${!step&&!partyChosen?"同行者を選ぶと、設営が始まります":view.chips.join("　·　")}</small></div>
    </div>
    <div class="world-tools"><div class="world-light-picker"><span class="world-light-label">光のプレビュー</span><div role="group" class="world-times" aria-label="時間帯">${controls}</div></div>
    ${unique.length?'<button type="button" class="world-list" data-inspect="all">道具一覧</button>':''}</div>
    <div class="world-note">${budget&&cost.limit?`<meter min="0" max="${cost.limit}" value="${Math.min(cost.limit,cost.total)}" aria-label="予算に占める概算額"></meter>`:""}${budget||"配置は希望のイメージです。"} <span>${choosingParty?"同行者を選ぶと、湖畔に椅子が並びます。 ":editing?"湖畔の印で体験を追加・解除できます。 ":placingTent?"テント泊の印を外すと、日帰りになります。 ":unique.length?"風景の道具をタップして準備を確認できます。 ":""}${placed.length<items.length?"準備待ち・見送りの道具は一覧で確認できます。 ":""}時間帯の切替は診断・安全判定を変更しません。</span></div>
    <dialog class="world-dialog" aria-label="サイトの道具"><form method="dialog"><button aria-label="閉じる" autofocus>閉じる ×</button></form>
      <h2 class="world-dialog-title">サイトの道具</h2><p class="world-dialog-intro">必要な数と、現在の準備方法</p>
      <ul>${unique.map(item=>`<li data-world-row="${item.id}" data-world-status="${item.statusKey}"><span class="world-detail-thumb"><img src="${asset(item.id)}" alt="" loading="lazy"></span><span class="world-detail-content"><strong class="world-detail-name">${item.name} ×${item.quantity}</strong><small class="world-detail-role">${item.role}</small><span class="world-status-pill" data-status="${item.statusKey}">${item.status}</span><small class="world-detail-remark">${escapeSceneText(item.detail)}</small></span></li>`).join("")}</ul>
      <p class="world-dialog-safety">配置は計画のイメージです。未購入・レンタル未予約の道具は確保済みではありません。現地の安全は別途確認してください。</p>${review?'<button class="secondary" data-go="gear">装備計画を見直す →</button>':''}</dialog>
  </section>`;
}

let observedScene=null;
let sceneObserver=null;
let reducedMotion=null;
let frameInView=false;
let shoreTimer;
let lightTransitionEnd=0;

// Leave the first frames after a selection to the gear and light transition.
// Once underway the breeze resumes at its previous phase after the last input.
function settleShore(){
  clearTimeout(shoreTimer);
  if(!observedScene)return;
  if(!frameInView||document.hidden||reducedMotion?.matches||observedScene.dataset.motionQuality!=="normal"){
    delete observedScene.dataset.shorePlay;
    return;
  }
  if(observedScene.dataset.shorePlay==="running")observedScene.dataset.shorePlay="paused";
  shoreTimer=setTimeout(()=>{observedScene.dataset.shorePlay="running";},700);
}

function syncSceneVisibility(){
  if(observedScene)observedScene.dataset.inView=String(frameInView&&!document.hidden);
  settleShore();
}

function prepareSceneInput(event){
  if(!frameInView||!observedScene)return;
  const control=event.target.closest?.(".simulator button,.studio-scene button,.world-party summary");
  if(!control)return;
  settleShore();
  if(control.dataset.scenePreview&&control.dataset.scenePreview!==observedScene.dataset.studioTime){
    lightTransitionEnd=performance.now()+600;
  }else if(performance.now()<lightTransitionEnd&&control.matches("[data-place-experience],[data-experience]")){
    // The user has started placing gear during a light crossfade. Resolve its
    // final grade once before drawing the new gear and its contact shadows.
    lightTransitionEnd=0;
    const scene=observedScene;
    scene.dataset.settleLight="true";
    requestAnimationFrame(()=>requestAnimationFrame(()=>delete scene.dataset.settleLight));
  }
}

function finishPlacementOnReduce({matches}){
  settleShore();
  if(!matches||!observedScene)return;
  for(const animation of observedScene.getAnimations?.({subtree:true})||[]){
    if(animation.id==="camp-placement")animation.cancel();
  }
  for(const ghost of observedScene.querySelectorAll("[data-departing]"))ghost.remove();
}

export function observeCampScene(root){
  const scene=root.querySelector(".studio-scene");
  if(scene===observedScene)return;
  sceneObserver?.disconnect();
  clearTimeout(shoreTimer);
  lightTransitionEnd=0;
  observedScene=scene;
  frameInView=false;
  if(!scene)return;
  scene.style.setProperty("--lake-photo",`url("${scene.querySelector(".studio-image").src}")`);
  syncSceneVisibility();
  if(!reducedMotion){
    reducedMotion=matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion.addEventListener("change",finishPlacementOnReduce);
    document.addEventListener("visibilitychange",syncSceneVisibility);
    document.addEventListener("pointerdown",prepareSceneInput,{capture:true,passive:true});
    document.addEventListener("click",prepareSceneInput,{capture:true,passive:true});
  }
  const lowPower=navigator.connection?.saveData||navigator.hardwareConcurrency<=2||navigator.deviceMemory<=2;
  scene.dataset.motionQuality=lowPower?"still":"normal";
  if(!("IntersectionObserver" in window))return;
  sceneObserver??=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(!observedScene||entry.target.parentElement!==observedScene)continue;
      frameInView=entry.isIntersecting&&entry.intersectionRatio>0;
      syncSceneVisibility();
    }
  },{threshold:[0,.001]});
  sceneObserver.observe(scene.querySelector(".world-frame"));
}

function canAnimate(scene){
  return scene.dataset.inView==="true"&&scene.dataset.motionQuality==="normal"&&
    !document.hidden&&!reducedMotion.matches&&typeof Element.prototype.animate==="function";
}

function enterSite(prop){
  // The hit rectangle stays fixed. The photograph and its ground shadow
  // appear together, including the very first frame of tent assembly.
  if(prop.dataset.inspect==="fire_pit"){
    prop.animate([{opacity:0},{opacity:1}],{id:"camp-placement",duration:320,easing:"ease-out"});
    return;
  }
  const surface=prop.querySelector(".world-surface");
  const tent=prop.dataset.inspect==="tent";
  const timing={id:"camp-placement",duration:tent?520:320,easing:"cubic-bezier(.18,.72,.22,1)"};
  prop.animate([{opacity:0},{opacity:1}],timing);
  surface.animate([
    {scale:tent?".72 .22":".94 .94",translate:tent?"0 0":"0 -5px"},
    {scale:"1 1",translate:"0 0"}
  ],timing);
}

// Move just the photographic content into an inert span. Used by both the
// thumbnail and withdrawal animation, so neither can duplicate a control.
function sceneryCopy(button){
  const visual=document.createElement("span");
  visual.className="world-object";
  visual.style.cssText=button.style.cssText;
  visual.dataset.miniRole=button.dataset.inspect;
  if(button.dataset.chairPose)visual.dataset.chairPose=button.dataset.chairPose;
  visual.setAttribute("aria-hidden","true");
  visual.append(button.querySelector(".world-surface").cloneNode(true));
  return visual;
}

function leaveSite(prop,key){
  // Let the existing painted photograph fade out. Retire its hit target immediately.
  prop.dataset.miniRole=prop.dataset.inspect;
  delete prop.dataset.inspect;
  prop.dataset.departing=key;
  prop.inert=true;
  prop.setAttribute("aria-hidden","true");
  prop.querySelector(".world-flame-tip")?.remove();
  const animation=prop.animate([{opacity:1},{opacity:0,translate:"0 3px"}],{id:"camp-placement",duration:200,easing:"ease-in"});
  animation.onfinish=animation.oncancel=()=>prop.remove();
}

function liveLayer(node){
  while(node?.hasAttribute("data-departing"))node=node.nextElementSibling;
  return node;
}

function copySceneState(target,source,keys){
  for(const key of keys){
    if(target.dataset[key]!==source.dataset[key])target.dataset[key]=source.dataset[key];
  }
}

const lightingKeys=["studioTime","studioVariant"];
const groundKeys=["season","fireGlow","lanternGlow","tablePlaced"];

// The sixth question keeps its answer photographs, live region, sticky
// controls and focus in place when only the selection changes.
function updateExperienceSheet(sheet,next){
  const toggles=new Map([...sheet.querySelectorAll("[data-experience]")].map(button=>[button.dataset.experience,button]));
  for(const option of next.querySelectorAll("[data-experience]")){
    const button=toggles.get(option.dataset.experience);
    const pressed=option.getAttribute("aria-pressed");
    if(button.getAttribute("aria-pressed")!==pressed){
      button.setAttribute("aria-pressed",pressed);
      button.querySelector(".checkmark").textContent=option.querySelector(".checkmark").textContent;
    }
  }
  sheet.querySelector("[data-next]").disabled=next.querySelector("[data-next]").disabled;
  const note=sheet.querySelector(":scope > .note"),nextNote=next.querySelector(":scope > .note");
  if(nextNote&&!note)sheet.querySelector(".question-actions").before(nextNote);
  if(!nextNote)note?.remove();
}

// Keep the camera, unchanged gear and the focused placement control mounted.
export function updateQuestionScene(container,html){
  const template=document.createElement("template");
  template.innerHTML=html;
  const current=container.querySelector(".studio-scene");
  const next=template.content.querySelector(".studio-scene");
  const frame=current.querySelector(".world-frame");
  const replacement=next.querySelector(".world-frame");
  const focused=document.activeElement;
  copySceneState(current,next,lightingKeys);
  copySceneState(frame,replacement,groundKeys);
  const animate=canAnimate(current);
  const key=node=>node.dataset.inspect ? node.dataset.inspect+node.style.getPropertyValue("--x") : node.dataset.siteStep||node.className;
  const previous=new Map([...frame.children].filter(node=>!node.hasAttribute("data-departing")).map(node=>[key(node),node]));
  const desiredKeys=new Set([...replacement.children].map(key));
  // Remove the obsolete layer before walking the new order. Otherwise
  // removing steam re-inserts every chair, the tent, and the focused marker.
  for(const [id,removed] of previous){
    if(desiredKeys.has(id))continue;
    if(animate&&removed.classList.contains("world-object"))leaveSite(removed,id);
    else removed.remove();
  }
  for(const ghost of frame.querySelectorAll("[data-departing]")){
    if(!animate||desiredKeys.has(ghost.dataset.departing))ghost.remove();
  }
  let cursor=liveLayer(frame.firstElementChild);
  for(const candidate of [...replacement.children]){
    const id=key(candidate),old=previous.get(id);
    let node=old?.isEqualNode(candidate)?old:candidate;
    if(old&&candidate.classList.contains("world-sites")){
      for(const [index,marker] of [...candidate.children].entries()){
        const pressed=marker.getAttribute("aria-pressed");
        if(old.children[index].getAttribute("aria-pressed")!==pressed)old.children[index].setAttribute("aria-pressed",pressed);
      }
      node=old;
    }
    if(node!==cursor)frame.insertBefore(node,cursor);
    if(old && old!==node)old.remove();
    cursor=liveLayer(node.nextElementSibling);
    if(!old&&animate&&node.classList.contains("world-object"))enterSite(node);
  }
  for(const selector of [".world-tools",".world-note","dialog"]){
    const mounted=current.querySelector(selector),updated=next.querySelector(selector);
    if(!mounted.isEqualNode(updated))mounted.replaceWith(updated);
  }
  if(focused?.hasAttribute("data-place-party"))frame.querySelector(".world-party summary")?.focus({preventScroll:true});
  if(focused?.matches("[data-place-experience],[data-place-stay]")&&focused.isConnected&&document.activeElement!==focused)
    focused.focus({preventScroll:true});
  const sheet=template.content.querySelector(".question-sheet");
  const mountedSheet=container.querySelector(".question-sheet");
  if(mountedSheet.querySelector(".experience-grid")&&sheet.querySelector(".experience-grid")){
    updateExperienceSheet(mountedSheet,sheet);
    return;
  }
  const attr=["data-answer","data-experience","data-step"].find(name=>focused?.hasAttribute(name));
  const advanced=focused?.hasAttribute("data-next")||focused?.hasAttribute("data-back-question");
  mountedSheet.replaceWith(sheet);
  if(attr){
    const match=[...sheet.querySelectorAll("["+attr+"]")].find(b=>b.getAttribute(attr)===focused.getAttribute(attr)&&b.dataset.delta===focused.dataset.delta);
    const target=match?.disabled ? [...sheet.querySelectorAll("[data-step]")].find(b=>b.dataset.step===match.dataset.step&&!b.disabled) : match;
    target?.focus({preventScroll:true});
  }else if(advanced){
    // A removed "next/back" button must not strand keyboard/screen-reader focus on <body>.
    const heading=sheet.querySelector(".question-title");
    if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}
  }
}

// The mapping belongs to this thumbnail. Leaving question six releases it.
const thumbnailLayers=new WeakMap();
let thumbnailLayout;

/**
 * An inert, cached-image copy of the live scene. It is only presented beside the
 * long multi-select question on narrow screens; the actual world remains the sole
 * interactive scene. No duplicate object buttons, storage writes or events.
 */
export function syncMobileWorldFeedback(root,change=null){
  const preview=root.querySelector(".studio-mobile-feedback-preview");
  const scene=root.querySelector(".sim-visual .studio-scene");
  if(!preview||!scene)return;
  if(change){
    const status=root.querySelector(".studio-mobile-feedback-count");
    if(status){
      // textContent avoids interpreting localized option labels as markup.
      status.textContent=change.label+(change.selected?"を追加":"を解除")+
        "（計"+change.count+"件）";
      status.closest(".studio-mobile-feedback")?.setAttribute(
        "data-choice-feedback",change.selected?"add":"remove");
    }
  }

  // The sticky preview exists in the mobile and short-landscape layouts.
  // A resize into either layout must immediately show the current choices.
  if(!thumbnailLayout){
    thumbnailLayout=matchMedia("(max-width: 900px) and (orientation: portrait), (max-width: 960px) and (max-height: 540px) and (orientation: landscape)");
    thumbnailLayout.addEventListener("change",()=>syncMobileWorldFeedback(document));
  }
  if(!thumbnailLayout.matches){
    if(preview.firstElementChild)preview.replaceChildren();
    return;
  }
  const frame=scene.querySelector(".world-frame");
  let miniature=preview.firstElementChild;
  if(!miniature){
    miniature=frame.cloneNode(false);
    miniature.setAttribute("aria-hidden","true");
    thumbnailLayers.set(miniature,new WeakMap());
    preview.append(miniature);
  }
  copySceneState(preview,scene,lightingKeys);
  copySceneState(miniature,frame,groundKeys);
  const miniLayers=thumbnailLayers.get(miniature);
  const desired=new Set();
  for(const layer of frame.children){
    if(layer.dataset.siteStep||layer.dataset.departing||layer.classList.contains("world-caption"))continue;
    let visual=miniLayers.get(layer);
    if(!visual){
      visual=layer.classList.contains("world-object")?sceneryCopy(layer):layer.cloneNode(true);
      if(visual.classList.contains("world-landscape"))visual.querySelector(".world-shore-motion").remove();
      if(visual.tagName==="IMG")visual.alt="";
      miniLayers.set(layer,visual);
    }
    desired.add(visual);
  }
  for(const layer of [...miniature.children])if(!desired.has(layer))layer.remove();
  let cursor=miniature.firstElementChild;
  for(const layer of desired){
    if(layer!==cursor)miniature.insertBefore(layer,cursor);
    cursor=layer.nextElementSibling;
  }
}
