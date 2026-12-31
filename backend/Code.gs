/**
 * Groceries: what is in the kitchen, kept in this Google Sheet.
 * Only answers requests that prove who they are. Setup steps are in SETUP.md.
 * It can open this one spreadsheet and nothing else in your Google account.
 * @OnlyCurrentDoc
 */
const VERSION = '1.0.0';
const SCHEMA_VERSION = '1';
// Add new columns at the end only: rows are read by position
const SCHEMAS = {
  Foods: ['id', 'name', 'qty', 'unit', 'pack', 'per_day', 'counted_on', 'good_until', 'keeps_days', 'price', 'shop', 'role', 'regular', 'look', 'note', 'updated_at', 'deleted_at'],
  Meals: ['id', 'name', 'needs', 'place', 'cooked_on', 'note', 'updated_at', 'deleted_at'],
  Log: ['id', 'at', 'day', 'kind', 'food', 'qty', 'unit', 'price', 'shop', 'note'],
  Orders: ['id', 'at', 'text', 'sorted_at'],
  Reviews: ['id', 'month', 'type', 'title', 'data', 'ask_label', 'done_label', 'effect', 'place', 'accepted_at', 'updated_at'],
  Preferences: ['key', 'value', 'updated_at'],
};
const NUMBERS = ['qty', 'pack', 'per_day', 'keeps_days', 'price', 'place'];
const DAYS = ['counted_on', 'good_until', 'cooked_on', 'day'];
const OPS = ['cook', 'restock', 'out', 'order', 'decide'];
const SESSION_SECONDS = 90 * 24 * 60 * 60;
const MAX_FAILURES = 10;
const MAX_OPS = 200;

/* ---------- run once by hand ---------- */

function setupGroceries() {
  const props = PropertiesService.getScriptProperties();
  ensureSchema_();
  ['SESSION_SECRET', 'API_TOKEN'].forEach(function (key) {
    if (!props.getProperty(key)) props.setProperty(key, Utilities.getUuid() + Utilities.getUuid());
  });
  Logger.log('Sheet ready: yes. APP_PASSPHRASE set: %s. Telegram set: %s.',
    Boolean(props.getProperty('APP_PASSPHRASE')),
    Boolean(props.getProperty('TELEGRAM_BOT_TOKEN') && props.getProperty('ALLOWED_TELEGRAM_USER_ID')));
}

function ensureSchema_() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SCHEMAS).forEach(function (name) {
    const want = SCHEMAS[name];
    const sheet = book.getSheetByName(name) || book.insertSheet(name);
    const wide = sheet.getLastColumn();
    const have = wide ? sheet.getRange(1, 1, 1, wide).getValues()[0].map(String) : [];
    have.slice(0, want.length).forEach(function (title, i) {
      if (title !== want[i]) throw new Error('Tab ' + name + ': column ' + (i + 1) + ' should be "' + want[i] + '" but is "' + title + '". Nothing was changed.');
    });
    if (have.length < want.length) {
      const extra = want.slice(have.length);
      sheet.getRange(1, have.length + 1, 1, extra.length).setValues([extra]);
      sheet.setFrozenRows(1);
    }
  });
  const prefs = readAll_('Preferences').filter(function (p) { return p.key === 'schema_version'; })[0];
  const row = { key: 'schema_version', value: SCHEMA_VERSION, updated_at: new Date().toISOString() };
  writeRows_('Preferences', [{ row: prefs ? prefs._row : 0, value: row }]);
  if (!readAll_('Preferences').some(function (p) { return p.key === 'shop_day'; })) writeRows_('Preferences', [{ row: 0, value: { key: 'shop_day', value: 'Saturday', updated_at: row.updated_at } }]);
}

/* ---------- the web app ---------- */

function doGet() {
  return json_({ ok: true, service: 'groceries', version: VERSION });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'unlock') return json_(unlock_(body.passphrase));
    if (body.action === 'telegram') return json_(telegram_(body.initData));
    if (!signedIn_(body)) return json_({ ok: false, code: 'AUTH_REQUIRED', error: 'Please sign in again' });
    if (body.action === 'ping') return json_({ ok: true, version: VERSION });
    if (body.action === 'sync') return json_(sync_(body));
    if (body.action === 'export') return json_({ ok: true, copy: copy_() });
    if (body.action === 'restore' && body.apiToken) return json_(restore_(body.copy));
    return json_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- who is asking ---------- */

function prop_(key) { return String(PropertiesService.getScriptProperties().getProperty(key) || ''); }

function safeEqual_(a, b) {
  const x = String(a || ''), y = String(b || '');
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

function signature_(text) {
  const secret = prop_('SESSION_SECRET');
  if (!secret) throw new Error('Run setupGroceries first');
  return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(text, secret));
}

function newSession_(mode) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const payload = Utilities.base64EncodeWebSafe(JSON.stringify({ mode: mode, exp: exp }));
  return { ok: true, token: payload + '.' + signature_(payload), exp: exp };
}

function signedIn_(body) {
  const api = prop_('API_TOKEN');
  if (body.apiToken) return api.length >= 16 && safeEqual_(body.apiToken, api);
  const parts = String(body.token || '').split('.');
  if (parts.length !== 2 || !safeEqual_(signature_(parts[0]), parts[1])) return false;
  const data = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[0])).getDataAsString());
  return Number(data.exp) > Date.now() / 1000;
}

function unlock_(passphrase) {
  const cache = CacheService.getScriptCache();
  const failures = Number(cache.get('failures') || 0);
  if (failures >= MAX_FAILURES) return { ok: false, code: 'LOCKED', error: 'Too many tries. Wait 15 minutes.' };
  const right = prop_('APP_PASSPHRASE');
  if (right.length < 8) return { ok: false, code: 'NOT_SET', error: 'Set APP_PASSPHRASE (8 characters or more) in Script Properties first' };
  if (!safeEqual_(passphrase, right)) {
    cache.put('failures', String(failures + 1), 900);
    return { ok: false, code: 'WRONG', error: 'That passphrase is not right' };
  }
  cache.remove('failures');
  return newSession_('passphrase');
}

function telegram_(initData) {
  const refused = { ok: false, code: 'WRONG', error: 'Telegram sign-in was not accepted' };
  const bot = prop_('TELEGRAM_BOT_TOKEN'), allowed = prop_('ALLOWED_TELEGRAM_USER_ID');
  if (!bot || !allowed || !initData) return refused;
  const params = {};
  String(initData).split('&').forEach(function (part) {
    const at = part.indexOf('=');
    if (at > 0) params[decodeURIComponent(part.slice(0, at))] = decodeURIComponent(part.slice(at + 1).replace(/\+/g, ' '));
  });
  const hash = params.hash;
  delete params.hash;
  const check = Object.keys(params).sort().map(function (key) { return key + '=' + params[key]; }).join('\n');
  const bytes = function (text) { return Utilities.newBlob(text).getBytes(); };
  const secret = Utilities.computeHmacSha256Signature(bytes(bot), bytes('WebAppData'));
  const hex = Utilities.computeHmacSha256Signature(bytes(check), secret).map(function (b) {
    return ('0' + (b & 255).toString(16)).slice(-2);
  }).join('');
  if (!safeEqual_(hex, hash)) return refused;
  const age = Date.now() / 1000 - Number(params.auth_date);
  if (!(age <= 86400 && age >= -300)) return refused;
  const user = JSON.parse(params.user || '{}');
  return String(user.id) === allowed ? newSession_('telegram') : refused;
}

/* CORE START */
var Core = (function () {
  var DAY = 864e5;
  function dayNo(key) { return Math.round(Date.parse(key + 'T00:00:00Z') / DAY); }
  function keyOf(no) { return new Date(no * DAY).toISOString().slice(0, 10); }
  function isDay(key) { return /^\d{4}-\d\d-\d\d$/.test(String(key || '')) && !isNaN(dayNo(key)); }
  function tidy(n) { return Math.max(0, Math.round(n * 1000) / 1000); }

  /** How much is left on a day: the last count, less what is usually eaten since. */
  function left(food, day) {
    var gone = food.per_day && isDay(food.counted_on) ? food.per_day * Math.max(0, dayNo(day) - dayNo(food.counted_on)) : 0;
    return tidy((food.qty || 0) - gone);
  }

  /** Days left counting today. known is false when nothing says how long it lasts. */
  function lasts(food, day) {
    var amount = left(food, day);
    if (!(food.qty > 0)) return { days: 0, spoils: false, known: true, sure: true };
    if (!(amount > 0)) return { days: 0, spoils: false, known: true, sure: false };
    var eaten = food.per_day > 0 ? Math.ceil(amount / food.per_day - 1e-9) : null;
    var good = isDay(food.good_until) ? Math.max(0, dayNo(food.good_until) - dayNo(day) + 1) : null;
    if (eaten === null && good === null) return { days: 99, spoils: false, known: false, sure: true };
    var spoils = good !== null && (eaten === null || good <= eaten);
    return { days: spoils ? good : eaten, spoils: spoils, known: true, sure: true };
  }

  function put(food, qty, day) { food.qty = tidy(qty); food.counted_on = day; }

  /** Changes the state for one tap and returns the lines for the log. */
  function apply(state, op) {
    var lines = [];
    function line(kind, food, qty, note) {
      lines.push({ id: op.uid + (lines.length ? '.' + lines.length : ''), at: op.at, day: op.day, kind: kind, food: food ? food.id : '', qty: qty, unit: food ? food.unit : '', price: '', note: note || '' });
    }
    var food = state.foods[op.food];
    if (op.op === 'cook') {
      var meal = state.meals[op.meal];
      if (!meal) return lines;
      line('cooked', null, 1, meal.name);
      meal.needs.forEach(function (need) {
        var f = state.foods[need.food];
        if (!f || !(need.amount > 0)) return;
        var had = left(f, op.day), used = Math.min(had, need.amount);
        put(f, had - used, op.day);
        line('used', f, used, meal.name);
      });
      meal.cooked_on = op.day;
    } else if (op.op === 'restock') {
      op.foods.forEach(function (id) {
        var f = state.foods[id];
        if (!f) return;
        var more = f.pack > 0 ? f.pack : 1;
        put(f, left(f, op.day) + more, op.day);
        f.good_until = f.keeps_days > 0 ? keyOf(dayNo(op.day) + f.keeps_days - 1) : '';
        line('bought', f, more, 'marked in the app');
      });
    } else if (op.op === 'out') {
      if (!food) return lines;
      line(op.how === 'binned' ? 'binned' : 'ate', food, left(food, op.day), '');
      put(food, 0, op.day);
      food.good_until = '';
    } else if (op.op === 'order') {
      state.orders[op.uid] = { id: op.uid, at: op.at, text: op.text, sorted_at: '' };
    } else if (op.op === 'decide') {
      var review = state.reviews[op.review];
      if (!review || Boolean(review.accepted_at) === Boolean(op.on)) return lines;
      review.accepted_at = op.on ? op.at : '';
      var effect = review.effect || {}, target = state.foods[effect.food], values = op.on ? effect.set : effect.was;
      if (target && values) ['pack', 'price', 'per_day'].forEach(function (key) { if (values[key] !== undefined) target[key] = values[key]; });
    }
    return lines;
  }

  return { dayNo: dayNo, keyOf: keyOf, isDay: isDay, left: left, lasts: lasts, apply: apply };
})();
/* CORE END */

/* ---------- the data ---------- */

/** Applies changes that may arrive twice, then returns the kitchen as it is now. */
function sync_(body) {
  const ops = Array.isArray(body.ops) ? body.ops : [];
  if (ops.length > MAX_OPS) return { ok: false, error: 'Too many changes at once' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Busy, try again' };
  try {
    const now = new Date().toISOString();
    const rows = { Foods: readAll_('Foods'), Meals: readAll_('Meals'), Reviews: readAll_('Reviews'), Orders: readAll_('Orders') };
    const state = {
      foods: byId_(rows.Foods.filter(alive_)), meals: byId_(rows.Meals.filter(alive_).map(meal_)),
      reviews: byId_(rows.Reviews.map(review_)), orders: byId_(rows.Orders),
    };
    const refused = ops.length ? apply_(ops, state, now) : [];
    const prefs = {};
    readAll_('Preferences').forEach(function (p) { if (p.key) prefs[p.key] = p.value; });
    return {
      ok: true, now: now, refused: refused, prefs: prefs,
      foods: values_(state.foods), meals: values_(state.meals), reviews: values_(state.reviews),
      // Sorted orders are done with; the page only needs to know what still waits
      orders: values_(state.orders).filter(function (o) { return !o.sorted_at; }).map(function (o) { return { id: o.id, at: o.at, sorted_at: '' }; }),
    };
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

function alive_(r) { return r.id && !r.deleted_at; }
function byId_(list) { const out = Object.create(null); list.forEach(function (r) { if (r.id) out[r.id] = r; }); return out; }
function values_(map) {
  return Object.keys(map).map(function (id) { const r = {}; Object.keys(map[id]).forEach(function (k) { if (k[0] !== '_') r[k] = map[id][k]; }); return r; });
}
function parse_(text, fallback) { try { return text ? JSON.parse(text) : fallback; } catch (err) { return fallback; } }

/** Needs are written by hand as "chicken 400, buckwheat 100". */
function meal_(r) {
  const needs = String(r.needs || '').split(',').map(function (part) {
    const m = part.trim().match(/^(\S+)(?:\s+([\d.]+))?$/);
    return m ? { food: m[1], amount: Number(m[2] || 0) } : null;
  }).filter(Boolean);
  return Object.assign({}, r, { needs: needs, _needs: r.needs });
}
function review_(r) { return Object.assign({}, r, { data: parse_(r.data, {}), effect: parse_(r.effect, null), _data: r.data, _effect: r.effect }); }

function apply_(ops, state, now) {
  const refused = [], lines = [], seen = {};
  readAll_('Log').forEach(function (r) { seen[r.id] = true; });
  const before = JSON.stringify(state);
  const old = JSON.parse(before);
  ops.forEach(function (op) {
    const problem = check_(op, state);
    if (problem) { refused.push({ uid: op && op.uid, error: problem }); return; }
    if (seen[op.uid] || state.orders[op.uid]) return; // already counted: the reply was lost on the way
    Core.apply(state, op).forEach(function (l) { seen[l.id] = true; lines.push(l); });
  });
  const save = function (name, now_, was, back) {
    writeRows_(name, Object.keys(now_).filter(function (id) { return JSON.stringify(now_[id]) !== JSON.stringify(was[id]); }).map(function (id) {
      const row = Object.assign({}, now_[id]);
      if (back) back(row);
      row.updated_at = now;
      return { row: row._row || 0, value: row };
    }));
  };
  save('Foods', state.foods, old.foods);
  save('Meals', state.meals, old.meals, function (r) { r.needs = r._needs; });
  save('Reviews', state.reviews, old.reviews, function (r) { r.data = r._data; r.effect = r._effect; });
  save('Orders', state.orders, old.orders);
  // The log goes last. If Google stops halfway, the change is sent again and not lost
  writeRows_('Log', lines.map(function (l) { return { row: 0, value: l }; }));
  return refused;
}

function check_(op, state) {
  const id = /^[\w.-]{1,64}$/;
  if (!op || !/^[\w-]{8,64}$/.test(String(op.uid))) return 'Unreadable change';
  if (OPS.indexOf(op.op) === -1) return 'Unknown change';
  if (!Core.isDay(op.day) || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(op.at)) return 'Unreadable date';
  if (op.op === 'cook') return !id.test(op.meal) ? 'Unreadable meal' : state.meals[op.meal] ? '' : 'That meal is no longer in the sheet';
  if (op.op === 'restock') return Array.isArray(op.foods) && op.foods.length > 0 && op.foods.length <= 100 && op.foods.every(function (f) { return id.test(f); }) ? (op.foods.some(function (f) { return state.foods[f]; }) ? '' : 'That food is no longer in the sheet') : 'Unreadable food';
  if (op.op === 'out') return !id.test(op.food) || (op.how !== 'ate' && op.how !== 'binned') ? 'Unreadable food' : state.foods[op.food] ? '' : 'That food is no longer in the sheet';
  if (op.op === 'order') return typeof op.text === 'string' && op.text.length > 0 && op.text.length <= 8000 ? '' : 'Unreadable order';
  return !id.test(op.review) || typeof op.on !== 'boolean' ? 'Unreadable answer' : state.reviews[op.review] ? '' : 'That suggestion is no longer in the sheet';
}

/* ---------- copies ---------- */

function copy_() {
  const tabs = {};
  Object.keys(SCHEMAS).forEach(function (name) {
    tabs[name] = readAll_(name).map(function (r) { const row = Object.assign({}, r); delete row._row; return row; });
  });
  return { app: 'groceries', schema: SCHEMA_VERSION, exported_at: new Date().toISOString(), tabs: tabs };
}

/** Only into an empty sheet, so a copy can never overwrite a real kitchen. */
function restore_(copy) {
  if (!copy || copy.app !== 'groceries' || copy.schema !== SCHEMA_VERSION || !copy.tabs) return { ok: false, error: 'That file is not a copy made by Groceries' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'Busy, try again' };
  try {
    const names = Object.keys(SCHEMAS).filter(function (n) { return n !== 'Preferences'; });
    if (names.some(function (n) { return readAll_(n).length > 0; })) return { ok: false, error: 'This sheet already has data. A copy only goes into an empty one.' };
    names.forEach(function (n) { writeRows_(n, (copy.tabs[n] || []).map(function (r) { return { row: 0, value: r }; })); });
    const have = {};
    readAll_('Preferences').forEach(function (p) { have[p.key] = true; });
    writeRows_('Preferences', (copy.tabs.Preferences || []).filter(function (p) { return !have[p.key]; }).map(function (p) { return { row: 0, value: p }; }));
    const counts = {};
    names.forEach(function (n) { counts[n] = readAll_(n).length; });
    return { ok: true, counts: counts };
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

/* ---------- the sheet ---------- */

/** A day that Sheets or a person turned into a real date is read in the sheet's own time zone. Empty numbers stay empty. */
function cell_(value, title, zone) {
  const blank = value === null || value === undefined || value === '';
  if (NUMBERS.indexOf(title) !== -1) {
    const n = blank ? NaN : Number(String(value).replace(/\s/g, '').replace(',', '.'));
    return isFinite(n) ? n : '';
  }
  if (blank) return '';
  if (Object.prototype.toString.call(value) === '[object Date]') return DAYS.indexOf(title) !== -1 ? Utilities.formatDate(value, zone, 'yyyy-MM-dd') : title === 'month' ? Utilities.formatDate(value, zone, 'yyyy-MM-dd').slice(0, 7) : value.toISOString();
  return String(value).trim();
}

function readAll_(name) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = book.getSheetByName(name);
  if (!sheet) throw new Error('Run setupGroceries first');
  const titles = SCHEMAS[name], last = sheet.getLastRow();
  if (last < 2) return [];
  const zone = book.getSpreadsheetTimeZone();
  return sheet.getRange(2, 1, last - 1, titles.length).getValues().map(function (cells, i) {
    const row = { _row: i + 2 };
    titles.forEach(function (title, c) { row[title] = cell_(cells[c], title, zone); });
    return row;
  }).filter(function (row) { return row.id || row.key; });
}

/** Sheets runs text that starts with = or + as a formula, even in text cells. */
function literal_(value) {
  return typeof value === 'string' && /^[='+]/.test(value) ? "'" + value : value;
}

function writeRows_(name, items) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  const titles = SCHEMAS[name];
  const formats = titles.map(function (t) { return NUMBERS.indexOf(t) === -1 ? '@' : '0.###'; });
  const cells = function (v) {
    return titles.map(function (t) {
      return NUMBERS.indexOf(t) === -1 ? literal_(String(v[t] === undefined ? '' : v[t])) : (v[t] === '' || v[t] === undefined ? '' : Number(v[t]));
    });
  };
  const put = function (row, list) {
    const range = sheet.getRange(row, 1, list.length, titles.length);
    range.setNumberFormats(list.map(function () { return formats; }));
    range.setValues(list.map(cells));
  };
  items.filter(function (i) { return i.row; }).forEach(function (i) { put(i.row, [i.value]); });
  const fresh = items.filter(function (i) { return !i.row; }).map(function (i) { return i.value; });
  if (!fresh.length) return;
  // A new tab has 1000 rows. Writing below the last one is an error.
  const start = sheet.getLastRow() + 1, short = start + fresh.length - 1 - sheet.getMaxRows();
  if (short > 0) sheet.insertRowsAfter(sheet.getMaxRows(), short + 500);
  put(start, fresh);
}
