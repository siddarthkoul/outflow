import { convertedRecord, currencySymbol, displayCurrency, recordAmount, sourceCurrency } from './currency.js?v=23';
import { amount, categories, categoryFor, dayLabel, fromDay, isDay, parseAmount, shiftDay, toDay } from './model.js?v=26';
import { icon } from './icons.js?v=11';

const units = { day: 'days', week: 'weeks', month: 'months', year: 'years' };
const yearlyCycles = { day: 365.2425, week: 365.2425 / 7, month: 12, year: 1 };
const kinds = ['Subscription', 'Membership', 'Bill'];

export function dueDate(item, index = item.index) {
  const interval = index * item.every;
  if (item.unit === 'day' || item.unit === 'week') return shiftDay(item.anchor, interval * (item.unit === 'week' ? 7 : 1));
  const date = fromDay(item.anchor);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + interval * (item.unit === 'year' ? 12 : 1));
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, last));
  return toDay(date);
}

function indexOnOrAfter(item, today) {
  let low = item.index;
  if (dueDate(item, low) >= today) return low;
  let high = low + 1;
  while (dueDate(item, high) < today) high = low + (high - low) * 2;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (dueDate(item, middle) < today) low = middle;
    else high = middle;
  }
  return high;
}

export function recurringItems(value) {
  return value.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string' &&
    isDay(item.anchor) && Object.hasOwn(units, item.unit) && Number.isInteger(item.every) &&
    item.every >= 1 && item.every <= 99 && Number.isSafeInteger(item.index) && item.index >= 0 &&
    Number.isSafeInteger(item.cents) && item.cents > 0);
}

export function collectDue(state, today) {
  const added = [];
  const ids = new Set(state.records.map(record => record.id));
  let changed = false;
  const recurring = recurringItems(state.recurring).map(item => {
    if (item.status !== 'active' || !item.auto || dueDate(item) > today) return item;
    let index = item.index;
    for (let day = dueDate(item, index); day <= today; day = dueDate(item, ++index)) {
      const id = `recurring:${item.id}:${day}`;
      if (!ids.has(id)) added.push({ id, day, cents: item.cents, currency: sourceCurrency(item), category: item.category, merchant: item.name, note: item.name, createdAt: Date.now() });
    }
    changed = true;
    return { ...item, index };
  });
  return changed ? { recurring, records: [...state.records, ...added] } : null;
}

const cycle = item => item.every === 1
  ? { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Yearly' }[item.unit]
  : `Every ${item.every} ${units[item.unit]}`;
const annual = item => convertedRecord(item) * yearlyCycles[item.unit] / item.every;

export function createRecurring({ view, getState, commit, button, panelHeader, modalHead, escapeText, tile, audio, notify, refresh }) {
  const dialog = document.querySelector('#recurring-dialog');
  const items = () => recurringItems(getState().recurring);
  const upcoming = () => items().filter(item => item.status === 'active')
    .map(item => ({ ...item, next: dueDate(item, indexOnOrAfter(item, toDay())) }))
    .sort((a, b) => a.next.localeCompare(b.next));

  function rows(entries) {
    return `<ul class="transaction-list recurring-list">${entries.map(item => `<li>
      <button class="transaction" type="button" data-action="recurring-edit" data-id="${escapeText(item.id)}">
        ${tile(categoryFor(item.category))}
        <span class="transaction-info"><strong>${escapeText(item.name)}</strong>
          <span>${cycle(item)} · Next: ${dayLabel(item.next)}</span></span>
        <strong class="transaction-amount">${recordAmount(item, -1)}</strong>
      </button></li>`).join('')}</ul>`;
  }

  function render() {
    const active = upcoming();
    const yearly = active.reduce((total, item) => total + annual(item), 0);
    view.innerHTML = `<div class="feature-stack">
      <div class="feature-toolbar"><p class="feature-note">Manage subscriptions, memberships, and bills.</p>${button('Add recurring expense', { action: 'recurring-new', symbol: 'plus', style: 'primary' })}</div>
      <div class="split recurring-totals">
        <section class="panel">${panelHeader('Estimated monthly cost')}<p class="recurring-total">${amount(yearly / 12)}</p></section>
        <section class="panel">${panelHeader('Estimated yearly cost')}<p class="recurring-total">${amount(yearly)}</p></section>
      </div>
      <section class="panel">${panelHeader('Upcoming payments')}${active.length ? rows(active) : '<p class="empty-state">Upcoming payments will appear here.</p>'}</section>
      ${items().length ? `<section class="panel">${panelHeader('Billing schedules')}
        <ul class="schedule-list">${items().map(item => `<li>
          <div><strong>${escapeText(item.name)}</strong><p class="feature-note">${escapeText(item.kind)} · ${cycle(item)} · ${item.status === 'cancelled' ? 'Cancelled' : item.status === 'paused' ? 'Paused' : item.auto ? 'Auto-logging on' : 'Active'}</p></div>
          <div class="feature-actions">
            ${item.status === 'cancelled' ? '' : button('Edit', { action: 'recurring-edit', attributes: `data-id="${escapeText(item.id)}"` }) +
              button(item.status === 'paused' ? 'Resume' : 'Pause', { action: 'recurring-toggle', attributes: `data-id="${escapeText(item.id)}"` }) +
              button('Cancel schedule', { action: 'recurring-cancel', style: 'quiet', attributes: `data-id="${escapeText(item.id)}"` })}
          </div></li>`).join('')}</ul></section>` : ''}
    </div>`;
  }

  function summary() {
    const entries = upcoming().slice(0, 3);
    return panelHeader('Recurring expenses', '<a class="text-link" data-link="recurring" href="#recurring">View all</a>') +
      (entries.length ? rows(entries) : '<p class="empty-state">Track subscriptions, memberships, and bills here.</p>') +
      button('Add recurring expense', { action: 'recurring-new', symbol: 'plus', classes: 'recurring-add' });
  }

  function open(item) {
    const currency = item ? sourceCurrency(item) : displayCurrency();
    const next = item ? dueDate(item, indexOnOrAfter(item, toDay())) : toDay();
    dialog.innerHTML = `${modalHead('recurring-title', item ? 'Edit recurring expense' : 'Add recurring expense')}
      <form id="recurring-form" class="recurring-form" data-id="${escapeText(item?.id)}" data-currency="${currency ?? ''}">
        <label class="detail-field">Name<input name="name" required maxlength="80" value="${escapeText(item?.name)}" placeholder="e.g. Internet bill"></label>
        <div class="recurring-fields">
          <label class="detail-field">Amount (${currency ? escapeText(currencySymbol(currency)) : 'currency unverified'})<input name="amount" required inputmode="decimal" value="${item ? item.cents / 100 : ''}"></label>
          <label class="detail-field">Type<select name="kind">${kinds.map(kind => `<option ${item?.kind === kind ? 'selected' : ''}>${kind}</option>`).join('')}</select></label>
          <label class="detail-field">Category<select name="category">${categories.map(category => `<option value="${category.id}" ${category.id === (item?.category ?? 'bills') ? 'selected' : ''}>${category.label}</option>`).join('')}</select></label>
          <label class="detail-field">Next payment<input name="anchor" type="date" min="${toDay()}" required value="${next}"></label>
        </div>
        <div class="recurring-fields">
          <label class="detail-field">Repeat every<input name="every" type="number" min="1" max="99" required value="${item?.every ?? 1}"></label>
          <label class="detail-field">Cycle<select name="unit">${Object.entries(units).map(([unit, label]) => `<option value="${unit}" ${unit === (item?.unit ?? 'month') ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        </div>
        <label class="check-field"><input name="auto" type="checkbox" ${item?.auto ? 'checked' : ''}> Log payments automatically</label>
        <p class="feature-note">Due payments are logged when OUTFLOW is open. This tracks charges without paying the bill.</p>
        <p class="form-error" role="alert"></p>
        ${button('Save schedule', { type: 'submit', style: 'primary', classes: 'save-button' })}
      </form>`;
    dialog.querySelector('[name="anchor"]').dataset.previous = next;
    dialog.showModal();
  }

  dialog.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    const fields = form.elements;
    const currency = form.dataset.currency || null;
    const value = name => fields.namedItem(name).value;
    const name = value('name').trim();
    const cents = parseAmount(value('amount').trim());
    if (!name || !cents) {
      form.querySelector('.form-error').textContent = `Enter a name and an amount greater than ${currency ? amount(0, false, currency) : '0'}.`;
      return;
    }
    const old = items().find(item => item.id === form.dataset.id);
    if (form.dataset.id && (!old || old.status === 'cancelled')) return;
    const every = Number(value('every'));
    const unit = value('unit');
    const anchor = value('anchor');
    if (!isDay(anchor) || anchor < toDay() || !Object.hasOwn(units, unit)) return;
    const auto = fields.namedItem('auto').checked;
    const keepSchedule = old && old.every === every && old.unit === unit && anchor === fields.namedItem('anchor').dataset.previous && old.auto === auto;
    const item = {
      id: old?.id ?? crypto.randomUUID(), name, cents, currency, every, unit, auto, kind: value('kind'),
      category: value('category'), status: old?.status ?? 'active',
      anchor: keepSchedule ? old.anchor : anchor, index: keepSchedule ? old.index : 0,
    };
    if (!commit({ recurring: old ? items().map(entry => entry.id === old.id ? item : entry) : [...items(), item] })) return;
    audio('save');
    dialog.close();
    refresh();
    notify('Recurring expense saved');
  });

  function update(id, status) {
    const recurring = items().map(item => item.id === id && item.status !== 'cancelled' ? {
      ...item, status, index: status === 'active' ? indexOnOrAfter(item, toDay()) : item.index,
    } : item);
    if (commit({ recurring })) refresh();
  }

  return {
    render, summary,
    actions: {
      'recurring-new': () => open(),
      'recurring-edit': control => {
        const item = items().find(entry => entry.id === control.dataset.id);
        if (item && item.status !== 'cancelled') open(item);
      },
      'recurring-toggle': control => {
        const item = items().find(entry => entry.id === control.dataset.id);
        if (item) update(item.id, item.status === 'active' ? 'paused' : 'active');
      },
      'recurring-cancel': control => {
        dialog.innerHTML = `${modalHead('recurring-title', 'Cancel recurring expense?')}<p class="feature-note">Previously logged expenses stay in Transactions.</p>
          <div class="dialog-actions">${button('Keep schedule', { action: 'close' })}
          ${button('Cancel schedule', { action: 'recurring-confirm-cancel', style: 'primary', attributes: `data-id="${escapeText(control.dataset.id)}"` })}</div>`;
        dialog.showModal();
      },
      'recurring-confirm-cancel': control => {
        dialog.close();
        update(control.dataset.id, 'cancelled');
        notify('Recurring expense cancelled');
      },
    },
  };
}
