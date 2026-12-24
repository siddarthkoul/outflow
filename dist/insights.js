import { convert, convertedRecord, sourceCurrency } from './currency.js?v=23';
import { fromDay, isExpense, shiftDay, sum, toDay } from './model.js?v=29';

const calendarOrdinal = day => {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / 86400000;
};
export const daysBetween = (start, end) => calendarOrdinal(end) - calendarOrdinal(start);

export const monthStart = day => day.slice(0, 7) + '-01';

export function shiftMonth(day, offset) {
  const date = fromDay(monthStart(day));
  date.setMonth(date.getMonth() + offset);
  return toDay(date);
}

export function spendingTimeline(records, trackingStart, today) {
  const totals = new Map();
  const personal = new Map();
  for (const record of records) {
    if (!isExpense(record) || record.day < trackingStart || record.day > today) continue;
    totals.set(record.day, (totals.get(record.day) ?? 0) + convertedRecord(record));
    // Sample expenses can illustrate spending, but do not affect personal streaks.
    if (!record.sample) {
      if (!personal.has(record.day)) personal.set(record.day, []);
      personal.get(record.day).push(record);
    }
  }

  function period(from, to) {
    const start = from < trackingStart ? trackingStart : from;
    const end = to > today ? today : to;
    const count = Math.max(0, daysBetween(start, end) + 1);
    let cents = 0;
    for (let day = start; day <= end; day = shiftDay(day, 1)) cents += totals.get(day) ?? 0;
    return { start, end, count, cents };
  }

  function status(day) {
    if (day < trackingStart || day > today) return 'untracked';
    if (personal.has(day)) return 'spent';
    return day === today ? 'pending' : 'clear';
  }

  return {
    trackingStart, today, period, status,
    expensesOn: day => personal.get(day) ?? [],
    spendingDays: () => [...personal.keys()].sort(),
  };
}

export function chartBuckets(timeline, days, cycleStart = null) {
  const first = cycleStart ?? shiftDay(timeline.today, 1 - days);
  const span = cycleStart ? daysBetween(first, timeline.today) + 1 : days;
  const count = cycleStart ? Math.min(12, span) : days === 7 ? 7 : days === 30 ? 10 : 12;
  return Array.from({ length: count }, (_, index) => {
    const start = shiftDay(first, Math.floor(index * span / count));
    const end = shiftDay(first, Math.floor((index + 1) * span / count) - 1);
    return timeline.period(start, end);
  }).filter(bucket => bucket.count);
}

export function compareCompletedPeriods(timeline, days) {
  const end = shiftDay(timeline.today, -1);
  const start = shiftDay(end, 1 - days);
  const previousEnd = shiftDay(start, -1);
  const current = timeline.period(start, end);
  const previous = timeline.period(shiftDay(previousEnd, 1 - days), previousEnd);
  if (current.count !== days || previous.count !== days) return { status: 'insufficient' };
  if (!Number.isFinite(current.cents) || !Number.isFinite(previous.cents)) return { status: 'unavailable' };
  if (Math.abs(current.cents - previous.cents) <= Number.EPSILON * Math.max(current.cents, previous.cents) * 4) {
    return { status: 'change', percent: 0 };
  }
  if (!previous.cents) return { status: 'no-prior' };
  // Both windows contain the same number of days, so the percentage change
  // in the daily average is identical to the change in the total.
  const percent = (current.cents - previous.cents) * 100 / previous.cents;
  return Number.isFinite(percent) ? { status: 'change', percent } : { status: 'unavailable' };
}

export function streakStats(timeline) {
  const { trackingStart, today } = timeline;
  const month = monthStart(today);
  const firstOfCount = month < trackingStart ? trackingStart : month;
  let previous = shiftDay(trackingStart, -1);
  let longest = 0;
  let spentDays = 0;
  let spentThisMonth = 0;
  for (const day of timeline.spendingDays()) {
    longest = Math.max(longest, daysBetween(previous, day) - 1);
    previous = day;
    if (day === today) continue;
    spentDays++;
    if (day >= month) spentThisMonth++;
  }
  const current = Math.max(0, daysBetween(previous, today) - 1);
  return {
    current, longest: Math.max(longest, current),
    thisMonth: Math.max(0, daysBetween(firstOfCount, today) - spentThisMonth),
    total: Math.max(0, daysBetween(trackingStart, today) - spentDays),
  };
}

const monthNumber = day => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));

export function goalProgress(goal, today, currency) {
  const saved = sum(goal.entries, currency);
  const target = convert(goal.target, sourceCurrency(goal), currency);
  const remaining = Math.max(0, target - saved);
  const months = goal.deadline >= today ? monthNumber(goal.deadline) - monthNumber(today) + 1 : 0;
  return {
    saved, target, remaining, months, monthly: months ? remaining / months : 0,
    percentage: Number.isFinite(remaining) ? remaining ? Math.max(0, Math.min(99, Math.floor(saved * 100 / target))) : 100 : null,
    complete: remaining === 0,
  };
}
