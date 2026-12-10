const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('export gives validation feedback and keeps a clickable encrypted download after an async request',async()=>{
 const html=fs.readFileSync(path.join(__dirname,'../renderer/runow-admin.html'),'utf8'),src=html.slice(html.indexOf('const picks=new Set()'),html.indexOf('async function load(useCache'));
 const els=new Map(),$=id=>{if(!els.has(id))els.set(id,{value:'',focus(){this.focused=true},removeAttribute(){},click(){this.clicked=true}});return els.get(id)};
 const c=vm.createContext({$,activeModule:'runninghub',URL,Blob,api:async()=>({format:'test-encrypted',body:'ciphertext'})});
 vm.runInContext(src,c);await $('exportBackup').onclick();assert.match($('backupLog').textContent,/先勾选/);
 vm.runInContext("picks.add('fake')",c);await $('exportBackup').onclick();assert.equal($('backupPass').focused,true);
 $('backupPass').value='test-only-password';await $('exportBackup').onclick();const link=$('backupDownload');assert.equal(link.clicked,true);assert.equal($('backupResult').hidden,false);assert.match(link.download,/\.backup\.json$/);assert.deepEqual(await(await fetch(link.href)).json(),{format:'test-encrypted',body:'ciphertext'});vm.runInContext('resetBackup()',c);
});
