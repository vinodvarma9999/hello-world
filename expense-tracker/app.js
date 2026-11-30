'use strict';

/* ---------- Storage ---------- */
const STORE_KEY = 'spendly.v1';
const APP_VERSION = 10; // keep in step with VERSION in sw.js

const DEFAULT_CATEGORIES = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#f97316' },
  { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#22c55e' },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3b82f6' },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️', color: '#ec4899' },
  { id: 'bills', name: 'Bills', emoji: '💡', color: '#eab308' },
  { id: 'health', name: 'Health', emoji: '💊', color: '#14b8a6' },
  { id: 'fun', name: 'Entertainment', emoji: '🎬', color: '#8b5cf6' },
  { id: 'other', name: 'Other', emoji: '📦', color: '#64748b' },
];

// Starter subcategories for the built-in categories (users can add, remove or ignore them).
const DEFAULT_SUBS = {
  food: ['Restaurants', 'Food delivery', 'Tea & snacks'],
  groceries: ['Supermarket', 'Fruits & vegetables', 'Milk & dairy'],
  transport: ['Cab & auto', 'Fuel', 'Metro & bus', 'Train & flights'],
  shopping: ['Clothes', 'Electronics', 'Home'],
  bills: ['Mobile & internet', 'Electricity', 'Rent', 'Insurance'],
  health: ['Medicines', 'Doctor', 'Fitness'],
  fun: ['Movies', 'Subscriptions', 'Outings'],
};
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
const defaultSubs = (catId) => (DEFAULT_SUBS[catId] || []).map((name) => ({ id: `${catId}-${slug(name)}`, name }));
// A fresh copy each time, so editing a category never changes the built-in defaults.
const defaultCategories = () => DEFAULT_CATEGORIES.map((c) => ({ ...c, subs: defaultSubs(c.id) }));

const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY'];

function guessCurrency() {
  const region = (navigator.language || '').split('-')[1];
  const map = { IN: 'INR', US: 'USD', GB: 'GBP', AE: 'AED', SG: 'SGD', AU: 'AUD', CA: 'CAD', JP: 'JPY',
    DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR' };
  return map[region] || 'INR';
}

const DEFAULT_STATE = () => ({
  transactions: [], categories: defaultCategories(), budget: 0, catBudgets: {},
  merchantMap: {}, merchantSub: {}, showGold: true, goldCity: 'Hyderabad', goldLog: [], goldCal: null, importedKeys: [], dismissedKeys: [], lastImportAt: 0, lastBackupAt: 0, currency: guessCurrency(),
});

/* Cleans stored or restored data so a damaged or hand-edited file can't break the app. */
function normalize(s) {
  const base = DEFAULT_STATE();
  if (!s || typeof s !== 'object') return base;
  const safeId = (v) => typeof v === 'string' && /^[\w-]{1,40}$/.test(v);
  const categories = Array.isArray(s.categories) ? s.categories.filter((c) => c && safeId(c.id) && c.name).map((c) => ({
    id: c.id, name: String(c.name).slice(0, 40), emoji: String(c.emoji || '🏷️').slice(0, 4),
    color: /^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#64748b',
    // Categories saved before subcategories existed get the starter list once.
    subs: Array.isArray(c.subs)
      ? c.subs.filter((x) => x && safeId(x.id) && x.name).slice(0, 40).map((x) => ({ id: x.id, name: String(x.name).slice(0, 30) }))
      : defaultSubs(c.id),
  })) : [];
  const cats = categories.length ? categories : base.categories;
  const catIds = new Set(cats.map((c) => c.id));
  const subOk = (catId, subId) => safeId(subId) && cats.some((c) => c.id === catId && c.subs.some((x) => x.id === subId));
  const transactions = Array.isArray(s.transactions) ? s.transactions.filter((t) =>
    t && safeId(t.id) && Number(t.amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(t.date)).map((t) => ({
    id: t.id, createdAt: Number(t.createdAt) || 0, amount: Math.round(Number(t.amount) * 100) / 100,
    category: catIds.has(t.category) ? t.category : (catIds.has('other') ? 'other' : cats[0].id),
    date: t.date, note: String(t.note || '').slice(0, 80), ...(t.smsRef ? { smsRef: String(t.smsRef).slice(0, 30) } : {}),
    ...(subOk(t.category, t.sub) ? { sub: t.sub } : {}),
  })) : [];
  return {
    transactions,
    categories: cats,
    budget: Math.max(0, Number(s.budget) || 0),
    catBudgets: s.catBudgets && typeof s.catBudgets === 'object' ? s.catBudgets : {},
    merchantMap: s.merchantMap && typeof s.merchantMap === 'object' ? s.merchantMap : {},
    merchantSub: s.merchantSub && typeof s.merchantSub === 'object' ? s.merchantSub : {},
    showGold: s.showGold !== false,
    goldCity: typeof s.goldCity === 'string' && s.goldCity.trim() ? s.goldCity.trim().slice(0, 30) : 'Hyderabad',
    goldLog: Array.isArray(s.goldLog) ? s.goldLog.filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && Number(e.k22) > 0)
      .map((e) => ({ date: e.date, k22: Number(e.k22), ...(Number(e.k24) > 0 ? { k24: Number(e.k24) } : {}) })).slice(-400) : [],
    goldCal: s.goldCal && Number(s.goldCal.factor) >= 0.9 && Number(s.goldCal.factor) <= 1.4 && /^\d{4}-\d{2}-\d{2}$/.test(s.goldCal.date)
      ? { factor: Number(s.goldCal.factor), date: s.goldCal.date } : null,
    importedKeys: Array.isArray(s.importedKeys) ? s.importedKeys.filter((k) => typeof k === 'string' && /^[a-z0-9]{1,40}$/i.test(k)).slice(-10000) : [],
    dismissedKeys: Array.isArray(s.dismissedKeys) ? s.dismissedKeys.filter((k) => typeof k === 'string' && /^[a-z0-9]{1,40}$/i.test(k)).slice(-10000) : [],
    lastImportAt: Number(s.lastImportAt) || 0,
    lastBackupAt: Number(s.lastBackupAt) || 0,
    currency: CURRENCIES.includes(s.currency) ? s.currency : base.currency,
  };
}

function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return normalize(JSON.parse(raw));
  } catch (e) { /* fall through to defaults */ }
  return DEFAULT_STATE();
}

let state = load();
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  catch (e) { toast('Could not save — storage unavailable'); }
}

/* ---------- Helpers ---------- */
const $ = (sel) => document.querySelector(sel);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = (n) => String(n).padStart(2, '0');
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoDate(new Date());
const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let fmtCache = {};
function money(n, compact = false) {
  const key = state.currency + compact;
  if (!fmtCache[key]) {
    fmtCache[key] = new Intl.NumberFormat(undefined, {
      style: 'currency', currency: state.currency,
      maximumFractionDigits: compact ? 1 : 2, minimumFractionDigits: 0,
      notation: compact ? 'compact' : 'standard',
    });
  }
  return fmtCache[key].format(n);
}
function currencySymbol() {
  const part = new Intl.NumberFormat(undefined, { style: 'currency', currency: state.currency })
    .formatToParts(0).find((p) => p.type === 'currency');
  return part ? part.value : state.currency;
}

const catById = (id) => state.categories.find((c) => c.id === id)
  || { id, name: 'Uncategorised', emoji: '❔', color: '#94a3b8' };

const subOf = (catId, subId) => subId ? (catById(catId).subs || []).find((x) => x.id === subId) : null;
const catLabel = (t) => { const c = catById(t.category), x = subOf(t.category, t.sub); return x ? `${c.name} › ${x.name}` : c.name; };
// Subcategory remembered for a payee, if it still belongs to the given category.
const learnedSub = (merchant, catId) => {
  const id = merchant ? state.merchantSub[merchant.toLowerCase()] : '';
  return subOf(catId, id) ? id : '';
};
const subOptions = (catId, sel) => `<option value="">No subcategory</option>` + (catById(catId).subs || [])
  .map((x) => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');

function catDot(c) {
  return `<span class="cat-dot" style="background:${c.color}22;color:${c.color}">${esc(c.emoji)}</span>`;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

/* ---------- View state ---------- */
const now = new Date();
let viewMonth = new Date(now.getFullYear(), now.getMonth(), 1);
let filterCat = 'all';
let filterSub = 'all';
let expandedCat = null;   // dashboard: category showing its subcategory split
let managedCat = null;    // categories tab: category whose subcategories are being edited
let searchText = '';

const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const monthTx = () => state.transactions.filter((t) => t.date.startsWith(monthKey(viewMonth)));
/* Category budgets are stored per month ('YYYY-MM' -> { catId: amount }).
   A month uses the most recent value set in that month or any earlier month,
   so a budget carries forward until it is revised. */
function catBudget(catId, mk = monthKey(viewMonth)) {
  let best = null;
  for (const k of Object.keys(state.catBudgets)) {
    if (k <= mk && state.catBudgets[k][catId] != null && (best === null || k > best)) best = k;
  }
  return best === null ? 0 : Number(state.catBudgets[best][catId]) || 0;
}
const catBudgetTotal = (mk) => state.categories.reduce((s, c) => s + catBudget(c.id, mk), 0);
const spentIn = (catId, mk, excludeId) => state.transactions
  .filter((t) => t.category === catId && t.date.startsWith(mk) && t.id !== excludeId)
  .reduce((s, t) => s + t.amount, 0);
function budgetLevel(spent, budget) {
  if (!budget) return '';
  return spent > budget ? 'over' : spent >= budget * 0.8 ? 'warn' : 'ok';
}

const sortTx = (list) => list.slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

/* ---------- Rendering ---------- */
function txItem(t) {
  const c = catById(t.category);
  const d = parseISO(t.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return `<li class="tx" data-id="${t.id}">
    ${catDot(c)}
    <div><div class="tx-title">${esc(t.note || catLabel(t))}</div><div class="tx-sub">${esc(catLabel(t))} · ${d}</div></div>
    <div class="tx-amt">${money(t.amount)}</div>
  </li>`;
}

function renderDashboard() {
  const list = monthTx();
  const total = list.reduce((s, t) => s + t.amount, 0);
  $('#monthTotal').textContent = money(total);

  // budget
  const box = $('#budgetBox');
  const catTotal = catBudgetTotal(monthKey(viewMonth));
  const budget = state.budget > 0 ? state.budget : catTotal;
  if (budget > 0) {
    box.hidden = false;
    const pct = Math.min(100, (total / budget) * 100);
    const fill = $('#budgetFill');
    fill.style.width = pct + '%';
    fill.classList.toggle('over', total > budget);
    const left = budget - total;
    const what = state.budget > 0 ? 'budget' : 'category budgets';
    $('#budgetText').textContent = left >= 0
      ? `${money(left)} left of ${money(budget)} ${what}`
      : `${money(-left)} over your ${money(budget)} ${what}`;
  } else {
    box.hidden = false;
    $('#budgetFill').style.width = '0';
    $('#budgetText').textContent = 'Set a monthly budget in Categories ›';
  }

  // stats
  const today = todayISO();
  $('#todayTotal').textContent = money(state.transactions.filter((t) => t.date === today).reduce((s, t) => s + t.amount, 0), true);
  const isCurrent = monthKey(viewMonth) === monthKey(new Date());
  const days = isCurrent ? new Date().getDate()
    : new Date(viewMonth.getFullYear(), viewMonth.getMonth() + 1, 0).getDate();
  $('#dailyAvg').textContent = money(total / days, true);
  $('#txCount').textContent = list.length;

  // last 7 days
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = isoDate(d);
    week.push({ key, label: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
      sum: state.transactions.filter((t) => t.date === key).reduce((s, t) => s + t.amount, 0) });
  }
  const max = Math.max(...week.map((w) => w.sum), 1);
  $('#weekChart').innerHTML = week.map((w) => `
    <div class="wk-col ${w.key === today ? 'today' : ''}" title="${w.key}: ${money(w.sum)}">
      <div class="wk-val">${w.sum ? money(w.sum, true) : ''}</div>
      <div class="wk-bar" style="height:${(w.sum / max) * 100}px"></div>
      <div class="wk-day">${w.label}</div>
    </div>`).join('');

  // categories
  const byCat = {};
  list.forEach((t) => { byCat[t.category] = (byCat[t.category] || 0) + t.amount; });
  const mk = monthKey(viewMonth);
  const rows = Object.entries(byCat).map(([id, sum]) => ({ c: catById(id), sum, budget: catBudget(id, mk) }))
    .sort((a, b) => b.sum - a.sum);
  // Budgeted categories with no spending yet still get a row in the breakdown.
  const unspent = state.categories.filter((c) => !byCat[c.id] && catBudget(c.id, mk) > 0)
    .map((c) => ({ c, sum: 0, budget: catBudget(c.id, mk) }));
  const donut = $('#donut');
  const R = 15.9155; // circumference = 100
  let offset = 0;
  donut.innerHTML = `<circle cx="21" cy="21" r="${R}" fill="none" stroke="var(--line)" stroke-width="6"/>` +
    rows.map((r) => {
      const pct = (r.sum / total) * 100;
      const seg = `<circle cx="21" cy="21" r="${R}" fill="none" stroke="${r.c.color}" stroke-width="6"
        stroke-dasharray="${Math.max(pct - 0.6, 0.1)} ${100 - Math.max(pct - 0.6, 0.1)}" stroke-dashoffset="${-offset}"/>`;
      offset += pct;
      return seg;
    }).join('');
  $('#donutTop').textContent = rows.length ? `${rows[0].c.emoji} ${rows[0].c.name}` : 'No data';
  const allRows = rows.concat(unspent);
  $('#catBreakdown').innerHTML = allRows.length ? allRows.map((r) => {
    const pct = total ? Math.round((r.sum / total) * 100) : 0;
    const level = budgetLevel(r.sum, r.budget);
    const width = r.budget ? Math.min(100, (r.sum / r.budget) * 100) : pct;
    const barColor = level === 'over' ? 'var(--danger)' : level === 'warn' ? 'var(--warn)' : r.c.color;
    const sub = r.budget
      ? `<div class="cb-sub ${level}">${r.sum > r.budget ? money(r.sum - r.budget) + ' over' : money(r.budget - r.sum) + ' left'}</div>`
      : '';
    const catTx = list.filter((t) => t.category === r.c.id);
    const canOpen = catTx.some((t) => t.sub);
    const open = canOpen && expandedCat === r.c.id;
    let subRows = '';
    if (open) {
      const bySub = {};
      catTx.forEach((t) => { const k = subOf(t.category, t.sub) ? t.sub : ''; bySub[k] = (bySub[k] || 0) + t.amount; });
      subRows = Object.entries(bySub).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
        const x = subOf(r.c.id, k);
        return `<li class="sub-row"><span></span><div><div class="cb-name">${x ? esc(x.name) : '<span class="muted">No subcategory</span>'}</div>
          <div class="cb-track"><div style="width:${Math.round((v / r.sum) * 100)}%;background:${r.c.color}99"></div></div></div>
          <div class="cb-amt">${money(v)}<small>${Math.round((v / r.sum) * 100)}%</small></div></li>`;
      }).join('');
    }
    return `<li class="${canOpen ? 'can-open' : ''}" ${canOpen ? `data-expand="${r.c.id}"` : ''}>${catDot(r.c)}
      <div><div class="cb-name">${esc(r.c.name)}${canOpen ? `<span class="chev">${open ? '▾' : '▸'}</span>` : ''}</div><div class="cb-track"><div style="width:${width}%;background:${barColor}"></div></div>${sub}</div>
      <div class="cb-amt">${money(r.sum)}<small>${r.budget ? 'of ' + money(r.budget) : pct + '%'}</small></div></li>${subRows}`;
  }).join('') : '<li class="empty" style="display:block">No expenses this month yet</li>';

  // backup reminder: data lives only on this phone
  const sinceBackup = state.lastBackupAt ? Math.floor((Date.now() - state.lastBackupAt) / 864e5) : null;
  const nudge = state.transactions.length >= 5 && (sinceBackup === null || sinceBackup >= 30);
  $('#backupNudge').hidden = !nudge;
  if (nudge) $('#backupNudgeText').textContent = sinceBackup === null ? 'You haven\'t backed up yet' : `Last backup ${sinceBackup} days ago`;

  // recent
  const recent = sortTx(list).slice(0, 5);
  $('#recentList').innerHTML = recent.length ? recent.map(txItem).join('')
    : '<li class="empty">Tap + to add your first expense</li>';

  const st = budgetStatus();
  $('#heroCard').classList.toggle('over', st.overallOver);
  renderBudgetAlert(st);
  renderTicker(st);
  renderTrends();
  renderPayees();
  renderGold();
}

/* ---------- Gold rate ---------- */
// Daily gold (XAU) price from the free fawazahmed0 currency-api, served via jsDelivr.
// Each day is a separate, permanent file, so "today" and "the day before" are both real data.
// Download only, and only when the user taps "Fetch rate": a plain GET with no cookies and no
// referrer. Nothing is ever sent back.
const GOLD_KEY = 'spendly.gold.v1';
const TROY_OUNCE_G = 31.1034768;
const goldUrls = (date) => [
  `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/xau.min.json`,
  `https://${date}.currency-api.pages.dev/v1/currencies/xau.min.json`, // the project's backup host
];
let gold = null;      // { fetchedAt, cur, days: [{ date, perOz }] } newest first
let goldStatus = '';  // '', 'loading' or 'error'
try { gold = JSON.parse(localStorage.getItem(GOLD_KEY) || 'null'); } catch (e) { gold = null; }

async function fetchGoldDay(date) {
  for (const url of goldUrls(date)) {
    try {
      const r = await fetch(url, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer', mode: 'cors' });
      if (r.ok) return await r.json();
      if (r.status === 404) return null; // that day isn't published (yet)
    } catch (e) { /* try the backup host */ }
  }
  return null;
}

// Runs only from the "Fetch rate" button.
async function loadGold() {
  if (!state.showGold || goldStatus === 'loading') return;
  const cur = state.currency.toLowerCase();
  goldStatus = 'loading'; renderGold();
  const days = [];
  // The newest file may still be yesterday's (it is published once a day), so walk back.
  for (let i = 0; i < 8 && days.length < 2; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const j = await fetchGoldDay(isoDate(d));
    const v = j && j.xau && Number(j.xau[cur]);
    if (v > 0 && /^\d{4}-\d{2}-\d{2}$/.test(j.date) && !days.some((x) => x.date === j.date)) days.push({ date: j.date, perOz: v });
  }
  if (days.length) {
    gold = { fetchedAt: Date.now(), cur, days };
    try { localStorage.setItem(GOLD_KEY, JSON.stringify(gold)); } catch (e) { /* keep in memory only */ }
    goldStatus = '';
    if (state.goldLog.length && !state.goldCal && calibrateGold() === 'ok') save();
  } else goldStatus = 'error';
  renderDashboard();
}

/*
 * City (e.g. Hyderabad) board rate for a date:
 *  1. the rate the user entered for that date (exact, no internet involved), else
 *  2. the international price for that date (or the latest earlier one) times a factor:
 *     learned from the user's latest entry ("calibrated"), or 6% import duty + 3% GST until then.
 */
const DEFAULT_GOLD_FACTOR = 1.06 * 1.03;
const inINR = () => state.currency === 'INR';
function spotOn(date) {
  if (!gold || gold.cur !== state.currency.toLowerCase()) return null;
  const d = gold.days.find((x) => x.date <= date); // days are newest first
  return d ? { date: d.date, g24: d.perOz / TROY_OUNCE_G } : null;
}
function goldOn(date) {
  const e = inINR() && state.goldLog.find((x) => x.date === date);
  if (e) return { date, k24: e.k24 || (e.k22 * 24) / 22, k22: e.k22, src: 'entered' };
  const sp = spotOn(date);
  if (!sp) return null;
  const f = !inINR() ? 1 : state.goldCal ? state.goldCal.factor : DEFAULT_GOLD_FACTOR;
  const k24 = sp.g24 * f;
  return { date, k24, k22: (k24 * 22) / 24, src: !inINR() ? 'international' : state.goldCal ? 'calibrated' : 'estimate', from: sp.date };
}
// Learn the city factor from the newest entry that has an international price to compare with.
function calibrateGold() {
  if (!inINR()) return 'skip';
  const entries = state.goldLog.slice().sort((a, b) => b.date.localeCompare(a.date));
  for (const e of entries) {
    const sp = spotOn(e.date);
    if (!sp) continue;
    const factor = (e.k24 || (e.k22 * 24) / 22) / sp.g24;
    if (factor < 0.9 || factor > 1.4) continue; // far from the international price: probably a typo
    state.goldCal = { factor, date: e.date };
    return 'ok';
  }
  return state.goldLog.length && gold ? 'outlier' : 'no-price';
}

function goldSummary() {
  if (!state.showGold) return null;
  const t = goldOn(todayISO()), y = goldOn(isoDate(new Date(Date.now() - 864e5)));
  if (!t) return null;
  return { t, y, diff: y ? t.k22 - y.k22 : 0, pct: y ? ((t.k22 - y.k22) / y.k22) * 100 : 0 };
}

function renderGold() {
  const card = $('#goldCard');
  card.hidden = !state.showGold;
  if (!state.showGold) return;
  const city = inINR() ? state.goldCity : '';
  $('#goldTitle').textContent = city ? `🪙 Gold rate · ${city}` : '🪙 Gold rate';
  $('#goldEnterBtn').hidden = !inINR();
  const btn = $('#goldRefresh');
  btn.disabled = goldStatus === 'loading';
  btn.textContent = goldStatus === 'loading' ? 'Fetching…' : '↻ Fetch rate';
  const g = goldSummary();
  const fetched = gold && gold.cur === state.currency.toLowerCase()
    ? `${goldStatus === 'error' ? '⚠️ Couldn\'t fetch a newer international rate. ' : ''}International price fetched ${new Date(gold.fetchedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : '';
  if (!g) {
    $('#goldBody').innerHTML = `<p class="muted small">${goldStatus === 'loading' ? 'Fetching the gold rate…'
      : goldStatus === 'error' ? 'Couldn\'t fetch the gold rate. Check your internet connection and try again.'
      : inINR() ? `Tap <b>✎ Enter rate</b> to type today's ${esc(city)} rate from your jeweller, or <b>↻ Fetch rate</b> for an estimate.`
      : 'Tap <b>↻ Fetch rate</b> to download today\'s and yesterday\'s gold rate.'}</p>`;
    return;
  }
  const r = (v) => money(Math.round(v));
  const tag = (x) => x.src === 'entered' ? '<em class="tag ok">entered</em>' : x.src === 'international' ? '' : '<em class="tag">approx.</em>';
  const based = (x) => x.from && x.from !== x.date ? ` · ${fmtDay(x.from)} price` : '';
  const row = (label, x) => `<span class="gl">${label}<small>${fmtDay(x.date)}${based(x)} ${tag(x)}</small></span>
    <span>${r(x.k24)}</span><span>${r(x.k22)}</span><span>${r(x.k22 * 10)}</span>`;
  const sameBase = g.y && g.t.src !== 'entered' && g.y.src !== 'entered' && g.t.from === g.y.from;
  const change = !g.y ? '' : sameBase
    ? `<div class="gold-change">● Today's international price isn't out yet, so today uses ${fmtDay(g.t.from)}'s price.</div>`
    : Math.abs(g.diff) < 0.5 ? '<div class="gold-change">● About the same as yesterday</div>'
    : `<div class="gold-change ${g.diff > 0 ? 'up' : 'down'}">${g.diff > 0 ? '▲' : '▼'} ${r(Math.abs(g.diff))} per gram for 22K (${Math.abs(g.pct).toFixed(2)}%) vs yesterday</div>`;
  const how = !inINR() ? `International gold price converted to ${esc(state.currency)}, published once a day.`
    : state.goldCal
      ? `<b>approx.</b> = international price matched to the ${esc(city)} rate you entered on ${fmtDay(state.goldCal.date)}. Enter the board rate on any day for an exact figure.`
      : `<b>approx.</b> = international price + 6% import duty + 3% GST. Enter today's rate from your jeweller once and Spendly will match ${esc(city)}'s rates from then on.`;
  $('#goldBody').innerHTML = `
    <div class="gold-grid">
      <span></span><span class="gh">24K / g</span><span class="gh">22K / g</span><span class="gh">22K / 10 g</span>
      ${row('Today', g.t)}
      ${g.y ? row('Yesterday', g.y) : ''}
    </div>
    ${change}
    <p class="muted small">${how}</p>
    ${fetched ? `<p class="muted small">${fetched}</p>` : ''}`;
}

/* Entering a city rate: stays on the phone, no internet involved. */
$('#goldEnterBtn').onclick = () => {
  const f = $('#goldForm');
  f.hidden = !f.hidden;
  if (!f.hidden) {
    $('#goldDate').value = todayISO(); $('#goldDate').max = todayISO();
    const e = state.goldLog.find((x) => x.date === todayISO());
    $('#gold22').value = e ? e.k22 : ''; $('#gold24').value = e && e.k24 ? e.k24 : '';
    $('#goldCityLabel').textContent = state.goldCity;
    $('#gold22').focus();
  }
};
$('#goldCancel').onclick = () => { $('#goldForm').hidden = true; };
$('#goldForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const date = $('#goldDate').value;
  const k22 = Math.round(parseFloat($('#gold22').value) * 100) / 100;
  const k24 = Math.round(parseFloat($('#gold24').value) * 100) / 100;
  if (!date || !(k22 > 0)) { toast('Enter the 22K rate per gram'); return; }
  if (k22 > 100000) { toast('Enter the rate per gram, not per 10 g'); return; }
  if (k24 > 0 && k24 < k22) { toast('The 24K rate should be higher than 22K'); return; }
  // Sanity check against the international price for that day, to catch typos.
  const sp = spotOn(date);
  if (sp) {
    const expect22 = (sp.g24 * (state.goldCal ? state.goldCal.factor : DEFAULT_GOLD_FACTOR) * 22) / 24;
    if (Math.abs(k22 - expect22) / expect22 > 0.25 &&
        !confirm(`₹${Math.round(k22).toLocaleString('en-IN')} looks far from the expected 22K rate (about ₹${Math.round(expect22).toLocaleString('en-IN')} per gram). Save anyway?`)) return;
  }
  state.goldLog = state.goldLog.filter((x) => x.date !== date).concat({ date, k22, ...(k24 > 0 ? { k24 } : {}) })
    .sort((a, b) => a.date.localeCompare(b.date)).slice(-400);
  const cal = calibrateGold();
  save(); $('#goldForm').hidden = true; renderAll();
  toast(cal === 'ok' ? `Saved. Estimates now match ${state.goldCity}.`
    : cal === 'outlier' ? 'Saved, but it\'s far from the international price, so it isn\'t used for estimates.'
    : 'Saved. Tap Fetch rate once to use it for estimates on other days.');
});
$('#goldRefresh').onclick = () => loadGold();

/* ---------- Budget alerts & scrolling messages ---------- */
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const sumOf = (l) => l.reduce((s, t) => s + t.amount, 0);
const daysIn = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
// Expenses in a month, optionally only up to a day of the month (for "at this point last month").
const txIn = (mk, uptoDay) => state.transactions.filter((t) => t.date.startsWith(mk) && (!uptoDay || +t.date.slice(8) <= uptoDay));
const monthShort = (d) => d.toLocaleDateString(undefined, { month: 'short' });

function budgetStatus() {
  const mk = monthKey(viewMonth);
  const total = sumOf(monthTx());
  const overallBudget = state.budget > 0 ? state.budget : catBudgetTotal(mk);
  const cats = state.categories.map((c) => ({ c, budget: catBudget(c.id, mk), spent: spentIn(c.id, mk) })).filter((x) => x.budget > 0);
  return {
    mk, total, overallBudget,
    current: mk === monthKey(new Date()),
    overallOver: overallBudget > 0 && total > overallBudget,
    over: cats.filter((x) => x.spent > x.budget).sort((a, b) => (b.spent - b.budget) - (a.spent - a.budget)),
    near: cats.filter((x) => x.spent <= x.budget && x.spent >= x.budget * 0.8).sort((a, b) => (a.budget - a.spent) - (b.budget - b.spent)),
    any: overallBudget > 0,
  };
}

function renderBudgetAlert(st) {
  const el = $('#budgetAlert');
  const overs = [];
  if (st.overallOver && state.budget > 0) overs.push(`Monthly budget by ${money(st.total - st.overallBudget)}`);
  st.over.forEach((x) => overs.push(`${x.c.name} by ${money(x.spent - x.budget)}`));
  let html = '', level = 'ok';
  if (overs.length) {
    html += `<div class="ab-line over">⚠️ ${st.current ? 'Over budget' : 'Was over budget'}: ${esc(overs.join(' · '))}</div>`;
    level = 'over';
  }
  if (st.current && st.near.length) {
    html += `<div class="ab-line warn">${esc(st.near.map((x) => `${x.c.name}: only ${money(x.budget - x.spent)} left`).join(' · '))}</div>`;
    if (level === 'ok') level = 'warn';
  }
  if (!html && st.current && st.any) html = '<div class="ab-line ok">✅ All budgets on track</div>';
  el.hidden = !html;
  el.className = 'alert-banner ' + level;
  el.innerHTML = html;
}

function topPayees(list) {
  const map = {};
  for (const t of list) {
    const name = (t.note || '').trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const p = map[k] || (map[k] = { name, count: 0, total: 0, cats: {}, last: '' });
    p.count++; p.total += t.amount; p.cats[t.category] = (p.cats[t.category] || 0) + 1;
    if (t.date >= p.last) { p.last = t.date; p.name = name; }
  }
  return Object.values(map).map((p) => ({ ...p, cat: Object.entries(p.cats).sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.total - a.total);
}

function tickerMessages(st) {
  const msgs = [];
  const now = new Date();
  const list = monthTx();
  st.over.forEach((x) => msgs.push({ level: 'over', go: 'budgets', text: `⚠️ ${x.c.emoji} ${x.c.name}: ${money(x.spent - x.budget)} over budget` }));
  if (st.current) st.near.forEach((x) => msgs.push({ level: 'warn', go: 'budgets', text: `${x.c.emoji} ${x.c.name}: ${Math.round((x.spent / x.budget) * 100)}% of budget used` }));
  // Compared with last month (up to the same day when this is the current month).
  const prevMk = monthKey(addMonths(viewMonth, -1));
  const day = st.current ? now.getDate() : 0;
  const prevList = txIn(prevMk, day);
  const prevTotal = sumOf(prevList);
  const when = st.current ? ' at this point' : '';
  if (prevTotal > 0 && st.total > 0 && Math.abs(st.total - prevTotal) >= 1) {
    const diff = st.total - prevTotal;
    msgs.push(diff > 0
      ? { text: `📈 ${money(diff)} more than last month${when}` }
      : { level: 'good', text: `📉 ${money(-diff)} less than last month${when}` });
  }
  if (st.current && st.overallBudget > 0 && st.total < st.overallBudget) {
    const daysLeft = daysIn(now) - now.getDate() + 1;
    msgs.push({ go: 'budgets', text: `💡 Safe to spend: ${money((st.overallBudget - st.total) / daysLeft)} a day for the next ${daysLeft} day${daysLeft === 1 ? '' : 's'}` });
  }
  // The biggest payee you've paid more than once (a single big purchase isn't a habit).
  const top = topPayees(list).find((x) => x.count >= 2);
  if (top) msgs.push({ go: 'payees', text: `🏪 ${top.name}: ${top.count} times, ${money(top.total)} this month` });
  const big = list.slice().sort((a, b) => b.amount - a.amount)[0];
  if (big) msgs.push({ go: 'tx:' + big.id, text: `💸 Biggest expense: ${money(big.amount)} ${big.note || catLabel(big)} on ${fmtDay(big.date)}` });
  if (prevTotal > 0) {
    const better = state.categories.map((c) => ({ c, prev: sumOf(prevList.filter((t) => t.category === c.id)), cur: spentIn(c.id, st.mk) }))
      .filter((x) => x.prev >= 300 && x.cur < x.prev * 0.75)
      .sort((a, b) => a.cur / a.prev - b.cur / b.prev)[0];
    if (better) {
      msgs.push({ level: 'good', text: better.cur === 0
        ? `🎉 Nothing spent on ${better.c.name} yet${st.current ? ' this month' : ''} (${money(better.prev)} last month${st.current ? ' by now' : ''})`
        : `🎉 ${better.c.name} is ${Math.round((1 - better.cur / better.prev) * 100)}% lower than last month${st.current ? ' so far' : ''}` });
    }
  }
  const g = goldSummary();
  if (g) {
    const where = inINR() ? ` in ${state.goldCity}` : '';
    const moved = g.y && Math.abs(g.diff) >= 1 ? ` (${g.diff > 0 ? '▲' : '▼'} ${money(Math.round(Math.abs(g.diff)))} vs yesterday)` : '';
    msgs.push({ go: 'gold', text: `🪙 Gold${where}: 22K ${money(Math.round(g.t.k22))}/g · 24K ${money(Math.round(g.t.k24))}/g${moved}` });
  }
  const since = state.lastBackupAt ? Math.floor((Date.now() - state.lastBackupAt) / 864e5) : null;
  if (state.transactions.length >= 5 && (since === null || since >= 30)) {
    msgs.push({ go: 'backup', text: since === null ? '💾 No backup yet. Tap to back up' : `💾 Last backup ${since} days ago. Tap to back up` });
  }
  return msgs;
}

let tickerMsgs = [];
let tickerTimer = null;
const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
function renderTicker(st) {
  const el = $('#ticker'), track = $('#tickerTrack');
  clearInterval(tickerTimer);
  tickerMsgs = tickerMessages(st);
  el.hidden = !tickerMsgs.length;
  if (!tickerMsgs.length) { track.innerHTML = ''; return; }
  const item = (m, i) => `<button type="button" class="tick ${m.level || ''}" data-tick="${i}">${esc(m.text)}</button>`;
  if (reduceMotion() || tickerMsgs.length === 1) {
    // No scrolling: show one message at a time.
    el.classList.add('static');
    let i = 0;
    const show = () => { const k = i++ % tickerMsgs.length; track.innerHTML = item(tickerMsgs[k], k); };
    show();
    if (tickerMsgs.length > 1) tickerTimer = setInterval(show, 4000);
  } else {
    el.classList.remove('static');
    const once = tickerMsgs.map(item).join('<span class="tick-sep">•</span>') + '<span class="tick-sep">•</span>';
    track.innerHTML = once + once; // two copies so the loop is seamless
    track.style.animationDuration = Math.max(14, tickerMsgs.reduce((n, m) => n + m.text.length, 0) * 0.2) + 's';
  }
}
function showBudgets() {
  goto('settings');
  // Scroll so the card sits just below the sticky header.
  setTimeout(() => window.scrollTo({ top: $('#catBudgetCard').getBoundingClientRect().top + window.scrollY - 72, behavior: 'smooth' }), 50);
}
$('#budgetAlert').onclick = showBudgets;
$('#ticker').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tick]');
  const m = b && tickerMsgs[+b.dataset.tick];
  if (!m || !m.go) return;
  if (m.go === 'budgets') showBudgets();
  else if (m.go === 'payees') { payeeRange = 'month'; setDash('payees'); }
  else if (m.go === 'backup') backup();
  else if (m.go === 'gold') $('#goldCard').scrollIntoView({ behavior: 'smooth', block: 'center' });
  else if (m.go.startsWith('tx:')) openSheet(state.transactions.find((t) => t.id === m.go.slice(3)));
});

/* ---------- Dashboards: Overview | Trends | Payees ---------- */
let dashView = 'overview';
let trendCat = 'all';
let payeeRange = 'month';
function setDash(v) {
  dashView = v;
  ['overview', 'trends', 'payees'].forEach((d) => { $('#dash-' + d).hidden = d !== v; });
  document.querySelectorAll('#dashSwitch [data-dash]').forEach((b) => b.classList.toggle('active', b.dataset.dash === v));
  renderTrends(); renderPayees();
  window.scrollTo({ top: 0 });
}
$('#dashSwitch').addEventListener('click', (e) => { const b = e.target.closest('[data-dash]'); if (b) setDash(b.dataset.dash); });

function renderTrends() {
  if (dashView !== 'trends') return;
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = addMonths(viewMonth, -i);
    const mk = monthKey(d);
    months.push({ d, mk, total: sumOf(txIn(mk).filter((t) => trendCat === 'all' || t.category === trendCat)) });
  }
  const inWindow = months.flatMap((m) => txIn(m.mk));
  const usedCats = state.categories.filter((c) => inWindow.some((t) => t.category === c.id));
  if (trendCat !== 'all' && !usedCats.some((c) => c.id === trendCat)) trendCat = 'all';
  $('#trendChips').innerHTML = [{ id: 'all', name: 'All', emoji: '' }, ...usedCats]
    .map((c) => `<button class="chip small ${trendCat === c.id ? 'active' : ''}" data-trend-cat="${c.id}">${esc(c.emoji)} ${esc(c.name)}</button>`).join('');
  const c = trendCat === 'all' ? null : catById(trendCat);
  $('#trendTitle').textContent = c ? `${c.emoji} ${c.name}, last 6 months` : 'Last 6 months';
  const nowMk = monthKey(new Date());
  // Average over complete months that have data (the current month is still running).
  const firstIdx = months.findIndex((m) => txIn(m.mk).length);
  const full = firstIdx < 0 ? [] : months.slice(firstIdx).filter((m) => m.mk !== nowMk);
  const avg = full.length ? sumOf(full.map((m) => ({ amount: m.total }))) / full.length : 0;
  $('#trendAvg').textContent = avg ? `avg ${money(avg, true)}/month` : '';
  const max = Math.max(...months.map((m) => m.total), 1);
  $('#trendChart').innerHTML = months.map((m) => `
    <button type="button" class="mc-col ${m.mk === monthKey(viewMonth) ? 'sel' : ''}" data-month="${m.mk}" title="${m.mk}: ${money(m.total)}">
      <span class="mc-val">${m.total ? money(m.total, true) : ''}</span>
      <span class="mc-bar" style="height:${Math.round((m.total / max) * 130)}px;${c ? `background:${c.color}` : ''}"></span>
      <span class="mc-label">${monthShort(m.d)}${m.mk === nowMk ? '<small>so far</small>' : ''}</span>
    </button>`).join('');
  // Average per category over the same complete months.
  const rows = state.categories.map((cat) => {
    const per = full.map((m) => sumOf(txIn(m.mk).filter((t) => t.category === cat.id)));
    const a = per.length ? per.reduce((x, y) => x + y, 0) / per.length : 0;
    return { cat, avg: a, cur: spentIn(cat.id, monthKey(viewMonth)) };
  }).filter((r) => r.avg > 0 || r.cur > 0).sort((a, b) => b.avg - a.avg);
  $('#avgNote').textContent = full.length
    ? `Based on ${full.length} full month${full.length === 1 ? '' : 's'} (${monthShort(full[0].d)}–${monthShort(full[full.length - 1].d)}). Compared with ${viewMonth.toLocaleDateString(undefined, { month: 'long' })}${monthKey(viewMonth) === nowMk ? ' so far' : ''}.`
    : 'Not enough history yet: averages appear once a full month has passed.';
  $('#avgList').innerHTML = rows.map((r) => {
    const trend = !r.avg ? '' : r.cur > r.avg * 1.15 ? '<span class="up">▲</span>' : r.cur < r.avg * 0.85 ? '<span class="down">▼</span>' : '<span class="flat">●</span>';
    return `<li data-trend-cat="${r.cat.id}">${catDot(r.cat)}<span class="name">${esc(r.cat.name)}</span>
      <span class="avg-val">${r.avg ? money(Math.round(r.avg)) : '–'}<small>avg</small></span>
      <span class="avg-val">${money(Math.round(r.cur))} ${trend}<small>this month</small></span></li>`;
  }).join('') || '<li class="empty">No expenses in the last 6 months</li>';
}
$('#trendChips').addEventListener('click', (e) => { const b = e.target.closest('[data-trend-cat]'); if (b) { trendCat = b.dataset.trendCat; renderTrends(); } });
$('#avgList').addEventListener('click', (e) => {
  const li = e.target.closest('[data-trend-cat]');
  if (li) { trendCat = li.dataset.trendCat; renderTrends(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});
$('#trendChart').addEventListener('click', (e) => {
  const b = e.target.closest('[data-month]');
  if (!b) return;
  const [y, m] = b.dataset.month.split('-').map(Number);
  viewMonth = new Date(y, m - 1, 1);
  setDash('overview');
  renderAll();
});

function renderPayees() {
  if (dashView !== 'payees') return;
  const year = String(viewMonth.getFullYear());
  const list = payeeRange === 'month' ? monthTx() : state.transactions.filter((t) => t.date.startsWith(year));
  const all = topPayees(list);
  const total = sumOf(list);
  document.querySelectorAll('#payeeRange [data-range]').forEach((b) => b.classList.toggle('active', b.dataset.range === payeeRange));
  $('#payeeTitle').textContent = payeeRange === 'month'
    ? `Top payees · ${viewMonth.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` : `Top payees · ${year}`;
  const top3 = all.slice(0, 3).reduce((x, p) => x + p.total, 0);
  $('#payeeSummary').textContent = all.length
    ? `${all.length} payee${all.length === 1 ? '' : 's'} · top ${Math.min(3, all.length)} = ${total ? Math.round((top3 / total) * 100) : 0}% of spending` : '';
  const max = all.length ? all[0].total : 1;
  $('#payeeList').innerHTML = all.slice(0, 10).map((p, i) => `
    <li data-payee="${esc(p.name)}">
      <span class="rank">${i + 1}</span>${catDot(catById(p.cat))}
      <div class="payee-main"><div class="tx-title">${esc(p.name)}</div>
        <div class="tx-sub">${p.count}× · avg ${money(Math.round(p.total / p.count))}</div>
        <div class="cb-track"><div style="width:${Math.round((p.total / max) * 100)}%;background:${catById(p.cat).color}"></div></div></div>
      <div class="tx-amt">${money(p.total)}</div>
    </li>`).join('') || '<li class="empty">No expenses with a payee or note in this period</li>';
}
$('#payeeRange').addEventListener('click', (e) => { const b = e.target.closest('[data-range]'); if (b) { payeeRange = b.dataset.range; renderPayees(); } });
$('#payeeList').addEventListener('click', (e) => {
  const li = e.target.closest('[data-payee]');
  if (!li) return;
  searchText = li.dataset.payee; filterCat = 'all'; filterSub = 'all';
  $('#search').value = searchText;
  goto('transactions');
  renderTransactions();
});

function renderTransactions() {
  $('#filterChips').innerHTML = [{ id: 'all', name: 'All', emoji: '' }, ...state.categories]
    .map((c) => `<button class="chip ${filterCat === c.id ? 'active' : ''}" data-cat="${c.id}">${esc(c.emoji)} ${esc(c.name)}</button>`).join('');

  const subs = filterCat === 'all' ? [] : (catById(filterCat).subs || []);
  if (filterSub !== 'none' && !subs.some((x) => x.id === filterSub)) filterSub = 'all';
  $('#subChips').hidden = !subs.length;
  $('#subChips').innerHTML = subs.length ? [{ id: 'all', name: 'All ' + catById(filterCat).name }, ...subs, { id: 'none', name: 'No subcategory' }]
    .map((x) => `<button class="chip small ${filterSub === x.id ? 'active' : ''}" data-sub="${x.id}">${esc(x.name)}</button>`).join('') : '';

  const q = searchText.trim().toLowerCase();
  const list = sortTx(monthTx()).filter((t) =>
    (filterCat === 'all' || t.category === filterCat) &&
    (filterSub === 'all' || (filterSub === 'none' ? !subOf(t.category, t.sub) : t.sub === filterSub)) &&
    (!q || (t.note || '').toLowerCase().includes(q) || catLabel(t).toLowerCase().includes(q)));

  if (!list.length) {
    $('#txGroups').innerHTML = '<div class="card empty">No transactions found for this month</div>';
    return;
  }
  const groups = {};
  list.forEach((t) => { (groups[t.date] = groups[t.date] || []).push(t); });
  $('#txGroups').innerHTML = Object.entries(groups).map(([date, items]) => {
    const d = parseISO(date);
    const label = date === todayISO() ? 'Today'
      : d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
    const sum = items.reduce((s, t) => s + t.amount, 0);
    return `<div class="day-head"><span>${label}</span><span>${money(sum)}</span></div>
      <div class="card"><ul class="tx-list">${items.map(txItem).join('')}</ul></div>`;
  }).join('');
}

function renderSettings() {
  $('#budgetInput').value = state.budget || '';
  $('#currencySelect').innerHTML = CURRENCIES.map((c) => `<option ${c === state.currency ? 'selected' : ''}>${c}</option>`).join('');
  $('#lastImport').textContent = state.lastImportAt
    ? 'Last inbox import: ' + new Date(state.lastImportAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : '';
  $('#showGold').checked = state.showGold;
  $('#goldCityInput').value = state.goldCity;
  $('#goldCalNote').textContent = state.goldCal
    ? `Estimates are matched to your ${state.goldCity} entry from ${fmtDay(state.goldCal.date)} (${state.goldLog.length} rate${state.goldLog.length === 1 ? '' : 's'} entered).`
    : state.goldLog.length ? `${state.goldLog.length} rate${state.goldLog.length === 1 ? '' : 's'} entered. Fetch the international rate once to use them for estimates.`
    : 'No rates entered yet.';
  $('#appVersion').textContent = `Spendly version ${APP_VERSION}`;
  $('#lastBackup').textContent = state.lastBackupAt
    ? 'Last backup: ' + new Date(state.lastBackupAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
    : 'Last backup: never';
  const mk = monthKey(viewMonth);
  $('#catBudgetMonth').textContent = viewMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('#catBudgetList').innerHTML = state.categories.map((c) => {
    const b = catBudget(c.id, mk);
    return `<li>${catDot(c)}<label class="name" for="cb-${c.id}">${esc(c.name)}</label>
      <input type="number" inputmode="decimal" min="0" step="any" id="cb-${c.id}" data-cat-budget="${c.id}" value="${b || ''}" placeholder="No limit"></li>`;
  }).join('');
  $('#catManage').innerHTML = state.categories.map((c) => {
    const count = state.transactions.filter((t) => t.category === c.id).length;
    const open = managedCat === c.id;
    const n = c.subs.length;
    return `<li class="cat-row">${catDot(c)}<span class="name">${esc(c.name)} <span class="muted">· ${count}</span>
        <button type="button" class="link sub-toggle" data-manage="${c.id}">${open ? '▾' : '▸'} ${n} subcategor${n === 1 ? 'y' : 'ies'}</button></span>
      <button data-del-cat="${c.id}" aria-label="Delete ${esc(c.name)}">✕</button></li>
      ${open ? `<li class="sub-manage">
        <div class="sub-chips">${c.subs.map((x) => `<span class="chip small">${esc(x.name)}<button type="button" data-del-sub="${c.id}|${x.id}" aria-label="Remove ${esc(x.name)}">✕</button></span>`).join('') || '<span class="muted">No subcategories yet</span>'}</div>
        <div class="field-row"><input type="text" maxlength="30" placeholder="New subcategory for ${esc(c.name)}" data-sub-input="${c.id}">
          <button type="button" class="btn" data-add-sub="${c.id}">Add</button></div>
      </li>` : ''}`;
  }).join('');
}

function renderAll() {
  $('#monthLabel').textContent = viewMonth.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  $('#nextMonth').disabled = monthKey(viewMonth) >= monthKey(new Date());
  $('#nextMonth').style.opacity = $('#nextMonth').disabled ? .35 : 1;
  renderDashboard();
  renderTransactions();
  renderSettings();
}

/* ---------- Navigation ---------- */
function goto(name) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === 'screen-' + name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.goto === name));
  $('#fab').style.display = name === 'settings' ? 'none' : '';
  window.scrollTo({ top: 0 });
}
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) goto(g.dataset.goto);
  const tx = e.target.closest('.tx');
  if (tx) openSheet(state.transactions.find((t) => t.id === tx.dataset.id));
});
$('#prevMonth').onclick = () => { viewMonth.setMonth(viewMonth.getMonth() - 1); renderAll(); };
$('#nextMonth').onclick = () => { viewMonth.setMonth(viewMonth.getMonth() + 1); renderAll(); };

/* ---------- Add / edit sheet ---------- */
let pickedCat = null;
let pickedSub = '';
function renderPicker() {
  $('#catPicker').innerHTML = state.categories.map((c) =>
    `<button type="button" class="cat-opt ${pickedCat === c.id ? 'active' : ''}" data-pick="${c.id}">${catDot(c)}<span>${esc(c.name)}</span></button>`).join('');
  renderSubPicker();
  renderCatHint();
}
function renderSubPicker() {
  const c = pickedCat ? catById(pickedCat) : null;
  if (!c) { $('#subPicker').innerHTML = ''; return; }
  if (!subOf(pickedCat, pickedSub)) pickedSub = '';
  $('#subPicker').innerHTML = `<span class="sub-label">${esc(c.name)} ›</span>` +
    (c.subs || []).map((x) => `<button type="button" class="chip small ${pickedSub === x.id ? 'active' : ''}" data-pick-sub="${x.id}">${esc(x.name)}</button>`).join('') +
    `<button type="button" class="chip small ghost-chip" data-new-sub>＋ New</button>`;
}
// Shows how much of the picked category's budget is left in the expense's month.
function renderCatHint() {
  const hint = $('#catHint');
  const date = $('#txDate').value;
  if (!pickedCat || !date) { hint.hidden = true; return; }
  const mk = date.slice(0, 7);
  const budget = catBudget(pickedCat, mk);
  if (!budget) { hint.hidden = true; return; }
  const spent = spentIn(pickedCat, mk, $('#txId').value);
  const left = budget - spent;
  const c = catById(pickedCat);
  hint.hidden = false;
  hint.className = 'cat-hint ' + budgetLevel(spent, budget);
  const amt = parseFloat($('#txAmount').value) || 0;
  const after = left - amt;
  hint.className = 'cat-hint ' + budgetLevel(spent + amt, budget);
  let text = left >= 0
    ? `${c.name}: ${money(left)} left of ${money(budget)} this month`
    : `${c.name}: already ${money(-left)} over the ${money(budget)} budget this month`;
  if (amt > 0 && left >= 0) text += after >= 0 ? ` · ${money(after)} after this` : ` · this puts you ${money(-after)} over`;
  hint.textContent = text;
}
function openSheet(tx) {
  $('#currencySymbol').textContent = currencySymbol();
  $('#sheetTitle').textContent = tx ? 'Edit expense' : 'Add expense';
  $('#txId').value = tx ? tx.id : '';
  $('#txAmount').value = tx ? tx.amount : '';
  $('#txDate').value = tx ? tx.date : todayISO();
  $('#txDate').max = todayISO();
  $('#txNote').value = tx ? tx.note || '' : '';
  $('#deleteTx').hidden = !tx;
  pickedCat = tx ? tx.category : (state.categories[0] && state.categories[0].id);
  pickedSub = tx && tx.sub ? tx.sub : '';
  pendingSms = null;
  $('#smsBox').hidden = !!tx;
  $('#smsText').hidden = true; $('#smsText').value = '';
  $('#smsInfo').hidden = true;
  renderPicker();
  $('#sheetBackdrop').hidden = false;
  if (!tx) setTimeout(() => $('#txAmount').focus(), 50);
}
function closeSheet() { $('#sheetBackdrop').hidden = true; }

/* ---------- Bank SMS import ---------- */
let pendingSms = null;
function rememberPayee(merchant, catId, subId) {
  const k = merchant.toLowerCase();
  state.merchantMap[k] = catId;
  if (subId) state.merchantSub[k] = subId; else delete state.merchantSub[k];
}
const fmtDay = (iso) => parseISO(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function smsInfo(msg, level) {
  const el = $('#smsInfo');
  el.hidden = !msg;
  el.className = 'cat-hint ' + (level || '');
  el.textContent = msg || '';
}

// Fills the add-expense sheet from an SMS. The SMS text itself is never saved.
function applySms(text) {
  const r = SpendlySMS.parseSms(text);
  if (pendingSms) {
    // Clear values that came from a previously pasted SMS.
    $('#txAmount').value = ''; $('#txNote').value = ''; $('#txDate').value = todayISO();
    renderCatHint();
  }
  pendingSms = null;
  if (!r.ok) {
    const why = { empty: '', otp: 'That looks like an OTP message, not a payment.',
      notice: 'That looks like a request or reminder, not a completed payment.',
      'no-amount': 'Couldn\'t find an amount in that SMS. You can still fill it in by hand.' }[r.reason];
    smsInfo(why, 'warn');
    return false;
  }
  if (r.type === 'credit') {
    smsInfo(`That SMS is money received (${money(r.amount)}${r.merchant ? ' from ' + r.merchant : ''}). Spendly only tracks spending, so nothing was filled in.`, 'warn');
    return false;
  }
  const date = r.date || todayISO();
  $('#txAmount').value = r.amount;
  $('#txDate').value = date;
  $('#txNote').value = r.merchant;
  pickedCat = SpendlySMS.guessCategory(r.merchant, text, state.categories.map((c) => c.id), state.merchantMap);
  pickedSub = learnedSub(r.merchant, pickedCat);
  pendingSms = { ref: r.ref, merchant: r.merchant };
  renderPicker();
  const dup = state.transactions.find((t) => (r.ref && t.smsRef === r.ref) ||
    (t.amount === r.amount && t.date === date && (t.note || '').toLowerCase() === r.merchant.toLowerCase()));
  if (dup) {
    smsInfo(`⚠️ Looks like this is already recorded: ${money(dup.amount)} ${dup.note || catById(dup.category).name} on ${fmtDay(dup.date)}.`, 'over');
  } else {
    smsInfo(`Filled from SMS: ${money(r.amount)}${r.merchant ? ' to ' + r.merchant : ''} on ${fmtDay(date)}${r.date ? '' : ' (date not in SMS, using today)'}. Check the category and tap Save.`, 'ok');
  }
  return true;
}

function showSmsBox(text) {
  $('#smsText').hidden = false;
  if (text != null) $('#smsText').value = text;
}

$('#smsToggle').onclick = async () => {
  if (!$('#smsText').hidden && !$('#smsText').value) { $('#smsText').hidden = true; smsInfo(''); return; }
  let text = '';
  try { text = navigator.clipboard && navigator.clipboard.readText ? await navigator.clipboard.readText() : ''; } catch (e) { /* manual */ }
  showSmsBox(text || '');
  if (text && text.trim()) applySms(text); else { $('#smsText').focus(); smsInfo('Paste the bank SMS into the box above.', ''); }
};
$('#smsText').addEventListener('input', (e) => { if (e.target.value.trim()) applySms(e.target.value); else smsInfo(''); });

$('#fab').onclick = () => openSheet(null);
$('#cancelTx').onclick = closeSheet;
$('#sheetBackdrop').addEventListener('click', (e) => { if (e.target.id === 'sheetBackdrop') closeSheet(); });
$('#catPicker').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick]');
  if (b) { if (pickedCat !== b.dataset.pick) pickedSub = ''; pickedCat = b.dataset.pick; renderPicker(); }
});
$('#subPicker').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick-sub]');
  if (b) { pickedSub = pickedSub === b.dataset.pickSub ? '' : b.dataset.pickSub; renderSubPicker(); return; }
  if (e.target.closest('[data-new-sub]')) {
    const name = prompt(`New subcategory for ${catById(pickedCat).name}:`);
    const sub = addSub(pickedCat, name);
    if (sub) { pickedSub = sub.id; save(); renderSubPicker(); renderSettings(); }
  }
});
$('#txDate').addEventListener('change', renderCatHint);
$('#txAmount').addEventListener('input', renderCatHint);
$('#txForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const amount = Math.round(parseFloat($('#txAmount').value) * 100) / 100;
  if (!(amount > 0)) { toast('Enter an amount'); return; }
  if (!pickedCat) { toast('Pick a category'); return; }
  const id = $('#txId').value;
  const data = { amount, category: pickedCat, date: $('#txDate').value, note: $('#txNote').value.trim() };
  const sub = subOf(pickedCat, pickedSub) ? pickedSub : '';
  if (id) {
    const t = state.transactions.find((x) => x.id === id);
    Object.assign(t, data);
    if (sub) t.sub = sub; else delete t.sub;
    toast('Expense updated');
  } else {
    const tx = { id: uid(), createdAt: Date.now(), ...data, ...(sub ? { sub } : {}) };
    if (pendingSms) {
      if (pendingSms.ref) tx.smsRef = pendingSms.ref;
      // Remember the category chosen for this payee so next time it's picked automatically.
      if (pendingSms.merchant) rememberPayee(pendingSms.merchant, data.category, sub);
    }
    state.transactions.push(tx);
    toast('Expense added');
  }
  save(); closeSheet(); renderAll();
  // Warn when this expense takes its category close to or over budget.
  const mk = data.date.slice(0, 7);
  const budget = catBudget(data.category, mk);
  if (budget) {
    const spent = spentIn(data.category, mk);
    const name = catById(data.category).name;
    if (spent > budget) setTimeout(() => toast(`⚠️ ${name} is ${money(spent - budget)} over budget`), 1900);
    else if (spent >= budget * 0.8) setTimeout(() => toast(`${name}: only ${money(budget - spent)} left this month`), 1900);
  }
});
$('#deleteTx').onclick = () => {
  const id = $('#txId').value;
  if (!confirm('Delete this expense?')) return;
  state.transactions = state.transactions.filter((t) => t.id !== id);
  save(); closeSheet(); renderAll(); toast('Expense deleted');
};

/* ---------- Transactions filters ---------- */
$('#search').addEventListener('input', (e) => { searchText = e.target.value; renderTransactions(); });
$('#filterChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cat]');
  if (b) { filterCat = b.dataset.cat; filterSub = 'all'; renderTransactions(); }
});
$('#subChips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sub]');
  if (b) { filterSub = b.dataset.sub; renderTransactions(); }
});
$('#catBreakdown').addEventListener('click', (e) => {
  const li = e.target.closest('[data-expand]');
  if (!li) return;
  expandedCat = expandedCat === li.dataset.expand ? null : li.dataset.expand;
  renderDashboard();
});

/* ---------- Settings ---------- */
$('#saveBudget').onclick = () => {
  state.budget = Math.max(0, parseFloat($('#budgetInput').value) || 0);
  save(); renderAll(); toast(state.budget ? 'Budget saved' : 'Budget cleared');
};
$('#saveCatBudgets').onclick = () => {
  const mk = monthKey(viewMonth);
  let changed = 0;
  document.querySelectorAll('[data-cat-budget]').forEach((inp) => {
    const id = inp.dataset.catBudget;
    const val = Math.max(0, parseFloat(inp.value) || 0);
    if (val !== catBudget(id, mk)) {
      (state.catBudgets[mk] = state.catBudgets[mk] || {})[id] = val;
      changed++;
    }
  });
  if (!changed) { toast('No changes'); return; }
  save(); renderAll(); toast('Category budgets saved');
};
$('#currencySelect').onchange = (e) => {
  state.currency = e.target.value; fmtCache = {};
  save(); renderAll();
};
$('#goldCityInput').addEventListener('change', (e) => {
  state.goldCity = e.target.value.trim().slice(0, 30) || 'Hyderabad';
  save(); renderAll();
});
$('#goldResetCal').onclick = () => {
  if (!confirm('Forget your entered gold rates and the city calibration?')) return;
  state.goldLog = []; state.goldCal = null;
  save(); renderAll(); toast('Gold rate entries cleared');
};
$('#showGold').onchange = (e) => {
  state.showGold = e.target.checked;
  save(); renderAll();
};
$('#addCatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('#newCatName').value.trim();
  if (!name) return;
  if (state.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) { toast('Category already exists'); return; }
  state.categories.push({ id: uid(), name, emoji: $('#newCatEmoji').value.trim() || '🏷️', color: $('#newCatColor').value, subs: [] });
  $('#newCatName').value = ''; $('#newCatEmoji').value = '';
  save(); renderAll(); toast('Category added');
});
function addSub(catId, name) {
  const c = state.categories.find((x) => x.id === catId);
  name = (name || '').trim().slice(0, 30);
  if (!c || !name) return null;
  const existing = c.subs.find((x) => x.name.toLowerCase() === name.toLowerCase());
  if (existing) { toast('That subcategory already exists'); return existing; }
  const sub = { id: uid(), name };
  c.subs.push(sub);
  return sub;
}
$('#catManage').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.dataset.subInput) { e.preventDefault(); $(`[data-add-sub="${e.target.dataset.subInput}"]`).click(); }
});
$('#catManage').addEventListener('click', (e) => {
  const m = e.target.closest('[data-manage]');
  if (m) { managedCat = managedCat === m.dataset.manage ? null : m.dataset.manage; renderSettings(); return; }
  const add = e.target.closest('[data-add-sub]');
  if (add) {
    const catId = add.dataset.addSub;
    const input = $(`[data-sub-input="${catId}"]`);
    if (addSub(catId, input.value)) { save(); renderAll(); toast('Subcategory added'); const again = $(`[data-sub-input="${catId}"]`); if (again) again.focus(); }
    return;
  }
  const del = e.target.closest('[data-del-sub]');
  if (del) {
    const [catId, subId] = del.dataset.delSub.split('|');
    const c = state.categories.find((x) => x.id === catId);
    const x = c && c.subs.find((y) => y.id === subId);
    if (!x) return;
    const used = state.transactions.filter((t) => t.category === catId && t.sub === subId).length;
    if (!confirm(used ? `Remove "${x.name}"? Its ${used} expense(s) stay in ${c.name} without a subcategory.` : `Remove "${x.name}"?`)) return;
    c.subs = c.subs.filter((y) => y.id !== subId);
    state.transactions.forEach((t) => { if (t.category === catId && t.sub === subId) delete t.sub; });
    save(); renderAll();
    return;
  }
  const b = e.target.closest('[data-del-cat]');
  if (!b) return;
  const id = b.dataset.delCat;
  if (state.categories.length <= 1) { toast('Keep at least one category'); return; }
  const used = state.transactions.filter((t) => t.category === id).length;
  const c = catById(id);
  if (!confirm(used ? `Delete "${c.name}"? Its ${used} expense(s) will move to "Other".` : `Delete "${c.name}"?`)) return;
  state.categories = state.categories.filter((x) => x.id !== id);
  Object.values(state.catBudgets).forEach((m) => { delete m[id]; });
  if (used) {
    let other = state.categories.find((x) => x.name.toLowerCase() === 'other');
    if (!other) { other = { id: 'other', name: 'Other', emoji: '📦', color: '#64748b', subs: [] }; state.categories.push(other); }
    state.transactions.forEach((t) => { if (t.category === id) { t.category = other.id; delete t.sub; } });
  }
  if (filterCat === id) filterCat = 'all';
  save(); renderAll();
});
$('#exportCsv').onclick = () => {
  const rows = [['Date', 'Category', 'Subcategory', 'Amount', 'Currency', 'Note']].concat(
    sortTx(state.transactions).map((t) => [t.date, catById(t.category).name, (subOf(t.category, t.sub) || {}).name || '', t.amount, state.currency, t.note || '']));
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `expenses-${todayISO()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
/* ---------- SMS inbox import ---------- */
const dismissedSet = () => new Set(state.dismissedKeys);
// The iPhone Shortcut appends every bank SMS to a text file; this imports them all at once.
let importItems = [];

$('#inboxFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  let text;
  try { text = await f.text(); } catch (err) { toast('Couldn\'t read that file'); return; }
  openImport(text);
});

function openImport(text) {
  const chunks = SpendlySMS.splitInbox(text);
  if (!chunks.length) { toast('That file has no messages yet'); return; }
  const seen = new Set(state.importedKeys);
  const inFile = new Set();
  const catIds = state.categories.map((c) => c.id);
  let earlier = 0, skipped = 0;
  importItems = [];
  for (const ch of chunks) {
    const r = SpendlySMS.parseSms(ch.sms);
    const key = SpendlySMS.smsKey(ch.sms, r.ok ? r.ref : '');
    if (inFile.has(key) || seen.has(key)) { earlier++; continue; }
    inFile.add(key);
    if (!r.ok || r.type === 'credit') { skipped++; importItems.push({ key, skip: true }); continue; }
    const date = r.date || ch.receivedDate || todayISO();
    const merchant = r.merchant;
    const dup = state.transactions.some((t) => (r.ref && t.smsRef === r.ref) ||
      (t.amount === r.amount && t.date === date && (t.note || '').toLowerCase() === merchant.toLowerCase()));
    const dismissed = !dup && dismissedSet().has(key);
    const already = dup || dismissed;
    importItems.push({
      key, amount: r.amount, date, merchant, ref: r.ref, already, checked: !already, dup,
      alreadyText: dismissed ? 'skipped last time' : 'already added',
      category: SpendlySMS.guessCategory(merchant, ch.sms, catIds, state.merchantMap),
    });
  }
  const fresh = importItems.filter((i) => !i.skip && !i.already).length;
  const parts = [`${chunks.length} message${chunks.length === 1 ? '' : 's'} in the file`, `${fresh} new expense${fresh === 1 ? '' : 's'}`];
  if (earlier) parts.push(`${earlier} already imported or duplicate`);
  if (skipped) parts.push(`${skipped} skipped (money received, OTPs or not payments)`);
  showReview('Import SMS inbox', parts.join(' · '));
}

// Shared review list for SMS inbox and bank statement imports.
function showReview(title, summary) {
  $('#importTitle').textContent = title;
  $('#importSummary').textContent = summary;
  const shown = importItems.filter((i) => !i.skip);
  $('#importToggleAll').hidden = shown.length < 6;
  const opts = (sel) => state.categories.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`).join('');
  $('#importList').innerHTML = shown.length ? shown.map((it) => {
    const i = importItems.indexOf(it);
    if (it.sub === undefined) it.sub = learnedSub(it.merchant, it.category);
    return `<li class="imp ${it.already ? 'dim' : ''}" data-i="${i}">
      <input type="checkbox" ${it.checked ? 'checked' : ''} aria-label="Add this expense">
      <div class="imp-main">
        <div class="tx-title">${esc(it.merchant || 'Unknown payee')}</div>
        <div class="tx-sub">${fmtDay(it.date)}${it.already ? ' · <b>' + (it.alreadyText || 'already added') + '</b>' : ''}</div>
        ${it.detail ? `<div class="imp-detail">${esc(it.detail)}</div>` : ''}
        <div class="imp-selects"><select aria-label="Category" data-role="cat">${opts(it.category)}</select>
        <select aria-label="Subcategory" data-role="sub" ${(catById(it.category).subs || []).length ? '' : 'hidden'}>${subOptions(it.category, it.sub)}</select></div>
      </div>
      <div class="tx-amt">${money(it.amount)}</div>
    </li>`;
  }).join('') : '<li class="empty">Nothing new to add. You\'re up to date.</li>';
  updateImportButton();
  $('#importBackdrop').hidden = false;
}

function updateImportButton() {
  const n = importItems.filter((i) => !i.skip && i.checked).length;
  $('#importConfirm').textContent = n ? `Add ${n} expense${n === 1 ? '' : 's'}` : 'Done';
}
$('#importToggleAll').onclick = () => {
  const shown = importItems.filter((i) => !i.skip);
  const tick = !shown.every((i) => i.checked);
  shown.forEach((i) => { i.checked = tick; });
  document.querySelectorAll('#importList .imp input[type=checkbox]').forEach((cb) => { cb.checked = tick; });
  updateImportButton();
};
$('#importList').addEventListener('change', (e) => {
  const li = e.target.closest('.imp');
  if (!li) return;
  const it = importItems[+li.dataset.i];
  if (e.target.type === 'checkbox') it.checked = e.target.checked;
  if (e.target.dataset.role === 'cat') {
    it.category = e.target.value;
    it.sub = learnedSub(it.merchant, it.category);
    const subSel = li.querySelector('[data-role=sub]');
    subSel.innerHTML = subOptions(it.category, it.sub);
    subSel.hidden = !(catById(it.category).subs || []).length;
  }
  if (e.target.dataset.role === 'sub') it.sub = e.target.value;
  updateImportButton();
});
const closeImport = () => { $('#importBackdrop').hidden = true; importItems = []; };
$('#importCancel').onclick = closeImport;
$('#importBackdrop').addEventListener('click', (e) => { if (e.target.id === 'importBackdrop') closeImport(); });
$('#importConfirm').onclick = () => {
  let added = 0;
  for (const it of importItems) {
    if (it.skip || !it.checked) continue;
    const sub = subOf(it.category, it.sub) ? it.sub : '';
    state.transactions.push({ id: uid(), createdAt: Date.now() + added, amount: it.amount, category: it.category,
      date: it.date, note: it.merchant, ...(it.ref ? { smsRef: it.ref } : {}), ...(sub ? { sub } : {}) });
    if (it.merchant) rememberPayee(it.merchant, it.category, sub);
    added++;
  }
  // Added items, non-expenses and exact duplicates are done with. Anything else left unticked is
  // remembered as "skipped": it comes back unticked next time, so nothing is ever lost by accident.
  const done = importItems.filter((i) => i.skip || i.checked || i.dup).map((i) => i.key);
  const doneSet = new Set(done);
  const skippedNow = importItems.filter((i) => !doneSet.has(i.key)).map((i) => i.key);
  state.importedKeys = state.importedKeys.concat(done).slice(-10000);
  state.dismissedKeys = state.dismissedKeys.filter((k) => !doneSet.has(k)).concat(skippedNow.filter((k) => !dismissedSet().has(k))).slice(-10000);
  state.lastImportAt = Date.now();
  save(); closeImport(); renderAll();
  toast(added ? `Added ${added} expense${added === 1 ? '' : 's'}` : 'Checked, nothing added');
};

/* ---------- Bank statement import (PDF, Excel, CSV) ---------- */
const loaded = {};
function loadScript(src) {
  return loaded[src] || (loaded[src] = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src; el.onload = resolve;
    el.onerror = () => { delete loaded[src]; reject(new Error('load')); };
    document.head.appendChild(el);
  }));
}

$('#stmtFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  const isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
  const btn = $('#stmtLabel');
  btn.textContent = 'Reading statement…';
  try {
    const buf = await f.arrayBuffer();
    let res;
    if (isPdf) {
      await loadScript('vendor/pdf.min.js');
      res = await SpendlyStatement.readPdf(buf, (wrong) => prompt(wrong
        ? 'That password didn\'t work. Try again:'
        : 'This statement is password-protected. Enter its password (for ICICI e-statements it\'s explained in the email the statement came with):'));
    } else {
      await loadScript('vendor/xlsx.full.min.js');
      res = SpendlyStatement.readSheet(buf, f.name);
    }
    if (!res.found || !res.transactions.length) {
      alert('Couldn\'t find the list of transactions in this file.\n\nTry downloading the statement again as Excel (XLS) or PDF from ICICI net banking.');
      return;
    }
    openStatementReview(res.transactions, f.name);
  } catch (err) {
    const pw = err && /password/i.test(err.name + err.message);
    if (!pw) alert('Couldn\'t read this file. ' + (err && err.message === 'load' ? 'Check your internet connection and try again.' : 'Try downloading the statement again.'));
  } finally {
    btn.textContent = '🏦 Import bank statement';
  }
});

function openStatementReview(txs, fileName) {
  const seen = new Set(state.importedKeys);
  const inFile = new Set();
  const catIds = state.categories.map((c) => c.id);
  let earlier = 0, credits = 0;
  importItems = [];
  for (const t of txs) {
    const key = t.ref ? 'r' + t.ref : SpendlySMS.smsKey(`${t.date}|${t.amount}|${t.type}|${t.remarks}`, '').replace(/^h/, 's');
    if (inFile.has(key) || seen.has(key)) { earlier++; continue; }
    inFile.add(key);
    if (t.type !== 'debit') { credits++; importItems.push({ key, skip: true }); continue; }
    const byRef = t.ref && state.transactions.some((x) => x.smsRef === t.ref);
    const sameDay = !byRef && state.transactions.some((x) => x.amount === t.amount && x.date === t.date);
    const dismissed = !byRef && !sameDay && dismissedSet().has(key);
    importItems.push({
      key, amount: t.amount, date: t.date, merchant: t.merchant, ref: t.ref, dup: byRef,
      detail: t.remarks.length > 70 ? t.remarks.slice(0, 70) + '…' : t.remarks,
      already: byRef || sameDay || dismissed,
      alreadyText: byRef ? 'already added' : sameDay ? 'possibly already added' : 'skipped last time',
      checked: !(byRef || sameDay || dismissed),
      category: SpendlySMS.guessCategory(t.merchant, t.remarks, catIds, state.merchantMap),
    });
  }
  const debits = importItems.filter((i) => !i.skip);
  const fresh = debits.filter((i) => !i.already).length;
  const dates = txs.map((t) => t.date).sort();
  const parts = [`${txs.length} transactions from ${fmtDay(dates[0])} to ${fmtDay(dates[dates.length - 1])}`,
    `${fresh} new expense${fresh === 1 ? '' : 's'}`];
  if (debits.length - fresh) parts.push(`${debits.length - fresh} already in Spendly or skipped before (unticked)`);
  if (earlier) parts.push(`${earlier} imported before`);
  if (credits) parts.push(`${credits} money received, skipped`);
  showReview('Import bank statement', parts.join(' · '));
}

/* ---------- Backup & restore ---------- */
async function backup() {
  const stamp = Date.now();
  const payload = { app: 'spendly', version: 1, exportedAt: new Date(stamp).toISOString(),
    data: { ...state, lastBackupAt: stamp } };
  const name = `spendly-backup-${todayISO()}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' });
  try {
    const file = new File([blob], name, { type: 'application/json' });
    // On iPhone this opens the share sheet: choose "Save to Files" (e.g. iCloud Drive).
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Spendly backup' });
      return markBackedUp(stamp);
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return; // user closed the share sheet
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  markBackedUp(stamp);
}
function markBackedUp(stamp) {
  state.lastBackupAt = stamp;
  save(); renderAll(); toast('Backup saved');
}
$('#backupBtn').onclick = backup;
$('#backupNudgeBtn').onclick = backup;
$('#restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!f) return;
  let p;
  try { p = JSON.parse(await f.text()); } catch (err) { toast('That file isn\'t a Spendly backup'); return; }
  if (!p || p.app !== 'spendly' || !p.data || !Array.isArray(p.data.transactions)) { toast('That file isn\'t a Spendly backup'); return; }
  const restored = normalize(p.data);
  const when = p.exportedAt ? new Date(p.exportedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'an unknown date';
  if (!confirm(`Restore the backup from ${when} with ${restored.transactions.length} expenses?\n\nThis replaces everything currently in Spendly (${state.transactions.length} expenses).`)) return;
  state = restored;
  state.lastBackupAt = state.lastBackupAt || Date.now();
  fmtCache = {};
  save(); renderAll(); toast('Backup restored');
});

$('#clearAll').onclick = () => {
  if (!confirm('Delete ALL expenses and reset categories? This cannot be undone.')) return;
  state = { ...DEFAULT_STATE(), currency: state.currency, lastBackupAt: state.lastBackupAt };
  save(); renderAll(); toast('All data deleted');
};

/* ---------- Boot ---------- */
renderAll();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', async () => {
    try {
      // updateViaCache 'none': always fetch sw.js fresh so new versions are noticed.
      const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
      // iPhone resumes home-screen apps instead of reloading them, so check on every return.
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch (e) { /* offline or unsupported */ }
  });
  // When a new version takes over, reload once so the new screens appear.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    reloaded = true;
    location.reload();
  });
}
