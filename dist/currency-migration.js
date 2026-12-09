import { sourceCurrency, validCurrency } from './currency.js?v=23';

// Untagged data from the old denomination picker has no per-record provenance.
export function legacyAmounts(state) {
  const pending = [];
  for (const record of state.records) {
    if (!sourceCurrency(record)) pending.push({ key: 'record:' + record.id, label: record.merchant || record.note || 'Transaction', cents: record.cents, date: record.day });
  }
  if (state.budget != null && !state.sampleBudget && !validCurrency(state.budgetCurrency)) {
    pending.push({ key: 'budget', label: 'Monthly budget', cents: state.budget });
  }
  for (const item of state.recurring) {
    if (!sourceCurrency(item)) pending.push({ key: 'recurring:' + item.id, label: item.name, cents: item.cents });
  }
  for (const goal of state.goals) {
    if (!sourceCurrency(goal)) pending.push({ key: 'goal:' + goal.id, label: goal.name + ' target', cents: goal.target });
    goal.entries.forEach((entry, index) => {
      if (!sourceCurrency(entry)) pending.push({ key: 'entry:' + goal.id + '/' + (entry.id ?? index), label: goal.name + ' contribution', cents: entry.cents, date: entry.day });
    });
  }
  return pending;
}

export function tagLegacyAmounts(state, code, selected) {
  const tag = key => selected.has(key);
  const stamp = (item, key) => !validCurrency(item.currency) && (sourceCurrency(item) || tag(key))
    ? { ...item, currency: sourceCurrency(item) ?? code } : item;
  return {
    records: state.records.map(record => stamp(record, 'record:' + record.id)),
    budgetCurrency: state.budget != null && (state.sampleBudget || tag('budget')) && !validCurrency(state.budgetCurrency)
      ? state.sampleBudget ? 'INR' : code : state.budgetCurrency,
    recurring: state.recurring.map(item => stamp(item, 'recurring:' + item.id)),
    goals: state.goals.map(goal => {
      const stamped = stamp(goal, 'goal:' + goal.id);
      const entries = goal.entries.map((entry, index) => stamp(entry, 'entry:' + goal.id + '/' + (entry.id ?? index)));
      return entries.some((entry, index) => entry !== goal.entries[index]) ? { ...stamped, entries } : stamped;
    }),
  };
}

export function inferredLegacyAmounts(state) {
  const selected = state.currency ? new Set() : new Set(legacyAmounts(state).map(item => item.key));
  const known = state.records.some(record => !validCurrency(record.currency) && sourceCurrency(record)) ||
    (state.sampleBudget && state.budget != null && !validCurrency(state.budgetCurrency));
  return selected.size || known ? tagLegacyAmounts(state, 'INR', selected) : null;
}
