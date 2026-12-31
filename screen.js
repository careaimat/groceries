/* Turns the kitchen into what the four screens show. No storage and no network in here. */
(function (root) {
  'use strict';
  const Core = root.Core;
  const GREEN = '#2b662f', RED = '#a01f2c', BEET = '#681c42', INK = '#2a2320', AMBER = '#8a5200';
  const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const COUNT = ['No', 'One', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  // What each food is drawn with. The first match wins; anything unknown is plain oats.
  const LOOKS = [
    ['eggs', /\beggs?\b|яйц|жұмыртқа/i], ['buckwheat', /buckwheat|греч/i], ['pasta', /pasta|spaghetti|noodle|макарон|спагетти|лапша/i], ['rice', /\brice|рис|күріш/i],
    ['tomatoes', /tomato|томат|помидор|ketchup|кетчуп/i], ['cucumbers', /cucumber|zucchini|огур|кабач/i], ['carrots', /carrot|морков/i], ['peppers', /pepper|перец/i],
    ['potatoes', /potato|картоф/i], ['onions', /onion|garlic|лук|чеснок/i], ['greens', /cabbage|lettuce|spinach|broccoli|salad|herb|dill|parsley|капуст|салат|шпинат|брокколи|укроп|петруш|зелень/i],
    ['citrus', /orange|mandarin|lemon|citrus|апельсин|мандарин|лимон|цитрус/i], ['bananas', /banana|банан/i], ['apples', /apple|pear|яблок|груш|алма/i],
    ['fish', /fish|salmon|mackerel|herring|tuna|trout|рыб|лосос|скумбри|сельд|тунец|форел|балық/i], ['chicken', /chicken|turkey|курин|куриц|индей|тауық/i], ['beef', /beef|meat|mince|lamb|говяд|мяс|фарш|баран|(^|\s)ет$/i],
    ['yoghurt', /yog|йогурт/i], ['milk', /milk|kefir|cream|молок|кефир|сметан|сливк|сүт|айран/i], ['cheese', /cheese|сыр|творог|ірімшік/i], ['butter', /butter|сливочное масло/i],
    ['oil', /oil|honey|масло|мед|мёд/i], ['nuts', /nut|almond|орех|миндал|жаңғақ/i], ['beans', /bean|lentil|chickpea|фасол|чечевиц|нут/i], ['bread', /bread|toast|bun|хлеб|батон|булк|(^|\s)нан(\s|$)/i],
  ];
  const ALL = [...LOOKS.map((l) => l[0]), 'oats'];
  const lookOf = (food) => (ALL.includes(food.look) ? food.look : (LOOKS.find((l) => l[1].test(food.name)) || ['oats'])[0]);
  const picture = (look) => `./food/${ALL.includes(look) ? look : 'oats'}.webp`;

  const round = (n, p) => String(Math.round(n * 10 ** p) / 10 ** p);
  function amount(qty, unit) {
    if (unit === 'g') return qty >= 1000 ? `${round(qty / 1000, 1)} kg` : `${round(qty, 0)} g`;
    if (unit === 'ml') return qty >= 1000 ? (round(qty / 1000, 1) === '1' ? '1 litre' : `${round(qty / 1000, 1)} litres`) : `${round(qty, 0)} ml`;
    const n = round(qty, qty < 10 ? 1 : 0);
    return !unit || unit === 'pcs' ? n : `${n} ${n === '1' ? unit.replace(/s$/, '') : unit}`;
  }
  const money = (n) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0')}\u00a0₸`;
  const low = (name) => name.charAt(0).toLowerCase() + name.slice(1);
  const joined = (list) => list.join(', ');
  const haveHas = (names) => (names.length > 1 || /[^s]s$/i.test(names[0]) ? 'have' : 'has');

  class Screen {
    constructor(store, redraw) {
      Object.assign(this, { store, redraw, tab: 'today', open: null, act: null, cooking: false, fresh: false, packing: false, allFood: false, held: null, buzz: () => {}, openSync: () => {}, orderBox: () => null, saved: false });
      this.now = () => new Date();
    }
    today() { const d = this.now(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
    still() { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; }
    /** Saves the change at once, but shows the old picture until its animation has played. */
    play(ms, change, after) {
      if (this.held) return false;
      this.held = this.store.state();
      change();
      const end = () => { this.held = null; after(); this.redraw(); };
      if (this.still()) end(); else setTimeout(end, ms);
      this.redraw();
      return true;
    }
    go(tab) { this.tab = tab; this.redraw(); }

    renderVals() {
      const s = this.held || this.store.state(), day = this.today(), no = Core.dayNo(day), weekday = (no + 4) % 7;
      const store = this.store, change = (op) => store.change({ ...op, day });
      const foods = Object.values(s.foods).map((f) => ({ ...f, left: Core.left(f, day), ...Core.lasts(f, day), look: lookOf(f) }));
      const food = Object.fromEntries(foods.map((f) => [f.id, f]));
      const meals = Object.values(s.meals).sort((a, b) => (a.place || 0) - (b.place || 0) || a.name.localeCompare(b.name));
      const wanted = NAMES.findIndex((n) => n.toLowerCase() === String(s.prefs.shop_day || 'Saturday').trim().toLowerCase());
      const shopDay = wanted < 0 ? 6 : wanted, toShop = (shopDay - weekday + 7) % 7 || 7, shop = NAMES[shopDay];
      const enough = (need) => { const f = food[need.food]; return Boolean(f) && f.days > 0 && f.left > 0 && f.left >= (need.amount || 0) * 0.75; };
      const missing = (meal) => meal.needs.filter((n) => !enough(n)).map((n) => (food[n.food] ? food[n.food].name : n.food));
      const chip = (id) => { const f = food[id]; const has = Boolean(f) && f.days > 0; return { name: f ? f.name : id, has, miss: !has, src: picture(f ? f.look : 'oats'), fit: f && f.look === 'eggs' ? 'contain' : 'cover' }; };
      const soonest = (meal) => Math.min(99, ...meal.needs.map((n) => (food[n.food] && food[n.food].spoils ? food[n.food].days : 99)));
      const ready = meals.filter((m) => m.needs.length && !missing(m).length);
      const fresh = ready.filter((m) => m.cooked_on !== day).sort((a, b) => soonest(a) - soonest(b) || String(a.cooked_on || '').localeCompare(String(b.cooked_on || '')) || (a.place || 0) - (b.place || 0));
      const next = fresh[0] || ready[0];

      const reason = (meal) => {
        const f = meal.needs.map((n) => food[n.food]).filter((x) => x && x.spoils).sort((a, b) => a.days - b.days)[0];
        if (f && f.days === 1) return `The ${low(f.name)} ${/[^s]s$/.test(f.name) ? 'are' : 'is'} only good until today.`;
        if (f && f.days === 2) return `The ${low(f.name)} ${/[^s]s$/.test(f.name) ? 'are' : 'is'} only good until tomorrow.`;
        if (f && f.days < 7) return `It uses the ${low(f.name)} before ${/[^s]s$/.test(f.name) ? 'they spoil' : 'it spoils'}.`;
        return 'You have everything for it.';
      };
      const inMeal = (id) => meals.find((m) => m.needs.some((n) => n.food === id));
      const until = (f) => { const d = Core.dayNo(f.good_until) - no; return d < 0 ? 'Past its date' : d === 0 ? 'Good until today' : d === 1 ? 'Good until tomorrow' : d < 7 ? `Good until ${NAMES[(weekday + d) % 7]}` : ''; };
      const note = (f) => {
        const m = inMeal(f.id);
        return [f.note, f.left > 0 && Core.isDay(f.good_until) ? until(f) : '', m ? `Needed for ${low(m.name)}` : f.role === 'snack' ? 'One of your regular snacks' : '', !f.sure ? 'Going by how fast you usually finish it' : f.known ? '' : 'How long it lasts isn’t known yet'].filter(Boolean).map((t) => t.replace(/\.$/, '')).join('. ') + '.';
      };
      const order = foods.slice().sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
      const short = order.filter((f) => f.days < toShop).length;
      const list = order.filter((f) => f.regular !== 'no' && (f.days === 0 || (f.days < toShop && !f.spoils) || meals.some((m) => m.needs.some((n) => n.food === f.id && !enough(n)))));
      const ticks = store.data.ticked, ticked = list.filter((f) => ticks[f.id]);
      const priced = list.filter((f) => f.price > 0);
      const plenty = order.filter((f) => f.days >= 7 && f.left > 0).slice(-3).map((f) => low(f.name));
      const snacks = foods.filter((f) => f.role === 'snack').sort((a, b) => (b.days > 0) - (a.days > 0) || a.name.localeCompare(b.name));
      const gone = snacks.filter((f) => f.days === 0).map((f) => f.name);

      const button = (r) => { const on = Boolean(r.accepted_at); return { on, label: on ? r.done_label || r.ask_label : r.ask_label, bg: on ? BEET : 'rgba(255,255,255,.6)', ink: on ? '#ffffff' : BEET, line: on ? '#ffffff' : BEET, sew: on ? 'sew' : '', tap: () => { this.buzz('light'); change({ op: 'decide', review: r.id, on: !on }); } }; };
      const reviews = Object.values(s.reviews).sort((a, b) => String(b.month).localeCompare(String(a.month)) || (a.place || 0) - (b.place || 0));
      const latest = (type) => { const all = reviews.filter((r) => r.type === type); return all.filter((r) => r.month === all[0].month); };
      const check = latest('health')[0];
      const score = (r) => { const [name, pct, look] = r; return { name, pct: `${pct}%`, w: `${Math.min(100, pct)}%`, src: picture(look), ink: pct < 70 ? RED : pct < 90 ? AMBER : GREEN }; };
      const rest = check ? check.data.rest || [] : [], bit = rest.filter((r) => r[1] < 90).length;
      const waiting = Object.values(s.orders).filter((o) => !o.sorted_at).length;
      const line = (b) => ({ ...b, ink: b.bad ? RED : INK, isEggs: b.kind === 'eggs', isBar: b.kind !== 'eggs', eggs: Array.from({ length: Math.min(15, b.count || 0) }, () => ({ src: './food/egg.webp' })), src: picture(b.look), cls: ['bite', 'binned', 'pour'].includes(b.kind) ? b.kind : 'pour', turn: b.kind === 'binned', w: `${Math.max(0, Math.min(100, b.width || 0))}%` });
      const date = new Date(no * 864e5);

      return {
        isToday: this.tab === 'today', isStock: this.tab === 'stock', isBuy: this.tab === 'buy', isTrends: this.tab === 'trends',
        topCls: this.tab === 'today' ? 'beet' : 'linen',
        date: `${NAMES[weekday]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`, sync: store.label(), openSync: () => this.openSync(),
        tabs: [['today', 'Today'], ['stock', 'Stock'], ['buy', 'Buy'], ['trends', 'Trends']].map(([k, label]) => ({ label, on: this.tab === k, bar: this.tab === k ? BEET : 'transparent', ink: this.tab === k ? BEET : '#5c564f', go: () => this.go(k) })),

        next: next ? { name: next.name, why: reason(next), uses: next.needs.map((n) => chip(n.food)) }
          : meals.length ? { name: 'Nothing yet', why: 'Every meal is missing something. Check the Buy list.', uses: [] }
          : { name: 'No meals yet', why: 'Tell Claude a meal you like and it will show up here.', uses: [] },
        canCook: Boolean(next), cookLabel: this.cooking ? 'Cooked' : 'I cooked it', cookSew: this.cooking ? 'sew' : '', plate: this.cooking ? 'eaten' : '', heroIn: this.fresh ? 'rise' : '',
        cook: () => {
          if (!next) return;
          const ok = this.play(1050, () => { this.cooking = true; change({ op: 'cook', meal: next.id }); }, () => { this.cooking = false; this.fresh = true; setTimeout(() => { this.fresh = false; this.redraw(); }, 600); });
          if (ok) this.buzz('light');
        },
        mealsTitle: meals.length > 1 ? `Your ${COUNT[meals.length] || meals.length} meals` : 'Your meals', noMeals: !meals.length,
        meals: meals.map((m) => { const miss = missing(m); return { name: m.name, uses: m.needs.slice(0, 3).map((n) => chip(n.food)), state: !m.needs.length ? 'No ingredients yet' : miss.length ? `Needs ${joined(miss.map(low))}` : m.cooked_on === day ? 'Cooked, still ready' : 'Ready', ink: miss.length || !m.needs.length ? RED : GREEN }; }),
        noSnacks: !snacks.length, snackList: snacks.slice(0, 8).map((f) => chip(f.id)), snackGap: gone.length ? `${gone.slice(0, 3).join(', ')} ${haveHas(gone)} run out` : '',

        hasStock: foods.length > 0, noStock: !foods.length,
        stockTitle: !foods.length ? 'Nothing in stock yet' : short ? `${short} won’t last to ${shop}` : `All of it lasts to ${shop}`,
        week: Array.from({ length: 7 }, (_, i) => { const w = (weekday + i) % 7, on = i === toShop % 7 && toShop < 7; return { t: NAMES[w].slice(0, 2), ink: on ? BEET : '#5c564f', weight: on ? 700 : 500 }; }),
        shopLeft: `calc(${(toShop / 7) * 100}% - 2px)`,
        rows: order.map((f) => {
          const act = this.act && this.act.id === f.id ? this.act.how : '';
          const out = (how, anim, ms) => () => { if (this.play(f.days ? ms : 0, () => { this.act = f.days ? { id: f.id, how: anim } : null; change({ op: 'out', food: f.id, how }); }, () => { this.act = null; this.open = null; })) this.buzz(how === 'ate' ? 'bites' : 'medium'); };
          return {
            name: f.name, note: note(f), open: this.open === f.id, shown: f.days > 0, w: `${(Math.min(7, f.days) / 7) * 100}%`,
            qty: f.left > 0 ? amount(f.left, f.unit) : f.sure ? 'Out' : 'Out?', ink: f.days === 0 ? RED : INK,
            src: picture(f.look), egg: f.look === 'eggs', skin: f.look !== 'eggs', turn: f.spoils && f.days < 7, end: f.spoils && f.days < 7 ? 'turned' : f.days >= 7 ? 'goes' : 'bite', move: `drop ${act}`,
            toggle: () => { this.open = this.open === f.id ? null : f.id; this.redraw(); },
            full: () => { if (this.held) return; this.buzz('light'); this.act = { id: f.id, how: 'grow' }; change({ op: 'restock', foods: [f.id] }); setTimeout(() => { this.act = null; this.redraw(); }, 650); },
            used: out('ate', 'eat', 760), bin: out('binned', 'rot', 900),
          };
        }),

        buyTitle: list.length ? `Buy ${list.length} ${list.length === 1 ? 'thing' : 'things'}` : 'Nothing to buy', noList: !foods.length,
        total: priced.length ? `about ${money(priced.reduce((sum, f) => sum + f.price, 0))}` : '',
        buy: list.map((f) => {
          const on = Boolean(ticks[f.id]), m = inMeal(f.id);
          return { on, label: `${f.name}${f.pack > 0 ? `, ${amount(f.pack, f.unit)}` : ''}`, price: f.price > 0 ? money(f.price) : '', src: picture(f.look), fit: f.look === 'eggs' ? 'contain' : 'cover', struck: on ? 'struck' : '', row: on && this.packing ? 'packed' : '',
            why: (f.days > 0 ? 'Nearly out' : f.sure ? 'Out' : 'Probably out') + (m ? `, for ${low(m.name)}` : f.role === 'snack' ? ', a regular snack' : ''),
            tick: () => { if (this.packing) return; this.buzz('light'); store.tick(f.id); } };
        }),
        hasTicked: ticked.length > 0, putLabel: `Put ${ticked.length} in stock`,
        putAway: () => { const ids = ticked.map((f) => f.id); if (this.play(430, () => { this.packing = true; change({ op: 'restock', foods: ids }); }, () => { this.packing = false; store.untick(ids); })) this.buzz('medium'); },
        hasPlenty: plenty.length > 0, plenty: `${joined(plenty)}. You have enough for the week.`,
        inbox: waiting ? `${waiting} ${waiting === 1 ? 'order' : 'orders'} saved, waiting to be sorted` : 'Copy the order text from the app. It gets sorted later.',
        saveOrder: () => { const box = this.orderBox(), text = box ? box.value.trim() : ''; if (!text) return; this.buzz('light'); change({ op: 'order', text: text.slice(0, 8000) }); box.value = ''; },

        noTrends: !reviews.length, hasCheck: Boolean(check),
        health: check ? { title: check.title, score: check.data.score, hasScore: check.data.score > 0, low: (check.data.low || []).map(score), rest: rest.map(score), open: this.allFood, hasRest: rest.length > 0,
          fixes: latest('fix').filter((r) => r.month === check.month).map(button), toggle: () => { this.allFood = !this.allFood; this.redraw(); },
          more: this.allFood ? `Hide the other ${rest.length}` : `See the other ${rest.length}: ${bit ? `${bit} a bit low, ` : ''}${rest.length - bit} fine`,
          foot: `Share of the daily amount. Estimated from stock, receipts and photos${check.data.coverage ? `, which covered ${check.data.coverage}% of the month` : ''}. Not a medical test.` } : { low: [], rest: [], fixes: [] },
        trends: reviews.some((r) => r.type === 'habit') ? latest('habit').map((r) => ({ title: r.title, bars: (r.data.bars || []).map(line), ...button(r) })) : [],
      };
    }
  }
  root.GroceryScreen = { Screen, amount, lookOf, ALL };
})(typeof window === 'undefined' ? globalThis : window);
