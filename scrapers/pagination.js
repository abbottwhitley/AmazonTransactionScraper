(function() {
  'use strict';

  const INFINITE_LIST_ROW_SELECTOR = '[data-testid="transaction-link"]';

  /**
   * Pagination handling utilities
   */
  class PaginationHandler {
    constructor() {
      this.config = window.CONFIG || {};
      this.logger = window.AmazonExporterLogger;
    }

    /**
     * Sleep/delay utility function
     * @param {number} ms - Milliseconds to sleep
     * @returns {Promise} Promise that resolves after the delay
     */
    async sleep(ms) {
      return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * True on the transactions page since 2026-10: one growing list of
     * transaction-link rows, with older rows loaded as the list scrolls, in
     * place of pages and a Next Page button. Rows already loaded stay in the
     * page, so each extraction sees every row so far.
     * @returns {boolean}
     */
    isInfiniteList() {
      return document.querySelector(INFINITE_LIST_ROW_SELECTOR) !== null;
    }

    /**
     * Scrolls the infinite list to its end and waits for more rows.
     * The list scrolls inside its own element, not the window, so only that
     * element is scrolled; the page stays where it is. Only if no such
     * element is found is the last row scrolled into view (page and all).
     * @returns {Promise<boolean>} True if more rows arrived, false at the end
     *   of the list or if none arrived in time
     */
    async loadMoreRows() {
      const CONST = this.config;
      const rows = document.querySelectorAll(INFINITE_LIST_ROW_SELECTOR);
      const before = rows.length;
      const lastRow = rows[rows.length - 1];
      const container = this._scrollContainerOf(lastRow);

      if (this.logger) {
        this.logger.info(`🔍 Scrolling the transaction list for more rows (${before} loaded, ` +
          `oldest ${this._rowDate(lastRow)})${container ? '' : ' -- no scrolling list element found, scrolling the page'}...`);
      }
      if (container) {
        container.scrollTop = container.scrollHeight;
      } else {
        lastRow.scrollIntoView({ block: 'end' });
      }

      const timeoutMs = CONST.INFINITE_SCROLL_TIMEOUT_MS || 10000;
      const pollMs = 250;
      for (let waited = 0; waited < timeoutMs; waited += pollMs) {
        await this.sleep(pollMs);
        const now = document.querySelectorAll(INFINITE_LIST_ROW_SELECTOR).length;
        if (now > before) {
          // Let the rest of the batch render before it is read.
          await this.sleep(CONST.INFINITE_SCROLL_DELAY_MS || 1000);
          if (this.logger) {
            const all = document.querySelectorAll(INFINITE_LIST_ROW_SELECTOR);
            this.logger.info(`✅ ${all.length - before} more row(s) loaded, oldest now ${this._rowDate(all[all.length - 1])}`);
          }
          return true;
        }
      }
      if (this.logger) {
        this.logger.info(`🛑 No more rows after ${timeoutMs / 1000}s of waiting -- end of the transaction list`);
      }
      return false;
    }

    /**
     * A row's date text, for the log.
     * @private
     */
    _rowDate(row) {
      return row?.querySelector('[data-testid="text"]')?.textContent?.trim() || 'unknown date';
    }

    /**
     * Nearest ancestor of an element that scrolls vertically.
     * @private
     */
    _scrollContainerOf(element) {
      for (let el = element?.parentElement; el && el !== document.body; el = el.parentElement) {
        const overflowY = getComputedStyle(el).overflowY;
        if ((overflowY === 'auto' || overflowY === 'scroll') && el.scrollHeight > el.clientHeight) {
          return el;
        }
      }
      return null;
    }

    /**
     * Clicks the next page button, or on the infinite list loads more rows
     * @returns {Promise<boolean>} True if next page was clicked, false otherwise
     */
    async clickNextPage() {
      const CONST = this.config;

      if (this.isInfiniteList()) {
        return this.loadMoreRows();
      }
      
      if (this.logger) {
        this.logger.info('🔍 Searching for Next Page button...');
      }
      
      // Standard CSS selectors (no :contains() - that's jQuery only)
      const standardSelectors = [
        'input[name*="NextPage"]',
        'input[name*="nextPage"]',
        'input[name*="next-page"]',
        'input[value*="Next"]',
        'input[value*="next"]',
        '[aria-label*="Next"]',
        '[aria-label*="next"]',
        'a[aria-label*="Next"]',
        'button[aria-label*="Next"]'
      ];
      
      // Try standard selectors first
      for (const selector of standardSelectors) {
        try {
          const elements = Array.from(document.querySelectorAll(selector));
          if (elements.length > 0) {
            if (this.logger) {
              this.logger.info(`✅ Found ${elements.length} element(s) with selector: ${selector}`);
            }
            for (const btn of elements) {
              // For input elements found by name selector, trust the selector and click immediately
              // For other elements, check text content
              const isInputByName = selector.includes('input[name');
              const text = (btn.textContent || btn.value || btn.getAttribute('aria-label') || '').toLowerCase();
              const hasNextText = text.includes('next') && !text.includes('previous');
              
              // If found by name selector (like input[name*="NextPage"]), trust it's the right button
              // Otherwise, verify it has "next" in the text
              if (isInputByName || hasNextText) {
                // Check if button is disabled
                if (btn.disabled || btn.getAttribute('aria-disabled') === 'true') {
                  if (this.logger) {
                    this.logger.warn(`⚠️ Next Page button found but is disabled`);
                  }
                  continue;
                }
                
                const buttonText = text || btn.name || btn.id || selector;
                if (this.logger) {
                  this.logger.info(`✅ Clicking Next Page button (found by selector): ${buttonText}`);
                }
                
                btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
                await this.sleep(CONST.SCROLL_DELAY_MS || 500);
                btn.click();
                await this.sleep(CONST.PAGE_LOAD_DELAY_MS || 2000);
                return true;
              }
            }
          }
        } catch (e) {
          // Invalid selector, continue
          if (this.logger) {
            this.logger.debug(`Selector ${selector} failed: ${e.message}`);
          }
        }
      }
      
      // Fallback: Search all buttons/links/inputs by text content
      if (this.logger) {
        this.logger.info('🔍 Trying fallback: searching all interactive elements by text...');
      }
      
      const allInteractiveElements = Array.from(document.querySelectorAll('input, button, a, [role="button"]'));
      const nextButton = allInteractiveElements.find(btn => {
        const text = (btn.textContent || btn.value || btn.getAttribute('aria-label') || btn.title || '').toLowerCase();
        const hasNext = text.includes('next') && !text.includes('previous');
        const isVisible = btn.offsetParent !== null; // Check if element is visible
        return hasNext && isVisible;
      });

      if (nextButton) {
        // Check if button is disabled
        if (nextButton.disabled || nextButton.getAttribute('aria-disabled') === 'true') {
          if (this.logger) {
            this.logger.warn(`⚠️ Next Page button found but is disabled`);
          }
          return false;
        }

        const buttonText = (nextButton.textContent || nextButton.value || nextButton.getAttribute('aria-label') || '').trim();
        if (this.logger) {
          this.logger.info(`✅ Found Next Page button by text search: "${buttonText}"`);
        }

        nextButton.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await this.sleep(CONST.SCROLL_DELAY_MS || 500);
        nextButton.click();
        await this.sleep(CONST.PAGE_LOAD_DELAY_MS || 2000);
        return true;
      }

      if (this.logger) {
        this.logger.warn(`❌ Could not find Next Page button. Searched ${allInteractiveElements.length} interactive elements.`);
        // Log some sample button texts for debugging
        const sampleButtons = allInteractiveElements.slice(0, 10).map(btn => {
          const text = (btn.textContent || btn.value || btn.getAttribute('aria-label') || '').trim();
          return text ? `"${text.substring(0, 50)}"` : '(no text)';
        });
        this.logger.info(`   Sample button texts found: ${sampleButtons.join(', ')}`);
      }

      return false;
    }

    /**
     * Checks if there's a next page available
     * @returns {boolean} True if next page button exists and is enabled
     */
    hasNextPage() {
      const CONST = this.config;
      const buttonSelectors = CONST.COMMON?.buttons || ['input[type="submit"]', 'button', 'a'];
      const findAllElements = CONST.findAllElementsWithFallbacks || 
        ((selectors) => Array.from(document.querySelectorAll(selectors.join(', '))));
      const allButtons = findAllElements(buttonSelectors);
      
      const nextButton = allButtons.find(btn => {
        const text = btn.textContent || btn.value || btn.getAttribute('aria-label') || '';
        return text.toLowerCase().includes('next page');
      });

      return nextButton && 
             !nextButton.disabled && 
             nextButton.getAttribute('aria-disabled') !== 'true';
    }
  }

  // Expose globally
  window.AmazonExporterPagination = PaginationHandler;

})();
