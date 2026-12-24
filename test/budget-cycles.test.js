import assert from 'node:assert/strict';
import test from 'node:test';
import { budgetTotal, carryForward, cycleBudgetState, cycleRecords, orderedBudgetCycles } from '../dist/budget.js?v=43';
import { exchangeRates } from '../dist/currency.js?v=23';
import { chartBuckets, daysBetween, spendingTimeline, streakStats } from '../dist/insights.js';
import { isExpense, sum } from '../dist/model.js';
import { applyChanges, changesSince, decodeState, encodeState, fingerprint } from '../dist/sync-state.js';

const first = {
  id: '10000000-0000-4000-8000-000000000001', previousId: 'legacy',
  startDay: '2026-12-24', startAt: 1000, amount: 50000, carry: 8000, currency: 'INR',
  previousBudget: { startDay: '2026-12-01', amount: 10000, currency: 'INR' },
};
const second = {
  ...first, id: '10000000-0000-4000-8000-000000000002', previousId: first.id,
  startAt: 2000, amount: 60000, carry: 0,
  previousBudget: { startDay: first.startDay, amount: 58000, currency: 'INR' },
};
const base = {
  records: [], recurring: [], goals: [], budget: 10000, budgetCurrency: 'INR',
  budgetAdjustments: [], budgetSettledAdjustments: [], trackingStart: '2026-12-01',
  days: 30, totalDays: 7,
};
const expense = (id, day, cents, createdAt, extra = {}) => ({ id, day, cents, createdAt, currency: 'INR', ...extra });

test('same-day resets partition transactions without changing historical ranges or streaks', () => {
  const records = [
    expense('legacy', first.startDay, 1500),
    expense('boundary', first.startDay, 500, first.startAt),
    expense('in-first', first.startDay, 2000, first.startAt + 1),
    expense('deposit', first.startDay, 300000, second.startAt, { direction: 'deposit' }),
    expense('in-second', first.startDay, 1000, second.startAt + 1),
    expense('bank', first.startDay, 100, second.startAt + 100, { statementKey: 'date-only' }),
    expense('future', '2026-12-31', 5000, 3000),
  ];
  const legacy = { startDay: base.trackingStart, startAt: 0 };
  const today = '2026-12-26';
  assert.deepEqual(cycleRecords(records, legacy, first, today).map(row => row.id), ['legacy', 'boundary', 'bank']);
  const middle = cycleRecords(records, first, second, today);
  assert.deepEqual(middle.map(row => row.id), ['in-first', 'deposit']);
  assert.equal(sum(middle.filter(isExpense)), 2000);
  const current = cycleRecords(records, second, null, today);
  const timeline = spendingTimeline(current, second.startDay, today);
  assert.deepEqual(timeline.period(second.startDay, today), { start: second.startDay, end: today, count: 3, cents: 1000 });
  assert.equal(chartBuckets(timeline, 'cycle', second.startDay).length, 3);
  const historical = spendingTimeline(records, base.trackingStart, today);
  assert.equal(historical.period('2026-12-20', today).cents, 5100);
  assert.equal(streakStats(historical).current, 1);
  assert.equal(daysBetween('2026-03-07', '2026-03-09'), 2);
});

test('backdated resets start at midnight and forks or reversed boundaries cannot become active', () => {
  const midnight = { ...first, startAt: 0 };
  const rows = [expense('old', '2026-12-23', 1000, 1000), expense('new', first.startDay, 2000, 0)];
  assert.deepEqual(cycleRecords(rows, midnight, null, first.startDay).map(row => row.id), ['new']);
  const fork = { ...second, id: '10000000-0000-4000-8000-000000000003', previousId: 'legacy' };
  const reversed = { ...second, startAt: 999 };
  assert.deepEqual(orderedBudgetCycles([fork, second, first]), [first, second]);
  assert.deepEqual(orderedBudgetCycles([reversed, first]), [first]);
});

test('carry forward clips overspending, rejects unknown rates and rounds mixed currency once', t => {
  t.mock.method(exchangeRates, 'rate', (from, to) => {
    if (from === 'INR' && to === 'USD') return .0125;
    return from && from === to ? 1 : NaN;
  });
  assert.equal(carryForward(10000, 3000, 'INR', 'INR'), 7000);
  assert.equal(carryForward(10000, 20000, 'INR', 'USD'), 0);
  assert.equal(carryForward(10000, 3000, 'INR', 'USD'), 88);
  assert.equal(carryForward(10000, NaN, 'INR', 'USD'), null);
  assert.equal(carryForward(10000, 0, null, 'USD'), null);
});

test('cycle and adjustment rows sync independently and legacy amounts and transactions survive', async () => {
  const original = { ...base, records: [expense('legacy', '2026-12-02', 2000)] };
  const before = await encodeState(original);
  const signature = await fingerprint(before);
  const afterReset = await encodeState({ ...original, budgetCycles: [first], days: 'cycle', totalDays: 'cycle' });
  const adds = await encodeState({ ...original, budgetCycles: [first], days: 'cycle', totalDays: 'cycle', budgetAdjustments: [
    { id: 'adjustment', cents: 750, currency: 'INR', createdAt: 3000, cycleId: first.id },
  ], budgetCycleLimits: { [first.id]: { amount: 65000, currency: 'INR', settledAdjustments: [] } } });
  const merged = applyChanges(afterReset, changesSince(await fingerprint(afterReset), adds, await fingerprint(adds)));
  const reloaded = decodeState(merged, base);
  assert.deepEqual(reloaded.records, original.records);
  assert.deepEqual(reloaded.budgetCycles, [first]);
  assert.equal(reloaded.budget, original.budget);
  assert.equal(budgetTotal(cycleBudgetState(reloaded)).total, 65750);
  const incomingReset = changesSince(signature, afterReset, await fingerprint(afterReset));
  assert.equal(incomingReset.has('transaction:legacy'), false);
  assert.equal(incomingReset.has('budget:monthly'), false);
  assert.equal(decodeState(applyChanges(before, incomingReset), base).totalDays, 'cycle');
});
