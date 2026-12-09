'use strict';
const fs=require('node:fs');
const path=require('node:path');

const DAILY_LIMIT=1;
function shanghaiDay(now=new Date()){
 return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
class RunowUsageStore{
 constructor(root,{limit=DAILY_LIMIT,now=()=>new Date()}={}){
  this.file=path.join(root,'runow-daily-usage.json');this.limit=limit;this.now=now;this.reserved=new Map();this.state={day:shanghaiDay(now()),accounts:{},gifts:{}};this.load();
 }
 load(){
  try{const parsed=JSON.parse(fs.readFileSync(this.file,'utf8'));if(parsed&&typeof parsed==='object')this.state=parsed;}catch{try{const parsed=JSON.parse(fs.readFileSync(this.file+'.bak','utf8'));if(parsed&&typeof parsed==='object')this.state=parsed;}catch{}}
  if(!this.state.accounts||typeof this.state.accounts!=='object')this.state.accounts={};
  if(!this.state.gifts||typeof this.state.gifts!=='object')this.state.gifts={};
  this.rollover();
 }
 rollover(){const day=shanghaiDay(this.now());if(this.state.day!==day){this.state={day,accounts:{},gifts:{}};this.reserved.clear();this.save();}}
 save(){fs.mkdirSync(path.dirname(this.file),{recursive:true});const temp=this.file+'.tmp',fd=fs.openSync(temp,'w');try{fs.writeFileSync(fd,JSON.stringify(this.state,null,2));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}if(fs.existsSync(this.file))try{fs.copyFileSync(this.file,this.file+'.bak');}catch{}fs.renameSync(temp,this.file);}
 completed(id){this.rollover();return Math.max(0,Number(this.state.accounts[id]?.completed)||0);}
 active(id){return this.reserved.get(id)||0;}
 available(id){return this.completed(id)+this.active(id)<this.limit;}
 giftClaimed(id){this.rollover();return this.state.gifts[id]===true;}
 markGiftClaimed(id){this.rollover();this.state.gifts[id]=true;this.save();return true;}
 syncRemaining(id,remaining){this.rollover();const value=Math.max(0,Math.min(this.limit,Math.floor(Number(remaining))));if(!Number.isFinite(value))return this.info(id);if(value>=this.limit)delete this.state.accounts[id];else this.state.accounts[id]={completed:this.limit-value,updatedAt:new Date().toISOString()};this.save();return this.info(id);}
 exhaust(id){this.rollover();const item=this.state.accounts[id]||{completed:0};item.completed=this.limit;item.updatedAt=new Date().toISOString();this.state.accounts[id]=item;this.save();return this.info(id);}
 reserve(id){this.rollover();if(!this.available(id))return null;this.reserved.set(id,this.active(id)+1);let done=false;return {accountId:id,commit:()=>{if(done)return;done=true;this.releaseOne(id);const item=this.state.accounts[id]||{completed:0};item.completed=Math.min(this.limit,(Number(item.completed)||0)+1);item.updatedAt=new Date().toISOString();this.state.accounts[id]=item;this.save();},release:()=>{if(done)return;done=true;this.releaseOne(id);}};}
 releaseOne(id){const n=this.active(id);if(n<=1)this.reserved.delete(id);else this.reserved.set(id,n-1);}
 latestAccount(){this.rollover();let latest=null,time=-1;for(const [id,item] of Object.entries(this.state.accounts)){const value=Date.parse(item.updatedAt||'');if(Number.isFinite(value)&&value>time){latest=id;time=value;}}return latest;}
 info(id){const completed=this.completed(id);return {day:this.state.day,completed,limit:this.limit,reserved:this.active(id),remaining:Math.max(0,this.limit-completed-this.active(id)),exhausted:completed>=this.limit};}
}
module.exports={RunowUsageStore,DAILY_LIMIT,shanghaiDay};
