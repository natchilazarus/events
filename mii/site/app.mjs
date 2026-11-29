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
  if (!safeRecord(value.slides) || !Array.isArray(value.resources) || !value.resources.every(safeRecord)) throw new Error('Invalid content manifest');
  manifest = value;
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
    manifest.resources.forEach(resource => {
      const section = document.createElement('section');section.className='resource-section';
      const heading = document.createElement('h2');heading.className='resource-title';heading.textContent=resource.title;
      section.append(heading);main.append(section);renderStack(resource,section,generation);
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
