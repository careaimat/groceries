// A made-up kitchen, written into the simulated sheet the way Claude writes rows by hand: all text.
const F = 'id name qty unit pack per_day counted_on good_until keeps_days price shop role regular look note'.split(' ');
export const day = (base, add) => new Date(Date.parse(`${base}T00:00:00Z`) + add * 864e5).toISOString().slice(0, 10);
export function fill(world, today) {
  const d = (n) => day(today, n);
  const put = (tab, titles, rows) => { const s = world.sheets.get(tab), head = s.cells[0]; rows.forEach((r) => { const line = head.map((t) => { const i = titles.indexOf(t); return i < 0 ? '' : r[i] ?? ''; }); const at = Math.max(1, s.getLastRow()); s.cells[at] = line; }); };
  put('Foods', F, [
    ['eggs', 'Eggs', '4', 'pcs', '10', '2', d(0), '', '', '900', '', '', '', '', ''],
    ['chicken', 'Chicken breast', '800', 'g', '1000', '', d(0), d(1), '3', '2600'],
    ['buckwheat', 'Buckwheat', '900', 'g', '800', '50', d(0), '', '', '700'],
    ['pasta', 'Pasta', '500', 'g', '500', '60', d(0), '', '', '650'],
    ['tomatoes', 'Tomatoes', '600', 'g', '1000', '150', d(0), d(3), '7', '1200'],
    ['cucumbers', 'Cucumbers', '0', 'g', '500', '', d(0), '', '6', '800'],
    ['yoghurt', 'Yoghurt', '3', 'pots', '4', '1', d(0), d(9), '12', '1400', '', 'snack'],
    ['nuts', 'Almonds', '0', 'g', '200', '20', d(0), '', '', '2100', '', 'snack'],
    ['kefir', 'Kefir', '1000', 'ml', '1000', '200', d(-2), d(4), '7', '620'],
  ]);
  put('Meals', ['id', 'name', 'needs', 'place'], [
    ['m1', 'Chicken with buckwheat', 'chicken 400, buckwheat 100, tomatoes 200', '1'],
    ['m2', 'Pasta with tomatoes', 'pasta 120, tomatoes 300', '2'],
    ['m3', 'Omelette with salad', 'eggs 3, cucumbers 200', '3'],
  ]);
  put('Reviews', ['id', 'month', 'type', 'title', 'data', 'ask_label', 'done_label', 'effect', 'place'], [
    ['r1', '2026-12', 'health', 'Two things ran low in December', JSON.stringify({ score: 85, coverage: 82, low: [['Calcium', 61, 'milk'], ['Omega-3', 34, 'fish']], rest: [['Fibre', 88, 'buckwheat'], ['Protein', 140, 'chicken']] }), '', '', '', '1'],
    ['r2', '2026-12', 'fix', 'Mackerel', '{}', 'Add mackerel once a week', 'Mackerel added', '', '2'],
    ['r3', '2026-12', 'habit', 'Eggs run out in five days', JSON.stringify({ bars: [{ k: 'Lasts', v: '5 days', kind: 'eggs', count: 10 }, { k: 'Binned', v: '300 g', kind: 'binned', look: 'tomatoes', width: 30, bad: true }] }), 'Buy 20 instead of 10', 'Buying 20', '{"food":"eggs","set":{"pack":20,"price":1750},"was":{"pack":10,"price":900}}', '1'],
  ]);
}
