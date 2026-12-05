export const categories = [
  { id: 'food', label: 'Food & Drink' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'transport', label: 'Transport' },
  { id: 'bills', label: 'Bills' },
  { id: 'fun', label: 'Entertainment' },
  { id: 'health', label: 'Health' },
  { id: 'other', label: 'Other' },
];

const categoriesById = new Map(categories.map(category => [category.id, category]));
export const categoryFor = id => categoriesById.get(id) ?? categoriesById.get('other');
const wholeAmount = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const exactAmount = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });

export function amount(cents, decimals = false) {
  const formatter = decimals || cents % 100 !== 0 ? exactAmount : wholeAmount;
  return `${cents < 0 ? '−' : ''}₹${formatter.format(Math.abs(cents) / 100)}`;
}

export function toDay(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function fromDay(day) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

export function shiftDay(day, delta) {
  const date = fromDay(day);
  date.setDate(date.getDate() + delta);
  return toDay(date);
}

export const dayLabel = day => shortDate.format(fromDay(day));
export const monthLabel = day => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(fromDay(day));
export const isDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && toDay(fromDay(day)) === day;
export const isExpense = record => record.direction !== 'deposit';
export const sum = records => records.reduce((total, record) => total + record.cents, 0);
export const during = (records, start, end) => records.filter(record => record.day >= start && record.day <= end);
export const descending = (a, b) => b.day.localeCompare(a.day) || b.createdAt - a.createdAt;

export function categoryTotals(records) {
  const totals = new Map();
  for (const record of records) {
    const id = categoryFor(record.category).id;
    totals.set(id, (totals.get(id) ?? 0) + record.cents);
  }
  return categories.map(category => ({ ...category, cents: totals.get(category.id) ?? 0 }))
    .filter(category => category.cents > 0)
    .sort((a, b) => b.cents - a.cents);
}

export function chartBuckets(records, today, days) {
  const count = days === 7 ? 7 : days === 30 ? 10 : 12;
  const first = shiftDay(today, 1 - days);
  const totals = new Map();
  for (const record of records) totals.set(record.day, (totals.get(record.day) ?? 0) + record.cents);
  return Array.from({ length: count }, (_, index) => {
    const offset = Math.floor(index * days / count);
    const lastOffset = Math.floor((index + 1) * days / count) - 1;
    const start = shiftDay(first, offset);
    const end = shiftDay(first, lastOffset);
    let cents = 0;
    for (let i = offset; i <= lastOffset; i++) cents += totals.get(shiftDay(first, i)) ?? 0;
    return { start, end, cents };
  });
}

export function chartCeiling(value) {
  if (value <= 0) return 100000;
  const scale = 10 ** Math.floor(Math.log10(value / 4));
  const step = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 10].find(size => 4 * size * scale >= value);
  return 4 * step * scale;
}

export function parseAmount(value) {
  if (!/^\d{1,7}(?:\.\d{0,2})?$/.test(value)) return 0;
  const [rupees, paise = ''] = value.split('.');
  return Number(rupees) * 100 + Number(paise.padEnd(2, '0'));
}

function demoRecords(today) {
  const recent = [
    [0, 54000, 'food', 'Blue Tokai Coffee'],
    [0, 38200, 'transport', 'Uber ride'],
    [1, 164900, 'shopping', 'Sunday Supply'],
    [2, 74900, 'bills', 'Internet bill'],
    [3, 32500, 'food', 'Lunch'],
    [4, 189900, 'food', 'Dinner out'],
    [5, 96000, 'fun', 'Cinema tickets'],
    [6, 110000, 'transport', 'Fuel'],
  ];
  const examples = {
    food: ['Groceries', 'Coffee and breakfast', 'Dinner out'],
    shopping: ['Weekend market', 'Home supplies', 'Stationery'],
    transport: ['Metro recharge', 'Cab ride', 'Fuel'],
    bills: ['Electricity bill', 'Mobile plan', 'Internet bill'],
    fun: ['Cinema tickets', 'Bookshop', 'Music subscription'],
    health: ['Pharmacy', 'Fitness class', 'Toiletries'],
    other: ['Postage', 'Gift', 'Printing'],
  };
  const mix = ['food', 'transport', 'shopping', 'food', 'bills', 'food', 'shopping', 'transport', 'fun', 'health', 'food', 'other'];
  for (let offset = 7; offset < 120; offset++) {
    if (offset % 5 === 2 || offset % 7 === 3) continue;
    const category = mix[(offset * 7 + Math.floor(offset / 5)) % mix.length];
    const cost = (category === 'bills' ? 1150 : 180) + (offset * 241 % 1580);
    recent.push([offset, cost * 100, category, examples[category][offset % 3]]);
    if (offset % 8 === 0) recent.push([offset, (300 + offset * 31 % 460) * 100, 'food', 'Groceries']);
  }
  return recent.map(([offset, cents, category, note], index) => ({
    id: `demo-${index}`, day: shiftDay(today, -offset), cents, category, note, createdAt: -index, sample: true,
  }));
}

export const storageKey = 'outflow.v1';

export function trackingStartFor(records, day) {
  return records.reduce((start, record) => !record.sample && record.day < start ? record.day : start, day);
}

function readGoals(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(goal => goal && typeof goal.id === 'string' && typeof goal.name === 'string' &&
    Number.isSafeInteger(goal.target) && goal.target > 0 && isDay(goal.deadline)).map(goal => ({
    ...goal,
    entries: Array.isArray(goal.entries) ? goal.entries.filter(entry => entry && isDay(entry.day) &&
      Number.isSafeInteger(entry.cents) && entry.cents !== 0) : [],
  }));
}

export function readState(today, key = storageKey) {
  try {
    const raw = localStorage.getItem(key);
    const saved = raw ? JSON.parse(raw) : null;
    if (Array.isArray(saved?.records)) {
      const records = saved.records.filter(record => record && typeof record.id === 'string' && isDay(record.day) &&
        Number.isSafeInteger(record.cents) && record.cents > 0);
      return {
        records,
        cloudBase: saved.cloudBase ?? null,
        dashboard: Array.isArray(saved.dashboard) || Array.isArray(saved.dashboard?.widgets) ? saved.dashboard : null,
        budget: Number.isSafeInteger(saved.budget) && saved.budget > 0 ? saved.budget : null,
        sampleBudget: saved.sampleBudget === true,
        sound: saved.sound !== false,
        appearance: ['light', 'dark', 'system'].includes(saved.appearance) ? saved.appearance : null,
        volume: Number.isFinite(saved.volume) ? Math.max(0, Math.min(100, saved.volume)) : 28,
        totalDays: [7, 30, 90].includes(saved.totalDays) ? saved.totalDays : 7,
        recurring: Array.isArray(saved.recurring) ? saved.recurring : [],
        days: [7, 30, 90].includes(saved.days) ? saved.days : 30,
        lastCategory: categoriesById.has(saved.lastCategory) ? saved.lastCategory : null,
        trackingStart: trackingStartFor(records, isDay(saved.trackingStart) && saved.trackingStart <= today ? saved.trackingStart : today),
        celebratedStreak: Number.isSafeInteger(saved.celebratedStreak) ? saved.celebratedStreak : 0,
        goals: readGoals(saved.goals),
      };
    }
  } catch { /* A blocked or malformed browser store can be replaced on the next successful save. */ }
  return {
    records: key === storageKey ? demoRecords(today) : [], budget: key === storageKey ? 3500000 : null, sampleBudget: key === storageKey, sound: true, volume: 28, days: 30, totalDays: 7, recurring: [], lastCategory: null,
    appearance: null, dashboard: null, trackingStart: today, celebratedStreak: 0, goals: [],
  };
}
