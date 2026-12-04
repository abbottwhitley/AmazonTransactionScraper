(function() {
  'use strict';

  /**
   * Sam's Club receipts -> CSV, one row per item line.
   *
   * The column layout is a contract with financeAgent's toolkit
   * (enrichment/samsclub.py); change both together. Receipt-level columns
   * repeat on every row of their receipt. Money is a plain positive decimal
   * with two places. Payments: each payment as "<label>=<amount>" joined by
   * "|", a card's label being its last four digits. A receipt with no items
   * (fuel, perhaps) is one row with the item columns blank. Receipt URL
   * (since 2.11.0, last so an older reader's columns stay where they were)
   * is the receipt page's address, to open it from Actual.
   */
  const HEADER = [
    'Receipt ID', 'Date', 'Channel', 'Club', 'Payments', 'Subtotal', 'Savings', 'Tax', 'Total',
    'Item Number', 'Item Name', 'Quantity', 'Line Price', 'Receipt URL'
  ];

  function escapeCSV(value) {
    if (value === null || value === undefined) return '';
    const s = String(value);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function money(value) {
    return value === null || value === undefined || Number.isNaN(value) ? '' : Math.abs(value).toFixed(2);
  }

  function rowsFor(receipt) {
    const head = [
      receipt.receiptId,
      receipt.date,
      receipt.channel,
      receipt.club,
      (receipt.payments || []).map((p) => `${p.label}=${money(p.amount)}`).join('|'),
      money(receipt.subtotal),
      money(receipt.savings),
      money(receipt.tax),
      money(receipt.total)
    ];
    const items = receipt.items || [];
    const url = receipt.url || '';
    if (!items.length) return [head.concat(['', '', '', '', url])];
    return items.map((item) => head.concat([
      item.number,
      item.name,
      item.quantity === null || item.quantity === undefined ? '' : String(item.quantity),
      money(item.linePrice),
      url
    ]));
  }

  function toCsv(receipts) {
    const rows = [HEADER].concat(...receipts.map(rowsFor));
    return rows.map((row) => row.map(escapeCSV).join(',')).join('\n') + '\n';
  }

  /**
   * "sams-club-receipts-<member>-YYYY-MM-DD.csv", so two household members'
   * exports made the same day are told apart. ``member`` is the signed-in
   * member's first name (see memberName); without one the name is left out.
   */
  function filename(now = new Date(), member = '') {
    const pad = (n) => String(n).padStart(2, '0');
    const who = memberSlug(member);
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return `sams-club-receipts-${who ? `${who}-` : ''}${day}.csv`;
  }

  /** A name as it may appear in a filename: lowercase letters and digits, words joined by "-". */
  function memberSlug(member) {
    return String(member || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 30);
  }

  /**
   * The signed-in member's first name from the page header's greeting
   * ("Hi, Julian" in data-testid="logged-in-account-button-name"), or "".
   */
  function memberName(doc) {
    const el = doc.querySelector('[data-testid="logged-in-account-button-name"]');
    const text = el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    const m = text.match(/^Hi,?\s+(.+?)!?$/i);
    return m ? m[1].trim() : '';
  }

  window.SamsClubCsv = { HEADER, toCsv, filename, memberName };
})();
