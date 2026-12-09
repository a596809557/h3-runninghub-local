'use strict';
const reason='登录凭证失效';
function loginFault(value){return value?.clearable===true&&value.reason===reason?value:null;}
function nextLoginFault(previous,error){
 if(!error)return null; // Successfully authenticated, even if quota is zero.
 const known=loginFault(previous);
 if(!/登录(?:态|状态|凭证|令牌)?(?:已)?(?:失效|过期)|登录令牌不存在|未登录|TOKEN_EXPIRED|INVALID_TOKEN/i.test(String(error.message||error)))return known;
 return known||{reason,clearable:true,at:new Date().toISOString()};
}
module.exports={loginFault,nextLoginFault};
