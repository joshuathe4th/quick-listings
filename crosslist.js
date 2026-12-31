// Everything specific to Crosslist's CSV import.
// Source: https://docs.crosslist.com/knowledge-base/listing-management/csv-export-import
// Template sheet (public): Categories, Sizes, Info, Template tabs.

const SHEET = 'https://docs.google.com/spreadsheets/d/15H9yU2NMY68mjcZ132aPHsbqBadpk9Q28H9m0hu-m4w/gviz/tq?tqx=out:csv&sheet=';
import { storageKey } from './env.js';

const CACHE_KEY = storageKey('ql.crosslistLists.v1');
const CLOTHING_ROOT = 'Clothing, shoes & accessories';

export const CONDITIONS = [
  ['NewWithTags', 'New with tags'],
  ['NewWithoutTags', 'New without tags'],
  ['VeryGood', 'Very good'],
  ['Good', 'Good'],
  ['Fair', 'Fair'],
  ['Poor', 'Poor'],
];

export const COLORS = ['Black', 'Gray', 'White', 'Cream', 'Beige', 'Brown', 'Tan', 'Khaki', 'Red', 'Burgundy', 'Pink',
  'Rose', 'Coral', 'Apricot', 'Orange', 'Mustard', 'Yellow', 'Gold', 'Green', 'DarkGreen', 'Mint', 'Turquoise', 'Blue',
  'LightBlue', 'Navy', 'Purple', 'Lilac', 'Silver', 'Multi', 'Clear'];

export const MEASUREMENTS = [
  ['p2p', 'Pit to pit'],
  ['s2s', 'Shoulder to shoulder'],
  ['length', 'Length'],
  ['width', 'Width'],
  ['waist', 'Waist'],
  ['inseam', 'Inseam'],
];

const BOTTOM_GROUPS = new Set(["Women's pants", "Men's pants", "Men's jeans"]);
const BOTTOM_WORDS = /\b(pants|jeans|shorts|leggings|joggers|sweatpants|skirts?|trousers|chinos|overalls|skorts|bermudas)\b/i;

// Which measurement fields matter most for a category.
export function relevantMeasurements(cat) {
  if (!cat) return MEASUREMENTS.map((m) => m[0]);
  if (BOTTOM_GROUPS.has(cat.group) || BOTTOM_WORDS.test(cat.label)) return ['waist', 'inseam', 'length', 'width'];
  if (/shoes|boots|sneakers|heels|sandals/i.test(cat.label) || /shoes/i.test(cat.group)) return [];
  if (!cat.group) return ['length', 'width'];
  return ['p2p', 's2s', 'length', 'width'];
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function loadCachedLists() {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY)); } catch { return null; }
}

// Pulls the clothing categories and all sizes from Crosslist's public template.
export async function refreshLists() {
  const tq = encodeURIComponent(`select F,G,H where A='${CLOTHING_ROOT}'`);
  const [catText, sizeText] = await Promise.all([
    fetch(`${SHEET}Categories&tq=${tq}`).then((r) => { if (!r.ok) throw new Error('Categories ' + r.status); return r.text(); }),
    fetch(`${SHEET}Sizes`).then((r) => { if (!r.ok) throw new Error('Sizes ' + r.status); return r.text(); }),
  ]);

  const categories = parseCsv(catText)
    .filter((r) => r.length >= 2 && /^[0-9a-f-]{36}$/i.test(r[1]))
    .map(([full, id, group]) => {
      const label = full.replace(CLOTHING_ROOT + ' > ', '');
      const dept = label.split(' > ')[0];
      const sex = dept === 'Menswear' ? 'M' : dept === 'Womenswear' ? 'F' : 'K';
      return { id, label, group: group || '', sex };
    });

  const sizes = parseCsv(sizeText)
    .filter((r) => r.length >= 7 && /^[0-9a-f-]{36}$/i.test(r[6]))
    .map(([group, sub, us, uk, ca, au, id]) => ({ id, group, sub, us, uk }));

  if (categories.length < 50 || sizes.length < 50) throw new Error('Crosslist lists looked incomplete');
  const lists = { categories, sizes, fetchedAt: new Date().toISOString() };
  localStorage.setItem(CACHE_KEY, JSON.stringify(lists));
  return lists;
}

export function safeSku(sku) {
  return String(sku || '').trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
}

export function photoName(sku, i) {
  return `${safeSku(sku)}_${i + 1}.jpg`;
}

const SEX_LABEL = { M: "Men's", F: "Women's", U: 'Unisex' };

export function buildDescription(item, settings) {
  const parts = [];
  if (item.notes?.trim()) parts.push(item.notes.trim());

  const m = item.m || {};
  const lines = MEASUREMENTS.filter(([k]) => m[k] !== undefined && m[k] !== '' && m[k] !== null)
    .map(([k, label]) => `${label}: ${m[k]}"`);
  if (lines.length) parts.push(`Measurements (inches, laid flat):\n${lines.join('\n')}`);

  const facts = [];
  if (item.sex && SEX_LABEL[item.sex]) facts.push(`Department: ${SEX_LABEL[item.sex]}`);
  if (item.sizeLabel) facts.push(`Tagged size: ${item.sizeLabel}`);
  if (facts.length) parts.push(facts.join('\n'));

  if (settings.footer?.trim()) parts.push(settings.footer.trim());
  return parts.join('\n\n');
}

const num = (v) => String(v ?? '').trim() !== '' && Number.isFinite(Number(v));

const validPrice = (v) => num(v) && Number(v) >= 0;
const validWeight = (v) => num(v) && Number(v) >= 0;
const has = (v) => !!String(v ?? '').trim();

// Fields that can be made required in Settings: [key, label, message when it isn't filled, filled(item, category)].
export const REQUIRABLE = [
  ['photos', 'Photos', 'No photos', (it) => !!it.photos?.length],
  ['title', 'Title', 'No title', (it) => has(it.title)],
  ['sku', 'SKU', 'No SKU', (it) => !!safeSku(it.sku)],
  ['price', 'Price', 'No price', (it) => validPrice(it.price)],
  ['sex', 'Sex', 'No sex', (it) => has(it.sex)],
  ['size', 'Size', 'No size', (it) => has(it.sizeLabel)],
  ['category', 'Category', 'No category', (it) => has(it.categoryId)],
  ['brand', 'Brand', 'No brand', (it) => has(it.brand)],
  ['condition', 'Condition', 'No condition', (it) => has(it.condition)],
  ['color', 'Color', 'No color', (it) => has(it.color)],
  ['weight', 'Weight', 'No weight', (it) => validWeight(it.weight)],
  // One measurement is enough. Categories that use none, such as shoes, always pass.
  ['measurements', 'Measurements', 'No measurements', (it, cat) => !relevantMeasurements(cat).length || Object.values(it.m || {}).some(has)],
  ['notes', 'Notes', 'No notes', (it) => has(it.notes)],
];

// Checks one item.
//   missing: keys of fields required in Settings that aren't filled. Only these block export.
//   errors: the same, as messages.
//   warnings: never block, but Crosslist may reject the file or the item needs a look.
export function checkItem(item, ctx) {
  const required = ctx.settings.required || [];
  const cat = ctx.lists?.categories.find((c) => c.id === item.categoryId);
  const failed = REQUIRABLE.filter(([key, , , filled]) => required.includes(key) && !filled(item, cat));
  const missing = failed.map(([key]) => key);
  const errors = failed.map(([, , msg]) => msg);

  const warnings = [];
  const warn = (key, msg) => { if (!missing.includes(key)) warnings.push(msg); };
  const title = (item.title || '').trim();
  if (!title) warn('title', 'No title');
  else if (title.length < 5) warn('title', 'Title under 5 characters');
  else if (title.length > 255) warn('title', 'Title over 255 characters');
  else if (title.length > 80) warn('title', `Title is ${title.length} chars; eBay cuts at 80`);
  if (!validPrice(item.price)) warn('price', has(item.price) ? 'Price must be a number' : 'No price');
  if (!item.categoryId) warn('category', 'No category');
  if (!item.condition) warn('condition', 'No condition');
  if (has(item.weight) && !validWeight(item.weight)) warn('weight', 'Weight must be a number');
  if (ctx.skuCounts?.get(safeSku(item.sku).toLowerCase()) > 1) warn('sku', 'Duplicate SKU');
  if (item.sizeId && ctx.lists) {
    const size = ctx.lists.sizes.find((s) => s.id === item.sizeId);
    if (!size || !cat || size.group !== cat.group) warn('size', "Size doesn't fit this category");
  }
  if (buildDescription(item, ctx.settings).length > 12000) warn('notes', 'Description over 12,000 characters');
  return { missing, errors, warnings };
}

// Photo file names for a whole export, as Map(item id -> names). Items with a blank or
// repeated SKU still get their own names, so photos can't land on the wrong listing.
export function exportPhotoNames(items) {
  const used = new Set(), names = new Map();
  for (const it of items) {
    const base = safeSku(it.sku) || 'item';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}-${n}`;
    used.add(name.toLowerCase());
    names.set(it.id, it.photos.map((_, i) => photoName(name, i)));
  }
  return names;
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Column names exactly as in Crosslist's Template sheet so the Map step auto-matches.
const COLUMNS = [
  ['Title', (it) => (it.title || '').trim()],
  ['Description', (it, s) => buildDescription(it, s)],
  ['Price', (it) => (validPrice(it.price) ? Number(it.price).toFixed(2) : '')],
  ['Brand', (it) => (it.brand || '').trim()],
  ['Category id', (it) => it.categoryId],
  ['Size id', (it) => it.sizeId || ''],
  ['Condition', (it) => it.condition],
  ['Color', (it) => it.color || ''],
  ['Images', (it, s, names) => names.get(it.id).join('|')],
  ['Quantity', () => '1'],
  ['Shipping weight', (it) => (validWeight(it.weight) ? String(Math.round(Number(it.weight))) : '')],
  ['Shipping weight unit', (it, s) => (validWeight(it.weight) ? s.weightUnit : '')],
  ['SKU', (it) => (it.sku || '').trim()],
  ['Accept offers', (it, s) => (s.acceptOffers === 'yes' ? 'TRUE' : s.acceptOffers === 'no' ? 'FALSE' : '')],
  ['Internal note', (it) => (it.internalNote || '').trim()],
];

// Columns that are blank for every row are left out, so nothing empty gets mapped.
export function buildCsv(items, settings, names = exportPhotoNames(items)) {
  const cols = COLUMNS.filter(([, fn]) => items.some((it) => fn(it, settings, names) !== ''));
  const lines = [cols.map(([h]) => csvCell(h)).join(',')];
  for (const it of items) lines.push(cols.map(([, fn]) => csvCell(fn(it, settings, names))).join(','));
  return lines.join('\r\n') + '\r\n';
}
