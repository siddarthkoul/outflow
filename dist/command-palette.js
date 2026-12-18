export function createCommandPalette({ commands, search, icon, escapeText }) {
  const dialog = document.querySelector('#command-palette');
  const field = dialog.querySelector('input');
  const list = dialog.querySelector('[role="listbox"]');
  let results = [];
  let index = 0;

  function select(next, scroll = false) {
    index = next;
    [...list.querySelectorAll('[role="option"]')].forEach((option, position) => {
      option.setAttribute('aria-selected', String(position === index));
      if (position === index && scroll) option.scrollIntoView({ block: 'nearest' });
    });
    if (results.length) field.setAttribute('aria-activedescendant', 'command-' + index);
    else field.removeAttribute('aria-activedescendant');
  }

  function render() {
    const query = field.value.trim().toLowerCase();
    results = commands().filter(item => (item.label + ' ' + (item.keywords ?? '')).toLowerCase().includes(query));
    if (query) results.push(...search(query));
    list.innerHTML = results.map((item, position) => `<button type="button" class="command-result" tabindex="-1"
      role="option" id="command-${position}" data-command-index="${position}">
      ${icon(item.icon, 17)}<span>${escapeText(item.label)}</span><small>${escapeText(item.detail ?? '')}</small>
    </button>`).join('') || '<p class="empty-state" role="status">No matching commands or transactions.</p>';
    list.scrollTop = 0;
    select(0);
  }

  function run(position) {
    const item = results[position];
    if (!item) return;
    dialog.close();
    item.run();
  }

  field.addEventListener('input', render);
  list.addEventListener('click', event => {
    const option = event.target.closest('[data-command-index]');
    if (option) run(Number(option.dataset.commandIndex));
  });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length) select((index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length, true);
    } else if (event.key === 'Enter' && event.target === field && !event.isComposing) {
      event.preventDefault();
      run(index);
    }
  });

  return {
    open() {
      if (dialog.open) return;
      field.value = '';
      render();
      dialog.showModal();
      field.focus({ preventScroll: true });
    },
    close() {
      results = [];
      list.replaceChildren();
      field.value = '';
      if (dialog.open) dialog.close();
    },
  };
}
