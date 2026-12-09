import { validCurrency } from './currency.js?v=23';

export function isBudgetAdjustment(item) {
  return item && typeof item.id === 'string' && /^[\w-]{1,100}$/.test(item.id) &&
    Number.isSafeInteger(item.cents) && item.cents !== 0 &&
    Number.isSafeInteger(item.createdAt) && item.createdAt >= 0 && item.createdAt <= 8.64e15 &&
    validCurrency(item.currency);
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
