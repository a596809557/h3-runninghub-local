'use strict';
const ratios=Object.freeze(['Auto','1:1','2:3','3:2','3:4','4:3','9:16','16:9','21:9']);
const qualities=Object.freeze(['768p','480p','1080p']);
const durations=Object.freeze(Array.from({length:12},(_,i)=>i+4));
const defaults=Object.freeze({ratio:'1:1',quality:'1080p',duration:10});
// OpenAI size values are compatibility presets, not output pixel guarantees.
// Keep the historical 720 sizes mapping to H3's 768p quality.
const presets={
 '768p':['768x768','768x1152','1152x768','768x1024','1024x768','720x1280','1280x720','1792x768'],
 '480p':['480x480','480x720','720x480','480x640','640x480','480x854','854x480','1120x480'],
 '1080p':['1080x1080','1080x1620','1620x1080','1080x1440','1440x1080','1080x1920','1920x1080','2520x1080'],
};
const sizeOptions=Object.freeze(qualities.flatMap(quality=>presets[quality].map((size,index)=>Object.freeze({size,ratio:ratios[index+1],quality}))));
const sizes=Object.freeze(sizeOptions.map(s=>s.size));
module.exports=Object.freeze({ratios,qualities,durations,defaults,sizeOptions,sizes});
