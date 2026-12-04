// Sam's Club: reading a receipt page, collecting receipt links, and the CSV
// the financeAgent toolkit reads. Runs from a terminal, like the others:
//
//   node tests/samsClubReceipt.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(path.join(root, 'automation', 'package.json'));
const { chromium } = require('playwright');

const fixture = (name) => fs.readFileSync(path.join(here, 'fixtures', name), 'utf8');
const RECEIPT_URL = 'https://www.samsclub.com/en/orders/123456789012345678901?groupId=abc&storePurchase=true';

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(fixture('samsReceipt.html'));
  await page.addScriptTag({ path: path.join(root, 'scrapers', 'samsClub', 'receiptPage.js') });
  await page.addScriptTag({ path: path.join(root, 'data', 'samsClubCsv.js') });

  const receipt = await page.evaluate((url) => window.SamsClubReceiptReader.readReceipt(document, url), RECEIPT_URL);

  assert.equal(receipt.receiptId, '123456789012345678901');
  assert.equal(receipt.url, RECEIPT_URL, 'the address to open the receipt again, groupId included');
  const tracked = await page.evaluate((url) => window.SamsClubReceiptReader.readReceipt(document, url).url,
    'https://www.samsclub.com/en/orders/123456789012345678901?xid=tracking&groupId=abc&storePurchase=true#top');
  assert.equal(tracked, RECEIPT_URL, 'only groupId and storePurchase are kept');
  assert.equal(receipt.date, '03/07/2026');
  assert.equal(receipt.channel, 'club');
  assert.equal(receipt.club, "Springfield Sam's Club");
  assert.deepEqual(receipt.payments, [{ label: '1234', amount: 54.6 }], 'the duplicated payment list is read once');
  assert.equal(receipt.subtotal, 56.5);
  assert.equal(receipt.savings, 4);
  assert.equal(receipt.tax, 2.1);
  assert.equal(receipt.total, 54.6);
  assert.deepEqual(receipt.items, [
    { number: '11111111', name: 'Test Brand Whole Milk 1 gal.', quantity: 1, linePrice: 3.5 },
    { number: '22222222', name: 'Test Brand Ground Coffee 32 oz.', quantity: 1, linePrice: 11 },
    { number: '33333333', name: 'Test Brand Paper Towels, 12 rolls', quantity: 2, linePrice: 20 },
    { number: '44444444', name: 'Test Wiper Blade', quantity: 1, linePrice: 9 },
    { number: '55555555', name: 'Test Wiper Blade', quantity: 1, linePrice: 9 }
  ], 'only the item tiles, not the invoice copy, nor a voided line; line price after savings');
  const lines = receipt.items.reduce((sum, i) => sum + i.linePrice, 0);
  assert.equal(Math.round((lines + receipt.tax) * 100), Math.round(receipt.total * 100), 'line prices + tax = total');

  const ready = await page.evaluate(() => window.SamsClubReceiptReader.isReceiptReady(document));
  assert.equal(ready, true);

  const online = await page.evaluate(
    () => window.SamsClubReceiptReader.readReceipt(document, 'https://www.samsclub.com/en/orders/123456789012345678901').channel);
  assert.equal(online, 'online', 'no storePurchase=true -> online');

  const csv = await page.evaluate((r) => window.SamsClubCsv.toCsv([r]), receipt);
  assert.equal(csv, [
    'Receipt ID,Date,Channel,Club,Payments,Subtotal,Savings,Tax,Total,Item Number,Item Name,Quantity,Line Price,Receipt URL',
    "123456789012345678901,03/07/2026,club,Springfield Sam's Club,1234=54.60,56.50,4.00,2.10,54.60,11111111,Test Brand Whole Milk 1 gal.,1,3.50,https://www.samsclub.com/en/orders/123456789012345678901?groupId=abc&storePurchase=true",
    "123456789012345678901,03/07/2026,club,Springfield Sam's Club,1234=54.60,56.50,4.00,2.10,54.60,22222222,Test Brand Ground Coffee 32 oz.,1,11.00,https://www.samsclub.com/en/orders/123456789012345678901?groupId=abc&storePurchase=true",
    "123456789012345678901,03/07/2026,club,Springfield Sam's Club,1234=54.60,56.50,4.00,2.10,54.60,33333333,\"Test Brand Paper Towels, 12 rolls\",2,20.00,https://www.samsclub.com/en/orders/123456789012345678901?groupId=abc&storePurchase=true",
    "123456789012345678901,03/07/2026,club,Springfield Sam's Club,1234=54.60,56.50,4.00,2.10,54.60,44444444,Test Wiper Blade,1,9.00,https://www.samsclub.com/en/orders/123456789012345678901?groupId=abc&storePurchase=true",
    "123456789012345678901,03/07/2026,club,Springfield Sam's Club,1234=54.60,56.50,4.00,2.10,54.60,55555555,Test Wiper Blade,1,9.00,https://www.samsclub.com/en/orders/123456789012345678901?groupId=abc&storePurchase=true",
    ''
  ].join('\n'));

  const noItems = await page.evaluate(() => window.SamsClubCsv.toCsv([{
    receiptId: '999999999999999999999', date: '03/08/2026', channel: 'club', club: 'X',
    payments: [{ label: '1234', amount: 40 }], subtotal: 40, savings: null, tax: 0, total: 40, items: []
  }]));
  assert.equal(noItems.split('\n')[1], '999999999999999999999,03/08/2026,club,X,1234=40.00,40.00,,0.00,40.00,,,,,',
    'a receipt with no items is one row with the item columns blank');

  const names = await page.evaluate(() => {
    const f = window.SamsClubCsv.filename;
    const day = new Date(2026, 11, 2);
    return [f(day), f(day, 'Pat'), f(day, ' Mary Ann '), f(day, 'José'), f(day, '../x')];
  });
  assert.deepEqual(names, [
    'sams-club-receipts-2026-12-02.csv',
    'sams-club-receipts-pat-2026-12-02.csv',
    'sams-club-receipts-mary-ann-2026-12-02.csv',
    'sams-club-receipts-jose-2026-12-02.csv',
    'sams-club-receipts-x-2026-12-02.csv'
  ], 'named for the member; no member, no name; only letters, digits and "-"');
  const nobody = await page.evaluate(() => window.SamsClubCsv.memberName(document));
  assert.equal(nobody, '', 'the receipt fixture has no greeting');

  await page.setContent(fixture('samsPurchaseHistory.html'));
  const listed = await page.evaluate(() => window.SamsClubReceiptReader.collectReceipts(document));
  assert.deepEqual(listed.map((r) => r.receiptId),
    ['111111111111111111111', '22222222222222222222', '33333333333333333333'],
    'each card\'s View details button, once each, in page order; filter buttons ignored');
  assert.equal(listed[1].label, 'View details of Fuel, Purchased on Thu, Mar 5');
  const found = await page.evaluate(() => [
    window.SamsClubReceiptReader.detailsButton(document, '22222222222222222222')?.textContent,
    window.SamsClubReceiptReader.detailsButton(document, '99999999999999999999')
  ]);
  assert.deepEqual(found, ['View details', null], 'a receipt is opened by its own button; a missing one is null');
  const nextLabel = await page.evaluate(() => window.SamsClubReceiptReader.nextPageButton(document)?.getAttribute('aria-label'));
  assert.equal(nextLabel, 'Next page', 'the Pagination nav\'s Next page button');
  const lastPage = await page.evaluate(() => {
    const b = document.querySelector('[data-automation-id="next-pages-button"]');
    b.setAttribute('aria-disabled', 'true');
    const ariaDisabled = window.SamsClubReceiptReader.nextPageButton(document);
    b.removeAttribute('aria-disabled');
    b.disabled = true;
    const disabled = window.SamsClubReceiptReader.nextPageButton(document);
    b.remove();
    const gone = window.SamsClubReceiptReader.nextPageButton(document);
    return [ariaDisabled, disabled, gone];
  });
  assert.deepEqual(lastPage, [null, null, null], 'a disabled or missing Next page button means the last page');
  await page.setContent(fixture('samsPurchaseHistory.html'));
  const member = await page.evaluate(() => window.SamsClubCsv.memberName(document));
  assert.equal(member, 'Pat', 'the signed-in member, from the header greeting');

  const money = await page.evaluate(() => {
    const p = window.SamsClubReceiptReader.parseMoney;
    return [p('$154.32'), p('-$5.00'), p('$ 12 34'), p('$1,203.00'), p('Qty 1'), p('')];
  });
  assert.deepEqual(money, [154.32, 5, 12.34, 1203, null, null]);

  console.log('samsClubReceipt.test.mjs: all assertions passed');
} finally {
  await browser.close();
}
