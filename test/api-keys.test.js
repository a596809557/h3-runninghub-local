'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {ApiKeyStore}=require('../src/api-keys');
const {startRunowApi}=require('../src/runow-api');
const {startRunowAdmin}=require('../src/runow-admin');

test('keys persist as hashes, revoke immediately and never reimport a revoked legacy key',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'h3-keys-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const legacy='h3_legacy_fixture',store=new ApiKeyStore(root,legacy);
 assert.equal(store.verify(legacy),true);
 const created=store.create('测试渠道');assert.match(created.key,/^h3_[a-f0-9]{64}$/);
 assert.equal(store.verify(created.key),true);assert.equal(store.verify(''),false);
 assert.ok(!JSON.stringify(store.list()).includes(created.key));assert.ok(!fs.readFileSync(path.join(root,'api-keys.json'),'utf8').includes(created.key));
 store.revoke(store.list().find(k=>k.name==='原有密钥').id);store.revoke(created.id);
 const restarted=new ApiKeyStore(root,legacy);assert.equal(restarted.verify(legacy),false);assert.equal(restarted.verify(created.key),false);
 assert.throws(()=>store.create('<'.repeat(81)),/名称/);
 const next=restarted.create('第二个');assert.equal(new ApiKeyStore(root).verify(next.key),true);
});

test('admin creates and revokes keys with CSRF; video API enforces changes and admin keeps independent access',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'h3-key-http-')),store=new ApiKeyStore(root),internal='internal-fixture';
 const video=await startRunowApi({root:path.join(root,'jobs'),host:'127.0.0.1',port:0,validateApiKey:key=>key===internal||store.verify(key)});
 const admin=await startRunowAdmin({root:path.join(__dirname,'..'),uploadRoot:path.join(root,'uploads'),host:'127.0.0.1',port:0,apiKey:internal,apiKeys:store,videoBase:'http://127.0.0.1:'+video.address().port});
 t.after(async()=>{await Promise.all([new Promise(r=>video.close(r)),new Promise(r=>admin.close(r))]);fs.rmSync(root,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+admin.address().port,vbase='http://127.0.0.1:'+video.address().port;
 const csrf=(await(await fetch(base+'/api/admin/session')).json()).csrf,headers={'content-type':'application/json','x-csrf-token':csrf};
 assert.equal((await fetch(base+'/api/admin/keys',{method:'POST',body:'{}'})).status,403);
 assert.equal((await fetch(base+'/api/admin/keys',{method:'POST',headers,body:'{"name":null}'})).status,400);
 const response=await fetch(base+'/api/admin/keys',{method:'POST',headers,body:'{"name":"New API"}'});assert.equal(response.status,201);const created=await response.json();
 const request=()=>fetch(vbase+'/v1/models',{headers:{Authorization:'Bearer '+created.key}});
 assert.equal((await fetch(vbase+'/v1/models')).status,401);assert.equal((await request()).status,200);
 assert.ok(!(await(await fetch(base+'/api/admin/keys')).text()).includes(created.key));
 assert.equal((await fetch(base+'/api/admin/keys/'+created.id+'/revoke',{method:'POST',headers})).status,200);
 assert.equal((await request()).status,401);
 assert.equal((await(await fetch(base+'/api/admin/health')).json()).videoApi,true);
});
