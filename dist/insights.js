import { categoryTotals, during, fromDay, monthLabel, shiftDay, sum, toDay } from './model.js?v=5';

const calendarOrdinal = day => {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / 86400000;
};
const daysBetween = (start, end) => calendarOrdinal(end) - calendarOrdinal(start);
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const monthStart = day => day.slice(0, 7) + '-01';
export const personalExpenses = records => records.filter(record => !record.sample);

export function shiftMonth(day, offset) {
  const date = fromDay(monthStart(day));
  date.setMonth(date.getMonth() + offset);
  return toDay(date);
}

export function streakStats(records, trackingStart, today) {
  const spendingDays = [...new Set(during(records, trackingStart, today).map(record => record.day))].sort();
  const month = monthStart(today);
  const firstOfCount = month > trackingStart ? month : trackingStart;
  const completedThisMonth = Math.max(0, daysBetween(firstOfCount, today));
  let previous = shiftDay(trackingStart, -1);
  let longest = 0;

  for (const day of spendingDays) {
    longest = Math.max(longest, daysBetween(previous, day) - 1);
    previous = day;
  }

  const current = Math.max(0, daysBetween(previous, shiftDay(today, -1)));
  const spentThisMonth = spendingDays.filter(day => day >= month && day < today).length;
  return { current, longest: Math.max(longest, current), thisMonth: completedThisMonth - spentThisMonth };
}

export function recapPeriods(mode, trackingStart, today) {
  if (mode === 'year') {
    const first = Number(trackingStart.slice(0, 4));
    const last = Number(today.slice(0, 4));
    return Array.from({ length: last - first + 1 }, (_, index) => {
      const year = String(last - index);
      return { value: year, label: year };
    });
  }

  const periods = [];
  const earliest = monthStart(trackingStart);
  for (let day = monthStart(today); day >= earliest; day = shiftMonth(day, -1)) {
    periods.push({ value: day.slice(0, 7), label: monthLabel(day) });
  }
  return periods;
}

export function makeRecap(records, mode, period, trackingStart, today, { completeThrough = false } = {}) {
  const first = mode === 'year' ? period + '-01-01' : period + '-01';
  const last = mode === 'year' ? period + '-12-31' : shiftDay(shiftMonth(first, 1), -1);
  const start = first > trackingStart ? first : trackingStart;
  const end = last < today ? last : today;
  const expenses = during(records, start, end);
  const days = daysBetween(start, end) + 1;
  const openDay = end === today && !completeThrough;
  const completedDays = days - (openDay ? 1 : 0);
  const spent = sum(expenses);
  const distinctDays = new Set(expenses.map(record => record.day));
  const onWeekdays = Array(7).fill(0);
  const merchants = new Map();
  let biggest = null;

  for (const expense of expenses) {
    const weekday = fromDay(expense.day).getDay();
    onWeekdays[weekday] += expense.cents;
    if (!biggest || expense.cents > biggest.cents || (expense.cents === biggest.cents && expense.day > biggest.day)) biggest = expense;
    const label = typeof expense.merchant === 'string' ? expense.merchant.trim().replace(/\s+/g, ' ') : '';
    if (label) {
      const key = label.toLocaleLowerCase('en-IN');
      const prior = merchants.get(key);
      merchants.set(key, { label: prior?.label ?? label, cents: (prior?.cents ?? 0) + expense.cents });
    }
  }

  const topMerchant = [...merchants.values()].sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label))[0];
  const busiest = onWeekdays.indexOf(Math.max(...onWeekdays));
  const spentCompletedDays = distinctDays.size - (openDay && distinctDays.has(today) ? 1 : 0);
  return {
    period, mode, label: mode === 'year' ? period : monthLabel(first),
    count: expenses.length, total: spent, daily: Math.round(spent / days),
    biggest, topMerchant, category: categoryTotals(expenses)[0],
    days, spendingDays: distinctDays.size, noSpend: completedDays - spentCompletedDays,
    busiestDay: spent ? weekdays[busiest] : null,
    weekdayShare: spent ? Math.round(onWeekdays[busiest] * 100 / spent) : 0,
  };
}

const monthNumber = day => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));

export function goalProgress(goal, today) {
  const saved = sum(goal.entries);
  const remaining = Math.max(0, goal.target - saved);
  const months = goal.deadline >= today ? monthNumber(goal.deadline) - monthNumber(today) + 1 : 0;
  return {
    saved, remaining, months, monthly: months ? Math.ceil(remaining / months) : 0,
    percentage: remaining ? Math.min(99, Math.floor(saved * 100 / goal.target)) : 100,
    complete: remaining === 0,
  };
}
