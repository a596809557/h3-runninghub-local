'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {startRunowAdmin}=require('../src/runow-admin');
const {StandaloneCookieStore}=require('../src/standalone-cookie-store');
const {transfer}=require('../src/account-backup');

test('public-host admin backup import and export use CSRF protection and reach the account store',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'h3-remote-import-')),store=new StandaloneCookieStore(dir);store.load();
 const server=await startRunowAdmin({root:path.join(__dirname,'..'),host:'127.0.0.1',port:0,uploadRoot:path.join(dir,'uploads'),accountTransfer:(op,input)=>transfer(store,op,input)});
 t.after(async()=>{await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,headers={'content-type':'application/json','x-forwarded-host':'wzbotai.cn:8443'};
 const http=require('node:http');
 const request=(route,body,csrf)=>new Promise((resolve,reject)=>{const req=http.request(base+route,{method:'POST',headers:{...headers,Host:'wzbotai.cn:8443',...(csrf?{'x-csrf-token':csrf}:{})}},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(text)}))});req.on('error',reject);req.end(JSON.stringify(body))});
 const backup={module:'runninghub-cn',rows:[{cookies:[{name:'Rh-Accesstoken',value:'test-only-token',domain:'.runninghub.cn',path:'/'}]}]},input={module:'runninghub-cn',backup};
 assert.equal((await request('/api/admin/accounts/backup/import',input)).status,403);assert.equal(store.list().length,0);
 const {csrf}=await(await fetch(base+'/api/admin/session')).json();
 const imported=await request('/api/admin/accounts/backup/import',input,csrf);assert.equal(imported.status,200);assert.equal(imported.body.imported,1);
 const exported=await request('/api/admin/accounts/backup/export',{module:'runninghub-cn',ids:store.list().map(a=>a.id)},csrf);assert.equal(exported.status,200);assert.equal(exported.body.rows.length,1);
 const wrongRegion=await request('/api/admin/accounts/backup/import',{...input,module:'runninghub'},csrf);assert.equal(wrongRegion.status,400);assert.equal(store.list().length,1);
});
