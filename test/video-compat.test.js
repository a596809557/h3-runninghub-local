const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {startRunowApi}=require('../src/runow-api');
test('video relay: discover, multipart submit, poll, download without account leakage',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'video-relay-'));
 const server=await startRunowApi({root,host:'127.0.0.1',port:0,selectWorkbench:async()=>({key:'local-account',reservation:{info(){},commit(){},release(){}}}),run:async({input,jobDir})=>{assert.equal(input.duration,8);assert.equal(input.ratio,'16:9');const file=path.join(jobDir,'video.mp4');await fs.writeFile(file,'test-video');return {file}}});
 t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port+'/v1';assert.equal((await (await fetch(base+'/models')).json()).data[0].id,'minimax-h3');
 const data=new FormData();for(const [k,v] of Object.entries({model:'sora-2',prompt:'test',seconds:'8',size:'1280x720'}))data.set(k,v);
 const response=await fetch(base+'/videos',{method:'POST',body:data});assert.equal(response.status,202);let job=await response.json();assert.equal(job.object,'video');assert.equal(job.accountId,undefined);const url=base+'/videos/'+job.id;
 for(let i=0;i<50&&job.status!=='completed';i++){await new Promise(r=>setTimeout(r,10));job=await (await fetch(url)).json()}
 assert.equal(job.status,'completed');assert.equal(await(await fetch(url+'/content')).text(),'test-video');
});
