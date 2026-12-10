'use strict';
const crypto=require('node:crypto');
const derive=require('node:util').promisify(crypto.scrypt);
const {parseCookieAccounts}=require('./cookie-parser');
const format='h3-account-backup-v2';
function check(ok,message){if(!ok)throw Object.assign(new Error(message),{status:400});}
async function transfer(store,op,{module,ids,password,backup},refresh){
 check(['runninghub','runninghub-cn'].includes(module),'请选择 RunningHub 账号池');
 const pool=store.state.accounts.filter(a=>(a.module||'runninghub')===module);
 if(op==='export'){
  check(Array.isArray(ids)&&ids.length>0,'请选择账号');const selected=new Set(ids),rows=pool.filter(a=>selected.has(a.id));
  check(rows.length===selected.size,'所选账号已变化，请刷新');
  const data={module,rows:rows.map(a=>({cookies:store.cookies(a.id)}))};
  check(Buffer.byteLength(JSON.stringify(data))<1900000,'文件过大，请分批导出');
  return data;
 }
 check(op==='import'&&backup,'请选择文件或粘贴 Cookie');
 if(typeof backup==='string'){
  const raw=backup.trim();if(/^[{\[]/.test(raw)){try{backup=JSON.parse(raw);}catch{check(false,'JSON 格式错误，请检查文件是否完整');}}
 }
 if(!backup?.format&&!backup?.rows&&!backup?.module){
  try{const parsed=parseCookieAccounts(typeof backup==='string'?backup:JSON.stringify(backup),module==='runninghub'?'international':'domestic');backup={module,rows:parsed.map(x=>({cookies:x.cookies}))};}
  catch{check(false,'没有识别到当前站点的 Cookie，请使用备份 JSON、Cookie 数组或 name=value 格式');}
 }
 let data=backup;if([format,'h3-account-backup-v1'].includes(backup.format)){check(typeof password==='string'&&password.length<=256,'请输入旧备份口令');try{const buf=k=>Buffer.from(backup[k],'base64');const d=crypto.createDecipheriv('aes-256-gcm',await derive(password,buf('salt'),32),buf('iv'));d.setAuthTag(buf('tag'));data=JSON.parse(Buffer.concat([d.update(buf('body')),d.final()]));}catch{check(false,'口令错误或备份文件损坏');}}
 check(data.module===module,'备份站点与当前账号池不一致');
 check(Array.isArray(data.rows)&&data.rows.length>0,'空备份');
 for(const r of data.rows){
  check(Array.isArray(r?.cookies),'缺少 Cookie 数组');
  try{r.cookies=store.normalize(r.cookies,module==='runninghub'?'international':'domestic');}catch{check(false,'Cookie 字段无效，或不属于当前站点');}
  check(r.cookies.some(c=>c.name==='Rh-Accesstoken'&&c.value),'缺少登录 Cookie：Rh-Accesstoken');
 }
 const token=c=>c.find(x=>x.name==='Rh-Accesstoken')?.value;
 const known=new Set(pool.flatMap(a=>[store.accountIdentity(a),token(store.cookies(a.id))]).filter(Boolean));
 let imported=0,skipped=0,pending=0;
 for(const r of data.rows){const identity=store.identity(r.cookies,module),key=token(r.cookies);if(known.has(key)||(identity&&known.has(identity))){skipped++;continue;}
  const id=store.upsert({module,cookies:r.cookies,source:'cookie-backup'});known.add(key);if(identity)known.add(identity);imported++;
  if(refresh){try{await refresh(id);}catch{pending++;}}
 }return {imported,skipped,pending};
}
module.exports={transfer};
