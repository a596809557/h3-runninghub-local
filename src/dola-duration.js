'use strict';

const VIDEO_ABILITY_TYPE=17;
const MODEL='seedance_v2.0';

function patchDolaCompletionBody(body,duration){
  if(Number(duration)!==15||typeof body!=='string'||!body.trim())return body;
  let payload;try{payload=JSON.parse(body);}catch{return body;}
  const ability=payload?.chat_ability;
  if(!ability||Number(ability.ability_type)!==VIDEO_ABILITY_TYPE||typeof ability.ability_param!=='string')return body;
  let param;try{param=JSON.parse(ability.ability_param);}catch{return body;}
  if(!param||param.model!==MODEL)return body;
  param.duration=15;ability.ability_param=JSON.stringify(param);return JSON.stringify(payload);
}

function completionDuration(body){try{const payload=JSON.parse(String(body||'')),ability=payload?.chat_ability,param=ability&&JSON.parse(ability.ability_param);return Number(ability?.ability_type)===VIDEO_ABILITY_TYPE&&param?.model===MODEL?Number(param.duration):0;}catch{return 0;}}

function browserInstallerSource(duration){
  return `(()=>{const seconds=${JSON.stringify(Number(duration))};if(seconds!==15)return {installed:false,duration:seconds};globalThis.__runowSeedance20Duration=seconds;if(globalThis.__runowSeedance20DurationInstalled)return {installed:true,duration:seconds,reused:true};globalThis.__runowSeedance20DurationInstalled=true;const patch=(body,url)=>{if(globalThis.__runowSeedance20Duration!==15||typeof body!=='string'||!body.trim())return body;let path='';try{path=new URL(url,location.href).pathname}catch{return body}if(path!=='/chat/completion')return body;let payload;try{payload=JSON.parse(body)}catch{return body}const ability=payload?.chat_ability;if(!ability||Number(ability.ability_type)!==17||typeof ability.ability_param!=='string')return body;let param;try{param=JSON.parse(ability.ability_param)}catch{return body}if(!param||param.model!=='seedance_v2.0')return body;param.duration=15;ability.ability_param=JSON.stringify(param);return JSON.stringify(payload)};const originalFetch=window.fetch;if(typeof originalFetch==='function')window.fetch=function(input,init={}){if(init&&typeof init.body==='string'){const next=patch(init.body,typeof input==='string'?input:(input?.url||String(input||'')));if(next!==init.body)init={...init,body:next}}return originalFetch.call(this,input,init)};const originalOpen=XMLHttpRequest.prototype.open,originalSend=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.open=function(method,url){this.__runowRequestUrl=typeof url==='string'?url:String(url||'');return originalOpen.apply(this,arguments)};XMLHttpRequest.prototype.send=function(body){return originalSend.call(this,patch(body,this.__runowRequestUrl||location.href))};return {installed:true,duration:seconds}})()`;
}

module.exports={patchDolaCompletionBody,completionDuration,browserInstallerSource,VIDEO_ABILITY_TYPE,MODEL};
