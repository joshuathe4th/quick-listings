import { db } from './db.js';
import { storageKey } from './env.js';
import { makeZip } from './zip.js';
import { mountCamera } from './camera.js';
import { sortable } from './sortable.js';
import { openLightbox } from './lightbox.js';
import {
  CONDITIONS, COLORS, MEASUREMENTS, relevantMeasurements, loadCachedLists, refreshLists,
  buildCsv, buildDescription, checkItem, safeSku,
  REQUIRABLE, exportPhotoNames,
} from './crosslist.js';

// ---------- state ----------
const SETTINGS_KEY = storageKey('ql.settings.v1');
const defaults = { skuPrefix: 'QL-', nextSku: 1, skuDigits: 4, weightUnit: 'Ounces', acceptOffers: '', defaultCondition: 'VeryGood', footer: '', filter: 'all', view: 'grid', exportFilter: 'todo', exportView: 'list', required: [] };
let settings = { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
let lists = loadCachedLists();
let urls = [];

const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2200);
}

function objUrl(blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; }
function freeUrls() { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; }

function nextSku() {
  const sku = settings.skuPrefix + String(settings.nextSku).padStart(settings.skuDigits, '0');
  settings.nextSku += 1;
  saveSettings();
  return sku;
}

function skuCounts(items) {
  const m = new Map();
  for (const it of items) {
    const k = safeSku(it.sku).toLowerCase();
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

const SIZE_CHIPS = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'];
const SIZE_ALIASES = { '2XL': 'XXL', 'XXXL': '3XL', 'SMALL': 'S', 'MEDIUM': 'M', 'LARGE': 'L', 'OS': 'One size' };

// Finds the Crosslist size id for a typed size within the category's size group.
function matchSize(label, opts) {
  if (!label || !opts?.length) return '';
  let v = label.trim().toUpperCase();
  v = SIZE_ALIASES[v] || v;
  const norm = (x) => String(x || '').trim().toUpperCase();
  const alt = v === '3XL' ? 'XXXL' : v === 'XXXL' ? '3XL' : v;
  const waist = (v.match(/^(\d{2})\s*[X×\/]\s*\d{2}$/) || [])[1];
  const cands = opts.filter((s) => [v, alt, waist].includes(norm(s.us)));
  const pick = cands.find((s) => s.sub === 'Regular') || cands.find((s) => s.sub === 'Waist') || cands[0];
  return pick?.id || '';
}

const catById = (id) => lists?.categories.find((c) => c.id === id);

// ---------- routing ----------
function go(hash) { location.hash = hash; }
window.addEventListener('hashchange', render);
$('#back').onclick = () => go(backTo);

let backTo = '#/';     // last page that wasn't an item; the back arrow returns there
let flushItem = null;  // saves the open item's latest edits; set while an item is open
let saveOpenItem = null;
let cameraItem = null; // id of the item whose page has the camera open
let freshItem = null;  // { id, sku } of the item just made with Add New; dropped if left blank
async function leaveItem(forNew = false) { const f = flushItem; flushItem = saveOpenItem = null; await f?.(forNew); }
document.addEventListener('visibilitychange', () => { if (document.hidden) saveOpenItem?.(); });

$('#nav').onclick = async (e) => {
  const page = e.target.closest('button')?.dataset.page;
  if (page === undefined) return;
  if (page === 'item') return newListing();
  if (page === 'export' && selecting && homePicked.size) pendingExport = [...homePicked];
  go('#/' + page);
};

async function render() {
  await leaveItem();
  freeUrls();
  const [, page = '', id] = location.hash.split('/');
  if (page !== 'item') backTo = '#/' + page;
  $('#back').hidden = page !== 'item';
  document.querySelectorAll('#nav button').forEach((b) => {
    if (b.dataset.page === page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#heading').hidden = !page;
  $('.brand').hidden = !!page;
  $('#tools').replaceChildren();
  view.classList.remove('flush');
  if (page) { selecting = false; homePicked.clear(); }
  if (page === 'item' && id) return renderItem(id);
  if (page === 'export') return renderExport();
  if (page === 'search') return renderSearch();
  if (page === 'settings') return renderSettings();
  return renderList();
}

// ---------- filter + grid/list switch in the header ----------
const FILTERS = { all: 'All Items', todo: 'Unarchived', done: 'Archived' };
const inFilter = (it, f) => f === 'all' || (it.status === 'exported') === (f === 'done');

// Under All Items, archived items get their own section below the rest.
const archivedLast = (a, b) => (a.status === 'exported') - (b.status === 'exported');
function archivedHeading(items) {
  const h = document.createElement('h2');
  h.className = 'section';
  h.textContent = `Archived (${items.filter((i) => i.status === 'exported').length})`;
  return h;
}

// filterKey / viewKey name the settings that hold this page's choices.
function drawTools(items, filterKey, viewKey, filters = Object.keys(FILTERS)) {
  $('#tools').innerHTML = `
    <label class="pill">${FILTERS[settings[filterKey]]}<select aria-label="Show">
      ${filters.map((f) => `<option value="${f}" ${settings[filterKey] === f ? 'selected' : ''}>${FILTERS[f]} (${items.filter((i) => inFilter(i, f)).length})</option>`).join('')}
    </select></label>
    <button class="vbtn" data-v="grid" aria-label="Grid view"><svg width="22" height="20" fill="currentColor">
      ${[0, 8, 16].map((x) => `<rect x="${x}" width="6" height="9" rx="1"/><rect x="${x}" y="11" width="6" height="9" rx="1"/>`).join('')}</svg></button>
    <button class="vbtn" data-v="list" aria-label="List view"><svg width="23" height="20" fill="currentColor">
      ${[0, 8, 16].map((y) => `<rect y="${y}" width="4" height="4" rx="2"/><rect x="6" y="${y + 1}" width="17" height="2" rx="1"/>`).join('')}</svg></button>`;
  $('#tools select').onchange = (e) => { settings[filterKey] = e.target.value; saveSettings(); render(); };
  document.querySelectorAll('#tools .vbtn').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.v === settings[viewKey]);
    b.onclick = () => { settings[viewKey] = b.dataset.v; saveSettings(); render(); };
  });
}

// ---------- list ----------
let selecting = false;
const homePicked = new Set();
let pendingExport = null; // ids chosen on the home screen in select mode

async function renderList() {
  $('#heading').textContent = '';
  const all = (await db.allItems()).sort((a, b) => b.createdAt - a.createdAt);
  const shown = all.filter((i) => inFilter(i, settings.filter)).sort(archivedLast);
  const archive = settings.filter === 'done';
  const count = shown.filter((i) => archive || i.status !== 'exported').length; // the Archived section has its own
  const counts = skuCounts(all.filter((i) => i.status !== 'exported'));
  if (!shown.length) selecting = false;
  drawTools(all, 'filter', 'view');

  view.innerHTML = `
    ${!lists ? '<p class="hint" style="margin:4px 0">Crosslist categories load the first time you’re online.</p>' : ''}
    <div class="tabs" ${shown.length ? '' : 'hidden'}>
      ${selecting ? `
        <button class="act" id="actDelete">Delete</button>
        <button class="act" id="actArchive">${archive ? 'Restore' : 'Archive'}</button>
        <button class="act" id="actDup">Duplicate</button>` : `
        <span class="hint">${count} item${count === 1 ? '' : 's'}</span>`}
      <button class="link" id="selToggle">${selecting ? 'Done' : 'Select'}</button>
    </div>
    <div class="${settings.view === 'list' ? 'rows' : 'tiles'}" id="items"></div>`;

  $('#selToggle').onclick = () => { selecting = !selecting; homePicked.clear(); render(); };
  for (const id of [...homePicked]) if (!shown.some((i) => i.id === id)) homePicked.delete(id);
  const pickedItems = () => shown.filter((i) => homePicked.has(i.id));
  if (selecting) {
    $('#actDelete').onclick = async () => {
      const sel = pickedItems();
      if (!sel.length) return toast('Select items first');
      if (!confirm(`Delete ${sel.length} item${sel.length === 1 ? '' : 's'} and ${sel.length === 1 ? 'its' : 'their'} photos? This can't be undone.`)) return;
      for (const it of sel) { for (const p of it.photos) await db.deletePhoto(p); await db.deleteItem(it.id); }
      toast(`Deleted ${sel.length}`);
      selecting = false; homePicked.clear(); render();
    };
    $('#actDup').onclick = async () => {
      const sel = pickedItems();
      if (!sel.length) return toast('Select items first');
      for (const it of [...sel].reverse()) await createItem(it);
      if (archive) { settings.filter = 'all'; saveSettings(); }
      toast(`Duplicated ${sel.length}. Copies have new SKUs and no photos.`);
      selecting = false; homePicked.clear(); render();
    };
    $('#actArchive').onclick = async () => {
      const sel = pickedItems();
      if (!sel.length) return toast('Select items first');
      const status = archive ? 'draft' : 'exported';
      const change = sel.filter((it) => it.status !== status);
      if (!change.length) return toast('Already in Archive');
      for (const it of change) { it.status = status; await db.putItem(it); }
      toast(`${archive ? 'Restored' : 'Archived'} ${change.length}`);
      selecting = false; homePicked.clear(); render();
    };
  }

  const box = $('#items');
  if (archive && !shown.length) box.outerHTML = '<p class="hint">Nothing archived yet. Exported items land here.</p>';
  if (!archive && !selecting) {
    box.innerHTML = `
      <button class="tile add" id="addNew"><div class="tile-img"><img class="big" src="assets/plus.svg" width="32" height="32" alt="">
        <img class="small" src="assets/plus-small.svg" width="11.4872" height="11.4872" alt=""></div><div class="tile-cap"><span><span class="grid-only">+ </span>Add New</span></div></button>`;
    $('#addNew').onclick = newListing;
  }
  for (const it of shown) {
    if (settings.filter === 'all' && it.status === 'exported' && !$('.section', box)) box.appendChild(archivedHeading(shown));
    const el = itemTile(it, counts);
    if (selecting) {
      makeSelectable(el, homePicked.has(it.id));
      el.onclick = () => {
        homePicked.has(it.id) ? homePicked.delete(it.id) : homePicked.add(it.id);
        setPicked(el, homePicked.has(it.id));
      };
    }
    box.appendChild(el);
  }
}

const setPicked = (el, on) => { el.classList.toggle('picked', on); el.setAttribute('aria-pressed', on); };
function makeSelectable(el, on) {
  el.classList.add('selectable');
  el.insertAdjacentHTML('beforeend', '<span class="tick"><img class="i-on" src="assets/tile-check.svg" width="24" height="24" alt=""><img class="i-off" src="assets/select-off.svg" width="24" height="24" alt=""></span>');
  setPicked(el, on);
}

// One item as a photo tile; tapping it opens the item.
function itemTile(it, counts) {
  const ready = !checkItem(it, { skuCounts: counts, lists, settings }).errors.length;
  const cap = esc(it.title?.trim() || it.sku);
  const need = it.status === 'exported' || ready ? '' : '<span class="xneed">!</span>';
  const el = document.createElement('button');
  el.className = 'tile';
  el.innerHTML = `<div class="tile-img"><span class="tile-sku">${esc(it.sku)}</span></div>${need}
    <div class="tile-cap"><span>${cap}</span></div>`;
  el.title = it.status === 'exported' ? 'Exported' : ready ? 'Ready to export' : 'Missing info';
  el.onclick = () => go('#/item/' + it.id);
  if (it.photos?.[0]) db.getPhoto(it.photos[0]).then((b) => {
    if (!b) return;
    const img = document.createElement('img');
    img.src = objUrl(b);
    img.alt = '';
    el.querySelector('.tile-img').prepend(img);
  });
  return el;
}

// ---------- search ----------
let query = '';

async function renderSearch() {
  $('#heading').textContent = 'Search';
  const all = (await db.allItems()).sort((a, b) => b.createdAt - a.createdAt);
  const counts = skuCounts(all.filter((i) => i.status !== 'exported'));
  const text = new Map(all.map((it) => [it.id, [it.title, it.sku, it.brand, it.color, it.sizeLabel, it.notes, it.internalNote,
    catById(it.categoryId)?.label].join(' ').toLowerCase()]));
  view.innerHTML = `<input id="q" type="search" placeholder="Title, SKU, brand, notes…" aria-label="Search items" autocomplete="off" enterkeyhint="search" value="${esc(query)}">
    <p class="hint" id="found" role="status"></p><div class="tiles" id="items"></div>`;
  const draw = () => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const res = words.length ? all.filter((it) => words.every((w) => text.get(it.id).includes(w))) : [];
    $('#found').textContent = !words.length ? 'Searches Items and Archive.' : res.length ? `${res.length} found` : 'No match';
    freeUrls();
    $('#items').replaceChildren(...res.map((it) => itemTile(it, counts)));
  };
  $('#q').oninput = (e) => { query = e.target.value; draw(); };
  draw();
  if (!query) $('#q').focus();
}

// Add New: makes an item and opens its page with the camera on.
let making = false;
async function newListing() {
  if (making) return;
  making = true;
  try {
    await leaveItem(true);
    const item = await createItem();
    freshItem = { id: item.id, sku: item.sku };
    cameraItem = item.id;
    go('#/item/' + item.id);
  } finally { making = false; }
}

// A new item nobody touched: no photos and nothing filled in.
const isBlank = (it, sku) => it.sku === sku && it.status === 'draft' && !it.photos.length && !Object.keys(it.m).length
  && it.condition === settings.defaultCondition
  && ['title', 'price', 'sex', 'categoryId', 'sizeLabel', 'brand', 'color', 'weight', 'notes', 'internalNote'].every((k) => !String(it[k] ?? '').trim());

async function dropBlank(it) {
  await db.deleteItem(it.id);
  const last = settings.skuPrefix + String(settings.nextSku - 1).padStart(settings.skuDigits, '0');
  if (it.sku === last) { settings.nextSku -= 1; saveSettings(); } // give the unused SKU back
}

async function createItem(from) {
  const item = {
    id: uid(), sku: nextSku(), title: '', price: '', sex: '', categoryId: '', sizeId: '', sizeLabel: '',
    brand: '', condition: settings.defaultCondition, color: '', weight: '', m: {}, notes: '', internalNote: '',
    photos: [], status: 'draft', createdAt: Date.now(), updatedAt: Date.now(),
  };
  if (from) {
    for (const k of ['title', 'price', 'sex', 'categoryId', 'sizeId', 'sizeLabel', 'brand', 'condition', 'color', 'weight', 'notes']) item[k] = from[k];
    item.m = { ...from.m };
  }
  await db.putItem(item);
  return item;
}

// ---------- photos ----------
async function shrink(file) {
  const max = 1600;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  } catch {
    // Fallback for browsers without createImageBitmap options
    const img = new Image();
    const u = URL.createObjectURL(file);
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = u; });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(u);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  }
}

// ---------- item editor ----------
async function renderItem(id) {
  let item = await db.getItem(id);
  if (!item) return go('#/');
  $('#heading').innerHTML = `<input id="title" aria-label="Title" placeholder="Item title" maxlength="255" autocomplete="off" enterkeyhint="done" value="${esc(item.title)}">`;
  $('#title').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  $('#tools').innerHTML = '<button type="button" class="pill" id="newItem">+ New Item</button>';
  $('#newItem').onclick = newListing;
  window.scrollTo(0, 0);
  let showAllM = false;

  let gone = false;
  let dirty = false;
  const saveSoon = debounce(async () => { if (gone) return; dirty = false; item.updatedAt = Date.now(); await db.putItem(item); refreshIssues(); }, 300);
  const save = () => { dirty = true; saveSoon(); };
  // Every edit saves itself. These catch one made just before leaving the page or the app.
  saveOpenItem = async () => {
    if (gone || !dirty) return;
    dirty = false; item.updatedAt = Date.now(); await db.putItem(item);
  };
  const saveNow = saveOpenItem;
  let stopCamera = null;
  let saving = null; // photos still being saved after the camera was closed
  let closeLightbox = null;
  flushItem = async (forNew) => {
    closeLightbox?.();
    await stopCamera?.(forNew);
    await saving;
    await saveNow();
    const deleted = gone;
    gone = true;
    if (!forNew && location.hash === '#/item/' + id) return; // same page being redrawn
    cameraItem = null;
    if (freshItem?.id === id) {
      if (!deleted && isBlank(item, freshItem.sku)) await dropBlank(item);
      freshItem = null;
    }
  };

  const sizeOptions = () => {
    const cat = catById(item.categoryId);
    if (!cat?.group || !lists) return null;
    return lists.sizes.filter((s) => s.group === cat.group);
  };

  view.innerHTML = `
    <div class="card"><div class="cam" id="camera" hidden></div><div class="photos" id="photos"></div></div>

    <div class="card"><h2>Basics</h2>
      <div class="grid2">
        <label class="f"><span>SKU</span><input id="sku" autocomplete="off" autocapitalize="characters" value="${esc(item.sku)}"></label>
        <label class="f"><span>Price ($)</span><input id="price" inputmode="decimal" value="${esc(item.price)}"></label>
      </div>
      <label class="f"><span>Sex</span><div class="seg" id="sex">
        ${[['M', 'Mens'], ['F', 'Womens'], ['U', 'Unisex']].map(([s, l]) => `<button type="button" data-v="${s}" class="${item.sex === s ? 'on' : ''}">${l}</button>`).join('')}
      </div></label>
      <label class="f"><span>Size</span><div class="chips" id="sizeChips">
        ${SIZE_CHIPS.map((z) => `<button type="button" data-v="${z}">${z}</button>`).join('')}</div>
        <input id="sizeText" placeholder="Other size, e.g. 32, 10, 32x30" autocomplete="off" value="${esc(SIZE_CHIPS.includes(item.sizeLabel) ? '' : item.sizeLabel)}">
        <span class="hint" id="sizeHint"></span></label>
      <label class="f"><span>Category</span><button type="button" class="btn block" id="catBtn"></button></label>
      <div class="grid2">
        <label class="f"><span>Brand</span><input id="brand" autocomplete="off" value="${esc(item.brand)}"></label>
        <label class="f"><span>Condition</span><select id="condition">
          ${CONDITIONS.map(([v, l]) => `<option value="${v}" ${item.condition === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select></label>
      </div>
      <div class="grid2">
        <label class="f"><span>Color</span><select id="color"><option value="">—</option>
          ${COLORS.map((c) => `<option ${item.color === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select></label>
        <label class="f"><span>Weight (${settings.weightUnit === 'Grams' ? 'g' : 'oz'})</span><input id="weight" inputmode="numeric" value="${esc(item.weight)}"></label>
      </div>
    </div>

    <div class="card"><h2>Measurements (inches, flat)</h2><div class="grid2" id="meas"></div>
      <button type="button" class="link" id="allM"></button></div>

    <div class="card"><h2>Description</h2>
      <label class="f"><span>Notes (shown to buyers)</span><textarea id="notes">${esc(item.notes)}</textarea></label>
      <details><summary class="hint">Preview full description</summary><pre class="hint" id="descPrev" style="white-space:pre-wrap"></pre></details>
      <label class="f"><span>Internal note (private, not published)</span><input id="internalNote" value="${esc(item.internalNote)}"></label>
    </div>

    <div class="card" id="issuesCard"><h2>Before export</h2><ul class="issues" id="issues"></ul></div>

    <div class="card"><div class="row">
      <button class="btn" id="markToggle">${item.status === 'exported' ? 'Move back to Items' : 'Move to Archive'}</button>
      <button class="btn danger" id="del">Delete item</button></div></div>`;

  const root = view.firstElementChild;

  // text inputs
  for (const key of ['title', 'sku', 'price', 'brand', 'weight', 'notes', 'internalNote']) {
    $('#' + key).addEventListener('input', (e) => {
      item[key] = e.target.value;
      save();
    });
  }
  for (const key of ['condition', 'color']) $('#' + key).addEventListener('change', (e) => { item[key] = e.target.value; save(); });

  // sex
  view.querySelectorAll('#sex button').forEach((b) => (b.onclick = () => {
    item.sex = item.sex === b.dataset.v ? '' : b.dataset.v;
    view.querySelectorAll('#sex button').forEach((x) => x.classList.toggle('on', x.dataset.v === item.sex));
    save();
  }));

  // category + size
  const drawCat = () => {
    const cat = catById(item.categoryId);
    $('#catBtn').textContent = cat ? cat.label.split(' > ').slice(-2).join(' › ') : 'Choose category…';
    drawSize();
  };
  const drawSize = () => {
    item.sizeId = matchSize(item.sizeLabel, sizeOptions());
    view.querySelectorAll('#sizeChips button').forEach((b) => b.classList.toggle('on', b.dataset.v === item.sizeLabel));
    const hint = $('#sizeHint');
    if (!item.sizeLabel) hint.textContent = '';
    else if (item.sizeId) hint.textContent = '✓ Matches Crosslist size';
    else if (!item.categoryId) hint.textContent = 'Pick a category to match it to a Crosslist size';
    else hint.textContent = sizeOptions() ? 'No matching Crosslist size for this category; it will still show in the description' : '';
  };
  view.querySelectorAll('#sizeChips button').forEach((b) => (b.onclick = () => {
    item.sizeLabel = item.sizeLabel === b.dataset.v ? '' : b.dataset.v;
    $('#sizeText').value = '';
    drawSize(); save();
  }));
  $('#sizeText').addEventListener('input', (e) => { item.sizeLabel = e.target.value.trim(); drawSize(); save(); });
  $('#catBtn').onclick = () => pickCategory(item.sex, (cat) => {
    item.categoryId = cat.id;
    if (!item.sex && cat.sex !== 'K') item.sex = cat.sex;
    view.querySelectorAll('#sex button').forEach((x) => x.classList.toggle('on', x.dataset.v === item.sex));
    drawCat(); drawMeas(); save();
  });
  drawCat();

  // measurements
  const drawMeas = () => {
    const rel = relevantMeasurements(catById(item.categoryId));
    const show = MEASUREMENTS.filter(([k]) => showAllM || rel.includes(k) || (item.m[k] ?? '') !== '');
    $('#meas').innerHTML = show.map(([k, l]) =>
      `<label class="f"><span>${l}</span><input data-k="${k}" inputmode="decimal" value="${esc(item.m[k] ?? '')}"></label>`).join('')
      || '<p class="hint">No measurements needed for this category.</p>';
    $('#meas').querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => {
      const v = inp.value.trim();
      if (v === '') delete item.m[inp.dataset.k]; else item.m[inp.dataset.k] = v;
      save();
    }));
    const hidden = MEASUREMENTS.length - show.length;
    $('#allM').textContent = showAllM ? 'Show fewer' : hidden ? `Show all measurements (+${hidden})` : '';
  };
  $('#allM').onclick = () => { showAllM = !showAllM; drawMeas(); };
  drawMeas();

  // photos: a scrolling row under the camera while it's open, otherwise a grid with the add buttons
  const box = $('#photos');
  const imgs = new Map(); // photo id -> its <img>, reused so the row doesn't flicker after each shot
  const savePhotos = async () => { item.updatedAt = Date.now(); await db.putItem(item); };
  const removePhoto = async (pid) => {
    if (!confirm("Delete this photo? This can't be undone.")) return false;
    item.photos = item.photos.filter((p) => p !== pid);
    await savePhotos();
    await db.deletePhoto(pid);
    if (!gone) { drawPhotos(); refreshIssues(); }
    return true;
  };
  const viewPhoto = (pid) => {
    closeLightbox = openLightbox(item.photos.map((p) => ({ id: p, src: imgs.get(p)?.src })), pid, removePhoto);
  };
  const photoEl = (pid) => {
    const d = document.createElement('div');
    d.className = 'ph';
    d.dataset.pid = pid;
    d.tabIndex = 0;
    d.setAttribute('role', 'group');
    d.setAttribute('aria-label', 'Photo. Enter opens it. Left and right arrow keys move it.');
    d.innerHTML = '<button type="button" class="ph-x" aria-label="Remove photo"><img src="assets/photo-remove.svg" width="19.5" height="19.5" alt=""></button>';
    if (imgs.get(pid)) d.prepend(imgs.get(pid));
    d.querySelector('.ph-x').onclick = () => removePhoto(pid);
    d.onclick = (e) => { if (!e.target.closest('.ph-x')) viewPhoto(pid); };
    d.onkeydown = async (e) => {
      if (e.target === d && e.key === 'Enter') return viewPhoto(pid);
      const i = item.photos.indexOf(pid), j = i + ({ ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0);
      if (e.target !== d || i === j || !item.photos[j]) return;
      e.preventDefault();
      [item.photos[i], item.photos[j]] = [item.photos[j], item.photos[i]];
      await savePhotos();
      await drawPhotos();
      box.querySelector(`[data-pid="${pid}"]`)?.focus();
    };
    return d;
  };
  const drag = sortable(box, async (order) => {
    if (gone) return;
    // Photos taken during the drag aren't in the row yet; they stay at the end.
    item.photos = [...order, ...item.photos.filter((p) => !order.includes(p))];
    drawPhotos();
    await savePhotos();
  });
  const drawPhotos = async (toEnd = false) => {
    for (const pid of [...item.photos]) {
      if (imgs.has(pid)) continue;
      const blob = await db.getPhoto(pid);
      if (gone) return;
      if (!blob || imgs.has(pid)) continue;
      const img = document.createElement('img');
      img.src = objUrl(blob);
      img.alt = '';
      imgs.set(pid, img);
    }
    if (drag.active) return; // redrawn when the photo is dropped
    const x = box.scrollLeft;
    const open = !$('#camera').hidden;
    box.classList.toggle('strip', open);
    box.replaceChildren(...item.photos.map(photoEl));
    if (open) {
      box.scrollLeft = toEnd ? box.scrollWidth : x;
    } else {
      box.insertAdjacentHTML('beforeend', `
        <button type="button" class="addph" id="cam" aria-label="Add photo with camera"><img src="assets/camera-add.svg" width="32.2501" height="29.25" alt=""></button>
        <label class="addph"><img src="assets/plus-small.svg" width="11.4872" height="11.4872" alt="">Library<input type="file" accept="image/*" multiple id="lib"></label>`);
      $('#cam').onclick = openCam;
      $('#lib').onchange = onFiles;
    }
    fade();
  };
  const fade = () => box.classList.toggle('more', !$('#camera').hidden && box.scrollLeft > 4);
  box.addEventListener('scroll', fade, { passive: true });

  const addPhoto = async (blob) => {
    const pid = uid();
    await db.putPhoto(pid, blob);
    item.photos.push(pid);
    item.updatedAt = Date.now();
    await db.putItem(item);
  };
  const onFiles = async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    toast(`Adding ${files.length} photo${files.length > 1 ? 's' : ''}…`);
    for (const f of files) await addPhoto(await shrink(f));
    if (gone) return;
    drawPhotos(); refreshIssues();
  };

  // Turns the camera off; a photo still being saved finishes on its own.
  const cameraOff = () => {
    saving = stopCamera?.() ?? saving;
    stopCamera = null;
    cameraItem = null;
    pastCamera.disconnect();
  };
  const closeCam = () => {
    if (gone || $('#camera').hidden) return;
    cameraOff();
    // Keep what's on screen where it is when the space above it goes away.
    const anchor = root.nextElementSibling, y = anchor.getBoundingClientRect().top, scrolled = window.scrollY > 0;
    $('#camera').hidden = true;
    drawPhotos();
    if (scrolled) window.scrollBy(0, anchor.getBoundingClientRect().top - y);
  };
  // Scrolled past the camera: switch it off right away, and fold its space up once the scrolling stops.
  let seen = false;
  const pastCamera = new IntersectionObserver(([e]) => {
    if (e.isIntersecting) { seen = true; return; }
    if (!seen || gone || !stopCamera) return;
    cameraOff();
    let idle;
    const done = () => { window.removeEventListener('scroll', wait); closeCam(); };
    const wait = () => { clearTimeout(idle); idle = setTimeout(done, 150); };
    window.addEventListener('scroll', wait, { passive: true });
    wait();
  }, { rootMargin: `-${Math.round($('.bar').offsetHeight)}px 0px 0px 0px` });
  function openCam() {
    cameraItem = id;
    $('#camera').hidden = false;
    stopCamera = mountCamera($('#camera'), {
      onShot: async (blob) => {
        try { await addPhoto(blob); } catch (err) { return toast('Could not save photo: ' + err.message); }
        if (!gone) { drawPhotos(true); refreshIssues(); }
      },
      onClose: closeCam,
      onError: () => { toast('Camera not available. Allow camera access, or use Library.'); closeCam(); },
    });
    drawPhotos(true);
    window.scrollTo(0, 0);
    seen = false;
    pastCamera.observe($('#camera'));
  }
  if (cameraItem === id) openCam(); else drawPhotos();

  // issues
  const refreshIssues = async () => {
    if (!root.isConnected) return;
    const all = (await db.allItems()).filter((i) => i.status !== 'exported' || i.id === item.id);
    const { missing, errors, warnings } = checkItem(item, { skuCounts: skuCounts(all), lists, settings });
    $('#issues').innerHTML = [...errors.map((e) => `<li class="err">${esc(e)}</li>`), ...warnings.map((w) => `<li class="warn">${esc(w)}</li>`)].join('')
      || '<li style="color:var(--ok)">Ready for Crosslist</li>';
    $('#descPrev').textContent = buildDescription(item, settings) || '(empty)';
    // Red dot on every required field that isn't filled
    const FIELD = { photos: '#photos', title: '#title', sku: '#sku', price: '#price', sex: '#sex', size: '#sizeChips', category: '#catBtn',
      brand: '#brand', condition: '#condition', color: '#color', weight: '#weight', measurements: '#meas', notes: '#notes' };
    for (const [key, sel] of Object.entries(FIELD)) {
      const el = $(sel);
      const lab = key === 'photos' ? el : key === 'title' ? el.parentElement
        : el.closest('label.f')?.querySelector(':scope > span') || el.closest('.card').querySelector('h2');
      lab.classList.toggle('need', missing.includes(key));
    }
  };
  refreshIssues();

  $('#markToggle').onclick = async () => {
    item.status = item.status === 'exported' ? 'draft' : 'exported';
    await db.putItem(item);
    go('#/');
  };
  $('#del').onclick = async () => {
    if (!confirm(`Delete ${item.sku} and its photos? This can't be undone.`)) return;
    gone = true;
    for (const p of item.photos) await db.deletePhoto(p);
    await db.deleteItem(item.id);
    go('#/');
  };
}

function pickCategory(sex, onPick) {
  if (!lists) { toast('Categories not loaded. Check your connection, then open Settings › Refresh.'); return; }
  const el = document.createElement('div');
  el.className = 'picker';
  let filterSex = sex === 'M' || sex === 'F' ? sex : '';
  el.innerHTML = `<div class="top"><input id="q" placeholder="Search, e.g. flannel, jeans, hoodie" autocomplete="off">
    <button class="btn" id="close">Close</button></div>
    <div style="padding:8px 12px 0"><div class="seg" id="fs">
      <button data-v="">All</button><button data-v="M">Men</button><button data-v="F">Women</button><button data-v="K">Kids</button></div></div>
    <div class="opts" id="opts"></div>`;
  document.body.appendChild(el);
  const draw = () => {
    const words = $('#q', el).value.toLowerCase().split(/\s+/).filter(Boolean);
    const res = lists.categories.filter((c) => (!filterSex || c.sex === filterSex) && words.every((w) => c.label.toLowerCase().includes(w))).slice(0, 80);
    el.querySelectorAll('#fs button').forEach((b) => b.classList.toggle('on', b.dataset.v === filterSex));
    $('#opts', el).innerHTML = res.map((c) => {
      const p = c.label.split(' > ');
      return `<button class="opt" data-id="${c.id}">${esc(p.at(-1))}<small>${esc(p.slice(0, -1).join(' › '))}</small></button>`;
    }).join('') || '<div class="empty">No match</div>';
  };
  el.querySelectorAll('#fs button').forEach((b) => (b.onclick = () => { filterSex = b.dataset.v; draw(); }));
  $('#q', el).oninput = draw;
  $('#close', el).onclick = () => el.remove();
  $('#opts', el).onclick = (e) => {
    const b = e.target.closest('.opt');
    if (!b) return;
    onPick(catById(b.dataset.id));
    el.remove();
  };
  draw();
  setTimeout(() => $('#q', el).focus(), 50);
}

// ---------- export ----------
// done: the export just finished, so its files stay on screen after its items move.
async function renderExport(done) {
  $('#heading').textContent = 'Export';
  const all = (await db.allItems()).sort((a, b) => a.createdAt - b.createdAt);
  const counts = skuCounts(all.filter((i) => i.status !== 'exported'));
  const preset = pendingExport; // picked on the Items page
  pendingExport = null;
  if (preset && all.some((i) => preset.includes(i.id) && !inFilter(i, settings.exportFilter))) settings.exportFilter = 'all';
  const grid = settings.exportView === 'grid';
  drawTools(all, 'exportFilter', 'exportView');
  const rows = all.filter((i) => inFilter(i, settings.exportFilter)).sort(archivedLast).map((it) => ({ it, ...checkItem(it, { skuCounts: counts, lists, settings }) }));
  const ready = rows.filter((r) => !r.errors.length);
  const picked = new Set(ready.filter((r) => (preset ? preset.includes(r.it.id) : r.it.status !== 'exported')).map((r) => r.it.id));

  view.innerHTML = `
    ${ready.length ? `<div class="xhead"><div><span class="hint" id="sum"></span><button class="link" id="toggleAll"></button></div>
      <button class="btn primary" id="build"></button></div>` : ''}
    <div class="${grid ? 'tiles' : 'xlist'}" id="xlist">${rows.length ? '' : `<p class="hint" style="padding:0 10px">${settings.exportFilter === 'done' ? 'Nothing archived yet.' : 'No items to export yet.'}</p>`}</div>
    <div class="sheet" id="out" hidden>
      <div class="sheet-title" id="outTitle">Files ready</div>
      <p class="hint">In Crosslist: Import › Import from a CSV file. Upload the CSV, then the photos ZIP, then Map.</p>
      <div id="outBtns" class="sheet-btns"></div>
      <button class="sbtn ghost" id="mark"></button>
    </div>`;
  view.classList.add('flush');

  const box = $('#xlist');
  const els = new Map(); // item id -> its row or tile, for the ones that can be exported
  const show = (id) => {
    const on = picked.has(id), el = els.get(id);
    if (grid) return setPicked(el, on);
    el.classList.toggle('on', on);
    el.classList.toggle('off', !on);
  };
  const toggle = (id) => { picked.has(id) ? picked.delete(id) : picked.add(id); show(id); update(); hideOutputs(); };
  for (const r of rows) {
    const ok = !r.errors.length;
    if (settings.exportFilter === 'all' && r.it.status === 'exported' && !$('.section', box)) box.appendChild(archivedHeading(all));
    if (grid) {
      const tile = itemTile(r.it, counts);
      if (ok) {
        els.set(r.it.id, tile);
        makeSelectable(tile, picked.has(r.it.id));
        tile.onclick = () => toggle(r.it.id);
      } else tile.classList.add('selectable'); // dimmed; tapping opens the item to fix it
      box.appendChild(tile);
      continue;
    }
    const el = document.createElement('button');
    if (ok) els.set(r.it.id, el);
    el.className = 'xrow ' + (ok ? (picked.has(r.it.id) ? 'on' : 'off') : 'missing');
    el.innerHTML = `<div class="xthumb"></div>
      <div class="xtext"><span class="xt">${esc(r.it.title || r.it.sku || 'Untitled')}</span>
        ${ok ? (r.warnings.length ? `<span class="xsub warn">Check: ${esc(r.warnings.join(', '))}</span>` : '')
          : `<span class="xsub">${esc(r.it.sku)} · ${esc(r.errors.join(', '))}</span>`}</div>
      <div class="xbox">${ok
        ? '<img class="i-on" src="assets/select-on.svg" width="46" height="46" alt=""><img class="i-off" src="assets/select-off.svg" width="24" height="24" alt="">'
        : '<span class="xneed">!</span>'}</div>`;
    el.querySelector('.xthumb').onclick = (e) => { e.stopPropagation(); go('#/item/' + r.it.id); };
    el.onclick = () => {
      if (!ok) return toast('Required: ' + r.errors.join(', ') + '. Tap the photo to fix.');
      toggle(r.it.id);
    };
    box.appendChild(el);
    if (r.it.photos[0]) db.getPhoto(r.it.photos[0]).then((b) => {
      if (!b) return;
      const img = document.createElement('img');
      img.src = objUrl(b);
      img.alt = '';
      el.querySelector('.xthumb').appendChild(img);
    });
  }

  const selected = () => ready.filter((r) => picked.has(r.it.id)).map((r) => r.it);
  const hideOutputs = () => { $('#out').hidden = true; }; // selection changed, files need rebuilding
  function update() {
    const sel = selected();
    if ($('#sum')) {
      const photos = sel.reduce((n, i) => n + i.photos.length, 0);
      const blocked = rows.length - ready.length;
      $('#sum').textContent = `${sel.length} selected · ${photos} photo${photos === 1 ? '' : 's'}${blocked ? ` · ${blocked} missing info` : ''}`;
      $('#toggleAll').textContent = sel.length === ready.length ? 'Deselect all' : 'Select all';
    }
    const btn = $('#build');
    if (btn) { btn.disabled = !sel.length; btn.textContent = `Export ${sel.length}`; }
  }
  $('#toggleAll')?.addEventListener('click', () => {
    const allOn = selected().length === ready.length;
    ready.forEach((r) => { allOn ? picked.delete(r.it.id) : picked.add(r.it.id); show(r.it.id); });
    update();
    hideOutputs();
  });
  $('#build')?.addEventListener('click', build);
  update();
  if (done) showOutputs(done);

  async function build() {
    const items = selected();
    const btn = $('#build');
    btn.disabled = true;
    btn.textContent = 'Building…';
    try {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      const names = exportPhotoNames(items);
      const csv = new File([buildCsv(items, settings, names)], `quick-listings-${stamp}.csv`, { type: 'text/csv' });
      const files = [];
      for (const it of items) {
        for (let i = 0; i < it.photos.length; i++) {
          const blob = await db.getPhoto(it.photos[i]);
          if (blob) files.push({ name: names.get(it.id)[i], data: blob });
        }
      }
      const zip = files.length ? new File([await makeZip(files)], `quick-listings-photos-${stamp}.zip`, { type: 'application/zip' }) : null;
      showOutputs({ csv, zip, ids: items.map((i) => i.id), saved: new Set(), moved: null });
    } catch (e) {
      toast('Export failed: ' + e.message);
    }
    btn.disabled = false;
    btn.textContent = `Export ${items.length}`;
  }

  // Items move to Archive once every file has been shared or downloaded.
  // run.moved lists the ones this export moved, so they can be put back.
  function showOutputs(run) {
    const { csv, zip, ids, saved } = run;
    const sheet = $('#out');
    $('#out').hidden = false;
    const btns = $('#outBtns');
    btns.innerHTML = '';
    const add = (label, fn, primary) => {
      const b = document.createElement('button');
      b.className = 'sbtn' + (primary ? ' primary' : '');
      b.textContent = label;
      b.onclick = fn;
      btns.appendChild(b);
    };
    const out = zip ? [csv, zip] : [csv];
    const canShare = navigator.canShare?.({ files: out });
    const setStatus = async (list, status) => {
      const changed = [];
      for (const id of list) {
        const it = await db.getItem(id);
        if (!it || it.status === status) continue;
        it.status = status;
        if (status === 'exported') it.exportedAt = Date.now();
        await db.putItem(it);
        changed.push(id);
      }
      return changed;
    };
    const redraw = (pick) => {
      if (!sheet.isConnected) return; // left the page while the files were saving
      pendingExport = pick;
      freeUrls();
      return renderExport(run);
    };
    const archive = async () => {
      if (run.moved) return;
      run.moved = []; // set before the first await so two quick taps move items once
      run.moved = await setStatus(ids, 'exported');
      if (run.moved.length) toast(`Moved ${run.moved.length} to Archive`);
      return redraw([]);
    };
    const save = (...files) => {
      files.forEach((f) => saved.add(f));
      if (out.every((f) => saved.has(f))) return archive();
    };
    if (canShare) add(zip ? 'Share / Save both' : 'Share / Save CSV', async () => {
      try { await navigator.share({ files: out, title: 'Quick Listings export' }); } catch { return; } // cancelled
      await save(...out);
    }, true);
    add('Download CSV', () => { download(csv); return save(csv); }, !canShare);
    if (zip) add(`Download ZIP (${(zip.size / 1048576).toFixed(1)} MB)`, () => { download(zip); return save(zip); });
    const mark = $('#mark');
    if (run.moved) {
      $('#outTitle').textContent = run.moved.length ? `Exported and moved ${run.moved.length} to Archive` : 'Exported';
      mark.hidden = !run.moved.length;
      mark.textContent = 'Undo move to Archive';
      mark.onclick = async () => {
        const back = await setStatus(run.moved, 'draft');
        run.moved = null;
        saved.clear();
        toast(`Restored ${back.length}`);
        return redraw(back);
      };
    } else {
      mark.textContent = `Move ${ids.length === 1 ? 'this item' : `these ${ids.length}`} to Archive now`;
      mark.onclick = archive;
    }
    $('#out').scrollIntoView({ behavior: 'smooth', block: 'end' });
  }
}

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

// ---------- settings ----------
async function renderSettings() {
  $('#heading').textContent = 'Settings';
  let est = '';
  try { const e = await navigator.storage?.estimate(); if (e) est = `${(e.usage / 1048576).toFixed(1)} MB used on this phone`; } catch {}
  view.innerHTML = `
    <div class="card"><h2>SKUs</h2>
      <div class="grid2">
        <label class="f"><span>Prefix</span><input id="skuPrefix" value="${esc(settings.skuPrefix)}" autocapitalize="characters"></label>
        <label class="f"><span>Next number</span><input id="nextSku" inputmode="numeric" value="${settings.nextSku}"></label>
      </div>
      <p class="hint">Next new item: <b id="skuPrev"></b></p></div>
    <div class="card"><h2>Defaults</h2>
      <div class="grid2">
        <label class="f"><span>Weight unit</span><select id="weightUnit">
          <option ${settings.weightUnit === 'Ounces' ? 'selected' : ''}>Ounces</option><option ${settings.weightUnit === 'Grams' ? 'selected' : ''}>Grams</option></select></label>
        <label class="f"><span>Condition for new items</span><select id="defaultCondition">
          ${CONDITIONS.map(([v, l]) => `<option value="${v}" ${settings.defaultCondition === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <label class="f"><span>Accept offers</span><select id="acceptOffers">
        <option value="" ${!settings.acceptOffers ? 'selected' : ''}>Use Crosslist setting</option>
        <option value="yes" ${settings.acceptOffers === 'yes' ? 'selected' : ''}>Yes</option>
        <option value="no" ${settings.acceptOffers === 'no' ? 'selected' : ''}>No</option></select></label>
      <label class="f"><span>Text added to every description (shipping, returns…)</span><textarea id="footer">${esc(settings.footer)}</textarea></label>
    </div>
    <div class="card"><h2>Required for export</h2>
      <p class="hint">Items can’t be exported until the fields you select here are filled in. With none selected, anything can be exported.</p>
      <div class="chips req" id="required">
        ${REQUIRABLE.map(([k, l]) => `<button type="button" data-k="${k}">${l}</button>`).join('')}</div></div>
    <div class="card"><h2>Crosslist lists</h2>
      <p class="hint">${lists ? `${lists.categories.length} clothing categories and ${lists.sizes.length} sizes, updated ${new Date(lists.fetchedAt).toLocaleDateString()}.` : 'Not loaded yet.'}</p>
      <button class="btn block" id="refresh">Refresh from Crosslist</button></div>
    <div class="card"><h2>Storage</h2><p class="hint">${esc(est)}. Everything stays on this phone until you export.</p>
      <button class="btn danger block" id="purge">Delete everything in Archive</button></div>`;

  const prev = () => ($('#skuPrev').textContent = settings.skuPrefix + String(settings.nextSku).padStart(settings.skuDigits, '0'));
  prev();
  $('#skuPrefix').oninput = (e) => { settings.skuPrefix = e.target.value; saveSettings(); prev(); };
  $('#nextSku').oninput = (e) => { const n = parseInt(e.target.value, 10); if (n > 0) { settings.nextSku = n; saveSettings(); prev(); } };
  for (const k of ['weightUnit', 'defaultCondition', 'acceptOffers']) $('#' + k).onchange = (e) => { settings[k] = e.target.value; saveSettings(); };
  view.querySelectorAll('#required button').forEach((b) => {
    const draw = () => { const on = settings.required.includes(b.dataset.k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); };
    b.onclick = () => {
      const k = b.dataset.k;
      settings.required = settings.required.includes(k) ? settings.required.filter((x) => x !== k) : [...settings.required, k];
      saveSettings(); draw();
    };
    draw();
  });
  $('#footer').oninput = (e) => { settings.footer = e.target.value; saveSettings(); };
  $('#refresh').onclick = async () => {
    try { lists = await refreshLists(); toast('Crosslist lists updated'); render(); } catch (e) { toast('Could not load: ' + e.message); }
  };
  $('#purge').onclick = async () => {
    const done = (await db.allItems()).filter((i) => i.status === 'exported');
    if (!done.length) return toast('No exported items');
    if (!confirm(`Delete ${done.length} exported items and their photos from this phone? This can't be undone.`)) return;
    for (const it of done) { for (const p of it.photos) await db.deletePhoto(p); await db.deleteItem(it.id); }
    toast(`Deleted ${done.length} items`);
    render();
  };
}

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ---------- boot ----------
render();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
const stale = !lists || Date.now() - new Date(lists.fetchedAt).getTime() > 7 * 864e5;
if (stale && navigator.onLine) refreshLists().then((l) => { const first = !lists; lists = l; if (first) render(); }).catch(() => {});
