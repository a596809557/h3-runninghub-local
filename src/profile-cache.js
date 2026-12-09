'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const disposable=['component_crx_cache','ProvenanceData','Edge Entity Extraction','Edge Wallet','Edge Shopping','BrowserMetrics','GPUPersistentCache','Default/Cache','Default/Code Cache','Default/GPUCache','ShaderCache','GrShaderCache','GraphiteDawnCache','EdgeLanguageDetectionModel'];
async function trimProfile(root,profile,archive=false){
 const base=await fs.realpath(root),dir=path.resolve(profile),relative=path.relative(base,dir).split(path.sep);
 const allowed=archive?relative.length===4&&relative[0]==='artifacts'&&relative[1]==='20261207-runninghub-profile-auth-fix'&&relative[2]==='removed-domestic-profile':relative.length===4&&relative[0]==='data'&&relative[1]==='jobs'&&['runninghub-profiles','runninghub-cn-profiles'].includes(relative[2]);
 if(!allowed||!/^[0-9a-f]{32}$/.test(relative[3])||path.relative(dir,await fs.realpath(dir))!=='')throw Error('不是项目专用配置目录');
 for(const name of disposable){const target=path.resolve(dir,name),rel=path.relative(dir,target);if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('缓存路径越界');
 let real;try{real=await fs.realpath(target)}catch(e){if(e.code==='ENOENT')continue;throw e}
 if(path.relative(target,real)!=='')continue;await fs.rm(target,{recursive:true,force:true,maxRetries:2,retryDelay:100});}
}
module.exports={trimProfile};
