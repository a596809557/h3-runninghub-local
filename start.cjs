'use strict';
const path=require('node:path');
const {startStandaloneService}=require('./src/standalone-service');
startStandaloneService({root:__dirname,userData:path.join(__dirname,'data')}).then(()=>console.log('H3: http://127.0.0.1:32291/admin')).catch(e=>{console.error(e.message);process.exit(1)});
