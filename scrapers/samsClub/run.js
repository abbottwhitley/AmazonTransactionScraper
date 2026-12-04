(function() {
  'use strict';

  // Load once, even if an older run-time registration of this script is
  // still in place beside the manifest's (see background.js).
  if (window.__samsClubRunLoaded) return;
  window.__samsClubRunLoaded = true;

  /**
   * The Sam's Club export run. Loaded on samsclub.com (manifest.json).
   *
   * Nothing happens until the owner clicks "Export receipts" on Purchase
   * History. The run then opens the receipts listed there one at a time, by
   * clicking each card's own "View details" button (the page has no links to
   * them), reads the receipt, goes back to Purchase History and opens the
   * next, waiting at least PAUSE_MS each time, and downloads one CSV at the
   * end. Purchase History shows ten receipts at a time: when the run has
   * read a page's receipts and has not yet reached the start date, it clicks
   * the page's own "Next page" button (again at least PAUSE_MS apart) and
   * carries on with the receipts that appear. It stops at once -- keeping what it has, never retrying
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
  // The most "Next page" clicks one step may take; Purchase History shows
  // ten receipts a page, so this is well past MAX_RECEIPTS.
  const MAX_PAGES = 12;
  const PANEL_ID = 'sams-export-panel';
  const BLOCK_TEXT = /are you (a )?human|not a robot|no robots allowed|let us know you'?re human|verify (that )?you are|press (&|and) hold|captcha/i;
  // Only what a person would see: an invisible captcha widget that ordinary
  // pages carry must not stop a run.
  const BLOCK_SELECTORS = ['#px-captcha'];

  const storage = chrome.storage.local;
  // True while a step of the run (or the start) is working; see watch().
  let busy = false;

  async function oneStep(fn) {
    if (busy) return;
    busy = true;
    try {
      await fn();
    } finally {
      busy = false;
    }
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function isListPage(loc = location) {
    return /\/orders\/?$/.test(loc.pathname);
  }

  function receiptIdOf(url) {
    const m = new URL(url, location.href).pathname.match(/\/orders\/(\d{10,})\/?$/);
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
      'Exports the receipts in Purchase History, newest first, going on to ' +
        `the next page as needed, up to ${MAX_RECEIPTS}, opening each in this tab. Receipts dated:`,
      []
    );
    const row = document.createElement('div');
    row.style.marginTop = '6px';
    row.append(from, to);
    el.dataset.kind = 'start';
    el.append(row, button('Export receipts', () => oneStep(() => startRun(from.value, to.value))));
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
    const listed = Reader.collectReceipts(document);
    if (!listed.length) {
      show('No receipts are listed on this page.', [button('Back', showStartPanel)]);
      return;
    }
    const run = {
      active: true,
      listUrl: location.href,
      // Whose receipts these are, for the file's name: read now, on the
      // page the owner started from.
      member: Csv.memberName(document),
      queue: listed.map((r) => r.receiptId),
      index: 0,
      from: new Date(fy, fm - 1, fd).getTime(),
      to: new Date(ty, tm - 1, td).getTime(),
      receipts: [],
      skipped: 0,
      // Set when every queued receipt has been read: the next visit to
      // Purchase History pages forward for more.
      needMore: false
    };
    await saveRun(run);
    await openNext(run);
  }

  async function finish(run, why) {
    await clearRun();
    const lines = [why, `${run.receipts.length} receipt(s) exported.`];
    if (run.skipped) lines.push(`${run.skipped} listed receipt(s) were after the end date.`);
    if (run.receipts.length) {
      const name = Csv.filename(new Date(), run.member);
      downloadCsv(Csv.toCsv(run.receipts), name);
      lines.push(`Saved as ${name}.`);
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

  function stopButton(run) {
    return button('Stop', async () => {
      const latest = (await loadRun()) || run;
      latest.active = false;
      await finish(latest, 'Stopped.');
    });
  }

  /**
   * Poll until ``ready()`` is true. Stops (returning a reason) at a bot
   * check, a sign-in page, the Stop button, or the deadline.
   */
  async function waitFor(ready, what) {
    const deadline = Date.now() + RENDER_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const reason = blockedReason();
      if (reason) return { stop: reason };
      if (ready()) {
        await sleep(POLL_MS); // let the last pieces render
        return { ready: true };
      }
      const latest = await loadRun();
      if (!latest || !latest.active) return { stop: 'Stopped.' };
      await sleep(POLL_MS);
    }
    return { stop: `${what} did not appear within ${RENDER_TIMEOUT_MS / 1000} seconds` };
  }

  async function stopHere(reason) {
    const latest = await loadRun();
    if (latest && latest.active) await finish(latest, `${reason}. The run stopped here and will not retry.`);
  }

  function listedIds() {
    return Reader.collectReceipts(document).map((r) => r.receiptId);
  }

  /**
   * Click "Next page" once, PAUSE_MS after the last step, and wait for a
   * different set of receipts. Returns { ready }, { stop: reason }, or
   * { last: true } when there is no next page.
   */
  async function nextPage(run) {
    if (!isListPage()) return { stop: 'The tab left Purchase History' };
    if (!Reader.nextPageButton(document)) return { last: true };
    await sleep(PAUSE_MS);
    const latest = await loadRun();
    if (!latest || !latest.active) return { stop: 'Stopped.' };
    const before = listedIds().join(',');
    const next = Reader.nextPageButton(document);
    if (!next) return { last: true };
    next.click();
    return waitFor(() => {
      const now = listedIds();
      return now.length > 0 && now.join(',') !== before;
    }, 'The next page of Purchase History');
  }

  /**
   * On Purchase History, after every queued receipt is read: page forward to
   * the first page with receipts not yet queued and queue them. Returns
   * { ready }, { stop: reason } or { last: true }.
   */
  async function queueMore(run) {
    const listed = await waitFor(() => listedIds().length > 0, 'Purchase History');
    if (listed.stop) return listed;
    const queued = new Set(run.queue);
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const fresh = listedIds().filter((id) => !queued.has(id));
      if (fresh.length) {
        run.queue.push(...fresh);
        run.needMore = false;
        // If paging changed the address, come back straight to this page.
        if (isListPage() && location.href !== run.listUrl) run.listUrl = location.href;
        await saveRun(run);
        return { ready: true };
      }
      show(`Read ${run.index} receipt(s). Going to the next page of Purchase History…`, [stopButton(run)]);
      const moved = await nextPage(run);
      if (!moved.ready) return moved;
    }
    return { stop: `No new receipts after ${MAX_PAGES} pages` };
  }

  /** On Purchase History: click the next receipt's "View details" button,
   * paging forward to it if the page came back on an earlier page. */
  async function openNext(run) {
    if (run.needMore) {
      const more = await queueMore(run);
      if (more.last) {
        await finish(run, 'All receipts in Purchase History read.');
        return;
      }
      if (more.stop) {
        await stopHere(more.stop);
        return;
      }
    }
    const id = run.queue[run.index];
    show(`Opening receipt ${run.index + 1} of ${run.queue.length} found so far…`, [stopButton(run)]);
    const listed = await waitFor(() => listedIds().length > 0, 'Purchase History');
    if (listed.stop) {
      await stopHere(listed.stop);
      return;
    }
    for (let page = 0; !Reader.detailsButton(document, id); page += 1) {
      // The tab has moved on (to a receipt, say): this step is over, and
      // the address watcher decides what the new page needs.
      if (!isListPage()) return;
      const moved = page < MAX_PAGES ? await nextPage(run) : { stop: `Receipt ${run.index + 1} not found in ${MAX_PAGES} pages` };
      if (moved.last) {
        await stopHere(`Receipt ${run.index + 1} is no longer listed in Purchase History`);
        return;
      }
      if (moved.stop) {
        await stopHere(moved.stop);
        return;
      }
    }
    const latest = await loadRun();
    if (!latest || !latest.active) return;
    Reader.detailsButton(document, id).click();
  }

  /** On a receipt page: read it, then go back to Purchase History. */
  async function readAndReturn(run) {
    show(`Reading receipt ${run.index + 1} of ${run.queue.length}…`, [stopButton(run)]);
    const waited = await waitFor(() => Reader.isReceiptReady(document), `Receipt ${run.index + 1}`);
    if (waited.stop) {
      await stopHere(waited.stop);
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
    if (!done && run.receipts.length >= MAX_RECEIPTS) {
      done = `Stopped at the limit of ${MAX_RECEIPTS} receipts. For older ones, run again ending at the oldest date exported.`;
    }
    // Every queued receipt read and the start date not reached: the next
    // page of Purchase History may hold more.
    if (!done && run.index >= run.queue.length) run.needMore = true;
    if (done) {
      await finish(run, done);
      return;
    }

    await saveRun(run);
    show(`Read receipt ${run.index} (${run.receipts.length} exported). Next in ${PAUSE_MS / 1000} seconds…`, [stopButton(run)]);
    await sleep(PAUSE_MS);
    const latest = await loadRun();
    if (!latest || !latest.active) return; // stopped while waiting
    location.assign(run.listUrl);
  }

  // ---------- start ----------

  async function onPage() {
    const run = await loadRun();
    if (run && run.active) {
      const expected = run.queue[run.index];
      if (isListPage()) {
        await openNext(run);
      } else if (expected && receiptIdOf(location.href) === expected) {
        await readAndReturn(run);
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

  // The site opens a receipt without a page load (it is a single-page app),
  // so look again whenever the address changes. One step at a time: paging
  // Purchase History can change the address too, and in 2.13.0 a second step
  // started then ran beside the first and stopped the run on the receipt the
  // first had just opened. While a step runs the watcher waits; an address
  // change during the step is handled once it is done.
  let lastPath = null;
  function watch() {
    if (busy || location.pathname === lastPath) return;
    lastPath = location.pathname;
    oneStep(onPage);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', watch);
  } else {
    watch();
  }
  setInterval(watch, 1000);
})();
