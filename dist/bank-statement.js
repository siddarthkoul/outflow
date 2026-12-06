import { isDay } from './model.js?v=23';

const datePattern = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4}|\d{2})$/;

export function bankDate(value) {
  const match = value.trim().match(datePattern);
  if (!match) return '';
  const [, day, month, year] = match;
  const iso = `${year.length === 2 ? '20' + year : year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isDay(iso) ? iso : '';
}

export function bankAmount(value) {
  const text = value.trim();
  if (!text || /^[–—-]$/.test(text)) return null;
  const grouped = text.startsWith('(') && text.endsWith(')');
  const valueWithoutParens = grouped ? text.slice(1, -1).trim() : text;
  const clean = valueWithoutParens.replace(/^(?:INR|Rs\.?|₹)\s*/i, '');
  const match = /^([+−-]?)(\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.(\d{1,2}))?\s*(CR|DR)?$/i.exec(clean);
  if (!match) return null;
  const [, sign, whole, fraction = '', side] = match;
  const cents = Number(whole.replaceAll(',', '')) * 100 + Number(fraction.padEnd(2, '0'));
  const negative = grouped || sign === '-' || sign === '−' || side?.toUpperCase() === 'DR';
  return Number.isSafeInteger(cents) ? cents * (negative ? -1 : 1) : null;
}

function lines(page) {
  const scale = 638 / page.width;
  const words = page.items.filter(item => item.str?.trim()).map(item => ({
    text: item.str.trim(), x: item.transform[4] * scale, y: item.transform[5] * scale,
  })).sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const word of words) {
    if (!rows.length || rows.at(-1).y - word.y > 1.5) rows.push({ y: word.y, words: [] });
    rows.at(-1).words.push(word);
  }
  // Start positions of the Date, Narration, Reference, Value date, Debit,
  // Credit and Closing balance columns in the supplied HDFC PDF layout.
  const edges = [27, 66, 255, 356, 395, 474, 553, 635];
  return rows.map(row => ({
    y: row.y,
    cells: edges.slice(0, -1).map((left, index) => row.words.filter(word => word.x >= left && word.x < edges[index + 1])
      .sort((a, b) => a.x - b.x).map(word => word.text).join(' ')),
  }));
}

export function parseHdfc(pages) {
  const rows = [];
  let headerY;
  let previous;
  let skipped = 0;
  for (const page of pages) {
    const table = lines(page);
    const header = table.find(({ cells }) => /narration/i.test(cells[1]) &&
      /withdrawal/i.test(cells[4]) && /deposit/i.test(cells[5]) && /balance/i.test(cells[6]));
    if (header) headerY = header.y;
    if (headerY === undefined) continue;
    let lastLineY = null;
    for (const { y, cells } of table) {
      const top = header ? header.y - 2 : headerY + 10;
      if (y > top || y < 50) continue;
      const [date, narration, reference, valueDate, withdrawal, deposit, balance] = cells;
      const day = bankDate(date);
      if (day && bankDate(valueDate)) {
        const debit = bankAmount(withdrawal) ?? 0;
        const credit = bankAmount(deposit) ?? 0;
        const closingBalance = bankAmount(balance);
        if ((debit > 0) === (credit > 0) || debit < 0 || credit < 0 || closingBalance === null) {
          skipped++;
          previous = null;
        } else {
          previous = { day, narration, reference, withdrawal: debit, deposit: credit, closingBalance };
          rows.push(previous);
        }
        lastLineY = y;
        continue;
      }
      const onlyNarration = narration && !date && !reference && !valueDate && !withdrawal && !deposit && !balance;
      const adjacent = lastLineY === null ? !header && top - y < 20 : lastLineY - y < 25;
      if (previous && onlyNarration && adjacent) {
        previous.narration += '\n' + narration;
        lastLineY = y;
      }
    }
  }
  const balanceMismatches = rows.slice(1).filter((row, index) =>
    rows[index].closingBalance + row.deposit - row.withdrawal !== row.closingBalance).length;
  return { rows, skipped, balanceMismatches };
}

export function describeBankRow(row) {
  const narration = row.narration.replace(/\s+/g, ' ').trim();
  const parts = narration.split(/\s*-\s*/);
  let merchant = /^(?:UPI|NEFT|IMPS|RTGS|ACH|POS|NACH)$/i.test(parts[0]) ? parts[1] : '';
  merchant = (merchant?.trim() || narration).slice(0, 80);
  const source = narration.toLowerCase();
  const transfer = /\bself[ -]?transfer\b|\bown\s+(?:bank\s+)?account\b|\btransfer\s+to\s+self\b/.test(source);
  const rules = [
    ['food', /swiggy|zomato|blinkit|zepto|big\s*basket|restaurant|\bcafe\b|grocery|grocer|bakery|coffee|dmart/],
    ['transport', /\buber\b|\bola\b|rapido|irctc|petrol|fuel|metro|parking|fastag/],
    ['shopping', /amazon|flipkart|myntra|ajio|meesho|nykaa|reliance/],
    ['bills', /airtel|\bjio\b|electric|broadband|water bill|insurance|rent/],
    ['health', /pharma|clinic|hospital|medic|apollo/],
    ['fun', /netflix|spotify|cinema|bookmyshow|prime video/],
  ];
  return { merchant, direction: transfer ? 'transfer' : row.deposit ? 'deposit' : 'withdrawal',
    category: rules.find(([, pattern]) => pattern.test(source))?.[0] ?? 'other' };
}

export function statementKey(row) {
  const reference = row.reference.replace(/\s+/g, '').toUpperCase().replace(/^0+(?=\d)/, '');
  const description = row.narration.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
  return JSON.stringify([row.day, row.withdrawal, row.deposit, row.closingBalance, reference && reference !== '0' ? reference : description]);
}

export async function readBankPdf(file, requestPassword) {
  const { getDocument, GlobalWorkerOptions } = await import('./vendor/pdfjs/pdf.min.mjs');
  GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    standardFontDataUrl: new URL('./vendor/pdfjs/standard_fonts/', import.meta.url).href,
    useWasm: false, disableWorkerRendering: true, isEvalSupported: false,
  });
  task.onPassword = (supply, reason) => requestPassword(supply, reason);
  try {
    const pdf = await task.promise;
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const { items } = await page.getTextContent();
      pages.push({ width: page.view[2] - page.view[0], items });
      page.cleanup();
    }
    if (!pages.some(page => page.items.length)) throw new Error('This PDF has no selectable text. Export a text-based statement from your bank and try again.');
    const result = parseHdfc(pages);
    if (!result.rows.length) throw new Error('No transactions matched this HDFC statement layout.');
    return { ...result, pageCount: pdf.numPages };
  } finally {
    await task.destroy();
  }
}
