import { animateMotion, enter } from './motion.js?v=29';
import { labOptions } from './labs.js?v=29';

const fine = matchMedia('(hover: hover) and (pointer: fine)');
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const root = document.documentElement;
const editors = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

const floMarkup = `<span class="flo-shadow"></span><svg viewBox="0 0 116 88" aria-hidden="true">
  <defs>
    <linearGradient id="flo-metal" x2=".72" y2="1"><stop stop-color="#fafafa"/><stop offset=".48" stop-color="#cbcbcb"/><stop offset="1" stop-color="#838383"/></linearGradient>
    <linearGradient id="flo-face" x2="0" y2="1"><stop stop-color="#262626"/><stop offset="1" stop-color="#080808"/></linearGradient>
  </defs>
  <g class="flo-body">
    <path d="M54 25v-9" stroke="#969696" stroke-width="2" stroke-linecap="round"/>
    <circle cx="54" cy="13" r="3" fill="#ddd" stroke="#777"/>
    <rect x="34" y="52" width="43" height="24" rx="11" fill="url(#flo-metal)" stroke="#757575"/>
    <rect x="48" y="63" width="15" height="3" rx="1.5" fill="#606060"/>
    <path d="M35 59q-13 1-13 8" fill="none" stroke="#a0a0a0" stroke-width="5" stroke-linecap="round"/>
    <g class="flo-arm">
      <path d="M74 60q13 0 17-12" fill="none" stroke="#bfbfbf" stroke-width="5" stroke-linecap="round"/>
      <circle cx="91" cy="47" r="4" fill="#d5d5d5" stroke="#888"/>
    </g>
    <rect x="20" y="23" width="71" height="37" rx="16" fill="url(#flo-metal)" stroke="#858585"/>
    <rect x="27" y="28" width="57" height="25" rx="11" fill="url(#flo-face)" stroke="#444"/>
    <path d="M34 33h43" fill="none" stroke="white" stroke-opacity=".13" stroke-linecap="round"/>
    <g class="flo-look"><g class="flo-eyes" fill="#f5f5f5"><rect x="42" y="36" width="5" height="9" rx="2.5"/><rect x="64" y="36" width="5" height="9" rx="2.5"/></g></g>
    <path class="flo-sleep-eyes" d="M41 41q3 3 7 0m15 0q3 3 7 0" fill="none" stroke="#eee" stroke-width="1.4" stroke-linecap="round"/>
  </g>
</svg><span class="flo-zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span>`;

export function createEffects({ getInsight }) {
  const flo = document.querySelector('#flo');
  const note = document.querySelector('#flo-note');
  flo.innerHTML = floMarkup;

  let lastActivity = performance.now();
  let previousInsight = '';
  let lastNoteAt = -Infinity;
  let noteTimer;
  let idleTimer;
  let frame = 0;
  let pointer;
  let card, magnet;
  let cardRect, magnetRect, floRect;
  let transition;
  let confetti;
  let ready = false;
  let greeted = false;

  const enabled = key => root.hasAttribute('data-lab-' + key);
  const motion = key => enabled(key) && ready && !reduce.matches && !document.hidden;

  function resetPointer() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pointer = undefined;
    card?.classList.remove('spotlight-active');
    magnet?.classList.remove('magnet-active');
    card = magnet = floRect = undefined;
    flo.style.removeProperty('--eye-x');
    flo.style.removeProperty('--eye-y');
  }

  function scheduleIdle() {
    clearTimeout(idleTimer);
    if (!ready || !enabled('flo') || document.hidden) return;
    idleTimer = setTimeout(checkIdle, Math.max(1000, 65000 - (performance.now() - lastActivity)));
  }

  function checkIdle() {
    if (!ready || !enabled('flo') || document.hidden) return;
    if (performance.now() - lastActivity < 65000) return scheduleIdle();
    flo.classList.add('flo-sleeping');
    note.textContent = '';
  }

  function activity() {
    lastActivity = performance.now();
    if (flo.classList.contains('flo-sleeping')) {
      flo.classList.remove('flo-sleeping');
      scheduleIdle();
    }
  }

  function say(message) {
    if (message === note.textContent) return;
    clearTimeout(noteTimer);
    note.textContent = message;
    if (message) {
      lastNoteAt = performance.now();
      if (motion('flo')) enter(note, 'fast');
      noteTimer = setTimeout(() => { note.textContent = ''; }, 6500);
    }
  }

  function wave() {
    activity();
    if (motion('flo')) animateMotion(flo.querySelector('.flo-arm'),
      [{ rotate: '0deg' }, { rotate: '-24deg', offset: .32 }, { rotate: '-8deg', offset: .65 }, { rotate: '0deg' }], 'slow');
  }

  flo.addEventListener('click', () => {
    wave();
    if (motion('flo')) animateMotion(flo, [{ scale: .97 }, { scale: 1 }], 'normal');
    const insight = getInsight();
    if (insight && insight !== previousInsight && !note.textContent) {
      say(insight);
      previousInsight = insight;
    } else if (!note.textContent) say('Hi, I’m Flo.');
  });

  function scheduleGreeting() {
    if (!greeted && ready && enabled('flo') && flo.getClientRects().length) {
      greeted = true;
      wave();
      const insight = getInsight();
      if (insight) { say(insight); previousInsight = insight; }
    }
  }

  function draw() {
    frame = 0;
    if (!pointer || document.hidden || reduce.matches || !fine.matches) return;
    const { x, y } = pointer;
    if (card?.isConnected && cardRect) {
      const px = Math.max(0, Math.min(1, (x - cardRect.left) / cardRect.width));
      const py = Math.max(0, Math.min(1, (y - cardRect.top) / cardRect.height));
      card.style.setProperty('--spot-x', px * 100 + '%');
      card.style.setProperty('--spot-y', py * 100 + '%');
      card.style.setProperty('--tilt-x', (0.5 - py) * 2.2 + 'deg');
      card.style.setProperty('--tilt-y', (px - 0.5) * 2.2 + 'deg');
    }
    if (magnet?.isConnected && magnetRect) {
      const dx = (x - magnetRect.left) / magnetRect.width * 2 - 1;
      const dy = (y - magnetRect.top) / magnetRect.height * 2 - 1;
      const scale = 3 / Math.max(1, Math.hypot(dx, dy));
      magnet.style.setProperty('--magnet-x', dx * scale + 'px');
      magnet.style.setProperty('--magnet-y', dy * scale + 'px');
    }
    if (floRect?.width && motion('flo') && !flo.classList.contains('flo-sleeping')) {
      flo.style.setProperty('--eye-x', 3.5 * Math.tanh((x - floRect.left - floRect.width / 2) / 240) + 'px');
      flo.style.setProperty('--eye-y', 2.5 * Math.tanh((y - floRect.top - floRect.height / 2) / 150) + 'px');
    }
  }

  document.addEventListener('pointermove', event => {
    if (!ready) return;
    activity();
    if (event.pointerType !== 'mouse' || !fine.matches || document.hidden || reduce.matches) return;
    const target = event.target;
    const native = target.closest(editors + ', dialog, [popover]');
    pointer = { x: event.clientX, y: event.clientY };
    const nextCard = motion('spotlight') && !native && !transition ? target.closest('#view .panel') : null;
    if (nextCard !== card) {
      card?.classList.remove('spotlight-active');
      card = nextCard;
      cardRect = card?.getBoundingClientRect();
      card?.classList.add('spotlight-active');
    }
    const nextMagnet = motion('cursor') && !native && !transition ? target.closest('.key-button:not(:disabled)') : null;
    if (nextMagnet !== magnet) {
      magnet?.classList.remove('magnet-active');
      magnet = nextMagnet;
      magnetRect = magnet?.getBoundingClientRect();
      magnet?.classList.add('magnet-active');
    }
    if (!floRect && motion('flo')) floRect = flo.getBoundingClientRect();
    if (!frame) frame = requestAnimationFrame(draw);
  }, { passive: true });

  document.addEventListener('pointerdown', activity, { passive: true });
  window.addEventListener('pointercancel', resetPointer);
  document.documentElement.addEventListener('pointerleave', resetPointer);
  document.addEventListener('keydown', activity);
  window.addEventListener('scroll', resetPointer, { passive: true, capture: true });
  window.addEventListener('resize', () => { resetPointer(); scheduleGreeting(); }, { passive: true });
  window.addEventListener('blur', resetPointer);
  for (const query of [fine, reduce]) query.addEventListener('change', resetPointer);
  document.addEventListener('visibilitychange', () => {
    root.toggleAttribute('data-motion-paused', document.hidden);
    resetPointer();
    if (!document.hidden) activity();
    scheduleIdle();
  });
  document.addEventListener('beforetoggle', event => {
    if (event.target.matches?.('dialog, [popover]')) resetPointer();
  }, true);

  function apply(preferences, active) {
    const changed = ready !== active || Object.keys(labOptions).some(key => enabled(key) !== (active && preferences?.[key] !== false));
    ready = active;
    for (const key of Object.keys(labOptions)) root.toggleAttribute('data-lab-' + key, ready && preferences?.[key] !== false);
    if (changed) {
      resetPointer();
      if (!ready || !enabled('flo')) {
        say('');
        flo.classList.remove('flo-sleeping');
      }
      scheduleIdle();
      scheduleGreeting();
    }
  }

  function changeView(name, update, origin) {
    resetPointer();
    if (!motion('advanced') || !document.startViewTransition) { update(); return; }
    transition?.skipTransition();
    root.classList.remove('theme-reveal', 'shared-budget');
    root.classList.add(name);
    if (origin) {
      root.style.setProperty('--reveal-x', origin.x + 'px');
      root.style.setProperty('--reveal-y', origin.y + 'px');
      root.style.setProperty('--reveal-radius', Math.hypot(Math.max(origin.x, innerWidth - origin.x),
        Math.max(origin.y, innerHeight - origin.y)) + 'px');
    }
    const current = document.startViewTransition(update);
    transition = current;
    void current.ready.catch(() => {});
    const finish = () => {
      if (transition === current) {
        transition = undefined;
        root.classList.remove(name);
      }
    };
    void current.finished.then(finish, finish);
  }

  function celebrate(kind, target) {
    if (!enabled('celebrations')) return;
    if (enabled('flo') && flo.getClientRects().length) {
      wave();
      say(kind === 'goal' ? 'Savings goal reached.' : 'No-spend milestone reached.');
    }
    if (!motion('celebrations') || !target) return;
    const rect = target.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) return;
    confetti?.remove();
    const burst = document.createElement('div');
    confetti = burst;
    burst.className = 'celebration-burst';
    burst.setAttribute('aria-hidden', 'true');
    burst.style.left = (rect.left + rect.width / 2) + 'px';
    burst.style.top = Math.min(innerHeight - 30, rect.top + 44) + 'px';
    const count = fine.matches ? 16 : 8;
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('i');
      const angle = (i / count) * 2 * Math.PI;
      piece.style.setProperty('--burst-x', Math.cos(angle) * (35 + (i % 4) * 11) + 'px');
      piece.style.setProperty('--burst-y', Math.sin(angle) * 49 - 19 + 'px');
      piece.style.setProperty('--burst-spin', (78 + i * 29) + 'deg');
      burst.append(piece);
    }
    document.body.append(burst);
    setTimeout(() => {
      burst.remove();
      if (confetti === burst) confetti = undefined;
    }, 560);
  }

  function context() {
    if (!ready || !enabled('flo') || document.hidden || !flo.getClientRects().length ||
        flo.classList.contains('flo-sleeping') || performance.now() - lastNoteAt < 90000) return;
    const insight = getInsight();
    if (!insight || insight === previousInsight) return;
    previousInsight = insight;
    say(insight);
  }

  root.toggleAttribute('data-motion-paused', document.hidden);
  return { apply, motion, changeView, celebrate, context, resetAccount() {
    greeted = false;
    previousInsight = '';
    lastNoteAt = -Infinity;
    transition?.skipTransition();
    confetti?.remove();
    confetti = undefined;
    apply(null, false);
  } };
}
