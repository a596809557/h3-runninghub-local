'use strict';
const {randomUUID}=require('node:crypto');
const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');

const ORIGIN='https://www.runninghub.ai';
const BINDING_ID='2103076210080342018';
const SKU_ID='2102602670923161601';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// International H3 lists eight concrete ratios. Auto is a local convenience, not a wire value.
const ASPECT={Auto:'1:1 (Square)','1:1':'1:1 (Square)','2:3':'2:3 (Portrait Photo)','3:2':'3:2 (Photo)','3:4':'3:4 (Portrait Standard)','4:3':'4:3 (Standard)','9:16':'9:16 (Portrait Widescreen)','16:9':'16:9 (Widescreen)','21:9':'21:9 (Ultrawide)'};
const RESOLUTION={'480p':'480p','768p':'0.346020761246','1080p':'1080p'};
const MIME={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.mov':'video/quicktime','.mp3':'audio/mpeg','.wav':'audio/wav','.m4a':'audio/mp4'};
const originFor=wc=>wc.origin||ORIGIN;
async function retryTransient(operation,{attempts=3,baseDelay=1000}={}){let last;for(let attempt=1;attempt<=attempts;attempt++){try{return await operation();}catch(error){last=error;const transient=/(?:UNKNOWN_ERROR|系统繁忙|稍后重试|请求频繁|temporar|timeout|network|fetch failed)/i.test(String(error.message||''));if(!transient||attempt===attempts)throw error;await sleep(baseDelay*attempt);}}throw last;}
function browserContextRequired(value){return /(?:browser|浏览器|page\s*context|页面上下文|active\s*project|项目上下文|referer|csrf|origin|环境校验|风险验证)/i.test(String(value||''));}
function responseUnknown(value){return /(?:fetch failed|network|timeout|timed out|abort|socket|ECONN|EPIPE|UND_ERR)/i.test(String(value||''));}

const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const hmac=(key,value,encoding)=>crypto.createHmac('sha256',key).update(value).digest(encoding);
function signCosPut(credentials,key,body,mime,now=new Date()){
 const region=credentials.region,host=`${credentials.bucket}.cos.${region}.myqcloud.com`,amzDate=now.toISOString().replace(/[:-]|\.\d{3}/g,''),date=amzDate.slice(0,8),payloadHash=sha256(body),canonicalUri='/'+key.split('/').map(encodeURIComponent).join('/'),query='x-id=PutObject';
 const headers={host,'x-amz-acl':'public-read','x-amz-content-sha256':payloadHash,'x-amz-date':amzDate,'x-amz-security-token':credentials.sessionToken},signed=Object.keys(headers).sort(),canonicalHeaders=signed.map(name=>`${name}:${String(headers[name]).trim()}\n`).join(''),canonicalRequest=['PUT',canonicalUri,query,canonicalHeaders,signed.join(';'),payloadHash].join('\n'),scope=`${date}/${region}/s3/aws4_request`,stringToSign=['AWS4-HMAC-SHA256',amzDate,scope,sha256(canonicalRequest)].join('\n');
 const kDate=hmac('AWS4'+credentials.secretKey,date),kRegion=hmac(kDate,region),kService=hmac(kRegion,'s3'),kSigning=hmac(kService,'aws4_request'),signature=hmac(kSigning,stringToSign,'hex');
 return {url:`https://${host}${canonicalUri}?${query}`,headers:{'content-type':mime,...Object.fromEntries(Object.entries(headers).filter(([name])=>name!=='host')),authorization:`AWS4-HMAC-SHA256 Credential=${credentials.accessKey}/${scope}, SignedHeaders=${signed.join(';')}, Signature=${signature}`}};
}

async function uploadResources(wc,resources){
 if(!resources.length)return {imageUrls:[],videoUrls:[],audioUrls:[]};
 const credentials=await post(wc,'/api/storage/getCredentials',{scene:'qc'}),out={imageUrls:[],videoUrls:[],audioUrls:[]};
 for(const resource of resources){
  const body=await fs.promises.readFile(resource.path),ext=path.extname(resource.name||resource.path).toLowerCase()||'.bin',mime=MIME[ext]||'application/octet-stream',key=`${credentials.identify}/uploads/${randomUUID().replace(/-/g,'')}${ext}`,signed=signCosPut(credentials,key,body,mime),response=await wc.session.fetch(signed.url,{method:'PUT',headers:signed.headers,body});
  if(!response.ok)throw new Error(`参考资源上传失败（HTTP ${response.status}）`);
  const url=`https://${credentials.cdnDomain}/${key}`;
  if(mime.startsWith('image/'))out.imageUrls.push(url);else if(mime.startsWith('video/'))out.videoUrls.push(url);else if(mime.startsWith('audio/'))out.audioUrls.push(url);else throw new Error(`不支持的参考资源类型：${ext}`);
 }
 return out;
}

const REFERENCE_SLOTS={imageUrls:['refImage1','refImage2','refImage3','refImage4','refImage5','refImage6','refImage7','refImage8','refImage9'],videoUrls:['refVideo1','refVideo2','refVideo3'],audioUrls:['refAudio1','refAudio2','refAudio3']};
function mapUploadedParams(uploaded){
 const params={};
 for(const [kind,slots] of Object.entries(REFERENCE_SLOTS)){
  const urls=Array.isArray(uploaded?.[kind])?uploaded[kind]:[];
  if(urls.length>slots.length)throw new Error(`${kind} 超过当前模型支持数量：最多 ${slots.length} 个`);
  urls.forEach((url,index)=>{params[slots[index]]=url;});
 }
 return params;
}

async function accessToken(wc){
 const values=await wc.session.cookies.get({url:originFor(wc),name:'Rh-Accesstoken'}),token=values[0]?.value;
 if(!token)throw new Error('账号登录令牌不存在，请重新登录');
 return token;
}

async function post(wc,pathname,payload,referrer){
 const origin=originFor(wc),page=referrer||wc.getURL(),token=await accessToken(wc),headers={accept:'application/json, text/plain, */*','accept-language':'zh-CN',origin,referer:page,'content-type':'application/json',authorization:`Bearer ${token}`,'user-language':'zh_CN','x-rh-lang':'zh','user-agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) RunningHubAccounts/0.1.0 Chrome/152.0.7977.169 Electron/44.10.1 Safari/537.36','sec-ch-ua':'"Not?A_Brand";v="24", "Chromium";v="152"','sec-ch-ua-mobile':'?0','sec-ch-ua-platform':'"Windows"','sec-fetch-dest':'empty','sec-fetch-mode':'cors','sec-fetch-site':'same-origin'},body=JSON.stringify(payload),result=wc.browserPost?await wc.browserPost(origin+pathname,headers,body):null,response=result?null:await wc.session.fetch(origin+pathname,{method:'POST',credentials:'include',referrer:page,headers,body}),status=result?.status??response.status,text=result?.text??await response.text(),ok=result?.ok??response.ok;let value;try{value=JSON.parse(text);}catch{throw new Error(`内部接口 ${pathname} 返回非 JSON（HTTP ${status}）`);}
 if(!ok||value.code!==0){const message=value.msg||value.message||value.errorMessages?.join?.('；')||`HTTP ${status}`;throw new Error(`内部接口 ${pathname} 失败：${message}`);}
 return value.data;
}

async function inspectFreeVideoAllowanceDirect(wc){
 const summary=await post(wc,'/api/welfare/summary',{issue:false}),free=summary?.freeVideo,remaining=Number(free?.remaining),limit=Number(free?.total),used=Number(free?.used);
 if(!Number.isFinite(remaining))throw new Error('额度接口未返回有效的免费视频剩余次数');
 return {remaining,limit:Number.isFinite(limit)?limit:null,used:Number.isFinite(used)?used:null,source:'cookie-api'};
}

function findMediaUrl(value){
 if(typeof value==='string'&&/^https?:\/\//i.test(value)&&/\.(?:mp4|webm)(?:\?|$)/i.test(value))return value;
 if(Array.isArray(value)){for(const item of value){const hit=findMediaUrl(item);if(hit)return hit;}}
 else if(value&&typeof value==='object'){for(const item of Object.values(value)){const hit=findMediaUrl(item);if(hit)return hit;}}
 return null;
}

async function resolveModel(wc){
 if(originFor(wc)===ORIGIN)return {bindingId:BINDING_ID,skuId:SKU_ID};
 const message='当前模型暂不可用，任务未提交。';
 if(originFor(wc)!=='https://www.runninghub.cn')throw Error(message);
 const catalog=await post(wc,'/qc-service/api/qc/v2/models',{categoryIds:['VIDEO']}).catch(()=>{throw Error(message)});
 const rows=(catalog?.categories?.VIDEO||[]).flatMap(group=>group.children||[group]);
 const hits=rows.filter(r=>r.type==='model'&&[r.name,r.skuNameEn].some(n=>String(n).trim().toLowerCase()==='minimax h3 rh enhanced multi-reference'));
 if(hits.length!==1||![hits[0].bindingId,hits[0].skuId].every(v=>typeof v==='string'&&/^\d+$/.test(v)))throw Error(message);
 return {bindingId:hits[0].bindingId,skuId:hits[0].skuId};
}
async function runRunowDirect(wc,{prompt,resources=[],ratio,quality,duration,onStatus=()=>{},onAccepted=async()=>{},timeoutMs=40*60*1000}){
 let committedTask=false,commitAttempted=false,taskId='',projectUrl='';
 try{
 onStatus('filling');
 const model=await resolveModel(wc);
 const uploaded=await uploadResources(wc,resources);
 const projectName=String(prompt).replace(/\s+/g,' ').trim().slice(0,80)||'API 视频任务';
 let project;try{project=await retryTransient(()=>post(wc,'/qc-service/task/quick-creation/v2/canvas/project/create',{name:projectName}),{attempts:4});}catch(error){if(/(?:UNKNOWN_ERROR|系统繁忙|稍后重试|请求频繁|temporar|timeout|network|fetch failed)/i.test(String(error.message||'')))error.retryAccount=true;throw error;}
 const projectId=String(project.projectId);projectUrl=`${originFor(wc)}/runow/${projectId}?view=chat`;
 const pageData=await post(wc,'/qc-service/task/quick-creation/v2/canvas/page/list',{projectId},projectUrl);
 const pageId=String(pageData.pages?.find(page=>page.isDefault)?.pageId||pageData.pages?.[0]?.pageId||'');
 if(!pageId)throw new Error('内部接口未返回项目页面 ID');
 // RunningHub now validates the active browser project context at commit time.
 // A Referer header supplied to fetch cannot replace a real page navigation, so
 // activate the newly-created project before prepare/commit.
 if(typeof wc.loadURL==='function'){
  onStatus('opening-project');
  await wc.loadURL(projectUrl);
  await sleep(2500);
 }
 const params={prompt,aspectRatio:ASPECT[ratio]||ratio,resolution:RESOLUTION[quality]||quality,duration,audioMode:'native',creationMode:'multimodal',...mapUploadedParams(uploaded)};
 const createRequest={categoryId:'VIDEO',params,...model,generateCount:1,projectId,pageId,clientRequestId:randomUUID()};
 let prepared;
 try{prepared=await post(wc,'/qc-service/task/quick-creation/prepare',createRequest,projectUrl);}
 catch(error){error.directStage='prepare';if(/(?:积分不足|余额不足|insufficient\s+(?:points|credits|balance))/i.test(String(error.message||'')))error.retryAccount=true;throw error;}
 const fee=prepared.feePreview||{};
 if(fee.passed===false||(!fee.free&&(Number(fee.requiredRhAmount||0)>0||Number(fee.requiredCashAmount||0)>0))){const error=new Error(`当前生成需要 ${fee.requiredRhAmount||fee.requiredCashAmount||'付费额度'}，已将该账号今日额度设为 0`);error.exhaustAccount=true;throw error;}
 if(fee.free!==true||fee.passed!==true||![fee.requiredRhAmount,fee.requiredCashAmount].every(v=>v==null||Number(v)===0)){const e=new Error('未确认本次生成免费，任务未提交。');e.noFallback=true;throw e;}
 let committed;
 commitAttempted=true;
 try{committed=await post(wc,'/qc-service/task/quick-creation/commit',{prepareToken:prepared.prepareToken,createRequest,quoteId:prepared.quoteId},projectUrl);}
 catch(error){const message=String(error.message||'');error.projectUrl=projectUrl;if(/(?:每日免费视频.*(?:用完|0\s*\/\s*1)|免费.*额度.*(?:用完|不足))/i.test(message)){error.exhaustAccount=true;error.directStage='commit-rejected';}else if(/(?:多次生成均未入队成功|未入队|入队失败|稍后重试|请求频繁|系统繁忙|queue|busy|retry)/i.test(message)){error.retryAccount=true;error.directStage='commit-rejected';}else if(browserContextRequired(message)){error.browserRequired=true;error.directStage='commit-rejected';}else if(responseUnknown(message)){error.submissionUncertain=true;error.noFallback=true;error.directStage='commit-uncertain';}else{error.noFallback=true;error.directStage='commit-rejected-unknown';}throw error;}
 taskId=String(committed.taskId||'');if(!taskId){const error=new Error('提交接口返回成功但没有任务 ID，请核对原项目后再处理');error.submissionUncertain=true;error.noFallback=true;error.directStage='commit-uncertain';error.projectUrl=projectUrl;throw error;}
 committedTask=true;
 await onAccepted(projectUrl);onStatus('generating');
 const deadline=Date.now()+timeoutMs;
 while(Date.now()<deadline){
  const list=await post(wc,'/qc-service/task/quick-creation/batchStatus',{taskIds:[taskId]},projectUrl),task=Array.isArray(list)?list[0]:list?.[0]||list;
  const status=String(task?.taskStatus||'').toUpperCase(),media=findMediaUrl(task?.outputList||task);
  if(media)return {sourceUrl:media,projectUrl,taskId};
  if(/FAIL|CANCEL|ERROR/.test(status))throw new Error(task?.taskResultDesc||task?.errorMessage||`生成任务失败：${status}`);
  await sleep(2000);
 }
 throw new Error('等待内部接口返回视频结果超时');
 }catch(error){error.directCommitted=committedTask;if(projectUrl&&!error.projectUrl)error.projectUrl=projectUrl;if(taskId&&!error.taskId)error.taskId=taskId;if(!error.directStage)error.directStage=commitAttempted?'commit':'pre-commit';if(!error.submissionUncertain&&!committedTask&&browserContextRequired(error.message))error.browserRequired=true;throw error;}
}

module.exports={resolveModel,runRunowDirect,post,inspectFreeVideoAllowanceDirect,browserContextRequired,responseUnknown,findMediaUrl,uploadResources,mapUploadedParams,signCosPut,ASPECT,RESOLUTION,BINDING_ID,SKU_ID};
