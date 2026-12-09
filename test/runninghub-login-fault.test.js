const test=require('node:test'),assert=require('node:assert/strict');
const {loginFault,nextLoginFault}=require('../src/runninghub-login-fault');
test('only confirmed session loss marks an account; quota and job errors do not',()=>{
 for(const error of ['免费额度不可用','上游限频','多次生成均未入队成功','网络超时','账号已封禁'])assert.equal(nextLoginFault(null,error),null);
 assert.equal(loginFault({reason:'免费额度不可用或未确认',clearable:false}),null);
 const fault=nextLoginFault(null,Error('TOKEN_EXPIRED'));assert.equal(loginFault(fault),fault);
 assert.equal(nextLoginFault(fault,'网络超时'),fault);assert.equal(nextLoginFault(fault,null),null);
});
