import { icon } from './icons.js?v=5';
import {
  amount, categories, categoryFor, categoryTotals, chartBuckets, chartCeiling,
  dayLabel, descending, during, fromDay, isDay, monthLabel, parseAmount, readState,
  shiftDay, storageKey, sum, toDay, trackingStartFor,
} from './model.js?v=5';
import { playSound } from './sound.js';
import { createFeatures, featurePages, sampleRecapRoute } from './features.js?v=5';

const $ = selector => document.querySelector(selector);
const view = $('#view');
const expenseDialog = $('#expense-dialog');
const budgetDialog = $('#budget-dialog');
const settingsDialog = $('#settings-dialog');
const toast = $('#toast');
const mainPages = {
  overview: { nav: 'Overview', title: 'Spending overview', icon: 'overview' },
  transactions: { nav: 'Transactions', title: 'Transactions', icon: 'receipt' },
  budget: { nav: 'Budget', title: 'Monthly budget', icon: 'budget' },
};
const pages = { ...mainPages, ...featurePages };
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const moneyAnimation = new WeakMap();
let state = readState(toDay());
let activity = { query: '', category: '', period: '' };
let renderedRoute;
let renderedDate;
let draft;
let toastTimer;

const currentPage = () => {
  if (location.hash === sampleRecapRoute) return 'wrapped';
  const page = location.hash.slice(1);
  return Object.hasOwn(pages, page) ? page : 'overview';
};
const hasSamples = () => state.sampleBudget || state.records.some(record => record.sample);
const audio = kind => { if (state.sound) playSound(kind); };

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
  const updated = { ...state, ...next };
  if (next.records) updated.trackingStart = trackingStartFor(updated.records, updated.trackingStart);
  try {
    localStorage.setItem(storageKey, JSON.stringify(updated));
    state = updated;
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
  cancelAnimationFrame(previous?.frame);
  const next = { current: previous?.current ?? value, frame: 0 };
  moneyAnimation.set(el, next);
  const final = amount(value, decimals);
  el.setAttribute('aria-label', final);
  if (slug === 'total') el.classList.toggle('long-amount', final.length > 10);
  if (!animate || !previous || reducedMotion.matches || previous.current === value) {
    next.current = value;
    el.textContent = final;
    return;
  }

  const start = performance.now();
  const initial = previous.current;
  function draw(now) {
    const progress = Math.min(1, (now - start) / 430);
    next.current = Math.round(initial + (value - initial) * (1 - (1 - progress) ** 3));
    el.textContent = amount(decimals || value % 100 !== 0 ? next.current : Math.round(next.current / 100) * 100, decimals);
    if (progress < 1 && el.isConnected) next.frame = requestAnimationFrame(draw);
    else el.textContent = final;
  }
  next.frame = requestAnimationFrame(draw);
}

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

function range(today = toDay()) {
  return { today, start: shiftDay(today, 1 - state.days), priorStart: shiftDay(today, 1 - 2 * state.days) };
}

function renderShell(page) {
  const navLinks = items => Object.entries(items).map(([id, item]) =>
    `<a class="nav-link${id === page ? ' selected' : ''}" href="#${id}" aria-label="${item.nav}" ${id === page ? 'aria-current="page"' : ''}>
      ${icon(item.icon, 20)}<span>${item.shortNav ?? item.nav}</span>
    </a>`).join('');
  $('#navigation').innerHTML = navLinks(mainPages) + button('Add', {
    action: 'add', symbol: 'plus', style: 'primary', classes: 'mobile-add', attributes: 'aria-label="Add expense"',
  });
  $('#tools-navigation').innerHTML = navLinks(featurePages);
  const toolsButton = button('Tools', {
    action: 'tools', symbol: 'spark', attributes: 'aria-haspopup="dialog" aria-controls="tools-dialog"',
  });
  $('#mobile-tools').innerHTML = toolsButton;
  $('#rail-settings').innerHTML = button('Sound ' + (state.sound ? 'on' : 'off'), {
    action: 'toggle-sound', symbol: state.sound ? 'sound' : 'mute', style: 'quiet', attributes: `aria-pressed="${state.sound}"`,
  });
  $('#page-title').textContent = pages[page].title;
  document.title = `${pages[page].title} · OUTFLOW`;
  $('#page-actions').innerHTML = '<div class="desktop-tools">' + toolsButton + '</div>' + button('', {
    action: 'settings', symbol: 'settings', classes: 'settings-button', attributes: 'aria-label="Settings" title="Settings"',
  }) + button('Add expense', {
    action: 'add', symbol: 'plus', style: 'primary', classes: 'head-add', attributes: 'title="Add expense (N)"',
  });
  renderMeta(page);
}

function renderMeta(page) {
  const { today, start } = range();
  const label = page === 'overview' ? dateRange(start, today) : page === 'budget' ? monthLabel(today) : '';
  $('#page-meta').innerHTML = (label ? `<span class="period">${icon('calendar', 17)}<span>${label}</span></span>` : '') +
    (hasSamples() && Object.hasOwn(mainPages, page) ? `<button type="button" class="sample-tag" data-action="settings">${label ? '' : icon('receipt', 15)} Sample data</button>` : '');
}

function panelHeader(title, controls = '') {
  return `<header class="panel-head"><h2>${title}</h2>${controls}</header>`;
}

function renderOverview() {
  view.innerHTML = `
    <div class="overview">
      <div class="split summary-grid">
        <section class="panel total-card" aria-labelledby="total-heading">
          <div class="total-copy">
            <h2 id="total-heading">Total spending</h2>
            <div class="total-number" data-money="total"></div>
            <div class="hero-footer" id="spend-comparison"></div>
          </div>
          <div class="token-art" aria-hidden="true">
            <div class="orbit orbit-one"></div><div class="orbit orbit-two"></div><div class="orbit orbit-three"></div>
            <span class="spark spark-top">✦</span><span class="spark spark-bottom">✧</span>
            <div class="coin coin-back"></div><div class="coin coin-front"><span>₹</span></div>
          </div>
        </section>
        <div class="quick-stats">
          <section class="panel stat average">
            <span class="stat-icon">${icon('trend', 23)}</span>
            <div><h2>Average daily spending</h2><div class="stat-number" data-money="average"></div></div>
            <span class="stat-detail" id="average-detail"></span>
          </section>
          <section class="panel stat today">
            <span class="stat-icon">${icon('sun', 23)}</span>
            <div><h2>Today’s spending</h2><div class="stat-number" data-money="today"></div></div>
            <span class="stat-detail" id="today-detail"></span>
          </section>
        </div>
      </div>
      <div class="split insights-grid">
        <section class="panel trend-panel">
          ${panelHeader('Spending trends', `<div class="ranges" role="group" aria-label="Date range">${[7, 30, 90].map(days =>
            `<button type="button" data-action="range" data-days="${days}" aria-label="Last ${days} days">${days}D</button>`).join('')}</div>`)}
          <div class="trend-subhead" id="trend-subhead"></div>
          <div class="chart" id="chart">
            <div class="chart-axis" id="chart-axis" aria-hidden="true"></div>
            <div class="chart-track">
              <div class="chart-grid" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
              <div class="chart-bars" id="chart-bars" role="group" aria-label="Spending by date"></div>
            </div>
          </div>
          <div class="chart-tooltip" id="chart-tooltip" role="status"></div>
        </section>
        <section class="panel categories-panel">
          ${panelHeader('Where my money goes')}
          <div id="category-summary"></div>
        </section>
      </div>
      <div class="split records-grid">
        <section class="panel recent-panel">
          ${panelHeader('Recent transactions', '<a class="text-link" data-link="all-transactions" href="#transactions">View all</a>')}
          <div id="recent"></div>
        </section>
        <section class="panel budget-panel" id="budget-summary"></section>
      </div>
    </div>`;
  updateOverview();
}

function updateOverview(animate = false) {
  const { today, start, priorStart } = range();
  const records = during(state.records, start, today);
  const todayRecords = during(records, today, today);
  const total = sum(records);
  const prior = sum(during(state.records, priorStart, shiftDay(start, -1)));
  money('total', total, { animate, decimals: true });
  money('average', Math.round(total / state.days), { animate });
  money('today', sum(todayRecords), { animate });
  $('#average-detail').textContent = `Last ${state.days} days`;
  $('#today-detail').textContent = `${todayRecords.length} ${todayRecords.length === 1 ? 'expense' : 'expenses'}`;

  const difference = prior ? Math.round(100 * (total - prior) / prior) : 0;
  $('#spend-comparison').innerHTML = prior
    ? `<span class="change-chip">${difference ? `<span class="change-direction ${difference > 0 ? 'up' : ''}">${icon('down', 16)}</span>` : ''}${difference ? Math.abs(difference) + '%' : 'No change'}</span>
      <span>vs. previous ${state.days} days</span>`
    : `<span>Last ${state.days} days</span>`;

  for (const control of document.querySelectorAll('[data-action="range"]')) {
    control.setAttribute('aria-pressed', String(Number(control.dataset.days) === state.days));
  }
  renderChart(records, today, animate);
  renderCategorySummary(records, total);
  $('#recent').innerHTML = transactionRows([...state.records].sort(descending).slice(0, 4));
  $('#budget-summary').innerHTML = budgetCard(today);
  money('remaining', budgetStats(today).remaining);
  renderMeta('overview');
}

function renderChart(records, today, animate) {
  const buckets = chartBuckets(records, today, state.days);
  const ceiling = chartCeiling(Math.max(...buckets.map(bucket => bucket.cents)));
  const selected = buckets.length - 1;
  const bars = $('#chart-bars');
  const previousHeights = [...bars.children].map(bar => bar.style.getPropertyValue('--height'));
  const axisNumber = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 2 });
  $('#chart-axis').innerHTML = [1, 0.75, 0.5, 0.25, 0].map(ratio =>
    `<span>₹${axisNumber.format(ceiling * ratio / 100)}</span>`).join('');
  $('#trend-subhead').textContent = state.days === 7 ? 'Daily expenses' : state.days === 30 ? 'Expenses in 3-day groups' : 'Expenses in 7–8-day groups';
  bars.style.setProperty('--count', buckets.length);
  bars.innerHTML = buckets.map((bucket, index) => {
    const label = dateRange(bucket.start, bucket.end);
    const short = state.days === 7
      ? fromDay(bucket.start).toLocaleDateString('en', { weekday: 'short' })
      : index === selected ? dayLabel(bucket.end) : dayLabel(bucket.start);
    const showMobile = index === 0 || index === selected || index % 3 === 0;
    const height = 100 * bucket.cents / ceiling;
    return `<button type="button" class="chart-bar${index === selected ? ' latest' : ''}${height === 0 ? ' empty-bar' : ''}"
      data-bucket="${index}" data-label="${label}" data-amount="${amount(bucket.cents)}"
      aria-label="${label}, ${amount(bucket.cents)}" aria-pressed="${index === selected}"
      style="--height:${animate ? previousHeights[index] ?? '0%' : height + '%'}" data-height="${height}%">
      <span class="bar-fill"></span><span class="bar-label${showMobile ? ' mobile-tick' : ''}">${short}</span>
    </button>`;
  }).join('');
  $('#chart-tooltip').classList.remove('visible');
  if (animate) requestAnimationFrame(() => requestAnimationFrame(() => {
    for (const bar of bars.children) bar.style.setProperty('--height', bar.dataset.height);
  }));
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

function renderCategorySummary(records, total) {
  const host = $('#category-summary');
  const totals = categoryTotals(records);
  if (!totals.length) {
    host.innerHTML = '<p class="empty-state">Your spending categories will appear here as you add expenses.</p>';
    return;
  }
  const labels = totals.map(category => `${category.label} ${Math.round(category.cents / total * 100)}%`).join(', ');
  const segments = totals.map(category => `<span data-category="${category.id}" style="--share:${category.cents}" title="${category.label}"></span>`).join('');
  const rows = totals.slice(0, 4).map(category => `
    <button type="button" class="category-row" data-action="show-category" data-category="${category.id}">
      ${tile(category)}<span class="category-label">${category.label}</span>
      <span class="category-percent">${Math.round(category.cents / total * 100)}%</span>
      <strong>${amount(category.cents)}</strong>
    </button>`).join('');
  host.innerHTML = `<div class="category-strip" role="img" aria-label="${labels}">${segments}</div>
    <div class="category-list">${rows}</div>
    ${totals.length > 4 ? '<button type="button" class="text-link category-more" data-action="show-all-categories">View all categories</button>' : ''}`;
}

function transactionRows(records, emptyMessage = 'No expenses yet.') {
  if (!records.length) return `<p class="empty-state">${emptyMessage}</p>`;
  const today = toDay();
  return `<ul class="transaction-list">${records.map(record => {
    const category = categoryFor(record.category);
    const note = escapeText(String(record.note || record.merchant || '').trim() || category.label);
    const label = record.day === today ? 'Today' : record.day === shiftDay(today, -1) ? 'Yesterday' : dayLabel(record.day);
    return `<li><button class="transaction" type="button" data-action="edit" data-id="${escapeText(record.id)}">
      ${tile(category)}<span class="transaction-info"><strong>${note}</strong>
      <span>${category.label} <span aria-hidden="true">·</span> ${label}</span></span>
      <strong class="transaction-amount">${amount(-record.cents)}</strong>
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
      ${activity.period ? button(activity.period === 'month' ? monthLabel(toDay()) : `Last ${state.days} days`, { action: 'clear-period', style: 'quiet', symbol: 'close' }) : ''}
    </div>
    <div class="ledger-status" id="ledger-status" aria-live="polite"></div>
    <div id="ledger-results"></div>
  </section>`;
  updateLedger();
}

function updateLedger() {
  let records = state.records;
  const { today, start } = range();
  if (activity.period === 'range') records = during(records, start, today);
  if (activity.period === 'month') records = budgetStats(today).records;
  if (activity.category) records = records.filter(record => categoryFor(record.category).id === activity.category);
  const query = activity.query.trim().toLocaleLowerCase();
  if (query) records = records.filter(record => `${record.note ?? ''} ${record.merchant ?? ''} ${categoryFor(record.category).label}`.toLocaleLowerCase().includes(query));
  $('#ledger-status').textContent = `${records.length} ${records.length === 1 ? 'expense' : 'expenses'} · ${amount(sum(records))}`;
  $('#ledger-results').innerHTML = transactionRows([...records].sort(descending),
    state.records.length ? 'No expenses match these filters.' : 'Add an expense to start your transaction history.');
}

function budgetStats(today) {
  const start = `${today.slice(0, 7)}-01`;
  const records = during(state.records, start, today);
  const spent = sum(records);
  return { records, spent, remaining: (state.budget ?? 0) - spent };
}

function budgetCard(today, full = false) {
  const { spent, remaining } = budgetStats(today);
  const title = full ? 'Budget remaining' : 'Remaining budget';
  const controls = state.budget
    ? button('', { symbol: 'edit', action: 'budget-edit', classes: 'icon-button', attributes: 'aria-label="Edit monthly budget" title="Edit monthly budget"' })
    : '';
  if (!state.budget) return `${panelHeader(title)}<p class="empty-state">Set a monthly limit to see what’s left to spend.</p>
    ${button('Set budget', { symbol: 'plus', action: 'budget-edit', style: 'emphasis' })}`;

  const used = spent / state.budget;
  return `${panelHeader(title, controls)}
    <div class="budget-figure${remaining < 0 ? ' over' : ''}"><strong data-money="remaining"></strong>
      <span>${remaining < 0 ? 'over budget' : `of ${amount(state.budget)}`}</span></div>
    <div class="budget-meter" role="meter" aria-label="Monthly budget used" aria-valuemin="0" aria-valuemax="100"
      aria-valuenow="${Math.min(100, Math.round(used * 100))}" aria-valuetext="${Math.round(used * 100)}% used">
      <span class="${used > 1 ? 'over' : ''}" style="width:${Math.min(100, used * 100)}%"></span>
    </div>
    <div class="budget-meta"><span>${monthLabel(today)}</span><span>${amount(spent)} spent</span></div>`;
}

function renderBudget() {
  const today = toDay();
  const { records, remaining } = budgetStats(today);
  view.innerHTML = `<div class="split budget-page">
    <section class="panel budget-panel budget-main">${budgetCard(today, true)}</section>
    <section class="panel categories-panel">${panelHeader('This month by category')}<div id="category-summary"></div></section>
  </div>`;
  money('remaining', remaining);
  renderCategorySummary(records, sum(records));
}

function renderPage(transition = false) {
  const page = currentPage();
  const route = location.hash || '#overview';
  const changed = renderedRoute !== route;
  renderedRoute = route;
  renderedDate = toDay();
  renderShell(page);
  if (page === 'overview') renderOverview();
  if (page === 'transactions') renderTransactions();
  if (page === 'budget') renderBudget();
  features.renderers[page]?.();
  if (transition && changed) {
    if (!reducedMotion.matches) view.animate([{ opacity: 0.6, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    window.scrollTo(0, 0);
    focusView();
  }
}

function focusView() {
  const title = $('#page-title');
  title.tabIndex = -1;
  title.focus({ preventScroll: true });
}

function refreshPage() {
  if (currentPage() === 'overview') updateOverview(true);
  else if (currentPage() === 'transactions') updateLedger();
  else if (currentPage() === 'budget') renderBudget();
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
  draft = { record, raw: record ? String(record.cents / 100) : '', category };
  expenseDialog.innerHTML = `${modalHead('expense-title', record ? 'Edit expense' : 'Add expense')}
    <form id="expense-form" novalidate>
      <div class="expense-columns">
        <div class="keypad-side">
          <label class="field-label" for="expense-amount">Amount</label>
          <div class="amount-pad"><span aria-hidden="true">₹</span>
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
  if (!cents) return expenseError('Enter an amount greater than ₹0.', $('#expense-amount'));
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
    ...edit, id: edit?.id ?? crypto.randomUUID(), cents, category: draft.category, day, note, merchant,
    createdAt: edit?.createdAt ?? Date.now(),
  };
  const records = edit ? state.records.map(item => item.id === edit.id ? record : item) : [...state.records, record];
  if (!commit({ records, lastCategory: draft.category })) return;
  audio('save');
  expenseDialog.close();
  refreshPage();
  notify(edit ? 'Expense updated' : 'Expense saved');
}

function openBudget() {
  budgetDialog.innerHTML = `${modalHead('budget-title', state.budget ? 'Edit monthly budget' : 'Set monthly budget')}
    <form id="budget-form">
      <label class="detail-field">Monthly limit (₹)
        <input id="budget-amount" type="text" inputmode="decimal" value="${state.budget ? state.budget / 100 : ''}" placeholder="35000" autocomplete="off" required autofocus>
      </label>
      <p class="form-error" id="budget-error" role="alert"></p>
      ${button('Save budget', { symbol: 'check', style: 'primary', type: 'submit', classes: 'save-button' })}
    </form>`;
  budgetDialog.showModal();
}

function saveBudget(event) {
  event.preventDefault();
  const input = $('#budget-amount');
  const budget = parseAmount(input.value.trim());
  if (!budget) {
    $('#budget-error').textContent = 'Enter a monthly limit from ₹0.01 to ₹99,99,999.99.';
    input.focus();
    return;
  }
  if (!commit({ budget, sampleBudget: false })) return;
  audio('save');
  budgetDialog.close();
  refreshPage();
  $('[data-action="budget-edit"]')?.focus({ preventScroll: true });
  notify('Budget saved');
}

function renderSettings() {
  settingsDialog.innerHTML = `${modalHead('settings-title', 'Settings')}
    <div class="settings-row"><div><strong>Mechanical sounds</strong><p>Clacks for buttons, keys, and saving.</p></div>
      ${button(state.sound ? 'On' : 'Off', { action: 'toggle-sound', symbol: state.sound ? 'sound' : 'mute', attributes: `aria-label="Mechanical sounds" aria-pressed="${state.sound}"` })}
    </div>
    ${hasSamples() ? `<div class="settings-row"><div><strong>Sample data</strong><p>Remove the example expenses and example budget.</p></div>
      ${button('Remove samples', { action: 'clear-samples' })}</div><div id="sample-confirm"></div>` : ''}
    <p class="storage-note">Your expenses and preferences are saved in this browser.</p>`;
}

function showTransactions(category = '') {
  const period = currentPage() === 'overview' ? 'range' : 'month';
  activity = { query: '', category, period };
  if (currentPage() === 'transactions') renderTransactions();
  else location.hash = 'transactions';
}

const features = createFeatures({
  view, getState: () => state, commit, button, panelHeader, modalHead, escapeText, transactionRows, audio, notify,
});

const actions = {
  ...features.actions,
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
    const days = Number(control.dataset.days);
    if (days !== state.days && commit({ days })) updateOverview(true);
  },
  'show-category': control => showTransactions(control.dataset.category),
  'show-all-categories': () => showTransactions(),
  'clear-period': () => { activity.period = ''; renderTransactions(); $('#transaction-search').focus(); },
  'budget-edit': () => openBudget(),
  'toggle-sound': control => {
    if (!commit({ sound: !state.sound })) return;
    audio();
    const insideDialog = settingsDialog.open;
    $('#rail-settings').innerHTML = button('Sound ' + (state.sound ? 'on' : 'off'), {
      action: 'toggle-sound', symbol: state.sound ? 'sound' : 'mute', style: 'quiet', attributes: `aria-pressed="${state.sound}"`,
    });
    if (insideDialog) renderSettings();
    const scope = insideDialog ? settingsDialog : $('#rail-settings');
    if (!control.isConnected) scope.querySelector('[data-action="toggle-sound"]').focus();
  },
  delete: () => {
    $('#delete-confirm').innerHTML = `<div class="confirmation"><p>Delete this expense?</p>
      ${button('Cancel', { action: 'cancel-delete', style: 'quiet' })}${button('Delete expense', { action: 'confirm-delete', style: 'destructive' })}</div>`;
    $('[data-action="cancel-delete"]').focus();
  },
  'cancel-delete': () => { $('#delete-confirm').replaceChildren(); $('[data-action="delete"]').focus(); },
  'confirm-delete': () => {
    if (!commit({ records: state.records.filter(record => record.id !== draft.record.id) })) return;
    expenseDialog.close();
    refreshPage();
    focusView();
    notify('Expense deleted');
  },
  'clear-samples': () => {
    $('#sample-confirm').innerHTML = `<div class="confirmation"><p>Remove the sample data?</p>
      ${button('Cancel', { action: 'cancel-clear', style: 'quiet' })}${button('Remove', { action: 'confirm-clear', style: 'destructive' })}</div>`;
    $('[data-action="cancel-clear"]').focus();
  },
  'cancel-clear': () => { $('#sample-confirm').replaceChildren(); $('[data-action="clear-samples"]').focus(); },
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
    if (!['key', 'toggle-sound', 'wrapped-slide'].includes(control.dataset.action)) audio();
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
  if (event.target.id === 'budget-form') saveBudget(event);
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target.id === 'transaction-search') {
    activity.query = target.value;
    updateLedger();
  }
  if (target.id === 'expense-amount') {
    let value = target.value.trim().replace(/^₹\s*/, '').replaceAll(',', '');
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
  if (event.target.id === 'transaction-category') {
    audio();
    activity.category = event.target.value;
    updateLedger();
  }
});

document.addEventListener('keydown', event => {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing || event.defaultPrevented) return;
  const target = event.target;
  const isField = target.matches?.('input, select, textarea, [contenteditable="true"]');
  if (expenseDialog.open && keys.includes(event.key) && (!isField || target.id === 'expense-amount')) {
    if (target.id !== 'expense-amount') event.preventDefault();
    if (expenseDialog.querySelector('#delete-confirm').childElementCount) return;
    if (target.id !== 'expense-amount') keypad(event.key);
    const key = [...expenseDialog.querySelectorAll('[data-key]')].find(control => control.dataset.key === event.key);
    if (key && !reducedMotion.matches) key.animate([{ transform: 'translate(1px, 3px)', boxShadow: '1px 0 var(--ink)' }, {}], { duration: 130 });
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
  if (location.hash === '#workspace') return;
  renderPage(true);
});
window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  state = readState(toDay());
  if (!document.querySelector('dialog[open]')) renderPage();
});

function refreshDate() {
  if (renderedDate !== toDay() && !document.querySelector('dialog[open]')) renderPage();
}

function scheduleDateRefresh() {
  const nextDay = fromDay(shiftDay(toDay(), 1));
  setTimeout(() => {
    refreshDate();
    scheduleDateRefresh();
  }, nextDay.getTime() - Date.now() + 50);
}

document.addEventListener('visibilitychange', refreshDate);
document.addEventListener('close', refreshDate, true);

if (!localStorageAvailable()) notify('Browser storage is unavailable.', 'close');
renderPage();
scheduleDateRefresh();

function localStorageAvailable() {
  try {
    const existing = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (existing?.trackingStart === state.trackingStart) return true;
  } catch { /* The write below handles an unavailable store. */ }
  return commit();
}
