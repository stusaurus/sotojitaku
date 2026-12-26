import {recommendations} from "../products.js";
import {POWER_EFFICIENCY_ESTIMATE} from "../power-calculator.js";

/** Same audited, seven-day, Wh-and-W gate as the CAR STAY Builder: smallest first. */
export function matchPowerProducts(products,need,now=Date.now()){
  const gap={id:"power_capacity",requiredWh:need?.requiredWh,requiredOutputW:need?.requiredOutputW};
  return recommendations(products,{gaps:[gap],now}).power_capacity||[];
}
/** Seller titles carry coupon prices and end dates that outlive the coupon. */
export function shortProductName(name){
  const text=String(name??"").replace(/【[^】]*】/g," ").replace(/\s+/g," ").trim();
  return text.split(/ (?=リン酸鉄|長寿命|定格)/)[0].slice(0,60);
}
export function usableHours(product,{watts,count}){
  return Math.floor(Number(product.powerSpec.capacityWh)*POWER_EFFICIENCY_ESTIMATE/(watts*count)*10)/10;
}
