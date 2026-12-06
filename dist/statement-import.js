import { amount, categories, dayLabel, isDay, toDay } from './model.js?v=23';
import { bankAmount, describeBankRow, readBankPdf, statementKey } from './bank-statement.js?v=23';

export function createStatementImport({ button, modalHead, escapeText, getRecords, importRecords, audio, notify }) {
  const dialog = document.querySelector('#statement-dialog');
  let preview = [];
  let pendingPassword;
  let request = 0;

  const savedKeys = records => new Set(records.map(record => record.statementKey).filter(Boolean));
  const head = () => modalHead('statement-title', 'Upload Bank Statement');
  const alert = () => dialog.querySelector('[role="alert"]');

  function picker(message = '') {
    dialog.innerHTML = `${head()}
      <p class="feature-note">Choose a text-based HDFC PDF. The statement is read in this browser.</p>
      <label class="detail-field statement-file">Bank statement PDF
        <input type="file" id="statement-file" accept=".pdf,application/pdf">
      </label>
      <p class="form-error" role="alert">${escapeText(message)}</p>`;
  }

  function open() {
    picker();
    dialog.showModal();
  }

  async function load(file) {
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) return picker('Choose a PDF bank statement.');
    const sequence = ++request;
    dialog.innerHTML = `${head()}<p class="feature-note" role="status">Reading statement…</p>`;
    try {
      const parsed = await readBankPdf(file, (supply, reason) => {
        if (!dialog.open || sequence !== request) {
          supply(new Error('Statement closed'));
          return;
        }
        pendingPassword = supply;
        dialog.innerHTML = `${head()}<form id="statement-password">
          <label class="detail-field">PDF password<input name="password" type="password" autocomplete="off" required autofocus></label>
          <p class="form-error" role="alert">${reason === 2 ? 'That password did not open the PDF.' : ''}</p>
          ${button('Open PDF', { type: 'submit', style: 'primary' })}
        </form>`;
        dialog.querySelector('[name="password"]').focus();
      });
      if (!dialog.open || sequence !== request) return;
      const existing = savedKeys(getRecords());
      preview = parsed.rows.map(row => {
        const key = statementKey(row);
        const duplicate = existing.has(key);
        existing.add(key);
        const description = describeBankRow(row);
        return { ...row, ...description, cents: row.withdrawal || row.deposit, key, duplicate,
          include: !duplicate && description.direction !== 'transfer' };
      });
      review(parsed);
    } catch (error) {
      if (dialog.open && sequence === request) {
        picker(error.message?.startsWith('No transactions') || error.message?.startsWith('This PDF')
          ? error.message : 'Could not open this PDF. Check the file and try again.');
      }
    } finally {
      if (sequence === request) pendingPassword = null;
    }
  }

  const directionLabel = { withdrawal: 'Withdrawal', deposit: 'Deposit', transfer: 'Self-transfer' };

  function review({ pageCount, skipped, balanceMismatches }) {
    dialog.innerHTML = `${head()}
      <p class="feature-note">${preview.length} transactions across ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}.
        ${skipped || balanceMismatches ? 'Some rows or balances could not be verified. Review the amounts against your PDF.' : 'Running balances match.'}</p>
      <p class="feature-note">Open any row to make corrections. Excluded rows are left out of the import.</p>
      <p class="feature-note">Statement amounts are saved in INR.</p>
      <form id="statement-review" novalidate>
        <div class="statement-rows">${preview.map((row, index) => `<div class="statement-row" data-statement-row="${index}">
          <input type="checkbox" data-statement-field="include" aria-label="Include transaction ${index + 1}" ${row.include ? 'checked' : ''} ${row.duplicate || row.direction === 'transfer' ? 'disabled' : ''}>
          <details>
            <summary><span class="statement-row-main"></span><strong class="statement-amount"></strong></summary>
            <div class="statement-fields">
              <label class="detail-field">Date<input data-statement-field="day" type="date" max="${toDay()}" value="${row.day}"></label>
              <label class="detail-field">Amount (₹)<input data-statement-field="cents" inputmode="decimal" value="${row.cents / 100}"></label>
              <label class="detail-field">Type<select data-statement-field="direction">${Object.entries(directionLabel).map(([value, label]) =>
                `<option value="${value}" ${value === row.direction ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
              <label class="detail-field">Category<select data-statement-field="category">${categories.map(category =>
                `<option value="${category.id}" ${category.id === row.category ? 'selected' : ''}>${category.label}</option>`).join('')}</select></label>
              <label class="detail-field">Merchant<input data-statement-field="merchant" maxlength="80" value="${escapeText(row.merchant)}"></label>
              <label class="detail-field">Reference number<input data-statement-field="reference" maxlength="100" value="${escapeText(row.reference)}"></label>
              <label class="detail-field statement-narration">Narration<textarea data-statement-field="narration" rows="3">${escapeText(row.narration)}</textarea></label>
              <p class="statement-narration feature-note">Closing balance ${amount(row.closingBalance, true, 'INR')}</p>
            </div>
          </details>
        </div>`).join('')}</div>
        <footer class="statement-footer">
          <p id="statement-selection" class="feature-note" role="status"></p>
          <p class="form-error" role="alert"></p>
          ${button('Import selected', { type: 'submit', symbol: 'check', style: 'primary' })}
        </footer>
      </form>`;
    for (const element of dialog.querySelectorAll('[data-statement-row]')) updateRow(element, preview[element.dataset.statementRow]);
    updateSelection();
  }

  function updateRow(element, row) {
    const heading = element.querySelector('.statement-row-main');
    const merchant = document.createElement('strong');
    merchant.textContent = row.merchant || 'Unnamed transaction';
    const note = document.createElement('small');
    note.textContent = [isDay(row.day) ? dayLabel(row.day) : 'Invalid date', directionLabel[row.direction],
      categories.find(item => item.id === row.category)?.label, row.duplicate ? 'Already imported' : ''].filter(Boolean).join(' · ');
    heading.replaceChildren(merchant, note);
    const multiplier = row.direction === 'withdrawal' || (row.direction === 'transfer' && row.withdrawal) ? -1 : 1;
    element.querySelector('.statement-amount').textContent = row.cents > 0 ? amount(row.cents * multiplier, true, 'INR') : 'Invalid amount';
    const include = element.querySelector('[data-statement-field="include"]');
    include.disabled = row.duplicate || row.direction === 'transfer';
    include.checked = row.include;
  }

  function updateSelection() {
    const selected = preview.filter(row => row.include).length;
    const duplicates = preview.filter(row => row.duplicate).length;
    dialog.querySelector('#statement-selection').textContent = `${selected} selected${duplicates ? ` · ${duplicates} already imported` : ''}`;
    dialog.querySelector('button[type="submit"]').disabled = !selected;
  }

  dialog.addEventListener('change', event => {
    const field = event.target;
    if (field.id === 'statement-file') {
      void load(field.files[0]);
      return;
    }
    const element = field.closest('[data-statement-row]');
    if (!element || !field.dataset.statementField) return;
    const row = preview[element.dataset.statementRow];
    const name = field.dataset.statementField;
    row[name] = name === 'include' ? field.checked : name === 'cents' ? bankAmount(field.value) ?? 0 : field.value.trim();
    if (row.direction === 'transfer') row.include = false;
    updateRow(element, row);
    updateSelection();
    alert().textContent = '';
  });

  dialog.addEventListener('submit', async event => {
    event.preventDefault();
    if (event.target.id === 'statement-password') {
      const password = event.target.elements.namedItem('password');
      const supply = pendingPassword;
      pendingPassword = null;
      supply?.(password.value);
      password.value = '';
      dialog.innerHTML = `${head()}<p class="feature-note" role="status">Reading statement…</p>`;
      return;
    }
    const invalid = preview.findIndex(row => row.include && (!isDay(row.day) || row.day > toDay() || row.cents <= 0));
    if (invalid !== -1) {
      const element = dialog.querySelector(`[data-statement-row="${invalid}"] details`);
      element.open = true;
      element.querySelector('input').focus();
      alert().textContent = 'Enter a valid transaction date and an amount greater than zero for each selected row.';
      return;
    }
    const selected = preview.filter(row => row.include && !row.duplicate && row.direction !== 'transfer');
    if (!selected.length) return;
    event.submitter.disabled = true;
    try {
      const added = await importRecords(selected.map((row, index) => ({
        id: crypto.randomUUID(), day: row.day, cents: row.cents, currency: 'INR', category: row.category, merchant: row.merchant,
        note: row.narration, reference: row.reference, closingBalance: row.closingBalance, direction: row.direction,
        withdrawal: row.direction === 'withdrawal' ? row.cents : 0, deposit: row.direction === 'deposit' ? row.cents : 0,
        statementKey: row.key, createdAt: Date.now() + index,
      })));
      if (added === null) throw new Error('Unable to save');
      if (dialog.open) dialog.close();
      if (added) audio('save');
      notify(added ? `Imported ${added} ${added === 1 ? 'transaction' : 'transactions'}` : 'These transactions are already imported');
    } catch {
      if (dialog.open) {
        event.submitter.disabled = false;
        alert().textContent = 'Could not save the selected transactions in this browser.';
      }
    }
  });

  dialog.addEventListener('close', () => {
    request++;
    pendingPassword?.(new Error('Statement closed'));
    pendingPassword = null;
    preview = [];
    dialog.replaceChildren();
  });

  return { open };
}
