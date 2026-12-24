import { readState, storageKey, toDay } from './model.js?v=29';
import { applyChanges, changesSince, decodeState, encodeState, fingerprint, mergeLegacy } from './sync-state.js?v=29';

const redirectTo = location.origin + location.pathname;
const recoveryKey = 'outflow.password-recovery';

const legacyClaim = storageKey + ':migrated-to';
const accountKey = id => storageKey + ':' + id;

export function createCloud({ client, onAccount, onStatus, onRecovery }) {
  let account = null;
  let activeRun;
  let scheduled;
  let status = 'Sign in to sync OUTFLOW.';
  let busy = false;
  let recoveryUser;

  function report(message) {
    status = message;
    onStatus(status);
  }

  async function pull(id) {
    const rows = new Map();
    let cursor = '';
    while (true) {
      let query = client.from('outflow_sync_items').select('item_key,collection,payload')
        .eq('owner_id', id).order('item_key').limit(250);
      if (cursor) query = query.gt('item_key', cursor);
      const { data, error } = await query;
      if (error) throw error;
      for (const item of data) rows.set(item.item_key, item);
      if (!data.length) return rows;
      cursor = data.at(-1).item_key;
    }
  }

  async function reconcile(id) {
    if (account !== id) return;
    const key = accountKey(id);
    const today = toDay();
    const original = readState(today, key);
    const before = await encodeState(original);
    const baseline = original.cloudBase ?? await fingerprint(before);
    const remote = await pull(id);
    if (account !== id) return;

    const snapshot = await encodeState(readState(today, key));
    const signature = await fingerprint(snapshot);
    const outgoing = changesSince(baseline, snapshot, signature);
    for (const [itemKey, item] of snapshot) {
      if (item.collection === 'category' && !remote.has(itemKey)) outgoing.set(itemKey, item);
      if (!remote.size && item.collection === 'setting') outgoing.set(itemKey, item);
      if (itemKey.startsWith('transaction:bank-') && !baseline[itemKey] && remote.get(itemKey)?.payload) outgoing.delete(itemKey);
    }
    const rows = [...outgoing.values()].map(item => ({ ...item, owner_id: id }));
    for (let index = 0; index < rows.length && account === id; index += 200) {
      const { error } = await client.from('outflow_sync_items').upsert(rows.slice(index, index + 200), { onConflict: 'owner_id,item_key' });
      if (error) throw error;
    }
    if (account !== id) return;

    const synced = applyChanges(remote, outgoing);
    const defaults = readState(today, key + ':defaults');
    const authoritative = decodeState(synced, defaults);
    const syncedBase = await fingerprint(await encodeState(authoritative));

    // Preserve changes made while the network request was in flight.
    while (account === id) {
      const raw = localStorage.getItem(key);
      const latest = await encodeState(readState(today, key));
      const pending = changesSince(signature, latest, await fingerprint(latest));
      const merged = decodeState(applyChanges(synced, pending), defaults);
      if (account !== id) return;
      if (raw !== localStorage.getItem(key)) continue;
      const result = { ...merged, cloudBase: syncedBase };
      if (JSON.stringify(result) !== raw) {
        localStorage.setItem(key, JSON.stringify(result));
        onAccount(key);
      }
      if (pending.size) schedule();
      return;
    }
  }

  function sync() {
    if (!account) return Promise.resolve(false);
    if (activeRun) return activeRun;
    const id = account;
    const work = () => reconcile(id);
    const lock = navigator.locks ? navigator.locks.request('outflow-sync:' + id, work) : work();
    activeRun = lock.then(() => {
      if (account === id) report('Synced');
      return true;
    }).catch(error => {
      if (account === id) report(error.code === 'PGRST205' || error.code === '42P01'
        ? 'Run the OUTFLOW SQL migration in Supabase, then retry sync.'
        : 'Sync unavailable. Changes stay in this browser and will retry.');
      return false;
    }).finally(() => {
      activeRun = null;
      if (account && account !== id) void sync();
    });
    return activeRun;
  }

  function schedule() {
    if (!account) return;
    clearTimeout(scheduled);
    scheduled = setTimeout(() => {
      if (activeRun) void activeRun.then(schedule);
      else void sync();
    }, 450);
  }

  function selectAccount(user) {
    const next = user?.id ?? null;
    if (next === account && next) return;
    account = next;
    clearTimeout(scheduled);
    if (!next) {
      report('Sign in to sync OUTFLOW.');
      onAccount(null);
      return;
    }
    report('Connecting to Supabase…');
    onAccount(accountKey(next));
    void sync();
  }

  client.auth.onAuthStateChange((event, session) => {
    const user = session?.user;
    if (event === 'PASSWORD_RECOVERY' && user) {
      recoveryUser = user.id;
      try { sessionStorage.setItem(recoveryKey, user.id); } catch { /* Recovery still works in memory. */ }
    } else if (!user) {
      recoveryUser = undefined;
      try { sessionStorage.removeItem(recoveryKey); } catch { /* No stored recovery state. */ }
    } else if (event === 'INITIAL_SESSION') {
      try {
        if (sessionStorage.getItem(recoveryKey) === user.id) recoveryUser = user.id;
      } catch { /* No stored recovery state. */ }
    }
    setTimeout(() => {
      if (user && user.id === recoveryUser) onRecovery();
      else selectAccount(user);
    }, 0);
  });
  window.addEventListener('online', () => { void sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void sync(); });
  setInterval(() => { if (!document.hidden && navigator.onLine) void sync(); }, 30000);

  async function authenticate(mode, credentials) {
    if (busy) return '';
    busy = true;
    try {
      const result = mode === 'signup'
        ? await client.auth.signUp({ ...credentials, options: { emailRedirectTo: redirectTo } })
        : await client.auth.signInWithPassword(credentials);
      if (result.error) return result.error.message;
      if (!result.data.session) return 'Check your email for a confirmation link.';
      return '';
    } catch { return 'Could not connect to Supabase. Try again.'; }
    finally { busy = false; }
  }

  async function signInWithGoogle() {
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
    return error?.message ?? 'Redirecting to Google…';
  }

  async function requestPasswordReset(email) {
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
    return error?.message ?? 'If an account exists for that email, you’ll receive a reset link.';
  }

  async function updatePassword(password) {
    if (!recoveryUser) return 'Request a new password reset link.';
    const { data, error } = await client.auth.updateUser({ password });
    if (error) return error.message;
    recoveryUser = undefined;
    try { sessionStorage.removeItem(recoveryKey); } catch { /* No stored recovery state. */ }
    selectAccount(data.user);
    return '';
  }

  function canMigrate() {
    return Boolean(account && localStorage.getItem(storageKey) && !localStorage.getItem(legacyClaim));
  }

  async function migrate() {
    const id = account;
    if (!id || !canMigrate() || !(await sync()) || account !== id) return false;
    const key = accountKey(id);
    const snapshot = localStorage.getItem(key);
    const today = toDay();
    const merged = await mergeLegacy(readState(today, key), readState(today));
    if (account !== id || snapshot !== localStorage.getItem(key) || !canMigrate()) return false;
    localStorage.setItem(key, JSON.stringify(merged));
    localStorage.setItem(legacyClaim, id);
    onAccount(key);
    schedule();
    return true;
  }

  async function signOut() {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (!error) selectAccount(null);
    return error;
  }

  async function startBudgetCycle(cycle) {
    if (!account) throw new Error('No active account');
    const { error } = await client.rpc('start_outflow_budget_cycle', { cycle });
    if (error) throw error;
  }

  return { authenticate, signInWithGoogle, requestPasswordReset, updatePassword, canMigrate, migrate, schedule, signOut, sync,
    startBudgetCycle, getStatus: () => status };
}
