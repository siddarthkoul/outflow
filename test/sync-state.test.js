import assert from 'node:assert/strict';
import test from 'node:test';
import { applyChanges, changesSince, decodeState, encodeState, fingerprint, mergeLegacy } from '../dist/sync-state.js';

const base = {
  records: [], recurring: [], goals: [], budget: null, dashboard: null, trackingStart: '2026-12-05',
  sound: true, days: 30, totalDays: 7, volume: 28, lastCategory: null, celebratedStreak: 0, sampleBudget: false,
};

test('migration keeps separate entries and deduplicates the same bank transaction', async () => {
  const bank = { day: '2026-12-04', statementKey: 'matching-original-bank-row', cents: 200, direction: 'deposit' };
  const current = { ...base, records: [{ ...bank, id: 'current', category: 'food' }], budget: 70000,
    goals: [{ id: 'trip', entries: [{ id: 'one', day: '2026-12-05', cents: 200 }] }] };
  const legacy = { ...base, records: [{ ...bank, id: 'local', category: 'other' }, { id: 'manual', day: '2026-12-03', cents: 123 },
    { id: 'example', sample: true }], goals: [{ id: 'trip', entries: [{ id: 'two', day: '2026-12-05', cents: 300 }] }] };
  const once = await mergeLegacy(current, legacy);
  const twice = await mergeLegacy(once, legacy);
  assert.deepEqual(once, twice);
  assert.equal(once.records.length, 2);
  assert.equal(once.records[0].category, 'food');
  assert.equal(once.goals[0].entries.length, 2);
  assert.equal(once.budget, 70000);
});

test('different writes merge, including tombstones and dashboard changes', async () => {
  const original = await encodeState({ ...base, records: [{ id: 'old', day: '2026-12-05', cents: 100 }] });
  const baseline = await fingerprint(original);
  const deviceA = await encodeState({ ...base, dashboard: { widgets: [{ id: 'total', visible: false }] } });
  const deviceB = await encodeState({ ...base, records: [{ id: 'old', day: '2026-12-05', cents: 100 }, { id: 'new', day: '2026-12-05', cents: 200 }] });
  const outgoing = changesSince(baseline, deviceA, await fingerprint(deviceA));
  assert.equal(outgoing.get('transaction:old').payload, null);
  const state = decodeState(applyChanges(deviceB, outgoing), base);
  assert.deepEqual(state.records.map(record => record.id), ['new']);
  assert.equal(state.dashboard.widgets[0].visible, false);
});
