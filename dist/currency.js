import { createExchangeRates, isCurrencyCode } from './rates.js?v=23';

let storage;
try { storage = globalThis.localStorage; } catch { /* Some browsers block storage. */ }
export const exchangeRates = createExchangeRates({ storage });

const fallbackCodes = ['AUD', 'CAD', 'CHF', 'CNY', 'EUR', 'GBP', 'INR', 'JPY', 'SGD', 'USD'];
const codes = new Set(Intl.supportedValuesOf?.('currency') ?? fallbackCodes);
const names = new Intl.DisplayNames(['en'], { type: 'currency' });
const formats = new Map();
let current = 'INR';

export const validCurrency = isCurrencyCode;

export const displayCurrency = () => current;

export function setCurrency(code) {
  current = validCurrency(code) ? code : 'INR';
}

function currencyFormat(code) {
  if (!formats.has(code)) {
    const locale = code === 'INR' ? 'en-IN' : 'en-US';
    const symbol = new Intl.NumberFormat(locale, {
      style: 'currency', currency: code, currencyDisplay: 'narrowSymbol',
    }).formatToParts(0).find(part => part.type === 'currency')?.value ?? code;
    formats.set(code, {
      symbol,
      whole: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
      exact: new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      compact: new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 2 }),
    });
  }
  return formats.get(code);
}

export const currencySymbol = (code = current) => currencyFormat(code).symbol;

function prefix(symbol) {
  return /^[\p{L}]{3,}$/u.test(symbol) ? symbol + '\u00a0' : symbol;
}

// Stored amounts remain hundredths of a unit for every denomination.
export function amount(cents, decimals = false, code = current) {
  if (!Number.isFinite(cents)) return '—';
  const { symbol, whole, exact } = currencyFormat(code);
  const number = decimals || Math.abs(cents / 100 - Math.round(cents / 100)) > 1e-10 ? exact : whole;
  return (cents < 0 ? '−' : '') + prefix(symbol) + number.format(Math.abs(cents) / 100);
}

export function compactAmount(cents) {
  const { symbol, compact } = currencyFormat(current);
  return prefix(symbol) + compact.format(cents / 100);
}

export function availableCurrencies() {
  return [...new Set([...codes, ...exchangeRates.codes()])].filter(code => codes.has(code) || names.of(code) !== code)
    .map(code => ({ code, name: names.of(code), symbol: currencySymbol(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function sourceCurrency(item) {
  if (validCurrency(item?.currency)) return item.currency;
  return item?.sample || item?.statementKey ? 'INR' : null;
}

export function convert(cents, source, target = current) {
  if (!cents) return cents;
  return cents * exchangeRates.rate(source, target);
}

export function convertedRecord(record, target = current) {
  return convert(record.cents, sourceCurrency(record), target);
}

export function recordAmount(record, sign = 1) {
  const source = sourceCurrency(record);
  const cents = convertedRecord(record) * sign;
  if (Number.isFinite(cents)) return amount(cents);
  if (source) return amount(record.cents * sign, false, source) + ' ' + source;
  return new Intl.NumberFormat('en', { maximumFractionDigits: 2 }).format(sign * record.cents / 100) + ' (currency unverified)';
}
