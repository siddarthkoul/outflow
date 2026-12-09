import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetTotal } from '../dist/budget.js';
import { compareCompletedPeriods, spendingTimeline } from '../dist/insights.js';
import { shiftDay } from '../dist/model.js';
import { applyChanges, changesSince, decodeState, encodeState, fingerprint, mergeLegacy } from '../dist/sync-state.js';

const today = '2026-12-09';
const expense = (offset, cents) => ({ day: shiftDay(today, offset), cents, currency: 'INR' });

test('requires two complete windows for each filter and excludes all of today', () => {
  for (const days of [7, 30, 90]) {
    const records = [expense(-days * 2, 20000), expense(-days, 30000), expense(-1, 10000), expense(0, 900000)];
    const short = spendingTimeline(records, shiftDay(today, 1 - days * 2), today);
    assert.deepEqual(compareCompletedPeriods(short, days), { status: 'insufficient' });
    const exact = spendingTimeline(records, shiftDay(today, -days * 2), today);
    assert.deepEqual(compareCompletedPeriods(exact, days), { status: 'change', percent: 100 });
  }
});

test('keeps zero-spend days and distinguishes no prior spend, no change, and unavailable conversion', () => {
  const compare = records => compareCompletedPeriods(spendingTimeline(records, '2026-11-01', today), 7);
  assert.deepEqual(compare([expense(0, 1)]), { status: 'change', percent: 0 });
  assert.deepEqual(compare([expense(-1, 1)]), { status: 'no-prior' });
  assert.deepEqual(compare([expense(-8, 1)]), { status: 'change', percent: -100 });
  assert.deepEqual(compare([expense(-8, 50000), expense(-7, 50001)]), { status: 'change', percent: .002 });
  assert.deepEqual(compare([{ ...expense(-1, 1), currency: 'USD' }]), { status: 'unavailable' });
});

const row = (id, cents, createdAt) => ({ id, cents, createdAt, currency: 'INR' });
const base = {
  budget: 10000, budgetCurrency: 'INR', budgetAdjustments: [], budgetSettledAdjustments: [],
  records: [], recurring: [], goals: [], dashboard: null, trackingStart: '2026-11-01',
};

test('sync merges independent adjustments separately from transactions and preserves a subsequent edit', async () => {
  const original = await encodeState(base);
  const prior = await fingerprint(original);
  const add = await encodeState({ ...base, budgetAdjustments: [row('a', 1050, 1)] });
  const deduct = await encodeState({ ...base, budgetAdjustments: [row('b', -550, 2)] });
  const merged = applyChanges(add, changesSince(prior, deduct, await fingerprint(deduct)));
  const state = decodeState(merged, base);
  assert.equal(budgetTotal(state).total, 10500);
  assert.equal(state.records.length, 0);
  assert.ok(merged.has('budget:adjustment/a'));
  assert.ok(merged.has('budget:adjustment/b'));
  const edited = { ...state, budget: 25000, budgetSettledAdjustments: ['a', 'b'] };
  const reloaded = decodeState(await encodeState(edited), base);
  assert.equal(budgetTotal(reloaded).total, 25000);
  assert.equal(reloaded.budgetAdjustments.length, 2);
});

test('keeps concurrent overdrafts in history, supports an actual zero budget, and preserves the losing browser’s history', async () => {
  const conflict = { ...base, budgetAdjustments: [row('b', -6000, 2), row('a', -7000, 1)] };
  assert.deepEqual(budgetTotal(conflict), { total: 3000, unapplied: new Set(['b']) });
  const zero = decodeState(await encodeState({ ...base, budget: 0 }), base);
  assert.equal(zero.budget, 0);
  const merged = await mergeLegacy(base, { ...base, budget: 50000, budgetAdjustments: [row('c', 550, 3)] });
  assert.equal(budgetTotal(merged).total, 10000);
  assert.equal(merged.budgetAdjustments.length, 1);
});
