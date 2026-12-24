import { convert, validCurrency } from './currency.js?v=23';

const cycleId = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const isDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
};
const isAmount = value => Number.isSafeInteger(value) && value >= 0;
const isLimit = item => item && isAmount(item.amount) && (item.currency === null || validCurrency(item.currency));

export function isBudgetCycle(item) {
  return item && cycleId(item.id) && (item.previousId === 'legacy' || cycleId(item.previousId)) &&
    item.id !== item.previousId && isDate(item.startDay) && isAmount(item.startAt) && item.startAt <= 8.64e15 &&
    isLimit(item) && validCurrency(item.currency) && isAmount(item.carry) && isAmount(item.amount + item.carry) &&
    (item.previousBudget === null || (isLimit(item.previousBudget) && isDate(item.previousBudget.startDay)));
}

export function compareCycleStarts(a, b) {
  return a.startDay.localeCompare(b.startDay) || a.startAt - b.startAt;
}

export function orderedBudgetCycles(items) {
  const candidates = (Array.isArray(items) ? items : []).filter(isBudgetCycle)
    .sort((a, b) => compareCycleStarts(a, b) || a.id.localeCompare(b.id));
  const result = [];
  for (const cycle of candidates) {
    const previous = result.at(-1);
    if (cycle.previousId === (previous?.id ?? 'legacy') && (!previous || compareCycleStarts(previous, cycle) < 0)) {
      result.push(cycle);
    }
  }
  return result;
}

export function readCycleLimits(value) {
  return Object.fromEntries(Object.entries(value ?? {}).filter(([id, limit]) => cycleId(id) && isLimit(limit))
    .map(([id, limit]) => [id, {
      amount: limit.amount, currency: limit.currency,
      settledAdjustments: (Array.isArray(limit.settledAdjustments) ? limit.settledAdjustments : [])
        .filter(id => typeof id === 'string'),
    }]));
}

export function cycleBudgetState(state, cycle = state.budgetCycles?.at(-1)) {
  const adjustments = (state.budgetAdjustments ?? []).filter(item => (item.cycleId ?? null) === (cycle?.id ?? null));
  if (!cycle) return { ...state, budgetAdjustments: adjustments };
  const limit = state.budgetCycleLimits?.[cycle.id];
  return {
    budget: limit?.amount ?? cycle.amount + cycle.carry,
    budgetCurrency: limit?.currency ?? cycle.currency,
    budgetAdjustments: adjustments,
    budgetSettledAdjustments: limit?.settledAdjustments ?? [],
    sampleBudget: false,
  };
}

function beforeBoundary(record, boundary) {
  if (record.day !== boundary.startDay) return record.day < boundary.startDay;
  if (boundary.startAt === 0) return false;
  // Statements and scheduled expenses have a date, but no time of purchase.
  if (record.statementKey || record.id.startsWith('recurring:')) return true;
  return (record.createdAt ?? 0) <= boundary.startAt;
}

export function cycleRecords(records, start, end, today) {
  return records.filter(record => !record.sample && record.day <= today &&
    !beforeBoundary(record, start) && (!end || beforeBoundary(record, end)));
}

export function carryForward(limit, spending, from, to) {
  const remaining = limit - spending;
  if (!Number.isFinite(remaining)) return null;
  const carried = remaining <= 0 ? 0 : Math.round(convert(remaining, from, to));
  return isAmount(carried) ? carried : null;
}

export function isBudgetAdjustment(item) {
  return item && typeof item.id === 'string' && /^[\w-]{1,100}$/.test(item.id) &&
    Number.isSafeInteger(item.cents) && item.cents !== 0 &&
    Number.isSafeInteger(item.createdAt) && item.createdAt >= 0 && item.createdAt <= 8.64e15 &&
    validCurrency(item.currency) && (item.cycleId == null || cycleId(item.cycleId));
}

export function orderedBudgetAdjustments(items) {
  return (Array.isArray(items) ? items : []).filter(isBudgetAdjustment)
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export function budgetTotal(state) {
  const currency = state.sampleBudget ? 'INR' : state.budgetCurrency;
  const settled = new Set(state.budgetSettledAdjustments);
  const unapplied = new Set();
  let total = state.budget;
  for (const item of orderedBudgetAdjustments(state.budgetAdjustments)) {
    if (settled.has(item.id)) continue;
    const next = total + item.cents;
    if (total == null || item.currency !== currency || !Number.isSafeInteger(next) || next < 0) {
      // Two devices can approve deductions against the same funds. Keep both
      // entries in history but never silently overdraft the budget.
      unapplied.add(item.id);
    } else total = next;
  }
  return { total, unapplied };
}
