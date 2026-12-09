'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {runRunowDirect,inspectFreeVideoAllowanceDirect,findMediaUrl,mapUploadedParams,signCosPut}=require('../src/runow-direct');

test('direct API creates project, prepares, commits and polls result',async()=>{
 const calls=[],responses=[
  {projectId:'PROJECT_1'},
  {pages:[{pageId:'PAGE_1',isDefault:true}]},
  {prepareToken:'PREPARE_1',quoteId:'QUOTE_1',feePreview:{passed:true,free:true}},
  {taskId:'TASK_1',taskStatus:'QUEUED'},
  [{taskId:'TASK_1',taskStatus:'SUCCESS',outputList:[{fileUrl:'https://media.example/video.mp4'}]}]
 ];
 const navigations=[],wc={getURL:()=> 'https://www.runninghub.ai/runow/home',loadURL:async url=>navigations.push(url),session:{cookies:{get:async()=>[{value:'TOKEN_1'}]},fetch:async(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return new Response(JSON.stringify({code:0,msg:'success',data:responses.shift()}),{status:200,headers:{'content-type':'application/json'}});}}};
 const statuses=[],accepted=[];
 const result=await runRunowDirect(wc,{prompt:'PROMPT',ratio:'Auto',quality:'768p',duration:4,onStatus:value=>statuses.push(value),onAccepted:value=>accepted.push(value),timeoutMs:1000});
 assert.equal(result.taskId,'TASK_1');assert.equal(result.sourceUrl,'https://media.example/video.mp4');
 assert.deepEqual(calls.map(call=>new URL(call.url).pathname),['/qc-service/task/quick-creation/v2/canvas/project/create','/qc-service/task/quick-creation/v2/canvas/page/list','/qc-service/task/quick-creation/prepare','/qc-service/task/quick-creation/commit','/qc-service/task/quick-creation/batchStatus']);
 assert.deepEqual(navigations,['https://www.runninghub.ai/runow/PROJECT_1?view=chat']);
 assert.equal(calls[2].body.params.resolution,'0.346020761246');assert.equal(calls[2].body.params.aspectRatio,'1:1 (Square)');
 assert.match(calls[0].options.headers.authorization,/^Bearer TOKEN_1$/);assert.deepEqual(statuses,['filling','opening-project','generating']);assert.equal(accepted.length,1);
});

test('direct API uses the current RunningHub aspect-ratio labels',()=>{
 assert.equal(require('../src/runow-direct').ASPECT['16:9'],'16:9 (Widescreen)');
 assert.equal(require('../src/runow-direct').ASPECT['9:16'],'9:16 (Portrait Widescreen)');
 assert.equal(require('../src/runow-direct').ASPECT['2:3'],'2:3 (Portrait Photo)');
 assert.equal(require('../src/runow-direct').ASPECT['3:2'],'3:2 (Photo)');
 assert.equal(require('../src/runow-direct').ASPECT['3:4'],'3:4 (Portrait Standard)');
 assert.equal(require('../src/runow-direct').ASPECT['4:3'],'4:3 (Standard)');
 assert.equal(require('../src/runow-direct').ASPECT['21:9'],'21:9 (Ultrawide)');
});

test('MiniMax H3 references use the live refImage/refVideo/refAudio slot fields',()=>{
 assert.deepEqual(mapUploadedParams({
  imageUrls:['https://media.example/a.jpg','https://media.example/b.jpg'],
  videoUrls:['https://media.example/a.mp4'],
  audioUrls:['https://media.example/a.wav']
 }),{
  refImage1:'https://media.example/a.jpg',
  refImage2:'https://media.example/b.jpg',
  refVideo1:'https://media.example/a.mp4',
  refAudio1:'https://media.example/a.wav'
 });
 assert.throws(()=>mapUploadedParams({videoUrls:['1','2','3','4']}),/最多 3 个/);
});

test('direct API commits an uploaded image as refImage1 instead of discarded imageUrls',async()=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'runow-ref-slot-')),file=path.join(directory,'reference.jpg');
 fs.writeFileSync(file,Buffer.from('jpeg-fixture'));
 const apiBodies=[],responses=[
  {identify:'USER_1',region:'ap-hongkong',bucket:'BUCKET',accessKey:'ACCESS',secretKey:'SECRET',sessionToken:'TOKEN',cdnDomain:'cdn.example'},
  {projectId:'PROJECT_REF'},
  {pages:[{pageId:'PAGE_REF',isDefault:true}]},
  {prepareToken:'PREPARE_REF',quoteId:'QUOTE_REF',feePreview:{passed:true,free:true}},
  {taskId:'TASK_REF'},
  [{taskId:'TASK_REF',taskStatus:'SUCCESS',outputList:[{fileUrl:'https://media.example/result.mp4'}]}]
 ];
 const wc={getURL:()=> 'https://www.runninghub.ai/runow/home',session:{cookies:{get:async()=>[{value:'ACCESS_TOKEN'}]},fetch:async(url,options)=>{
  if(new URL(url).hostname.endsWith('.myqcloud.com'))return new Response('',{status:200});
  apiBodies.push({path:new URL(url).pathname,body:JSON.parse(options.body)});
  return new Response(JSON.stringify({code:0,data:responses.shift()}),{status:200,headers:{'content-type':'application/json'}});
 }}};
 try{
  await runRunowDirect(wc,{prompt:'REFERENCE TEST',resources:[{path:file,name:'reference.jpg'}],ratio:'16:9',quality:'768p',duration:4,timeoutMs:1000});
  const prepare=apiBodies.find(call=>call.path.endsWith('/prepare')).body.params;
  assert.match(prepare.refImage1,/^https:\/\/cdn\.example\/USER_1\/uploads\/[a-f0-9]{32}\.jpg$/);
  assert.equal(prepare.imageUrls,undefined);
 }finally{fs.rmSync(directory,{recursive:true,force:true});}
});

test('media URL finder traverses nested output data',()=>{assert.equal(findMediaUrl({outputs:[{url:'https://media.example/result.webm?x=1'}]}),'https://media.example/result.webm?x=1');});

test('direct API marks insufficient balance and queue rejection for account rotation',async()=>{
 const client=responses=>({getURL:()=> 'https://www.runninghub.ai/runow/home',session:{cookies:{get:async()=>[{value:'TOKEN'}]},fetch:async()=>{const value=responses.shift();return new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});}}});
 const base=[{code:0,data:{projectId:'P'}},{code:0,data:{pages:[{pageId:'PAGE',isDefault:true}]}}];
 await assert.rejects(runRunowDirect(client([...base,{code:4001,msg:'积分不足，本次需要 81.6 积分，当前余额 0'}]),{prompt:'x',ratio:'Auto',quality:'768p',duration:3}),error=>error.retryAccount===true&&/81\.6/.test(error.message));
 await assert.rejects(runRunowDirect(client([...base,{code:0,data:{prepareToken:'T',quoteId:'Q',feePreview:{passed:true,free:true}}},{code:5001,msg:'任务提交失败: 多次生成均未入队成功'}]),{prompt:'x',ratio:'Auto',quality:'768p',duration:3}),error=>error.retryAccount===true&&error.exhaustAccount!==true&&/未入队/.test(error.message));
});

test('cookie API checks free allowance without a browser client',async()=>{
 const calls=[],wc={origin:'https://www.runninghub.cn',getURL:()=>'https://www.runninghub.cn/runow/home',session:{cookies:{get:async()=>[{value:'COOKIE_TOKEN'}]},fetch:async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({code:0,data:{freeVideo:{remaining:1,total:1,used:0}}}),{status:200,headers:{'content-type':'application/json'}});}}};
 const allowance=await inspectFreeVideoAllowanceDirect(wc);
 assert.deepEqual(allowance,{remaining:1,limit:1,used:0,source:'cookie-api'});
 assert.equal(new URL(calls[0].url).pathname,'/api/welfare/summary');
 assert.match(calls[0].options.headers.authorization,/^Bearer COOKIE_TOKEN$/);
 assert.equal(wc.browserPost,undefined);
});

test('explicit browser-context rejection is eligible for one temporary browser fallback',async()=>{
 const responses=[{code:0,data:{projectId:'P'}},{code:0,data:{pages:[{pageId:'PAGE',isDefault:true}]}},{code:0,data:{prepareToken:'T',quoteId:'Q',feePreview:{passed:true,free:true}}},{code:4003,msg:'active browser project context required'}];
 const wc={getURL:()=> 'https://www.runninghub.ai/runow/home',session:{cookies:{get:async()=>[{value:'TOKEN'}]},fetch:async()=>new Response(JSON.stringify(responses.shift()),{status:200,headers:{'content-type':'application/json'}})}};
 await assert.rejects(runRunowDirect(wc,{prompt:'x',ratio:'Auto',quality:'768p',duration:4}),error=>error.browserRequired===true&&error.submissionUncertain!==true&&error.directStage==='commit-rejected');
});

test('lost commit response is marked review-required and never browser-fallback eligible',async()=>{
 const responses=[{code:0,data:{projectId:'P'}},{code:0,data:{pages:[{pageId:'PAGE',isDefault:true}]}},{code:0,data:{prepareToken:'T',quoteId:'Q',feePreview:{passed:true,free:true}}}];
 const wc={getURL:()=> 'https://www.runninghub.ai/runow/home',session:{cookies:{get:async()=>[{value:'TOKEN'}]},fetch:async url=>{if(new URL(url).pathname.endsWith('/commit'))throw new TypeError('fetch failed');return new Response(JSON.stringify(responses.shift()),{status:200,headers:{'content-type':'application/json'}});}}};
 await assert.rejects(runRunowDirect(wc,{prompt:'x',ratio:'Auto',quality:'768p',duration:4}),error=>error.submissionUncertain===true&&error.noFallback===true&&error.browserRequired!==true&&error.directStage==='commit-uncertain'&&/\/runow\/P/.test(error.projectUrl));
});

test('COS upload signer emits scoped AWS4 headers',()=>{const signed=signCosPut({region:'ap-hongkong',bucket:'BUCKET',accessKey:'ACCESS',secretKey:'SECRET',sessionToken:'TOKEN'},'IDENTIFY/uploads/file.jpg',Buffer.from('sample'),'image/jpeg',new Date('2026-11-20T03:00:00Z'));assert.equal(signed.url,'https://BUCKET.cos.ap-hongkong.myqcloud.com/IDENTIFY/uploads/file.jpg?x-id=PutObject');assert.equal(signed.headers['x-amz-date'],'20261120T030000Z');assert.equal(signed.headers['x-amz-security-token'],'TOKEN');assert.match(signed.headers.authorization,/Credential=ACCESS\/20261120\/ap-hongkong\/s3\/aws4_request/);});

