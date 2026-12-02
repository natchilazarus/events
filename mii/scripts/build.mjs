import {readFile,writeFile,mkdir,rm,cp,readdir,mkdtemp} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {deriveKey,open,seal,fromBase64} from '../site/crypto.mjs';

const encoder=new TextEncoder();
const decoder=new TextDecoder();
const password=process.env.EVENT_PASSWORD;
if(!password)throw new Error('Set the EVENT_PASSWORD repository secret before building.');
const config=JSON.parse(await readFile('site/content/crypto.json','utf8'));
const key=await deriveKey(password,config);
let plan;
try{plan=JSON.parse(decoder.decode(await open(key,fromBase64((await readFile('content/update.enc','utf8')).trim()),'update-plan')));}catch{throw new Error('The update cannot be unlocked with EVENT_PASSWORD.');}
let manifest={format:1,resources:[],appliedUpdateId:null};
try{manifest=JSON.parse(decoder.decode(await open(key,await readFile('site/content/manifest.enc'),'manifest')));}catch(e){if(e.code!=='ENOENT')throw new Error('Existing content could not be unlocked.');}
let manifestChanged=Object.hasOwn(manifest,'slides');
delete manifest.slides;
if(plan.slides)throw new Error('This website accepts resources only.');

function run(command,args,input){
  const result=spawnSync(command,args,{input,encoding:'utf8',maxBuffer:30*1024*1024});
  if(result.status!==0)throw new Error(`${command} could not complete. Check the build prerequisites or refresh the source file.`);
  return result.stdout;
}

async function saveEncrypted(name,bytes,context){
  await writeFile(join('site',name),await seal(key,bytes,context));
}

async function renderDocument(update){
  const temp=await mkdtemp(join(tmpdir(),'natchi-event-'));
  try{
    const pdf=join(temp,'source.pdf');
    if(update.localFile){await cp(resolve(update.localFile),pdf);}else{
      // Preserve the complete Library transfer and use its maintained helper.
      run('python3',[resolve('scripts/library_file_transfer.py'),'materialize',pdf],JSON.stringify(update.transfer));
    }
    const bytes=await readFile(pdf);
    if(bytes.subarray(0,5).toString()!=='%PDF-')throw new Error('The source is not a PDF.');
    if(update.transfer?.size_bytes&&update.transfer.size_bytes!==bytes.length)throw new Error('PDF size did not match its source.');
    const fingerprint=createHash('sha256').update(bytes).digest('hex');
    const id='resource-'+fingerprint.slice(0,20);
    const info=run('pdfinfo',[pdf]);
    const count=Number(info.match(/^Pages:\s+(\d+)/m)?.[1]);
    if(!Number.isInteger(count)||count<1||count>500)throw new Error('Unsupported PDF page count.');
    run('pdftoppm',['-jpeg','-jpegopt','quality=92,optimize=y','-scale-to','2200',pdf,join(temp,'page')]);
    const text=run('pdftotext',['-layout',pdf,'-']).split('\f');
    const files=(await readdir(temp)).filter(name=>/^page-\d+\.jpg$/.test(name)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0]));
    if(files.length!==count)throw new Error('Not every PDF page was rendered.');
    const pages=[];
    for(let i=0;i<files.length;i++){
      const pageId=id+'-'+String(i+1).padStart(3,'0');
      const path='content/'+pageId+'.enc';
      const dimensions=run('pdfinfo',['-f',String(i+1),'-l',String(i+1),pdf]);
      const size=dimensions.match(/(?:Page\s+\d+\s+size|Page size):\s+([\d.]+)\s+x\s+([\d.]+)\s+pts/);
      if(!size)throw new Error('Could not read page dimensions.');
      const description=(text[i]||'').trim().split('\n').map(value=>value.trim()).filter(Boolean).slice(0,3).join(' ').slice(0,220);
      await saveEncrypted(path,await readFile(join(temp,files[i])),'page:'+pageId);
      pages.push({id:pageId,path,ratio:Number(size[1])/Number(size[2]),alt:`Page ${i+1} of ${count}${description?': '+description:''}`});
    }
    const sourcePath='content/'+id+'-source.enc';
    await saveEncrypted(sourcePath,bytes,'source:'+id);
    console.log(`Prepared ${count} encrypted resource pages.`);
    return{id:update.id||id,title:update.title,version:update.version||'v1',pages,source:{path:sourcePath,id,sha256:fingerprint,bytes:bytes.length,libraryFileId:update.transfer?.library_file_id||null,fileId:update.transfer?.file_id||null},updatedAt:new Date().toISOString()};
  }finally{await rm(temp,{recursive:true,force:true});}
}

if(plan.revision!==manifest.appliedUpdateId){
  if(plan.resources){
    for(const resource of plan.resources){
      if(!resource.id)throw new Error('Resources need a stable id for future updates.');
      let record;
      if(resource.kind==='prompt-set'){
        if(typeof resource.title!=='string'||!resource.title.trim()||!Array.isArray(resource.prompts)||!resource.prompts.length||!resource.prompts.every(prompt=>typeof prompt.title==='string'&&prompt.title.trim()&&typeof prompt.text==='string'&&prompt.text.trim()))throw new Error('Prompt sets need a title and valid prompts.');
        record={id:resource.id,kind:'prompt-set',title:resource.title,session:resource.session||null,description:resource.description||'',url:resource.url||null,linkLabel:resource.linkLabel||null,prompts:resource.prompts.map(prompt=>({title:prompt.title,text:prompt.text})),version:resource.version||'v1',updatedAt:new Date().toISOString()};
      }else if(resource.kind==='prompt'){
        if(typeof resource.title!=='string'||!resource.title.trim()||typeof resource.text!=='string'||!resource.text.trim())throw new Error('Prompt resources need a title and text.');
        record={id:resource.id,kind:'prompt',title:resource.title,text:resource.text,version:resource.version||'v1',updatedAt:new Date().toISOString()};
      }else record=await renderDocument(resource);
      const index=manifest.resources.findIndex(value=>value.id===resource.id);
      if(index===-1)manifest.resources.push(record);else manifest.resources[index]=record;
    }
  }
  if(!manifest.resources.length)throw new Error('The initial update needs resources.');
  manifest.appliedUpdateId=plan.revision;
  manifestChanged=true;
}
if(manifestChanged)await saveEncrypted('content/manifest.enc',encoder.encode(JSON.stringify(manifest)),'manifest');

// Retain only the current encrypted files; prior versions remain in Git history.
const retained=new Set(['manifest.enc','crypto.json']);
for(const document of manifest.resources){
  if(['prompt','prompt-set'].includes(document.kind))continue;
  retained.add(document.source.path.split('/').at(-1));
  for(const page of document.pages)retained.add(page.path.split('/').at(-1));
}
for(const name of await readdir('site/content'))if(!retained.has(name))await rm(join('site/content',name));
await rm('dist',{recursive:true,force:true});await mkdir('dist/mii/content',{recursive:true});
const expectedFiles=new Set(['.nojekyll','robots.txt','mii/content/manifest.enc','mii/content/crypto.json']);
for(const file of ['index.html','styles.css','app.mjs','crypto.mjs','favicon.svg','robots.txt','.nojekyll']){
  await cp(join('site',file),join('dist/mii',file));expectedFiles.add('mii/'+file);
}
await writeFile('dist/.nojekyll','\n');await writeFile('dist/robots.txt','User-agent: *\nDisallow: /\n');

async function readEncrypted(path,context){
  if(!/^content\/[a-z0-9-]+\.enc$/.test(path))throw new Error('Invalid source path.');
  return await open(key,await readFile(join('site',path)),context);
}

const resources=[];
for(const resource of manifest.resources){
  if(!/^[a-z0-9-]+$/.test(resource.id))throw new Error('Invalid resource id.');
  if(resource.kind==='prompt'){
    resources.push({id:resource.id,kind:resource.kind,title:resource.title,text:resource.text,version:resource.version,updatedAt:resource.updatedAt});continue;
  }
  if(resource.kind==='prompt-set'){
    resources.push({id:resource.id,kind:resource.kind,title:resource.title,session:resource.session,description:resource.description,url:resource.url,linkLabel:resource.linkLabel,prompts:resource.prompts,version:resource.version,updatedAt:resource.updatedAt});continue;
  }
  const bytes=await readEncrypted(resource.source.path,'source:'+resource.source.id);
  if(decoder.decode(bytes.subarray(0,5))!=='%PDF-'||bytes.length!==resource.source.bytes||createHash('sha256').update(bytes).digest('hex')!==resource.source.sha256)throw new Error('Resource PDF integrity check failed.');
  await cp(join('site',resource.source.path),join('dist/mii',resource.source.path));expectedFiles.add('mii/'+resource.source.path);
  const pages=[];
  for(const page of resource.pages){
    const image=await readEncrypted(page.path,'page:'+page.id);
    if(image[0]!==255||image[1]!==216)throw new Error('Resource preview is not a JPEG.');
    await cp(join('site',page.path),join('dist/mii',page.path));expectedFiles.add('mii/'+page.path);
    pages.push({id:page.id,path:page.path,ratio:page.ratio,alt:page.alt});
  }
  resources.push({id:resource.id,kind:'document',title:resource.title,pages,source:{id:resource.source.id,path:resource.source.path,bytes:resource.source.bytes,sha256:resource.source.sha256},version:resource.version,updatedAt:resource.updatedAt});
}
await writeFile('dist/mii/content/manifest.enc',await seal(key,encoder.encode(JSON.stringify({format:1,resources,updatedAt:new Date().toISOString()})),'manifest'));
await cp('site/content/crypto.json','dist/mii/content/crypto.json');

const publicFiles=(await readdir('dist',{recursive:true})).filter(name=>!['mii','mii/content'].includes(name));
if(publicFiles.some(name=>!expectedFiles.has(name))||[...expectedFiles].some(name=>!publicFiles.includes(name)))throw new Error('Unexpected public output files.');
if(publicFiles.some(name=>/\.(pdf|jpe?g|png)$/i.test(name)||name.endsWith('/resources.json')||/(?:^|\/)slides-/.test(name)))throw new Error('Unencrypted resources found in the published output.');
for(const file of publicFiles.filter(name=>/\.(html|mjs|css|json|txt|svg)$/i.test(name))){
  const body=await readFile(join('dist',file),'utf8');
  if(body.includes(password)||body.includes('download_url')||body.includes('oaiusercontent.com'))throw new Error('Publisher credentials found in the published output.');
}
const promptCount=resources.reduce((count,resource)=>count+(resource.kind==='prompt'?1:resource.prompts?.length||0),0);
console.log(`Ready to publish ${resources.length} password-protected resources and ${promptCount} copyable prompts.`);
console.log('Published files: '+JSON.stringify([...expectedFiles].sort()));




