// A product whose title contains a word that also names a row of the order
// summary ("Total", "Shipping", "Tax", "P&G") must still be exported as an
// item. Before 2.4.0 the summary-row keyword list was applied to product
// titles, so "...(30 Treats Total)" was dropped, and an order of only that
// item exported with no items at all. Runs from a terminal, like
// ledgerRows.test.mjs:
//
//   node tests/orderDetailTitleWords.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(path.join(root, 'automation', 'package.json'));
const { chromium } = require('playwright');

const html = fs.readFileSync(path.join(here, 'fixtures', 'orderDetailTitleWords.html'), 'utf8');
const TREATS = 'Example Brand Dog Dental Treats, Large Breed, Fresh Flavor, 1.5 lb. Bag (30 Treats Total)';
const MAILERS = 'Example Brand Poly Mailers Shipping Bags 10x13 Inch, 100 Pack';
const FOLDER = 'Example Brand Tax Document Organizer Folder, 12 Pockets';
const PACS = 'P&G Example Laundry Pacs, 42 Count';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<html><body></body></html>');
  await page.addScriptTag({ path: path.join(root, 'core', 'constants.js') });
  await page.addScriptTag({ path: path.join(root, 'scrapers', 'orderDetailPage.js') });
  const parse = (orderHtml) => page.evaluate((h) => {
    const parser = new window.AmazonExporterOrderDetailPageParser();
    return parser.parse(h, '113-0000000-0000000', 'https://example.invalid/order', null);
  }, orderHtml);

  // Every item is exported, and no summary row ("Grand Total:",
  // "Shipping & Handling:") is taken for one.
  const details = await parse(html);
  assert.equal(details.items, `${TREATS}; ${MAILERS}; ${FOLDER}; ${PACS}`);
  assert.equal(details.itemPrices, '$15.54; $9.99; $12.50; $13.97');
  assert.equal(details.itemAsins, 'B000000011; B000000012; B000000013; B000000014');
  assert.equal(details.grandTotal, '$54.60');

  // The case that was found: an order whose only item has such a title.
  const blocks = html.split('<div class="" data-component="purchasedItems">');
  const onlyTreats = [blocks[0], blocks[1], '<div id="od-subtotals">' + blocks[4].split('<div id="od-subtotals">')[1]]
    .join('<div class="" data-component="purchasedItems">')
    .replace(/<div class="" data-component="purchasedItems">(?=<div id="od-subtotals">)/, '');
  const single = await parse(onlyTreats);
  assert.equal(single.items, TREATS);
  assert.equal(single.itemPrices, '$15.54');
  console.log('ok - titles containing summary-row words are exported as items');
} finally {
  await browser.close();
}
