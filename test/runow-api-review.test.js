'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {startRunowApi}=require('../src/runow-api');

test('uncertain upstream submission becomes review-required and the idempotency key never resubmits it',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'runow-review-required-'));let runs=0,exhausted=0;
 const reservation={release:()=>({remaining:1}),commit:()=>({remaining:0}),exhaust:()=>{exhausted++;return{remaining:0};},info:()=>({remaining:1})};
 const server=await startRunowApi({root,host:'127.0.0.1',port:0,selectWorkbench:async()=>({key:'ACCOUNT',reservation}),run:async()=>{runs++;const error=new Error('fetch failed after commit request');error.submissionUncertain=true;error.projectUrl='https://www.runninghub.ai/runow/PROJECT?view=chat';throw error;}});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});});
 const base=`http://127.0.0.1:${server.address().port}`,body=JSON.stringify({model:'MiniMax H3',prompt:'fixture',ratio:'Auto',quality:'768p',duration:4,resources:[]}),headers={'content-type':'application/json','idempotency-key':'review-fixture-001'};
 const first=await (await fetch(base+'/api/v1/videos',{method:'POST',headers,body})).json();
 let job;for(let i=0;i<50;i++){job=await (await fetch(base+first.statusUrl)).json();if(job.status==='review-required')break;await new Promise(resolve=>setTimeout(resolve,10));}
 assert.equal(job.status,'review-required');assert.equal(job.reviewRequired,true);assert.match(job.error,/停止自动重发/);assert.equal(job.projectUrl,'https://www.runninghub.ai/runow/PROJECT?view=chat');
 const repeated=await (await fetch(base+'/api/v1/videos',{method:'POST',headers,body})).json();
 assert.equal(repeated.id,first.id);assert.equal(repeated.status,'review-required');assert.equal(runs,1);assert.equal(exhausted,1);
});

for(const status of ['review-required','filling'])test(status+' jobs with an upstream project remain paused after service restart',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'runow-review-restart-')),id=crypto.randomUUID(),now=new Date().toISOString();
 await fs.writeFile(path.join(root,id+'.json'),JSON.stringify({id,status,accountId:'ACCOUNT',projectUrl:'https://www.runninghub.ai/runow/P?view=chat',parameters:{model:'MiniMax H3',prompt:'fixture',ratio:'Auto',quality:'768p',duration:4,resourceCount:0},attempts:[],createdAt:now,updatedAt:now,idempotencyKey:'review-restart-001',fingerprint:'fixture'}));
 let selections=0,runs=0;const server=await startRunowApi({root,host:'127.0.0.1',port:0,selectWorkbench:async()=>{selections++;return null;},run:async()=>{runs++;}});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));await fs.rm(root,{recursive:true,force:true});});
 await new Promise(resolve=>setTimeout(resolve,30));
 const job=await (await fetch(`http://127.0.0.1:${server.address().port}/api/v1/videos/${id}`)).json();
 assert.equal(server.recoveredJobs,0);assert.equal(job.status,'review-required');assert.equal(job.reviewRequired,true);assert.equal(selections,0);assert.equal(runs,0);
});
