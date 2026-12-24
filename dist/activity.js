const activityInterval = 5 * 60 * 1000;

export function createActivityTracker(record) {
  let account = null;
  let lastAttempt = null;
  let unavailable = false;

  async function noteActivity() {
    if (!account || document.hidden || unavailable || !navigator.onLine) return;
    const key = 'outflow.activity-attempt:' + account;
    const now = Date.now();
    if (lastAttempt !== null && now >= lastAttempt && now - lastAttempt < activityInterval) return;
    let previous = lastAttempt;
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) previous = Math.max(previous ?? 0, Number(saved) || 0);
    } catch { /* The database still enforces the interval. */ }
    if (previous !== null && now >= previous && now - previous < activityInterval) return;
    lastAttempt = now;
    try { localStorage.setItem(key, String(now)); } catch { /* Keep the in-memory throttle. */ }
    const requestedAccount = account;
    try {
      const { error } = await record();
      if (requestedAccount === account && (error?.code === 'PGRST202' || error?.code === '42883')) unavailable = true;
    } catch { /* Activity tracking must not interfere with using OUTFLOW. */ }
  }

  document.addEventListener('visibilitychange', noteActivity);
  window.addEventListener('pageshow', noteActivity);
  window.addEventListener('focus', noteActivity);
  document.addEventListener('click', event => {
    if (event.isTrusted && event.target.closest('button, a[href], input, select, textarea, summary, [role="option"]')) {
      void noteActivity();
    }
  });
  document.addEventListener('input', event => { if (event.isTrusted) void noteActivity(); });
  document.addEventListener('wheel', event => { if (event.isTrusted) void noteActivity(); }, { passive: true });
  document.addEventListener('touchmove', event => { if (event.isTrusted) void noteActivity(); }, { passive: true });
  document.addEventListener('keydown', event => {
    if (event.isTrusted && !event.repeat && event.key === 'Enter') void noteActivity();
  });

  return {
    setAccount(next) {
      if (next === account) return;
      account = next;
      lastAttempt = null;
      unavailable = false;
      void noteActivity();
    },
  };
}
