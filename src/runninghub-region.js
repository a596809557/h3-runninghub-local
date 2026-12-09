'use strict';

const MODEL_QUERY='?mode=video&model=grp_5947bf0b6892';
const REGIONS=Object.freeze({
 runninghub:Object.freeze({id:'runninghub',name:'RunningHub 国际版',edition:'international',origin:'https://www.runninghub.ai',cookieSite:'international',profileFolder:'runninghub-profiles'}),
 'runninghub-cn':Object.freeze({id:'runninghub-cn',name:'RunningHub 国内版',edition:'domestic',origin:'https://www.runninghub.cn',cookieSite:'domestic',profileFolder:'runninghub-cn-profiles'})
});

function isRunningHubModule(module){return Object.hasOwn(REGIONS,module||'runninghub');}
function runningHubConfig(module='runninghub'){
 const value=REGIONS[module||'runninghub'];
 if(!value)throw new Error('RunningHub 版本无效');
 return {...value,home:value.origin+'/',runowUrl:value.origin+'/runow/home'+MODEL_QUERY,domain:new URL(value.origin).hostname.replace(/^www/, '')};
}
function runningHubModulesForRequest(module='runninghub'){return module==='runninghub'?['runninghub','runninghub-cn']:[module];}
function runningHubUrlMatches(module,url){try{const host=new URL(url).hostname,root=new URL(runningHubConfig(module).origin).hostname.replace(/^www\./,'');return host===root||host.endsWith('.'+root);}catch{return false;}}
function shuffleAccounts(accounts,random=Math.random){
 const values=[...accounts];
 for(let i=values.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[values[i],values[j]]=[values[j],values[i]];}
 return values;
}

module.exports={REGIONS,isRunningHubModule,runningHubConfig,runningHubModulesForRequest,runningHubUrlMatches,shuffleAccounts};
