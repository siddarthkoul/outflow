import { during, fromDay, isExpense, shiftDay, sum, toDay } from './model.js?v=10';

const calendarOrdinal = day => {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date) / 86400000;
};
const daysBetween = (start, end) => calendarOrdinal(end) - calendarOrdinal(start);

export const monthStart = day => day.slice(0, 7) + '-01';
export const personalExpenses = records => records.filter(record => !record.sample && isExpense(record));

export function shiftMonth(day, offset) {
  const date = fromDay(monthStart(day));
  date.setMonth(date.getMonth() + offset);
  return toDay(date);
}

export function streakDayStatus(day, trackingStart, today, spent) {
  if (day < trackingStart || day > today) return 'untracked';
  if (spent) return 'spent';
  return day === today ? 'pending' : 'clear';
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
