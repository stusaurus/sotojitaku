// Presentation only: never changes the recommendation, gear decision or freshness gate.
export function unavailableProductCopy(products,category,now=Date.now()){
  const candidates=products.filter(p=>p.category===category);
  if(candidates.length&&candidates.every(p=>!p.verifiedAt||!Number.isFinite(Date.parse(p.verifiedAt))||now-Date.parse(p.verifiedAt)>7*86400000)){
    return {status:'stale',title:'最新の商品情報を確認できていません。',note:'価格・在庫の確認期限を過ぎた商品は表示していません。購入が不要という診断ではありません。必要な道具は準備計画で確認してください。'};
  }
  return {status:'unavailable',title:'条件に合う確認済みの商品がありません。',note:'現在の掲載データでは、安全性・適合性・販売状態を確認できる候補を提示できません。購入が不要という診断ではありません。必要な道具は準備計画で確認してください。'};
}
