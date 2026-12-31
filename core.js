/* The rules of the kitchen: what is left, what runs out, and what each tap changes.
   The same text sits in backend/Code.gs, so the page and the sheet always agree. A test compares them. */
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
if (typeof window !== 'undefined') window.Core = Core;
