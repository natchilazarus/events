import {deriveKey, open, fromBase64, toBase64} from './crypto.mjs';

const gate = document.querySelector('#gate');
const viewer = document.querySelector('#viewer');
const form = document.querySelector('#unlock-form');
const input = document.querySelector('#password');
const button = document.querySelector('#unlock-button');
const error = document.querySelector('#unlock-error');
const main = document.querySelector('#main');
const storageKey = 'events-unlock-v1:' + location.pathname;
const objectUrls = new Set();
let key, manifest, observer, currentView;
let renderGeneration = 0;

async function getFile(path) {
  const response = await fetch(new URL(path, location.href), {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer'});
  if (!response.ok) throw new Error('File unavailable');
  return new Uint8Array(await response.arrayBuffer());
}

async function readManifest(candidate) {
  return JSON.parse(new TextDecoder().decode(await open(candidate, await getFile('./content/manifest.enc'), 'manifest')));
}

function safeRecord(record) {
  return record && typeof record.title === 'string' && Array.isArray(record.pages) && record.pages.every(page => /^content\/[a-z0-9-]+\.enc$/.test(page.path) && /^[a-z0-9-]+$/.test(page.id) && Number.isFinite(page.ratio) && page.ratio > 0);
}

function setManifest(value) {
  const safePrompt = prompt => prompt && typeof prompt.title === 'string' && typeof prompt.text === 'string' && prompt.text.trim().length > 0;
  const safeResource = resource => resource?.kind === 'prompt-set'
    ? typeof resource.title === 'string' && Array.isArray(resource.prompts) && resource.prompts.length > 0 && resource.prompts.every(safePrompt)
    : resource?.kind === 'prompt' ? safePrompt(resource) : safeRecord(resource);
  if (!safeRecord(value.slides) || !Array.isArray(value.resources) || !value.resources.every(safeResource)) throw new Error('Invalid content manifest');
  manifest = value;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try {await navigator.clipboard.writeText(text);return;} catch {}
  }
  const previousFocus = document.activeElement;
  const buffer = document.createElement('textarea');
  buffer.className = 'copy-buffer';buffer.value = text;buffer.readOnly = true;buffer.tabIndex = -1;
  buffer.setAttribute('aria-hidden','true');
  document.body.append(buffer);buffer.select();buffer.setSelectionRange(0,buffer.value.length);
  let copied = false;
  try {copied = document.execCommand('copy');} finally {buffer.remove();previousFocus?.focus({preventScroll:true});}
  if (!copied) throw new Error('Clipboard unavailable');
}

function renderPrompt(resource, section) {
  section.classList.add('prompt-card');
  const description = document.createElement('p');description.className = 'prompt-description';
  description.textContent = 'Copy this prompt and paste it into your preferred AI tool to start the activity.';
  section.append(description);renderPromptControls(resource,section);
}

function renderPromptControls(resource, section) {
  const actions = document.createElement('div');actions.className = 'prompt-actions';
  const copy = document.createElement('button');copy.type = 'button';copy.className = 'copy-prompt';copy.textContent = 'Copy prompt';
  const status = document.createElement('span');status.className = 'copy-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
  const details = document.createElement('details');details.className = 'prompt-details';
  const summary = document.createElement('summary');summary.textContent = 'Read the full prompt';
  const text = document.createElement('pre');text.className = 'prompt-text';text.textContent = resource.text;text.tabIndex = 0;
  details.append(summary,text);
  copy.addEventListener('click',async () => {
    copy.disabled = true;status.textContent = '';
    try {
      await copyText(resource.text);
      copy.textContent = 'Copied!';status.textContent = 'Prompt copied. Paste it into your AI tool.';
    } catch {
      details.open = true;status.textContent = 'Copy was blocked. Select and copy the prompt below.';text.focus();
    } finally {copy.disabled = false;}
  });
  actions.append(copy,status);section.append(actions,details);
}

function renderPromptSet(resource, section) {
  section.classList.add('prompt-card','prompt-set');
  const description = document.createElement('p');description.className = 'prompt-description';description.textContent = resource.description || '';
  section.append(description);
  if(resource.url && /^https:\/\//.test(resource.url)){
    const link = document.createElement('a');link.className = 'platform-link';link.href = resource.url;link.target = '_blank';link.rel = 'noopener noreferrer';link.textContent = resource.linkLabel || 'Open platform';section.append(link);
  }
  resource.prompts.forEach(prompt => {
    const item = document.createElement('section');item.className = 'prompt-item';
    const title = document.createElement('h4');title.className = 'prompt-item-title';title.textContent = prompt.title;
    item.append(title);renderPromptControls(prompt,item);section.append(item);
  });
}

async function loadPage(figure, page, generation) {
  if (figure.dataset.loading === 'yes') return;
  figure.dataset.loading = 'yes';
  const pageKey = key;
  try {
    const bytes = await open(pageKey, await getFile('./' + page.path), 'page:' + page.id);
    if (generation !== renderGeneration) return;
    const url = URL.createObjectURL(new Blob([bytes], {type:'image/jpeg'}));
    objectUrls.add(url);
    const image = document.createElement('img');
    image.alt = page.alt || 'Slide';
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    if (generation !== renderGeneration) {URL.revokeObjectURL(url);objectUrls.delete(url);return;}
    figure.replaceChildren(image);
    figure.classList.remove('pending');
    figure.removeAttribute('aria-busy');
  } catch {
    if (generation !== renderGeneration) return;
    figure.dataset.loading = 'no';
    figure.removeAttribute('aria-busy');
    const wrapper = document.createElement('div');
    wrapper.className = 'slide-error';
    const retry = document.createElement('button');
    retry.textContent = 'Reload slide';
    retry.addEventListener('click', () => {figure.replaceChildren();void loadPage(figure,page,generation);});
    wrapper.append(retry);
    figure.replaceChildren(wrapper);
  }
}

function renderStack(record, parent, generation) {
  const stack = document.createElement('div');
  stack.className = 'slide-stack';
  record.pages.forEach((page,index) => {
    const figure = document.createElement('figure');
    figure.className = 'slide pending';
    figure.style.aspectRatio = String(page.ratio);
    figure.setAttribute('aria-busy','true');
    figure.setAttribute('aria-label', page.alt || `Slide ${index + 1}`);
    figure._page = page;
    stack.append(figure);
    observer.observe(figure);
  });
  parent.append(stack);
}

function renderDocument(resource, section, generation) {
  section.classList.add('document-card');
  const details = document.createElement('details');details.className = 'document-preview';
  const summary = document.createElement('summary');summary.textContent = `Preview PDF (${resource.pages.length} ${resource.pages.length === 1 ? 'page' : 'pages'})`;
  const preview = document.createElement('div');preview.className = 'document-pages';
  details.append(summary,preview);
  let previewReady = false;
  details.addEventListener('toggle',() => {
    if (details.open && !previewReady && generation === renderGeneration) {
      previewReady = true;renderStack(resource,preview,generation);
    }
  });
  const actions = document.createElement('div');actions.className = 'document-actions';
  const download = document.createElement('button');download.type = 'button';download.className = 'download-pdf';download.textContent = 'Download PDF';
  const status = document.createElement('span');status.className = 'download-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
  download.addEventListener('click',async () => {
    download.disabled = true;download.textContent = 'Preparing PDF…';status.textContent = '';
    try {
      const source = resource.source;
      if (!source || !/^content\/[a-z0-9-]+\.enc$/.test(source.path) || !/^[a-z0-9-]+$/.test(source.id)) throw new Error('PDF source unavailable');
      const bytes = await open(key,await getFile('./' + source.path),'source:' + source.id);
      if (new TextDecoder().decode(bytes.subarray(0,5)) !== '%PDF-' || bytes.length !== source.bytes) throw new Error('Invalid PDF');
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),value => value.toString(16).padStart(2,'0')).join('');
      if (digest !== source.sha256) throw new Error('PDF integrity check failed');
      if (generation !== renderGeneration) return;
      const url = URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
      const link = document.createElement('a');link.href = url;link.download = resource.title.replace(/[^a-z0-9]+/gi,'-').replace(/^-+|-+$/g,'') + '.pdf';link.hidden = true;
      document.body.append(link);link.click();link.remove();
      setTimeout(() => URL.revokeObjectURL(url),30000);
      status.textContent = 'PDF download started.';
    } catch {
      status.textContent = 'Unable to download the PDF. Please try again.';
    } finally {download.disabled = false;download.textContent = 'Download PDF';}
  });
  actions.append(download,status);section.append(details,actions);
}

function render() {
  currentView = new URLSearchParams(location.search).get('view') === 'resources' ? 'resources' : 'slides';
  renderGeneration += 1;
  const generation = renderGeneration;
  observer?.disconnect();
  objectUrls.forEach(url => URL.revokeObjectURL(url));
  objectUrls.clear();
  main.replaceChildren();
  observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {observer.unobserve(entry.target);void loadPage(entry.target,entry.target._page,generation);}
    });
  }, {rootMargin:'1000px 0px'});
  for (const view of ['slides','resources']) {
    const link = document.querySelector('#' + view + '-link');
    if (currentView === view) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
  document.title = (currentView === 'slides' ? manifest.slides.title : 'Resources') + ' | Private event';
  if (currentView === 'slides') {
    const title = document.createElement('h1');title.className='page-title';title.textContent=manifest.slides.title;
    main.append(title);renderStack(manifest.slides,main,generation);
  } else if (manifest.resources.length) {
    const title = document.createElement('h1');title.className='page-title';title.textContent='Resources';main.append(title);
    let session2HeadingAdded = false;
    manifest.resources.forEach((resource,index) => {
      if(index>0){const divider=document.createElement('hr');divider.className='resource-divider';main.append(divider);}
      if(resource.session === 2 && !session2HeadingAdded){
        const sessionTitle = document.createElement('h2');sessionTitle.className = 'session-title';sessionTitle.textContent = 'Session 2: AI-Powered Measurement';main.append(sessionTitle);session2HeadingAdded = true;
      }
      const section = document.createElement('section');section.className='resource-section';
      const heading = document.createElement(resource.session === 2 ? 'h3' : 'h2');heading.className='resource-title';heading.textContent=resource.title;
      section.append(heading);main.append(section);
      if(resource.kind === 'prompt')renderPrompt(resource,section);else if(resource.kind === 'prompt-set')renderPromptSet(resource,section);else renderDocument(resource,section,generation);
    });
  }
}

async function unlock(candidate) {
  const value = await readManifest(candidate);
  setManifest(value);
  key = candidate;
  gate.hidden = true;viewer.hidden = false;
  try {sessionStorage.setItem(storageKey, toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', key))));} catch {}
  input.value = '';
  render();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  button.disabled=true;button.textContent='Opening…';input.setAttribute('aria-invalid','false');error.textContent='';
  try {
    const response = await fetch('./content/crypto.json', {cache:'no-store'});
    if (!response.ok) throw new Error('Configuration unavailable');
    const config = await response.json();
    const candidate = await deriveKey(input.value,config);
    try {await unlock(candidate);} catch (e) {if(e.name==='OperationError') {error.textContent='That password is incorrect. Please try again.';input.setAttribute('aria-invalid','true');input.focus();} else throw e;}
  } catch {error.textContent='Unable to load the slides. Please refresh and try again.';}
  finally {button.disabled=false;button.textContent='View slides';}
});

for (const view of ['slides','resources']) document.querySelector('#'+view+'-link').addEventListener('click',event=>{
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();history.pushState({},'',event.currentTarget.href);render();scrollTo({top:0,behavior:'instant'});main.focus({preventScroll:true});
});
addEventListener('popstate',()=>{if(manifest)render();});

try {
  const saved = sessionStorage.getItem(storageKey);
  if (saved) {
    const restored = await crypto.subtle.importKey('raw',fromBase64(saved),{name:'AES-GCM'},true,['encrypt','decrypt']);
    await unlock(restored);
  }
} catch {try {sessionStorage.removeItem(storageKey);} catch {}}




