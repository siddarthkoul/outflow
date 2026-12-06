import assert from 'node:assert/strict';
import test from 'node:test';
import { createExchangeRates, rateRefreshMs } from '../dist/rates.js';
import { amount, convert, exchangeRates, setCurrency } from '../dist/currency.js?v=23';
import { legacyAmounts, tagLegacyAmounts } from '../dist/currency-migration.js';
import { sum } from '../dist/model.js';
import { encodeState, decodeState } from '../dist/sync-state.js';

const quote = (code, rate, date = '2026-12-04') => ({ base: 'INR', quote: code, rate, date });
const response = rows => ({ ok: true, json: async () => rows });

test('refreshes once and falls back to cached quotes during failures and partial refreshes', async () => {
  const cache = new Map();
  const storage = { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) };
  let time = 100000000;
  let calls = 0;
  let fetch = async () => response([quote('USD', .0125), quote('EUR', .01)]);
  const options = { fetchRates: (...args) => { calls++; return fetch(...args); }, storage, now: () => time };
  const rates = createExchangeRates(options);
  assert.ok(Number.isNaN(rates.rate('INR', 'USD')));
  assert.equal(rates.rate('USD', 'USD'), 1);
  await Promise.all([rates.refresh(), rates.refresh()]);
  assert.equal(calls, 1);
  assert.equal(rates.rate('EUR', 'USD'), 1.25);
  time += rateRefreshMs + 1;
  fetch = async () => { throw new Error('offline'); };
  const offline = createExchangeRates(options);
  assert.equal(await offline.refresh(), false);
  assert.equal(offline.rate('EUR', 'USD'), 1.25);
  assert.equal(offline.status().unavailable, true);
  assert.equal(offline.status().stale, true);
  assert.equal(await offline.refresh(), false);
  assert.equal(calls, 2);
  fetch = async () => response([quote('USD', .02, '2026-12-05')]);
  await offline.refresh(true);
  assert.equal(offline.rate('EUR', 'USD'), 2);
  assert.equal(offline.quote('EUR').date, '2026-12-04');
});

test('rounds mixed-currency totals only when formatting and never changes the original values', async () => {
  const rates = createExchangeRates({ fetchRates: async () => response([quote('USD', .0125), quote('EUR', .01)]) });
  await rates.refresh();
  const records = [
    { cents: 10000, currency: 'INR' }, { cents: 101, currency: 'USD' }, { cents: 30, currency: 'EUR' },
  ];
  const totals = records.reduce((total, row) => total + row.cents * rates.rate(row.currency, 'USD'), 0);
  assert.equal(totals, 263.5);
  assert.equal(amount(totals, true, 'USD'), '$2.64');
  assert.equal(amount(3 * rates.rate('INR', 'USD') * 15, true, 'USD'), '$0.01');
  setCurrency('USD');
  assert.equal(sum([{ cents: 101, currency: 'USD' }]), 101);
  assert.ok(Number.isNaN(convert(100, null)));
  assert.equal(exchangeRates.rate('USD', 'USD'), 1);
  setCurrency('INR');
  assert.deepEqual(records.map(row => row.cents), [10000, 101, 30]);
});

test('tagging and sync preserve explicit originals and leave unverified data untouched', async () => {
  const state = {
    records: [
      { id: 'known', cents: 120, currency: 'EUR' }, { id: 'older', cents: 500 },
      { id: 'other', cents: 300 }, { id: 'bank', cents: 10000, statementKey: 'source' },
    ],
    budget: 20000, budgetCurrency: null, currency: 'USD', sampleBudget: false,
    recurring: [{ id: 'subscription', cents: 75, currency: 'GBP' }],
    goals: [{ id: 'trip', target: 500, currency: 'EUR', entries: [{ id: 'a', cents: 25 }] }],
  };
  const selected = new Set(['record:older', 'budget']);
  assert.deepEqual(legacyAmounts(state).map(item => item.key), ['record:older', 'record:other', 'budget', 'entry:trip/a']);
  const tagged = { ...state, ...tagLegacyAmounts(state, 'INR', selected) };
  assert.deepEqual(tagged.records.map(record => record.currency), ['EUR', 'INR', undefined, 'INR']);
  assert.equal(tagged.budgetCurrency, 'INR');
  assert.equal(tagged.records[1].cents, 500);
  assert.equal(state.records[1].currency, undefined);
  assert.deepEqual(tagLegacyAmounts(tagged, 'USD', selected).records, tagged.records);
  const synced = decodeState(await encodeState(tagged), {});
  assert.equal(synced.currency, 'USD');
  assert.equal(synced.budgetCurrency, 'INR');
  assert.equal(synced.recurring[0].currency, 'GBP');
  assert.equal(synced.goals[0].currency, 'EUR');
});
