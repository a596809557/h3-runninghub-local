'use strict';
const fs=require('node:fs');
const path=require('node:path');

const BODY_LIMIT=2*1024*1024;
const INTERESTING_TYPES=new Set(['Fetch','XHR']);

function sanitize(value,key=''){
 if(/^(?:authorization|cookie|set-cookie|sessionToken|accessKey|secretKey|Rh-Accesstoken|Rh-Refreshtoken)$/i.test(key))return '[REDACTED]';
 if(key==='body'&&typeof value==='string'){try{return JSON.stringify(sanitize(JSON.parse(value)));}catch{}}
 if(Array.isArray(value))return value.map(item=>sanitize(item,key));
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([name,item])=>[name,sanitize(item,name)]));
 return value;
}

function capturePathFor(output){
 return path.join(path.dirname(output),'network-capture.jsonl');
}

async function startRunowNetworkCapture(wc,output){
 const file=capturePathFor(output);
 await fs.promises.mkdir(path.dirname(file),{recursive:true});
 await fs.promises.writeFile(file,'');
 const dbg=wc.debugger,owned=!dbg.isAttached();
 if(owned)dbg.attach('1.3');
 const requests=new Map();
 let writes=Promise.resolve(),stopped=false;
 const write=value=>{if(stopped)return;writes=writes.then(()=>fs.promises.appendFile(file,JSON.stringify({...sanitize(value),capturedAt:new Date().toISOString()})+'\n')).catch(()=>{});};
 const listener=(_event,method,p)=>{
  if(method==='Log.entryAdded'){write({event:'log',level:p.entry?.level,source:p.entry?.source,text:String(p.entry?.text||'').slice(0,1000),url:p.entry?.url});return;}
  if(method==='Runtime.exceptionThrown'){write({event:'exception',text:String(p.exceptionDetails?.exception?.description||p.exceptionDetails?.text||'').slice(0,1500),url:p.exceptionDetails?.url,line:p.exceptionDetails?.lineNumber,column:p.exceptionDetails?.columnNumber});return;}
  if(method==='Network.requestWillBeSent'){
   const type=p.type||'',url=p.request?.url||'';
   if(!INTERESTING_TYPES.has(type)&&!/^wss?:/i.test(url))return;
   requests.set(p.requestId,{type,url});
   const raw=p.request?.postData||'',contentType=String(p.request?.headers?.['Content-Type']||p.request?.headers?.['content-type']||''),postData=p.request?.method==='PUT'&&!/json|text/i.test(contentType)?`[binary omitted: ${raw.length} bytes]`:raw;
   write({event:'request',requestId:p.requestId,type,url,method:p.request?.method,headers:p.request?.headers,postData,hasPostData:p.request?.hasPostData,initiator:p.initiator?.type,documentURL:p.documentURL});
  }else if(method==='Network.requestWillBeSentExtraInfo'&&requests.has(p.requestId)){
   write({event:'request-extra',requestId:p.requestId,headers:p.headers,associatedCookies:p.associatedCookies});
  }else if(method==='Network.responseReceived'&&requests.has(p.requestId)){
   const item=requests.get(p.requestId);item.mimeType=p.response?.mimeType||'';
   write({event:'response',requestId:p.requestId,url:p.response?.url,status:p.response?.status,statusText:p.response?.statusText,mimeType:item.mimeType,headers:p.response?.headers,protocol:p.response?.protocol,remoteIPAddress:p.response?.remoteIPAddress,fromDiskCache:p.response?.fromDiskCache,fromServiceWorker:p.response?.fromServiceWorker});
  }else if(method==='Network.responseReceivedExtraInfo'&&requests.has(p.requestId)){
   write({event:'response-extra',requestId:p.requestId,statusCode:p.statusCode,headers:p.headers});
  }else if(method==='Network.loadingFinished'&&requests.has(p.requestId)){
   const item=requests.get(p.requestId);requests.delete(p.requestId);
   write({event:'finished',requestId:p.requestId,encodedDataLength:p.encodedDataLength});
   if((/json|text|javascript|graphql/i.test(item.mimeType)||INTERESTING_TYPES.has(item.type))&&Number(p.encodedDataLength||0)<=BODY_LIMIT){
    dbg.sendCommand('Network.getResponseBody',{requestId:p.requestId}).then(body=>write({event:'response-body',requestId:p.requestId,base64Encoded:body.base64Encoded,body:body.body})).catch(error=>write({event:'response-body-error',requestId:p.requestId,error:error.message}));
   }
  }else if(method==='Network.loadingFailed'&&requests.has(p.requestId)){
   requests.delete(p.requestId);write({event:'failed',requestId:p.requestId,errorText:p.errorText,canceled:p.canceled,blockedReason:p.blockedReason});
  }else if(method==='Network.webSocketCreated'){
   requests.set(p.requestId,{type:'WebSocket',url:p.url});write({event:'websocket-created',requestId:p.requestId,url:p.url,initiator:p.initiator?.type});
  }else if((method==='Network.webSocketFrameSent'||method==='Network.webSocketFrameReceived')&&requests.has(p.requestId)){
   write({event:method.endsWith('Sent')?'websocket-sent':'websocket-received',requestId:p.requestId,opcode:p.response?.opcode,payloadData:p.response?.payloadData});
  }else if(method==='Network.webSocketClosed'&&requests.has(p.requestId)){
   requests.delete(p.requestId);write({event:'websocket-closed',requestId:p.requestId});
  }
 };
 dbg.on('message',listener);
 await dbg.sendCommand('Network.enable',{maxTotalBufferSize:50*1024*1024,maxResourceBufferSize:5*1024*1024,maxPostDataSize:5*1024*1024});
 write({event:'capture-start',pageUrl:wc.getURL(),file});
 return {file,async stop(){if(stopped)return file;write({event:'capture-stop',pageUrl:wc.isDestroyed()?null:wc.getURL()});await new Promise(resolve=>setTimeout(resolve,250));stopped=true;dbg.removeListener('message',listener);await writes;if(owned&&dbg.isAttached())dbg.detach();return file;}};
}

module.exports={startRunowNetworkCapture,capturePathFor};
