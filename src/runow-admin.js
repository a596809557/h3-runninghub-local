'use strict';
const http=require('node:http');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const os=require('node:os');
const {Readable}=require('node:stream');
const Busboy=require('busboy');

const BODY_LIMIT=2*1024*1024;
async function jsonBody(req){let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>BODY_LIMIT)throw Object.assign(new Error('请求内容超过 2MB'),{status:413});chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{throw Object.assign(new Error('JSON 格式无效'),{status:400});}}
async function uploadBody(req,root){const id=crypto.randomUUID(),dir=path.join(root,id);await fsp.mkdir(dir,{recursive:true});return new Promise((resolve,reject)=>{const files=[],writes=[],bus=Busboy({headers:req.headers,limits:{files:8,fileSize:100*1024*1024,parts:10}});let failed=false;const abort=error=>{if(failed)return;failed=true;reject(error);fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});};bus.on('file',(_field,file,info)=>{const ext=path.extname(info.filename||'').slice(0,12),base=path.basename(info.filename||'resource',ext).replace(/[^\w.-]+/g,'_').slice(0,70)||'resource',name=`${String(files.length+1).padStart(2,'0')}-${base}${ext}`,target=path.join(dir,name),out=fs.createWriteStream(target,{flags:'wx'});let bytes=0;file.on('data',chunk=>bytes+=chunk.length);file.on('limit',()=>abort(Object.assign(new Error('单个参考资源不能超过 100MB'),{status:413})));const done=new Promise((ok,no)=>{out.on('finish',()=>{files.push({name,originalName:info.filename||name,mimeType:info.mimeType||'application/octet-stream',bytes});ok();});out.on('error',no);file.on('error',no);});writes.push(done);file.pipe(out);});bus.on('filesLimit',()=>abort(Object.assign(new Error('参考资源最多上传 8 个'),{status:400})));bus.on('error',abort);bus.on('finish',async()=>{if(failed)return;try{await Promise.all(writes);if(!files.length)throw Object.assign(new Error('请选择至少一个参考资源'),{status:400});resolve({id,dir,files});}catch(error){abort(error);}});req.pipe(bus);});}
function headers(){return {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};}

async function startRunowAdmin({apiKey='',apiKeys,browserLoginAvailable=true,root,pairs,accountTransfer,clearFaults,listAccounts,importCookies,syncWorkbenches,refreshHiggsfieldAccounts,setEnabled,setHiggsfieldSettings,removeAccount,openRunningHubLogin,checkRunningHubLogin,createRunningHubAccount,openHiggsfieldLogin,checkHiggsfieldLogin,createHiggsfieldAccount,openChatGPTLogin,checkChatGPTLogin,createChatGPTAccount,videoBase='http://127.0.0.1:32190',host='127.0.0.1',port=32191,uploadRoot=path.join(os.tmpdir(),'runow-admin-uploads'),moduleInfo={id:'runninghub',name:'RunningHub'},modules=[],modelInfo={id:'minimax-h3',name:'MiniMax H3'}}){
 const csrf=crypto.randomBytes(24).toString('base64url'),htmlPath=path.join(root,'renderer','runow-admin.html');await fsp.mkdir(uploadRoot,{recursive:true});
 function fetchVideo(pathname, options = {}) {
  const headers = new Headers(options.headers);
  if (apiKey) headers.set('Authorization', 'Bearer ' + apiKey);
  return fetch(videoBase + pathname, {...options, headers, redirect: 'error'});
 }
 const server=http.createServer(async(req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{...headers(),'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};
  try{
   const url=new URL(req.url,'http://127.0.0.1');
   if(req.method==='OPTIONS'){res.writeHead(204,{...headers(),'Access-Control-Allow-Methods':'GET, POST, PATCH, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Idempotency-Key, X-CSRF-Token'});return res.end();}
   if(req.method!=='GET'&&req.headers['x-csrf-token']!==csrf)throw Object.assign(new Error('管理会话校验失败，请刷新页面'),{status:403});
   if((url.pathname==='/'||url.pathname==='/admin')&&req.method==='GET'){const html=await fsp.readFile(htmlPath);res.writeHead(200,{...headers(),'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:"});return res.end(html);}
   if(url.pathname==='/api/admin/session'&&req.method==='GET')return send(200,{csrf,browserLoginAvailable,videoApi:videoBase,adminApi:`http://${host}:${port}`,module:moduleInfo,modules,model:modelInfo});
   if(url.pathname==='/api/admin/keys'&&req.method==='GET')return send(200,{keys:apiKeys.list()});
   if(url.pathname==='/api/admin/keys'&&req.method==='POST'){const input=await jsonBody(req);return send(201,apiKeys.create(input?.name));}
   const keyRevoke=/^\/api\/admin\/keys\/([a-f0-9-]{36})\/revoke$/.exec(url.pathname);
   if(keyRevoke&&req.method==='POST')return send(200,apiKeys.revoke(keyRevoke[1]));
   if(!browserLoginAvailable&&req.method==='POST'&&(url.pathname==='/api/admin/runninghub/authorize'||/^\/api\/admin\/accounts\/[a-f0-9]{32}\/runninghub-(login|check)$/.test(url.pathname)))throw Object.assign(new Error('当前服务器不支持交互式网页登录，请在本机登录后导出 Cookie 备份，再从文件导入。'),{status:503});
   if(url.pathname==='/api/admin/health'&&req.method==='GET'){let video=false;try{video=(await fetchVideo('/api/v1/runow/health',{signal:AbortSignal.timeout(3000)})).ok;}catch{}return send(200,{ok:true,videoApi:video});}
   if(url.pathname==='/api/admin/accounts'&&req.method==='GET')return send(200,{accounts:await listAccounts(url.searchParams.get('module')||undefined)});
   if(url.pathname==='/api/admin/higgsfield/authorize'&&req.method==='POST'){if(typeof createHiggsfieldAccount!=='function')throw Object.assign(new Error('Higgsfield 授权功能未启用'),{status:503});return send(201,await createHiggsfieldAccount());}
   if(url.pathname==='/api/admin/chatgpt/authorize'&&req.method==='POST'){if(typeof createChatGPTAccount!=='function')throw Object.assign(new Error('ChatGPT 授权功能未启用'),{status:503});return send(201,await createChatGPTAccount());}
   if(url.pathname==='/api/admin/runninghub/authorize'&&req.method==='POST'){if(typeof createRunningHubAccount!=='function')throw Object.assign(new Error('RunningHub 网页授权功能未启用'),{status:503});const input=await jsonBody(req),module=input.module;if(!['runninghub','runninghub-cn'].includes(module))throw Object.assign(new Error('RunningHub 版本无效'),{status:400});return send(201,await createRunningHubAccount(module));}
   if(url.pathname==='/api/admin/accounts/clear-unavailable'&&req.method==='POST'){const v=await jsonBody(req);return send(200,await clearFaults(v.module,v.ids));}
   if(/^\/api\/admin\/accounts\/backup\/(export|import)$/.test(url.pathname)&&req.method==='POST'){
    return send(200,await accountTransfer(url.pathname.split('/').pop(),await jsonBody(req)));
   }
   if(url.pathname==='/api/admin/accounts/import'&&req.method==='POST'){const input=await jsonBody(req);if(typeof input.cookies!=='string'||!input.cookies.trim())throw Object.assign(new Error('请填写 Cookie 文本或 JSON'),{status:400});if(!['runninghub','runninghub-cn','dola','chatgpt','higgsfield'].includes(input.module))throw Object.assign(new Error('导入模块无效'),{status:400});return send(201,await importCookies(input.cookies,input.module));}
   if(url.pathname==='/api/admin/accounts/sync'&&req.method==='POST')return send(200,await syncWorkbenches(url.searchParams.get('module')||undefined));
   if(url.pathname==='/api/admin/higgsfield/refresh'&&req.method==='POST'){if(typeof refreshHiggsfieldAccounts!=='function')throw Object.assign(new Error('Higgsfield 批量刷新未启用'),{status:503});return send(200,await refreshHiggsfieldAccounts());}
   const runningHubLoginMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/runninghub-login$/.exec(url.pathname);if(runningHubLoginMatch&&req.method==='POST'){if(typeof openRunningHubLogin!=='function')throw Object.assign(new Error('RunningHub 授权功能未启用'),{status:503});return send(200,await openRunningHubLogin(runningHubLoginMatch[1]));}
   const runningHubCheckMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/runninghub-check$/.exec(url.pathname);if(runningHubCheckMatch&&req.method==='POST'){if(typeof checkRunningHubLogin!=='function')throw Object.assign(new Error('RunningHub 授权检查未启用'),{status:503});return send(200,await checkRunningHubLogin(runningHubCheckMatch[1]));}
   const loginMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/higgsfield-login$/.exec(url.pathname);if(loginMatch&&req.method==='POST'){if(typeof openHiggsfieldLogin!=='function')throw Object.assign(new Error('Higgsfield 授权功能未启用'),{status:503});return send(200,await openHiggsfieldLogin(loginMatch[1]));}
   const checkLoginMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/higgsfield-check$/.exec(url.pathname);if(checkLoginMatch&&req.method==='POST'){if(typeof checkHiggsfieldLogin!=='function')throw Object.assign(new Error('Higgsfield 授权检查未启用'),{status:503});return send(200,await checkHiggsfieldLogin(checkLoginMatch[1]));}
   const higgsfieldSettingsMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/higgsfield-settings$/.exec(url.pathname);if(higgsfieldSettingsMatch&&req.method==='PATCH'){if(typeof setHiggsfieldSettings!=='function')throw Object.assign(new Error('Higgsfield 调度设置未启用'),{status:503});const input=await jsonBody(req);if(input.scheduleEnabled===undefined&&input.usageMode===undefined)throw Object.assign(new Error('至少提交一个 Higgsfield 设置'),{status:400});return send(200,await setHiggsfieldSettings(higgsfieldSettingsMatch[1],input));}
   const bind=url.pathname.match(/^\/api\/admin\/accounts\/([a-f0-9]{32})\/cli-(begin|commit|cancel|check|unbind)$/);
   if(bind&&pairs&&req.method==='POST'){
    const [,id,op]=bind,b=await jsonBody(req);
    if(op==='unbind')return send(200,await pairs.unbind(id));
    if(op==='begin')return send(200,await pairs.begin(id,b.existing===true));
    if(op==='commit')return send(200,await pairs.commit(id,b.version,b.workspace));
    if(op==='cancel'){await pairs.discard(id,b.version);return send(200,{ok:true});}
    return send(200,await pairs.check(id));
   }
   const chatLoginMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/chatgpt-login$/.exec(url.pathname);if(chatLoginMatch&&req.method==='POST')return send(200,await openChatGPTLogin(chatLoginMatch[1]));const chatCheckMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})\/chatgpt-check$/.exec(url.pathname);if(chatCheckMatch&&req.method==='POST')return send(200,await checkChatGPTLogin(chatCheckMatch[1]));
   if(url.pathname==='/api/admin/uploads'&&req.method==='POST'){const uploaded=await uploadBody(req,uploadRoot),base=`http://${host}:${port}/api/admin/uploads/${uploaded.id}`;setTimeout(()=>fsp.rm(uploaded.dir,{recursive:true,force:true}).catch(()=>{}),2*60*60*1000).unref();return send(201,{resources:uploaded.files.map(file=>({url:`${base}/${encodeURIComponent(file.name)}`,name:file.originalName,mimeType:file.mimeType,bytes:file.bytes}))});}
   const uploadedFile=/^\/api\/admin\/uploads\/([a-f0-9-]{36})\/([^/]+)$/.exec(url.pathname);
   if(uploadedFile&&req.method==='GET'){const dir=path.join(uploadRoot,uploadedFile[1]),name=path.basename(decodeURIComponent(uploadedFile[2])),file=path.join(dir,name);if(path.dirname(file)!==dir)throw Object.assign(new Error('资源路径无效'),{status:400});const stat=await fsp.stat(file).catch(()=>null);if(!stat?.isFile())throw Object.assign(new Error('参考资源不存在或已过期'),{status:404});res.writeHead(200,{...headers(),'Content-Type':'application/octet-stream','Content-Length':stat.size});return fs.createReadStream(file).pipe(res);}
   const accountMatch=/^\/api\/admin\/accounts\/([a-f0-9]{32})$/.exec(url.pathname);
   if(accountMatch&&req.method==='PATCH'){const input=await jsonBody(req);if(typeof input.enabled!=='boolean')throw Object.assign(new Error('enabled 必须是布尔值'),{status:400});return send(200,await setEnabled(accountMatch[1],input.enabled));}
   if(accountMatch&&req.method==='DELETE')return send(200,await removeAccount(accountMatch[1]));
   if(url.pathname==='/api/admin/videos'&&req.method==='POST'){
    const input=await jsonBody(req),key=req.headers['idempotency-key']||`admin-${crypto.randomUUID()}`,upstream=await fetchVideo('/api/v1/runow/videos',{method:'POST',headers:{'content-type':'application/json','idempotency-key':key},body:JSON.stringify(input)}),text=await upstream.text();res.writeHead(upstream.status,{...headers(),'Content-Type':'application/json; charset=utf-8'});return res.end(text);
   }
   const job=/^\/api\/admin\/videos\/([a-f0-9-]{36})(\/file)?$/.exec(url.pathname);
   if(job&&req.method==='GET'){
    const upstream=await fetchVideo(`/api/v1/runow/videos/${job[1]}${job[2]||''}`);
    if(!job[2]){const text=await upstream.text();res.writeHead(upstream.status,{...headers(),'Content-Type':'application/json; charset=utf-8'});return res.end(text);}
    if(!upstream.ok){const text=await upstream.text();res.writeHead(upstream.status,{...headers(),'Content-Type':'application/json; charset=utf-8'});return res.end(text);}
    res.writeHead(200,{...headers(),'Content-Type':'video/mp4','Content-Disposition':`attachment; filename="${job[1]}.mp4"`,...(upstream.headers.get('content-length')?{'Content-Length':upstream.headers.get('content-length')}:{})});return Readable.fromWeb(upstream.body).pipe(res);
   }
   throw Object.assign(new Error('接口不存在'),{status:404});
  }catch(error){if(!res.headersSent)send(error.status||500,{error:{message:error.message||'管理后台内部错误'}});else res.destroy();}
 });
 return new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.removeListener('error',reject);server.adminUrl=`http://${host}:${port}/admin`;resolve(server);});});
}

module.exports={startRunowAdmin,jsonBody,uploadBody};

