const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {StandaloneCookieStore}=require('../src/standalone-cookie-store'),{transfer}=require('../src/account-backup');
test('selected encrypted backups round trip across independent stores without cross-region import or duplicates',async t=>{
 function make(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'h3-backup-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const s=new StandaloneCookieStore(dir);s.load();return s}
 const a=make(),b=make(),base={module:'runninghub',password:'example-password'};
 for(const id of ['first','second'])a.upsert({id,name:id,module:base.module,cookies:[{name:'Rh-Accesstoken',value:'fixture-secret-'+id,domain:'.runninghub.ai',path:'/'}]});
 a.setEnabled('second',false);const backup=await transfer(a,'export',{...base,ids:['second']});assert.ok(!JSON.stringify(backup).includes('fixture-secret'));
 await assert.rejects(transfer(b,'import',{...base,backup,password:'incorrect-password'}));await assert.rejects(transfer(b,'import',{...base,backup,module:'runninghub-cn'}));assert.equal(b.list().length,0);
 assert.deepEqual(await transfer(b,'import',{...base,backup}),{imported:1,skipped:0,pending:0});assert.equal(b.cookies(b.list()[0].id)[0].value,'fixture-secret-second');assert.equal(b.list()[0].enabled,true);assert.equal((await transfer(b,'import',{...base,backup})).skipped,1);
});
