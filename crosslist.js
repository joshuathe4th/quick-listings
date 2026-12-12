// Everything specific to Crosslist's CSV import.
// Source: https://docs.crosslist.com/knowledge-base/listing-management/csv-export-import
// Template sheet (public): Categories, Sizes, Info, Template tabs.

const SHEET = 'https://docs.google.com/spreadsheets/d/15H9yU2NMY68mjcZ132aPHsbqBadpk9Q28H9m0hu-m4w/gviz/tq?tqx=out:csv&sheet=';
const CACHE_KEY = 'ql.crosslistLists.v1';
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

const num = (v) => v !== '' && v !== null && v !== undefined && !Number.isNaN(Number(v));

// Returns {errors: [], warnings: []} for one item. Errors would make Crosslist reject the file.
export function checkItem(item, ctx) {
  const errors = [], warnings = [];
  const title = (item.title || '').trim();
  if (!item.sku?.trim()) errors.push('Missing SKU');
  else if (!safeSku(item.sku)) errors.push('SKU needs letters or numbers');
  else if (ctx.skuCounts?.get(safeSku(item.sku).toLowerCase()) > 1) errors.push('Duplicate SKU');
  if (title.length < 5) errors.push('Title needs 5+ characters');
  if (title.length > 255) errors.push('Title over 255 characters');
  else if (title.length > 80) warnings.push(`Title is ${title.length} chars; eBay cuts at 80`);
  if (!num(item.price) || Number(item.price) < 0) errors.push('Missing price');
  if (!item.photos?.length) errors.push('No photos');
  if (!item.categoryId) errors.push('No category');
  if (!item.condition) errors.push('No condition');
  if (item.weight !== '' && item.weight != null) {
    if (!num(item.weight) || Number(item.weight) < 0) errors.push('Weight must be a number');
  } else warnings.push('No weight');
  if (item.sizeId && ctx.lists) {
    const cat = ctx.lists.categories.find((c) => c.id === item.categoryId);
    const size = ctx.lists.sizes.find((s) => s.id === item.sizeId);
    if (!size || !cat || size.group !== cat.group) errors.push("Size doesn't fit this category");
  }
  if (buildDescription(item, ctx.settings).length > 12000) errors.push('Description over 12,000 characters');
  return { errors, warnings };
}

function csvCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Column names exactly as in Crosslist's Template sheet so the Map step auto-matches.
const COLUMNS = [
  ['Title', (it) => it.title.trim()],
  ['Description', (it, s) => buildDescription(it, s)],
  ['Price', (it) => Number(it.price).toFixed(2)],
  ['Brand', (it) => (it.brand || '').trim()],
  ['Category id', (it) => it.categoryId],
  ['Size id', (it) => it.sizeId || ''],
  ['Condition', (it) => it.condition],
  ['Color', (it) => it.color || ''],
  ['Images', (it) => it.photos.map((_, i) => photoName(it.sku, i)).join('|')],
  ['Quantity', () => '1'],
  ['Shipping weight', (it) => (num(it.weight) ? String(Math.round(Number(it.weight))) : '')],
  ['Shipping weight unit', (it, s) => (num(it.weight) ? s.weightUnit : '')],
  ['SKU', (it) => it.sku.trim()],
  ['Accept offers', (it, s) => (s.acceptOffers === 'yes' ? 'TRUE' : s.acceptOffers === 'no' ? 'FALSE' : '')],
  ['Internal note', (it) => (it.internalNote || '').trim()],
];

// Columns that are blank for every row are left out, so nothing empty gets mapped.
export function buildCsv(items, settings) {
  const cols = COLUMNS.filter(([, fn]) => items.some((it) => fn(it, settings) !== ''));
  const lines = [cols.map(([h]) => csvCell(h)).join(',')];
  for (const it of items) lines.push(cols.map(([, fn]) => csvCell(fn(it, settings))).join(','));
  return lines.join('\r\n') + '\r\n';
}
