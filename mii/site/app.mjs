const main = document.querySelector('#main');
let observer;
let renderGeneration = 0;

function safePrompt(prompt) {
  return prompt && typeof prompt.title === 'string' && typeof prompt.text === 'string' && prompt.text.trim().length > 0;
}

function safeResource(resource) {
  if(resource?.kind === 'prompt')return safePrompt(resource);
  if(resource?.kind === 'prompt-set')return typeof resource.title === 'string' && Array.isArray(resource.prompts) && resource.prompts.length > 0 && resource.prompts.every(safePrompt);
  return resource?.kind === 'document' && typeof resource.title === 'string'
    && /^content\/[a-z0-9-]+\.pdf$/.test(resource.source?.path)
    && Array.isArray(resource.pages) && resource.pages.length > 0
    && resource.pages.every(page => /^content\/[a-z0-9-]+\.jpg$/.test(page.path) && Number.isFinite(page.ratio) && page.ratio > 0);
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
  if(figure.dataset.loading === 'yes')return;
  figure.dataset.loading = 'yes';
  try {
    const image = document.createElement('img');
    image.alt = page.alt || 'PDF page';image.decoding = 'async';image.src = new URL('./' + page.path,location.href).href;
    await image.decode();
    if(generation !== renderGeneration)return;
    figure.replaceChildren(image);figure.classList.remove('pending');figure.removeAttribute('aria-busy');
  } catch {
    if(generation !== renderGeneration)return;
    figure.dataset.loading = 'no';figure.removeAttribute('aria-busy');
    const wrapper = document.createElement('div');wrapper.className = 'page-error';
    const retry = document.createElement('button');retry.type = 'button';retry.textContent = 'Reload page';
    retry.addEventListener('click',() => {figure.replaceChildren();void loadPage(figure,page,generation);});
    wrapper.append(retry);figure.replaceChildren(wrapper);
  }
}

function renderStack(record, parent, generation) {
  const stack = document.createElement('div');stack.className = 'document-stack';
  record.pages.forEach((page,index) => {
    const figure = document.createElement('figure');figure.className = 'document-page pending';figure.style.aspectRatio = String(page.ratio);
    figure.setAttribute('aria-busy','true');figure.setAttribute('aria-label',page.alt || `Page ${index + 1}`);figure._page = page;
    stack.append(figure);observer.observe(figure);
  });
  parent.append(stack);
}

function renderDocument(resource, section, generation) {
  section.classList.add('document-card');
  const details = document.createElement('details');details.className = 'document-preview';
  const summary = document.createElement('summary');summary.textContent = `Preview PDF (${resource.pages.length} ${resource.pages.length === 1 ? 'page' : 'pages'})`;
  const preview = document.createElement('div');preview.className = 'document-pages';details.append(summary,preview);
  let previewReady = false;
  details.addEventListener('toggle',() => {
    if(details.open && !previewReady && generation === renderGeneration){previewReady = true;renderStack(resource,preview,generation);}
  });
  const actions = document.createElement('div');actions.className = 'document-actions';
  const download = document.createElement('a');download.className = 'download-pdf';download.textContent = 'Download PDF';
  download.href = './' + resource.source.path;download.download = resource.title.replace(/[^a-z0-9]+/gi,'-').replace(/^-+|-+$/g,'') + '.pdf';
  actions.append(download);section.append(details,actions);
}

function render(resources) {
  renderGeneration += 1;const generation = renderGeneration;
  observer?.disconnect();main.replaceChildren();
  observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if(entry.isIntersecting){observer.unobserve(entry.target);void loadPage(entry.target,entry.target._page,generation);}
    });
  },{rootMargin:'1000px 0px'});
  const title = document.createElement('h1');title.className = 'page-title';title.textContent = 'Resources';main.append(title);
  const subtitle = document.createElement('p');subtitle.className = 'page-subtitle';subtitle.textContent = "For MII MENA Webinar - Dec 2026, by Natchi Lazarus";main.append(subtitle);
  let session1HeadingAdded = false;
  let session2HeadingAdded = false;
  resources.forEach((resource,index) => {
    if(index > 0){const divider = document.createElement('hr');divider.className = 'resource-divider';main.append(divider);}
    if(resource.session !== 2 && !session1HeadingAdded){
      const heading = document.createElement('h2');heading.className = 'session-title';heading.textContent = 'Session 1';main.append(heading);session1HeadingAdded = true;
    }
    if(resource.session === 2 && !session2HeadingAdded){
      const heading = document.createElement('h2');heading.className = 'session-title';heading.textContent = 'Session 2: AI-Powered Measurement';main.append(heading);session2HeadingAdded = true;
    }
    const section = document.createElement('section');section.className = 'resource-section';
    const heading = document.createElement('h3');heading.className = 'resource-title';heading.textContent = String.fromCharCode(65 + index) + '. ' + resource.title;
    section.append(heading);main.append(section);
    if(resource.kind === 'prompt')renderPrompt(resource,section);else if(resource.kind === 'prompt-set')renderPromptSet(resource,section);else renderDocument(resource,section,generation);
  });
  main.setAttribute('aria-busy','false');
}

async function start() {
  main.setAttribute('aria-busy','true');
  try {
    const response = await fetch('./content/resources.json',{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!response.ok)throw new Error('Resources unavailable');
    const manifest = await response.json();
    if(manifest.format !== 1 || !Array.isArray(manifest.resources) || !manifest.resources.every(safeResource))throw new Error('Invalid resource manifest');
    render(manifest.resources);
  } catch {
    main.setAttribute('aria-busy','false');main.replaceChildren();
    const title = document.createElement('h1');title.className = 'page-title';title.textContent = 'Resources';
    const message = document.createElement('p');message.className = 'load-error';message.setAttribute('role','alert');message.textContent = 'Unable to load the resources. Please try again.';
    const retry = document.createElement('button');retry.type = 'button';retry.className = 'copy-prompt';retry.textContent = 'Try again';retry.addEventListener('click',() => {void start();});
    const subtitle = document.createElement('p');subtitle.className = 'page-subtitle';subtitle.textContent = "For MII MENA Webinar - Dec 2026, by Natchi Lazarus";
    main.append(title,subtitle,message,retry);
  }
}

void start();

