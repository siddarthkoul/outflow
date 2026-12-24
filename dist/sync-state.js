import { labOptions, readLabs } from './labs.js?v=29';
import { isBudgetAdjustment, isBudgetCycle, orderedBudgetAdjustments, orderedBudgetCycles, readCycleLimits } from './budget.js?v=43';
import { inferredLegacyAmounts } from './currency-migration.js?v=26';
import { categories } from './model.js?v=29';

const settingKeys = ['sound', 'volume', 'days', 'totalDays', 'lastCategory', 'trackingStart', 'celebratedStreak', 'appearance', 'currency'];
const canonical = value => Array.isArray(value) ? value.map(canonical) :
  value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const serialize = value => JSON.stringify(canonical(value));
const encoder = new TextEncoder();

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function encodeState(state) {
  const items = new Map();
  const put = (collection, id, payload) => {
    const item_key = collection + ':' + id;
    items.set(item_key, { item_key, collection, payload });
  };
  for (const record of state.records) {
    if (record.sample) continue;
    const id = record.statementKey ? 'bank-' + await digest(record.statementKey) : record.id;
    put('transaction', id, { ...record, id });
  }
  for (const category of categories) put('category', category.id, category);
  if (state.budget != null && !state.sampleBudget) put('budget', 'monthly', {
    amount: state.budget,
    ...(state.budgetCurrency ? { currency: state.budgetCurrency } : {}),
    ...(state.budgetSettledAdjustments?.length ? { settledAdjustments: [...new Set(state.budgetSettledAdjustments)].sort() } : {}),
  });
  for (const item of orderedBudgetAdjustments(state.budgetAdjustments)) put('budget', 'adjustment/' + item.id, item);
  for (const cycle of orderedBudgetCycles(state.budgetCycles)) put('budget', 'cycle/' + cycle.id, cycle);
  for (const [id, limit] of Object.entries(readCycleLimits(state.budgetCycleLimits))) put('budget', 'cycle-limit/' + id, limit);
  for (const [position, goal] of state.goals.entries()) {
    const { entries, ...details } = goal;
    put('goal', goal.id, { ...details, position: goal.position ?? position });
    entries.forEach((entry, index) => {
      const id = entry.id ?? 'legacy-' + index;
      put('contribution', goal.id + '/' + id, { ...entry, id, goalId: goal.id, position: entry.position ?? index });
    });
  }
  for (const [position, recurring] of state.recurring.entries()) put('recurring', recurring.id, { ...recurring, position: recurring.position ?? position });
  for (const key of settingKeys) {
    if (!['appearance', 'currency'].includes(key) || state[key]) put('setting', key, { value: state[key] });
  }
  for (const [key, value] of Object.entries(readLabs(state.labs))) put('setting', 'lab-' + key, { value });
  if (state.dashboard) put('dashboard', 'overview', { layout: state.dashboard });
  return items;
}

export async function fingerprint(items) {
  return Object.fromEntries(await Promise.all([...items].map(async ([key, item]) => [key, await digest(serialize(item.payload))])));
}

export function changesSince(baseline, current, signature) {
  const changed = new Map();
  for (const [key, item] of current) {
    if (baseline[key] !== signature[key]) changed.set(key, item);
  }
  for (const key of Object.keys(baseline)) {
    if (!current.has(key)) changed.set(key, { item_key: key, collection: key.split(':', 1)[0], payload: null });
  }
  return changed;
}

export function applyChanges(items, changes) {
  const result = new Map(items);
  for (const [key, item] of changes) {
    if (item.payload === null) result.delete(key);
    else result.set(key, item);
  }
  return result;
}

export function decodeState(items, defaults) {
  const state = { ...defaults, records: [], goals: [], recurring: [], budget: null, budgetAdjustments: [], budgetSettledAdjustments: [],
    budgetCycles: [], budgetCycleLimits: {}, labs: {}, dashboard: null, sampleBudget: false };
  const contributions = new Map();
  for (const item of items.values()) {
    if (!item.payload) continue;
    const { collection, item_key: key, payload } = item;
    if (collection === 'transaction') state.records.push(payload);
    if (collection === 'recurring') state.recurring.push(payload);
    if (collection === 'goal') state.goals.push({ ...payload, entries: [] });
    if (collection === 'budget' && key === 'budget:monthly') {
      state.budget = payload.amount;
      state.budgetCurrency = payload.currency ?? null;
      state.budgetSettledAdjustments = Array.isArray(payload.settledAdjustments)
        ? payload.settledAdjustments.filter(id => typeof id === 'string') : [];
    }
    if (key === 'budget:adjustment/' + payload.id && isBudgetAdjustment(payload)) state.budgetAdjustments.push(payload);
    if (key === 'budget:cycle/' + payload.id && isBudgetCycle(payload)) state.budgetCycles.push(payload);
    if (key.startsWith('budget:cycle-limit/')) {
      Object.assign(state.budgetCycleLimits, readCycleLimits({ [key.slice('budget:cycle-limit/'.length)]: payload }));
    }
    if (collection === 'dashboard' && key === 'dashboard:overview') state.dashboard = payload.layout;
    if (collection === 'contribution') {
      const { goalId, ...entry } = payload;
      if (!contributions.has(goalId)) contributions.set(goalId, []);
      contributions.get(goalId).push(entry);
    }
    const name = key.slice('setting:'.length);
    if (collection === 'setting' && settingKeys.includes(name)) state[name] = payload.value;
    if (collection === 'setting' && name.startsWith('lab-') && Object.hasOwn(labOptions, name.slice(4)) &&
        typeof payload.value === 'boolean') state.labs[name.slice(4)] = payload.value;
  }
  state.budgetAdjustments = orderedBudgetAdjustments(state.budgetAdjustments);
  state.budgetCycles = orderedBudgetCycles(state.budgetCycles);
  state.goals.sort((a, b) => a.position - b.position);
  state.recurring.sort((a, b) => a.position - b.position);
  for (const goal of state.goals) goal.entries = (contributions.get(goal.id) ?? []).sort((a, b) =>
    a.day.localeCompare(b.day) || (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.position - b.position);
  return state;
}

export async function mergeLegacy(current, legacy) {
  const from = await encodeState({ ...legacy, ...inferredLegacyAmounts(legacy) });
  const to = await encodeState(current);
  const existingBudget = to.get('budget:monthly');
  if (existingBudget) {
    // Preserve the account limit when bringing in another browser's budget history.
    const incomingIds = orderedBudgetAdjustments(legacy.budgetAdjustments)
      .filter(item => !item.cycleId && !to.has('budget:adjustment/' + item.id)).map(item => item.id);
    if (incomingIds.length) {
      existingBudget.payload.settledAdjustments = [...new Set([
        ...(existingBudget.payload.settledAdjustments ?? []), ...incomingIds,
      ])].sort();
    }
  }
  const hasAccountData = current.records.length > 0 || current.goals.length > 0 ||
    current.recurring.length > 0 || current.budget !== null || current.dashboard !== null || current.budgetCycles?.length > 0;
  for (const [key, item] of from) {
    if (current.budgetCycles?.length && (key.startsWith('budget:cycle/') ||
      key.startsWith('budget:cycle-limit/') || (item.collection === 'budget' && item.payload.cycleId))) continue;
    if (!to.has(key) || (!hasAccountData && item.collection === 'setting')) to.set(key, item);
  }
  const result = decodeState(to, current);
  result.trackingStart = [current.trackingStart, legacy.trackingStart].sort()[0];
  return result;
}
