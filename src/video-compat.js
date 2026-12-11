'use strict';
const {MODULES}=require('./module-registry');
const {sizeOptions,defaults}=require('./video-capabilities');
const sizes=Object.fromEntries(sizeOptions.map(o=>[o.size,o]));
function bad(message,status=400){throw Object.assign(new Error(message),{status});}
async function input(req,jsonBody){
 const type=req.headers['content-type']||'';let b;
 if(type.startsWith('application/json'))b=await jsonBody(req);
 else if(type.startsWith('multipart/form-data')){
  let n=0,chunks=[];for await(const c of req){if((n+=c.length)>2*1024*1024)bad('请求超过 2 MiB',413);chunks.push(c);}
  let form;try{form=await new Response(Buffer.concat(chunks),{headers:{'content-type':type}}).formData()}catch{bad('multipart 请求格式错误')}
  b=Object.fromEntries(form);
 }else bad('请使用 JSON 或 multipart/form-data',415);
 if(!b||typeof b!=='object'||Array.isArray(b))bad('需要参数对象');
 for(const k of Object.keys(b))if(!['model','prompt','size','seconds','ratio','quality'].includes(k))bad('不支持的参数：'+k);
 let preset=defaults;
 if(b.size!==undefined){if(!Object.hasOwn(sizes,b.size))bad('size 仅支持 '+Object.keys(sizes).join(', '));preset=sizes[b.size];
  if(b.ratio!==undefined&&b.ratio!==preset.ratio||b.quality!==undefined&&b.quality!==preset.quality)bad('size 与 ratio / quality 冲突');
 }
 return {model:b.model==='sora-2'?'minimax-h3':(b.model??'minimax-h3'),prompt:b.prompt,ratio:b.ratio??preset.ratio,quality:b.quality??preset.quality,duration:b.seconds??defaults.duration};
}
function video(j){const status=({completed:'completed',failed:'failed','review-required':'failed',queued:'queued'})[j.status]||'in_progress';return {id:j.id,object:'video',model:MODULES.runninghub.modelId,status,created_at:Math.floor(Date.parse(j.createdAt)/1000),seconds:String(j.parameters.duration),progress:status==='completed'?100:0,...(status==='failed'?{error:{code:j.reviewRequired?'review_required':'generation_failed',message:j.error||'视频生成失败'}}:{})};}
module.exports={input,video};
