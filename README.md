# CleanCar Site Financial Dashboard (Progressive Web App)

**Live app: https://giabruno22.github.io/cleancar-dashboard/**

A browser-only financial statement analysis dashboard for CleanCar site workbooks.
Open a site workbook (.xlsx) and the app builds:

- **Cost of capital**: CAPM cost of equity, pure-play comparables unlevered and relevered with Hamada, cost of debt by yield to maturity, target capital-structure weights and WACC, for CleanCar (private) and for each public comparable.
- **Forecast**: pro forma income statement, balance sheet and cash flow statement (1 to 5 years) with an **external funds needed (EFN)** plug, plus free cash flow.
- **Short-term asset management**: DSO, DIO, DPO and the cash conversion cycle, dollar gaps against a benchmark, and a credit-policy change analysis.
- **Recommendations** with dollar impacts that update as the sliders move.
- **Historical statements and ratios**, and a **Data checks** tab that ties the app's totals to the workbook.

Every key assumption is a slider. "Reset to actuals" restores the values computed from the workbook.

## Data privacy

- The workbook is read with the browser's file reader and unzipped in memory by `js/xlsx-reader.js` (no third-party libraries).
- Nothing is uploaded, stored or sent to an AI service. The page's Content-Security-Policy (`connect-src 'self'`) blocks connections to any other server, and the app has no analytics.
- The service worker caches only the app's own files, never workbook data.
- **Do not commit client workbooks to this repository.** `.gitignore` excludes `*.xlsx`.

## Run locally

Any static web server works. From this folder:

```bash
python3 -m http.server 8000
# open http://localhost:8000 and choose "Open workbook"
```

(Opening `index.html` straight from disk will not work because browsers block ES modules on `file://`.)

## Host it (public web address)

The app is plain static files, so any static host works.

**GitHub Pages:** push this folder to a public GitHub repository, then go to Settings > Pages, choose "Deploy from a branch", branch `main`, folder `/ (root)`. The site appears at `https://<user>.github.io/<repo>/`.

**Netlify / Cloudflare Pages:** drag this folder onto the deploy page, or connect the repository with no build command and publish directory `/`.

Hosting must be HTTPS for the app to install as a PWA (GitHub Pages and Netlify are).

## Install on a phone or laptop

Open the hosted address in Chrome or Edge and click **Install app** (or the install icon in the address bar). On iPhone, use Safari > Share > Add to Home Screen. After the first visit the app works offline.

## Workbook layout the app expects

The app rebuilds the statements from the ledger tabs, so it does not depend on Excel having recalculated the formulas. It finds tabs and columns by name, so next year's workbook in the same layout works without changes.

| Tab | What is read |
|---|---|
| `Data_PL` (hidden) | Header row with `Account`, `Account name`, `Site PY …`, `Site CY …`, `Allocated PY`, `Allocated CY`, `Treatment`. Lines whose Treatment is not "Included" (intercompany and PEO eliminations) are skipped. Period labels (e.g. `Oct25-Sep26`) come from the headers. |
| `Data_BS` (hidden) | Header row with `Account`, `Balance sheet line`, two `Site <date>` columns and two `Overhead pool <date>` columns. Site balance = site + pool × allocation share. |
| `Allocation Support` | `Site fixed assets - …` rows and `Total fixed assets …` row give the balance sheet allocation share for each date. |
| `Car Counts & Passes` | Header row with `Month`, `Fiscal year` (PY/CY), `Site car count`, `Company car count`, `Site unlimited passes`, `Company unlimited passes`. |
| `Income Statement`, `Balance Sheet` | Used only to cross-check Net income, Total income and Total assets on the Data checks tab. |

GL accounts are grouped by number: 41–45 revenue, 51 labor, 55/18 chemicals and supplies, 60 site operating expenses, 65 and 812 G&A (including allocated overhead), 70 other income, 803 interest, 806 income tax, names containing "depreciation" go to depreciation, everything else to other expense.

## Model notes

- Revenue growth = (1 + car volume growth) × (1 + revenue per car growth) − 1.
- Costs are forecast as % of revenue; depreciation as % of beginning net PP&E; capital spending as % of revenue (default = depreciation, i.e. a flat asset base).
- Working capital follows DSO (on revenue), DIO and DPO (on cost of sales: labor, chemicals and supplies) and % of revenue for cash, prepaids, credit cards, accruals and deferred revenue.
- Existing debt and lease liabilities are held flat; **EFN** is the plug that makes assets = liabilities + equity. Interest is charged on beginning-of-year debt including earlier EFN, which avoids a circular reference.
- The income tax rate in the forecast defaults to 0% because the site entities are pass-through LLCs. A separate marginal tax rate (25%) is used for the interest tax shield and Hamada.
- Free cash flow = EBIT × (1 − t) + depreciation − capital spending − increase in net working capital.
- The actual-year cash flow statement is derived from the two year-end balance sheets; the workbook's home-office funding plug and changes in the allocation share appear in financing.

## Market inputs (defaults; verify before presenting)

| Input | Value | Source |
|---|---|---|
| Risk-free rate | 5.08% | 10-year U.S. Treasury par yield, 3 Dec 2026, U.S. Department of the Treasury |
| Market risk premium | 4.62% | Damodaran implied ERP for the S&P 500, 1 Dec 2026 |
| Mister Car Wash (MCW) | β 1.29, debt $1,750m, equity $2,340m, tax 26.8% | stockanalysis.com, last trade before the May 2026 take-private |
| Driven Brands (DRVN) | β 0.96, debt $2,220m, equity $1,940m, tax 25% (assumed) | stockanalysis.com, Oct 2026 |
| Benchmark DSO / DIO / DPO | 0.3 / 7.2 / 37.7 days | Mister Car Wash FY2024 balance sheet and cost of revenue |

All of them can be changed in the app.

## Files

```
index.html               page shell and Content-Security-Policy
css/styles.css           styles (including print layout)
js/xlsx-reader.js        dependency-free .xlsx reader (zip + XML), in-browser
js/parse.js              finds tabs/columns, classifies accounts, rebuilds statements, cross-checks
js/model.js              WACC, forecast with EFN, cash flow, working capital, recommendations
js/app.js                user interface, sliders, tables and charts
sw.js                    service worker (offline app shell)
manifest.webmanifest     PWA manifest
icons/                   app icons
test/model-check.mjs     Node test: totals tie, balance sheet balances, cash flow ties
test/inspect.mjs         Node helper that prints the parsed workbook
test/make-next-year.py   builds a simulated next-year workbook for testing
```

Run the tests with Node 18 or later:

```bash
node test/model-check.mjs "path/to/site-workbook.xlsx"

# next-year layout test
python3 test/make-next-year.py "path/to/site-workbook.xlsx" next-year-sim.xlsx
node test/model-check.mjs next-year-sim.xlsx
```
