'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=key=>crypto.createHash('sha256').update(key).digest('hex');
const fail=(message,status=400)=>Object.assign(new Error(message),{status});

class ApiKeyStore {
 constructor(root,legacyKey=''){
  this.file=path.join(root,'api-keys.json');fs.mkdirSync(root,{recursive:true});
  try{this.rows=JSON.parse(fs.readFileSync(this.file,'utf8'));if(!Array.isArray(this.rows))throw Error('API 密钥数据无效');}
  catch(error){if(error.code!=='ENOENT')throw error;this.rows=[];if(legacyKey)this.rows.push(this.record('原有密钥',legacyKey));this.save(this.rows);}
 }
 record(name,key){return{id:crypto.randomUUID(),name,tail:key.slice(-8),digest:hash(key),createdAt:new Date().toISOString(),revokedAt:null};}
 save(rows){
  const temporary=this.file+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(temporary,JSON.stringify(rows,null,2),{mode:0o600,flag:'wx'});fs.renameSync(temporary,this.file);this.rows=rows;}
  finally{fs.rmSync(temporary,{force:true});}
 }
 list(){return this.rows.map(({digest,...metadata})=>metadata);}
 create(name){
  if(typeof name!=='string'||!name.trim()||name.trim().length>80)throw fail('密钥名称须为 1–80 个字符');
  if(this.rows.filter(row=>!row.revokedAt).length>=100)throw fail('最多保留 100 个有效密钥，请先撤销不用的密钥');
  const key='h3_'+crypto.randomBytes(32).toString('hex'),row=this.record(name.trim(),key);
  this.save([...this.rows,row]);return{...this.list().find(item=>item.id===row.id),key};
 }
 revoke(id){
  const row=this.rows.find(item=>item.id===id);if(!row)throw fail('密钥不存在',404);
  if(!row.revokedAt)this.save(this.rows.map(item=>item.id===id?{...item,revokedAt:new Date().toISOString()}:item));
  return{ok:true};
 }
 verify(key){
  if(typeof key!=='string'||!key||key.length>256)return false;
  const digest=Buffer.from(hash(key),'hex');
  return this.rows.some(row=>!row.revokedAt&&crypto.timingSafeEqual(Buffer.from(row.digest,'hex'),digest));
 }
}
module.exports={ApiKeyStore};
