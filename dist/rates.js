const endpoint = 'https://api.frankfurter.dev/v2/rates?base=INR';
const cacheKey = 'outflow.exchange-rates.v1';
export const rateRefreshMs = 6 * 60 * 60 * 1000;
const retryMs = 5 * 60 * 1000;

export function isCurrencyCode(code) {
  return typeof code === 'string' && /^[A-Z]{3}$/.test(code);
}

export function createExchangeRates({ fetchRates = globalThis.fetch, storage, now = Date.now } = {}) {
  let quotes = new Map();
  let refreshedAt = 0;
  let attemptedAt = -Infinity;
  let pending;
  let unavailable = false;

  function readQuotes(rows) {
    const result = new Map();
    for (const { base, quote, rate, date, fetchedAt } of rows) {
      if (base === 'INR' && isCurrencyCode(quote) && Number.isFinite(rate) && rate > 0 &&
          typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(fetchedAt) && fetchedAt <= now()) {
        result.set(quote, { base, quote, rate, date, fetchedAt });
      }
    }
    return result;
  }

  try {
    const cached = JSON.parse(storage?.getItem(cacheKey) ?? 'null');
    if (cached && Array.isArray(cached.quotes)) {
      quotes = readQuotes(cached.quotes);
      if (quotes.size && Number.isFinite(cached.refreshedAt) && cached.refreshedAt <= now()) refreshedAt = cached.refreshedAt;
    }
  } catch { /* A damaged or inaccessible cache starts empty. */ }

  function refresh(force = false) {
    if (pending) return pending;
    const time = now();
    if (!force && ((refreshedAt && time - refreshedAt < rateRefreshMs && !unavailable) ||
        time - attemptedAt < retryMs)) return Promise.resolve(false);

    attemptedAt = time;
    pending = (async () => {
      try {
        const response = await fetchRates(endpoint, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error('Exchange rates unavailable');
        const rows = await response.json();
        const fetchedAt = now();
        const next = readQuotes(rows.map(row => ({ ...row, fetchedAt })));
        if (!next.size) throw new Error('Exchange rates unavailable');
        // Keep the last successful quote for a currency omitted from a later response.
        for (const [code, quote] of next) {
          if (!quotes.has(code) || quote.date >= quotes.get(code).date) quotes.set(code, quote);
        }
        refreshedAt = fetchedAt;
        unavailable = false;
        try {
          storage?.setItem(cacheKey, JSON.stringify({ refreshedAt, quotes: [...quotes.values()] }));
        } catch { /* In-memory quotes still work. */ }
        return true;
      } catch {
        unavailable = true;
        return false;
      }
    })();
    void pending.then(() => { pending = undefined; });
    return pending;
  }

  function rate(from, to) {
    if (!isCurrencyCode(from) || !isCurrencyCode(to)) return NaN;
    if (from === to) return 1;
    const base = from === 'INR' ? 1 : quotes.get(from)?.rate;
    const quote = to === 'INR' ? 1 : quotes.get(to)?.rate;
    return quote / base;
  }

  return {
    refresh, rate,
    quote: code => quotes.get(code),
    codes: () => [...quotes.keys()],
    status: () => ({ refreshedAt, unavailable, stale: Boolean(refreshedAt && now() - refreshedAt >= rateRefreshMs) }),
  };
}
