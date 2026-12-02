import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile,cp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {deriveKey,seal,open} from '../site/crypto.mjs';

const config={format:1,kdf:'PBKDF2-SHA256',iterations:600000,salt:randomBytes(16).toString('base64')};
const key=await deriveKey('test-only-passphrase',config);
const original=new TextEncoder().encode('%PDF-1.7 confidential slide data');

test('content decrypts byte-for-byte with the correct password',async()=>{
  const ciphertext=await seal(key,original,'page:example');
  assert.deepEqual(await open(key,ciphertext,'page:example'),original);
  assert.equal(Buffer.from(ciphertext).includes(Buffer.from(original)),false);
});
test('an incorrect password cannot decrypt a page',async()=>{
  const ciphertext=await seal(key,original,'page:example');
  const wrong=await deriveKey('wrong-passphrase',config);
  await assert.rejects(open(wrong,ciphertext,'page:example'));
});
test('changed ciphertext and substituted pages are rejected',async()=>{
  const ciphertext=await seal(key,original,'page:example');
  await assert.rejects(open(key,ciphertext,'manifest'));
  ciphertext[ciphertext.length-1]^=1;
  await assert.rejects(open(key,ciphertext,'page:example'));
});
test('re-encrypting the same page uses a fresh nonce',async()=>{
  const first=await seal(key,original,'page:example');
  const second=await seal(key,original,'page:example');
  assert.notDeepEqual(first,second);
});
test('malformed files and downgraded key derivation are rejected',async()=>{
  await assert.rejects(open(key,new Uint8Array(5),'manifest'));
  await assert.rejects(deriveKey('test-only-passphrase',{...config,iterations:1}));
});

test('publication keeps prompts, previews and PDF downloads encrypted',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'events-protected-build-'));
  try{
    await mkdir(join(temp,'site/content'),{recursive:true});
    await mkdir(join(temp,'content'),{recursive:true});
    await mkdir(join(temp,'scripts'),{recursive:true});
    for(const name of ['index.html','styles.css','app.mjs','crypto.mjs','favicon.svg','robots.txt','.nojekyll'])await cp(new URL('../site/'+name,import.meta.url),join(temp,'site',name));
    await cp(fileURLToPath(new URL('./build.mjs',import.meta.url)),join(temp,'scripts/build.mjs'));
    const encode=value=>new TextEncoder().encode(value);
    const pdf=encode('%PDF-1.7\nprivate checklist fixture');
    const image=new Uint8Array([255,216,255,217]);
    const resources=[
      {id:'voice',kind:'prompt',title:'Voice profile',text:'Private voice profile prompt'},
      {id:'analytics',kind:'prompt-set',title:'Analytics',session:2,prompts:[{title:'Measure',text:'Private analytics prompt'}]},
      {id:'checklist',title:'Checklist',source:{id:'checklist-source',path:'content/checklist-source.enc',bytes:pdf.length,sha256:createHash('sha256').update(pdf).digest('hex')},pages:[{id:'checklist-page',path:'content/checklist-page.enc',ratio:0.7,alt:'Checklist page'}]}
    ];
    await writeFile(join(temp,'site/content/crypto.json'),JSON.stringify(config));
    await writeFile(join(temp,'site/content/manifest.enc'),await seal(key,encode(JSON.stringify({format:1,resources,appliedUpdateId:'fixture'})),'manifest'));
    await writeFile(join(temp,'content/update.enc'),Buffer.from(await seal(key,encode(JSON.stringify({revision:'fixture'})),'update-plan')).toString('base64'));
    await writeFile(join(temp,'site/content/checklist-source.enc'),await seal(key,pdf,'source:checklist-source'));
    await writeFile(join(temp,'site/content/checklist-page.enc'),await seal(key,image,'page:checklist-page'));
    const result=spawnSync(process.execPath,['scripts/build.mjs'],{cwd:temp,env:{...process.env,EVENT_PASSWORD:'test-only-passphrase'},encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
    const files=await readdir(join(temp,'dist'),{recursive:true});
    assert.equal(files.some(name=>/\.(pdf|jpe?g|png)$|resources\.json$/.test(name)),false);
    const encrypted=await readFile(join(temp,'dist/mii/content/manifest.enc'));
    const manifest=JSON.parse(new TextDecoder().decode(await open(key,encrypted,'manifest')));
    assert.equal(manifest.resources.length,3);
    assert.equal(manifest.resources[0].text,resources[0].text);
    assert.equal(manifest.resources[1].prompts[0].text,resources[1].prompts[0].text);
    const wrong=await deriveKey('incorrect-event-password',config);
    await assert.rejects(open(wrong,encrypted,'manifest'));
    for(const file of files){
      if(file==='mii'||file==='mii/content')continue;
      const bytes=await readFile(join(temp,'dist',file));
      assert.equal(bytes.includes(Buffer.from(resources[0].text)),false,file);
      assert.equal(bytes.includes(Buffer.from(resources[1].prompts[0].text)),false,file);
    }
    assert.deepEqual(await open(key,await readFile(join(temp,'dist/mii/content/checklist-source.enc')),'source:checklist-source'),pdf);
    assert.deepEqual(await open(key,await readFile(join(temp,'dist/mii/content/checklist-page.enc')),'page:checklist-page'),image);
  }finally{await rm(temp,{recursive:true,force:true});}
});

