'use strict';
const http=require('node:http');
const fs=require('node:fs/promises');
const {createReadStream}=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {MODULES,moduleForModel}=require('./module-registry');
const parameters=require('./video-capabilities');

const BODY_LIMIT=2*1024*1024,RESOURCE_LIMIT=100*1024*1024,RESOURCE_COUNT=8;
const MODULE_ID='runninghub',MODULE_NAME='RunningHub',MODEL_ID='minimax-h3',MODEL_NAME='MiniMax H3';
function fail(message,status=400){return Object.assign(new Error(message),{status});}
async function jsonBody(req){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>BODY_LIMIT)throw fail('JSON 请求超过 2MB',413);chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail('JSON 请求无效');}}
function normalize(input){
 if(!input||typeof input!=='object'||Array.isArray(input))throw fail('请求体必须是 JSON 对象');
 const prompt=String(input.prompt??input.text??'').trim();if(!prompt||prompt.length>8000)throw fail('prompt 必须为 1 到 8000 个字符');
 const requestedModel=String(input.model??MODEL_NAME).trim(),model=moduleForModel(requestedModel);if(!model)throw fail(`model 仅支持 ${Object.values(MODULES).map(m=>m.modelName).join(', ')}`);
 const ratio=String(input.ratio??model.defaults.ratio),quality=String(input.quality??model.defaults.quality),duration=Number(input.duration??model.defaultDuration);
 if(!model.ratios.includes(ratio))throw fail(`ratio 仅支持 ${model.ratios.join(', ')}`);
 if(!model.qualities.includes(quality))throw fail(`${model.modelName} 的 quality 仅支持 ${model.qualities.join(', ')}`);
 if(!Number.isInteger(duration)||!model.durations.includes(duration))throw fail(`${model.modelName} 的 duration 仅支持 ${model.durations.join(', ')} 秒`);
 const raw=input.resources??input.multimodalResources??[];if(!Array.isArray(raw)||raw.length>RESOURCE_COUNT)throw fail(`resources 必须是数组，最多 ${RESOURCE_COUNT} 个`);
 const resources=raw.map((item,index)=>{if(typeof item==='string')item={url:item};if(!item||typeof item!=='object')throw fail(`resources[${index}] 无效`);if(item.url){let url;try{url=new URL(item.url);}catch{throw fail(`resources[${index}].url 无效`);}if(!['http:','https:'].includes(url.protocol))throw fail('资源 URL 仅支持 HTTP/HTTPS');return {url:url.href,name:String(item.name||path.basename(url.pathname)||`resource-${index+1}`).slice(0,120)};}if(item.data){if(typeof item.data!=='string'||item.data.length>BODY_LIMIT)throw fail(`resources[${index}].data 无效`);return {data:item.data,name:String(item.name||`resource-${index+1}`).slice(0,120)};}throw fail(`resources[${index}] 需要 url 或 base64 data`);});
 return {model:model.modelName,module:model.id,prompt,resources,ratio:model.id==='runninghub'&&ratio==='Auto'?'1:1':ratio,quality,duration};
}
function safeName(value,index){const ext=path.extname(value).slice(0,10),base=path.basename(value,ext).replace(/[^\w.-]+/g,'_').slice(0,70)||`resource-${index+1}`;return base+(ext||'.bin');}
function resourceTransport(value){return {url:value,headers:{}};}
async function materializeOne(item,index,dir){let file=path.join(dir,safeName(item.name,index));if(item.data){let value=item.data;const m=/^data:[^;,]+;base64,(.*)$/s.exec(value);if(m)value=m[1];let buffer;try{buffer=Buffer.from(value,'base64');}catch{throw fail(`resources[${index}].data 不是有效 base64`);}if(!buffer.length||buffer.length>RESOURCE_LIMIT)throw fail(`resources[${index}] 大小无效`,413);await fs.writeFile(file,buffer);}else{const transport=resourceTransport(item.url),response=await fetch(transport.url,{headers:transport.headers,redirect:'follow',signal:AbortSignal.timeout(600000)});if(!response.ok)throw fail(`资源 ${index+1} 下载失败（HTTP ${response.status}）`,422);const length=Number(response.headers.get('content-length')||0);if(length>RESOURCE_LIMIT)throw fail(`资源 ${index+1} 超过 100MB`,413);const buffer=Buffer.from(await response.arrayBuffer());if(!buffer.length||buffer.length>RESOURCE_LIMIT)throw fail(`资源 ${index+1} 大小无效`,413);if((response.headers.get('content-type')||'').split(';')[0].toLowerCase()==='image/jpeg')file=file.replace(/\.[^.\\/]+$/,'')+'.jpg';await fs.writeFile(file,buffer);}return{...item,path:file};}
async function materialize(resources,dir){await fs.mkdir(dir,{recursive:true});const concurrency=Math.max(1,Math.min(resources.length,Number(process.env.RH_RESOURCE_CONCURRENCY)||4)),out=new Array(resources.length);let next=0;await Promise.all(Array.from({length:concurrency},async()=>{while(true){const index=next++;if(index>=resources.length)return;out[index]=await materializeOne(resources[index],index,dir);}}));return out;}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function restoreInput(root,job){
 const model=moduleForModel(job.parameters?.model);if(!model)throw new Error(`无法恢复未知模型 ${job.parameters?.model||''}`);
 const resourceDir=path.join(root,job.id,'resources'),resources=[];
 try{for(const name of await fs.readdir(resourceDir)){const file=path.join(resourceDir,name),stat=await fs.stat(file);if(stat.isFile())resources.push({name,path:file});}}catch(e){if(e.code!=='ENOENT')throw e;}
 if(resources.length!==(job.parameters?.resourceCount||0))throw new Error(`恢复素材不完整：需要 ${job.parameters?.resourceCount||0} 个，实际 ${resources.length} 个`);
 return{model:model.modelName,module:model.id,prompt:job.parameters.prompt,resources,ratio:job.parameters.ratio,quality:job.parameters.quality,duration:job.parameters.duration};
}
async function startRunowApi({apiKey='',validateApiKey,root,selectWorkbench,run,getCapacity,port=32190,host='0.0.0.0',sameAccountRetryLimit=2,sameAccountRetryMs=2000}){
 await fs.mkdir(root,{recursive:true});const jobs=new Map(),keys=new Map(),busy=new Set(),recovered=[];
 const persist=async job=>{const clean={...job};delete clean.reservation;const temp=path.join(root,job.id+'.json.tmp'),file=path.join(root,job.id+'.json');await fs.writeFile(temp,JSON.stringify(clean,null,2));await fs.rename(temp,file);};
 for(const name of await fs.readdir(root)){if(!/^[a-f0-9-]{36}\.json$/.test(name))continue;try{const job=JSON.parse(await fs.readFile(path.join(root,name),'utf8'));if(!['completed','failed','review-required'].includes(job.status)&&(job.projectUrl||job.upstreamTaskId)){job.status='review-required';job.error='服务中断前已有上游项目，请核对原任务；未重新提交。';job.updatedAt=new Date().toISOString();await persist(job);}else if(!['completed','failed','review-required'].includes(job.status)){job.status='queued';job.error='服务重启，原任务已自动恢复排队';if(job.parameters?.model!=='seedance2.5')job.accountId=undefined;job.projectUrl=undefined;job.updatedAt=new Date().toISOString();await persist(job);recovered.push(job);}jobs.set(job.id,job);if(job.idempotencyKey)keys.set(job.idempotencyKey,job.id);}catch{}}
 const publicJob=j=>({id:j.id,model:j.parameters?.model||MODEL_NAME,status:j.status,accountId:j.accountId,projectUrl:j.projectUrl,upstreamTaskId:j.upstreamTaskId,reviewRequired:j.status==='review-required',parameters:j.parameters,quota:j.quota,attempts:j.attempts||[],createdAt:j.createdAt,updatedAt:j.updatedAt,error:j.error,statusUrl:`/api/v1/videos/${j.id}`,fileUrl:`/api/v1/videos/${j.id}/file`});
 const runJob=async(job,input,resources,target)=>{
  if(!target){const deadline=Date.now()+10800000;while(!target&&Date.now()<deadline){const candidate=await selectWorkbench({module:input.module,...(job.accountId?{accountId:job.accountId}:{})});if(candidate&&!busy.has(candidate.key))target=candidate;else{candidate?.reservation?.release?.();await sleep(5000);}}if(!target){job.status='failed';job.error='服务重启后恢复排队超过 3 小时';job.updatedAt=new Date().toISOString();await persist(job);return;}job.reservation=target.reservation;busy.add(target.key);}
  let current=target,sameAccountRetries=0;const attempted=new Set([target.key]);
  try{
   while(current){
    try{
     job.status='running';job.accountId=current.key;job.projectUrl=undefined;job.error=undefined;job.updatedAt=new Date().toISOString();await persist(job);
     const result=await run({target:current,input:{...input,resources},jobDir:path.join(root,job.id),onStatus:status=>{job.status=status;job.updatedAt=new Date().toISOString();},onAccepted:async projectUrl=>{job.projectUrl=projectUrl;job.updatedAt=new Date().toISOString();await persist(job);}});
     const stat=await fs.stat(result.file);if(path.dirname(path.resolve(result.file))!==path.resolve(root,job.id)||!stat.size)throw new Error('输出视频无效');
     job.file=path.basename(result.file);job.status='completed';job.quota=current.reservation.commit()||current.reservation.info?.();break;
    }catch(e){
     job.attempts.push({accountId:current.key,error:String(e.message||'任务失败').slice(0,500),at:new Date().toISOString()});
     if(e.projectUrl)job.projectUrl=e.projectUrl;if(e.taskId)job.upstreamTaskId=e.taskId;
     if(e.submissionUncertain||e.directCommitted){job.quota=current.reservation.exhaust?.()||current.reservation.commit?.()||current.reservation.info?.();busy.delete(current.key);job.status='review-required';job.error=`上游任务可能已提交，已停止自动重发；请先核对原任务。${e.taskId?` 任务 ID：${e.taskId}。`:''}${e.message?` ${String(e.message).slice(0,700)}`:''}`;break;}
     if(e.retrySameAccount&&sameAccountRetries<sameAccountRetryLimit){sameAccountRetries++;job.status='queued';job.error='生成浏览器临时异常，保持账号锁并重试原任务';job.updatedAt=new Date().toISOString();await persist(job);await sleep(sameAccountRetryMs);continue;}
     if(e.exhaustAccount&&current.reservation.exhaust){job.quota=current.reservation.exhaust()||current.reservation.info?.();busy.delete(current.key);job.status='retrying';job.updatedAt=new Date().toISOString();await persist(job);const next=await selectWorkbench({module:input.module,exclude:[...attempted]});if(next){attempted.add(next.key);current=next;job.reservation=next.reservation;busy.add(next.key);continue;}}
     else if(e.retryAccount){job.quota=current.reservation.release()||current.reservation.info?.();busy.delete(current.key);job.status='retrying';job.error=`账号 ${current.key} 提交未入队，正在切换账号`;job.updatedAt=new Date().toISOString();await persist(job);const next=await selectWorkbench({module:input.module,exclude:[...attempted]});if(next){attempted.add(next.key);current=next;job.reservation=next.reservation;busy.add(next.key);continue;}}
     else job.quota=current.reservation.release()||current.reservation.info?.();
     job.status='failed';job.error=(attempted.size>1?`已自动切换并尝试 ${attempted.size} 个账号；最后错误：`:'')+String(e.message||'任务失败').slice(0,1000);break;
    }
   }
  }catch(e){if(current&&job.status!=='completed'&&job.status!=='failed'){job.quota=current.reservation.release()||current.reservation.info?.();job.status='failed';job.error=String(e.message||'任务失败').slice(0,1000);}}
  finally{job.updatedAt=new Date().toISOString();if(current)busy.delete(current.key);try{await persist(job);}catch{job.status='failed';job.error='任务状态持久化失败';}}
 };
 const compat=require('./video-compat');
 const server=http.createServer(async(req,res)=>{
  let compatible=false;
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, Idempotency-Key, Authorization');res.setHeader('Access-Control-Expose-Headers','Content-Disposition');
  const send=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(compatible&&value.statusUrl?compat.video(value):value));};
  try{
   if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}const url=new URL(req.url,'http://127.0.0.1');
   const bearer=/^Bearer ([^\s]+)$/.exec(req.headers.authorization||'')?.[1]||'';
   if (validateApiKey ? !validateApiKey(bearer) : apiKey && req.headers.authorization !== 'Bearer ' + apiKey) {
    res.setHeader('WWW-Authenticate', 'Bearer');
    return send(401, {error: {message: '需要有效的视频 API 密钥'}});
   }
   compatible=/^\/v1\/(models|videos(?:\/[a-f0-9-]{36}(?:\/content)?)?)$/.test(url.pathname);
   if(compatible){
    if(url.pathname==='/v1/models'&&req.method==='GET')return send(200,{object:'list',data:[{id:MODEL_ID,object:'model',created:0,owned_by:'local',...parameters,referenceImage:false}]});
    url.pathname='/api'+url.pathname.replace(/\/content$/,'/file');
   }
   if(url.pathname==='/api/v1/capacity'&&req.method==='GET'){const requested=String(url.searchParams.get('model')||MODEL_NAME),model=moduleForModel(requested);if(!model)throw fail('model 无效');const value=getCapacity?await getCapacity({module:model.id,model:model.modelName}):{total:0,busy:0,available:0};return send(200,{module:model.id,model:model.modelName,total:Math.max(0,Number(value.total)||0),busy:Math.max(0,Number(value.busy)||0),available:Math.max(0,Number(value.available)||0)});}
   if((url.pathname==='/api/v1/runow/videos'||url.pathname==='/api/v1/videos')&&req.method==='POST'){
    if(!compatible&&!(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))throw fail('Content-Type 必须是 application/json',415);
    const input=normalize(compatible?await compat.input(req,jsonBody):await jsonBody(req)),fingerprint=crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex'),idempotencyKey=req.headers['idempotency-key'];
    if(idempotencyKey&&!/^[\w-]{8,100}$/.test(idempotencyKey))throw fail('Idempotency-Key 格式无效');
    if(idempotencyKey&&keys.has(idempotencyKey)){const old=jobs.get(keys.get(idempotencyKey));if(old.fingerprint!==fingerprint)throw fail('同一幂等键对应不同请求',409);if(old.status!=='failed')return send(202,publicJob(old));keys.delete(idempotencyKey);}
    const target=await selectWorkbench({module:input.module});if(!target)throw fail(`当前没有可用的 ${input.model} 账号`,429);if(busy.has(target.key)){target.reservation.release();throw fail('所选账号已有进行中的接口任务，请重试以选择其他账号',409);}
    const id=crypto.randomUUID(),jobDir=path.join(root,id);await fs.mkdir(jobDir);let resources;
    try{resources=await materialize(input.resources,path.join(jobDir,'resources'));}catch(e){target.reservation.release();await fs.rm(jobDir,{recursive:true,force:true});throw e;}
    const now=new Date().toISOString(),job={id,status:'queued',accountId:target.key,parameters:{model:input.model,prompt:input.prompt,ratio:input.ratio,quality:input.quality,duration:input.duration,resourceCount:resources.length},quota:target.reservation.info?.(),attempts:[],createdAt:now,updatedAt:now,idempotencyKey,fingerprint,reservation:target.reservation};
    busy.add(target.key);jobs.set(id,job);if(idempotencyKey)keys.set(idempotencyKey,id);try{await persist(job);}catch(e){busy.delete(target.key);jobs.delete(id);if(idempotencyKey)keys.delete(idempotencyKey);target.reservation.release();throw e;}send(202,publicJob(job));
    setImmediate(()=>runJob(job,input,resources,target));return;
   }
   const m=/^\/api\/v1\/(?:runow\/)?videos\/([a-f0-9-]{36})(\/file)?$/.exec(url.pathname);if(m&&req.method==='GET'){const job=jobs.get(m[1]);if(!job)throw fail('任务不存在',404);if(!m[2])return send(200,publicJob(job));if(job.status==='failed')throw fail(job.error||'视频生成失败',409);if(job.status!=='completed')throw fail('视频尚未完成',409);const file=path.join(root,job.id,job.file),stat=await fs.stat(file);res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':stat.size,'Content-Disposition':`attachment; filename="${job.id}.mp4"`,'Cache-Control':'no-store'});createReadStream(file).pipe(res);return;}
   if(url.pathname==='/api/v1/models'&&req.method==='GET')return send(200,{object:'list',data:Object.values(MODULES).map(m=>({id:m.modelName,slug:m.modelId,object:'model',module:m.id,status:m.status,...parameters,defaultDuration:m.defaultDuration,capabilities:['text-to-video','image-to-video','audio-reference','video-reference']}))});
   if((url.pathname==='/api/v1/runow/health'||url.pathname==='/api/v1/health')&&req.method==='GET')return send(200,{ok:true,service:'video-generation',model:MODEL_NAME,modelId:MODEL_ID,dailyLimit:1});
   throw fail('接口或方法不存在',404);
  }catch(e){if(!res.headersSent)send(e.status||500,{error:{message:e.status?e.message:'接口内部错误'}});else res.destroy();}
 });
 server.requestTimeout=60000;server.headersTimeout=15000;server.isWorkbenchBusy=key=>busy.has(key);
 return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.removeListener('error',reject);for(const job of recovered)setImmediate(async()=>{try{const input=await restoreInput(root,job);await runJob(job,input,input.resources,null);}catch(e){job.status='failed';job.error=`任务自动恢复失败：${String(e.message||e).slice(0,900)}`;job.updatedAt=new Date().toISOString();await persist(job).catch(()=>{});}});server.recoveredJobs=recovered.length;resolve(server);});});
}
module.exports={startRunowApi,normalize,materialize,resourceTransport,restoreInput,MODULE_ID,MODULE_NAME,MODEL_ID,MODEL_NAME};




