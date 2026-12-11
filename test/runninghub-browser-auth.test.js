'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const {startRunowAdmin}=require('../src/runow-admin');

test('server without an interactive desktop rejects browser login before creating an account',async t=>{
 let called=false;
 const server=await startRunowAdmin({root:path.join(__dirname,'..'),port:0,browserLoginAvailable:false,createRunningHubAccount:async()=>{called=true}});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base=`http://127.0.0.1:${server.address().port}`,session=await(await fetch(base+'/api/admin/session')).json();
 assert.equal(session.browserLoginAvailable,false);
 for(const route of ['/api/admin/runninghub/authorize','/api/admin/accounts/'+'a'.repeat(32)+'/runninghub-login','/api/admin/accounts/'+'a'.repeat(32)+'/runninghub-check']){
 const response=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify({module:'runninghub-cn'})});
 assert.equal(response.status,503);assert.match((await response.json()).error.message,/Cookie/);
 }
 assert.equal(called,false);assert.equal((await fetch(base+'/api/admin/session')).status,200);
});

test('admin creates a RunningHub browser authorization account for the selected edition',async t=>{
 const calls=[];
 const server=await startRunowAdmin({
  root:path.join(__dirname,'..'),port:0,
  listAccounts:async()=>[],
  createRunningHubAccount:async module=>{calls.push(module);return{id:'ACCOUNT_ID',module,opened:true};}
 });
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base=`http://127.0.0.1:${server.address().port}`;
 const session=await (await fetch(base+'/api/admin/session')).json();
 const response=await fetch(base+'/api/admin/runninghub/authorize',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify({module:'runninghub-cn'})});
 assert.equal(response.status,201);
 assert.deepEqual(await response.json(),{id:'ACCOUNT_ID',module:'runninghub-cn',opened:true});
 assert.deepEqual(calls,['runninghub-cn']);
});

test('admin rejects unknown editions before creating a browser account',async t=>{
 let called=false;
 const server=await startRunowAdmin({root:path.join(__dirname,'..'),port:0,listAccounts:async()=>[],createRunningHubAccount:async()=>{called=true;}});
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base=`http://127.0.0.1:${server.address().port}`;
 const session=await (await fetch(base+'/api/admin/session')).json();
 const response=await fetch(base+'/api/admin/runninghub/authorize',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrf},body:JSON.stringify({module:'unknown'})});
 assert.equal(response.status,400);
 assert.equal(called,false);
});

test('admin page exposes the webpage login action',async()=>{
 const html=await fs.readFile(path.join(__dirname,'..','renderer','runow-admin.html'),'utf8');
 assert.match(html,/id="newRunningHubAuth"/);
 assert.match(html,/\/api\/admin\/runninghub\/authorize/);
 assert.match(html,/完成授权检查/);
 assert.match(html,/newRunningHubAuth'\)\.dataset\.module=isRunningHub\?page/);
 assert.match(html,/class="account-email"/);
 assert.doesNotMatch(html,/<th>剩余秒数<\/th>/);
 assert.doesNotMatch(html,/<th>赠送到期时间<\/th>/);
 assert.doesNotMatch(html,/<th>MCP 3天试用<\/th>/);
});
