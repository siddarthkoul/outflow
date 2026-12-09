const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const active = new WeakMap();

export function motionTiming(speed = 'normal') {
  const tokens = getComputedStyle(document.documentElement);
  return { duration: parseFloat(tokens.getPropertyValue('--motion-' + speed)) || 0,
    easing: tokens.getPropertyValue('--motion-ease').trim() || 'ease-out' };
}

export function animateMotion(element, frames, speed = 'normal') {
  if (!element || reduced.matches || !element.animate) return;
  active.get(element)?.cancel();
  const animation = element.animate(frames, motionTiming(speed));
  active.set(element, animation);
  return animation;
}

export const enter = (element, speed) => animateMotion(element, [
  { opacity: .65, translate: '0 5px' }, { opacity: 1, translate: '0 0' },
], speed);

export function leave(element, done) {
  if (!element) return;
  element.inert = true;
  const animation = animateMotion(element, [
    { opacity: getComputedStyle(element).opacity }, { opacity: 0, translate: '0 -3px' },
  ], 'fast');
  if (animation) void animation.finished.then(done, done);
  else done();
}

export function animateTransactionUpdate(view, update) {
  if (reduced.matches) return update();
  const rows = () => view.querySelectorAll(':is(#recent, #ledger-results) .transaction[data-id]');
  const before = new Map();
  for (const row of rows()) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > 0 && rect.top < window.innerHeight) {
      before.set(row.dataset.id, { top: rect.top + window.scrollY, rect, row });
    }
  }
  update();
  const visible = [...rows()].filter(row => {
    const rect = row.getBoundingClientRect();
    return rect.bottom > 0 && rect.top < window.innerHeight;
  });
  const retained = new Set([...rows()].map(row => row.dataset.id));
  const next = visible.map(row => ({ row, top: row.getBoundingClientRect().top + window.scrollY }));
  for (const { row, top } of next) {
    const previous = before.get(row.dataset.id);
    if (!previous) enter(row);
    else if (Math.abs(previous.top - top) > 1) animateMotion(row,
      [{ translate: `0 ${previous.top - top}px` }, { translate: '0 0' }]);
  }
  for (const [id, { rect, row }] of before) {
    if (retained.has(id)) continue;
    const ghost = row.cloneNode(true);
    ghost.classList.add('transaction-exit');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    Object.assign(ghost.style, { left: rect.left + 'px', top: rect.top + 'px',
      width: rect.width + 'px', height: rect.height + 'px' });
    document.body.append(ghost);
    leave(ghost, () => ghost.remove());
  }
}

// Engines without top-layer transitions can still release focus and input
// immediately. A short-lived, inert copy paints the closing frame.
if (!CSS.supports('overlay: auto')) {
  let overlayExit;
  document.addEventListener('beforetoggle', event => {
    const overlay = event.target;
    if (!overlay.matches?.('.dialog, .currency-picker')) return;
    overlayExit?.remove();
    if (event.newState !== 'closed' || reduced.matches) return;
    const rect = overlay.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const layer = document.createElement('div');
    layer.className = 'motion-exit-layer';
    layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    overlayExit = layer;
    if (overlay.matches('dialog:modal')) {
      const backdropStyle = getComputedStyle(overlay, '::backdrop');
      const backdrop = document.createElement('div');
      backdrop.className = 'motion-exit-backdrop';
      backdrop.style.backgroundColor = backdropStyle.backgroundColor;
      backdrop.style.backdropFilter = backdropStyle.backdropFilter;
      layer.append(backdrop);
      animateMotion(backdrop, [{ opacity: Number(backdropStyle.opacity) }, { opacity: 0 }], 'fast');
    }

    const copy = document.createElement('div');
    copy.className = overlay.className + ' motion-exit-copy';
    const cloned = overlay.cloneNode(true);
    for (const element of cloned.querySelectorAll('[id]')) {
      element.dataset.motionId = element.id;
      element.removeAttribute('id');
    }
    copy.append(...cloned.childNodes);
    Object.assign(copy.style, { left: rect.left + 'px', top: rect.top + 'px',
      width: rect.width + 'px', height: rect.height + 'px' });
    layer.append(copy);
    const opacity = getComputedStyle(overlay).opacity;
    document.body.append(layer);
    copy.scrollTop = overlay.scrollTop;
    const animation = animateMotion(copy, [
      { opacity, scale: 1, translate: '0 0' },
      { opacity: 0, scale: overlay.matches('dialog') ? .96 : 1, translate: '0 5px' },
    ], 'fast');
    const cleanup = () => {
      layer.remove();
      if (overlayExit === layer) overlayExit = undefined;
    };
    if (animation) void animation.finished.then(cleanup, cleanup);
    else cleanup();
  }, true);
}
