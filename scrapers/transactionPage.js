(function() {
  'use strict';

  // Defaults for when CONFIG is unavailable; see core/constants.js
  // DATE_PATTERN for why the year is required.
  const DEFAULT_DATE_PATTERN = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2},\s+\d{4}/gi;
  const TRANSACTION_ROW_DATE_SELECTOR = '[data-testid="transaction-link"] [data-testid="text"]';

  // An order link worth fetching. Since 2026-10 every transaction row is an
  // <a href="#"> handled by script; its .href resolves to the transactions
  // page itself, which is not an order page.
  function isNavigableLink(el) {
    if (!el || el.tagName !== 'A') return false;
    const href = (el.getAttribute('href') || '').trim();
    return href !== '' && !href.startsWith('#') && !/^javascript:/i.test(href);
  }

  // The transactions page since 2026-10: rows are transaction-links. The
  // selectors for the page before it all miss there, and each miss logs a
  // warning on every pass, so they are skipped.
  function isTransactionLinkPage() {
    return document.querySelector('[data-testid="transaction-link"]') !== null;
  }

  // Text walker filter: page text only. Since 2026-10 the page embeds its
  // data as JSON in <script id="__NEXT_DATA__">, whose "Order #..." strings
  // would otherwise become rows with no amount.
  const VISIBLE_TEXT_FILTER = {
    acceptNode(node) {
      return node.parentElement?.closest('script, style, noscript, template') ?
        NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    }
  };

  /**
   * Base scraper class (Strategy pattern)
   */
  class BaseScraper {
    extractOrderLinks() {
      throw new Error('extractOrderLinks() must be implemented by subclass');
    }

    extractTransactionDates() {
      throw new Error('extractTransactionDates() must be implemented by subclass');
    }
  }

  /**
   * Transaction page scraper (Strategy pattern implementation)
   */
  class TransactionPageScraper extends BaseScraper {
    constructor() {
      super();
      this.config = window.CONFIG || {};
      this.logger = window.AmazonExporterLogger;
      this.dateUtils = window.AmazonExporterDateUtils;
    }

    /**
     * Extracts transaction dates from the page
     * @returns {Array} Array of parsed date objects
     */
    extractTransactionDates() {
      const CONST = this.config;
      const dateSelectors = CONST.TRANSACTION_PAGE?.dateHeaders || [
        TRANSACTION_ROW_DATE_SELECTOR,
        '[class*="transaction-date"]',
        '[data-pmts-component-id*="transaction-date"]',
        '[data-pmts-component-id*="transaction-date"] span',
        'span[class*="date"]',
        'h2[class*="date"]',
        'div[class*="date-header"]',
        'div[class*="DateHeader"]'
      ];
      
      const findAllElements = CONST.findAllElementsWithFallbacks || 
        ((selectors) => {
          const results = [];
          selectors.forEach(selector => {
            try {
              const elements = Array.from(document.querySelectorAll(selector));
              results.push(...elements);
            } catch (e) {
              // Invalid selector, skip
            }
          });
          return results;
        });
      
      const datePattern = CONST.DATE_PATTERN || DEFAULT_DATE_PATTERN;
      // On the page since 2026-10 the rows' own dates are the only ones
      // that count: the collection loop stops on the oldest date it sees,
      // so a stray date elsewhere on the page must not be among them.
      const rowsOnly = isTransactionLinkPage();
      const dateElements = rowsOnly ?
        Array.from(document.querySelectorAll(TRANSACTION_ROW_DATE_SELECTOR)) :
        findAllElements(dateSelectors);
      const dates = [];
      
      // Parse only a full date inside the element's text, never the whole
      // text: new Date() accepts almost anything, including a yearless
      // "Fri, Oct 16" (as 2001).
      dateElements.forEach(el => {
        const match = (el.textContent || '').match(new RegExp(datePattern.source, 'i'));
        if (!match) return;
        const parsed = this.dateUtils ? 
          this.dateUtils.parseDateFromTransaction(match[0]) :
          this._parseDateFromTransaction(match[0]);
        if (parsed) {
          dates.push(parsed);
        }
      });
      
      if (rowsOnly) return dates;

      // Also try to find dates in the page text (more aggressive search)
      const pageText = document.body.textContent || '';
      let match;
      const foundDates = new Set(); // Use Set to track unique date strings
      while ((match = datePattern.exec(pageText)) !== null) {
        const dateString = match[0];
        if (foundDates.has(dateString)) continue; // Skip duplicates
        foundDates.add(dateString);
        
        const parsed = this.dateUtils ? 
          this.dateUtils.parseDateFromTransaction(dateString) :
          this._parseDateFromTransaction(dateString);
        if (parsed) {
          // Avoid duplicates by checking date values
          const isDuplicate = dates.some(d => 
            d.year === parsed.year && d.month === parsed.month && 
            d.date.getDate() === parsed.date.getDate()
          );
          if (!isDuplicate) {
            dates.push(parsed);
          }
        }
      }
      
      if (this.logger) {
        this.logger.debug(`Extracted ${dates.length} unique transaction dates from page`);
      }
      
      return dates;
    }

    /**
     * Extracts order links from the current page
     * @returns {Array} Array of order link objects
     */
    extractOrderLinks() {
      const CONST = this.config;
      const orderLinkMap = new Map();
      // Real Amazon order IDs are XXX-XXXXXXX-XXXXXXX, but the first group
      // isn't always 3 digits -- digital/subscription orders (Audible,
      // Kindle, etc.) use a letter-prefixed group instead (e.g.
      // "D01-1234567-7654321"). Regression found 2026-09-26: an earlier,
      // narrower \d{3}-only version of this pattern silently rejected every
      // one of those as "bogus", which is why exports were missing most
      // digital-order months. Both extraction paths below guard against
      // accepting a *malformed* orderId -- e.g. a stray "Order # -" match on
      // an unrelated page element (a UI label, not a real order) that could
      // otherwise match almost anything downstream -- without assuming the
      // prefix is always 3 digits.
      const AMAZON_ORDER_ID_PATTERN = CONST.AMAZON_ORDER_ID_PATTERN || /^[A-Za-z0-9]{2,4}-\d{7}-\d{7}$/;
      // Candidate IDs that failed validation, logged at the end -- a silent
      // rejection here is exactly how the 2026-09-26 regressions hid.
      const rejectedCandidates = new Set();
      const findAllElements = CONST.findAllElementsWithFallbacks || 
        ((selectors) => Array.from(document.querySelectorAll(selectors.join(', '))));
      const dateHeaders = this._findDateHeaders();
      
      if (this.logger) {
        this.logger.info(`📅 Found ${dateHeaders.length} date headers on page:`);
        dateHeaders.forEach((header, idx) => {
          this.logger.info(`   ${idx + 1}. ${header.date.toLocaleDateString()} (position: ${header.position})`);
        });
      }

      // Extract order links. Confirmed real pattern (2026-09-26, from actual
      // page HTML): Amazon's current order link is
      // /gp/css/summary/edit.html?orderID=<id> -- kept here too as a
      // defense-in-depth default even though core/constants.js's
      // TRANSACTION_PAGE.orderLinks (which takes precedence) already has it,
      // in case CONST.TRANSACTION_PAGE is ever unavailable for some reason.
      const orderDetailLinkSelectors = CONST.TRANSACTION_PAGE?.orderLinks || [
        'a[href*="/gp/your-account/order-details"]',
        'a[href*="/your-account/order-details"]',
        'a[href*="order-details"]',
        'a[href*="/gp/css/summary/print"]',
        'a[href*="orderID"]',
        'a[href*="orderId"]'
      ];

      // No order-page hrefs on the 2026-10 page: its IDs come from the text
      // search below.
      (isTransactionLinkPage() ? [] : orderDetailLinkSelectors).forEach(selector => {
        const links = findAllElements([selector]);
        links.forEach(link => {
          const href = link.getAttribute('href');
          const text = link.textContent || '';
          
          // Extract order ID -- see constants.js's ORDER_ID_PATTERN comment
          // for why the capture is bounded to the order-ID shape. Try the
          // link text first, then the href; a text candidate that fails
          // validation falls through to the href instead of dropping the link.
          const orderIdPattern = CONST.ORDER_ID_PATTERN || /Order\s*#?\s*([A-Za-z0-9]{2,4}-\d{7}-\d{7})/i;
          const urlPattern = CONST.ORDER_ID_URL_PATTERN || /order[_-]?id[=_]?([A-Za-z0-9]{2,4}-\d{7}-\d{7})|\/([A-Za-z0-9]{2,4}-\d{7}-\d{7})(?!\d)/i;
          const candidates = [];
          const textMatch = text.match(orderIdPattern);
          if (textMatch) candidates.push(textMatch[1].trim());
          const hrefMatch = href ? href.match(urlPattern) : null;
          if (hrefMatch) candidates.push((hrefMatch[1] || hrefMatch[2]).trim());

          if (candidates.length > 0 && isNavigableLink(link)) {
            // Real Amazon order IDs are always XXX-XXXXXXX-XXXXXXX. Without
            // this, a stray "Order # -" style match elsewhere on the page
            // (a UI label, not a real order) can produce a bogus orderId
            // like "-" that then matches almost anything downstream.
            const orderId = candidates.find(c => AMAZON_ORDER_ID_PATTERN.test(c));
            if (!orderId) {
              candidates.forEach(c => rejectedCandidates.add(c));
              return;
            }
            const fullUrl = href.startsWith('http') ? href : new URL(href, window.location.origin).href;

            if (!orderLinkMap.has(orderId)) {
              const transactionDate = this._findTransactionDateForElement(link, dateHeaders);
              if (this.logger) {
                const dateStr = transactionDate ? transactionDate.toLocaleDateString() : 'NO DATE';
                this.logger.debug(`📦 Found order ${orderId} with transaction date: ${dateStr}`);
              }
              orderLinkMap.set(orderId, {
                orderId: orderId,
                url: fullUrl,
                text: text.trim() || `Order #${orderId}`,
                transactionDate: transactionDate
              });
            }
          }
        });
      });

      // Also search for order numbers in page text (more aggressive search)
      const orderPattern = CONST.ORDER_ID_PATTERN_WITH_REFUND ||
        /(?:Refund:)?\s*Order\s*#?\s*([A-Za-z0-9]{2,4}-\d{7}-\d{7})/gi;
      
      // Search in all text nodes
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_TEXT,
        VISIBLE_TEXT_FILTER,
        false
      );
      
      let node;
      while (node = walker.nextNode()) {
        const text = node.textContent || '';
        let match;
        const regex = new RegExp(orderPattern.source, orderPattern.flags);
        while ((match = regex.exec(text)) !== null) {
          const orderId = match[1].trim();
          if (!AMAZON_ORDER_ID_PATTERN.test(orderId)) {
            rejectedCandidates.add(orderId);
            continue;
          }
          if (!orderLinkMap.has(orderId)) {
            let searchElement = node.parentElement;
            let foundLink = null;
            
            // Search up the DOM tree and in siblings for links
            for (let i = 0; i < 10 && searchElement && searchElement !== document.body; i++) {
              // Check if this element is a link
              if (isNavigableLink(searchElement)) {
                foundLink = searchElement;
                break;
              }
              
              // Check siblings for links
              const siblings = Array.from(searchElement.parentElement?.children || []);
              for (const sibling of siblings) {
                if (isNavigableLink(sibling) && 
                    (sibling.href.includes('order') || sibling.href.includes(orderId) || 
                     sibling.textContent.includes(orderId))) {
                  foundLink = sibling;
                  break;
                }
              }
              
              // Check children for links
              const childLinks = searchElement.querySelectorAll('a[href]');
              for (const childLink of childLinks) {
                if (!isNavigableLink(childLink)) continue;
                if (childLink.href.includes('order') || childLink.href.includes(orderId) ||
                    childLink.textContent.includes(orderId)) {
                  foundLink = childLink;
                  break;
                }
              }
              
              if (foundLink) break;
              searchElement = searchElement.parentElement;
            }
            
            // Find transaction date for this order
            const transactionDate = this._findTransactionDateForElement(
              foundLink || node, 
              dateHeaders
            );
            
            if (this.logger) {
              const dateStr = transactionDate ? transactionDate.toLocaleDateString() : 'NO DATE';
              this.logger.debug(`📦 Found order ${orderId} (text-based) with transaction date: ${dateStr}`);
            }
            
            if (foundLink && foundLink.href) {
              const fullUrl = foundLink.href.startsWith('http') ? foundLink.href : 
                new URL(foundLink.href, window.location.origin).href;
              orderLinkMap.set(orderId, {
                orderId: orderId,
                url: fullUrl,
                text: `Order #${orderId}`,
                transactionDate: transactionDate
              });
            } else {
              // Construct URL from order ID -- the order page the
              // transactions page linked to before 2026-10 (see above).
              const constructedUrl = `https://www.amazon.com/gp/css/summary/edit.html?orderID=${encodeURIComponent(orderId)}`;
              orderLinkMap.set(orderId, {
                orderId: orderId,
                url: constructedUrl,
                text: `Order #${orderId}`,
                transactionDate: transactionDate
              });
            }
          }
        }
      }

      if (this.logger) {
        this.logger.info(`📦 Extracted ${orderLinkMap.size} unique order links`);
        if (rejectedCandidates.size > 0) {
          this.logger.warn(`⚠️ Rejected ${rejectedCandidates.size} candidate order ID(s) that failed validation: ${Array.from(rejectedCandidates).map(c => JSON.stringify(c)).join(', ')}`);
        }

        // Log summary of dates found
        const ordersByDate = new Map();
        orderLinkMap.forEach((link, orderId) => {
          if (link.transactionDate) {
            const dateKey = link.transactionDate.toLocaleDateString();
            if (!ordersByDate.has(dateKey)) {
              ordersByDate.set(dateKey, []);
            }
            ordersByDate.get(dateKey).push(orderId);
          }
        });
        
        if (ordersByDate.size > 0) {
          this.logger.info(`📊 Orders grouped by transaction date:`);
          Array.from(ordersByDate.entries()).sort().forEach(([date, orderIds]) => {
            this.logger.info(`   ${date}: ${orderIds.length} order(s) - ${orderIds.slice(0, 3).join(', ')}${orderIds.length > 3 ? '...' : ''}`);
          });
        } else {
          this.logger.warn(`⚠️ No transaction dates found for any orders!`);
        }
      }

      return Array.from(orderLinkMap.values());
    }

    /**
     * Extracts one ledger row per card transaction shown on the page.
     *
     * The transactions page lists card transactions, not orders: an order
     * charged in two shipments is two rows, and a return is a third row
     * ("Refund: Order #..."), each with its own date and signed amount.
     * extractOrderLinks() collapses those into one entry per order (it only
     * needs a URL to fetch details from), which loses the per-row amount --
     * so a consumer could only compare a bank transaction against the
     * order-level total, which matches neither a partial shipment's charge
     * nor a refund. This keeps every row.
     *
     * Deliberately anchored on text ("Order #<id>" plus the nearest dollar
     * amount) rather than on Amazon's class names, which have gone stale
     * here before: for each "Order #<id>" occurrence, climb to the smallest
     * ancestor that also contains a dollar amount. That ancestor is the row.
     * If the climb reaches an element holding a second "Order #" first, the
     * row has no amount of its own; it is still returned (amount null) so
     * the caller can report it instead of losing it silently.
     *
     * @returns {Array} [{orderId, kind: 'charge'|'refund', amount: number|null,
     *                    card: string, transactionDate: Date|null}]
     *   card is "<name> ****<last 4>" for a real card, "Gift Card" or
     *   "Points" for a row that never reaches a bank, '' if unrecognised.
     *   amount is signed the way a bank shows it: negative for a charge,
     *   positive for a refund.
     * @param {Set} [seenRowElements] row elements already returned; rows in
     *   it are skipped and new ones added. The list since 2026-10 grows in
     *   place, so each extraction sees the rows of the ones before.
     */
    extractLedgerRows(seenRowElements = null) {
      const CONST = this.config;
      const AMAZON_ORDER_ID_PATTERN = CONST.AMAZON_ORDER_ID_PATTERN || /^[A-Za-z0-9]{2,4}-\d{7}-\d{7}$/;
      const orderRefPattern = /Order\s*#\s*([A-Za-z0-9]{2,4}-\d{7}-\d{7})/gi;
      const orderLabelPattern = /Order\s*#/gi;
      // Optional sign (ASCII hyphen, Unicode minus, or plus), then $1,234.56
      const moneyPattern = /([-\u2212+])?\s*\$\s*([\d,]+\.\d{2})/;
      // "Visa ****5678" before 2026-10. Since then the masking is bullets and
      // the card name sits in its own element (cardFromMethodDetails).
      const cardPattern = /([A-Za-z][A-Za-z ]*?)\s*(?:\*|\u2022){4}\s*(\d{4})/;
      const MAX_CLIMB = 10;

      const dateHeaders = this._findDateHeaders();
      const rows = [];
      const seenContainers = new Set();

      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, VISIBLE_TEXT_FILTER, false);
      let node;
      while ((node = walker.nextNode())) {
        const text = node.textContent || '';
        const regex = new RegExp(orderRefPattern.source, orderRefPattern.flags);
        let match;
        while ((match = regex.exec(text)) !== null) {
          const orderId = match[1];
          if (!AMAZON_ORDER_ID_PATTERN.test(orderId)) continue;

          // Climb to the row: the smallest ancestor containing a dollar amount.
          let container = null;
          let overshoot = null;
          let el = node.parentElement;
          for (let i = 0; i < MAX_CLIMB && el && el !== document.body; i++) {
            const elText = el.textContent || '';
            if ((elText.match(orderLabelPattern) || []).length > 1) {
              overshoot = el;
              break;
            }
            if (moneyPattern.test(elText)) {
              container = el;
              break;
            }
            el = el.parentElement;
          }

          const rowElement = container || node.parentElement;
          if (!rowElement || seenContainers.has(rowElement)) continue;
          seenContainers.add(rowElement);
          if (seenRowElements) {
            if (seenRowElements.has(rowElement)) continue;
            seenRowElements.add(rowElement);
          }

          const rowText = (container ? container.textContent : text) || '';
          const labelledRefund = /Refund/i.test(rowText);
          let amount = null;
          let explicitSign = '';
          if (container) {
            const money = rowText.match(moneyPattern);
            const value = parseFloat(money[2].replace(/,/g, ''));
            explicitSign = money[1] || '';
            if (!isNaN(value)) {
              if (explicitSign === '+') amount = value;
              else if (explicitSign) amount = -value;
              else amount = labelledRefund ? value : -value;
            }
          }
          const kind = (labelledRefund || explicitSign === '+') ? 'refund' : 'charge';

          // Always written "<name> ****<last 4>": finance_toolkit's
          // enrichment/amazon.py recognises a bank card by the asterisks.
          let card = this._cardFromMethodDetails(rowElement);
          if (!card) {
            const cardMatch = rowText.match(cardPattern);
            if (cardMatch) card = `${cardMatch[1].trim()} ****${cardMatch[2]}`;
            else if (/gift\s*card/i.test(rowText)) card = 'Gift Card';
            else if (/points/i.test(rowText)) card = 'Points';
          }

          rows.push({
            orderId,
            kind,
            amount,
            card,
            transactionDate: this._findTransactionDateForElement(rowElement, dateHeaders)
          });

          if (!container && this.logger) {
            this.logger.warn(`⚠️ Ledger: no amount found for Order #${orderId}` +
              (overshoot ? ' (reached another order\'s row first)' : ' (no dollar amount nearby)'));
          }
        }
      }

      if (this.logger) {
        const refunds = rows.filter(r => r.kind === 'refund').length;
        const noAmount = rows.filter(r => r.amount === null).length;
        this.logger.info(`🧾 Ledger: ${rows.length} transaction row(s) on page ` +
          `(${rows.length - refunds} charge, ${refunds} refund${noAmount ? `, ${noAmount} with no amount` : ''})`);
      }

      return rows;
    }

    /**
     * Helper: the card on a 2026-10 row, from its method-details elements.
     * Reading these avoids the text pattern taking the merchant run into the
     * card name ("AMZN Mktp USPrime Visa"). A row with a name but no number
     * (rewards points) gets '' so it never passes for a bank card.
     * @private
     */
    _cardFromMethodDetails(rowElement) {
      const scope = rowElement.closest('[data-testid="transaction-link"]') || rowElement;
      const name = scope.querySelector('[data-testid="method-details-name"]');
      const number = scope.querySelector('[data-testid="method-details-number"]');
      if (!name || !number) return '';
      const last4 = (number.textContent || '').trim();
      return /^\d{4}$/.test(last4) ? `${name.textContent.trim()} ****${last4}` : '';
    }

    /**
     * Helper: Find the page's date headers, sorted by DOM position
     * @private
     */
    _findDateHeaders() {
      const CONST = this.config;
      const dateHeaders = [];
      const datePattern = new RegExp((CONST.DATE_PATTERN || DEFAULT_DATE_PATTERN).source, 'i');
      const dateSelectors = CONST.TRANSACTION_PAGE?.dateHeaders || [
        TRANSACTION_ROW_DATE_SELECTOR,
        '[class*="transaction-date"]',
        '[data-pmts-component-id*="transaction-date"]',
        '[class*="TransactionDate"]'
      ];
      const findAllElements = CONST.findAllElementsWithFallbacks || 
        ((selectors) => Array.from(document.querySelectorAll(selectors.join(', '))));
      
      const selectorsToTry = isTransactionLinkPage() ? [TRANSACTION_ROW_DATE_SELECTOR] : dateSelectors;
      selectorsToTry.forEach(selector => {
        const dateElements = findAllElements([selector]);
        dateElements.forEach(el => {
          const dateText = el.textContent?.trim() || '';
          const match = dateText.match(datePattern);
          if (match) {
            const parsedDate = this.dateUtils ? 
              this.dateUtils.parseDateFromTransaction(match[0]) :
              this._parseDateFromTransaction(match[0]);
            if (parsedDate) {
              dateHeaders.push({
                element: el,
                date: parsedDate.date,
                position: this._getElementPosition(el)
              });
            }
          }
        });
      });
      
      // Sort by DOM position
      dateHeaders.sort((a, b) => a.position - b.position);
      return dateHeaders;
    }

    /**
     * Helper: Parse date from transaction string
     * @private
     */
    _parseDateFromTransaction(dateString) {
      const date = new Date(dateString);
      if (!isNaN(date.getTime())) {
        return {
          year: date.getFullYear(),
          month: date.getMonth() + 1,
          date: date
        };
      }
      return null;
    }

    /**
     * Helper: Get element position in DOM
     * @private
     */
    _getElementPosition(element) {
      if (!element) return Infinity;
      let position = 0;
      const walker = document.createTreeWalker(
        document.body,
        NodeFilter.SHOW_ELEMENT,
        null,
        false
      );
      let node;
      while ((node = walker.nextNode())) {
        if (node === element) {
          return position;
        }
        position++;
      }
      return Infinity;
    }

    /**
     * Helper: Find transaction date for element
     * @private
     */
    _findTransactionDateForElement(element, dateHeaders) {
      if (!dateHeaders || dateHeaders.length === 0) {
        if (this.logger) {
          this.logger.debug(`   No date headers available for date lookup`);
        }
        return null;
      }
      // Since 2026-10 each row is a transaction-link holding its own date.
      // Take that one: the row's container comes before its own date span
      // in document order, so the search below would find the row above.
      const elementNode = element && element.nodeType === Node.ELEMENT_NODE ? element : element?.parentElement;
      const row = elementNode?.closest('[data-testid="transaction-link"]');
      if (row) {
        const own = dateHeaders.find(h => row.contains(h.element));
        if (own) return own.date;
      }

      const elementPosition = this._getElementPosition(element);
      
      // Find the most recent date header that appears before this element
      let foundDate = null;
      for (let i = dateHeaders.length - 1; i >= 0; i--) {
        if (dateHeaders[i].position < elementPosition) {
          foundDate = dateHeaders[i].date;
          if (this.logger) {
            this.logger.debug(`   Found date ${foundDate.toLocaleDateString()} at position ${dateHeaders[i].position} (element at ${elementPosition})`);
          }
          break;
        }
      }
      
      // If no date found before element, use the first date (fallback)
      if (!foundDate && dateHeaders.length > 0) {
        foundDate = dateHeaders[0].date;
        if (this.logger) {
          this.logger.debug(`   Using first date header ${foundDate.toLocaleDateString()} as fallback`);
        }
      }
      
      return foundDate;
    }
  }

  /**
   * Order history page scraper (Strategy pattern implementation)
   * Currently uses same logic as transaction page, but can be extended
   */
  class OrderHistoryPageScraper extends TransactionPageScraper {
    // Can override methods for order history page specific logic
  }

  /**
   * Factory function to get appropriate scraper (Strategy pattern)
   * @param {string} url - Current page URL
   * @returns {BaseScraper} Appropriate scraper instance
   */
  function getScraperForPage(url) {
    if (url.includes('/cpe/yourpayments/transactions')) {
      return new TransactionPageScraper();
    }
    return new OrderHistoryPageScraper();
  }

  // Expose globally
  window.AmazonExporterTransactionPageScraper = TransactionPageScraper;
  window.AmazonExporterOrderHistoryPageScraper = OrderHistoryPageScraper;
  window.AmazonExporterGetScraperForPage = getScraperForPage;

})();
