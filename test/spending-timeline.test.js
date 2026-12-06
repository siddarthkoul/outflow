import assert from 'node:assert/strict';
import test from 'node:test';
import { chartBuckets, spendingTimeline, streakStats } from '../dist/insights.js';

const expense = (day, cents = 10000, extra = {}) => ({ day, cents, currency: 'INR', ...extra });

test('all ranges include silent days and clip dates before tracking and after today', () => {
  const timeline = spendingTimeline([
    expense('2026-11-27'), expense('2026-11-29', 35000),
    expense('2026-12-01', 15000), expense('2026-12-01', 40000, { direction: 'deposit' }),
    expense('2026-12-07'),
  ], '2026-11-28', '2026-12-06');
  for (const [days, count, cents] of [[7, 7, 15000], [30, 9, 50000], [90, 9, 50000]]) {
    const buckets = chartBuckets(timeline, days);
    assert.equal(buckets.reduce((sum, bucket) => sum + bucket.count, 0), count);
    assert.equal(buckets.reduce((sum, bucket) => sum + bucket.cents, 0), cents);
    assert.ok(buckets.some(bucket => bucket.cents === 0));
    assert.equal(buckets.at(-1).end, '2026-12-06');
  }
  assert.equal(timeline.period('2026-11-20', '2026-11-27').count, 0);
  assert.equal(timeline.period('2026-12-07', '2026-12-12').count, 0);
  assert.equal(timeline.status('2026-11-27'), 'untracked');
  assert.equal(timeline.status('2026-12-07'), 'untracked');
  assert.equal(timeline.status('2026-12-06'), 'pending');
  assert.deepEqual(streakStats(timeline), { current: 4, longest: 4, thisMonth: 4, total: 6 });
});

test('rebuilds history after edits and counts a silent day only after midnight', () => {
  const records = [expense('2026-12-02'), expense('2026-12-04', 10000, { sample: true })];
  const today = spendingTimeline(records, '2026-12-01', '2026-12-04');
  assert.deepEqual(streakStats(today), { current: 1, longest: 1, thisMonth: 2, total: 2 });
  const afterMidnight = spendingTimeline(records, '2026-12-01', '2026-12-05');
  assert.equal(streakStats(afterMidnight).current, 2);
  assert.equal(afterMidnight.status('2026-12-04'), 'clear');
  const edited = spendingTimeline([expense('2026-12-05')], '2026-12-01', '2026-12-05');
  assert.deepEqual(streakStats(edited), { current: 0, longest: 4, thisMonth: 4, total: 4 });
});

test('local calendar counting survives leap day and daylight saving boundaries', () => {
  const leap = spendingTimeline([], '2024-02-28', '2024-03-02');
  assert.equal(leap.period('2024-02-28', '2024-03-02').count, 4);
  assert.deepEqual(streakStats(leap), { current: 3, longest: 3, thisMonth: 1, total: 3 });
  for (const [start, today] of [['2026-03-07', '2026-03-10'], ['2026-10-31', '2026-11-03']]) {
    const timeline = spendingTimeline([], start, today);
    assert.equal(timeline.period(start, today).count, 4);
    assert.equal(streakStats(timeline).current, 3);
  }
});
