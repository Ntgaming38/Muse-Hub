import {readFileSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
let template=readFileSync(new URL('../.env.example',import.meta.url),'utf8');
for(const k of ['OWNER_API_KEY','AI_QUAN_LY_KEY','AI_LAP_TRINH_KEY','AI_KIEM_DUYET_KEY'])template=template.replace(`${k}=`,`${k}=${randomBytes(32).toString('hex')}`);
try{writeFileSync('.env',template,{flag:'wx',mode:0o600});console.log('Đã tạo .env với bốn khóa riêng biệt. Hãy giữ bí mật các khóa này.');}catch(e){if(e.code==='EEXIST')console.log('Tệp .env đã tồn tại; giữ nguyên cấu hình.');else throw e;}
