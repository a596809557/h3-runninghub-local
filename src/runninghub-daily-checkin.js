'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {shanghaiDay}=require('./runow-usage');

const SHANGHAI_OFFSET=8*60*60*1000;
function targetAt0001(day){
 const [year,month,date]=String(day).split('-').map(Number);
 return new Date(Date.UTC(year,month-1,date,0,1)-SHANGHAI_OFFSET);
}
function nextShanghai0001(now=new Date()){
 const today=shanghaiDay(now),todayTarget=targetAt0001(today);
 if(now<todayTarget)return todayTarget;
 const shifted=new Date(now.getTime()+SHANGHAI_OFFSET);
 const tomorrow=new Date(Date.UTC(shifted.getUTCFullYear(),shifted.getUTCMonth(),shifted.getUTCDate()+1));
 return new Date(tomorrow.getTime()-SHANGHAI_OFFSET+60*1000);
}
function atomicJson(file,value){
 fs.mkdirSync(path.dirname(file),{recursive:true});
 const temp=file+'.tmp',backup=file+'.bak',fd=fs.openSync(temp,'w');
 try{fs.writeFileSync(fd,JSON.stringify(value,null,2));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
 if(fs.existsSync(file))try{fs.copyFileSync(file,backup);}catch{}
 fs.renameSync(temp,file);
}
class RunningHubDailyCheckin{
 constructor({root,listAccountIds,checkAccount,now=()=>new Date(),concurrency=3,maxAttempts=6,retryDelayMs=10*60*1000,autoSchedule=true}={}){
  this.file=path.join(root,'runninghub-daily-checkin.json');this.logFile=path.join(root,'runninghub-daily-checkin.log');
  this.listAccountIds=listAccountIds;this.checkAccount=checkAccount;this.now=now;this.concurrency=concurrency;this.maxAttempts=maxAttempts;this.retryDelayMs=retryDelayMs;this.autoSchedule=autoSchedule;
  this.state={version:1,day:'',status:'idle',accounts:{}};this.running=null;this.timer=null;this.stopped=false;this.load();
 }
 load(){try{this.state=JSON.parse(fs.readFileSync(this.file,'utf8'));}catch{try{this.state=JSON.parse(fs.readFileSync(this.file+'.bak','utf8'));}catch{}}if(!this.state.accounts||typeof this.state.accounts!=='object')this.state.accounts={};}
 save(){atomicJson(this.file,this.state);}
 log(message){try{fs.appendFileSync(this.logFile,`${this.now().toISOString()} ${message}\n`);}catch{}}
 start(){this.stopped=false;if(this.autoSchedule)this.plan();return this;}
 stop(){this.stopped=true;if(this.timer)clearTimeout(this.timer);this.timer=null;}
 plan(){
  if(this.stopped||!this.autoSchedule)return;if(this.timer)clearTimeout(this.timer);
  const now=this.now(),day=shanghaiDay(now),target=targetAt0001(day),same=this.state.day===day;
  let due=null;if(now>=target&&(!same||['idle','running','partial'].includes(this.state.status))){const retry=Date.parse(this.state.nextRetryAt||'');due=Number.isFinite(retry)&&retry>now.getTime()?new Date(retry):now;}
  else due=nextShanghai0001(now);
  const delay=Math.max(25,Math.min(0x7fffffff,due.getTime()-now.getTime()));this.timer=setTimeout(()=>{this.timer=null;this.run().finally(()=>this.plan());},delay);this.timer.unref?.();
 }
 async run(){
  if(this.running)return this.running;
  this.running=this.runInternal().finally(()=>{this.running=null;});return this.running;
 }
 async runInternal(){
  const now=this.now(),day=shanghaiDay(now),target=targetAt0001(day);if(now<target)return{skipped:'before-00:01',day};
  if(this.state.day!==day)this.state={version:1,day,status:'idle',startedAt:null,finishedAt:null,nextRetryAt:null,accounts:{}};
  const ids=[...new Set(await this.listAccountIds())];
  const currentIds=new Set(ids);for(const id of Object.keys(this.state.accounts))if(!currentIds.has(id))delete this.state.accounts[id];
  for(const id of ids)if(!this.state.accounts[id])this.state.accounts[id]={status:'pending',attempts:0};
  const pending=ids.filter(id=>this.state.accounts[id].status!=='success'&&Number(this.state.accounts[id].attempts||0)<this.maxAttempts);
  if(!pending.length){this.finish(ids);return this.summary(ids);}
  this.state.status='running';this.state.startedAt=this.state.startedAt||now.toISOString();this.state.lastRunAt=now.toISOString();this.state.nextRetryAt=null;this.save();this.log(`START day=${day} accounts=${ids.length} pending=${pending.length}`);
  const queue=[...pending];await Promise.all(Array.from({length:Math.min(this.concurrency,queue.length)},async()=>{while(queue.length){const id=queue.shift(),record=this.state.accounts[id];record.status='running';record.attempts=Number(record.attempts||0)+1;record.updatedAt=this.now().toISOString();this.save();try{const result=await this.checkAccount(id),confirmed=result?.giftConfirmed===true||result?.giftAlreadyClaimed===true||result?.dailyGiftClaimed===true;if(!confirmed)throw new Error('签到接口未确认成功');this.state.accounts[id]={...record,status:'success',updatedAt:this.now().toISOString(),remaining:Number.isFinite(Number(result?.remaining))?Number(result.remaining):null,source:result?.source||null,error:null};}catch(error){this.state.accounts[id]={...record,status:'failed',updatedAt:this.now().toISOString(),error:String(error?.message||error).slice(0,300)};}this.save();}}));
  this.finish(ids);const summary=this.summary(ids);this.log(`FINISH day=${day} success=${summary.success} failed=${summary.failed} status=${summary.status}`);return summary;
 }
 finish(ids){const success=ids.filter(id=>this.state.accounts[id]?.status==='success').length,retryable=ids.some(id=>this.state.accounts[id]?.status!=='success'&&Number(this.state.accounts[id]?.attempts||0)<this.maxAttempts);this.state.status=success===ids.length?'completed':retryable?'partial':'partial-final';this.state.finishedAt=this.now().toISOString();this.state.nextRetryAt=retryable?new Date(this.now().getTime()+this.retryDelayMs).toISOString():null;this.save();}
 summary(ids=Object.keys(this.state.accounts)){const success=ids.filter(id=>this.state.accounts[id]?.status==='success').length;return{day:this.state.day,status:this.state.status,total:ids.length,success,failed:ids.length-success,nextRetryAt:this.state.nextRetryAt||null};}
}
module.exports={RunningHubDailyCheckin,targetAt0001,nextShanghai0001,atomicJson};
