// Runs TransactionPageScraper against the transactions page as Amazon has
// rendered it since 2026-10 (tests/fixtures/transactionsPage2026-10.html),
// in headless Chromium, with the constants and config loaded as the
// manifest loads them. Run from a terminal:
//
//   node tests/transactionsPage2026-10.test.mjs
//
// Needs Playwright, already installed under automation/ (npm install there).
// It only opens a local file and never touches amazon.com.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(path.join(root, 'automation', 'package.json'));
const { chromium } = require('playwright');

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.join(here, 'fixtures', 'transactionsPage2026-10.html')).href);
  for (const script of ['core/constants.js', 'core/config.js', 'filters/dateUtils.js', 'scrapers/pagination.js', 'scrapers/transactionPage.js']) {
    await page.addScriptTag({ path: path.join(root, script) });
  }

  const { dates, rows, links } = await page.evaluate(() => {
    const scraper = new window.AmazonExporterTransactionPageScraper();
    const fmt = d => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);
    return {
      dates: scraper.extractTransactionDates().map(d => fmt(d.date)).sort(),
      rows: scraper.extractLedgerRows().map(r => ({ ...r, transactionDate: fmt(r.transactionDate) })),
      links: scraper.extractOrderLinks().map(l => ({ ...l, text: undefined, transactionDate: fmt(l.transactionDate) }))
        .sort((a, b) => a.orderId.localeCompare(b.orderId))
    };
  });

  // Only the rows' dates: the nav bar's yearless "Fri, Oct 16" must not
  // become October 16, 2001.
  assert.deepEqual(dates, ['2026-10-06', '2026-10-07', '2026-10-17', '2026-10-21', '2026-10-22']);

  assert.deepEqual(rows, [
    { orderId: '113-1000001-0000001', kind: 'charge', amount: -71.33, card: 'Prime Visa ****1111', transactionDate: '2026-10-22' },
    // "Refunded" and the + sign: a refund, positive.
    { orderId: '113-2000002-0000002', kind: 'refund', amount: 49.77, card: 'Prime Visa ****1111', transactionDate: '2026-10-21' },
    { orderId: '113-2000002-0000002', kind: 'charge', amount: -49.77, card: 'Prime Visa ****1111', transactionDate: '2026-10-17' },
    // Paid with rewards: a name but no card number, so never a bank card.
    { orderId: '113-3000003-0000003', kind: 'charge', amount: -9.43, card: '', transactionDate: '2026-10-07' },
    { orderId: 'D01-4000004-0000004', kind: 'charge', amount: -1052.49, card: 'Visa ****2222', transactionDate: '2026-10-06' }
  ]);

  // The rows' href="#" is not an order page: each link is built from the ID.
  const orderUrl = id => `https://www.amazon.com/gp/css/summary/edit.html?orderID=${id}`;
  assert.deepEqual(links, [
    { orderId: '113-1000001-0000001', url: orderUrl('113-1000001-0000001'), text: undefined, transactionDate: '2026-10-22' },
    // Both rows of one order collapse into one link, dated by the first seen.
    { orderId: '113-2000002-0000002', url: orderUrl('113-2000002-0000002'), text: undefined, transactionDate: '2026-10-21' },
    { orderId: '113-3000003-0000003', url: orderUrl('113-3000003-0000003'), text: undefined, transactionDate: '2026-10-07' },
    { orderId: 'D01-4000004-0000004', url: orderUrl('D01-4000004-0000004'), text: undefined, transactionDate: '2026-10-06' }
  ]);

  // Older rows load as the list scrolls. Stand in for Amazon: the first
  // scroll to the end appends two older rows after a delay, later ones none.
  const scrolled = await page.evaluate(async () => {
    window.CONFIG.INFINITE_SCROLL_TIMEOUT_MS = 1500;
    window.CONFIG.INFINITE_SCROLL_DELAY_MS = 100;
    const list = document.getElementById('transaction-list');
    const template = list.querySelector('[data-testid="transaction-link"]');
    let batches = [[['Oct 02, 2026', '113-5000005-0000005', '-$12.00'], ['Sep 30, 2026', '113-6000006-0000006', '-$30.00']]];
    list.addEventListener('scroll', () => {
      if (list.scrollTop + list.clientHeight < list.scrollHeight - 5 || batches.length === 0) return;
      const batch = batches.shift();
      setTimeout(() => batch.forEach(([date, id, amount]) => {
        const row = template.cloneNode(true);
        const texts = row.querySelectorAll('[data-testid="text"]');
        texts[0].textContent = date;
        row.querySelector('[data-testid="text"]:not(span)').textContent = `Order #${id}`;
        texts[texts.length - 2].textContent = amount;
        list.appendChild(row);
      }), 300);
    });

    const scraper = new window.AmazonExporterTransactionPageScraper();
    const pagination = new window.AmazonExporterPagination();
    const fmt = d => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);
    const seen = new Set();
    const first = scraper.extractLedgerRows(seen).length;
    const loaded = await pagination.clickNextPage();
    const added = scraper.extractLedgerRows(seen).map(r => `${fmt(r.transactionDate)} ${r.orderId} ${r.amount}`);
    const oldest = scraper.extractTransactionDates().map(d => fmt(d.date)).sort()[0];
    const loadedAgain = await pagination.clickNextPage();
    return { infinite: pagination.isInfiniteList(), first, loaded, added, oldest, loadedAgain };
  });
  assert.deepEqual(scrolled, {
    infinite: true,
    first: 5,
    loaded: true,
    // Only the new rows: rows read before are not read again.
    added: ['2026-10-02 113-5000005-0000005 -12', '2026-09-30 113-6000006-0000006 -30'],
    oldest: '2026-09-30',
    // The end of the list: nothing more arrives.
    loadedAgain: false
  });
  console.log(`ok - 2026-10 page: ${dates.length} dates, ${rows.length} ledger rows, ${links.length} order links; scrolling loads ${scrolled.added.length} more`);
} finally {
  await browser.close();
}
