import { icon } from './icons.js?v=5';
import { amount, categoryFor, dayLabel, demoRecords, fromDay, isDay, monthLabel, parseAmount, shiftDay, sum, toDay } from './model.js?v=5';
import { goalProgress, makeRecap, monthStart, personalExpenses, recapPeriods, shiftMonth, streakStats } from './insights.js?v=5';
import { recapCard } from './recap-card.js?v=5';

export const sampleRecapRoute = '#wrapped-sample';

export const featurePages = {
  streaks: { nav: 'No-spend streaks', shortNav: 'Streaks', title: 'No-spend streaks', icon: 'streak' },
  wrapped: { nav: 'OUTFLOW Wrapped', shortNav: 'Wrapped', title: 'OUTFLOW Wrapped', icon: 'spark' },
  savings: { nav: 'Savings goals', shortNav: 'Savings', title: 'Savings goals', icon: 'target' },
};

const sampleMerchants = {
  'Blue Tokai Coffee': 'Blue Tokai Coffee',
  'Uber ride': 'Uber',
  'Sunday Supply': 'Sunday Supply',
  Groceries: 'Market Lane',
  'Coffee and breakfast': 'Blue Tokai Coffee',
  'Dinner out': 'Juniper Kitchen',
  'Internet bill': 'City Broadband',
  'Electricity bill': 'City Utilities',
  'Bookshop': 'Paper Trail Books',
  food: 'Market Lane',
  shopping: 'Sunday Supply',
  transport: 'City Transit',
  bills: 'City Utilities',
  fun: 'Parkside Cinema',
  health: 'Wellness Pharmacy',
  other: 'Corner Store',
};

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const milestones = [3, 7, 14, 30, 60, 100, 365];
const countLabel = (number, singular, plural = singular + 's') => `${number} ${number === 1 ? singular : plural}`;
const fullDate = day => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(fromDay(day));

export function createFeatures({ view, getState, commit, button, panelHeader, modalHead, escapeText, transactionRows, audio, notify }) {
  const $ = selector => document.querySelector(selector);
  const toolsDialog = $('#tools-dialog');
  const goalDialog = $('#goal-dialog');
  const story = $('#wrapped-dialog');
  let selectedDay = toDay();
  let selectedMonth = monthStart(selectedDay);
  let activeReport;
  let sampleSelection = {};
  let preparedCard;
  let readyCard;
  let storyIndex = 0;
  let slides = [];

  function globalNotice(message, symbol = 'check') {
    if (story.open) $('#wrapped-status').textContent = message;
    else notify(message, symbol);
  }

  function showTools() {
    toolsDialog.innerHTML = `${modalHead('tools-title', 'Tools')}
      <nav class="tools-menu" aria-label="Outflow tools">${Object.entries(featurePages).map(([id, page]) =>
        `<a class="tool-link" data-tool-link data-link="tool" href="#${id}">${icon(page.icon, 21)}<strong>${page.nav}</strong></a>`).join('')}
      </nav>`;
    toolsDialog.showModal();
  }

  toolsDialog.addEventListener('click', event => {
    if (event.target.closest('[data-tool-link]')) toolsDialog.close();
  });

  function stat(label, value, symbol, emphasis = false) {
    return `<section class="panel feature-stat${emphasis ? ' feature-stat-dark' : ''}">
      <span class="feature-stat-icon">${icon(symbol, 22)}</span>
      <div><h2>${label}</h2><strong>${value}</strong> <span>${value === 1 ? 'day' : 'days'}</span></div>
    </section>`;
  }

  function renderStreaks() {
    const state = getState();
    const today = toDay();
    const firstMonth = monthStart(state.trackingStart);
    const thisMonth = monthStart(today);
    if (selectedMonth < firstMonth || selectedMonth > thisMonth) selectedMonth = thisMonth;
    if (monthStart(selectedDay) !== selectedMonth || selectedDay > today || selectedDay < state.trackingStart) {
      selectedDay = selectedMonth === thisMonth ? today : selectedMonth < state.trackingStart ? state.trackingStart : selectedMonth;
    }

    const records = personalExpenses(state.records);
    const stats = streakStats(records, state.trackingStart, today);
    const reached = milestones.findLast(value => value <= stats.current && value > state.celebratedStreak);
    const celebrate = reached && commit({ celebratedStreak: reached });
    const upcoming = milestones.find(value => value > stats.current);
    const lastOfMonth = shiftDay(shiftMonth(selectedMonth, 1), -1);
    const monthlyRecords = records.filter(record => record.day >= selectedMonth && record.day <= lastOfMonth);
    const spending = new Map();
    for (const record of monthlyRecords) spending.set(record.day, (spending.get(record.day) ?? 0) + record.cents);
    const leading = (fromDay(selectedMonth).getDay() + 6) % 7;
    const cells = Array.from({ length: fromDay(lastOfMonth).getDate() }, (_, index) => {
      const day = shiftDay(selectedMonth, index);
      const status = day < state.trackingStart || day > today ? 'untracked' : spending.has(day) ? 'spent' : day === today ? 'pending' : 'clear';
      const label = {
        untracked: 'Outside tracking dates', spent: `Spent ${amount(spending.get(day) ?? 0)}`,
        pending: 'In progress', clear: 'No spending',
      }[status];
      return `<button type="button" class="calendar-day ${status}" data-action="streak-day" data-day="${day}"
        aria-label="${fullDate(day)}, ${label}" aria-pressed="${day === selectedDay}" ${day === today ? 'aria-current="date"' : ''}
        ${status === 'untracked' ? 'disabled' : ''}><span>${index + 1}</span></button>`;
    });
    const controls = `<div class="calendar-controls">
      ${button('', { action: 'streak-month', symbol: 'down', classes: 'icon-button previous', attributes: `data-step="-1" aria-label="Previous month" ${selectedMonth === firstMonth ? 'disabled' : ''}` })}
      ${button('', { action: 'streak-month', symbol: 'down', classes: 'icon-button next', attributes: `data-step="1" aria-label="Next month" ${selectedMonth === thisMonth ? 'disabled' : ''}` })}
    </div>`;
    const dayRecords = monthlyRecords.filter(record => record.day === selectedDay);
    const daySummary = dayRecords.length ? amount(sum(dayRecords)) + ' spent'
      : selectedDay === today ? 'No expenses recorded yet today.' : 'No expenses recorded.';
    view.innerHTML = `<div class="feature-stack">
      <div class="streak-stats">
        ${stat('Current streak', stats.current, 'streak', true)}
        ${stat('Longest streak', stats.longest, 'target')}
        ${stat('No-spend days this month', stats.thisMonth, 'calendar')}
      </div>
      <div class="split streak-layout">
        <section class="panel calendar-panel">
          ${panelHeader(monthLabel(selectedMonth), controls)}
          <div class="calendar-grid" role="group" aria-label="${monthLabel(selectedMonth)} expense calendar">
            ${weekdays.map(day => `<span class="calendar-weekday" aria-hidden="true">${day}</span>`).join('')}
            ${'<span aria-hidden="true"></span>'.repeat(leading)}
            ${cells.join('')}
          </div>
          <div class="calendar-legend" aria-label="Calendar key">
            <span><i class="clear"></i>No spend</span><span><i class="spent"></i>Spent</span><span><i class="pending"></i>In progress</span>
          </div>
        </section>
        <div class="feature-stack streak-aside">
          <section class="panel streak-day-detail">
            ${panelHeader(fullDate(selectedDay))}
            <p class="feature-note" role="status">${daySummary}</p>
            ${dayRecords.length ? transactionRows(dayRecords) : ''}
          </section>
          <section class="panel milestone-panel${celebrate ? ' milestone-animate' : ''}">
            ${panelHeader(celebrate ? 'Milestone reached' : 'Streak milestones', icon('spark', 24))}
            <p class="feature-note">${celebrate ? `${reached} days in a row with no expenses.` : upcoming ? `Next milestone: ${upcoming} days.` : 'You reached the 365-day milestone.'}</p>
            <div class="milestone-list" aria-label="Milestones">
              ${milestones.map(value => `<span class="milestone-chip${value <= stats.longest ? ' unlocked' : ''}"
                aria-label="${value} days${value <= stats.longest ? ', reached' : ''}">${value}d</span>`).join('')}
            </div>
          </section>
        </div>
      </div>
      <p class="feature-note tracking-note">Tracking since ${fullDate(state.trackingStart)}. No-spend days count after midnight.</p>
    </div>`;
  }

  function periodSelection(recap, trackingStart, through) {
    const mode = recap.mode === 'year' ? 'year' : 'month';
    const periods = recapPeriods(mode, trackingStart, through);
    const saved = recap[mode];
    return { mode, periods, period: periods.find(item => item.value === saved)?.value ?? periods[0].value };
  }

  function renderWrapped() {
    const sample = location.hash === sampleRecapRoute;
    const today = toDay();
    const through = sample ? shiftDay(monthStart(today), -1) : today;
    const state = getState();
    const records = sample ? demoRecords(through).map(record => ({
      ...record, merchant: sampleMerchants[record.note] ?? sampleMerchants[record.category],
    })) : personalExpenses(state.records);
    const trackingStart = sample ? records.at(-1).day : state.trackingStart;
    const { mode, periods, period } = periodSelection(sample ? sampleSelection : state.recap, trackingStart, through);
    const report = { ...makeRecap(records, mode, period, trackingStart, through, { completeThrough: sample }), sample };
    activeReport = report;
    readyCard = null;
    preparedCard = recapCard(report).then(file => {
      if (report === activeReport) readyCard = file;
      return file;
    }).catch(() => null);
    view.innerHTML = `<div class="feature-stack">
      <div class="wrapped-controls">
        <div class="ranges" role="group" aria-label="Recap type">
          ${['month', 'year'].map(kind => `<button type="button" data-action="wrapped-mode" data-mode="${kind}"
            aria-pressed="${kind === mode}">${kind === 'month' ? 'Monthly' : 'Yearly'}</button>`).join('')}
        </div>
        <div class="select-field"><select id="wrapped-period" aria-label="Recap period">
          ${periods.map(item => `<option value="${item.value}" ${period === item.value ? 'selected' : ''}>${item.label}</option>`).join('')}
        </select>${icon('down', 17)}</div>
      </div>
      <div class="split wrapped-layout">
        <section class="panel wrapped-cover">
          <span class="wrapped-mark">OUTFLOW<span>.</span>${sample ? ' · SAMPLE RECAP' : ''}</span>
          <h2>${report.label}</h2>
          <div class="wrapped-cover-amount">${amount(report.total)}</div>
          <p>${countLabel(report.count, 'expense')} over ${countLabel(report.days, 'tracked day')}</p>
          <div class="feature-actions">
            ${button('Play recap', { action: 'wrapped-play', symbol: 'play', classes: 'wrapped-play' })}
            ${button(sample ? 'Back to my recap' : 'View sample recap', { action: 'wrapped-toggle-sample', classes: 'wrapped-play' })}
          </div>
        </section>
        <section class="panel recap-panel">
          ${panelHeader(sample ? 'Sample recap card' : 'Your recap card', icon('receipt', 23))}
          <dl class="recap-summary">
            <div><dt>Daily average</dt><dd>${amount(report.daily)}</dd></div>
            <div><dt>Top merchant</dt><dd>${escapeText(report.topMerchant?.label ?? 'No merchant names')}</dd></div>
            <div><dt>Top category</dt><dd>${report.category?.label ?? '—'}</dd></div>
            <div><dt>Spending days</dt><dd>${report.spendingDays} of ${report.days}</dd></div>
          </dl>
          <div class="feature-actions">${recapButtons()}</div>
        </section>
      </div>
    </div>`;
  }

  function recapButtons() {
    return button('Download PNG', { action: 'wrapped-download', symbol: 'download' }) +
      button('Share card', { action: 'wrapped-share', symbol: 'share' });
  }

  async function exportRecap(share) {
    try {
      const file = readyCard ?? await preparedCard;
      if (!file) throw new Error('Card could not be generated');
      if (share && navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: activeReport.sample ? 'OUTFLOW Wrapped sample' : 'OUTFLOW Wrapped' });
          return;
        } catch (error) {
          if (error.name === 'AbortError') return;
        }
      }
      if (share && navigator.clipboard?.write && typeof ClipboardItem === 'function') {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]);
          globalNotice('Recap image copied');
          return;
        } catch { /* Download remains available for browsers without image clipboard access. */ }
      }
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      globalNotice(share ? 'Recap downloaded for sharing' : 'Recap downloaded');
    } catch {
      globalNotice('Could not export the recap card', 'close');
    }
  }

  function openStory() {
    const report = activeReport;
    const biggest = report.biggest;
    const merchant = report.topMerchant;
    const category = report.category;
    const expenseName = biggest ? biggest.merchant || biggest.note || categoryFor(biggest.category).label : '';
    slides = [
      { label: 'Total spending', value: amount(report.total), note: `${amount(report.daily)} per tracked day on average`, symbol: 'receipt' },
      { label: 'Biggest expense', value: biggest ? amount(biggest.cents) : '—',
        note: biggest ? `${expenseName} · ${fullDate(biggest.day)}` : 'No expenses recorded in this period.', symbol: 'trend' },
      { label: 'Top merchant', value: merchant?.label ?? '—',
        note: merchant ? `${amount(merchant.cents)} spent there across recorded expenses` : 'Add merchant names to expenses to see your top merchant.', symbol: 'shopping' },
      { label: 'Most expensive category', value: category?.label ?? '—',
        note: category ? `${amount(category.cents)} · ${Math.round(category.cents * 100 / report.total)}% of spending` : 'No expenses recorded in this period.',
        symbol: category?.id ?? 'overview' },
      { label: 'Spending habits', value: report.busiestDay ?? '—',
        note: report.busiestDay ? `${report.weekdayShare}% of spending happened on this weekday.` : 'No spending days in this period.',
        extra: `${countLabel(report.spendingDays, 'spending day')} · ${countLabel(report.noSpend, 'no-spend day')}`, symbol: 'calendar' },
    ];
    storyIndex = 0;
    story.innerHTML = `
      <header class="story-header">
        <div><strong id="wrapped-title">OUTFLOW Wrapped</strong><span>${report.sample ? 'Sample recap · ' : ''}${report.label}</span></div>
        ${button('', { action: 'close', symbol: 'close', classes: 'icon-button', attributes: 'aria-label="Close recap"' })}
      </header>
      <div class="story-progress" aria-hidden="true">${slides.map(() => '<span></span>').join('')}</div>
      <div class="story-stage" id="story-stage" aria-live="polite" aria-atomic="true"></div>
      <footer class="story-footer">
        <div class="feature-actions">${recapButtons()}</div>
        <div class="story-nav">
          ${button('Back', { action: 'wrapped-slide', attributes: 'data-step="-1"' })}
          ${button('Next', { action: 'wrapped-slide', attributes: 'data-step="1"', style: 'primary' })}
        </div>
      </footer>
      <div id="wrapped-status" class="story-status" role="status"></div>`;
    renderSlide(0, false);
    story.showModal();
  }

  function renderSlide(step, play = true) {
    const index = storyIndex + step;
    if (index < 0 || index >= slides.length) return;
    if (play) audio(index === slides.length - 1 ? 'save' : 'key');
    storyIndex = index;
    const slide = slides[index];
    story.dataset.inverse = String(index % 2 === 1);
    $('#story-stage').innerHTML = `<article class="story-content">
      <span class="story-icon">${icon(slide.symbol, 30)}</span>
      <p>${slide.label}</p>
      <h2>${escapeText(slide.value)}</h2>
      <p class="story-note">${escapeText(slide.note)}</p>
      ${slide.extra ? `<p class="story-extra">${slide.extra}</p>` : ''}
    </article>`;
    story.querySelectorAll('.story-progress span').forEach((dot, number) => dot.classList.toggle('filled', number <= index));
    const [back, next] = story.querySelectorAll('[data-action="wrapped-slide"]');
    back.disabled = index === 0;
    next.querySelector('span').textContent = index === slides.length - 1 ? 'Done' : 'Next';
    next.dataset.step = index === slides.length - 1 ? 'close' : '1';
  }

  function advanceStory(step) {
    if (step === 'close' || (step === '1' && storyIndex === slides.length - 1)) {
      audio();
      story.close();
    } else renderSlide(Number(step));
  }

  story.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    advanceStory(event.key === 'ArrowLeft' ? '-1' : '1');
  });

  function goalCard(goal, previousProgress, celebrate) {
    const progress = goalProgress(goal, toDay());
    const { saved, remaining, percentage, complete, monthly, months } = progress;
    const id = escapeText(goal.id);
    const activity = [...goal.entries].reverse().map(entry => `<li>
      <span>${entry.cents < 0 ? 'Withdrawal' : 'Contribution'} <small>${dayLabel(entry.day)}</small></span>
      <strong>${entry.cents > 0 ? '+' : ''}${amount(entry.cents)}</strong>
    </li>`).join('');
    const monthlyValue = complete ? amount(0) : months ? amount(monthly) + ' / month' : 'Past due';
    return `<article class="panel goal-card${previousProgress !== null ? ' progress-updated' : ''}${celebrate ? ' milestone-animate' : ''}" data-goal-card="${id}">
      <header class="goal-heading"><div><h2>${escapeText(goal.name)}</h2>
        <p class="feature-note">Target date ${fullDate(goal.deadline)}</p></div>
        ${complete ? `<span class="goal-badge">${icon('check', 16)}Goal reached</span>` : ''}
      </header>
      <div class="goal-total"><strong>${amount(saved)}</strong><span>of ${amount(goal.target)}</span></div>
      <div class="budget-meter goal-meter" role="meter" aria-label="Savings goal progress" aria-valuemin="0"
        aria-valuemax="100" aria-valuenow="${percentage}" aria-valuetext="${percentage}% complete">
        <span style="--goal-progress:${percentage}%;--previous-progress:${previousProgress ?? percentage}%"></span>
      </div>
      <div class="goal-progress-label">${percentage}% complete</div>
      <dl class="goal-numbers">
        <div><dt>Remaining</dt><dd>${amount(remaining)}</dd></div>
        <div><dt>Required monthly savings</dt><dd>${monthlyValue}</dd></div>
      </dl>
      <div class="feature-actions">
        ${button('Add contribution', { action: 'goal-contribute', symbol: 'plus', style: 'primary', attributes: `data-goal="${id}" data-kind="add"` })}
        ${button('Withdraw', { action: 'goal-contribute', symbol: 'minus', attributes: `data-goal="${id}" data-kind="withdraw" ${saved <= 0 ? 'disabled' : ''}` })}
      </div>
      ${activity ? `<details class="goal-history"><summary>Contribution history</summary><ul>${activity}</ul></details>` : ''}
    </article>`;
  }

  function renderSavings(animateId, celebrate = false, previousProgress = null) {
    const { goals } = getState();
    view.innerHTML = `<div class="feature-stack">
      <div class="feature-toolbar"><p class="feature-note">Savings contributions are tracked separately from expenses.</p>
        ${button('New goal', { action: 'goal-new', symbol: 'plus', style: 'primary' })}
      </div>
      ${goals.length ? `<div class="goals-grid">${goals.map(goal => goalCard(goal, animateId === goal.id ? previousProgress : null, celebrate && animateId === goal.id)).join('')}</div>` :
        `<section class="panel savings-empty">${icon('target', 32)}${panelHeader('Save toward a goal')}
          <p class="feature-note">Set a target amount and deadline to see what to put aside each month.</p></section>`}
    </div>`;
  }

  function openGoal(control) {
    const goal = control.dataset.goal ? getState().goals.find(item => item.id === control.dataset.goal) : null;
    if (control.dataset.goal && !goal) return;
    const withdraw = control.dataset.kind === 'withdraw';
    const title = goal ? withdraw ? 'Withdraw savings' : 'Add contribution' : 'New savings goal';
    const fields = goal ? `<p class="feature-note">${escapeText(goal.name)} · ${amount(goalProgress(goal, toDay()).saved)} saved</p>
      <label class="detail-field">Amount (₹)<input name="amount" type="text" inputmode="decimal" required autofocus></label>` :
      `<label class="detail-field">Goal name<input name="name" type="text" maxlength="80" autocomplete="off" required autofocus></label>
      <label class="detail-field">Target amount (₹)<input name="amount" type="text" inputmode="decimal" required></label>
      <label class="detail-field">Deadline<input name="deadline" type="date" min="${toDay()}" required></label>`;
    goalDialog.innerHTML = `${modalHead('goal-title', title)}
      <form id="goal-form" novalidate data-goal="${escapeText(goal?.id)}" data-kind="${withdraw ? 'withdraw' : 'add'}">
        ${fields}<p class="form-error" id="goal-error" role="alert"></p>
        ${button(goal ? withdraw ? 'Confirm withdrawal' : 'Save contribution' : 'Create goal',
          { type: 'submit', symbol: 'check', style: 'primary', classes: 'save-button' })}
      </form>`;
    goalDialog.showModal();
  }

  goalDialog.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    const fields = form.elements;
    const goals = getState().goals;
    const today = toDay();
    const cents = parseAmount(fields.amount.value.trim());
    const error = (message, field) => {
      $('#goal-error').textContent = message;
      field.focus();
    };
    if (!form.dataset.goal && !fields.name.value.trim()) return error('Enter a name for this goal.', fields.name);
    if (!cents) return error('Enter an amount greater than ₹0.', fields.amount);

    let nextGoals;
    let celebration = false;
    let previousProgress = null;
    let message;
    let id = form.dataset.goal;
    if (id) {
      const goal = goals.find(item => item.id === id);
      const withdrawal = form.dataset.kind === 'withdraw';
      if (!goal) return error('This goal is no longer available.', fields.amount);
      const before = goalProgress(goal, today);
      previousProgress = before.percentage;
      if (withdrawal && cents > before.saved) return error('You can only withdraw what you’ve saved.', fields.amount);
      const entry = { id: crypto.randomUUID(), day: today, cents: withdrawal ? -cents : cents };
      const updated = { ...goal, entries: [...goal.entries, entry] };
      celebration = !before.complete && goalProgress(updated, today).complete;
      nextGoals = goals.map(item => item.id === goal.id ? updated : item);
      message = celebration ? 'Savings goal reached' : withdrawal ? 'Withdrawal recorded' : 'Contribution saved';
    } else {
      const deadline = fields.deadline.value;
      if (!isDay(deadline) || deadline < today) return error('Choose today or a future deadline.', fields.deadline);
      id = crypto.randomUUID();
      nextGoals = [...goals, { id, name: fields.name.value.trim(), target: cents, deadline, entries: [] }];
      message = 'Savings goal created';
    }

    if (!commit({ goals: nextGoals })) return error('Your changes could not be saved.', fields.amount);
    audio('save');
    goalDialog.close();
    renderSavings(id, celebration, previousProgress);
    const savedCard = [...view.querySelectorAll('[data-goal-card]')].find(card => card.dataset.goalCard === id);
    savedCard?.querySelector('[data-kind="add"]')?.focus({ preventScroll: true });
    notify(message);
  });

  function selectRecap(selection, focus) {
    if (activeReport.sample) sampleSelection = { ...sampleSelection, ...selection };
    else if (!commit({ recap: { ...getState().recap, ...selection } })) return;
    renderWrapped();
    $(focus)?.focus();
  }

  view.addEventListener('change', event => {
    if (event.target.id !== 'wrapped-period') return;
    audio();
    selectRecap({ [activeReport.mode]: event.target.value }, '#wrapped-period');
  });

  return {
    renderers: { streaks: renderStreaks, wrapped: renderWrapped, savings: renderSavings },
    actions: {
      tools: showTools,
      'streak-month': control => {
        selectedMonth = shiftMonth(selectedMonth, Number(control.dataset.step));
        renderStreaks();
        const next = view.querySelector(`[data-action="streak-month"][data-step="${control.dataset.step}"]:not(:disabled)`);
        (next ?? view.querySelector('.calendar-day[aria-pressed="true"]'))?.focus();
      },
      'streak-day': control => {
        selectedDay = control.dataset.day;
        renderStreaks();
        view.querySelector('.calendar-day[aria-pressed="true"]').focus();
      },
      'wrapped-mode': control => selectRecap({ mode: control.dataset.mode }, `[data-mode="${control.dataset.mode}"]`),
      'wrapped-play': openStory,
      'wrapped-toggle-sample': () => {
        location.hash = activeReport.sample ? '#wrapped' : sampleRecapRoute;
      },
      'wrapped-slide': control => advanceStory(control.dataset.step),
      'wrapped-download': () => exportRecap(false),
      'wrapped-share': () => exportRecap(true),
      'goal-new': openGoal,
      'goal-contribute': openGoal,
    },
  };
}
