import {readFileSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
let template=readFileSync(new URL('../.env.example',import.meta.url),'utf8');
for(const k of ['OWNER_API_KEY','MUSE_01_KEY','MUSE_02_KEY','MUSE_03_KEY'])template=template.replace(`${k}=`,`${k}=${randomBytes(32).toString('hex')}`);
try{writeFileSync('.env',template,{flag:'wx',mode:0o600});console.log('Created .env with four unique keys. Keep private.');}catch(e){if(e.code==='EEXIST')console.log('.env already exists; untouched.');else throw e;}
