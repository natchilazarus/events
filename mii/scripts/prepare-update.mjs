import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {randomBytes, randomUUID} from 'node:crypto';
import {deriveKey, seal} from '../site/crypto.mjs';

async function readInput() {
  if (!process.stdin.isTTY) {let value='';for await(const chunk of process.stdin)value+=chunk;return value;}
  process.stdout.write('Ready for update JSON on stdin (input is hidden).\n');
  process.stdin.setRawMode(true);process.stdin.setEncoding('utf8');
  return new Promise((resolve,reject)=>{
    let value='';
    const onData=chunk=>{
      if(chunk.includes('\u0003')){process.stdin.setRawMode(false);process.stdin.pause();reject(new Error('Cancelled'));return;}
      value+=chunk;
      if(value.includes('\n')){process.stdin.off('data',onData);process.stdin.setRawMode(false);process.stdin.pause();resolve(value.trim());}
    };
    process.stdin.on('data',onData);
  });
}

const input=JSON.parse(await readInput());
if(typeof input.password!=='string'||!input.password.length)throw new Error('Password required');
if(!input.slides&&!input.resources)throw new Error('Provide slides or resources');
for(const item of [input.slides,...(input.resources||[])].filter(Boolean)){
  const hasSource=item.kind==='prompt-set'
    ? Array.isArray(item.prompts)&&item.prompts.length>0&&item.prompts.every(prompt=>typeof prompt.title==='string'&&prompt.title.trim()&&typeof prompt.text==='string'&&prompt.text.trim())
    : item.kind==='prompt' ? typeof item.text==='string'&&item.text.trim().length>0 : !!(item.transfer||item.localFile);
  if(typeof item.title!=='string'||!item.title.trim()||!hasSource)throw new Error('Each update needs a title and source or prompt text');
  if(['prompt','prompt-set'].includes(item.kind)&&(!item.id||item===input.slides))throw new Error('Prompt resources need a stable resource id');
  if(item.id&&!/^[a-z0-9-]+$/.test(item.id))throw new Error('Invalid resource id');
}
await mkdir('site/content',{recursive:true});await mkdir('content',{recursive:true});
let config;
try{config=JSON.parse(await readFile('site/content/crypto.json','utf8'));}catch(e){if(e.code!=='ENOENT')throw e;config={format:1,kdf:'PBKDF2-SHA256',iterations:600000,salt:randomBytes(16).toString('base64')};}
const key=await deriveKey(input.password,config);
const plan={revision:randomUUID(),slides:input.slides||null,resources:input.resources||null};
const encrypted=await seal(key,new TextEncoder().encode(JSON.stringify(plan)),'update-plan');
await writeFile('site/content/crypto.json',JSON.stringify(config,null,2)+'\n');
await writeFile('content/update.enc',Buffer.from(encrypted).toString('base64')+'\n');
console.log(JSON.stringify({prepared:true,revision:plan.revision,slides:!!plan.slides,resources:plan.resources?.length||0}));


