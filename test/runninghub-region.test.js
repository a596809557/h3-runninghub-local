'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {runningHubConfig,runningHubModulesForRequest,runningHubUrlMatches,shuffleAccounts}=require('../src/runninghub-region');
const {StandaloneCookieStore}=require('../src/standalone-cookie-store');
const {createAccountClient,runningHubSessionFromStorage}=require('../src/standalone-service');
const {post}=require('../src/runow-direct');

test('RunningHub editions have isolated domains and profile folders',()=>{
 const international=runningHubConfig('runninghub'),domestic=runningHubConfig('runninghub-cn');
 assert.equal(international.origin,'https://www.runninghub.ai');
 assert.equal(domestic.origin,'https://www.runninghub.cn');
 assert.notEqual(international.profileFolder,domestic.profileFolder);
 assert.deepEqual(runningHubModulesForRequest('runninghub'),['runninghub','runninghub-cn']);
 assert.deepEqual(runningHubModulesForRequest('runninghub-cn'),['runninghub-cn']);
 assert.equal(runningHubUrlMatches('runninghub-cn','https://api.runninghub.cn/v1/test'),true);
 assert.equal(runningHubUrlMatches('runninghub-cn','https://www.runninghub.ai/v1/test'),false);
});

test('MiniMax account candidates can be shuffled across both editions',()=>{
 const values=shuffleAccounts([{id:'ai'},{id:'cn'}],()=>0);
 assert.deepEqual(values.map(x=>x.id),['cn','ai']);
});

test('international and domestic cookies are stored in separate account pools',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'runninghub-regions-')),store=new StandaloneCookieStore(root);store.load();
 const ai=store.importText('Rh-Accesstoken=AI_TOKEN','runninghub'),cn=store.importText('Rh-Accesstoken=CN_TOKEN','runninghub-cn');
 assert.equal(store.list().find(x=>x.id===ai.ids[0]).module,'runninghub');
 assert.equal(store.list().find(x=>x.id===cn.ids[0]).module,'runninghub-cn');
 assert.equal(store.cookies(ai.ids[0])[0].domain,'www.runninghub.ai');
 assert.equal(store.cookies(cn.ids[0])[0].domain,'www.runninghub.cn');
 await fs.rm(root,{recursive:true,force:true});
});

test('browser authorization accounts start empty in the selected RunningHub edition',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'runninghub-browser-auth-')),store=new StandaloneCookieStore(root);store.load();
 const ai=store.createBrowserAccount({module:'runninghub'}),cn=store.createBrowserAccount({module:'runninghub-cn'});
 assert.deepEqual(store.cookies(ai),[]);
 assert.deepEqual(store.cookies(cn),[]);
 assert.deepEqual(store.list().map(x=>({module:x.module,source:x.source,hasToken:x.hasToken})),[
  {module:'runninghub',source:'browser-login',hasToken:false},
  {module:'runninghub-cn',source:'browser-login',hasToken:false}
 ]);
 await fs.rm(root,{recursive:true,force:true});
});

test('browser profile localStorage becomes a valid account token and email',async()=>{
 const payload=Buffer.from(JSON.stringify({sub:'USER_1',exp:4102444800})).toString('base64url'),token=`header.${payload}.signature`,config=runningHubConfig('runninghub');
 const session=runningHubSessionFromStorage({url:'https://www.runninghub.ai/zh-cn',storage:{'Rh-Accesstoken':token,'Rh-Refreshtoken':'REFRESH','Rh-Identify':'IDENTIFY',userId:'USER_1',userInfo:JSON.stringify({id:'USER_1',email:'Fixture@Example.com'})}},config);
 assert.equal(session.email,'fixture@example.com');assert.equal(session.userId,'USER_1');assert.equal(session.cookies.find(x=>x.name==='Rh-Accesstoken').value,token);
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'runninghub-profile-session-')),store=new StandaloneCookieStore(root);store.load();const id=store.createBrowserAccount({module:'runninghub'});
 store.updateRunningHubSession(id,session);const account=store.list()[0];assert.equal(account.hasToken,true);assert.equal(account.email,'fixture@example.com');assert.equal(account.module,'runninghub');
 await fs.rm(root,{recursive:true,force:true});
});

test('browser profile session rejects a different RunningHub edition',()=>{
 const payload=Buffer.from(JSON.stringify({sub:'USER_1'})).toString('base64url'),page={evaluate:async()=>({url:'https://www.runninghub.cn/',storage:{'Rh-Accesstoken':`h.${payload}.s`,userInfo:'{}'}})};
 return assert.rejects(require('../src/standalone-service').captureRunningHubSession(page,runningHubConfig('runninghub')),/版本不匹配/);
});

test('domestic account client and direct API remain on runninghub.cn',async()=>{
 const account={id:'CN_ACCOUNT',module:'runninghub-cn',cookies:[{name:'Rh-Accesstoken',value:'TOKEN',domain:'.runninghub.cn',path:'/',secure:true}]};
 const client=createAccountClient({root:'C:/tmp',updateCookies:()=>{}},account);
 assert.equal(client.origin,'https://www.runninghub.cn');
 assert.match(client.getURL(),/^https:\/\/www\.runninghub\.cn\/runow\/home/);
 let requested='';client.session.fetch=async url=>{requested=url;return new Response(JSON.stringify({code:0,data:{ok:true}}),{status:200,headers:{'content-type':'application/json'}});};
 await post(client,'/api/fixture',{});
 assert.equal(requested,'https://www.runninghub.cn/api/fixture');
});
