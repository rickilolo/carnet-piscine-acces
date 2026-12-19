'use strict';
const invite=location.hash.slice(1), enc=new TextEncoder(),dec=new TextDecoder();
const login=document.querySelector('#access-form'),err=document.querySelector('#access-error');
if(/^[a-f0-9]{48}$/.test(invite)){
 login.hidden=false;
 document.querySelector('#access-intro').textContent='Le carnet de famille';
}
onhashchange=()=>location.reload();
login.onsubmit=async e=>{
 e.preventDefault();
 const btn=login.querySelector('button');btn.disabled=true;err.textContent='Ouverture…';
 try{
 const res=await fetch('coffre.bin');
 if(!res.ok)throw Error();
 const bytes=new Uint8Array(await res.arrayBuffer());
 const secret=await crypto.subtle.importKey('raw',enc.encode(invite+':'+login.password.value),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes.slice(0,16),iterations:600000,hash:'SHA-256'},secret,{name:'AES-GCM',length:256},false,['decrypt','encrypt']);
 const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(16,28)},key,bytes.slice(28));
 const data=await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
 login.reset();start(data,key);
 }catch{err.textContent='Ouverture impossible. Vérifie le lien familial, le mot de passe et ta connexion.';btn.disabled=false}
};
function start(data,key){
document.body.innerHTML='<div id="book">'+data.index+'</div><div id="guide" hidden>'+data.guide+'</div>';
document.title='Carnet de piscine';
for(const im of document.querySelectorAll('[data-photo]')){
 const path=im.dataset.photo;
 im.src='data:image/'+(path.endsWith('.jpg')?'jpeg':'webp')+';base64,'+data.images[path];
}
document.querySelectorAll('[data-logout]').forEach(b=>b.onclick=()=>location.reload());
function navigate(guide){
 document.querySelector('#book').hidden=guide;
 document.querySelector('#guide').hidden=!guide;
 scrollTo(0,0);
}
document.querySelectorAll('a[href^="#"]').forEach(a=>a.onclick=e=>{
 e.preventDefault();const h=a.hash;
 if(h==='#guide'){history.pushState({guide:true},'',location.href);navigate(true)}
 else if(['#journal','#ajouter'].includes(h)){navigate(false);if(h==='#ajouter')goDaily()}
 else document.querySelector(h)?.scrollIntoView();
});
onpopstate=e=>navigate(!!e.state?.guide);
const repo='rickilolo/carnet-piscine-acces',prefix='piscine-v1:', cache='piscine-v1-local';
const encode=b=>btoa(Array.from(b,c=>String.fromCharCode(c)).join('')).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
async function seal(value){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const bytes=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(prefix)},key,enc.encode(JSON.stringify(value))));
 return encode(iv)+encode(bytes);
}
async function unseal(token){
 const bytes=Uint8Array.from(atob(token.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
 return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:enc.encode(prefix)},key,bytes.slice(12))));
}
let drafts={},shared={},online=false,busy=false;
const valid=e=>e&&typeof e.id==='string'&&/^[a-f0-9-]{36}$/.test(e.id)&&['archive','journal'].includes(e.source)&&typeof e.title==='string'&&(!e.date||(/^\d{4}-\d\d-\d\d$/.test(e.date)&&!isNaN(Date.parse(e.date))))&&(!e.tasks||Array.isArray(e.tasks));
function persist(next){localStorage.setItem(cache,JSON.stringify(next));drafts=next}
function share(id){
 const token=drafts[id];
 const url='https://github.com/'+repo+'/issues/new?title=Carnet&body='+encodeURIComponent(prefix+token);
 if(url.length>7500){alert('Fiche trop longue pour GitHub. Raccourcis les observations.');return}
 if(confirm('GitHub affichera publiquement ton pseudo, la date et la fiche chiffrée. Ne modifie rien et confirme avec « Create ». Puis reviens ici et actualise.')) window.open(url,'_blank','noopener,noreferrer');
}
async function sync(){
 if(busy||pending||failed)return;
 busy=true;$('#refresh').disabled=true;$('#state').textContent='Vérification des partages…';
 try{
 const found={},seen=new Set();
 for(let p=1;p<=50;p++){
 const r=await fetch('https://api.github.com/repos/'+repo+'/issues?state=all&sort=created&direction=desc&per_page=100&page='+p,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!r.ok)throw Error();
 const list=await r.json();
 for(const issue of list){
 const body=issue.body?.trim()||'';
 if(issue.pull_request||!body.startsWith(prefix)||body.length>9000)continue;
 const token=body.slice(prefix.length);
 try{const item=await unseal(token);if(!valid(item))continue;
 seen.add(token);if(!found[item.id])found[item.id]={item,token};
 }catch{}
 }
 if(list.length<100)break;
 if(p===50)throw Error();
 }
 shared=found;online=true;
 const next={...drafts};
 for(const [id,t] of Object.entries(next))if(seen.has(t))delete next[id];
 if(!pending&&Object.keys(next).length!==Object.keys(drafts).length)persist(next);
 }catch{online=false}
 finally{busy=false;$('#refresh').disabled=false;await load()}
}
async function request(path,method='GET',value){
 if(method==='GET'){
 drafts=JSON.parse(localStorage.getItem(cache)||'{}');
 const map=new Map(data.rows.map(e=>[e.id,e]));
 for(const {item} of Object.values(shared))map.set(item.id,item);
 let skipped=0;
 for(const t of Object.values(drafts)){try{const e=await unseal(t);map.set(e.id,e)}catch{skipped++}}
 const n=Object.keys(drafts).length;
 $('#state').textContent=(busy?'Synchronisation…':online?'GitHub à jour':'Partages non vérifiés')+' · '+n+' changement(s) sur cet appareil'+(skipped?' · Lecture locale incomplète':'');
 const box=$('#pending');box.replaceChildren();
 for(const e of map.values())if(e.removed&&drafts[e.id]){
 const b=element('button','Partager la suppression · '+(e.date||e.title),'outline');b.onclick=()=>share(e.id);box.append(b);
 }
 return {entries:[...map.values()].filter(e=>!e.removed)};
 }
 if(path.endsWith('/import')){
 if(!Array.isArray(value.entries)||!value.entries.every(valid))throw Error('Copie incompatible.');
 const next={...drafts};let added=0;
 for(const e of value.entries)if(!next[e.id]&&!entries.some(x=>x.id===e.id)){next[e.id]=await seal(e);added++}
 persist(next);return {added};
 }
 if(method==='DELETE'){
 const id=path.split('/').pop(),next={...drafts};
 if(shared[id]||data.rows.some(e=>e.id===id))next[id]=await seal({...entries.find(e=>e.id===id),removed:true});
 else delete next[id];
 persist(next);return {};
 }
 const sealed=await seal(value);persist({...JSON.parse(localStorage.getItem(cache)||'{}'),[value.id]:sealed});return {entry:value};
}
const maintenanceTasks = {
  level: { label: 'Niveau d’eau contrôlé', category: 'Analyse de l’eau' },
  analysis: { label: 'pH ou chlore mesuré', category: 'Analyse de l’eau' },
  treatment: { label: 'Produit ajouté', category: 'Traitement' },
  baskets: { label: 'Paniers du skimmer ou de la pompe vidés', category: 'Nettoyage' },
  basin: { label: 'Bassin nettoyé (épuisette, balai ou robot)', category: 'Nettoyage' },
  filter: { label: 'Filtre lavé ou rincé', category: 'Filtration' },
  pump: { label: 'Pompe et filtration vérifiées', category: 'Filtration' },
  refill: { label: 'Eau ajoutée', category: 'Mise en service' },
  opening: { label: 'Bassin remis en service', category: 'Mise en service' },
  closing: { label: 'Bassin mis en hivernage', category: 'Hivernage' }
};

const categories = ['Traitement', 'Analyse de l’eau', 'Nettoyage', 'Filtration', 'Mise en service', 'Hivernage', 'Autre'];
const $ = selector => document.querySelector(selector);
const form = $('#form');
const editor = $('#editor');
const confirmDelete = $('#confirm');
const filters = { search: $('#search'), year: $('#year'), category: $('#category') };
const buttons = [...document.querySelectorAll('[data-source]')];
const review = $('#review');
const taskGrid = $('#task-grid');
const taskInputs = Object.entries(maintenanceTasks).map(([id, task]) => {
  const label = document.createElement('label');
  label.className = 'check';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.name = 'tasks';
  input.value = id;
  label.append(input, document.createTextNode(task.label));
  taskGrid.append(label);
  return input;
});
form.elements.category.add(new Option('Déduit des cases cochées', ''), 0);
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });

let entries = [];
let source = 'all';
let editingId = null;
let openAfterLoad = false;

for (const category of categories) {
  filters.category.add(new Option(category, category));
  form.elements.category.add(new Option(category, category));
}

function showStatus(message = '') {
  $('#status').textContent = message;
}

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function makeCard(entry) {
  const card = element('li', '', 'entry');
  const displayedDate = entry.date
    ? dateFormat.format(new Date(entry.date + 'T00:00:00Z'))
    : entry.dateText || 'Date inconnue';
  const date = element(entry.date ? 'time' : 'span', displayedDate, 'entry-date');
  if (entry.date) date.dateTime = entry.date;

  const detail = document.createElement('div');
  const meta = element('div', '', 'entry-meta');
  meta.append(element('span', entry.category, 'tag'));
  if (entry.source === 'archive') meta.append(element('span', 'Carnet de mon père', 'tag archive'));
  if (entry.needsReview) meta.append(element('span', 'Lecture à vérifier', 'tag review'));
  detail.append(meta, element('h3', entry.title));
  if (entry.tasks?.length) {
    detail.append(element('p', entry.tasks.map(id => maintenanceTasks[id]?.label).filter(Boolean).join(' · ')));
  }
  if (entry.product || entry.dose) detail.append(element('p', [entry.product, entry.dose].filter(Boolean).join(' · ')));
  const measures = [entry.ph && 'pH ' + entry.ph, entry.chlorine && 'Chlore ' + entry.chlorine].filter(Boolean);
  if (measures.length) detail.append(element('p', measures.join(' · ')));
  if (entry.date && entry.dateText) detail.append(element('p', entry.dateText));
  if (entry.notes) detail.append(element('p', entry.notes));
  if (entry.reference) detail.append(element('p', 'Carnet, ' + entry.reference));

  const edit = element('button', 'Modifier', 'edit');
  edit.type = 'button';
  edit.setAttribute('aria-label', 'Modifier ' + entry.title);
  edit.addEventListener('click', () => openEditor(entry));
  if(drafts[entry.id]){
    const b=element('button','Partager','outline');
    b.onclick=()=>share(entry.id);
    meta.append(element('span','Sur cet appareil','tag review'),b);
  }else if(shared[entry.id])meta.append(element('span','Partagé','tag'));
  card.append(date, detail, edit);
  return card;
}

function fold(value) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('fr');
}

function yearOf(entry) {
  return entry.date.slice(0, 4) || entry.dateText.match(/\b\d{4}\b/)?.[0] || '';
}

function render() {
  const previousYear = filters.year.value;
  $('#archive-notice').hidden = source !== 'archive';
  $('#review-filter').hidden = source === 'journal' || !entries.some(entry => entry.needsReview);
  const years = [...new Set(entries.map(yearOf).filter(Boolean))].sort().reverse();
  filters.year.replaceChildren(new Option('Toutes les années', ''), ...years.map(year => new Option(year, year)));
  if (entries.some(entry => !yearOf(entry))) filters.year.add(new Option('Sans année', 'unknown'));
  if ([...filters.year.options].some(option => option.value === previousYear)) filters.year.value = previousYear;

  const query = fold(filters.search.value).trim().split(/\s+/).filter(Boolean);
  const filtered = entries.filter(entry => {
    const taskLabels = (entry.tasks ?? []).map(id => maintenanceTasks[id]?.label);
    const searchable = fold([...Object.values(entry), ...taskLabels].join(' '));
    return (source === 'all' || source === entry.source)
      && (review.closest('label').hidden || !review.checked || entry.needsReview)
      && (!filters.year.value || filters.year.value === (yearOf(entry) || 'unknown'))
      && (!filters.category.value || filters.category.value === entry.category)
      && query.every(term => searchable.includes(term));
  });
  filtered.sort((a, b) => (b.date || yearOf(b)).localeCompare(a.date || yearOf(a)));

  $('#entry-count').textContent = filtered.length === 1 ? '1 intervention' : filtered.length + ' interventions';
  $('#entries').replaceChildren(...filtered.map(makeCard));
  $('#empty').hidden = filtered.length > 0;
  if (filtered.length) return;

  const isSearching = query.length || filters.year.value || filters.category.value
    || (review.checked && !$('#review-filter').hidden);
  $('#empty-title').textContent = isSearching ? 'Aucun résultat'
    : source === 'archive' ? 'Le carnet de ton père attend ses premières notes'
    : 'Aucune intervention enregistrée';
  $('#empty-description').textContent = isSearching ? 'Essaie un autre mot ou efface les filtres.'
    : source === 'journal' ? 'Ajoute une analyse, un traitement ou un entretien.'
    : 'Tu peux commencer par une note du carnet papier ou par un entretien récent.';
  $('#empty-action').textContent = isSearching ? 'Effacer les filtres'
    : source === 'journal' ? 'Ajouter une intervention' : 'Recopier une note du carnet';
  $('#empty-action').onclick = () => {
    if (isSearching) {
      for (const field of Object.values(filters)) field.value = '';
      review.checked = false;
      render();
    } else {
      openEditor(null, source === 'journal' ? 'journal' : 'archive');
    }
  };
}

function localDate() {
  const parts = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const get = type => parts.find(part => part.type === type).value;
  return [get('year'), get('month'), get('day')].join('-');
}

function showFields() {
  const isArchive = form.elements.source.value === 'archive';
  $('#approx-date').hidden = !isArchive && !form.elements.dateText.value;
  $('#reference').hidden = !isArchive && !form.elements.reference.value;
  $('#date-required').hidden = isArchive;
  $('#task-list').hidden = isArchive;
  $('#mark-review').hidden = !isArchive;
  $('#title-optional').hidden = isArchive;
  form.elements.date.required = !isArchive;
  form.elements.title.required = isArchive;
  form.elements.category.required = isArchive;
  form.elements.category.options[0].hidden = isArchive;
  if (isArchive && !form.elements.category.value) form.elements.category.value = 'Autre';
}

function openEditor(entry, defaultSource = source === 'archive' ? 'archive' : 'journal') {
  form.reset();
  editingId = entry?.id ?? null;
  form.elements.source.value = defaultSource;
  form.elements.category.value = '';
  form.elements.date.value = defaultSource === 'journal' ? localDate() : '';
  if (entry) {
    for (const [key, value] of Object.entries(entry)) {
      if (key !== 'tasks' && key !== 'needsReview' && form.elements.namedItem(key)) {
        form.elements.namedItem(key).value = value;
      }
    }
  }
  for (const input of taskInputs) input.checked = entry?.tasks?.includes(input.value) ?? false;
  form.elements.needsReview.checked = entry?.needsReview ?? false;
  showFields();
  $('#editor-title').textContent = entry ? 'Modifier l’intervention'
    : form.elements.source.value === 'archive' ? 'Recopier une note du carnet' : 'Noter un entretien';
  $('#form-error').textContent = '';
  $('#delete').hidden = !entry;
  editor.showModal();
  if (form.elements.source.value === 'archive') form.elements.title.focus();
}

async function load() {
  showStatus('Chargement du carnet…');
  $('#retry').hidden = true;
  try {
    await chain;
    const version=revision;
    const result=await request('/api/entries');
    if(version!==revision)return;
    entries=result.entries;
    if(!quick.contains(document.activeElement)||!current)readDay();
    for (const selector of ['[data-add]', '#export', '#import']) $(selector).disabled = false;
    showStatus();
    render();
    if (openAfterLoad) {
      openAfterLoad = false;
      
      openEditor(null, 'journal');
    }
  } catch (error) {
    showStatus(error.message);
    $('#retry').hidden = false;
  }
}

for (const button of buttons) {
  button.addEventListener('click', () => {
    source = button.dataset.source;
    for (const tab of buttons) tab.setAttribute('aria-pressed', String(tab === button));
    review.checked = false;
    if (!$('#export').disabled) render();
  });
}

for (const field of Object.values(filters)) {
  field.addEventListener('input', () => {
    if (!$('#export').disabled) render();
  });
}

$('[data-add]').addEventListener('click',goDaily);
review.addEventListener('change', render);
$('#retry').addEventListener('click', load);
$('#close').addEventListener('click', () => editor.close());
$('#cancel').addEventListener('click', () => editor.close());
form.elements.source.addEventListener('change', showFields);

form.addEventListener('submit', async event => {
  event.preventDefault();
  $('#save').disabled = true;
  $('#form-error').textContent = '';
  const fields = new FormData(form);
  const data = Object.fromEntries(fields);
  data.needsReview = fields.has('needsReview');
  data.tasks = data.source === 'journal' ? fields.getAll('tasks') : [];
  try {
    if (!data.title.trim() && data.source === 'journal') {
      if (!data.tasks.length && ![data.product, data.ph, data.chlorine, data.notes].some(value => value.trim())) {
        throw new Error('Coche au moins un geste ou renseigne une mesure, un produit ou une observation.');
      }
      data.title = data.tasks.length === 1 ? maintenanceTasks[data.tasks[0]].label : 'Entretien de la piscine';
    }
    const taskCategories = [...new Set(data.tasks.map(id => maintenanceTasks[id].category))];
    if (!taskCategories.length && data.product.trim()) taskCategories.push('Traitement');
    if (!taskCategories.length && (data.ph.trim() || data.chlorine.trim())) taskCategories.push('Analyse de l’eau');
    data.category ||= taskCategories.length === 1 ? taskCategories[0] : 'Autre';
    editingId ??= crypto.randomUUID();
    const id = editingId;
    const isNew = $('#delete').hidden;
    const { entry } = await request('/api/entries', 'POST', { id, daily:!!entries.find(x=>x.id===id)?.daily, ...data });
    entries = [entry, ...entries.filter(item => item.id !== id)];
    if (isNew) {
      source = entry.source;
      for (const tab of buttons) tab.setAttribute('aria-pressed', String(tab.dataset.source === source));
      for (const field of Object.values(filters)) field.value = '';
      review.checked = false;
    }
    editor.close();
    await load();showStatus('Enregistré sur cet appareil. Touche Partager pour transmettre la fiche.');
    render();
  } catch (error) {
    $('#form-error').textContent = error.message;
  } finally {
    $('#save').disabled = false;
  }
});

$('#delete').addEventListener('click', () => {
  confirmDelete.returnValue = 'cancel';
  confirmDelete.showModal();
});
confirmDelete.addEventListener('close', async () => {
  if (confirmDelete.returnValue !== 'delete' || !editingId) return;
  const id = editingId;
  $('#delete').disabled = true;
  try {
    await request('/api/entries/' + id, 'DELETE');
    entries = entries.filter(entry => entry.id !== id);
    editor.close();
    await load();showStatus('Suppression locale effectuée.');
    render();
  } catch (error) {
    $('#form-error').textContent = error.message;
  } finally {
    $('#delete').disabled = false;
  }
});

$('#export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ version: 1, entries }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'carnet-piscine-' + localDate() + '.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('.backup').open = false;
});

const backupInput = $('#backup-file');
$('#import').addEventListener('click', () => backupInput.click());
backupInput.addEventListener('change', async () => {
  const file = backupInput.files[0];
  if (!file) return;
  $('.backup').open = false;
  try {
    if (file.size > 2_000_000) throw new Error('Ce fichier dépasse la limite de 2 Mo.');
    const data = JSON.parse(await file.text());
    const { added } = await request('/api/import', 'POST', data);
    await load();
    if ($('#retry').hidden) showStatus(added === 1 ? '1 intervention importée.' : added + ' interventions importées.');
  } catch (error) {
    showStatus(error instanceof SyntaxError ? 'Ce fichier de sauvegarde est illisible.' : error.message);
  } finally {
    backupInput.value = '';
  }
});

const panel=element('section','','daily');
panel.id='daily';
panel.innerHTML=`
 <div class="dayhead"><h2>Fiche du jour</h2><label>Date de l’entretien<input id="day" type="date" required max="9999-12-31"></label></div>
 <p id="saved" role="status">Ouverture…</p>
 <form id="quick"><fieldset disabled>
 <legend>Gestes effectués</legend>
 <div class="task-grid"></div>
 <div class="fields">
 <label>pH<input name="ph" inputmode="decimal" maxlength="32" placeholder="Mesure"></label>
 <label>Chlore<input name="chlorine" maxlength="40" placeholder="Valeur et unité"></label>
 <label>Produit<input name="product" maxlength="200" placeholder="Nom du produit"></label>
 <label>Quantité<input name="dose" maxlength="100" placeholder="Quantité et unité"></label>
 <label class="wide">Notes<textarea rows="2" name="notes" maxlength="4000" placeholder="Ce que tu as observé ou ce qui reste à faire…"></textarea></label>
 </div></fieldset></form>
 <div class="dayfoot"><button class="outline" type="button" id="more">Autre intervention</button><button type="button" class="outline" id="past">Voir l’historique ↓</button></div>`;
const sharing=element('details','','family-options');
$('.sync').before(panel,sharing);
sharing.append(element('summary','Partage avec la famille (facultatif)'),$('.sync'));
$('.sync details p').textContent='La fiche se remplit automatiquement sur cet appareil. Pour que les proches la voient, retrouve-la dans l’historique et touche Partager. Confirme avec « Create » sur GitHub sans modifier le texte chiffré. Ton pseudo et la date seront publics. Reviens ici et actualise pour vérifier la mention « Partagé ».';
const day=$('#day'),quick=$('#quick'),feedback=$('#saved'),group=quick.querySelector('fieldset');
const dayTasks=quick.querySelector('.task-grid');
dayTasks.append(...Array.from(taskGrid.children,n=>n.cloneNode(true)));
const noteFields=['ph','chlorine','product','dose','notes'];
let current=null,chain=Promise.resolve(),pending=0,failed=false,revision=0,repaint;
day.value=localDate();
$('#book .hero p').textContent='Coche les gestes au fur et à mesure. La fiche reste sur cet appareil et rejoint automatiquement l’historique.';
$('[data-add]').textContent='Ma fiche du jour';
$('#more').onclick=()=>openEditor(null,'journal');
$('#past').onclick=()=>$('.journal').scrollIntoView();
function goDaily(){
 if(!pending&&!failed){day.value=localDate();readDay()}
 panel.scrollIntoView();
}
function readDay(){
 if(pending||failed)return;
 group.disabled=!day.value;
 current=entries.find(x=>x.daily&&x.source==='journal'&&x.date===day.value)||null;
 quick.reset();
 for(const n of noteFields)quick.elements[n].value=current?.[n]||'';
 for(const c of dayTasks.querySelectorAll('input'))c.checked=current?.tasks?.includes(c.value)||false;
 panel.querySelector('h2').textContent=day.value===localDate()?'Fiche du jour':'Fiche d’entretien';
 feedback.textContent=!day.value?'Choisis une date.':current?(drafts[current.id]?'✓ Enregistré sur cet appareil':'Fiche partagée · Les modifications resteront sur cet appareil'):'Enregistrement automatique sur cet appareil';
}
day.onchange=async()=>{day.disabled=true;await chain;day.disabled=failed;readDay()};
quick.onsubmit=e=>e.preventDefault();
quick.oninput=()=>{
 if(!day.value)return;
 const fields=new FormData(quick),tasks=fields.getAll('tasks');
 const props=Object.fromEntries(noteFields.map(n=>[n,fields.get(n)]));
 const kinds=new Set(tasks.map(k=>maintenanceTasks[k].category));
 if(props.product||props.dose)kinds.add('Traitement');
 if(props.ph||props.chlorine)kinds.add('Analyse de l’eau');
 const empty=!tasks.length&&!Object.values(props).some(v=>v.trim());
 if(!current&&empty)return;
 const entry={...current,id:current?.id||crypto.randomUUID(),source:'journal',daily:true,date:day.value,tasks,...props,
 title:tasks.length===1?maintenanceTasks[tasks[0]].label:'Entretien de la piscine',
 category:kinds.size===1?[...kinds][0]:'Autre'};
 current=entry;
 const rev=++revision;
 pending++;failed=false;feedback.textContent='Enregistrement…';
 chain=chain.then(async()=>{
 if(empty)await request('/api/entries/'+entry.id,'DELETE');
 else await request('/api/entries','POST',entry);
 entries=entries.filter(x=>x.id!==entry.id);
 if(!empty)entries.unshift(entry);
 if(rev===revision){
 if(empty)current=null;
 failed=false;day.disabled=false;
 feedback.textContent=empty?'Fiche vide · Aucun geste enregistré':'✓ Enregistré sur cet appareil';
 clearTimeout(repaint);repaint=setTimeout(()=>{if(!pending&&!failed)load()},350);
 }
 }).catch(()=>{if(rev===revision){failed=true;day.disabled=true;feedback.textContent='Échec de la sauvegarde. Garde cette page ouverte, vérifie le stockage et réessaie en modifiant la fiche.'}}).finally(()=>{pending--});
};
window.addEventListener('beforeunload',e=>{if(pending||failed){e.preventDefault();e.returnValue=''}});

const pendingBox=element('div','');pendingBox.id='pending';$('.sync').append(pendingBox);
$('#refresh').onclick=sync;
window.addEventListener('focus',()=>{if(!editor.open&&!quick.contains(document.activeElement)&&Object.keys(drafts).length)sync()});
load().then(sync);
}