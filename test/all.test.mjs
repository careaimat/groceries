import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { gas, initData } from './gas-mock.mjs';
import { fill, day } from './sample.mjs';
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const plain = (v) => JSON.parse(JSON.stringify(v));
const T = '2026-12-31', PASS = 'a long test phrase', BOT = '1:test', ME = 42;
let clock = Date.parse(`${T}T08:00:00Z`), n = 0;
const op = (o) => ({ day: T, at: new Date(clock).toISOString(), uid: `uid-${String(++n).padStart(6, '0')}`, ...o });
function kitchen(empty) {
  const w = gas({ props: { APP_PASSPHRASE: PASS, TELEGRAM_BOT_TOKEN: BOT, ALLOWED_TELEGRAM_USER_ID: String(ME) }, now: () => clock });
  w.setup(); if (!empty) fill(w, T);
  const token = w.props.API_TOKEN;
  w.sync = (ops = [], extra = {}) => w.post({ action: 'sync', ops, apiToken: token, ...extra });
  w.food = (id) => w.sync().foods.find((f) => f.id === id);
  return w;
}
const page = () => { const c = vm.createContext({ console, setTimeout, clearTimeout, crypto: globalThis.crypto, Date }); for (const f of ['core.js', 'store.js', 'screen.js']) vm.runInContext(read(f), c); return vm.runInContext('({Core, GroceryStore, GroceryScreen})', c); };
const P = page();
function device(w, storage = new Map()) {
  const net = { up: true, loseReply: 0, calls: 0 };
  const store = new P.GroceryStore.Store({
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    send: async (action, body) => { net.calls++; if (!net.up) throw new Error('No connection'); const r = w.post({ action, ...body, apiToken: w.props.API_TOKEN }); if (net.loseReply) { net.loseReply--; throw new Error('Reply lost'); } return r; },
    connected: () => true, onChange: () => {},
  });
  const s = new P.GroceryScreen.Screen(store, () => {}); s.now = () => new Date(2026, 11, 31, 9); s.still = () => true;
  return { store, s, net, storage, v: () => s.renderVals() };
}
const stop = (d) => clearTimeout(d.store.timer);

test('page and sheet share the same rules', () => { const cut = (t) => t.slice(t.indexOf('/* CORE START */'), t.indexOf('/* CORE END */')); assert.equal(cut(read('core.js')), cut(read('backend/Code.gs'))); });
test('every surface the page can ask for exists', () => { for (const k of [...P.GroceryScreen.ALL, 'egg', 'turn', 'linen', 'beet']) assert.ok(fs.existsSync(new URL(`../food/${k}.webp`, import.meta.url)), k); });
test('names find the right surface', () => { const l = (name) => P.GroceryScreen.lookOf({ name }); assert.deepEqual(['Яйца', 'Eggplant', 'Ананас', 'Банан', 'Куриная грудка', 'Гречка', 'Нан', 'Омлет', 'Масло сливочное', 'Творог'].map(l), ['eggs', 'oats', 'oats', 'bananas', 'chicken', 'buckwheat', 'bread', 'oats', 'oil', 'cheese']); });
test('only the owner gets in', () => {
  const w = kitchen();
  assert.deepEqual(Object.keys(w.get()).sort(), ['ok', 'service', 'version']);
  for (const a of ['sync', 'export', 'ping', 'restore', 'x']) assert.equal(w.post({ action: a }).code, 'AUTH_REQUIRED');
  assert.equal(w.post({ action: 'sync', apiToken: 'no' }).code, 'AUTH_REQUIRED');
  assert.equal(w.post('not json').ok, false);
  const s = w.post({ action: 'unlock', passphrase: PASS }); assert.ok(s.ok, s.error);
  const key = Object.keys(s).find((k) => /session|token/i.test(k));
  assert.ok(w.post({ action: 'sync', [key]: s[key] }).ok);
  assert.equal(w.post({ action: 'restore', [key]: s[key], copy: {} }).error, 'Unknown action');
  const at = Math.floor(clock / 1000);
  assert.ok(w.post({ action: 'telegram', initData: initData(BOT, ME, at) }).ok);
  assert.ok(!w.post({ action: 'telegram', initData: initData(BOT, 7, at) }).ok);
  assert.ok(!w.post({ action: 'telegram', initData: initData('2:other', ME, at) }).ok);
  clock += 91 * 864e5; assert.equal(w.post({ action: 'sync', [key]: s[key] }).code, 'AUTH_REQUIRED'); clock -= 91 * 864e5;
});
test('wrong passphrases get locked out', () => { const w = kitchen(); for (let i = 0; i < 10; i++) w.post({ action: 'unlock', passphrase: `guess ${i}` }); assert.ok(!w.post({ action: 'unlock', passphrase: PASS }).ok); });
test('setup twice changes nothing', () => { const w = kitchen(); const a = JSON.stringify([w.props, w.sync().foods, w.rows('Preferences').length]); w.setup(); assert.equal(JSON.stringify([w.props, w.sync().foods, w.rows('Preferences').length]), a); assert.equal(w.sync().prefs.shop_day, 'Saturday'); });
test('cooking takes the ingredients once, even if sent three times', () => {
  const w = kitchen(), o = op({ op: 'cook', meal: 'm1' });
  for (let i = 0; i < 3; i++) assert.deepEqual(w.sync([o]).refused, []);
  assert.deepEqual([w.food('chicken').qty, w.food('buckwheat').qty, w.food('tomatoes').qty], [400, 800, 400]);
  assert.equal(w.rows('Log').length, 4); assert.equal(w.sync().meals[0].cooked_on, T);
  assert.equal(w.rows('Meals')[0][2], 'chicken 400, buckwheat 100, tomatoes 200', 'the recipe is written back as it was');
});
test('restock, eat, bin', () => {
  const w = kitchen(); w.sync([op({ op: 'restock', foods: ['eggs', 'chicken'] }), op({ op: 'out', food: 'tomatoes', how: 'binned' }), op({ op: 'out', food: 'yoghurt', how: 'ate' })]);
  assert.equal(w.food('eggs').qty, 14); assert.equal(w.food('chicken').good_until, day(T, 2)); assert.equal(w.food('tomatoes').qty, 0); assert.equal(w.food('tomatoes').good_until, '');
  assert.deepEqual(w.rows('Log').map((r) => [r[3], r[4], Number(r[5])]), [['bought', 'eggs', 10], ['bought', 'chicken', 1000], ['binned', 'tomatoes', 600], ['ate', 'yoghurt', 3]]);
});
test('a habit change alters the pack and can be undone', () => { const w = kitchen(); w.sync([op({ op: 'decide', review: 'r3', on: true })]); assert.deepEqual([w.food('eggs').pack, w.food('eggs').price], [20, 1750]); w.sync([op({ op: 'decide', review: 'r3', on: false })]); assert.deepEqual([w.food('eggs').pack, w.food('eggs').price], [10, 900]); assert.match(w.rows('Reviews')[2][7], /"set"/); });
test('bad changes are refused and change nothing', () => {
  const w = kitchen(), was = JSON.stringify(w.sync().foods);
  const bad = [null, {}, op({ op: 'nope' }), op({ op: 'cook', meal: 'gone' }), op({ op: 'cook', meal: 'm1', day: '31.12' }), op({ op: 'out', food: 'eggs', how: 'sold' }), op({ op: 'out', food: '__proto__', how: 'ate' }), op({ op: 'restock', foods: [] }), op({ op: 'restock', foods: ['gone'] }), op({ op: 'order', text: '' }), op({ op: 'order', text: 'x'.repeat(8001) }), op({ op: 'decide', review: 'r3', on: 'yes' }), op({ op: 'decide', review: 'gone', on: true })];
  assert.equal(w.sync(bad).refused.length, bad.length); assert.equal(JSON.stringify(w.sync().foods), was); assert.equal(w.sync(Array(201).fill({})).ok, false);
});
test('order text starting with = or + is stored as text', () => { const w = kitchen(); w.sync([op({ op: 'order', text: '=IMPORTXML("x")' }), op({ op: 'order', text: '+7 milk' }), op({ op: 'order', text: "'quoted" })]); assert.deepEqual(w.rows('Orders').map((r) => r[2]), ['=IMPORTXML("x")', '+7 milk', "'quoted"]); assert.equal(w.sync().orders.length, 3); assert.equal(w.sync().orders[0].text, undefined); });
test('dates and numbers typed by hand still read', () => { const w = kitchen(), row = w.sheets.get('Foods').cells[1]; row[2] = '1 200,5'; row[6] = new Date('2026-12-30T00:00:00+05:00'); const f = w.food('eggs'); assert.deepEqual([f.qty, f.counted_on, f.price, w.food('nuts').good_until], [1200.5, '2026-12-30', 900, '']); assert.equal(w.food('cucumbers').per_day, ''); });
test('a copy goes back into an empty sheet and nowhere else', () => {
  const w = kitchen(); w.sync([op({ op: 'cook', meal: 'm1' }), op({ op: 'order', text: '=1+1 хлеб' }), op({ op: 'decide', review: 'r3', on: true })]);
  const copy = w.post({ action: 'export', apiToken: w.props.API_TOKEN }).copy, w2 = kitchen(true);
  assert.ok(w2.post({ action: 'restore', copy, apiToken: w2.props.API_TOKEN }).ok);
  const copy2 = w2.post({ action: 'export', apiToken: w2.props.API_TOKEN }).copy;
  for (const t of Object.keys(copy.tabs)) if (t !== 'Preferences') assert.deepEqual(copy2.tabs[t], copy.tabs[t], t);
  assert.match(w2.post({ action: 'restore', copy, apiToken: w2.props.API_TOKEN }).error, /already has data/);
  assert.ok(!JSON.stringify(copy).includes(PASS) && !JSON.stringify(copy).includes(w.props.API_TOKEN) && !JSON.stringify(copy).includes(w.props.SESSION_SECRET));
});
test('busy sheet answers instead of breaking', () => { const w = kitchen(); w.locked = true; assert.equal(w.sync().error, 'Busy, try again'); });

test('a lost reply does not cook twice', async () => { const w = kitchen(), d = device(w); await d.store.sync(); d.net.loseReply = 1; d.v().cook(); await d.store.sync(); assert.equal(d.store.label(), 'Offline, 1 waiting'); await d.store.sync(); stop(d); assert.equal(d.store.label(), 'Saved'); assert.equal(w.food('chicken').qty, 400); });
test('offline taps survive closing the page', async () => {
  const w = kitchen(), d = device(w); await d.store.sync(); d.net.up = false; d.v().cook(); d.v().rows.find((r) => r.name === 'Kefir').bin(); await d.store.sync(); stop(d);
  const d2 = device(w, d.storage); assert.equal(d2.v().rows.find((r) => r.name === 'Kefir').qty, 'Out'); await d2.store.sync(); assert.equal(w.food('kefir').qty, 0); assert.equal(w.food('chicken').qty, 400);
});
test('two devices add up', async () => { const w = kitchen(), a = device(w), b = device(w); await a.store.sync(); await b.store.sync(); a.net.up = b.net.up = false; a.v().rows.find((r) => r.name === 'Eggs').full(); b.v().rows.find((r) => r.name === 'Kefir').used(); await a.store.sync(); await b.store.sync(); a.net.up = b.net.up = true; await b.store.sync(); await a.store.sync(); stop(a); stop(b); assert.equal(w.food('eggs').qty, 14); assert.equal(w.food('kefir').qty, 0); assert.equal(a.store.state().foods.kefir.qty, 0); });
test('a refused change is shown and not lost', async () => { const w = kitchen(), d = device(w); await d.store.sync(); w.sheets.get('Meals').cells[1][7] = 'x'; const v = d.v(); w.sheets.get('Meals').cells[1][0] = 'gone'; v.cook(); await d.store.sync(); assert.equal(d.store.label(), 'Needs a look'); assert.equal(d.store.data.refused.length, 1); });
test('full storage says so', () => { const w = kitchen(), d = device(w); d.store.storage.setItem = () => { throw new Error('full'); }; d.store.tick('eggs'); assert.equal(d.store.label(), 'Storage full'); });
test('empty kitchen reads as empty, not as broken', async () => { const w = kitchen(true), d = device(w); await d.store.sync(); const v = d.v(); assert.equal(v.next.name, 'No meals yet'); assert.equal(v.canCook, false); v.cook(); assert.equal(d.store.waiting, 0); assert.ok(v.noStock && v.noTrends && v.noMeals && v.noSnacks); assert.equal(v.stockTitle, 'Nothing in stock yet'); });
test('what a meal is short of is always on the Buy list', async () => { const w = kitchen(); w.sheets.get('Foods').cells[2][2] = '100'; w.sheets.get('Foods').cells[2][7] = ''; const d = device(w); await d.store.sync(); const v = d.v(); assert.equal(v.meals[0].state, 'Needs chicken breast'); assert.ok(v.buy.some((b) => /^Chicken/.test(b.label))); });
test('four days in a row, across midnight and New Year', async () => {
  const w = kitchen(), d = device(w); await d.store.sync(); let now = new Date(2026, 11, 31, 23, 59); d.s.now = () => now;
  let v = d.v(); assert.equal(v.date, 'Thursday 31 December'); assert.equal(v.next.name, 'Chicken with buckwheat'); assert.match(v.next.why, /tomorrow/);
  now = new Date(2027, 0, 1, 0, 1); v = d.v(); assert.equal(v.date, 'Friday 1 January'); assert.match(v.next.why, /until today/); v.cook(); await d.store.sync();
  assert.equal(w.rows('Log')[0][2], '2027-01-01');
  now = new Date(2027, 0, 2, 2, 0); v = d.v(); assert.equal(v.rows.find((r) => r.name === 'Eggs').qty, 'Out?'); assert.equal(v.next.name, 'Nothing yet'); assert.equal(v.canCook, false); assert.ok(v.buy.some((b) => /^Tomatoes/.test(b.label))); assert.ok(v.buy.some((b) => /^Eggs/.test(b.label)));
  now = new Date(2027, 0, 3, 12); v = d.v(); assert.equal(v.date, 'Sunday 3 January'); v.buy.find((b) => /^Eggs/.test(b.label)).tick(); d.v().putAway(); await d.store.sync(); assert.equal(w.food('eggs').qty, 10); assert.equal(Object.keys(d.store.data.ticked).length, 0);
});
