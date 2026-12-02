(function() {
  'use strict';

  /**
   * The Sam's Club export run. Injected on samsclub.com only after the owner
   * turns Sam's Club on in the extension's options (an optional permission).
   *
   * Nothing happens until the owner clicks "Export receipts" on Purchase
   * History. The run then moves this tab through the receipts listed there,
   * one at a time, waiting at least PAUSE_MS between them, and downloads one
   * CSV at the end. It stops at once -- keeping what it has, never retrying
   * -- at a bot or human check, a sign-in page, a receipt that does not
   * render within RENDER_TIMEOUT_MS, or the Stop button.
   */

  const Reader = window.SamsClubReceiptReader;
  const Csv = window.SamsClubCsv;
  const KEY = 'samsClubRun';
  const PAUSE_MS = 3000;
  const RENDER_TIMEOUT_MS = 20000;
  const POLL_MS = 500;
  const MAX_RECEIPTS = 60;
  const PANEL_ID = 'sams-export-panel';
  const BLOCK_TEXT = /are you (a )?human|not a robot|no robots allowed|let us know you'?re human|verify (that )?you are|press (&|and) hold|captcha/i;
  // Only what a person would see: an invisible captcha widget that ordinary
  // pages carry must not stop a run.
  const BLOCK_SELECTORS = ['#px-captcha'];

  const storage = chrome.storage.local;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isListPage(loc = location) {
    return /\/orders\/?$/.test(loc.pathname);
  }

  function receiptIdOf(url) {
    const m = new URL(url, location.href).pathname.match(/\/orders\/(\d{15,})\/?$/);
    return m ? m[1] : null;
  }

  function isSignInPage(loc = location) {
    return /sign-?in|login/i.test(loc.pathname);
  }

  function blockedReason(doc = document) {
    if (isSignInPage()) return 'Sam\'s Club sent the page to sign-in';
    if (BLOCK_SELECTORS.some((sel) => doc.querySelector(sel))) return 'Sam\'s Club showed a bot check';
    const text = (doc.body && doc.body.innerText) || '';
    if (BLOCK_TEXT.test(text)) return 'Sam\'s Club showed a bot check';
    return null;
  }

  async function loadRun() {
    const stored = await storage.get(KEY);
    return stored[KEY] || null;
  }

  function saveRun(run) {
    return storage.set({ [KEY]: run });
  }

  function clearRun() {
    return storage.remove(KEY);
  }

  // ---------- panel ----------

  function panel() {
    let el = document.getElementById(PANEL_ID);
    if (!el) {
      el = document.createElement('div');
      el.id = PANEL_ID;
      el.style.cssText = [
        'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483647', 'max-width:340px',
        'background:#fff', 'color:#111', 'border:1px solid #888', 'border-radius:8px',
        'box-shadow:0 2px 10px rgba(0,0,0,.25)', 'padding:12px', 'font:14px/1.4 sans-serif'
      ].join(';');
      document.body.appendChild(el);
    }
    return el;
  }

  function button(label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'margin:6px 6px 0 0;padding:4px 10px;cursor:pointer';
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  function show(message, actions = []) {
    const el = panel();
    el.textContent = '';
    delete el.dataset.kind;
    const title = document.createElement('div');
    title.style.fontWeight = 'bold';
    title.textContent = 'Sam\'s Club export';
    const body = document.createElement('div');
    body.style.whiteSpace = 'pre-line';
    body.textContent = message;
    el.append(title, body, ...actions);
    return el;
  }

  function dateInput(value) {
    const input = document.createElement('input');
    input.type = 'date';
    input.value = value;
    input.style.marginRight = '6px';
    return input;
  }

  function isoDate(d) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function showStartPanel() {
    const now = new Date();
    const from = dateInput(isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
    const to = dateInput(isoDate(now));
    const el = show(
      'Exports the receipts listed on this page (load more first if you need older ones), ' +
        `up to ${MAX_RECEIPTS}, opening each in this tab. Receipts dated:`,
      []
    );
    const row = document.createElement('div');
    row.style.marginTop = '6px';
    row.append(from, to);
    el.dataset.kind = 'start';
    el.append(row, button('Export receipts', () => startRun(from.value, to.value)));
  }

  // ---------- the run ----------

  async function startRun(fromValue, toValue) {
    const reason = blockedReason();
    if (reason) {
      show(`${reason}. Not starting.`);
      return;
    }
    const [fy, fm, fd] = fromValue.split('-').map(Number);
    const [ty, tm, td] = toValue.split('-').map(Number);
    if (!fy || !ty) {
      show('Pick both dates.', [button('Back', showStartPanel)]);
      return;
    }
    const links = Reader.collectReceiptLinks(document, location.href);
    if (!links.length) {
      show('No receipts are listed on this page.', [button('Back', showStartPanel)]);
      return;
    }
    const run = {
      active: true,
      listUrl: location.href,
      queue: links.map((l) => l.url),
      index: 0,
      from: new Date(fy, fm - 1, fd).getTime(),
      to: new Date(ty, tm - 1, td).getTime(),
      receipts: [],
      skipped: 0
    };
    await saveRun(run);
    location.assign(run.queue[0]);
  }

  async function finish(run, why) {
    await clearRun();
    const lines = [why, `${run.receipts.length} receipt(s) exported.`];
    if (run.skipped) lines.push(`${run.skipped} listed receipt(s) were after the end date.`);
    if (run.receipts.length) {
      downloadCsv(Csv.toCsv(run.receipts), Csv.filename());
      lines.push(`Saved as ${Csv.filename()}.`);
    }
    show(lines.join('\n'), [button('Close', () => panel().remove())]);
  }

  function downloadCsv(content, name) {
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function waitForReceipt(run) {
    const deadline = Date.now() + RENDER_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const reason = blockedReason();
      if (reason) return { stop: reason };
      if (Reader.isReceiptReady(document)) {
        await sleep(POLL_MS); // let the last pieces render
        return { ready: true };
      }
      const latest = await loadRun();
      if (!latest || !latest.active) return { stop: 'Stopped.' };
      await sleep(POLL_MS);
    }
    return { stop: `Receipt ${run.index + 1} did not load within ${RENDER_TIMEOUT_MS / 1000} seconds` };
  }

  async function continueRun(run) {
    const stopButton = () => button('Stop', async () => {
      const latest = (await loadRun()) || run;
      latest.active = false;
      await finish(latest, 'Stopped.');
    });
    show(`Reading receipt ${run.index + 1} of ${run.queue.length}…`, [stopButton()]);

    const waited = await waitForReceipt(run);
    if (waited.stop) {
      const latest = await loadRun();
      if (latest) await finish(latest, `${waited.stop}. The run stopped here and will not retry.`);
      return;
    }

    // Stop may have been pressed while the receipt finished rendering: a
    // stopped run is never saved again.
    const current = await loadRun();
    if (!current || !current.active) return;

    const receipt = Reader.readReceipt(document, location.href);
    const when = Reader.receiptDate(receipt.date);
    let done = null;
    if (when && when.getTime() > run.to) {
      run.skipped += 1;
    } else if (when && when.getTime() < run.from) {
      done = 'Reached receipts older than the start date.';
    } else {
      run.receipts.push(receipt);
    }
    run.index += 1;
    if (!done && run.index >= run.queue.length) done = 'All listed receipts read.';
    if (!done && run.receipts.length >= MAX_RECEIPTS) done = `Stopped at the limit of ${MAX_RECEIPTS} receipts.`;
    if (done) {
      await finish(run, done);
      return;
    }

    await saveRun(run);
    show(`Read receipt ${run.index} of ${run.queue.length}. Next in ${PAUSE_MS / 1000} seconds…`, [stopButton()]);
    await sleep(PAUSE_MS);
    const latest = await loadRun();
    if (!latest || !latest.active) return; // stopped while waiting
    location.assign(run.queue[run.index]);
  }

  // ---------- start ----------

  async function onPage() {
    const run = await loadRun();
    if (run && run.active) {
      const expected = run.queue[run.index];
      if (expected && receiptIdOf(location.href) === receiptIdOf(expected)) {
        await continueRun(run);
      } else {
        const reason = blockedReason() || 'The tab left the receipts';
        await finish(run, `${reason}. The run stopped here and will not retry.`);
      }
      return;
    }
    const el = document.getElementById(PANEL_ID);
    if (isListPage()) {
      if (!el) showStartPanel();
    } else if (el && el.dataset.kind === 'start') {
      el.remove();
    }
  }

  // Purchase History can be reached without a page load (the site is a
  // single-page app), so look again when the address changes.
  let lastPath = null;
  function watch() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      onPage();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watch);
  } else {
    watch();
  }
  setInterval(watch, 1000);
})();
