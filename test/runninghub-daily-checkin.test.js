'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {RunningHubDailyCheckin,targetAt0001,nextShanghai0001}=require('../src/runninghub-daily-checkin');

test('Shanghai scheduler targets 00:01 and then the next day',()=>{
 assert.equal(targetAt0001('2026-12-01').toISOString(),'2026-11-30T16:01:00.000Z');
 assert.equal(nextShanghai0001(new Date('2026-11-30T16:00:30Z')).toISOString(),'2026-11-30T16:01:00.000Z');
 assert.equal(nextShanghai0001(new Date('2026-11-30T16:01:30Z')).toISOString(),'2026-12-01T16:01:00.000Z');
});

test('daily check-in persists each account and resumes only failed accounts',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'rh-checkin-'));let now=new Date('2026-11-30T16:00:30Z'),bAttempts=0,calls=[];
 const scheduler=new RunningHubDailyCheckin({root,autoSchedule:false,now:()=>now,listAccountIds:async()=>['a','b'],checkAccount:async id=>{calls.push(id);if(id==='b'&&++bAttempts===1)throw new Error('temporary');return{giftConfirmed:true,remaining:1,source:'api-after-claim'};}});
 assert.equal((await scheduler.run()).skipped,'before-00:01');
 now=new Date('2026-11-30T16:01:00Z');const first=await scheduler.run();assert.deepEqual(first,{day:'2026-12-01',status:'partial',total:2,success:1,failed:1,nextRetryAt:'2026-11-30T16:11:00.000Z'});assert.deepEqual(calls.sort(),['a','b']);
 now=new Date('2026-11-30T16:11:00Z');const second=await scheduler.run();assert.equal(second.status,'completed');assert.equal(second.success,2);assert.deepEqual(calls.sort(),['a','b','b']);
 const saved=JSON.parse(await fs.readFile(path.join(root,'runninghub-daily-checkin.json'),'utf8'));assert.equal(saved.accounts.a.attempts,1);assert.equal(saved.accounts.b.attempts,2);assert.equal(saved.accounts.b.status,'success');assert.ok((await fs.stat(path.join(root,'runninghub-daily-checkin.json.bak'))).isFile());
 await fs.rm(root,{recursive:true,force:true});
});

test('daily check-in restores durable state from backup',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'rh-checkin-backup-')),now=new Date('2026-11-30T16:01:00Z');
 const scheduler=new RunningHubDailyCheckin({root,autoSchedule:false,now:()=>now,listAccountIds:async()=>['a'],checkAccount:async()=>({giftConfirmed:true})});await scheduler.run();scheduler.save();
 await fs.writeFile(path.join(root,'runninghub-daily-checkin.json'),'{broken');const restored=new RunningHubDailyCheckin({root,autoSchedule:false,now:()=>now,listAccountIds:async()=>[],checkAccount:async()=>({})});assert.equal(restored.state.day,'2026-12-01');assert.equal(restored.state.accounts.a.status,'success');
 await fs.rm(root,{recursive:true,force:true});
});
test('daily state prunes accounts removed from the RunningHub pool',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'rh-checkin-prune-')),now=new Date('2026-11-30T16:01:00Z');let ids=['old'];
 const scheduler=new RunningHubDailyCheckin({root,autoSchedule:false,now:()=>now,listAccountIds:async()=>ids,checkAccount:async()=>({giftConfirmed:true})});await scheduler.run();ids=['current'];scheduler.state.status='running';await scheduler.run();
 assert.deepEqual(Object.keys(scheduler.state.accounts),['current']);await fs.rm(root,{recursive:true,force:true});
});
