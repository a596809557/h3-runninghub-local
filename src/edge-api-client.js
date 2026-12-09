'use strict';
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {patchDolaCompletionBody,completionDuration}=require('./dola-duration');

const EDGE=process.env.RUNOW_EDGE_PATH||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function profileHasCookies(dir){return ['Default/Cookies','Default/Network/Cookies'].some(rel=>fs.existsSync(path.join(dir,...rel.split('/'))));}
async function cleanupStaleEdgeSessions(root){
 const base=path.resolve(root,'edge-sessions');
 await fsp.mkdir(base,{recursive:true});
 let removed=0;
 const queue=(await fsp.readdir(base,{withFileTypes:true})).filter(entry=>entry.isDirectory());
 await Promise.all(Array.from({length:Math.min(4,queue.length)},async()=>{
  while(queue.length){
   const entry=queue.shift(),target=path.resolve(base,entry.name);
   if(target===base||!target.startsWith(base+path.sep))continue;
   try{
    await fsp.rm(target,{recursive:true,force:true,maxRetries:3,retryDelay:200});
    removed++;
   }catch{}
  }
 }));
 return removed;
}
const dolaFetchPatterns=()=>[{urlPattern:'*sharedworker.js*',requestStage:'Request'},{urlPattern:'*s1-conversation-list-v2*.js',requestStage:'Request'},{urlPattern:'*s2-lib-socket-client-worker*.js',requestStage:'Request'},{urlPattern:'*s2-language-reconciliation*.js',requestStage:'Request'},{urlPattern:'*or.ad83662fbd.js',requestStage:'Request'},{urlPattern:'*dola.com/im/*',requestStage:'Request'},{urlPattern:'*dola.com/chat/completion*',requestStage:'Request'}];
class CdpPage{
 constructor({account,root,onCookies,onEvent,startUrl,defaultDomain,headless=true,mobile=false,visibleWindow=false,dolaWorkerFallback=false,dolaDuration=0,profileTemplate,profileDir,forceCookies=false}){this.account=account;this.root=root;this.onCookies=onCookies;this.onEvent=onEvent;this.startUrl=startUrl||'https://www.runninghub.ai/runow/home?mode=video&model=grp_5947bf0b6892';this.defaultDomain=defaultDomain||'.runninghub.ai';this.headless=headless;this.mobile=mobile;this.visibleWindow=visibleWindow;this.dolaWorkerFallback=dolaWorkerFallback;this.dolaDuration=Number(dolaDuration)||0;this.profileTemplate=profileTemplate;this.profileDir=profileDir;this.forceCookies=Boolean(forceCookies);this.seq=0;this.pending=new Map();this.responseCapture=new Map();}
 async cleanupSessionDir(){
  if(this.persistentProfile||!this.sessionDir)return false;
  const base=path.resolve(this.root,'edge-sessions'),target=path.resolve(this.sessionDir);
  if(target===base||!target.startsWith(base+path.sep))return false;
  for(let attempt=1;attempt<=8;attempt++){
   try{await fsp.rm(target,{recursive:true,force:true,maxRetries:2,retryDelay:150});return true;}
   catch(error){if(!['EBUSY','EPERM','ENOTEMPTY'].includes(error?.code)||attempt===8)throw error;await sleep(250*attempt);}
  }
  return false;
 }
 async start(){
  // Each request gets an isolated profile; stale Chromium child processes must not
  // block a subsequent account run on the same profile lock.
  const persistent=Boolean(this.profileDir),dir=this.profileDir||path.join(this.root,'edge-sessions',`${this.account.id}-${process.pid}-${Date.now()}`),active=path.join(dir,'DevToolsActivePort');this.persistentProfile=persistent;this.sessionDir=dir;
  if(this.profileTemplate&&fs.existsSync(this.profileTemplate))await fsp.cp(this.profileTemplate,dir,{recursive:true,force:true});else await fsp.mkdir(dir,{recursive:true});
  await fsp.rm(active,{force:true}).catch(()=>{});
  const launch=[...(this.headless?['--headless=new','--disable-gpu']:[this.visibleWindow?'--window-position=80,80':'--window-position=-32000,-32000']),'--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disk-cache-size=16777216','--media-cache-size=8388608','--no-first-run','--no-default-browser-check','--disable-blink-features=AutomationControlled','--window-size=1280,900','--remote-debugging-port=0',`--user-data-dir=${dir}`,...((this.profileTemplate||persistent)?['--profile-directory=Default']:[]),'about:blank'];
  this.child=spawn(EDGE,launch,{stdio:'ignore',windowsHide:!this.visibleWindow});this.child.once('exit',()=>{if(persistent){require('./profile-cache').trimProfile(path.dirname(path.resolve(this.root)),dir).catch(e=>console.warn('Edge 缓存清理：'+e.message));}else this.cleanupSessionDir().catch(()=>{});});
  const deadline=Date.now()+20000;while(Date.now()<deadline&&!fs.existsSync(active))await sleep(100);if(!fs.existsSync(active))throw new Error('等待 Edge 调试端口超时');
 const [port]=String(await fsp.readFile(active,'utf8')).trim().split(/\r?\n/);let target;while(Date.now()<deadline){try{const list=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();target=list.find(x=>x.type==='page'&&x.url==='about:blank')||list.find(x=>x.type==='page');if(target)break;}catch{}await sleep(100);}if(!target)throw new Error('Edge 页面连接失败');
  try{this.browserWebSocketUrl=(await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl;}catch{}
  this.ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{this.ws.onopen=resolve;this.ws.onerror=()=>reject(new Error('Edge CDP 连接失败'));});this.ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Target.attachedToTarget'&&/worker/i.test(m.params?.targetInfo?.type||'')){const sid=m.params.sessionId;(async()=>{await this.send('Runtime.enable',{},sid);await this.send('Network.enable',{},sid);await this.send('Log.enable',{},sid);if(this.dolaWorkerFallback)await this.send('Fetch.enable',{patterns:dolaFetchPatterns()},sid);await this.send('Runtime.runIfWaitingForDebugger',{},sid);})().catch(()=>{});}if(m.method==='Fetch.requestPaused'){this.handlePausedRequest(m.params,m.sessionId).catch(error=>{this.onEvent?.('Dola.runtimePatchError',{url:m.params.request?.url,error:String(error?.message||error)});this.send('Fetch.continueRequest',{requestId:m.params.requestId},m.sessionId).catch(()=>{});});}if(m.method==='Network.responseReceived'&&/\/im\/chain\/single|\/im\/message\/send_rate_limit|\/samantha\/chat|\/chat\/completion|\/im\/conversation\/create|\/alice\/im\/launch/.test(m.params?.response?.url||''))this.responseCapture.set(m.params.requestId,{url:m.params.response.url,status:m.params.response.status,sessionId:m.sessionId});if(m.method==='Network.loadingFinished'&&this.responseCapture.has(m.params?.requestId)){const meta=this.responseCapture.get(m.params.requestId);this.responseCapture.delete(m.params.requestId);this.send('Network.getResponseBody',{requestId:m.params.requestId},meta.sessionId).then(x=>this.onEvent?.('Dola.responseBody',{...meta,sessionId:void 0,body:String(x?.body||'').slice(0,2*1024*1024)})).catch(()=>{});}if(m.method==='Page.frameNavigated'&&!m.params?.frame?.parentId)this.url=m.params.frame.url;if(m.method)this.onEvent?.(m.method,m.params,m.sessionId);if(m.id&&this.pending.has(m.id)){const {resolve,reject}=this.pending.get(m.id);this.pending.delete(m.id);m.error?reject(new Error(m.error.message)):resolve(m.result);}};
  await this.send('Network.enable');await this.send('Page.enable');await this.send('Runtime.enable');await this.send('Log.enable');
  await this.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:true,flatten:true});
  if(this.dolaWorkerFallback)await this.send('Fetch.enable',{patterns:dolaFetchPatterns()});
  // Headless Edge otherwise reports a fixed 800x600 screen even when
  // --window-size is supplied. Dola's responsive sidebar can mount outside
  // its provider at that breakpoint and repeatedly tear down the composer.
  const width=this.mobile?390:1280,height=this.mobile?844:900;
  await this.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:this.mobile,screenWidth:width,screenHeight:height});
  // Dola serves a reduced/auto-exiting composer to the literal HeadlessChrome
  // UA.  Keep the isolated profile but advertise the normal Edge UA that the
  // user-facing web client uses; automation is still hidden by the launch flag.
  await this.send('Network.setUserAgentOverride',{userAgent:this.mobile?'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',acceptLanguage:'zh-CN,zh;q=0.9,en;q=0.8',platform:this.mobile?'Linux armv8l':'Win32'});
  const hasProfile=persistent&&profileHasCookies(dir);if(this.forceCookies)await this.send('Network.clearBrowserCookies');if(this.forceCookies||!hasProfile){const cookies=this.account.cookies.map(c=>({name:c.name,value:c.value,domain:c.domain||this.defaultDomain,path:c.path||'/',secure:c.secure!==false,httpOnly:!!c.httpOnly,...(c.expirationDate?{expires:c.expirationDate}:{}),...(c.sameSite&&['Strict','Lax','None'].includes(c.sameSite)?{sameSite:c.sameSite}:{})}));await this.send('Network.setCookies',{cookies});}await this.navigate(this.startUrl);await sleep(3500);return this;
 }
 send(method,params={},sessionId){const id=++this.seq;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));setTimeout(()=>{if(this.pending.delete(id))reject(new Error(`Edge CDP ${method} 超时`));},30000);});}
 async handlePausedRequest(params,sessionId){
  const url=params.request?.url||'';if(!this.dolaWorkerFallback)return this.send('Fetch.continueRequest',{requestId:params.requestId},sessionId);
  if(/\/chat\/completion(?:\?|$)/.test(url)&&this.dolaDuration===15){let body=String(params.request?.postData||'');if(!body&&params.networkId)try{body=String((await this.send('Network.getRequestPostData',{requestId:params.networkId},sessionId))?.postData||'');}catch{}const patched=patchDolaCompletionBody(body,15),verified=completionDuration(patched)===15;this.onEvent?.('Dola.durationRequestPatch',{path:'/chat/completion',duration:15,verified,changed:patched!==body});if(!verified)return this.send('Fetch.continueRequest',{requestId:params.requestId},sessionId);return this.send('Fetch.continueRequest',{requestId:params.requestId,postData:Buffer.from(patched).toString('base64')},sessionId);}
  if(/\/im\//.test(url)){
   const headers=Object.entries(params.request?.headers||{}).filter(([name])=>name.toLowerCase()!=='content-type').map(([name,value])=>({name,value:String(value)}));
   headers.push({name:'Content-Type',value:'application/json; encoding=utf-8'});
   this.onEvent?.('Dola.requestHeaderPatch',{url,contentType:'application/json; encoding=utf-8'});
   return this.send('Fetch.continueRequest',{requestId:params.requestId,headers},sessionId);
  }
  let source=url,patchConversation=false,patchSocketClient=false,patchLanguage=false,patchNovaRoute=false;if(/49d43caa840c97ea\.sharedworker\.js/.test(url))source='https://www.doubao.com/doubao/chat/scripts/workers/49d43caa840c97ea.sharedworker.js';else if(/s1-conversation-list-v2.*\.js/.test(url))patchConversation=true;else if(/s2-lib-socket-client-worker.*\.js/.test(url))patchSocketClient=true;else if(/s2-language-reconciliation.*\.js/.test(url))patchLanguage=true;else if(/or\.ad83662fbd\.js/.test(url))patchNovaRoute=true;else return this.send('Fetch.continueRequest',{requestId:params.requestId},sessionId);
  const response=await fetch(source,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw new Error(`Dola runtime fallback HTTP ${response.status}`);let bytes=Buffer.from(await response.arrayBuffer()),code=bytes.toString('utf8');if(patchConversation){const old='if(!e)throw Error("useSidebarHoverPanel must be used within SidebarHoverPanelProvider");return e',replacement='return e||{activate:()=>!1,deactivate:()=>{},retainFloatingPopover:()=>{},releaseFloatingPopover:()=>{}}';if(!code.includes(old))throw new Error('Dola sidebar runtime signature changed');code=code.replace(old,replacement);bytes=Buffer.from(code);}if(patchSocketClient){const old='primary:d,fallback:_.a',replacement='primary:_.a,fallback:_.a';if(!code.includes(old))throw new Error('Dola socket runtime signature changed');code=code.replace(old,replacement);bytes=Buffer.from(code);}if(patchLanguage){const old='reloadForLanguageChange:()=>(async e=>{',replacement='reloadForLanguageChange:()=>Promise.resolve(),originalReloadForLanguageChange:()=>(async e=>{';if(!code.includes(old))throw new Error('Dola language runtime signature changed');code=code.replace(old,replacement);bytes=Buffer.from(code);}if(patchNovaRoute){const old='P||k)return(0,U.a)(y,{headers:M});',replacement='!0)return(0,U.a)(y,{headers:M});';if(!code.includes(old))throw new Error('Dola Nova route signature changed');code=code.replace(old,replacement);bytes=Buffer.from(code);}const body=bytes.toString('base64');const result=await this.send('Fetch.fulfillRequest',{requestId:params.requestId,responseCode:200,responsePhrase:'OK',responseHeaders:[{name:'Content-Type',value:'application/javascript; charset=utf-8'},{name:'Cache-Control',value:'no-store'},{name:'Access-Control-Allow-Origin',value:'https://www.dola.com'},{name:'Access-Control-Allow-Credentials',value:'true'}],body},sessionId);this.onEvent?.('Dola.runtimePatch',{url,bytes:bytes.length});return result;
 }
 async post(url,headers,body){const allowed={};for(const [k,v] of Object.entries(headers||{}))if(!['origin','referer','user-agent','sec-ch-ua','sec-ch-ua-mobile','sec-ch-ua-platform','sec-fetch-dest','sec-fetch-mode','sec-fetch-site','cookie'].includes(k.toLowerCase()))allowed[k]=v;const expression=`(async()=>{const r=await fetch(${JSON.stringify(url)},{method:'POST',credentials:'include',headers:${JSON.stringify(allowed)},body:${JSON.stringify(body)}});return {status:r.status,ok:r.ok,text:await r.text()};})()`;const result=await this.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text||'浏览器接口执行失败');return result.result.value;}
 async evaluate(expression){const result=await this.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text||'页面脚本执行失败');return result.result.value;}
 async navigate(url){this.url=url;await this.send('Page.navigate',{url});await sleep(1200);}
 async close(){try{const all=await this.send('Network.getAllCookies');if(all?.cookies?.length)this.onCookies?.(all.cookies.map(c=>({name:c.name,value:c.value,domain:c.domain,path:c.path,secure:c.secure,httpOnly:c.httpOnly,sameSite:c.sameSite,expirationDate:c.expires>0?c.expires:undefined})));}catch{}try{if(this.browserWebSocketUrl)await new Promise(resolve=>{const ws=new WebSocket(this.browserWebSocketUrl),done=()=>{try{ws.close();}catch{}resolve()};const timer=setTimeout(done,2000);ws.onopen=()=>ws.send(JSON.stringify({id:1,method:'Browser.close'}));ws.onmessage=()=>{clearTimeout(timer);done()};ws.onclose=()=>{clearTimeout(timer);resolve()};ws.onerror=done});else await this.send('Browser.close');}catch{}try{this.ws?.close();}catch{}try{if(this.child?.exitCode===null){const exited=new Promise(resolve=>this.child.once('exit',resolve));this.child.kill();await Promise.race([exited,sleep(3000)]);}}catch{}await this.cleanupSessionDir().catch(()=>{});}
}
module.exports={CdpPage,EDGE,cleanupStaleEdgeSessions,profileHasCookies};

