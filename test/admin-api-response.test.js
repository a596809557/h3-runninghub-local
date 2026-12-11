const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../renderer/runow-admin.html'),'utf8');
const source=html.slice(html.indexOf('async function api('),html.indexOf('function log('));
test('HTML gateway errors produce a useful HTTP message instead of a JSON syntax error',async()=>{
 const context=vm.createContext({csrf:'fixture',fetch:async()=>({status:502,text:async()=>'<html><h1>Bad Gateway</h1></html>'})});vm.runInContext(source,context);
 await assert.rejects(vm.runInContext("api('/api/admin/runninghub/authorize',{method:'POST'})",context),/HTTP 502/);
});
test('JSON errors retain the server message and valid requests retain their result',async()=>{
 const context=vm.createContext({csrf:'fixture',fetch:async()=>({status:503,ok:false,text:async()=>JSON.stringify({error:{message:'请从文件导入 Cookie'}})})});vm.runInContext(source,context);
 await assert.rejects(vm.runInContext("api('/api/admin/runninghub/authorize',{method:'POST'})",context),/请从文件导入 Cookie/);
 context.fetch=async()=>({status:200,ok:true,text:async()=>'{}'});assert.equal(JSON.stringify(await vm.runInContext("api('/api/admin/session')",context)),'{}');
});
