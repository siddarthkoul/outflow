import test from 'node:test';
import assert from 'node:assert/strict';
import { readLabs } from '../dist/labs.js';
import { applyChanges, changesSince, decodeState, encodeState, fingerprint } from '../dist/sync-state.js';

const empty = { records: [], recurring: [], goals: [], budget: null };

test('only known Labs booleans are accepted and each preference syncs independently', async () => {
  assert.deepEqual(readLabs({ flo: false, waves: true, cursor: 'true', unknown: false }), { flo: false, waves: true });
  const original = await encodeState(empty);
  const baseline = await fingerprint(original);
  const deviceA = await encodeState({ ...empty, labs: { flo: false } });
  const deviceB = await encodeState({ ...empty, labs: { cursor: false, waves: true } });
  const merged = applyChanges(deviceA, changesSince(baseline, deviceB, await fingerprint(deviceB)));
  assert.deepEqual(decodeState(merged, empty).labs, { flo: false, cursor: false, waves: true });
  assert.deepEqual(decodeState(original, empty).labs, {});
});
