'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runRunowDirect}=require('../src/runow-direct');
const model={type:'model',name:'Minimax H3 RH Enhanced Multi-Reference',bindingId:'2103066911389650945',skuId:'2102407820434608129'};
function setup(rows,fee){
 const calls=[],wc={origin:'https://www.runninghub.cn',getURL:()=>'https://www.runninghub.cn/',session:{cookies:{get:async()=>[{value:'test'}]}},browserPost:async(url,h,b)=>{
 const route=new URL(url).pathname.split('/').pop(),req=JSON.parse(b);calls.push(route);
 if(route==='prepare'||route==='commit'){const x=req.createRequest||req;assert.equal(x.bindingId,model.bindingId);assert.equal(x.skuId,model.skuId)}
 return {ok:true,status:200,text:JSON.stringify({code:0,data:({models:{categories:{VIDEO:[{children:rows}]}},create:{projectId:'p'},list:{pages:[{pageId:'x'}]},prepare:{feePreview:fee,quoteId:'q',prepareToken:'t'},commit:{taskId:'task'},batchStatus:[{outputList:[{fileUrl:'https://cdn.example/example.mp4'}]}]})[route]})};
 }};return {calls,run:()=>runRunowDirect(wc,{prompt:'test',duration:12,ratio:'Auto',quality:'768p'})};
}
test('domestic uses same regional pair for quote and commit',async()=>{const s=setup([model],{free:true,passed:true});await s.run();assert.ok(s.calls.includes('commit'))});
test('missing or ambiguous model stops before project creation',async()=>{for(const rows of [[],[model,model]]){const s=setup(rows,{});await assert.rejects(s.run());assert.deepEqual(s.calls,['models'])}});
test('unconfirmed or paid quote never commits',async()=>{for(const fee of [{},{passed:true,free:false},{passed:true,free:true,requiredRhAmount:1}]){const s=setup([model],fee);await assert.rejects(s.run());assert.ok(!s.calls.includes('commit'))}});

