'use strict';
const crypto=require('node:crypto');
const derive=require('node:util').promisify(crypto.scrypt);
const format='h3-account-backup-v1';
function check(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
async function transfer(store,op,{module,ids,password,backup}){
 check(['runninghub','runninghub-cn'].includes(module),'请选择 RunningHub 账号池');
 check(typeof password==='string'&&password.length>=10&&password.length<=256,'备份口令须为 10–256 个字符');
 const pool=store.state.accounts.filter(a=>(a.module||'runninghub')===module);
 if(op==='export'){
  check(Array.isArray(ids)&&ids.length>0,'请选择账号');const selected=new Set(ids),rows=pool.filter(a=>selected.has(a.id));
  check(rows.length===selected.size,'所选账号已变化，请刷新');
  const data=JSON.stringify({module,rows:rows.map(a=>({id:a.id,name:a.name,enabled:a.enabled!==false,email:a.runninghub?.email,userId:a.runninghub?.userId,cookies:store.cookies(a.id)}))});
  check(Buffer.byteLength(data)<1400000,'备份过大，请分批导出');
  const salt=crypto.randomBytes(16),iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',await derive(password,salt,32),iv);
  const body=Buffer.concat([cipher.update(data,'utf8'),cipher.final()]);
  return {format,salt:salt.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),body:body.toString('base64')};
 }
 check(op==='import'&&backup?.format===format,'备份格式不正确');
 let data;try{const buf=k=>Buffer.from(backup[k],'base64');const d=crypto.createDecipheriv('aes-256-gcm',await derive(password,buf('salt'),32),buf('iv'));d.setAuthTag(buf('tag'));data=JSON.parse(Buffer.concat([d.update(buf('body')),d.final()]));}catch{check(false,'口令错误或备份文件损坏');}
 check(data.module===module,'备份站点与当前账号池不一致');
 check(Array.isArray(data.rows)&&data.rows.length>0,'空备份');
 const host=module==='runninghub'?'runninghub.ai':'runninghub.cn';
 for(const r of data.rows)check(r&&/^[a-zA-Z0-9_-]{1,100}$/.test(r.id)&&typeof r.name==='string'&&(!r.email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email))&&Array.isArray(r.cookies)&&r.cookies.some(c=>c.name==='Rh-Accesstoken'&&c.value)&&r.cookies.every(c=>typeof c.name==='string'&&typeof c.value==='string'&&(c.domain===host||String(c.domain).endsWith('.'+host))),'备份账号或 Cookie 站点无效');
 let imported=0;const known=new Set(pool.map(a=>store.accountIdentity(a)).filter(Boolean));
 for(const r of data.rows){const identity=store.identity(r.cookies,module,r.name);if(store.state.accounts.some(a=>a.id===r.id)||(identity&&known.has(identity)))continue;
  const id=store.upsert({id:r.id,name:r.name,module,cookies:r.cookies,source:'encrypted-backup'});if(r.email||r.userId)store.updateRunningHubSession(id,{email:r.email,userId:r.userId});if(r.enabled===false)store.setEnabled(id,false);if(identity)known.add(identity);imported++;
 }return {imported,skipped:data.rows.length-imported};
}
module.exports={transfer};
