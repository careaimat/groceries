/* Keeps the last known kitchen on this device. Every tap waits in a queue until the
   Google Sheet confirms it, and is replayed on top of what the sheet says, so nothing is lost offline. */
(function (root) {
  'use strict';
  const Core = root.Core;
  const KEY = 'groceries.v1.data';
  const RETRY_MS = [2000, 5000, 15000, 30000, 60000];
  const BATCH = 50;
  const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('');
  const byId = (list) => Object.fromEntries((list || []).map((r) => [r.id, r]));
  const copy = (value) => JSON.parse(JSON.stringify(value));

  class Store {
    /** send(action, payload) resolves with the reply, or rejects when the network fails. */
    constructor({ storage, send, connected, onChange }) {
      Object.assign(this, { storage, send, connected, onChange, status: 'ok', error: '', fails: 0, epoch: 0 });
      this.read();
    }
    blank() { return { base: { foods: {}, meals: {}, reviews: {}, orders: {}, prefs: {} }, queue: [], refused: [], ticked: {}, seen: '' }; }
    read() {
      let saved = null;
      try { saved = JSON.parse(this.storage.getItem(KEY) || 'null'); } catch { /* unreadable: the sheet has it */ }
      if (saved || !this.data) this.data = { ...this.blank(), ...saved };
      this.view = null;
    }
    write() {
      this.view = null;
      try { this.storage.setItem(KEY, JSON.stringify(this.data)); this.full = false; } catch { this.full = true; }
      this.onChange();
    }
    /** The kitchen as it is now: what the sheet said, plus every tap it has not confirmed yet. */
    state() {
      if (this.view) return this.view;
      const now = copy(this.data.base);
      [...this.data.refused, ...this.data.queue].forEach((op) => Core.apply(now, op));
      return (this.view = now);
    }
    change(op) {
      this.read(); // another tab may have written since
      this.data.queue.push({ ...op, uid: newId(), at: new Date().toISOString() });
      this.write();
      this.sync();
    }
    tick(id) {
      this.read();
      if (this.data.ticked[id]) delete this.data.ticked[id]; else this.data.ticked[id] = true;
      this.write();
    }
    untick(ids) { this.read(); ids.forEach((id) => delete this.data.ticked[id]); this.write(); }

    get waiting() { return this.data.queue.length; }
    label() {
      if (this.full) return 'Storage full';
      if (!this.connected()) return 'Not connected';
      if (this.status === 'denied') return 'Sign in again';
      if (this.data.refused.length) return 'Needs a look';
      if (this.status === 'offline') return this.waiting ? `Offline, ${this.waiting} waiting` : 'Offline';
      return this.waiting || this.status === 'saving' ? 'Saving' : 'Saved';
    }
    setStatus(status, error = '') {
      if (status === this.status && error === this.error) return;
      this.status = status;
      this.error = error;
      this.onChange();
    }

    /** Sends what waits and fetches the kitchen. Only one runs at a time; callers share it. */
    sync() {
      if (!this.connected()) return Promise.resolve(false);
      this.again = true;
      if (!this.busy) this.busy = this.loop().finally(() => { this.busy = null; });
      return this.busy;
    }
    async loop() {
      clearTimeout(this.timer);
      while (this.again) {
        this.again = false;
        const epoch = this.epoch;
        this.read();
        const ops = this.data.queue.slice(0, BATCH);
        if (ops.length) this.setStatus('saving');
        let reply;
        try { reply = await this.send('sync', { ops }); } catch (err) { reply = { ok: false, error: err.message || 'No connection' }; }
        if (epoch !== this.epoch) return false; // disconnected meanwhile
        if (!reply.ok) {
          if (reply.code === 'AUTH_REQUIRED') { this.setStatus('denied', reply.error); return false; }
          this.setStatus('offline', reply.error);
          this.timer = setTimeout(() => this.sync(), RETRY_MS[Math.min(this.fails++, RETRY_MS.length - 1)]);
          return false;
        }
        this.fails = 0;
        this.settle(ops, reply);
        if (this.data.queue.length) this.again = true;
      }
      this.setStatus('ok');
      return true;
    }
    settle(sent, reply) {
      this.read();
      const refused = new Map((reply.refused || []).map((r) => [r.uid, r.error]));
      const done = new Set(sent.map((o) => o.uid));
      const data = this.data;
      sent.forEach((o) => { if (refused.has(o.uid)) data.refused.push({ ...o, error: refused.get(o.uid) }); });
      data.queue = data.queue.filter((o) => !done.has(o.uid));
      data.base = { foods: byId(reply.foods), meals: byId(reply.meals), reviews: byId(reply.reviews), orders: byId(reply.orders), prefs: reply.prefs || {} };
      data.seen = reply.now;
      Object.keys(data.ticked).forEach((id) => { if (!data.base.foods[id]) delete data.ticked[id]; });
      this.write();
    }
    retryRefused() {
      this.read();
      this.data.queue.unshift(...this.data.refused.map(({ error, ...op }) => op));
      this.data.refused = [];
      this.write();
      return this.sync();
    }
    wipe() {
      this.epoch++;
      clearTimeout(this.timer);
      try { this.storage.removeItem(KEY); } catch { /* nothing to remove */ }
      this.data = this.blank();
      Object.assign(this, { status: 'ok', error: '', fails: 0, again: false, view: null });
      this.onChange();
    }
  }
  root.GroceryStore = { Store, KEY };
})(typeof window === 'undefined' ? globalThis : window);
