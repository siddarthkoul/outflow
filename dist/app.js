import { createEffects } from './effects.js?v=30';
import { createCommandPalette } from './command-palette.js?v=29';
import { labOptions } from './labs.js?v=30';
import { animateMotion, animateTransactionUpdate, enter, flyAmount, leave, motionTiming, rollAmount } from './motion.js?v=29';
import { budgetTotal, carryForward, compareCycleStarts, cycleBudgetState, cycleRecords } from './budget.js?v=43';
import supabaseConfig from './supabase-config.js?v=11';
import { createCloud } from './cloud.js?v=29';
import { createActivityTracker } from './activity.js';
import { availableCurrencies, compactAmount, convert, currencySymbol, displayCurrency, exchangeRates,
  recordAmount, setCurrency, sourceCurrency, validCurrency } from './currency.js?v=23';
import { inferredLegacyAmounts, legacyAmounts, tagLegacyAmounts } from './currency-migration.js?v=26';
import { rateRefreshMs } from './rates.js?v=23';
import { icon } from './icons.js?v=29';
import {
  amount, categories, categoryFor, categoryTotals, chartCeiling,
  dayLabel, descending, during, fromDay, isDay, isExpense, monthLabel, parseAmount, readState,
  shiftDay, storageKey, sum, toDay, trackingStartFor,
} from './model.js?v=29';
import { playSound } from './sound.js?v=11';
import { createFeatures, featurePages } from './features.js?v=29';

import { createRecurring, collectDue } from './recurring.js?v=29';
import { createStatementImport } from './statement-import.js?v=29';
import { chartBuckets, compareCompletedPeriods, daysBetween, goalProgress, spendingTimeline, streakStats } from './insights.js?v=43';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const expenseDialog = $('#expense-dialog');
const budgetDialog = $('#budget-dialog');
const settingsDialog = $('#settings-dialog');
const toast = $('#toast');
const mainPages = {
  overview: { nav: 'Overview', title: 'Spending overview', icon: 'overview' },
  transactions: { nav: 'Transactions', title: 'Transactions', icon: 'receipt' },
  budget: { nav: 'Budget', title: 'Budget', icon: 'budget' },
  recurring: { nav: 'Recurring', title: 'Recurring expenses', icon: 'repeat' },
};
const pages = { ...mainPages, ...featurePages };
const mobileOverview = matchMedia('(max-width: 699px)');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const moneyAnimation = new WeakMap();
const renderedMarkup = new WeakMap();
let activeKey = supabaseConfig ? null : storageKey;
let cloud;
let state = readState(toDay(), activeKey);
let activity = { query: '', category: '', period: '' };
let renderedPage;
let renderedDate;
let draft;
let toastTimer;

const currentPage = () => {
  const page = location.hash.slice(1);
  return Object.hasOwn(pages, page) ? page : 'overview';
};
const hasSamples = () => state.sampleBudget || state.records.some(record => record.sample);
const audio = kind => { if (state.sound) playSound(kind, state.volume / 100); };

const effects = createEffects({ getInsight() {
  const today = toDay();
  const records = state.records.filter(record => !record.sample);
  const timeline = spendingTimeline(records, state.trackingStart, today);
  const streak = streakStats(timeline);
  if (streak.current > 1) return `${streak.current} completed days with no spending.`;
  const period = timeline.period(shiftDay(today, -7), shiftDay(today, -1));
  if (period.count === 7 && Number.isFinite(period.cents) && period.cents > 0) return `${amount(period.cents / 7)} per day over the last 7 completed days.`;
  return '';
} });

function applyLabs() {
  effects.apply(state.labs, Boolean(activeKey && !document.body.classList.contains('cloud-auth-required')));
}

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function button(label, options = {}) {
  const { action, symbol, style = 'secondary', classes = '', attributes = '', type = 'button' } = options;
  return `<button type="${type}" class="key-button ${style} ${classes}" ${action ? `data-action="${action}"` : ''} ${attributes}>
    ${symbol ? icon(symbol, 19) : ''}${label ? `<span>${label}</span>` : ''}
  </button>`;
}

function tile(category, classes = '') {
  return `<span class="category-icon ${classes}" data-category="${category.id}">${icon(category.id, 19)}</span>`;
}

function notify(message, symbol = 'check') {
  clearTimeout(toastTimer);
  toast.innerHTML = `${icon(symbol, 18)}<span>${escapeText(message)}</span>`;
  toast.classList.add('visible');
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 3300);
}

function commit(next = {}) {
  if (!activeKey) return false;
  const updated = { ...state, ...next };
  if (next.records) updated.trackingStart = trackingStartFor(updated.records, updated.trackingStart);
  try {
    localStorage.setItem(activeKey, JSON.stringify(updated));
    state = updated;
    cloud?.schedule();
    return true;
  } catch {
    notify('Browser storage is unavailable. Your changes could not be saved.', 'close');
    return false;
  }
}

function money(slug, value, options = {}) {
  const el = document.querySelector(`[data-money="${slug}"]`);
  if (!el) return;
  const { animate = false, decimals = false } = options;
  const previous = moneyAnimation.get(el);
  const final = amount(value, decimals);
  if (animate && previous?.rolling && previous.current === value && previous.label === final) return;
  cancelAnimationFrame(previous?.frame);
  const next = { current: previous?.current ?? value, frame: 0 };
  moneyAnimation.set(el, next);
  el.setAttribute('aria-label', Number.isFinite(value) ? final : 'Conversion unavailable');
  if (slug === 'total') el.classList.toggle('long-amount', final.length > 10);
  if (!animate || !previous || reducedMotion.matches || !Number.isFinite(value) || !Number.isFinite(previous.current) || previous.current === value) {
    next.current = value;
    if (el.textContent !== final) el.textContent = final;
    return;
  }

  if (effects.motion('advanced')) {
    next.current = value;
    next.label = final;
    next.rolling = true;
    rollAmount(el, amount(previous.current, decimals), final, value > previous.current, () => {
      if (moneyAnimation.get(el) === next) {
        el.textContent = final;
        next.rolling = false;
      }
    });
    return;
  }

  const start = performance.now();
  const { duration } = motionTiming('slow');
  const initial = previous.current;
  function draw(now) {
    const progress = Math.min(1, (now - start) / duration);
    next.current = initial + (value - initial) * (1 - (1 - progress) ** 3);
    el.textContent = amount(next.current, decimals);
    if (progress < 1 && el.isConnected) next.frame = requestAnimationFrame(draw);
    else el.textContent = final;
  }
  next.frame = requestAnimationFrame(draw);
}

const systemAppearance = matchMedia('(prefers-color-scheme: dark)');

function applyAppearance(preference = state.appearance ?? 'light') {
  document.documentElement.dataset.appearance = preference;
  const dark = preference === 'dark' || (preference === 'system' && systemAppearance.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').content = dark ? '#000000' : '#f5f5f5';
  for (const control of document.querySelectorAll('[data-action="toggle-theme"]')) {
    const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
    control.setAttribute('aria-label', label);
    control.title = label;
  }
  try { localStorage.setItem('outflow.appearance', preference); } catch { /* Storage may be unavailable. */ }
}

systemAppearance.addEventListener('change', () => {
  if (document.documentElement.dataset.appearance === 'system') applyAppearance('system');
});

const currencyPicker = $('#currency-picker');
const currencySearch = $('#currency-search');
let currencyChoices;
let currencyAnchor;
const legacyDialog = $('#currency-legacy');

function budgetCurrency() {
  const budget = cycleBudgetState(state);
  return budget.sampleBudget ? 'INR' : budget.budget !== null ? budget.budgetCurrency : displayCurrency();
}

const activeCycle = () => state.budgetCycles.at(-1);
const rangeOptions = [7, 30, 90, 'cycle'];
const selectedRange = kind => state[kind] === 'cycle' && !activeCycle() ? (kind === 'days' ? 30 : 7) : state[kind];

function prepareLegacyCurrency() {
  // The original INR-only app had no denomination preference. The old picker
  // could relabel an account, so an explicit preference makes untagged data ambiguous.
  const inferred = inferredLegacyAmounts(state);
  if (inferred) commit(inferred);
}

function renderRateNote() {
  const currency = displayCurrency();
  const rate = exchangeRates.quote(currency === 'INR' ? 'USD' : currency);
  const status = exchangeRates.status();
  const cached = status.unavailable || status.stale || (rate && rate.fetchedAt < status.refreshedAt);
  const stamp = rate?.fetchedAt ?? status.refreshedAt;
  const dateTime = stamp && new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(stamp);
  const latest = rate ? `1 INR ≈ ${new Intl.NumberFormat(undefined, { maximumSignificantDigits: 7 }).format(rate.rate)} ${rate.quote} · Rate date ${rate.date}`
    : currency === 'INR' ? 'INR is the reference currency.' : 'No rate available for ' + currency + '.';
  $('#currency-rate').textContent = latest + (dateTime ? ` ${cached ? 'Cached' : 'Updated'} ${dateTime}.` :
    status.unavailable ? ' Exchange rates are unavailable.' : ' Fetching exchange rates…');
  const pending = legacyAmounts(state).length;
  const review = $('#currency-review');
  review.hidden = !pending;
  review.textContent = `Verify original currency (${pending})`;
}

async function refreshRates(force = false) {
  const updated = await exchangeRates.refresh(force);
  if (activeKey && renderedPage && !document.body.classList.contains('cloud-auth-required') && updated) refreshPage(false);
  if (currencyPicker.matches(':popover-open')) {
    renderRateNote();
    if (updated) renderCurrencyOptions();
  }
}

function openLegacyReview() {
  const pending = legacyAmounts(state);
  if (!pending.length) return;
  currencyPicker.hidePopover();
  const choices = availableCurrencies();
  const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
  legacyDialog.innerHTML = `${modalHead('currency-legacy-title', 'Verify original currency')}
    <p class="feature-note">Select only amounts originally entered in the same currency. You can review a different group afterward. Amounts stay the same.</p>
    <form id="currency-legacy-form">
      <label class="detail-field">Original currency
        <select name="currency" required><option value="">Choose a currency</option>
          ${choices.map(({ code, name }) => `<option value="${code}">${code} · ${escapeText(name)}</option>`).join('')}
        </select></label>
      <label class="check-field"><input type="checkbox" id="currency-legacy-all"> Select all unverified amounts</label>
      <div class="currency-legacy-list">${pending.map(item => `
        <label class="currency-legacy-row"><input type="checkbox" name="item" value="${escapeText(item.key)}">
          <span>${escapeText(item.label)}${item.date ? `<small>${dayLabel(item.date)}</small>` : ''}</span>
          <strong>${number.format(item.cents / 100)}</strong>
        </label>`).join('')}</div>
      <p class="form-error" role="alert"></p>
      ${button('Verify selected amounts', { type: 'submit', style: 'primary' })}
    </form>`;
  legacyDialog.showModal();
}

legacyDialog.addEventListener('change', event => {
  if (event.target.id !== 'currency-legacy-all') return;
  for (const field of legacyDialog.querySelectorAll('[name="item"]')) field.checked = event.target.checked;
});

legacyDialog.addEventListener('submit', event => {
  event.preventDefault();
  const fields = new FormData(event.target);
  const code = fields.get('currency');
  const keys = new Set(fields.getAll('item'));
  const selected = new Set(legacyAmounts(state).filter(item => keys.has(item.key)).map(item => item.key));
  if (!selected.size || !validCurrency(code)) {
    legacyDialog.querySelector('[role="alert"]').textContent = 'Choose a currency and select at least one unverified amount.';
    return;
  }
  if (!commit(tagLegacyAmounts(state, code, selected))) return;
  legacyDialog.close();
  refreshPage();
  currencyAnchor?.focus({ preventScroll: true });
  notify('Original currencies verified');
});

function applyCurrency() {
  setCurrency(state.currency);
  const symbol = currencySymbol();
  const labelText = `Display currency: ${state.currency ?? 'INR'}`;
  if (currencyPicker.matches(':popover-open') && currencyAnchor?.getAttribute('aria-label') !== labelText) {
    currencyPicker.hidePopover();
  }
  for (const control of document.querySelectorAll('[data-action="currency-open"]')) {
    const glyph = control.firstElementChild;
    if (glyph.textContent !== symbol) {
      glyph.textContent = symbol;
      if (effects.motion('advanced')) enter(glyph, 'fast');
    }
    control.setAttribute('aria-label', labelText);
    control.title = labelText;
    control.classList.toggle('currency-code', symbol.length > 2);
  }

}

function renderCurrencyOptions() {
  const query = currencySearch.value.trim().toLowerCase();
  const current = state.currency ?? 'INR';
  const matches = currencyChoices.filter(({ code, name, symbol }) =>
    `${code} ${name} ${symbol}`.toLowerCase().includes(query));
  const options = $('#currency-options');
  options.innerHTML = matches.map(({ code, name, symbol }) => `
    <button type="button" class="currency-option" data-action="currency-select" data-code="${code}" aria-pressed="${code === current}" ${code !== 'INR' && code !== current && !exchangeRates.quote(code) ? 'disabled' : ''}>
      <span class="currency-symbol">${escapeText(symbol)}</span>
      <span class="currency-name">${escapeText(name)} <small>${code}</small></span>
      ${code === current ? icon('check', 16) : ''}
    </button>`).join('') || '<p class="empty-state" role="status">No matching currencies.</p>';
  options.scrollTop = 0;
}

function openCurrencyPicker(control) {
  if (currencyPicker.matches(':popover-open')) {
    currencyPicker.hidePopover();
    return;
  }
  currencyChoices ??= availableCurrencies();
  if (currencyAnchor) currencyAnchor.setAttribute('aria-expanded', 'false');
  currencyAnchor = control;
  currencySearch.value = '';
  renderRateNote();
  renderCurrencyOptions();
  positionCurrencyPicker();
  currencyPicker.showPopover();
  void refreshRates();
  control.setAttribute('aria-expanded', 'true');
  if (!matchMedia('(pointer: coarse)').matches || control.matches(':focus-visible')) {
    currencySearch.focus({ preventScroll: true });
  }
}

function positionCurrencyPicker() {
  const rect = currencyAnchor.getBoundingClientRect();
  const viewport = document.documentElement.clientWidth;
  const width = Math.min(320, viewport - 24);
  const left = Math.max(12, Math.min(rect.right - width, viewport - width - 12));
  currencyPicker.style.setProperty('--currency-left', left + 'px');
  currencyPicker.style.setProperty('--currency-top', Math.max(12, rect.bottom + 8) + 'px');
}

function saveCurrency(code) {
  if (!validCurrency(code) || (code !== displayCurrency() && code !== 'INR' && !exchangeRates.quote(code))) return;
  if ((state.currency ?? 'INR') !== code && !commit({ currency: code })) return;
  currencyPicker.hidePopover();
  refreshPage(false);
  if (effects.motion('advanced')) enter(view, 'fast');
  currencyAnchor?.focus({ preventScroll: true });
}

currencySearch.addEventListener('input', renderCurrencyOptions);
currencyPicker.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  currencyPicker.hidePopover();
  currencyAnchor?.focus({ preventScroll: true });
});
currencyPicker.addEventListener('toggle', () => {
  if (!currencyPicker.matches(':popover-open')) currencyAnchor?.setAttribute('aria-expanded', 'false');
});
window.addEventListener('resize', () => {
  if (!currencyPicker.matches(':popover-open')) return;
  if (currencyAnchor?.getClientRects().length) positionCurrencyPicker();
  else currencyPicker.hidePopover();
});

function dateRange(start, end) {
  if (start === end) return dayLabel(end);
  const startDate = fromDay(start);
  const endDate = fromDay(end);
  if (startDate.getFullYear() !== endDate.getFullYear()) {
    return `${dayLabel(start)} ${startDate.getFullYear()} – ${dayLabel(end)} ${endDate.getFullYear()}`;
  }
  if (startDate.getMonth() === endDate.getMonth()) return `${startDate.getDate()}–${dayLabel(end)}`;
  return `${dayLabel(start)} – ${dayLabel(end)}`;
}

function range(today = toDay(), days = selectedRange('days')) {
  if (days === 'cycle') return { today, start: activeCycle().startDay };
  const first = shiftDay(today, 1 - days);
  return { today, start: first < state.trackingStart ? state.trackingStart : first };
}

function renderShell(page) {
  const navLinks = items => Object.entries(items).map(([id, item]) =>
    `<a class="nav-link nav-${id}${id === page ? ' selected' : ''}" href="#${id}" aria-label="${item.nav}" ${id === page ? 'aria-current="page"' : ''}>
      ${icon(item.icon, 20)}<span>${item.shortNav ?? item.nav}</span>
    </a>`).join('');
  $('#navigation').innerHTML = navLinks(mainPages) + button('Add', {
    action: 'add', symbol: 'plus', style: 'primary', classes: 'mobile-add', attributes: 'aria-label="Add expense"',
  });
  $('#tools-navigation').innerHTML = navLinks(featurePages);
  const toolsButton = button('Tools', {
    action: 'tools', symbol: 'spark', attributes: 'aria-haspopup="dialog" aria-controls="tools-dialog"',
  });
  const themeLabel = document.documentElement.dataset.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  const themeButton = `<button type="button" class="key-button theme-toggle" data-action="toggle-theme" aria-label="${themeLabel}" title="${themeLabel}">
    <span class="theme-glyphs" aria-hidden="true"><span class="theme-moon">
      <svg class="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 15.9A9 9 0 0 1 8.1 3.2 9.1 9.1 0 1 0 20.8 15.9Z"/></svg>
    </span><span class="theme-sun">${icon('sun', 18)}</span></span>
  </button>`;
  const currencyButton = button(escapeText(currencySymbol()), {
    action: 'currency-open', classes: 'theme-toggle currency-toggle',
    attributes: 'aria-haspopup="dialog" aria-controls="currency-picker" aria-expanded="false"',
  });
  $('#mobile-tools').innerHTML = themeButton + currencyButton + toolsButton + button('', {
    action: 'settings', symbol: 'settings', classes: 'icon-button', attributes: 'aria-label="Settings" title="Settings"',
  });
  $('#rail-settings').innerHTML = button('Settings', { action: 'settings', symbol: 'settings', style: 'quiet' });
  $('#page-title').textContent = pages[page].title;
  document.title = `${pages[page].title} · OUTFLOW`;
  $('#page-actions').innerHTML = '<div class="desktop-tools">' + themeButton + currencyButton + toolsButton + '</div>' + button('Add expense', {
    action: 'add', symbol: 'plus', style: 'primary', classes: 'head-add', attributes: 'title="Add expense (N)"',
  });
  applyCurrency();
  renderMeta(page);
  effects.context();
}

// Keep unchanged content mounted so browser scroll anchors survive background refreshes.
function updateMarkup(element, markup) {
  if (renderedMarkup.get(element) === markup) return false;
  element.innerHTML = markup;
  renderedMarkup.set(element, markup);
  return true;
}

function renderMeta(page) {
  const { today, start } = range(toDay(), selectedRange('totalDays'));
  const label = page === 'overview' ? dateRange(start, today) : page === 'budget'
    ? activeCycle() ? dateRange(activeCycle().startDay, today) : monthLabel(today)
    : '';
  updateMarkup($('#page-meta'), (label ? `<span class="period">${icon('calendar', 17)}<span>${label}</span></span>` : '') +
    (hasSamples() && Object.hasOwn(mainPages, page) ? `<button type="button" class="sample-tag" data-action="settings">${label ? '' : icon('receipt', 15)} Sample data</button>` : ''));
}

function panelHeader(title, controls = '') {
  return `<header class="panel-head"><h2>${title}</h2>${controls}</header>`;
}

function rangeControl(kind, label) {
  return `<div class="ranges" data-filter="${kind}" role="group" aria-label="${label}">
    ${rangeOptions.map(days => `<button type="button" data-action="range" data-kind="${kind}" data-days="${days}" aria-label="${days === 'cycle' ? 'Budget cycle' : 'Last ' + days + ' days'}">${days === 'cycle' ? 'Cycle' : days + 'D'}</button>`).join('')}
  </div>`;
}

function renderOverview() {
  const cards = {
    total: `<section class="panel total-card" aria-labelledby="total-heading">
      <div class="total-copy">
        <div class="panel-head"><h2 id="total-heading">Total spending</h2>${rangeControl("totalDays", "Total spending range")}</div>
        <div class="total-number" data-money="total"></div>
        <div class="hero-footer spending-comparison" id="spend-comparison"></div>
      </div>
      <svg class="total-art" viewBox="0 0 640 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M-112 62 C3 62 54 43 126 43 S239 52 320 52 S441 43 514 43 S667 62 784 62 V160 H-112 Z"/>
        <path d="M-112 72 C3 72 54 53 126 53 S239 62 320 62 S441 53 514 53 S667 72 784 72 V160 H-112 Z"/>
        <path d="M-112 82 C3 82 54 63 126 63 S239 72 320 72 S441 63 514 63 S667 82 784 82 V160 H-112 Z"/>
      </svg>
    </section>`,
    average: `<section class="panel stat average">
      <span class="stat-icon">${icon('trend', 23)}</span>
      <div class="average-copy"><h2>Average daily spending</h2><div class="stat-number" data-money="average"></div>
        <div class="spending-comparison average-comparison" id="average-comparison"></div>
      </div>
      <span class="stat-detail" id="average-detail"></span>
    </section>`,
    today: `<section class="panel stat today">
      <span class="stat-icon">${icon('calendar', 23)}</span>
      <div><h2>Today’s spending</h2><div class="stat-number" data-money="today"></div></div>
      <span class="stat-detail" id="today-detail"></span>
    </section>`,
    trends: `<section class="panel trend-panel">
      ${panelHeader('Spending trends', rangeControl('days', 'Spending trends range'))}
      <div class="trend-subhead" id="trend-subhead"></div>
      <div class="chart" id="chart">
        <div class="chart-axis" id="chart-axis" aria-hidden="true"></div>
        <div class="chart-track">
          <div class="chart-grid" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
          <div class="chart-bars" id="chart-bars" role="group" aria-label="Spending by date"></div>
        </div>
      </div>
      <div class="chart-tooltip" id="chart-tooltip" role="status"></div>
    </section>`,
    categories: `<section class="panel categories-panel">
      ${panelHeader('Where my money goes')}
      <div id="category-summary"></div>
    </section>`,
    recent: `<section class="panel recent-panel">
      ${panelHeader('Recent transactions', '<a class="text-link" data-link="all-transactions" href="#transactions">View all</a>')}
      <div id="recent"></div>
    </section>`,
    budget: `<section class="panel budget-panel" id="budget-summary"></section>`,
    count: `<section class="panel stat">
      <span class="stat-icon">${icon('receipt', 22)}</span>
      <div><h2>Transaction count</h2><div class="stat-number" id="widget-transaction-count"></div></div>
      <span class="stat-detail" id="widget-count-detail"></span>
    </section>`,
    streaks: `<section class="panel" id="widget-streaks"></section>`,
    savings: `<section class="panel" id="widget-savings"></section>`,
  };
  const stats = ['today', 'average', 'budget', 'count'];
  const order = ['total', ...stats, 'trends', 'categories', 'streaks', 'savings', 'recent'];
  view.innerHTML = `<div class="overview-grid">${order.map(id =>
    `<div class="overview-card${stats.includes(id) ? ' overview-stat' : ''}" data-widget="${id}">${cards[id]}</div>`).join('')}</div>`;
  placeRecentTransactions();
  updateOverview();
}

function placeRecentTransactions() {
  const recent = view.querySelector('[data-widget="recent"]');
  if (!recent) return;
  if (mobileOverview.matches) view.querySelector('[data-widget="categories"]').before(recent);
  else recent.parentElement.append(recent);
}

mobileOverview.addEventListener('change', placeRecentTransactions);

function dashboardStreaks(timeline) {
  const { today } = timeline;
  const streak = streakStats(timeline);
  const start = shiftDay(today, -21 - ((fromDay(today).getDay() + 6) % 7));
  const labels = { untracked: 'Outside tracking dates', spent: 'Spending recorded', pending: 'In progress', clear: 'No spending' };
  const days = Array.from({ length: 28 }, (_, index) => {
    const day = shiftDay(start, index);
    const status = timeline.status(day);
    return `<span role="img" class="streak-preview-day ${status}" style="--tile-order:${index}" aria-label="${dayLabel(day)}, ${labels[status]}"
      title="${dayLabel(day)} · ${labels[status]}" ${day === today ? 'aria-current="date"' : ''}></span>`;
  });
  return `${panelHeader('No-spend streaks', '<a class="text-link" data-link="streaks" href="#streaks">View streaks</a>')}
    <div class="streak-preview-stats">${[['Current streak', streak.current], ['Longest streak', streak.longest]].map(([label, value]) =>
      `<div><strong>${value} ${value === 1 ? 'day' : 'days'}</strong><span>${label}</span></div>`).join('')}</div>
    <div class="streak-preview-calendar" role="group" aria-label="Last four calendar weeks">
      ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => `<span class="streak-preview-weekday" aria-hidden="true">${day}</span>`).join('')}
      ${days.join('')}
    </div>`;
}

function comparisonMarkup(result, days, compact = false) {
  if (result.status === 'insufficient') return '<span class="comparison-note">Not enough history to compare</span>';
  if (result.status === 'unavailable') return '<span class="comparison-note">Comparison unavailable</span>';
  const percent = result.percent;
  const direction = percent > 0 ? 'up' : percent < 0 ? 'down' : 'neutral';
  let chip = 'No prior spending';
  if (result.status === 'change') {
    const magnitude = Math.abs(percent);
    const value = magnitude ? (percent > 0 ? '+' : '−') + (magnitude < 1 ? '<1' : Math.round(magnitude).toLocaleString('en-IN')) : '0';
    chip = `<span class="change-direction ${direction}">${icon(direction === 'neutral' ? 'minus' : 'down', 14)}</span>${escapeText(value)}%`;
  }
  const label = compact ? `vs. prior ${days}D · completed` : `Completed days · vs. previous ${days} days`;
  return `<span class="change-chip">${chip}</span><span class="comparison-note">${label}</span>`;
}

function updateOverview(animate = false, scope = "all") {
  const today = toDay();
  const timeline = spendingTimeline(state.records, state.trackingStart, today);
  const cycle = activeCycle();
  const totalDays = selectedRange('totalDays');
  const days = selectedRange('days');
  const cycleItems = cycle && (totalDays === 'cycle' || days === 'cycle') ? cycleRecords(state.records, cycle, null, today) : [];
  const cycleTimeline = cycle && (totalDays === 'cycle' || days === 'cycle')
    ? spendingTimeline(cycleItems, cycle.startDay, today) : null;
  if (scope !== "days") {
    const inCycle = totalDays === 'cycle';
    const first = inCycle ? cycle.startDay : shiftDay(today, 1 - totalDays);
    const { start, count, cents: total } = (inCycle ? cycleTimeline : timeline).period(first, today);
    const todayRecords = during(state.records, today, today).filter(isExpense);
    const detail = inCycle ? `${count} cycle ${count === 1 ? 'day' : 'days'}` :
      count === totalDays ? `Last ${count} days` : `${count} tracked ${count === 1 ? 'day' : 'days'}`;
    money('total', total, { animate, decimals: true });
    money('average', count ? total / count : 0, { animate });
    money('today', sum(todayRecords), { animate });
    $('#average-detail').textContent = detail;
    $('#widget-transaction-count').textContent = (inCycle ? cycleItems : during(state.records, start, today)).length.toLocaleString('en-IN');
    $('#widget-count-detail').textContent = detail;
    $('#today-detail').textContent = `${todayRecords.length} ${todayRecords.length === 1 ? 'expense' : 'expenses'}`;

    const comparison = inCycle ? null : compareCompletedPeriods(timeline, totalDays);
    const cycleLabel = inCycle ? `<span class="comparison-note">Cycle since ${dayLabel(cycle.startDay)}</span>` : '';
    updateMarkup($('#spend-comparison'), cycleLabel || comparisonMarkup(comparison, totalDays));
    updateMarkup($('#average-comparison'), cycleLabel || comparisonMarkup(comparison, totalDays, true));

    renderMeta('overview');
  }

  for (const control of view.querySelectorAll('[data-filter]')) {
    const range = selectedRange(control.dataset.filter);
    control.style.setProperty('--range-count', cycle ? 4 : 3);
    control.style.setProperty('--active-index', rangeOptions.indexOf(range));
    for (const option of control.children) {
      option.hidden = option.dataset.days === 'cycle' && !cycle;
      option.setAttribute('aria-pressed', String(option.dataset.days === String(range)));
    }
  }
  if (scope !== "totalDays") {
    const inCycle = days === 'cycle';
    const trendTimeline = inCycle ? cycleTimeline : timeline;
    const period = trendTimeline.period(inCycle ? cycle.startDay : shiftDay(today, 1 - days), today);
    const trend = (inCycle ? cycleItems : during(state.records, period.start, period.end)).filter(isExpense);
    renderChart(trendTimeline, days, inCycle ? cycle.startDay : null);
    const categoriesChanged = renderCategorySummary(trend, period.cents, period.count);
    if (categoriesChanged && animate) animateMotion($('#category-summary'), [{ opacity: .65 }, { opacity: 1 }]);
  }
  if (scope !== "all") return;
  updateMarkup($('#recent'), transactionRows([...state.records].sort(descending).slice(0, 3)));
  updateMarkup($('#widget-streaks'), dashboardStreaks(timeline));
  const goals = $('#widget-savings');
  const previousGoalWidths = new Map([...goals.querySelectorAll('[data-preview-goal]')].map(meter =>
    [meter.dataset.previewGoal, meter.firstElementChild.style.width]));
  const goalsChanged = updateMarkup(goals, panelHeader('Savings goals', '<a class="text-link" data-link="savings" href="#savings">View goals</a>') +
    (state.goals.length ? `<ul class="widget-goals">${state.goals.slice(0, 3).map(goal => {
      const progress = goalProgress(goal, today);
      return `<li><div><div><strong>${escapeText(goal.name)}</strong><small>${monthLabel(goal.deadline)}</small></div><span>${amount(progress.saved)} / ${amount(progress.target)}</span></div>
        <div class="widget-goal-progress"><div class="budget-meter" data-preview-goal="${escapeText(goal.id)}" role="meter" aria-label="${escapeText(goal.name)}" aria-valuemin="0" aria-valuemax="100" ${progress.percentage === null ? 'aria-valuetext="Conversion unavailable"' : `aria-valuenow="${progress.percentage}"`}>
          <span style="width:${progress.percentage ?? 0}%"></span></div><span>${progress.percentage === null ? '—' : progress.percentage + '%'}</span></div></li>`;
    }).join('')}</ul>` : '<p class="empty-state">Create a savings goal to see its progress here.</p>'));
  if (goalsChanged && animate) {
    for (const meter of goals.querySelectorAll('[data-preview-goal]')) {
      const previous = previousGoalWidths.get(meter.dataset.previewGoal);
      const fill = meter.firstElementChild;
      if (previous && previous !== fill.style.width) animateMotion(fill, [{ width: previous }, { width: fill.style.width }], 'slow');
    }
  }
  const budget = $('#budget-summary');
  const oldWidth = budget.querySelector('.budget-meter span')?.style.width;
  const oldValue = budget.querySelector('[data-money="remaining"]');
  const budgetChanged = updateMarkup(budget, budgetCard(today, false, true));
  if (budgetChanged && oldValue) budget.querySelector('[data-money="remaining"]')?.replaceWith(oldValue);
  const meter = budget.querySelector('.budget-meter span');
  if (budgetChanged && animate && oldWidth && meter) animateMotion(meter, [{ width: oldWidth }, { width: meter.style.width }], 'slow');
  money('remaining', budgetStats(today).remaining, { animate });
}

function renderChart(timeline, days, cycleStart) {
  const buckets = chartBuckets(timeline, days, cycleStart);
  const ceiling = chartCeiling(Math.max(0, ...buckets.map(bucket => bucket.cents).filter(Number.isFinite)));
  const bars = $('#chart-bars');
  const range = cycleStart ? `cycle:${cycleStart}` : String(days);
  bars.classList.toggle('chart-morph', bars.dataset.range !== range);
  bars.dataset.range = range;
  updateMarkup($('#chart-axis'), [1, 0.75, 0.5, 0.25, 0].map(ratio =>
    `<span>${compactAmount(ceiling * ratio)}</span>`).join(''));
  $('#trend-subhead').textContent = cycleStart ? 'Expenses this cycle' :
    days === 7 ? 'Daily expenses' : days === 30 ? 'Expenses in 3-day groups' : 'Expenses in 7–8-day groups';
  if (!bars.children.length) {
    bars.innerHTML = Array.from({ length: 12 }, (_, index) => `<button type="button" class="chart-bar" style="--bar-order:${index}" data-bucket="${index}">
      <span class="bar-fill"></span><span class="bar-label"></span></button>`).join('');
  }
  Array.from(bars.children).forEach((bar, index) => {
    const bucket = buckets[index];
    bar.disabled = !bucket;
    bar.classList.toggle('collapsed', !bucket);
    if (!bucket) {
      bar.style.setProperty('--height', '0%');
      return;
    }
    const latest = index === buckets.length - 1;
    const label = dateRange(bucket.start, bucket.end);
    const short = days === 7 ? fromDay(bucket.start).toLocaleDateString('en', { weekday: 'short' })
      : latest ? dayLabel(bucket.end) : dayLabel(bucket.start);
    bar.classList.toggle('latest', latest);
    bar.dataset.label = label;
    bar.dataset.amount = Number.isFinite(bucket.cents) ? amount(bucket.cents) : 'Conversion unavailable';
    bar.setAttribute('aria-label', `${label}, ${bar.dataset.amount}`);
    bar.setAttribute('aria-pressed', String(latest));
    bar.style.setProperty('--height', 100 * (Number.isFinite(bucket.cents) ? bucket.cents : 0) / ceiling + '%');
    const tick = bar.lastElementChild;
    tick.textContent = short;
    tick.classList.toggle('mobile-tick', index === 0 || latest || index % 3 === 0);
  });
  $('#chart-tooltip').classList.remove('visible');
}

function showBucket(bar) {
  const tooltip = $('#chart-tooltip');
  if (!tooltip || !bar) return;
  tooltip.innerHTML = `<span>${bar.dataset.label}</span><strong>${bar.dataset.amount}</strong>`;
  tooltip.classList.add('visible');
  const panel = tooltip.parentElement.getBoundingClientRect();
  const item = bar.getBoundingClientRect();
  const center = item.left - panel.left + item.width / 2;
  const half = tooltip.offsetWidth / 2;
  tooltip.style.left = `${Math.max(half + 10, Math.min(center, panel.width - half - 10))}px`;
}

function renderCategorySummary(records, total, days = state.days) {
  const host = $('#category-summary');
  const totals = categoryTotals(records);
  if (!Number.isFinite(total)) return updateMarkup(host, '<p class="empty-state">Some amounts need a currency or exchange rate.</p>');
  if (!totals.length) {
    return updateMarkup(host, '<p class="empty-state">Your spending categories will appear here as you add expenses.</p>');
  }
  const labels = totals.map(category => `${category.label} ${Math.round(category.cents / total * 100)}%`).join(', ');
  const shades = ['#393939', '#666', '#919191', '#adadad', '#bebebe', '#d0d0d0', '#dedede'];
  let end = 0;
  const segments = totals.map((category, index) => {
    const start = end;
    end += category.cents * 100 / total;
    return `${shades[index]} ${start}% ${Math.min(100, end)}%`;
  });
  const rows = totals.slice(0, 5).map((category, index) => `
    <button type="button" class="category-row" data-action="show-category" data-category="${category.id}">
      <span class="category-dot" style="--dot:${shades[index]}"></span><span class="category-label">${category.label}</span>
      <span class="category-percent">${Math.round(category.cents / total * 100)}%</span>
      <strong>${amount(category.cents)}</strong>
    </button>`).join('');
  return updateMarkup(host, `<div class="category-breakdown">
    <div class="category-ring" role="img" aria-label="${labels}" style="--segments:${segments.join(',')}">
      <div><strong>${amount(total)}</strong><span>${days} ${days === 1 ? 'day' : 'days'}</span></div>
    </div>
    <div class="category-list">${rows}<button type="button" class="text-link category-more" data-action="show-all-categories">View all categories</button></div>
  </div>`);
}

function transactionRows(records, emptyMessage = 'No expenses yet.') {
  if (!records.length) return `<p class="empty-state">${emptyMessage}</p>`;
  const today = toDay();
  return `<ul class="transaction-list">${records.map(record => {
    const category = categoryFor(record.category);
    const note = escapeText(String(record.note || record.merchant || '').trim() || category.label);
    const deposit = record.direction === 'deposit';
    const label = record.day === today ? 'Today' : record.day === shiftDay(today, -1) ? 'Yesterday' : dayLabel(record.day);
    return `<li><button class="transaction" type="button" data-action="edit" data-id="${escapeText(record.id)}">
      ${tile(category)}<span class="transaction-info"><strong>${note}</strong>
      <span>${deposit ? 'Deposit' : category.label} <span aria-hidden="true">·</span> ${label}</span></span>
      <strong class="transaction-amount">${deposit ? '+' + recordAmount(record) : recordAmount(record, -1)}</strong>
    </button></li>`;
  }).join('')}</ul>`;
}

function renderTransactions() {
  view.innerHTML = `<section class="panel ledger">
    <div class="ledger-controls">
      <label class="search-field">${icon('search', 19)}<span class="sr-only">Search transactions</span>
        <input id="transaction-search" type="search" placeholder="Search transactions" value="${escapeText(activity.query)}">
      </label>
      <div class="select-field">
        <select id="transaction-category" aria-label="Category">
          <option value="">All categories</option>${categories.map(category =>
            `<option value="${category.id}" ${activity.category === category.id ? 'selected' : ''}>${category.label}</option>`).join('')}
        </select>${icon('down', 17)}
      </div>
      ${button('Upload Bank Statement', { action: 'statement-open', symbol: 'upload', attributes: 'aria-haspopup="dialog"' })}
      ${activity.period ? button(activity.period === 'month'
        ? activeCycle() ? 'Budget cycle' : monthLabel(toDay())
        : selectedRange('days') === 'cycle' ? 'Budget cycle' : `Last ${state.days} days`,
      { action: 'clear-period', style: 'quiet', symbol: 'close' }) : ''}
    </div>
    <div class="ledger-status" id="ledger-status" aria-live="polite"></div>
    <div id="ledger-results"></div>
  </section>`;
  updateLedger();
}

function matchesTransaction(record, query) {
  return `${record.note ?? ''} ${record.merchant ?? ''} ${record.reference ?? ''} ${categoryFor(record.category).label}`.toLocaleLowerCase().includes(query);
}

function updateLedger() {
  let records = state.records;
  const { today, start } = range();
  if (activity.period === 'range') records = selectedRange('days') === 'cycle'
    ? cycleRecords(records, activeCycle(), null, today) : during(records, start, today);
  if (activity.period === 'month') records = budgetStats(today).records;
  if (activity.category) records = records.filter(record => categoryFor(record.category).id === activity.category);
  if (activity.period) records = records.filter(isExpense);
  const query = activity.query.trim().toLocaleLowerCase();
  if (query) records = records.filter(record => matchesTransaction(record, query));
  const spending = records.filter(isExpense);
  const deposits = records.filter(record => record.direction === 'deposit');
  const deposited = sum(deposits);
  $('#ledger-status').textContent = `${records.length} ${records.length === 1 ? 'transaction' : 'transactions'} · ${amount(sum(spending))} spent${deposits.length ? ` · ${amount(deposited)} deposited` : ''}`;
  $('#ledger-results').innerHTML = transactionRows([...records].sort(descending),
    state.records.length ? 'No expenses match these filters.' : 'Add an expense to start your transaction history.');
}

function budgetStats(today) {
  const cycle = activeCycle();
  const start = cycle?.startDay ?? `${today.slice(0, 7)}-01`;
  const records = (cycle ? cycleRecords(state.records, cycle, null, today) : during(state.records, start, today)).filter(isExpense);
  const spent = sum(records);
  const budget = convert(budgetTotal(cycleBudgetState(state)).total ?? 0, budgetCurrency());
  const days = Math.max(0, daysBetween(start, today) + 1);
  return { records, spent, budget, remaining: budget - spent, days };
}

function budgetCard(today, full = false, compact = false) {
  const { spent, remaining, budget, days } = budgetStats(today);
  const cycle = activeCycle();
  const hasBudget = cycle || state.budget !== null;
  const title = full ? 'Budget remaining' : 'Remaining budget';
  const controls = hasBudget
    ? button('', { symbol: 'edit', action: 'budget-edit', classes: 'icon-button', attributes: 'aria-label="Edit budget" title="Edit budget"' })
    : '';
  if (!hasBudget) return `${panelHeader(title)}<p class="empty-state">Set a budget to see what’s left to spend.</p>
    ${button('Set budget', { symbol: 'plus', action: 'budget-edit', style: 'emphasis' })}`;

  const used = budget === 0 && Number.isFinite(spent) ? Number(spent > 0) : spent / budget;
  const usage = Number.isFinite(used) ? Math.min(100, used * 100) : 0;
  const figure = `<div class="budget-figure${remaining < 0 ? ' over' : ''}"><strong data-money="remaining"></strong>
    <span>${remaining < 0 ? 'over budget' : `of ${amount(budget)}`}</span></div>`;
  const heading = compact
    ? `<div class="widget-budget-head"><span class="stat-icon">${icon('budget', 23)}</span><div><h2>${title}</h2>${figure}</div>${controls}</div>`
    : panelHeader(title, controls) + figure;
  return `${heading}
    <div class="budget-meter" role="meter" aria-label="Budget used" aria-valuemin="0" aria-valuemax="100"
      ${Number.isFinite(used) ? `aria-valuenow="${Math.round(usage)}"` : ''} aria-valuetext="${Number.isFinite(used) ? Math.round(used * 100) + '% used' : 'Conversion unavailable'}" >
      <span class="${used > 1 ? 'over' : ''}" style="width:${usage}%"></span>
    </div>
    <div class="budget-meta"><span>${cycle ? 'Since ' + dayLabel(cycle.startDay) : monthLabel(today)}</span><span>${amount(spent)} spent</span></div>
    ${full && cycle ? budgetBurnMarkup(spent, remaining, days) : ''}`;

}

function budgetBurnMarkup(spent, remaining, days) {
  const rate = days > 0 ? spent / days : 0;
  let estimate = 'No spending yet';
  if (!Number.isFinite(rate) || !Number.isFinite(remaining)) estimate = 'Conversion unavailable';
  else if (remaining <= 0) estimate = 'Budget exhausted';
  else if (rate > 0) {
    const runway = Math.floor(remaining / rate);
    estimate = runway === 0 ? 'Less than 1 day left' : `About ${runway} ${runway === 1 ? 'day' : 'days'} left`;
  }
  return `<div class="budget-cycle-burn"><strong>Budget burn</strong>
    <span>${amount(rate, true)} per day this cycle · ${estimate}</span></div>`;
}

function cycleBoundaryLabel(boundary) {
  const date = fromDay(boundary.startDay).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
  return boundary.startAt ? date + ', ' + new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' }).format(boundary.startAt) : date;
}

function budgetCycleHistory(today) {
  return panelHeader('Budget Cycle History') +
    (activeCycle() ? `<div class="cycle-history-list">${[...state.budgetCycles].reverse().map(end => {
      const archived = end.previousBudget;
      if (!archived) return '';
      const prior = state.budgetCycles.find(cycle => cycle.id === end.previousId);
      const start = prior ?? { startDay: archived.startDay, startAt: 0 };
      const duration = daysBetween(start.startDay, end.startDay) + Number(end.startAt > 0);
      const spent = sum(cycleRecords(state.records, start, end, today).filter(isExpense));
      const originalCurrency = archived.currency ?? (end.previousId === 'legacy' ? state.budgetCurrency : null);
      const total = convert(archived.amount, originalCurrency);
      const remaining = total - spent;
      const adjustments = state.budgetAdjustments.filter(item => (item.cycleId ?? 'legacy') === end.previousId);
      return `<article class="cycle-history-entry">
        <h3>${cycleBoundaryLabel(start)} – ${cycleBoundaryLabel(end)}</h3>
        <p class="feature-note">${duration} ${duration === 1 ? 'calendar day' : 'calendar days'}</p>
        <dl><div><dt>Budget</dt><dd>${amount(total, true)}</dd></div>
          <div><dt>Spent</dt><dd>${amount(spent, true)}</dd></div>
          <div><dt>${remaining < 0 ? 'Over budget' : 'Unused funds'}</dt><dd>${amount(Math.abs(remaining), true)}</dd></div></dl>
        ${end.carry ? `<p class="feature-note">Carried forward ${amount(convert(end.carry, end.currency), true)}</p>` : ''}
        ${budgetHistory(adjustments, new Set(archived.unapplied), new Set(archived.settledAdjustments))}
      </article>`;
    }).filter(Boolean).join('') || '<p class="empty-state">No previous cycles yet.</p>'}</div>` :
      '<p class="empty-state">Previous budgets will appear here after you start a new cycle.</p>');
}

function renderBudget(animate = true) {
  const today = toDay();
  const { records, remaining, spent } = budgetStats(today);
  if (!view.querySelector('.budget-page')) {
    view.innerHTML = `<div class="split budget-page">
      <section class="panel budget-panel budget-main"></section>
      <section class="panel categories-panel">${panelHeader('This month by category')}<div id="category-summary"></div></section>
      <section class="panel budget-cycle-history"></section>
    </div>`;
  }
  const panel = $('.budget-main');
  const figure = panel.querySelector('[data-money="remaining"]');
  const oldWidth = panel.querySelector('.budget-meter span')?.style.width;
  if (updateMarkup(panel, budgetCard(today, true))) {
    if (figure) panel.querySelector('[data-money="remaining"]')?.replaceWith(figure);
    const meter = panel.querySelector('.budget-meter span');
    if (animate && oldWidth && meter) animateMotion(meter, [{ width: oldWidth }, { width: meter.style.width }], 'slow');
  }
  money('remaining', remaining, { animate });
  updateMarkup(view.querySelector('.budget-cycle-history'), budgetCycleHistory(today));
  view.querySelector('.categories-panel h2').textContent = activeCycle() ? 'This cycle by category' : 'This month by category';
  renderCategorySummary(records, spent);
}

function renderPage(transition = false) {
  applyLabs();
  applyCurrency();
  const page = currentPage();
  const changed = renderedPage !== page;
  renderedDate = toDay();
  if (!changed && page === 'overview') {
    // Keep the cards and focused controls mounted during same-page refreshes.
    updateOverview(true);
    return;
  }
  renderedPage = page;
  renderShell(page);
  if (page === 'overview') renderOverview();
  if (page === 'transactions') renderTransactions();
  if (page === 'budget') renderBudget();
  if (page === 'recurring') recurring.render();
  features.renderers[page]?.();
  if (transition && changed) {
    if (!document.documentElement.classList.contains('shared-budget')) enter(view);
    window.scrollTo(0, 0);
    focusView();
  }
}

function focusView() {
  const title = $('#page-title');
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

function refreshPage(animate = true) {
  applyLabs();
  applyCurrency();
  if (currentPage() === 'overview') updateOverview(animate);
  else if (currentPage() === 'transactions') updateLedger();
  else if (currentPage() === 'budget') renderBudget(animate);
  else if (currentPage() === 'recurring') recurring.render();
  else features.renderers[currentPage()]?.();
  renderMeta(currentPage());
}

function modalHead(id, title) {
  return `<header class="dialog-head"><h2 id="${id}">${title}</h2>
    ${button('', { action: 'close', symbol: 'close', classes: 'icon-button', attributes: 'aria-label="Close dialog"' })}
  </header>`;
}

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'Backspace'];

function openExpense(record) {
  if (expenseDialog.open) return;
  const category = record ? categoryFor(record.category).id : state.lastCategory;
  draft = { record, raw: record ? String(record.cents / 100) : '', category, currency: record ? sourceCurrency(record) : displayCurrency() };
  expenseDialog.innerHTML = `${modalHead('expense-title', record?.direction === 'deposit' ? 'Edit deposit' : record ? 'Edit expense' : 'Add expense')}
    <form id="expense-form" novalidate>
      <div class="expense-columns">
        <div class="keypad-side">
          <label class="field-label" for="expense-amount">Amount${draft.currency ? ` <span>(${draft.currency})</span>` : ' (currency unverified)'}</label>
          <div class="amount-pad"><span aria-hidden="true" >${escapeText(draft.currency ? currencySymbol(draft.currency) : '?')}</span>
            <input id="expense-amount" inputmode="none" autocomplete="off" spellcheck="false" placeholder="0.00" autofocus>
          </div>
          <div class="keypad" role="group" aria-label="Numeric keypad">
          ${keys.map(key => button(key === 'Backspace' ? '' : key, {
            action: 'key', symbol: key === 'Backspace' ? 'backspace' : '', classes: 'keypad-key',
            attributes: `data-key="${key}"${key === 'Backspace' ? ' aria-label="Backspace"' : key === '.' ? ' aria-label="Decimal point"' : ''}`,
          })).join('')}
          </div>
        </div>
        <div class="expense-details">
          <fieldset><legend class="field-label">Category</legend>
            <div class="category-choices">${categories.map(item => `<button type="button" class="category-choice" data-action="choose-category"
              data-category="${item.id}" aria-pressed="${item.id === category}">
              ${icon(item.id, 19)}<span>${item.label}</span></button>`).join('')}</div>
          </fieldset>
          <details class="optional-expense-fields" ${matchMedia('(min-width: 480px)').matches ? 'open' : ''}>
            <summary>Expense details ${icon('down', 16)}</summary>
            <label class="detail-field">Note <span>(optional)</span>
              <input type="text" id="expense-note" autocomplete="off" maxlength="120" placeholder="What was it for?" value="${escapeText(record?.note)}">
            </label>
            <label class="detail-field">Merchant <span>(optional)</span>
              <input type="text" id="expense-merchant" autocomplete="off" maxlength="80" placeholder="Where did you spend?" value="${escapeText(record?.merchant)}">
            </label>
            <label class="detail-field date-field">Date
              <input type="date" id="expense-date" required max="${toDay()}" value="${record?.day ?? toDay()}">
            </label>
          </details>
        </div>
      </div>
      <p class="form-error" id="expense-error" role="alert"></p>
      <div class="dialog-actions">
        ${record ? button('Delete', { action: 'delete', symbol: 'trash', style: 'quiet', classes: 'delete-button' }) : ''}
        ${button(record ? 'Save changes' : 'Save expense', { symbol: 'check', style: 'primary', type: 'submit', classes: 'save-button' })}
      </div>
      <div id="delete-confirm"></div>
    </form>`;
  $('#expense-amount').value = draft.raw;
  expenseDialog.showModal();
}

function keypad(key) {
  let value = draft.raw;
  if (key === 'Backspace') value = value.slice(0, -1);
  else if (key === '.') {
    if (value.includes('.')) return;
    value = (value || '0') + '.';
  } else {
    value = value === '0' ? key : value + key;
    if (!/^\d{1,7}(?:\.\d{0,2})?$/.test(value)) return;
  }
  draft.raw = value;
  $('#expense-amount').value = value;
  $('#expense-error').textContent = '';
  audio('key');
}

function expenseError(message, target) {
  $('#expense-error').textContent = message;
  target.focus();
}

function saveExpense(event) {
  event.preventDefault();
  const cents = parseAmount(draft.raw);
  const dateInput = $('#expense-date');
  const day = dateInput.value;
  if (!cents) return expenseError(`Enter an amount greater than ${draft.currency ? amount(0, false, draft.currency) : '0'}.`, $('#expense-amount'));
  if (!draft.category) return expenseError('Choose a category.', $('.category-choice'));
  if (!isDay(day) || day > toDay()) {
    dateInput.closest('details').open = true;
    return expenseError('Choose today or an earlier date.', dateInput);
  }
  const note = $('#expense-note').value.trim();
  const merchant = $('#expense-merchant').value.trim();
  const edit = draft.record;
  if (edit && !state.records.some(item => item.id === edit.id)) {
    expenseDialog.close();
    refreshPage();
    notify('This expense was removed in another tab.', 'close');
    return;
  }
  const record = {
    ...edit, id: edit?.id ?? crypto.randomUUID(), cents, currency: draft.currency, category: draft.category, day, note, merchant,
    createdAt: edit?.createdAt ?? Date.now(),
  };
  if (record.statementKey) {
    record.withdrawal = isExpense(record) ? cents : 0;
    record.deposit = isExpense(record) ? 0 : cents;
  }
  const records = edit ? state.records.map(item => item.id === edit.id ? record : item) : [...state.records, record];
  if (!commit({ records, lastCategory: draft.category })) return;
  audio('save');
  const origin = !edit && effects.motion('advanced') ? $('#expense-amount').getBoundingClientRect() : null;
  expenseDialog.close();
  animateTransactionUpdate(view, refreshPage);
  if (origin) flyAmount(origin, $('[data-money="total"]'), recordAmount(record));
  notify(edit?.direction === 'deposit' ? 'Deposit updated' : edit ? 'Expense updated' : 'Expense saved');
}

const budgetModes = { edit: 'Edit total', add: 'Add funds', deduct: 'Deduct funds' };
let budgetEditSnapshot;

function budgetHistory(history, unapplied = new Set(), settled = new Set()) {
  if (!history.length) return '';
  const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });
  return `<details class="budget-adjustments"><summary>Adjustment history</summary>
    <ul>${[...history].reverse().map(item => {
      const action = item.cents > 0 ? 'Added funds' : 'Deducted funds';
      const original = displayCurrency() !== item.currency && Number.isFinite(convert(item.cents, item.currency))
        ? amount(Math.abs(item.cents), false, item.currency) + ' ' + item.currency : '';
      return `<li><div><strong>${action}</strong><small>${date.format(item.createdAt)}${unapplied.has(item.id) ? ' · Not applied' : settled.has(item.id) ? ' · Before current total' : ''}</small></div>
        <div>${item.cents > 0 ? '+' : ''}${escapeText(recordAmount(item))}${original ? `<small>${escapeText(original)}</small>` : ''}</div></li>`;
    }).join('')}</ul>
  </details>`;
}

function openBudget() {
  renderBudgetEditor('edit');
  budgetDialog.showModal();
}

function renderBudgetEditor(mode) {
  const cycle = activeCycle();
  const budget = cycleBudgetState(state);
  const currency = budgetCurrency();
  const { total, unapplied } = budgetTotal(budget);
  const editing = mode === 'edit';
  if (editing) budgetEditSnapshot = {
    base: budget.budget, settled: [...budget.budgetSettledAdjustments].sort().join(','),
    adjustmentIds: budget.budgetAdjustments.map(item => item.id),
  };
  const historyOpen = budgetDialog.querySelector('.budget-adjustments')?.open;
  const title = cycle ? 'Edit cycle budget' : total === null ? 'Set monthly budget' : 'Edit monthly budget';
  budgetDialog.innerHTML = `${modalHead('budget-title', title)}
    ${total === null ? '' : `<div class="budget-modes" role="group" aria-label="Budget action">
      ${Object.entries(budgetModes).map(([key, label]) => button(label, {
        action: 'budget-mode', attributes: `data-mode="${key}" aria-pressed="${mode === key}"`,
      })).join('')}
    </div>`}
    <form id="budget-form" data-mode="${mode}" data-currency="${currency ?? ''}" data-cycle="${cycle?.id ?? ''}">
      <label class="detail-field">${editing ? cycle ? 'Cycle limit' : 'Monthly limit' : 'Amount'} (${currency ? escapeText(currencySymbol(currency)) : 'currency unverified'})
        <input id="budget-amount" type="text" inputmode="decimal" value="${editing && total !== null ? total / 100 : ''}" autocomplete="off" required autofocus>
      </label>
      ${!editing ? `<p class="feature-note">${currency ? 'Adjusts your monthly limit and remaining budget.' : 'Verify the original budget currency before adjusting funds.'}</p>` : ''}
      <p class="form-error" id="budget-error" role="alert"></p>
      ${button(editing ? 'Save budget' : mode === 'add' ? 'Add to budget' : 'Deduct from budget', { symbol: 'check', style: 'primary', type: 'submit', classes: 'save-button' })}
    </form>
    <div class="budget-cycle-actions">${button('Start new budget cycle', { action: 'budget-cycle-open', symbol: 'plus' })}</div>
    ${budgetHistory(budget.budgetAdjustments, unapplied, new Set(budget.budgetSettledAdjustments))}`;
  const details = budgetDialog.querySelector('.budget-adjustments');
  if (details && historyOpen) details.open = true;
}

async function saveBudget(event) {
  event.preventDefault();
  const key = activeKey;
  const form = event.target;
  const mode = form.dataset.mode;
  const snapshot = budgetEditSnapshot;
  const currency = form.dataset.currency || null;
  const input = form.querySelector('#budget-amount');
  const raw = input.value.trim();
  const entered = raw.startsWith('.') ? '0' + raw : raw;
  const cents = parseAmount(entered);
  const fail = message => {
    form.querySelector('#budget-error').textContent = message;
    input.focus();
  };
  if (!cents && !(mode === 'edit' && /^0{1,7}(?:\.0{0,2})?$/.test(entered))) {
    return fail(mode === 'edit' ? 'Enter a valid budget limit of zero or more.' : 'Enter a positive amount with up to two decimal places.');
  }
  const submit = form.querySelector('[type="submit"]');
  if (!key || submit.disabled) return;
  submit.disabled = true;
  const save = () => {
    if (activeKey !== key || !budgetDialog.open || !form.isConnected) return;
    state = readState(toDay(), key);
    const cycle = activeCycle();
    if ((cycle?.id ?? '') !== form.dataset.cycle) return fail('The active budget cycle changed. Reopen the editor.');
    const budget = cycleBudgetState(state);
    if (currency !== budgetCurrency()) return fail('The budget currency changed. Close the editor and try again.');
    let change;
    if (mode === 'edit') {
      if (snapshot.base !== budget.budget || snapshot.settled !== [...budget.budgetSettledAdjustments].sort().join(',')) {
        return fail('The total budget changed. Close the editor and try again.');
      }
      const settledAdjustments = [...new Set([...budget.budgetSettledAdjustments, ...snapshot.adjustmentIds])];
      change = cycle
        ? { budgetCycleLimits: { ...state.budgetCycleLimits, [cycle.id]: { amount: cents, currency, settledAdjustments } } }
        : { budget: cents, budgetCurrency: currency, sampleBudget: false, budgetSettledAdjustments: settledAdjustments };
    } else {
      const { total } = budgetTotal(budget);
      if (total === null || !currency) return fail('Set a budget and verify its currency before adjusting funds.');
      if (mode === 'deduct' && cents > total) return fail('The deduction cannot exceed the total budget.');
      if (mode === 'add' && !Number.isSafeInteger(total + cents)) return fail('That total exceeds the supported budget limit.');
      const history = state.budgetAdjustments;
      change = { ...(cycle ? {} : { budgetCurrency: currency, sampleBudget: false }), budgetAdjustments: [...history, {
        id: crypto.randomUUID(), currency, cents: mode === 'add' ? cents : -cents,
        createdAt: Math.max(Date.now(), (history.at(-1)?.createdAt ?? 0) + 1),
        ...(cycle ? { cycleId: cycle.id } : {}),
      }] };
    }
    if (!commit(change)) return;
    audio('save');
    budgetDialog.close();
    refreshPage();
    $('[data-action="budget-edit"]')?.focus({ preventScroll: true });
    notify(mode === 'edit' ? 'Budget saved' : mode === 'add' ? 'Funds added' : 'Funds deducted');
  };
  try {
    if (navigator.locks) await navigator.locks.request('outflow-records:' + key, save);
    else save();
  } catch {
    if (form.isConnected && budgetDialog.open) fail('Could not save the budget. Try again.');
  } finally { submit.disabled = false; }
}

let cycleDraft;

function renderCycleEditor() {
  const today = toDay();
  const cycle = activeCycle();
  const currency = cycleDraft?.currency ?? displayCurrency();
  const earliest = cycle?.startDay ?? (state.budget !== null && !state.sampleBudget ? today.slice(0, 7) + '-01' : state.trackingStart);
  budgetDialog.innerHTML = `${modalHead('budget-title', 'Start new budget cycle')}
    <form id="budget-cycle-form" data-previous="${cycle?.id ?? 'legacy'}" data-currency="${currency}">
      <label class="detail-field">New budget (${escapeText(currencySymbol(currency))})
        <input name="amount" type="text" inputmode="decimal" value="${cycleDraft ? cycleDraft.amount / 100 : ''}" required autofocus>
      </label>
      <label class="detail-field">Start date
        <input name="start" type="date" min="${earliest}" max="${today}" value="${cycleDraft?.startDay ?? today}" required>
      </label>
      <p class="feature-note">A cycle starting today begins when you confirm it.</p>
      <label class="check-field"><input name="carry" type="checkbox" ${cycleDraft?.carryFunds ? 'checked' : ''}
        ${!cycle && (state.budget === null || state.sampleBudget) ? 'disabled' : ''}> Carry forward unused funds</label>
      <p class="form-error" role="alert"></p>
      ${button('Continue', { type: 'submit', style: 'primary' })}
      ${button('Back to budget', { action: 'budget-cycle-back', style: 'quiet' })}
    </form>`;
  enter($('#budget-cycle-form'), 'fast');
  $('#budget-cycle-form input').focus();
}

function prepareCycle(draft, today, now) {
  const current = activeCycle();
  const previousId = current?.id ?? 'legacy';
  if (draft.previousId !== previousId) throw new Error('The active cycle changed. Reopen the budget editor.');
  const budget = cycleBudgetState(state);
  const { total: limit, unapplied } = budgetTotal(budget);
  const total = budget.sampleBudget ? null : limit;
  const start = current ?? { startDay: total !== null ? today.slice(0, 7) + '-01' : state.trackingStart, startAt: 0 };
  const boundary = { startDay: draft.startDay, startAt: draft.startDay === today ? now : 0 };
  const order = compareCycleStarts(boundary, start);
  if (!isDay(draft.startDay) || draft.startDay > today || order < 0 || (current && order === 0)) {
    throw new Error('Choose a start date within the current budget period and no later than today.');
  }
  const previousBudget = total !== null && order > 0 ? {
    startDay: start.startDay, amount: total, currency: budget.budgetCurrency,
    unapplied: [...unapplied].sort(), settledAdjustments: [...budget.budgetSettledAdjustments].sort(),
  } : null;
  const previousRecords = draft.carryFunds && previousBudget ? cycleRecords(state.records, start, boundary, today).filter(isExpense) : [];
  const carry = draft.carryFunds && previousBudget
    ? carryForward(total, sum(previousRecords, previousBudget.currency), previousBudget.currency, draft.currency) : 0;
  if (carry === null) throw new Error('Verify the previous budget and expense currencies before carrying funds forward.');
  if (!Number.isSafeInteger(draft.amount + carry)) throw new Error('That amount exceeds the supported budget limit.');
  return { id: draft.id, previousId, ...boundary, amount: draft.amount, currency: draft.currency, carry, previousBudget };
}

function previewCycle(event) {
  event.preventDefault();
  const form = event.target;
  const fields = new FormData(form);
  const raw = String(fields.get('amount') ?? '').trim();
  const entered = raw.startsWith('.') ? '0' + raw : raw;
  const amount = parseAmount(entered);
  if (!amount && !/^0{1,7}(?:\.0{0,2})?$/.test(entered)) {
    form.querySelector('.form-error').textContent = 'Enter a budget of zero or more with up to two decimal places.';
    return;
  }
  cycleDraft = {
    id: crypto.randomUUID(), previousId: form.dataset.previous, currency: form.dataset.currency,
    amount, startDay: String(fields.get('start')), carryFunds: fields.has('carry'),
  };
  try {
    const cycle = prepareCycle(cycleDraft, toDay(), Date.now());
    cycleDraft.preview = cycle;
    renderCycleConfirmation(cycle);
  } catch (error) {
    form.querySelector('.form-error').textContent = error.message;
  }
}

function renderCycleConfirmation(cycle, changed = false) {
  const formatter = new Intl.NumberFormat(undefined, { style: 'currency', currency: cycle.currency, minimumFractionDigits: 2 });
  budgetDialog.innerHTML = `${modalHead('budget-title', 'Confirm new budget cycle')}
    <form id="budget-cycle-confirm">
      <p>${cycle.previousBudget ? 'This archives the previous budget.' : 'This starts a new budget.'}
        Your transactions stay in your history.</p>
      <dl class="cycle-confirm-values">
        <div><dt>Start date</dt><dd>${dayLabel(cycle.startDay)}${cycle.startAt ? ' · At confirmation' : ''}</dd></div>
        <div><dt>New budget</dt><dd>${formatter.format(cycle.amount / 100)}</dd></div>
        <div><dt>Carried forward</dt><dd>${formatter.format(cycle.carry / 100)}</dd></div>
      </dl>
      <p class="form-error" role="alert">${changed ? 'The previous budget changed during sync. Review the amounts and confirm again.' : ''}</p>
      ${button('Start cycle', { type: 'submit', style: 'primary' })}
      ${button('Back', { action: 'budget-cycle-edit', style: 'quiet' })}
    </form>`;
  enter($('#budget-cycle-confirm'), 'fast');
  $('#budget-cycle-confirm [type="submit"]').focus();
}

async function saveCycle(event) {
  event.preventDefault();
  const key = activeKey;
  const form = event.target;
  const submit = form.querySelector('[type="submit"]');
  const draft = cycleDraft;
  if (!key || !draft?.preview || submit.disabled) return;
  submit.disabled = true;
  const fail = text => { if (form.isConnected) form.querySelector('.form-error').textContent = text; };
  const save = async () => {
    if (cloud && !(await cloud.sync())) return fail('Connect and sync OUTFLOW before starting a budget cycle.');
    if (activeKey !== key || !form.isConnected) return;
    state = readState(toDay(), key);
    let cycle;
    try {
      cycle = prepareCycle(draft, toDay(), Date.now());
    } catch (error) {
      return fail(error.message);
    }
    if (cycle.carry !== draft.preview.carry || JSON.stringify(cycle.previousBudget) !== JSON.stringify(draft.preview.previousBudget)) {
      draft.preview = cycle;
      return renderCycleConfirmation(cycle, true);
    }
    if (cloud) await cloud.startBudgetCycle(cycle);
    if (activeKey !== key) return;
    state = readState(toDay(), key);
    const cycles = state.budgetCycles.some(item => item.id === cycle.id) ? state.budgetCycles : [...state.budgetCycles, cycle];
    if (!commit({ budgetCycles: cycles, totalDays: 'cycle', days: 'cycle' })) {
      if (cloud) void cloud.sync();
      return;
    }
    audio('save');
    if (form.isConnected) budgetDialog.close();
    refreshPage();
    $('[data-action="budget-edit"]')?.focus({ preventScroll: true });
    notify('New budget cycle started');
  };
  try {
    if (navigator.locks) await navigator.locks.request('outflow-records:' + key, save);
    else await save();
  } catch (error) {
    if (error.code === '23505') {
      fail('This budget already has a new cycle. Close the editor to see it.');
      void cloud?.sync();
    } else if (error.code === 'PGRST202' || error.code === '42883') {
      fail('Budget cycles need the latest Supabase migration.');
    } else fail('Could not start the budget cycle. Sync and try again.');
  } finally {
    submit.disabled = false;
  }
}

function renderSettings() {
  settingsDialog.innerHTML = `${modalHead('settings-title', 'Settings')}
    <div class="settings-row"><div><strong>Mechanical sounds</strong><p>Soft keyboard sounds for buttons and the keypad.</p></div>
      ${button(state.sound ? 'On' : 'Off', { action: 'toggle-sound', symbol: state.sound ? 'sound' : 'mute', attributes: `aria-label="Mechanical sounds" aria-pressed="${state.sound}"` })}
    </div>
    <div class="volume-setting"><label for="sound-volume">Sound volume</label><output id="volume-value">${state.volume}%</output>
      <input id="sound-volume" type="range" min="0" max="100" value="${state.volume}"></div>
    ${hasSamples() ? `<div class="settings-row"><div><strong>Sample data</strong><p>Remove the example expenses and example budget.</p></div>
      ${button('Remove samples', { action: 'clear-samples' })}</div><div id="sample-confirm"></div>` : ''}
    <section class="labs-settings" aria-labelledby="labs-title"><h3 id="labs-title">OUTFLOW Labs</h3>
      ${Object.entries(labOptions).map(([key, label]) => `<label class="labs-row"><span>${label}</span>
        <input type="checkbox" data-lab-key="${key}" ${state.labs?.[key] !== false ? 'checked' : ''}></label>`).join('')}
    </section>
    ${cloud ? `<section class="cloud-settings">
      <strong>Account sync</strong><p id="cloud-status" class="feature-note" role="status">${escapeText(cloud.getStatus())}</p>
      <div class="feature-actions">${button('Sync now', { action: 'cloud-sync' })}
        ${cloud.canMigrate() ? button('Import this browser’s data', { action: 'cloud-migrate' }) : ''}
        ${button('Sign out', { action: 'cloud-signout', style: 'quiet' })}</div>
      <div id="cloud-migrate-confirm"></div>
    </section>` : '<p class="storage-note">Your expenses and preferences are saved in this browser.</p>'}`;
}

function showTransactions(category = '') {
  const period = currentPage() === 'overview' ? 'range' : 'month';
  activity = { query: '', category, period };
  if (currentPage() === 'transactions') renderTransactions();
  else location.hash = 'transactions';
}

const features = createFeatures({
  view, getState: () => state, commit, button, panelHeader, modalHead, escapeText, transactionRows, audio, notify,
  toolPages: { recurring: mainPages.recurring, ...featurePages }, onMilestone: effects.celebrate,
});

const recurring = createRecurring({
  view, getState: () => state, commit, button, panelHeader, modalHead, escapeText, tile, audio, notify,
  refresh: () => { refreshPage(); syncRecurring(); },
});

function syncRecurring() {
  const key = activeKey;
  if (!key) return;
  const run = () => {
    if (activeKey !== key) return;
    state = readState(toDay(), key);
    const changes = collectDue(state, toDay());
    if (changes && commit(changes) && !document.querySelector('dialog[open]')) animateTransactionUpdate(view, refreshPage);
  };
  if (navigator.locks) void navigator.locks.request('outflow-records:' + key, run);
  else run();
}

const statementImport = createStatementImport({
  button, modalHead, escapeText, getRecords: () => state.records, audio, notify,
  importRecords: incoming => {
    const key = activeKey;
    const save = () => {
      if (!key || key !== activeKey) return null;
      state = readState(toDay(), key);
      const keys = new Set(state.records.map(record => record.statementKey).filter(Boolean));
      const fresh = incoming.filter(record => !keys.has(record.statementKey));
      if (!fresh.length) return 0;
      if (!commit({ records: [...state.records, ...fresh] })) return null;
      animateTransactionUpdate(view, refreshPage);
      return fresh.length;
    };
    return navigator.locks ? navigator.locks.request('outflow-records:' + key, save) : save();
  },
});

const actions = {
  ...features.actions,
  ...recurring.actions,
  'statement-open': statementImport.open,
  'cloud-sync': () => { void cloud.sync(); },
  'cloud-migrate': () => {
    $('#cloud-migrate-confirm').innerHTML = `<div class="confirmation">
      <p>Copy expenses, budgets, goals, schedules and preferences from this browser to your signed-in account?</p>
      ${button('Cancel', { action: 'cloud-cancel-migrate', style: 'quiet' })}
      ${button('Import local data', { action: 'cloud-confirm-migrate', style: 'primary' })}
    </div>`;
    enter($('#cloud-migrate-confirm .confirmation'), 'fast');
    $('[data-action="cloud-cancel-migrate"]').focus();
  },
  'cloud-cancel-migrate': () => {
    const prompt = $('#cloud-migrate-confirm .confirmation'); leave(prompt, () => prompt.remove());
    $('[data-action="cloud-migrate"]').focus();
  },
  'cloud-confirm-migrate': async control => {
    control.disabled = true;
    try {
      if (await cloud.migrate()) {
        renderSettings();
        $('[data-action="cloud-sync"]').focus();
      } else if (activeKey && settingsDialog.open) notify('Could not import local data. Try again.', 'close');
    } catch { if (activeKey && settingsDialog.open) notify('Could not import local data.', 'close'); }
    finally { control.disabled = false; }
  },
  'cloud-signout': async control => {
    control.disabled = true;
    try {
      if (await cloud.signOut()) notify('Could not sign out. Try again.', 'close');
    } catch { notify('Could not sign out. Try again.', 'close'); }
    finally { control.disabled = false; }
  },
  add: () => openExpense(),
  edit: control => {
    const record = state.records.find(item => item.id === control.dataset.id);
    if (record) openExpense(record);
    else refreshPage();
  },
  settings: () => { renderSettings(); settingsDialog.showModal(); },
  close: control => control.closest('dialog').close(),
  key: control => keypad(control.dataset.key),
  'choose-category': control => {
    draft.category = control.dataset.category;
    for (const option of expenseDialog.querySelectorAll('.category-choice')) option.setAttribute('aria-pressed', String(option === control));
    $('#expense-error').textContent = '';
  },
  range: control => {
    const days = control.dataset.days === 'cycle' ? 'cycle' : Number(control.dataset.days);
    const key = control.dataset.kind;
    if (days === 'cycle' && !activeCycle()) return;
    if (days !== state[key] && commit({ [key]: days })) updateOverview(true, key);
  },
  'show-category': control => showTransactions(control.dataset.category),
  'show-all-categories': () => showTransactions(),
  'clear-period': () => { activity.period = ''; renderTransactions(); $('#transaction-search').focus(); },
  'budget-edit': () => openBudget(),
  'budget-cycle-open': () => { cycleDraft = null; renderCycleEditor(); },
  'budget-cycle-edit': () => renderCycleEditor(),
  'budget-cycle-back': () => renderBudgetEditor('edit'),
  'budget-mode': control => {
    renderBudgetEditor(control.dataset.mode);
    enter($('#budget-form'), 'fast');
    $('#budget-amount').focus();
  },
  'currency-open': openCurrencyPicker,
  'currency-select': control => saveCurrency(control.dataset.code),
  'currency-review': openLegacyReview,
  'command-open': () => commandPalette.open(),
  'toggle-theme': control => {
    const rect = control.getBoundingClientRect();
    const appearance = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    if (commit({ appearance })) effects.changeView('theme-reveal', () => applyAppearance(),
      { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  },
  'toggle-sound': control => {
    if (!commit({ sound: !state.sound })) return;
    audio();
    renderSettings();
    settingsDialog.querySelector('[data-action="toggle-sound"]').focus();
  },
  delete: () => {
    $('#delete-confirm').innerHTML = `<div class="confirmation"><p>Delete this expense?</p>
      ${button('Cancel', { action: 'cancel-delete', style: 'quiet' })}${button('Delete expense', { action: 'confirm-delete', style: 'destructive' })}</div>`;
    enter($('#delete-confirm .confirmation'), 'fast');
    $('[data-action="cancel-delete"]').focus();
  },
  'cancel-delete': () => { const prompt = $('#delete-confirm .confirmation'); leave(prompt, () => prompt.remove()); $('[data-action="delete"]').focus(); },
  'confirm-delete': () => {
    if (!commit({ records: state.records.filter(record => record.id !== draft.record.id) })) return;
    const effect = effects.motion('advanced') ? { vortexId: draft.record.id, fallback: $('#expense-amount').getBoundingClientRect() } : {};
    expenseDialog.close();
    animateTransactionUpdate(view, refreshPage, effect);
    focusView();
    notify('Expense deleted');
  },
  'clear-samples': () => {
    $('#sample-confirm').innerHTML = `<div class="confirmation"><p>Remove the sample data?</p>
      ${button('Cancel', { action: 'cancel-clear', style: 'quiet' })}${button('Remove', { action: 'confirm-clear', style: 'destructive' })}</div>`;
    enter($('#sample-confirm .confirmation'), 'fast');
    $('[data-action="cancel-clear"]').focus();
  },
  'cancel-clear': () => { const prompt = $('#sample-confirm .confirmation'); leave(prompt, () => prompt.remove()); $('[data-action="clear-samples"]').focus(); },
  'confirm-clear': () => {
    if (!commit({ records: state.records.filter(record => !record.sample), budget: state.sampleBudget ? null : state.budget, sampleBudget: false })) return;
    refreshPage();
    renderSettings();
    settingsDialog.querySelector('[data-action="close"]').focus();
    notify('Sample data removed');
  },
};

document.addEventListener('click', event => {
  const control = event.target.closest('[data-action]');
  if (control) {
    if (!['key', 'toggle-sound'].includes(control.dataset.action)) audio();
    actions[control.dataset.action]?.(control);
    return;
  }
  const bar = event.target.closest('[data-bucket]');
  if (bar) {
    audio();
    for (const item of $('#chart-bars').children) item.setAttribute('aria-pressed', String(item === bar));
    showBucket(bar);
    return;
  }
  const link = event.target.closest('.nav-link, .brand, [data-link]');
  if (link && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    audio();
    if (link.hash === '#transactions') {
      activity = { query: '', category: '', period: '' };
      if (currentPage() === 'transactions') renderTransactions();
    }
  }
});

document.addEventListener('submit', event => {
  if (event.target.id === 'expense-form') saveExpense(event);
  if (event.target.id === 'budget-form') void saveBudget(event);
  if (event.target.id === 'budget-cycle-form') previewCycle(event);
  if (event.target.id === 'budget-cycle-confirm') void saveCycle(event);
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'sound-volume') $('#volume-value').value = target.value + '%';
  if (target.id === 'transaction-search') {
    activity.query = target.value;
    updateLedger();
  }
  if (target.id === 'expense-amount') {
    let value = target.value.trim();
    const symbol = draft.currency ? currencySymbol(draft.currency) : '?';
    if (value.startsWith(symbol)) value = value.slice(symbol.length).trimStart();
    value = value.replaceAll(',', '');
    if (value.startsWith('.')) value = '0' + value;
    if (/^(?:\d{1,7}(?:\.\d{0,2})?)?$/.test(value)) {
      if (draft.raw !== value) audio('key');
      draft.raw = value;
      $('#expense-error').textContent = '';
    }
    target.value = draft.raw;
  }
});

document.addEventListener('change', event => {
  const lab = event.target.dataset.labKey;
  if (lab && Object.hasOwn(labOptions, lab)) {
    if (commit({ labs: { ...state.labs, [lab]: event.target.checked } })) {
      audio();
      applyLabs();
    } else event.target.checked = !event.target.checked;
  }
  if (event.target.id === 'sound-volume') {
    if (commit({ volume: Number(event.target.value) })) audio('key');
  }
  if (event.target.id === 'transaction-category') {
    audio();
    activity.category = event.target.value;
    updateLedger();
  }
});

const commandPalette = createCommandPalette({
  icon, escapeText,
  commands: () => [
    { label: 'Add expense', icon: 'plus', keywords: 'create new transaction', run: () => actions.add() },
    ...Object.entries(pages).map(([id, page]) => ({
      label: page.nav, icon: page.icon, keywords: page.title, detail: 'Go to page',
      run: () => { location.hash = id; },
    })),
    { label: 'Edit budget', icon: 'edit', keywords: 'add deduct funds cycle', run: () => actions['budget-edit']() },
    { label: 'Upload bank statement', icon: 'upload', keywords: 'import PDF', run: () => actions['statement-open']() },
    { label: 'Display currency', icon: 'repeat', keywords: 'exchange rates', run: () => {
      [...document.querySelectorAll('[data-action="currency-open"]')].find(item => item.getClientRects().length)?.click();
    } },
    { label: 'Tools', icon: 'spark', run: () => actions.tools() },
    { label: 'Settings', icon: 'settings', keywords: 'labs preferences', run: () => actions.settings() },
  ],
  search: query => state.records.filter(record => matchesTransaction(record, query)).sort(descending).slice(0, 10).map(record => ({
    label: (record.note || record.merchant || categoryFor(record.category).label).trim(),
    detail: dayLabel(record.day) + ' · ' + recordAmount(record), icon: categoryFor(record.category).id,
    run: () => { const latest = state.records.find(item => item.id === record.id); if (latest) openExpense(latest); },
  })),
});

document.addEventListener('keydown', event => {
  if (!activeKey || document.body.classList.contains('cloud-auth-required') || event.altKey || event.isComposing || event.defaultPrevented) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    if (document.querySelector('dialog[open]:not(#command-palette)')) return;
    event.preventDefault();
    if (currencyPicker.matches(':popover-open')) currencyPicker.hidePopover();
    commandPalette.open();
    return;
  }
  if (event.metaKey || event.ctrlKey) return;
  const target = event.target;
  const isField = target.matches?.('input, select, textarea, [contenteditable="true"]');
  if (expenseDialog.open && keys.includes(event.key) && (!isField || target.id === 'expense-amount')) {
    if (target.id !== 'expense-amount') event.preventDefault();
    if (expenseDialog.querySelector('#delete-confirm .confirmation:not([inert])')) return;
    if (target.id !== 'expense-amount') keypad(event.key);
    const key = [...expenseDialog.querySelectorAll('[data-key]')].find(control => control.dataset.key === event.key);
    if (key) animateMotion(key, [{ scale: .97 }, { scale: 1 }], 'fast');
  } else if (!document.querySelector('dialog[open]') && !isField && event.key.toLowerCase() === 'n') {
    event.preventDefault();
    audio();
    openExpense();
  }
});

view.addEventListener('pointerover', event => {
  const bar = event.target.closest('[data-bucket]');
  if (bar && !bar.contains(event.relatedTarget)) showBucket(bar);
});
view.addEventListener('pointerout', event => {
  const bar = event.target.closest('[data-bucket]');
  if (bar && !bar.contains(event.relatedTarget)) $('#chart-tooltip').classList.remove('visible');
});
view.addEventListener('focusin', event => {
  if (event.target.matches('[data-bucket]')) showBucket(event.target);
});
view.addEventListener('focusout', event => {
  if (event.target.matches('[data-bucket]')) $('#chart-tooltip')?.classList.remove('visible');
});

window.addEventListener('hashchange', () => {
  if (!activeKey || document.body.classList.contains('cloud-auth-required') || location.hash === '#workspace') return;
  const pair = [renderedPage, currentPage()];
  if (pair.includes('overview') && pair.includes('budget') && matchMedia('(min-width: 960px)').matches) {
    effects.changeView('shared-budget', () => renderPage(true));
  } else renderPage(true);
});
window.addEventListener('storage', event => {
  if (!activeKey || event.key !== activeKey) return;
  state = readState(toDay(), activeKey);
  prepareLegacyCurrency();
  applyAppearance();
  if (!document.querySelector('dialog[open]')) renderPage();
  else refreshPage();
});

function refreshDate() {
  if (activeKey && !document.body.classList.contains('cloud-auth-required') && renderedDate !== toDay() && !document.querySelector('dialog[open]')) renderPage();
}

function scheduleDateRefresh() {
  const nextDay = fromDay(shiftDay(toDay(), 1));
  setTimeout(() => {
    refreshDate();
    syncRecurring();
    scheduleDateRefresh();
  }, nextDay.getTime() - Date.now() + 50);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { refreshDate(); syncRecurring(); if (activeKey) void refreshRates(); }
});
document.addEventListener('close', refreshDate, true);
window.addEventListener('online', () => { if (activeKey) void refreshRates(exchangeRates.status().unavailable); });
setInterval(() => { if (activeKey && !document.hidden) void refreshRates(); }, rateRefreshMs);

function finishLaunch() {
  document.documentElement.classList.remove('app-starting');
}

if (supabaseConfig) {
  $('body').classList.add('cloud-auth-required');
  const form = $('#cloud-auth-form');
  const message = $('#cloud-auth-status');
  const email = form.elements.namedItem('email');
  const password = form.elements.namedItem('password');
  const google = $('#cloud-google');
  const submit = $('#cloud-auth-submit');
  const alternative = $('#cloud-auth-alternative');
  const forgot = $('#cloud-auth-forgot');
  const authTitle = $('#cloud-auth-title');
  const authDescription = $('#cloud-auth-description');
  const modes = {
    signin: ['Sign in to OUTFLOW', 'Sync your spending and preferences across devices.', 'Sign in'],
    signup: ['Create your account', 'Start tracking your spending with OUTFLOW.', 'Create account'],
    reset: ['Reset your password', 'We’ll send a reset link. Open it in this browser.', 'Send reset link'],
    recovery: ['Choose a new password', 'Use at least 8 characters.', 'Update password'],
  };
  let mode = 'signin';

  function setAuthMode(next) {
    mode = next;
    const [title, description, action] = modes[mode];
    const emailAuth = mode === 'signin' || mode === 'signup';
    authTitle.textContent = title;
    authDescription.textContent = description;
    google.hidden = $('#cloud-auth-divider').hidden = !emailAuth;
    $('#cloud-email-field').hidden = email.disabled = mode === 'recovery';
    $('#cloud-password-field').hidden = password.disabled = mode === 'reset';
    password.autocomplete = mode === 'signin' ? 'current-password' : 'new-password';
    password.minLength = mode === 'signup' || mode === 'recovery' ? 8 : 0;
    password.value = '';
    submit.textContent = action;
    alternative.textContent = mode === 'signin' ? 'Create account' : mode === 'recovery' ? 'Cancel recovery' : 'Back to sign in';
    forgot.hidden = mode !== 'signin';
    message.textContent = '';
    enter(form, 'fast');
  }

  async function runAuth(operation) {
    const buttons = [...form.querySelectorAll('button')];
    if (!cloud || submit.disabled) return;
    buttons.forEach(button => { button.disabled = true; });
    message.textContent = '';
    try {
      const result = await operation();
      if (result) message.textContent = result;
    } catch {
      message.textContent = 'Could not connect to Supabase. Try again.';
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    void runAuth(async () => {
      if (mode === 'reset') return cloud.requestPasswordReset(email.value.trim());
      if (mode === 'recovery') return cloud.updatePassword(password.value);
      const result = await cloud.authenticate(mode, { email: email.value.trim(), password: password.value });
      if (mode === 'signup' && result === 'Check your email for a confirmation link.') setAuthMode('signin');
      return result;
    });
  });
  google.addEventListener('click', () => { void runAuth(() => cloud.signInWithGoogle()); });
  forgot.addEventListener('click', () => { setAuthMode('reset'); email.focus(); });
  alternative.addEventListener('click', () => {
    if (mode === 'recovery') {
      void runAuth(async () => {
        const error = await cloud.signOut();
        if (!error) setAuthMode('signin');
        return error?.message;
      });
    } else {
      setAuthMode(mode === 'signin' ? 'signup' : 'signin');
      email.focus();
    }
  });

  void import('./assets/supabase-client.js').then(({ createClient }) => {
    const client = createClient(supabaseConfig.url, supabaseConfig.key, { auth: { flowType: 'pkce' } });
    const activityTracker = createActivityTracker(() => client.rpc('record_outflow_activity'));
    const callback = new URL(location.href);
    const hasAuthCallback = callback.searchParams.has('code') || callback.searchParams.has('error') ||
      /(?:^#|&)(?:error|access_token)=/.test(callback.hash);
    let callbackFailure = false;
    cloud = createCloud({
      client,
      onRecovery: () => {
        activityTracker.setAccount(null);
        document.body.classList.add('cloud-auth-required');
        form.hidden = false;
        $('#cloud-connect-controls').hidden = true;
        if (mode !== 'recovery') setAuthMode('recovery');
        finishLaunch();
      },
      onStatus: status => {
        const output = $('#cloud-status');
        if (output) output.textContent = status;
        if ((!activeKey || !state.cloudBase) && !callbackFailure && mode !== 'recovery') message.textContent = status;
      },
      onAccount: key => {
        activityTracker.setAccount(key);
        const changed = activeKey !== key;
        activeKey = key;
        if (changed) {
          effects.resetAccount();
          commandPalette.close();
          if (currencyPicker.matches(':popover-open')) currencyPicker.hidePopover();
          for (const modal of document.querySelectorAll('dialog[open]')) modal.close();
          view.replaceChildren();
          renderedPage = undefined;
          activity = { query: '', category: '', period: '' };
        }
        state = readState(toDay(), key);
        const ready = Boolean(key && state.cloudBase);
        document.body.classList.toggle('cloud-auth-required', !ready);
        form.hidden = Boolean(key);
        $('#cloud-connect-controls').hidden = !key || ready;
        if (key && !ready) {
          authTitle.textContent = 'Opening your workspace';
          authDescription.textContent = 'Downloading your OUTFLOW data for this device.';
        } else if (!key) {
          const [title, description] = modes[mode];
          authTitle.textContent = title;
          authDescription.textContent = description;
        }
        if (ready) {
          prepareLegacyCurrency();
          applyAppearance();
          void refreshRates();
        }
        if (ready) {
          if (document.querySelector('dialog[open]')) refreshPage();
          else renderPage();
          syncRecurring();
        }
        finishLaunch();
      },
    });
    if (hasAuthCallback) {
      void client.auth.initialize().then(({ error }) => {
        const unhandledCode = new URLSearchParams(location.search).has('code');
        if (!error && !unhandledCode && !callback.searchParams.has('error') && !/(?:^#|&)error=/.test(callback.hash)) return;
        callbackFailure = true;
        for (const key of ['code', 'error', 'error_code', 'error_description', 'sb_flow_id']) callback.searchParams.delete(key);
        if (/(?:^#|&)(?:error|access_token)=/.test(callback.hash)) callback.hash = '';
        history.replaceState(history.state, '', callback);
        message.textContent = 'This sign-in or reset link could not be completed. Try again in this browser.';
      });
    }
    for (const button of form.querySelectorAll('button')) button.disabled = false;
    $('#cloud-connect-controls').addEventListener('click', event => {
      if (event.target.id === 'cloud-connect-retry') void cloud.sync();
      if (event.target.id === 'cloud-connect-signout') void cloud.signOut().catch(() => {
        message.textContent = 'Could not sign out. Try again.';
      });
    });
  }).catch(() => {
    $('#app-launch-status').textContent = 'Could not load sign-in.';
    $('#app-launch-retry').hidden = false;
  });
} else {
  applyAppearance();
  prepareLegacyCurrency();
  if (!localStorageAvailable()) notify('Browser storage is unavailable.', 'close');
  void refreshRates();
  renderPage();
  syncRecurring();
  finishLaunch();
}
scheduleDateRefresh();
requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.add('theme-ready')));

function localStorageAvailable() {
  try {
    const existing = JSON.parse(localStorage.getItem(activeKey) ?? 'null');
    if (existing?.trackingStart === state.trackingStart) return true;
  } catch { /* The write below handles an unavailable store. */ }
  return commit();
}
