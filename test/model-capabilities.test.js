const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {startRunowApi}=require('../src/runow-api');
const {MODULES}=require('../src/module-registry');
const compat=require('../src/video-compat');

test('model discovery exposes the same ratios, qualities, durations and defaults as admin',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'h3-catalog-'));
 const server=await startRunowApi({root,host:'127.0.0.1',port:0,selectWorkbench:async()=>assert.fail('read-only'),run:async()=>assert.fail('read-only')});
 t.after(async()=>{await new Promise(r=>server.close(r));await fs.rm(root,{recursive:true,force:true})});
 const base='http://127.0.0.1:'+server.address().port,admin=MODULES.runninghub;
 for(const endpoint of ['/v1/models','/api/v1/models']){
  const response=await fetch(base+endpoint);assert.equal(response.status,200);
  const model=(await response.json()).data[0];
  assert.deepEqual(model.qualities,['768p','480p','1080p']);
  assert.deepEqual(model.ratios,['Auto','1:1','2:3','3:2','3:4','4:3','9:16','16:9','21:9']);
  assert.deepEqual(model.qualities,admin.qualities);assert.deepEqual(model.ratios,admin.ratios);assert.deepEqual(model.durations,admin.durations);
  assert.deepEqual(model.defaults,{ratio:'1:1',quality:'1080p',duration:10});
  assert.equal(model.sizeOptions.length,24);
  for(const quality of model.qualities)for(const ratio of model.ratios.filter(x=>x!=='Auto'))assert.ok(model.sizeOptions.some(x=>x.quality===quality&&x.ratio===ratio));
  assert.deepEqual(model.sizes,model.sizeOptions.map(s=>s.size));
 }
});

test('every advertised size maps to its native admin ratio and quality, including 480p',async()=>{
 const {sizeOptions}=require('../src/video-capabilities');
 for(const option of sizeOptions){
  const req={headers:{'content-type':'application/json'}};
  const input=await compat.input(req,async()=>({prompt:'fixture',size:option.size}));
  assert.equal(input.ratio,option.ratio);assert.equal(input.quality,option.quality);
 }
});

test('compatible API accepts native admin parameters and rejects conflicting size parameters',async()=>{
 const req={headers:{'content-type':'application/json'}};
 const input=await compat.input(req,async()=>({prompt:'fixture',ratio:'2:3',quality:'480p',seconds:7}));
 assert.equal(input.ratio,'2:3');assert.equal(input.quality,'480p');assert.equal(input.duration,7);
 await assert.rejects(compat.input(req,async()=>({prompt:'fixture',size:'1280x720',quality:'480p'})),/冲突/);
});
