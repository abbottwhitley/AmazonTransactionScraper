(function() {
  'use strict';

  /**
   * Reads one Sam's Club receipt (an order details page) into plain data,
   * and collects the receipt links on the Purchase History page.
   *
   * Pure: it only reads the document it is given. The run (samsClub/run.js)
   * decides when to read and where to go next.
   *
   * The page is rendered by Sam's Club's own scripts after it loads, so it is
   * read from the live document, never from fetched HTML (which holds no
   * order). Hooks are the page's data-testid attributes.
   */

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'TEMPLATE']);
  const MONEY = /^-?\$\s*-?([\d,]+\.\d{2})$/;
  const DATE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),\s+(\d{4})\b/;
  const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
  const RECEIPT_PATH = /\/orders\/(\d{10,})\/?$/;
  const ITEM_PATH = /\/ip\/[^/]+\/(\d+)/;

  /** The element's visible text pieces, in order, trimmed, empty ones dropped. */
  function textParts(root) {
    const parts = [];
    if (!root) return parts;
    const walk = (node) => {
      if (node.nodeType === 3) {
        const text = node.nodeValue.replace(/\s+/g, ' ').trim();
        if (text) parts.push(text);
        return;
      }
      if (node.nodeType !== 1 || SKIP_TAGS.has(node.tagName.toUpperCase())) return;
      for (const child of node.childNodes) walk(child);
    };
    walk(root);
    return parts;
  }

  /** "$154.32", "-$5.00", "$ 12 34" (split spans) -> 154.32 / 5.00 / 12.34 (always positive). */
  function parseMoney(text) {
    if (text === null || text === undefined) return null;
    const s = String(text).replace(/\s+/g, ' ').trim();
    const plain = s.match(MONEY);
    if (plain) return Number(plain[1].replace(/,/g, ''));
    const split = s.match(/^-?\$?\s*([\d,]+)\s+(\d{2})$/);
    if (split) return Number(`${split[1].replace(/,/g, '')}.${split[2]}`);
    return null;
  }

  function formatDate(match) {
    const month = String(MONTHS[match[1].slice(0, 3)]).padStart(2, '0');
    return `${month}/${match[2].padStart(2, '0')}/${match[3]}`;
  }

  /** The money that follows a label: in the same piece ("Sales tax $1.23") or the next one. */
  function moneyAfter(parts, label) {
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part.toLowerCase().startsWith(label.toLowerCase())) continue;
      const inline = part.slice(label.length).trim();
      if (inline && parseMoney(inline) !== null) return parseMoney(inline);
      for (let j = i + 1; j < Math.min(parts.length, i + 3); j++) {
        const value = parseMoney(parts[j]);
        if (value !== null) return value;
      }
    }
    return null;
  }

  /**
   * Payments as [{label, amount}]. A card's label is its last four digits.
   * The page shows the payment list twice (a mobile and a desktop copy);
   * an exact repeat is read once.
   */
  function readPayments(parts) {
    const end = parts.findIndex((p) => /^subtotal$/i.test(p));
    const section = end === -1 ? parts : parts.slice(0, end);
    const payments = [];
    for (let i = 0; i < section.length - 1; i++) {
      const part = section[i];
      if (/^payment methods?$/i.test(part) || parseMoney(part) !== null) continue;
      const amount = parseMoney(section[i + 1]);
      if (amount === null) continue;
      const card = part.match(/^\*\s*(\d{4})$/);
      payments.push({ label: card ? card[1] : part, amount });
      i++;
    }
    const half = payments.length / 2;
    if (payments.length % 2 === 0 && half > 0) {
      const same = payments.slice(0, half).every((p, k) =>
        p.label === payments[half + k].label && p.amount === payments[half + k].amount);
      if (same) return payments.slice(0, half);
    }
    return payments;
  }

  /**
   * A line cancelled at the register: its tile shows the item's name and
   * "Voided" where the price would be, and no line price. It was not bought,
   * so it is not exported (seen on a real receipt, 2026-12).
   */
  function isVoided(tile) {
    return !tile.querySelector('[data-testid="line-price"]') && textParts(tile).some((p) => /^voided$/i.test(p));
  }

  function readItem(tile) {
    const nameEl = tile.querySelector('[data-testid="productName"]');
    const name = nameEl ? textParts(nameEl).join(' ') : '';
    const link = tile.querySelector('a[href*="/ip/"]');
    const idMatch = link ? (link.getAttribute('href') || '').match(ITEM_PATH) : null;
    const qtyPart = textParts(tile).find((p) => /^Qty\s+\d+$/i.test(p));
    const priceEl = tile.querySelector('[data-testid="line-price"]');
    return {
      number: idMatch ? idMatch[1] : '',
      name,
      quantity: qtyPart ? Number(qtyPart.replace(/\D+/g, '')) : null,
      linePrice: priceEl ? parseMoney(textParts(priceEl).join(' ')) : null
    };
  }

  /**
   * The order summary (Subtotal, Savings, Sales tax, Total) sits beside the
   * payment list, in a block that holds both: the nearest ancestor of the
   * payment list with a "Total" line.
   */
  function summaryParts(payEl) {
    let el = payEl;
    for (let depth = 0; el && depth < 4; depth++, el = el.parentElement) {
      const parts = textParts(el);
      if (parts.some((p) => /^total$/i.test(p))) return parts;
    }
    return [];
  }

  /** True once the receipt has rendered enough to be read. */
  function isReceiptReady(doc) {
    if (doc.querySelector('[data-testid="itemtile-stack"]')) return true;
    return summaryParts(doc.querySelector('[data-testid="payment-methods"]')).length > 0;
  }

  /**
   * @param {Document} doc - the rendered receipt page
   * @param {string} url - the page's URL
   * @returns {Object} receiptId, date (MM/DD/YYYY), channel, club, payments,
   *   subtotal, savings, tax, total, items [{number, name, quantity, linePrice}]
   */
  /**
   * The receipt's own address, to open it again later: the page's address
   * with only the parameters the receipt needs (groupId, storePurchase),
   * since Purchase History has no links and groupId is found nowhere else.
   */
  function receiptUrl(parsed) {
    const keep = new URLSearchParams();
    for (const name of ['groupId', 'storePurchase']) {
      if (parsed.searchParams.has(name)) keep.set(name, parsed.searchParams.get(name));
    }
    const query = keep.toString();
    return `${parsed.origin}${parsed.pathname}${query ? `?${query}` : ''}`;
  }

  function readReceipt(doc, url) {
    const parsed = new URL(url);
    const idMatch = parsed.pathname.match(RECEIPT_PATH);
    const main = doc.querySelector('main') || doc.body;
    const mainText = textParts(main).join(' | ');
    // The receipt's date sits just before its TC number ("Nov 28, 2026 | TC 2402 ...").
    const beforeTc = new RegExp(DATE.source + /(?=[\s|]*TC\s*\d)/.source);
    const dateMatch = mainText.match(beforeTc) || mainText.match(DATE);

    const info = textParts(doc.querySelector('[data-testid="orderInfoCard"]'));
    const storeAt = info.findIndex((p) => /^store location$/i.test(p));
    const payEl = doc.querySelector('[data-testid="payment-methods"]');
    const pay = textParts(payEl);
    const totals = summaryParts(payEl);

    return {
      receiptId: idMatch ? idMatch[1] : '',
      url: receiptUrl(parsed),
      date: dateMatch ? formatDate(dateMatch) : '',
      channel: parsed.searchParams.get('storePurchase') === 'true' ? 'club' : 'online',
      club: storeAt !== -1 && info[storeAt + 1] ? info[storeAt + 1] : '',
      payments: readPayments(pay),
      subtotal: moneyAfter(totals, 'Subtotal'),
      savings: moneyAfter(totals, 'Savings'),
      tax: moneyAfter(totals, 'Sales tax'),
      total: moneyAfter(totals, 'Total'),
      // Only the item tiles: the page lists every item again further down
      // (the printable invoice), which must not be read twice.
      items: Array.from(doc.querySelectorAll('[data-testid="itemtile-stack"]')).filter((t) => !isVoided(t)).map(readItem)
    };
  }

  const DETAILS_BUTTON = 'view-order-details-link-';

  /**
   * The receipts listed on the Purchase History page, in page order (newest
   * first), once each. The page has no links to them: each card has a
   * "View details" button, data-automation-id="view-order-details-link-<id>",
   * that opens the receipt (whose address also needs a groupId the list does
   * not show). So a receipt is named by its ID and opened by its button.
   * The label is the button's description, e.g. "View details of Fuel,
   * Purchased on Thu, Nov 19".
   */
  function collectReceipts(doc) {
    const seen = new Set();
    const receipts = [];
    for (const el of doc.querySelectorAll(`[data-automation-id^="${DETAILS_BUTTON}"]`)) {
      const receiptId = el.getAttribute('data-automation-id').slice(DETAILS_BUTTON.length);
      if (!/^\d{10,}$/.test(receiptId) || seen.has(receiptId)) continue;
      seen.add(receiptId);
      receipts.push({ receiptId, label: el.getAttribute('aria-label') || '' });
    }
    return receipts;
  }

  /** The "View details" button for one receipt on the list page, or null. */
  function detailsButton(doc, receiptId) {
    return doc.querySelector(`[data-automation-id="${DETAILS_BUTTON}${receiptId}"]`);
  }

  /**
   * Purchase History shows ten receipts at a time. Below them is
   * <nav aria-label="Pagination"> with a "Next page" button,
   * data-automation-id="next-pages-button" (there is no page link or
   * address to go to). Returns that button, or null when there is none or it
   * is disabled (the last page).
   */
  function nextPageButton(doc) {
    const b = doc.querySelector('[data-automation-id="next-pages-button"]');
    if (!b || b.disabled || b.getAttribute('aria-disabled') === 'true') return null;
    return b;
  }

  /** "MM/DD/YYYY" -> Date at local midnight, or null. */
  function receiptDate(text) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text || '');
    return m ? new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2])) : null;
  }

  window.SamsClubReceiptReader = {
    readReceipt,
    collectReceipts,
    detailsButton,
    nextPageButton,
    isReceiptReady,
    receiptDate,
    parseMoney,
    textParts
  };
})();
