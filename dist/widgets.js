import { icon } from './icons.js?v=10';

const sizes = ['small', 'medium', 'large'];
const definitions = [
  ['total', 'Total Spending', 'medium', true],
  ['today', 'Today’s Spending', 'small', true],
  ['average', 'Average Daily Spending', 'small', true],
  ['budget', 'Remaining Budget', 'small', true],
  ['count', 'Transaction Count', 'small', true],
  ['trends', 'Spending Trends', 'medium', true],
  ['categories', 'Category Breakdown', 'medium', true],
  ['streaks', 'No-Spend Streaks', 'medium', true],
  ['savings', 'Savings Goals', 'medium', true],
  ['recent', 'Recent Transactions', 'medium', true],
  ['recurring', 'Recurring Expenses', 'medium', false],
];
const oldDefaultOrder = ['total', 'average', 'today', 'trends', 'categories', 'recent', 'budget', 'count', 'streaks', 'savings', 'recurring'];
const oldSmallWidgets = new Set(['average', 'today', 'count', 'streaks']);
const defaults = definitions.map(([id, , size, visible]) => ({ id, size, visible }));
const labels = Object.fromEntries(definitions.map(([id, label]) => [id, label]));

export function normalizeLayout(saved) {
  // A saved copy of the previous preset follows the new default. Custom layouts keep their choices.
  if (Array.isArray(saved) && saved.length === oldDefaultOrder.length && saved.every((item, index) =>
    item?.id === oldDefaultOrder[index] && item.size === (oldSmallWidgets.has(item.id) ? 'small' : 'medium') &&
    item.visible === (index < 7))) return defaults.slice();
  const remaining = new Map(defaults.map(item => [item.id, item]));
  const layout = [];
  const items = Array.isArray(saved) ? saved : saved?.widgets;
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !remaining.has(item.id)) continue;
    const original = remaining.get(item.id);
    layout.push({
      id: item.id, size: sizes.includes(item.size) ? item.size : original.size,
      visible: typeof item.visible === 'boolean' ? item.visible : original.visible,
    });
    remaining.delete(item.id);
  }
  return [...layout, ...remaining.values()];
}

export function createDashboard({ view, getLayout, saveLayout, button, modalHead, notify, reducedMotion }) {
  const library = document.querySelector('#widget-library');
  let grid;
  let cards;
  let editing = false;
  let layout = normalizeLayout();
  let drag;
  let scrollFrame;

  function press(label, action, id, symbol) {
    return button('', {
      action, symbol, classes: 'widget-icon-button',
      attributes: `data-widget-id="${id}" aria-label="${label}" title="${label}"`,
    });
  }

  function controls(id) {
    const label = labels[id];
    return `<div class="widget-controls" role="group" aria-label="${label} controls" hidden>
      <button type="button" class="widget-handle" data-widget-handle aria-label="Drag ${label} to rearrange" title="Drag to rearrange" tabindex="-1">${icon('grip', 16)}</button>
      <select data-widget-size="${id}" aria-label="${label} size">
        ${sizes.map(size => `<option value="${size}">${size[0].toUpperCase() + size.slice(1)}</option>`).join('')}
      </select>
      <div class="widget-order">
        ${press(`Move ${label} earlier`, 'widget-earlier', id, 'up')}
        ${press(`Move ${label} later`, 'widget-later', id, 'down')}
        ${press(`Remove ${label}`, 'widget-remove', id, 'close')}
      </div>
    </div>`;
  }

  function render(templates) {
    stopDrag(false);
    layout = normalizeLayout(getLayout());
    view.innerHTML = `
      <div class="dashboard-toolbar">
        ${button('Customise dashboard', { action: 'widget-edit', symbol: 'layout', attributes: 'aria-pressed="false"' })}
        <div class="dashboard-edit-actions" hidden>
          ${button('Widget library', { action: 'widget-library', symbol: 'plus', attributes: 'aria-haspopup="dialog"' })}
          ${button('Reset layout', { action: 'widget-reset', style: 'quiet' })}
        </div>
      </div>
      <div class="widget-grid" aria-label="Dashboard widgets">${layout.map(({ id }) => `
        <div class="widget-shell" data-widget="${id}">${controls(id)}${templates[id]}</div>`).join('')}
      </div>
      <section class="panel dashboard-empty" hidden><p>Choose cards from the widget library to build your overview.</p>
        ${button('Widget library', { action: 'widget-library', symbol: 'plus', attributes: 'aria-haspopup="dialog"' })}</section>`;
    grid = view.querySelector('.widget-grid');
    cards = new Map(Array.from(grid.children, element => [element.dataset.widget, element]));
    grid.addEventListener('pointerdown', startDrag);
    grid.addEventListener('pointermove', moveDrag);
    grid.addEventListener('pointerup', event => { if (event.pointerId === drag?.pointer) stopDrag(true); });
    grid.addEventListener('pointercancel', () => stopDrag(false));
    grid.addEventListener('lostpointercapture', () => stopDrag(false));
    grid.addEventListener('change', event => {
      const id = event.target.dataset.widgetSize;
      if (id && sizes.includes(event.target.value)) save(layout.map(item => item.id === id ? { ...item, size: event.target.value } : item));
    });
    apply(layout, false);
    updateMode();
  }

  function apply(next, animate = true) {
    const moving = animate && !reducedMotion.matches;
    const previous = new Map();
    if (moving) for (const [id, card] of cards) {
      if (!card.hidden) previous.set(id, card.getBoundingClientRect());
      card.getAnimations().forEach(animation => animation.cancel());
    }
    layout = next;
    const focused = document.activeElement;
    const visible = layout.filter(item => item.visible);
    const reference = defaults.filter(item => item.visible);
    grid.classList.toggle('reference-layout', visible.length === reference.length && visible.every((item, index) =>
      item.id === reference[index].id && item.size === reference[index].size));
    const visibleIndex = new Map(visible.map((item, index) => [item.id, index]));
    layout.forEach((item, index) => {
      const card = cards.get(item.id);
      if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] ?? null);
      card.hidden = !item.visible;
      card.dataset.size = item.size;
      card.querySelector('select').value = item.size;
      card.querySelector('[data-action="widget-earlier"]').disabled = visibleIndex.get(item.id) === 0;
      card.querySelector('[data-action="widget-later"]').disabled = visibleIndex.get(item.id) === visible.length - 1;
    });
    view.querySelector('.dashboard-empty').hidden = visible.length > 0;
    if (focused?.isConnected && document.activeElement !== focused && !focused.closest('[hidden]')) focused.focus({ preventScroll: true });

    if (!moving) return;
    for (const item of visible) {
      const card = cards.get(item.id);
      const before = previous.get(item.id);
      const after = card.getBoundingClientRect();
      if (!before) {
        card.animate([{ opacity: 0, transform: 'translateY(6px)' }, {}], { duration: 240, easing: 'ease-out' });
        continue;
      }
      const x = before.left - after.left;
      const y = before.top - after.top;
      const sx = before.width / after.width;
      const sy = before.height / after.height;
      if (Math.abs(x) > 1 || Math.abs(y) > 1 || Math.abs(sx - 1) > .01 || Math.abs(sy - 1) > .01) {
        card.animate([{ transform: `translate(${x}px,${y}px) scale(${sx},${sy})` }, { transform: 'none' }],
          { duration: 260, easing: 'cubic-bezier(.2,.72,.25,1)' });
      }
    }
  }

  function save(next) {
    const saved = saveLayout(next);
    apply(saved ? next : normalizeLayout(getLayout()));
    return saved;
  }

  function updateMode() {
    grid.classList.toggle('is-editing', editing);
    view.querySelector('.dashboard-edit-actions').hidden = !editing;
    const control = view.querySelector('[data-action="widget-edit"]');
    control.setAttribute('aria-pressed', String(editing));
    control.querySelector('span').textContent = editing ? 'Done' : 'Customise dashboard';
    for (const card of cards.values()) card.querySelector('.widget-controls').hidden = !editing;
  }

  function reorder(id, target) {
    const next = [...layout];
    const from = next.findIndex(item => item.id === id);
    const to = next.findIndex(item => item.id === target);
    next.splice(to, 0, next.splice(from, 1)[0]);
    return next;
  }

  function step(control, amount) {
    const id = control.dataset.widgetId;
    const visible = layout.filter(item => item.visible);
    const target = visible[visible.findIndex(item => item.id === id) + amount];
    if (!target || !save(reorder(id, target.id))) return;
    if (control.disabled) cards.get(id).querySelector(`[data-action="widget-${amount < 0 ? 'later' : 'earlier'}"]`).focus({ preventScroll: true });
  }

  function showLibrary() {
    const hidden = layout.filter(item => !item.visible);
    library.innerHTML = `${modalHead('widget-library-title', 'Widget library')}
      ${hidden.length ? `<ul class="widget-library-list">${hidden.map(({ id }) => `<li><span>${labels[id]}</span>
        ${button('Add', { action: 'widget-add', symbol: 'plus', attributes: `data-widget-id="${id}" aria-label="Add ${labels[id]}"` })}</li>`).join('')}</ul>`
        : '<p class="empty-state">All widgets are on your dashboard.</p>'}
      ${button('Done', { action: 'close', classes: 'library-done' })}`;
    if (!library.open) library.showModal();
  }

  function startDrag(event) {
    const handle = event.target.closest('[data-widget-handle]');
    if (!editing || !handle || event.button !== 0 || drag) return;
    const card = handle.closest('[data-widget]');
    event.preventDefault();
    drag = { id: card.dataset.widget, pointer: event.pointerId, original: layout, target: null, x: event.clientX, y: event.clientY };
    card.classList.add('is-dragging');
    grid.setPointerCapture(event.pointerId);
  }

  function hitTarget() {
    const target = document.elementFromPoint(drag.x, drag.y)?.closest('[data-widget]')?.dataset.widget;
    if (!target || target === drag.id || target === drag.target) return;
    drag.target = target;
    apply(reorder(drag.id, target));
  }

  function scrollDrag() {
    if (!drag || !grid.isConnected) return;
    const edge = 91;
    const direction = drag.y < edge ? -1 : drag.y > window.innerHeight - edge ? 1 : 0;
    if (direction) {
      window.scrollBy(0, 9 * direction);
      hitTarget();
    }
    scrollFrame = requestAnimationFrame(scrollDrag);
  }

  function moveDrag(event) {
    if (event.pointerId !== drag?.pointer) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    hitTarget();
    if (!scrollFrame) scrollFrame = requestAnimationFrame(scrollDrag);
  }

  function stopDrag(persist) {
    if (!drag) return;
    const { id, pointer, original } = drag;
    drag = null;
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    cards.get(id).classList.remove('is-dragging');
    if (grid.hasPointerCapture(pointer)) grid.releasePointerCapture(pointer);
    if (!grid.isConnected || layout === original) return;
    if (persist) save(layout);
    else apply(original);
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      stopDrag(false);
    }
  });

  return {
    render,
    actions: {
      'widget-edit': () => { editing = !editing; updateMode(); },
      'widget-library': showLibrary,
      'widget-reset': () => { if (save(normalizeLayout())) notify('Dashboard reset'); },
      'widget-earlier': control => step(control, -1),
      'widget-later': control => step(control, 1),
      'widget-remove': control => {
        const id = control.dataset.widgetId;
        if (!save(layout.map(item => item.id === id ? { ...item, visible: false } : item))) return;
        view.querySelector('.dashboard-edit-actions [data-action="widget-library"]').focus({ preventScroll: true });
      },
      'widget-add': control => {
        const id = control.dataset.widgetId;
        if (!save(layout.map(item => item.id === id ? { ...item, visible: true } : item))) return;
        showLibrary();
        library.querySelector('[data-action="widget-add"], .library-done')?.focus();
      },
    },
  };
}
