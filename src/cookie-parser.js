'use strict';
const {siteHome,siteDomain}=require('./sites');
function cookieDetails(c,site='domestic') {
  const home=siteHome(site);
  if (!c || typeof c.name !== 'string' || !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(c.name) || typeof c.value !== 'string' || /[\r\n\0;]/.test(c.value)) throw new Error('Cookie 名称或值无效');
  const domain = c.domain || new URL(home).hostname;
  if (!siteDomain(domain.replace(/^\./,''),site)) throw new Error('仅允许 RunningHub 域名的 Cookie');
  const result = {url:`https://${domain.replace(/^\./,'')}/`,name:c.name,value:c.value,path:c.path || '/',secure:c.secure !== false,httpOnly:Boolean(c.httpOnly)};
  if (c.domain && !c.name.startsWith('__Host-')) result.domain = domain;
  if (c.name.startsWith('__Host-')) result.path = '/';
  if (['unspecified','no_restriction','lax','strict'].includes(c.sameSite)) result.sameSite = c.sameSite;
  const expiry = Number(c.expirationDate ?? c.expires);
  // Header imports have no expiry: retain locally for 30 days, without implying server validity.
  result.expirationDate = Number.isFinite(expiry) && expiry > 0 ? expiry : Math.floor(Date.now()/1000)+30*86400;
  return result;
}
function parseCookieHeader(raw,site='domestic') {
  const map = new Map();
  for (const segment of raw.trim().replace(/^Cookie:\s*/i,'').split(';')) {
    if (!segment.trim()) continue;
    const i = segment.indexOf('=');
    if (i < 1) throw new Error('Cookie 应为 name=value 格式');
    const c = {name:segment.slice(0,i).trim(), value:segment.slice(i+1).trim()};
    cookieDetails(c,site); map.set(c.name,c);
  }
  if (!map.size) throw new Error('没有可导入的 Cookie');
  return [...map.values()];
}
function parseCookieAccounts(raw,site='domestic') {
  siteHome(site);
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 2*1024*1024) throw new Error('Cookie 内容为空或超过 2MB');
  raw = raw.replace(/^\uFEFF/,'').trim();
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const value = JSON.parse(raw); const list = Array.isArray(value) ? value : value.cookies;
    if (!Array.isArray(list) || !list.length) throw new Error('JSON 中没有 Cookie 数组');
    list.forEach(c=>cookieDetails(c,site));
    return [{displayName:'',cookies:list}];
  }
  return raw.split(/\r?\n/).filter(x=>x.trim()).map(line=>{
    const pipe = line.indexOf('|');
    const named = pipe > 0 && !line.slice(0,pipe).includes('=');
    return {displayName:named ? line.slice(0,pipe).trim() : '',cookies:parseCookieHeader(named?line.slice(pipe+1):line,site)};
  });
}
module.exports = {parseCookieAccounts,parseCookieHeader,cookieDetails};

