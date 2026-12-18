import { convert, currencySymbol, displayCurrency, recordAmount } from './currency.js?v=23';
import { icon } from './icons.js?v=29';
import { amount, dayLabel, fromDay, isDay, monthLabel, parseAmount, shiftDay, sum, toDay } from './model.js?v=29';
import { goalProgress, monthStart, shiftMonth, spendingTimeline, streakStats } from './insights.js?v=29';

export const featurePages = {
  streaks: { nav: 'No-spend streaks', shortNav: 'Streaks', title: 'No-spend streaks', icon: 'streak' },
  savings: { nav: 'Savings goals', shortNav: 'Savings', title: 'Savings goals', icon: 'target' },
};

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const milestones = [3, 7, 14, 30, 60, 100, 365];
const fullDate = day => new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric' }).format(fromDay(day));

export function createFeatures({ view, getState, commit, button, panelHeader, modalHead, escapeText, transactionRows, audio, notify, toolPages, onMilestone }) {
  const $ = selector => document.querySelector(selector);
  const toolsDialog = $('#tools-dialog');
  const goalDialog = $('#goal-dialog');
  let selectedDay = toDay();
  let selectedMonth = monthStart(selectedDay);

  function showTools() {
    toolsDialog.innerHTML = `${modalHead('tools-title', 'Tools')}
      <nav class="tools-menu" aria-label="Outflow tools">${Object.entries(toolPages).map(([id, page]) =>
        `<a class="tool-link" data-tool-link data-link="tool" href="#${id}">${icon(page.icon, 21)}<strong>${page.nav}</strong></a>`).join('')}
        <button type="button" class="tool-link" data-action="command-open">${icon('search', 21)}<strong>Command palette</strong></button>
      </nav>`;
    toolsDialog.showModal();
  }

  toolsDialog.addEventListener('click', event => {
    if (event.target.closest('[data-tool-link], [data-action="command-open"]')) toolsDialog.close();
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

    const timeline = spendingTimeline(state.records, state.trackingStart, today);
    const stats = streakStats(timeline);
    const reached = milestones.findLast(value => value <= stats.current && value > state.celebratedStreak);
    const celebrate = reached && commit({ celebratedStreak: reached });
    const upcoming = milestones.find(value => value > stats.current);
    const lastOfMonth = shiftDay(shiftMonth(selectedMonth, 1), -1);
    const leading = (fromDay(selectedMonth).getDay() + 6) % 7;
    const cells = Array.from({ length: fromDay(lastOfMonth).getDate() }, (_, index) => {
      const day = shiftDay(selectedMonth, index);
      const status = timeline.status(day);
      const label = {
        untracked: 'Outside tracking dates', spent: `Spent ${amount(sum(timeline.expensesOn(day)))}`,
        pending: 'In progress', clear: 'No spending',
      }[status];
      return `<button type="button" class="calendar-day ${status}" style="--tile-order:${index}" data-action="streak-day" data-day="${day}"
        aria-label="${fullDate(day)}, ${label}" aria-pressed="${day === selectedDay}" ${day === today ? 'aria-current="date"' : ''}
        ${status === 'untracked' ? 'disabled' : ''}><span>${index + 1}</span></button>`;
    });
    const controls = `<div class="calendar-controls">
      ${button('', { action: 'streak-month', symbol: 'down', classes: 'icon-button previous', attributes: `data-step="-1" aria-label="Previous month" ${selectedMonth === firstMonth ? 'disabled' : ''}` })}
      ${button('', { action: 'streak-month', symbol: 'down', classes: 'icon-button next', attributes: `data-step="1" aria-label="Next month" ${selectedMonth === thisMonth ? 'disabled' : ''}` })}
    </div>`;
    const dayRecords = timeline.expensesOn(selectedDay);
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
    if (celebrate) onMilestone('streak', view.querySelector('.milestone-panel'));
  }

  function goalCard(goal, previousProgress, celebrate) {
    const progress = goalProgress(goal, toDay());
    const { saved, remaining, percentage, complete, monthly, months } = progress;
    const id = escapeText(goal.id);
    const activity = [...goal.entries].reverse().map(entry => `<li>
      <span>${entry.cents < 0 ? 'Withdrawal' : 'Contribution'} <small>${dayLabel(entry.day)}</small></span>
      <strong>${entry.cents > 0 ? '+' : ''}${recordAmount(entry)}</strong>
    </li>`).join('');
    const monthlyValue = complete ? amount(0) : months ? amount(monthly) + ' / month' : 'Past due';
    return `<article class="panel goal-card${previousProgress !== null ? ' progress-updated' : ''}${celebrate ? ' milestone-animate' : ''}" data-goal-card="${id}">
      <header class="goal-heading"><div><h2>${escapeText(goal.name)}</h2>
        <p class="feature-note">Target date ${fullDate(goal.deadline)}</p></div>
        ${complete ? `<span class="goal-badge">${icon('check', 16)}Goal reached</span>` : ''}
      </header>
      <div class="goal-total"><strong>${amount(saved)}</strong><span>of ${amount(progress.target)}</span></div>
      <div class="budget-meter goal-meter" role="meter" aria-label="Savings goal progress" aria-valuemin="0"
        aria-valuemax="100" ${percentage === null ? '' : `aria-valuenow="${percentage}"`} aria-valuetext="${percentage === null ? 'Conversion unavailable' : percentage + '% complete'}">
        <span style="--goal-progress:${percentage ?? 0}%;--previous-progress:${previousProgress ?? percentage ?? 0}%"></span>
        <i class="goal-rocket" aria-hidden="true" style="--goal-progress:${percentage ?? 0}%;--previous-progress:${previousProgress ?? percentage ?? 0}%">${icon('rocket', 15)}</i>
      </div>
      <div class="goal-progress-label">${percentage === null ? 'Conversion unavailable' : percentage + '% complete'}</div>
      <dl class="goal-numbers">
        <div><dt>Remaining</dt><dd>${amount(remaining)}</dd></div>
        <div><dt>Required monthly savings</dt><dd>${monthlyValue}</dd></div>
      </dl>
      <div class="feature-actions">
        ${button('Add contribution', { action: 'goal-contribute', symbol: 'plus', style: 'primary', attributes: `data-goal="${id}" data-kind="add"` })}
        ${button('Withdraw', { action: 'goal-contribute', symbol: 'minus', attributes: `data-goal="${id}" data-kind="withdraw" ${saved > 0 ? '' : 'disabled'}` })}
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
    const currency = displayCurrency();
    const title = goal ? withdraw ? 'Withdraw savings' : 'Add contribution' : 'New savings goal';
    const fields = goal ? `<p class="feature-note">${escapeText(goal.name)} · ${amount(goalProgress(goal, toDay()).saved)} saved</p>
      <label class="detail-field">Amount (<span data-currency-symbol>${escapeText(currencySymbol(currency))}</span>)<input name="amount" type="text" inputmode="decimal" required autofocus></label>` :
      `<label class="detail-field">Goal name<input name="name" type="text" maxlength="80" autocomplete="off" required autofocus></label>
      <label class="detail-field">Target amount (<span data-currency-symbol>${escapeText(currencySymbol(currency))}</span>)<input name="amount" type="text" inputmode="decimal" required></label>
      <label class="detail-field">Deadline<input name="deadline" type="date" min="${toDay()}" required></label>`;
    goalDialog.innerHTML = `${modalHead('goal-title', title)}
      <form id="goal-form" novalidate data-goal="${escapeText(goal?.id)}" data-kind="${withdraw ? 'withdraw' : 'add'}" data-currency="${currency}">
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
    const currency = form.dataset.currency;
    const goals = getState().goals;
    const today = toDay();
    const cents = parseAmount(fields.amount.value.trim());
    const error = (message, field) => {
      $('#goal-error').textContent = message;
      field.focus();
    };
    if (!form.dataset.goal && !fields.name.value.trim()) return error('Enter a name for this goal.', fields.name);
    if (!cents) return error(`Enter an amount greater than ${amount(0, false, currency)}.`, fields.amount);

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
      const withdrawalValue = convert(cents, currency);
      if (withdrawal && (!Number.isFinite(withdrawalValue) || !Number.isFinite(before.saved))) {
        return error('An original currency or exchange rate is missing for this withdrawal.', fields.amount);
      }
      if (withdrawal && withdrawalValue - before.saved > 1e-8) return error('You can only withdraw what you’ve saved.', fields.amount);
      const entry = { id: crypto.randomUUID(), day: today, createdAt: Date.now(), currency, cents: withdrawal ? -cents : cents };
      const updated = { ...goal, entries: [...goal.entries, entry] };
      celebration = !before.complete && goalProgress(updated, today).complete;
      nextGoals = goals.map(item => item.id === goal.id ? updated : item);
      message = celebration ? 'Savings goal reached' : withdrawal ? 'Withdrawal recorded' : 'Contribution saved';
    } else {
      const deadline = fields.deadline.value;
      if (!isDay(deadline) || deadline < today) return error('Choose today or a future deadline.', fields.deadline);
      id = crypto.randomUUID();
      nextGoals = [...goals, { id, name: fields.name.value.trim(), target: cents, currency, deadline, entries: [] }];
      message = 'Savings goal created';
    }

    if (!commit({ goals: nextGoals })) return error('Your changes could not be saved.', fields.amount);
    audio('save');
    goalDialog.close();
    renderSavings(id, celebration, previousProgress);
    const savedCard = [...view.querySelectorAll('[data-goal-card]')].find(card => card.dataset.goalCard === id);
    if (celebration) onMilestone('goal', savedCard);
    savedCard?.querySelector('[data-kind="add"]')?.focus({ preventScroll: true });
    notify(message);
  });

  return {
    renderers: { streaks: renderStreaks, savings: renderSavings },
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
      'goal-new': openGoal,
      'goal-contribute': openGoal,
    },
  };
}
