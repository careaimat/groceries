/* Puts the four screens on the page and connects them to the Google Sheet and to Telegram. */
(function () {
  'use strict';
  const CONN = 'groceries.v1.connection', HINT = 'groceries.v1.address';
  const $ = (id) => document.getElementById(id);
  const isApi = (url) => /^https:\/\/script\.google\.com\/(a\/)?macros\/[\w./-]+\/exec$/.test(String(url || '').trim());
  const get = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const put = (key, value) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage blocked: works until closed */ } };
  let conn = null;
  try { conn = JSON.parse(get(CONN) || 'null'); } catch { /* sign in again */ }
  if (!conn || !isApi(conn.api) || !conn.token) conn = null;

  /* ---------- the sheet ---------- */
  async function post(api, body) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 60000);
    try {
      const res = await fetch(api, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: stop.signal });
      return await res.json();
    } catch { throw new Error('Google could not be reached'); } finally { clearTimeout(timer); }
  }
  let tg = null;
  async function send(action, payload) {
    const used = conn;
    let reply = await post(used.api, { action, token: used.token, ...payload });
    if (reply.code === 'AUTH_REQUIRED' && tg) {
      // Inside Telegram a session renews itself
      const fresh = await post(used.api, { action: 'telegram', initData: tg.initData });
      if (fresh.ok && conn === used) { connect(used.api, fresh.token); reply = await post(used.api, { action, token: fresh.token, ...payload }); }
    }
    return reply;
  }
  function connect(api, token) { conn = { api, token }; put(CONN, JSON.stringify(conn)); put(HINT, api); }

  /* ---------- the screens ---------- */
  const store = new GroceryStore.Store({ storage: { getItem: get, setItem: (key, value) => localStorage.setItem(key, value), removeItem: (key) => put(key, null) }, send, connected: () => Boolean(conn), onChange: () => { queue(); showSync(); } });
  const show = LineView.mount($('page'), $('stage'));
  let waiting = 0, screen = null, lastTab = 'today', paint = () => {};
  function draw() {
    waiting = 0;
    show(screen.renderVals());
    if (screen.tab !== lastTab) { lastTab = screen.tab; $('scroll').scrollTop = 0; paint(); }
  }
  function queue() { if (!waiting && screen) waiting = requestAnimationFrame(draw); }
  screen = new GroceryScreen.Screen(store, queue);
  screen.openSync = openSync;
  screen.orderBox = () => $('order');
  screen.buzz = (kind) => { try { if (navigator.vibrate) navigator.vibrate(kind === 'bites' ? [12, 220, 12, 220, 12] : 12); } catch { /* no vibration here */ } };
  function wake() { if (document.visibilityState !== 'visible') return; queue(); store.sync(); }
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('storage', (e) => { if (e.key === GroceryStore.KEY) { store.read(); queue(); } });
  setInterval(queue, 30000); // a new day changes what is left

  /* ---------- the Google Sheet window ---------- */
  const box = $('sync');
  let leaving = false;
  function showSync(message) {
    if (!box.open) return;
    const again = store.status === 'denied', refused = store.data.refused.length;
    $('sync-connect').hidden = Boolean(conn) && !again;
    $('sync-now').hidden = !conn || again;
    $('sync-export').hidden = !conn || again;
    $('sync-now').textContent = refused ? 'Try again' : 'Save now';
    $('sync-leave').textContent = leaving ? (store.waiting || refused || !conn ? 'Yes, clear it. Unsaved changes are lost' : 'Yes, clear this device') : conn ? 'Disconnect and clear this device' : 'Clear this device';
    const host = conn ? `script.google.com, ending ${conn.api.slice(-13, -5)}` : '';
    $('sync-info').textContent = message || (refused ? `${refused} change${refused === 1 ? '' : 's'} not accepted by the sheet: ${store.data.refused[0].error}. Still kept on this device.`
      : again ? 'Your sign-in ended. Type your passphrase to go on. Nothing is lost.'
      : !conn ? 'Connect your Google Sheet to see your kitchen here.'
      : store.status === 'offline' ? `${store.error}. ${store.waiting ? `${store.waiting} waiting to be saved. ` : ''}It keeps trying by itself.`
      : store.waiting ? `Saving to ${host}` : `Everything is saved. Connected to ${host}`);
  }
  function openSync() {
    leaving = false;
    $('sync-api').value = conn ? conn.api : get(HINT) || '';
    $('sync-pass').value = '';
    if (!box.open) box.showModal();
    showSync();
  }
  $('sync-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($('sync-connect').hidden) return;
    const api = $('sync-api').value.trim();
    if (!isApi(api)) { showSync('That address should start with https://script.google.com and end with /exec'); return; }
    $('sync-go').disabled = true;
    showSync('Connecting');
    try {
      const reply = await post(api, { action: 'unlock', passphrase: $('sync-pass').value });
      if (!reply.ok) { showSync(reply.error || 'That did not work'); return; }
      $('sync-pass').value = '';
      connect(api, reply.token);
      store.setStatus('ok');
      showSync();
      await store.sync();
    } catch (err) { showSync(`${err.message}. Check the address and your connection.`); } finally { $('sync-go').disabled = false; }
  });
  $('sync-now').addEventListener('click', () => (store.data.refused.length ? store.retryRefused() : store.sync()));
  $('sync-close').addEventListener('click', () => box.close());
  $('sync-export').addEventListener('click', async () => {
    $('sync-export').disabled = true;
    try {
      const reply = await send('export', {});
      if (!reply.ok) throw new Error(reply.error);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(reply.copy, null, 1)], { type: 'application/json' }));
      a.download = `groceries-${screen.today()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      if (store.waiting) showSync(`The copy leaves out ${store.waiting} not saved yet.`);
    } catch (err) { showSync(`No copy was made. ${err.message}.`); } finally { $('sync-export').disabled = false; }
  });
  $('sync-leave').addEventListener('click', () => {
    if (!leaving) { leaving = true; showSync(); return; }
    conn = null;
    put(CONN, null);
    put(HINT, null);
    store.wipe();
    box.close();
  });

  /* ---------- Telegram ---------- */
  async function telegram() {
    let launched = /tgWebApp/.test(location.hash);
    try { launched = launched || /tgWebApp/.test(sessionStorage.getItem('__telegram__initParams') || ''); } catch { /* not in Telegram */ }
    if (!launched) return;
    await new Promise((done) => {
      const script = document.createElement('script');
      script.src = 'https://telegram.org/js/telegram-web-app.js';
      script.onload = script.onerror = done;
      setTimeout(done, 4000);
      document.head.append(script);
    });
    const app = window.Telegram && window.Telegram.WebApp;
    if (!app || !app.initData) return;
    tg = app;
    const call = (name, ...args) => { try { if (app[name]) app[name](...args); } catch { /* older Telegram */ } };
    call('ready');
    call('expand');
    call('disableVerticalSwipes'); // otherwise scrolling a list down closes the app
    if (/^(ios|android)/.test(app.platform)) call('requestFullscreen');
    paint = () => {
      call('setHeaderColor', screen.tab === 'today' ? '#681c42' : '#efede5');
      call('setBackgroundColor', '#efede5');
      call('setBottomBarColor', '#efede5');
    };
    paint();
    screen.buzz = (kind) => {
      const tap = () => { try { app.HapticFeedback.impactOccurred(kind === 'medium' ? 'medium' : 'light'); } catch { /* no vibration here */ } };
      tap();
      if (kind === 'bites') { setTimeout(tap, 230); setTimeout(tap, 460); }
    };
    const api = (conn && conn.api) || get(HINT);
    if (!conn && isApi(api)) {
      try {
        const reply = await post(api, { action: 'telegram', initData: app.initData });
        if (reply.ok) connect(api, reply.token);
      } catch { /* works on this device until the next opening */ }
    }
  }

  /* ---------- start ---------- */
  const url = new URL(location.href), offered = url.searchParams.get('api');
  if (offered !== null) {
    url.searchParams.delete('api');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }
  // A link may suggest an address once. It never replaces a sheet that is already connected.
  const invited = offered && isApi(offered) && !conn;
  if (invited) put(HINT, offered.trim());
  queue();
  telegram().then(() => {
    if (conn) store.sync();
    else if (invited && !tg) openSync();
    queue();
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (document.fonts) document.fonts.ready.then(queue);
})();
