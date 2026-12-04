# Amazon Transaction Exporter Chrome Extension

A Chrome extension that scrapes Amazon transaction pages and exports detailed order information to CSV. The extension extracts order links from the transactions page, navigates to each order detail page, and collects comprehensive order data.

**Want this to run without clicking through it yourself?** See
[`automation/README.md`](automation/README.md) -- a Playwright script that
drives this same extension, unmodified, inside a real browser.

## Installation

1. Download or clone this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked"
5. Select the extension directory

## Usage

### Getting Started

1. Navigate to your Amazon Transactions page:
   - Go to Amazon.com and log in
   - Navigate to: https://www.amazon.com/cpe/yourpayments/transactions
   - The extension works on the Transactions page (not the standard Orders page)
2. You should see an "Export Transactions" button at the top of the page
3. Click the button to open the export modal

### Export Options

The extension provides three export modes:

1. **Current Month** (Default)
   - Exports all transactions from the current month
   - Automatically navigates through multiple pages to collect all orders
   - Uses quick month/year selectors for convenience

2. **Current Page Only**
   - Exports only the transactions visible on the current page
   - Faster option if you only need a subset of orders

3. **Custom Date Range**
   - Select a specific start and end date
   - Supports quick month/year selection or custom date inputs
   - Automatically navigates to the date range and collects all matching orders

### CSV Format Selection

The export modal includes a CSV format selector:

- **Simplifi Format** (Default): Optimized for budgeting apps like Simplifi
  - Simplified columns: Date, Payee, Amount, Category, Tags, Notes, Check_No
  - Amounts are negative (purchases)
  - Payee is always "Amazon"
  - Category is always "Shopping"
  
- **Detailed Format**: Comprehensive format with all order details
  - Includes all available fields: Order Number, Transaction Date, Order Placed Date, Order Total, Refund Amount, Items, Payment Method, Status, Order URL
  - Useful for detailed analysis or custom processing

Your format preference is saved and will be remembered for future exports.

### Export Process

When you click "Export":
1. The extension extracts all order links from the transactions page(s)
2. Filters orders by the selected date range (using transaction grouping dates)
3. Navigates to each order detail page and extracts comprehensive data
4. Generates a CSV file with all order details
5. Downloads the CSV file automatically

**Note:** The export process may take several minutes depending on the number of orders, as it fetches data from each individual order detail page.

## CSV Export Format

The extension supports two CSV export formats, which can be selected in the export modal:

### 1. Simplifi Format (Default)

Optimized for importing into Simplifi and other budgeting apps. Includes the following columns:

- **Date**: Transaction date in MM/DD/YYYY format (used for filtering)
- **Payee**: Always "Amazon"
- **Amount**: Order total as a negative number (purchases are negative in budgeting apps)
- **Category**: Always "Shopping"
- **Tags**: Blank (for manual tagging in your budgeting app)
- **Notes**: Items list (semicolon-separated) + Order URL (separated by ` | `)
- **Check_No**: Blank

**Example:**
```csv
Date,Payee,Amount,Category,Tags,Notes,Check_No
11/21/2025,Amazon,-123.45,Shopping,,"Item 1; Item 2 | https://amazon.com/...",
```

### 2. Detailed Format

Comprehensive format with all available order information. **One row per card transaction**, not per order: an order charged in two shipments is two rows, and a return is a further row. The order-level columns (totals, items, status) repeat on each row of the same order. Includes the following columns:

- **Order Number**: Amazon order ID (e.g., "113-1234567-1234567")
- **Transaction Date**: Date from the transactions page grouping (used for filtering)
- **Transaction Amount**: This transaction's own signed amount, as the card shows it: negative for a charge, positive for a refund (e.g., "-15.70", "21.00")
- **Transaction Type**: `charge` or `refund`
- **Card**: The card the transaction hit (e.g., "Visa ****5678"), or "Gift Card" / "Points" for a row paid from (or refunded to) a gift-card balance or rewards points, which never reaches a bank
- **Order Placed Date**: Date when the order was placed (from order details page)
- **Grand Total**: Grand total amount from the order details page (before refunds)
- **Order Total**: Net amount after refunds (grand total - refund amount)
- **Refund Amount**: Refund amount if applicable (empty if no refund)
- **Items**: Semicolon-separated list of product names. Since 2.4.0 a product whose title contains a word from the order summary ("Total", "Tax", "Shipping") is exported like any other; before that it was dropped, and an order of only such items exported with no items
- **Item Prices**: Semicolon-separated prices, parallel to Items (blank where a price wasn't found)
- **Item ASINs**: Semicolon-separated Amazon product IDs (ASINs), parallel to Items (blank where an item had no product link). Added in 2.3.0; a title can change, the ASIN doesn't
- **Payment Method**: Payment method used (e.g., "Prime Visa ending in 5678")
- **Status**: Order status (e.g., "Delivered", "Shipped")
- **Order URL**: Direct link to the order detail page

Transaction Amount, Transaction Type and Card are blank on a row whose transaction couldn't be read from the page; the export then falls back to one row for that order. After each export the console prints a `🧾 Ledger accounting` table listing every exported row, so a missing amount is visible rather than silent.

Amazon redesigned the transactions page in October 2026: one link per transaction carrying its own short date ("Oct 22, 2026"), with no date headers and no order URL in the link, and no Next Page button -- older transactions load as the list scrolls. 2.5.0 reads that page, scrolling the list itself until it reaches a transaction older than the start date (or the list ends; it waits up to 10 seconds for more rows each time). Since 2.6.0 only the list scrolls, not the whole page, and the console logs the oldest transaction loaded after each scroll. Since 2.7.0 the selectors for the earlier page are not tried on the new one, so the console no longer fills with "No elements found with any selector" warnings. Before 2.5.0 the export stopped with "Could not find transactions for the selected date range".

To check the row extraction without touching Amazon: `node tests/transactionsPage2026-10.test.mjs` (the page since October 2026) and `node tests/ledgerRows.test.mjs` (the earlier page), run against the fixtures in `tests/fixtures/` in headless Chromium; needs `npm install` in `automation/`.

**Note:** Categories are automatically assigned based on item names using keyword matching. Items that don't match specific categories default to "Shopping". Categories can be customized by editing `data/categoryRules.js`.

**Note:** 
- Your CSV format preference is saved and will be remembered for future exports.
- CSV files are automatically named using the date range of the export (e.g., `amazon_orders_detailed_2024-01-01_to_2024-01-31.csv`). For current page exports, today's date is used. For current month exports, the date range spans from the start of the month to today.
- If you're logged in, the filename also includes the account's first name from the nav bar greeting (e.g., `amazon_orders_julian_detailed_2024-01-01_to_2024-01-31.csv`) -- useful for telling exports from different household members' accounts apart. Omitted if the greeting can't be found (never guessed).

### Date Filtering

The extension filters orders by the **Transaction Date** (the grouping date shown on the transactions page), not the "Order Placed" date. This ensures the filtering matches what you see on the transactions page. In the Detailed format, both dates are included in the CSV for reference.

## Configuration

### Test Mode

The extension includes a test/debugging mode that can be enabled by editing `content.js`:

```javascript
const CONFIG = {
  TEST_MODE: true,              // Set to false for production
  TEST_MODE_MAX_ORDERS: 20,     // Limit number of orders in test mode
  TEST_MODE_DELAY_MS: 1000,     // Delay between requests in test mode (ms)
  PRODUCTION_DELAY_MS: 1000     // Delay between requests in production (ms)
};
```

**Test Mode Features:**
- Processes only the first N orders (configurable)
- Adds a "🧪 TEST MODE" indicator to the button
- Prefixes exported CSV filename with "TEST_"
- Useful for testing without processing hundreds of orders

## Features

- ✅ **Comprehensive Data Extraction**: Extracts detailed information from individual order detail pages
- ✅ **Smart Date Filtering**: Filter by transaction date with flexible date range options
- ✅ **Automatic Pagination**: Automatically navigates through multiple pages to collect all orders
- ✅ **Net Total Calculation**: Calculates order totals after refunds
- ✅ **Robust Error Handling**: Advanced error handling with retry logic, circuit breaker pattern, and structured error results
- ✅ **Progress Indicators**: Shows progress during export (current order X of Y)
- ✅ **Clean CSV Export**: Properly formatted CSV with escaping for special characters
- ✅ **Test Mode**: Built-in testing mode for development and debugging

## Supported Pages

The extension currently works on:
- `https://*.amazon.com/*/cpe/yourpayments/transactions*` (Primary - Transactions page)

Also on `https://www.samsclub.com/*`, where it acts only on Purchase
History (`/orders`) and receipt pages, and only when you click its button.

It also loads on (but may not fully function):
- `https://*.amazon.com/*/gp/css/order-history*`
- `https://*.amazon.com/*/your-orders*`
- `https://*.amazon.com/your-orders*`

## Permissions

- `activeTab`: To access the current Amazon page
- `downloads`: To download the CSV file
- `storage`: To persist user preferences (date filter settings and CSV format preference), and a Sam's Club run in progress
- `host_permissions`: Amazon.com, for fetching order detail pages; samsclub.com, for the Sam's Club export (since 2.12.0; before that it was an option turned on by hand)
- `scripting`: To remove the Sam's Club script registration left by versions before 2.12.0

## Sam's Club receipts (since 2.8.0)

Exports the receipts on Sam's Club's Purchase History page, one CSV row per
item line, for financeAgent to split a warehouse run by category.

**On by default** since 2.12.0: nothing to turn on. Updating from an
earlier version, Chrome may ask you to allow samsclub.com before it turns
the extension back on.

**A run.**

1. Sign in on samsclub.com and open **Purchase History** (its first page).
2. In the **Sam's Club export** panel (bottom right), pick the dates and
   click **Export receipts**.
3. The run clicks the first receipt's **View details**, reads the receipt,
   goes back to Purchase History and opens the next, at least 3 seconds
   apart, at most 60 per run. Purchase History shows ten receipts a page:
   when a page's receipts are read and the start date is not reached yet,
   the run clicks the page's **Next page** button (since 2.13.0) and goes
   on. It ends at the first receipt older than the start date or after the
   last page, and downloads
   `sams-club-receipts-<first name>-YYYY-MM-DD.csv` at the end, named for
   the member signed in (the header's "Hi, <name>"), so two household
   members' exports are told apart; without a name it is
   `sams-club-receipts-YYYY-MM-DD.csv`. **Stop** ends the run at any point
   and downloads what was read.

Purchase History has no links to its receipts: each card has a **View
details** button (`data-automation-id="view-order-details-link-<receipt
number>"`), and a receipt's address needs a `groupId` the list does not show.
So the run opens each receipt with its own button rather than by address.
Paging is the same: the only way to page 2 is the **Next page** button
(`data-automation-id="next-pages-button"` in `<nav aria-label="Pagination">`).
Coming back from a receipt can land on page 1 again, so the run clicks
**Next page** until the receipt it wants is listed.

The receipt pages are filled in by Sam's Club's own scripts after they load,
so each one is read in the tab, as you would see it; nothing is fetched in the
background and no Sam's Club API is called.

**It stops at once, keeps what it has, and never retries** when a page shows a
bot or human check, the site sends the tab to sign-in, a receipt (or its
button on Purchase History) does not appear within 20 seconds, or the tab goes
anywhere else. Do not work around
such a stop: wait, and export by hand if it happens again.

**The CSV.** Header:
`Receipt ID,Date,Channel,Club,Payments,Subtotal,Savings,Tax,Total,Item Number,Item Name,Quantity,Line Price,Receipt URL`.
One row per item line, the receipt's columns repeated on each. `Channel` is
`club` (an in-club, Scan & Go or checkout-lane receipt) or `online`. Money is a
plain positive decimal. `Payments` lists each payment as `<last four>=<amount>`
joined by `|`. `Line Price` is the line's total after instant savings, so the
line prices plus `Tax` make `Total`; `Subtotal` is before savings. A receipt
with no items is one row with the item columns blank. financeAgent reads this
layout (`enrichment/samsclub.py`); change both together.

Code: `scrapers/samsClub/receiptPage.js` (reads a page; pure),
`scrapers/samsClub/run.js` (the run and its panel), `data/samsClubCsv.js`,
`background.js` (removes a pre-2.12.0 registration). Test: `node tests/samsClubReceipt.test.mjs`.

## File Structure

```
AmazonTransactionScraper/
├── manifest.json              # Extension manifest file (required at root)
├── content.js                 # Main orchestrator (initialization and coordination)
├── styles.css                 # Button and modal styling
├── README.md                  # This file
├── IMPROVEMENTS.md            # Architecture and refactoring recommendations
├── core/                      # Core infrastructure modules
│   ├── logger.js              # Structured logging utility
│   ├── constants.js           # Centralized selectors, patterns, and constants
│   ├── config.js             # Configuration and constants (combines CONFIG + constants)
│   ├── state.js               # State management (AppState with event system and Chrome storage)
│   └── errorHandling.js       # Error handling utilities (Result pattern, retry, circuit breaker)
├── ui/                        # UI modules
│   ├── button.js              # Button creation & event handling
│   ├── modal.js               # Export modal UI & interactions
│   └── progress.js            # Progress indicators & status updates
├── scrapers/                  # Scraper modules (Strategy pattern)
│   ├── transactionPage.js     # Extract order links from transactions page
│   ├── orderDetailPage.js     # Fetch & parse individual order pages (Repository pattern)
│   └── pagination.js          # Handle pagination & navigation
├── filters/                   # Filter modules
│   ├── dateFilter.js          # Date range filtering logic
│   └── dateUtils.js           # Date parsing, normalization, comparison utilities
├── data/                      # Data modules
│   ├── csvExporter.js         # CSV conversion & download
│   ├── orderModel.js          # Order data structure definitions
│   └── categoryRules.js       # Category classification rules and utilities
└── tests/                     # Test framework and test suites
    ├── testFramework.js       # Simple test framework
    ├── dateFilterTests.js     # Date filter unit tests
    ├── utilityTests.js        # Utility function tests
    ├── errorHandlingTests.js  # Error handling tests
    └── runAllTests.js         # Test runner
```

## Development

### Making Changes

1. Make changes to the source files
2. Go to `chrome://extensions/`
3. Click the refresh icon on the extension card
4. Reload the Amazon transactions page to see changes

### Debugging

- Open Chrome DevTools (F12) to see console logs
- The extension logs detailed information about:
  - Order link extraction
  - Date filtering decisions
  - Order detail fetching progress
  - Any errors encountered
- Use Test Mode to limit processing during development

### Testing

The extension includes a test framework for validating functionality. Tests run in the browser console on any Amazon page where the extension is active.

#### Running Tests

**Method 1: Browser Console (Recommended)**

1. Navigate to any Amazon page where the extension is active (e.g., `https://www.amazon.com/cpe/yourpayments/transactions`)
2. Open Chrome DevTools (F12 or Right-click → Inspect)
3. Go to the **Console** tab
4. Run one of the following commands:

```javascript
// Run all test suites
await runAllTests();

// Run specific test suites
await runDateFilterTests();
await runErrorHandlingTests();
await runUtilityTests();
```

**Method 2: Auto-run on Page Load**

1. Add `?runTests=true` to the URL (e.g., `https://www.amazon.com/cpe/yourpayments/transactions?runTests=true`)
2. Tests will automatically run when the page loads (only if `TEST_MODE` is enabled in `core/config.js`)

#### Test Framework Features

- **Simple assertion methods:**
  - `assert(condition, message)` - Assert a condition is true
  - `assertEquals(actual, expected, message)` - Assert two values are equal
  - `assertTrue(value, message)` - Assert a value is truthy
  - `assertFalse(value, message)` - Assert a value is falsy
- **Async test support** - Tests can be async functions
- **Detailed results** - Test results show passed/failed counts and error messages
- **Grouped output** - Tests are grouped by suite in the console

#### Available Test Suites

- **Date Filter Tests** (`runDateFilterTests()`) - Tests date normalization and filtering logic
- **Error Handling Tests** (`runErrorHandlingTests()`) - Tests Result pattern, retry logic, and circuit breaker
  - **Note:** The circuit breaker test intentionally triggers failures, so you may see error messages in the console. This is expected behavior.
- **Utility Tests** (`runUtilityTests()`) - Placeholder for utility function tests

#### Troubleshooting Test Errors

**"Could not establish connection" errors:**
- These errors are typically from other Chrome extensions, not this extension
- To identify the source, check the stack trace in the error message
- You can disable other extensions temporarily to isolate the issue

**Circuit breaker errors during tests:**
- The error handling tests intentionally trigger failures to verify the circuit breaker pattern works correctly
- Seeing `[ERROR] Circuit breaker OPENED after 2 failures` is expected and indicates the test is working

## Troubleshooting

### Button doesn't appear
- Verify you're on the Transactions page: `https://www.amazon.com/cpe/yourpayments/transactions`
- Check browser console (F12) for errors
- Make sure the extension is enabled in `chrome://extensions/`

### Export returns "No orders found"
- If using date filtering, verify the date range includes transactions
- Try "Current Page Only" mode to test if the extension can extract orders
- Check console logs to see if order links are being extracted

### Extension stops working
- Amazon frequently updates their page structure
- Check console for selector errors
- You may need to update selectors in `content.js` to match Amazon's current HTML structure
- See `IMPROVEMENTS.md` for recommendations on making selectors more robust

### Export takes too long
- The extension fetches each order detail page individually (by design for accuracy)
- Use Test Mode to limit the number of orders processed
- Consider using "Current Page Only" for smaller exports
- Check `CONFIG.PRODUCTION_DELAY_MS` - reducing delay speeds up exports but may trigger rate limiting

### Date filtering not working correctly
- Ensure you're using the Transactions page (not Orders page)
- Check console logs - the extension logs date extraction and filtering decisions
- Transaction dates are extracted from the page grouping headers
- If dates aren't being extracted, the extension will warn in the console

## Limitations

- **Rate Limiting**: The extension includes delays between requests to avoid triggering Amazon's rate limiting. Processing hundreds of orders may take 10+ minutes.
- **Amazon Page Changes**: Amazon frequently updates their page structure. The extension may need updates if selectors break.
- **Browser Compatibility**: Designed for Chrome/Chromium browsers. Other browsers not tested.
- **Single Account**: Only exports data from the currently logged-in Amazon account.

## Architecture

The extension follows a modular architecture with separation of concerns and design patterns:

### Design Patterns Implemented

- **Strategy Pattern**: Pluggable scrapers for different page types (`TransactionPageScraper`, `OrderHistoryPageScraper`)
- **Repository Pattern**: Abstracted data access layer (`OrderRepository`) for fetching order details
- **State Management**: Centralized state with event system (`AppState`) and Chrome storage persistence
- **Pipeline Pattern**: Export process broken into discrete, chainable operations
- **Error Handling**: Result pattern, exponential backoff retry logic, and circuit breaker for resilience

### Module Organization

- **UI Modules**: Button, modal, and progress indicator handling
- **Scraper Modules**: Page-specific scraping logic with Strategy pattern
- **Filter Modules**: Date filtering and utility functions
- **Data Modules**: CSV export and order data models
- **Core Modules**: Logging, configuration, state management, error handling
- **Testing**: Built-in test framework for validation

## Future Improvements

See `IMPROVEMENTS.md` for detailed architectural recommendations and potential enhancements including:
- Further modularization (UI, scrapers, data modules)
- Parallel request processing
- Caching and performance optimizations
- TypeScript migration

