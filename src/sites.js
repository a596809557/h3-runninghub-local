'use strict';
const SITES={domestic:'https://www.runninghub.cn/',international:'https://www.runninghub.ai/',dola:'https://www.dola.com/',chatgpt:'https://chatgpt.com/',higgsfield:'https://higgsfield.ai/zh/ai/video?model=seedance_2_5'};
function siteHome(site='domestic'){if(!Object.hasOwn(SITES,site))throw new Error('无效的站点');return SITES[site];}
function siteDomain(domain,site='domestic'){const root=new URL(siteHome(site)).hostname.replace(/^www\./,'');return domain===root||domain.endsWith('.'+root);}
module.exports={siteHome,siteDomain};
