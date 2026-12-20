# Data sources

## Sources by asset type

| Asset | Examples | Daily source | Live source ("Update prices", on demand) | Backfill source |
|---|---|---|---|---|
| UCITS ETFs on EU exchanges | Xetra, LSE, Euronext listings | Yahoo chart API (EODHD if it gets blocked) | Yahoo: today's bar, ~15 min delayed | Yahoo (full daily history, one request per ETF) |
| Polish treasury bonds on GPW / Catalyst | DS, PS, WZ, IZ series | GPW archive: daily XLS with all treasury bonds | BiznesRadar quote page (last trade, 15 min delayed) | GPW archive: full history per bond (1 request each) |
| Polish corporate bonds on Catalyst | fixed and floating coupons | BiznesRadar: history page + today's quote | BiznesRadar quote page (last trade, 15 min delayed) | BiznesRadar: full history per bond (~16 pages) |
| Polish retail treasury bonds (not traded) | EDO, COI, ROD, ROR … | Calculated from terms + CPI | – | Calculated; checked against obligacjeskarbowe.pl interest tables |
| Foreign government bonds at IBKR | Bunds, OATs, US T-bills (zero-coupon) | Composite venue `FOREIGN-MIX` (below): per day Börse Frankfurt's close (EUR bonds), else onvista's Stuttgart close (stored history, to 2026-12-03), else IBKR's mark price via Flex (also the US T-bills); calculated for matured bonds | Börse Frankfurt: last price | IBKR's marks (a year at most); onvista's Stuttgart closes already stored (Bund from 2020-05, OAT from 2021-04); calculated paths computed once on import |
| Manually valued assets | e.g. real-estate projects | Entered by you: its settings (the cog in its chart panel: Values) | – | `imports/prices/` |
| Cash | savings accounts, broker cash | From transactions | – | IBKR activity statements (CSV); the sheet import for the other accounts |

## Where transactions come from

Transactions are the only data the app can't fetch or rebuild (data-storage.md). Three sources, by account:

| Source | Accounts | Since | How |
|---|---|---|---|
| **The app** ("Add transaction" form, ui.md) | all | 2026-10-13 | Entered by you; `source: "app"`. **The app is now the record**: new transactions go here, not into the spreadsheet. |
| **The reference spreadsheet** ("Transakcje" tab) | all but IBKR | history up to 2026-10-13 | Converted once by `scripts/sheet-to-transactions.ts` (removed 2026-10-29; in git history). Not re-imported any more: its newer rows would duplicate what's entered in the app. |
| **IBKR activity statements** (CSV) | IBKR | whole history | Converted by `scripts/ibkr-statements-to-transactions.ts`; replaced the sheet's IBKR rows on 2026-10-13 (below). |

### IBKR activity statements – IBKR transactions (used, 2026-10-13)
- **Source:** Client Portal → Performance & Reports → Statements → Activity, a period of at most a year, format CSV. A file is a stack of sections (`Deposits & Withdrawals`, `Trades`, `Interest`, `Withholding Tax`, `Corporate Actions`, `Financial Instrument Information` …), each with its own header row. The files carry your name and account number: keep them out of the repo.
- **Why not the sheet:** the sheet booked IBKR in PLN and rounded the conversions to the grosz; it also missed some commissions, the accrued interest paid with a purchase, a coupon (booked as part of a sale) and the broker interest, and carried a wrong ISIN for one T-bill. Rebuilt from the statements, the cash per currency equals each statement's ending cash to the cent and the cost basis of every position equals IBKR's; the total barely moved, the profit shifted between realised gain, income and fees.
- **Booked as** (`core/transactions/ibkrStatement.ts`): deposits on the day IBKR credited them; forex trades netted per day and currency pair into one `EXCHANGE` (IBKR's automatic conversions buy and sell within a minute), their commissions (charged in EUR) as one `FEE` a day; bond and bill trades per 1000 nominal at the clean price, the commission as the fee; accrued interest paid with a purchase added to its cost; coupons, broker interest, withholding tax; maturities as `REDEMPTION` at 100 on the report date. Overlapping statements are merged (a row counts once).
- **Not in the statements:** interest accrued but not paid yet ("Interest Accruals"); it becomes a transaction when IBKR posts it.
- **Repeat** (to check the app against IBKR, or to rebuild the account): download every statement since the account was opened, run the script, compare its "cash at the end" with the last statement's Cash Report; to replace the stored history, back up and delete the account's imported transactions (keep the `source: "app"` ones the statements don't cover yet), then import the file.

## Source details

### Yahoo Finance chart API – ETFs (verified 2026-10-12)
- **Endpoint:** `query2.finance.yahoo.com/v8/finance/chart/<symbol>?period1=<unix>&period2=<unix>&interval=1d`, no key; the same one the reference sheet falls back to. Give `period1/period2`: `range=max` thins the series to monthly points. Client: `jobs/lib/yahoo.ts`.
- **Symbols:** the sheet's `EXCHANGE:CODE` → Yahoo suffix (`AMS` → `.AS`, `FRA`/`ETR` → `.DE` (Xetra), `LON` → `.L`, `WSE` → `.WA`).
- **Checked:** all 10 ETFs in the sheet (5 Amsterdam, 5 Xetra, all EUR) from AWS Lambda (`dev`, eu-west-1): full daily history (back to 2008–2021), ~0.1 s per request, 50 requests back to back without a 429. Closes match the sheet's trade prices within the day's range.
- **Watch out:** history is **split-adjusted** (SPXS, split 100:1 in 2026: 1093.04 in the sheet vs 10.91 on Yahoo), so un-adjust with the split events (`events=split`) or adjust the quantities; London listings come in pence (`GBp`, converted). Unofficial and unlicensed beyond personal use: the daily job reports a failure like the other jobs, and EODHD (below) is the paid fallback with the same shape of data.

### EODHD – ETFs (fallback)
- **Data:** EOD OHLCV (raw `close` and `adjusted_close`; we keep raw), splits, dividends, delayed live quotes (multiple tickers per request; each ticker counts as one call).
- **Tickers:** `<TICKER>.<EXCHANGE>`, e.g. `<TICKER>.XETRA`, `<TICKER>.LSE`. Map from ISIN once (EODHD search API or OpenFIGI).
- **Plan:** EOD plan ≈ $19.99/mo. The free plan (20 calls/day) is not enough once live quotes are polled (~10 tickers × ~35 polls/day).
- **Licence:** personal/internal use.

### GPW archive – treasury bonds on the exchange
- **URL:** `https://www.gpw.pl/archiwum-notowan?fetch=1&type=13&instrument=<CODE>&date=&show_x=Pokaż+wyniki`. Per instrument it returns one XLS with the **full daily history** since listing (verified 2026-10-10 in `poc/gpw-history`). With `instrument=` empty and `date=dd-mm-yyyy` it returns **one XLS for that day with all treasury bonds** (same columns). There's no "last N" or range option.
- **Data:** ISIN, OHLC (clean, % of nominal), change, volume, number of trades, turnover (thousand PLN), "Cena nominalna".
- **Indices** (`type=1`, used for the WIG benchmark since 2026-10-23): every GPW index, by name (`instrument=WIG`): WIG since 1991-04-16, WIG20TR, mWIG40TR, sWIG80TR since 2017. Same columns; volume 0.
- **"Cena nominalna" is unreliable for IZ bonds:** since 2025-09-29 it's mostly 1000 instead of the indexed nominal. It's rounded to whole PLN and taken at the **settlement date (T+2 business days)**, not the session date. Compute the IZ indexed nominal instead (see below); use GPW's column only as a sanity check.

### IZ bonds – indexed nominal and accrued interest (verified 2026-10-10)

The nominal of IZ (inflation-linked treasury) bonds = 1000 PLN × **index ratio**. The ratio can be computed exactly from CPI:

```
W(n)        = ROUND(100 × Π (1 + WR_k), 5)       monthly reference index, chained from 2003-07; WR_k = CPI m/m of month k (e.g. 0.003)
Ref(d)      = W(M−3) + (day−1)/daysInMonth(M) × (W(M−2) − W(M−3))     for date d in month M (linear interpolation)
ratio(d)    = ROUND(Ref(d) / BaseRef, 5)          BaseRef for IZ0836 = 194.28509 (issue 2023-08-25)
nominal(d)  = 1000 × ratio(d)
accrued(d)  = ROUND(1000 × coupon × daysSinceCouponStart / daysInCouponPeriod × ratio(d), 2)   IZ0836: coupon 2 %, periods start 25 Aug
```

Verification:
- **11/11** values published by the Ministry of Finance (2026-09-01, 2026-10-01…10), both ratio and accrued interest, match exactly.
- BaseRef equals Ref(issue date).
- GPW's rounded nominal matches on **342/346** days with the T+2 settlement date. The 4 misses are next to public holidays, which the test's weekday-only T+2 count ignored.

Sources:

| Source | What | Use |
|---|---|---|
| **MF calculator** `kalkulatorodsetek.xlsm` ([gov.pl/web/finanse/kalkulatory2](https://www.gov.pl/web/finanse/kalkulatory2)), updated monthly | Sheet "Dane CPI": monthly `WR_k` and `W(n)` since 2003-07. Sheet "Indeksowane": every IZ series with ISIN, issue/maturity, `BaseRef`, coupon, coupon periods | Backfill: load the `W(n)` series and the IZ terms once. Read as data only; the calculation is in VBA macros, which we don't run |
| **GUS CPI m/m** (monthly CSV, see below) | Monthly CPI, previous month = 100 | Ongoing: append `WR_k` each month and compute the next `W(n)`. Needed by the 1st of month M+2 at the latest |
| **MF page** [Współczynniki indeksacji](https://www.gov.pl/web/finanse/wspolczynniki-indeksacji2) | Daily ratio + accrued interest for IZ0831/IZ0836, current and next month only (HTML table, no file) | Monthly cross-check of our calculation |

- **Valuation date:** since 2026-10-15 the portfolio value on day D uses the **settlement day of a sale on D** (T+2, `settlementDate`, `core/settlement.ts`): `ratio(T+2)` and accrued interest to T+2, as gpwcatalyst.pl quotes it and as a buyer pays it (checked 2026-10-15: IZ0836, IZ0831 and DS0432 equal to the Ministry's figures for T+2). A weekend or holiday settles with the session before it. A coupon whose period ends by T+2 but isn't paid on D yet counts whole (`valueBondAtSettlement`, `core/bonds/accrued.ts`).
- **Settlement days** (`core/settlement.ts`): weekdays without Polish public holidays, Good Friday, 24 and 31 December. GPW's settlement-dated IZ0836 nominal matches it on all 316 sessions it published one (weekdays only: 313).
- **Cost:** free.
- **Rate sensitivity:** after a few dozen requests in minutes the server resets every connection for a while. A daily job needs only one request per bond.
- **Risk:** the format may change after GPW's migration to WATS (autumn 2026). The parser looks columns up by header name and fails loudly if one is missing.

### Accrued interest – computed, not fetched

Accrued interest is computed by the valuation job from each bond's terms. External data is needed only for inputs:

| Bond | Inputs | Where the inputs come from |
|---|---|---|
| Fixed-rate treasury, e.g. DS0432 | 1.75 %, coupon 25 Apr, 17.50 PLN per bond, maturity 2032-04-25 | MF calculator, sheet "Stałe" (all fixed-rate treasury series) |
| Inflation-linked IZ, e.g. IZ0836 | 2 %, coupon 25 Aug, index ratio | MF calculator + CPI; verified exactly against MF values (formula above) |
| Corporate, fixed coupon | rate, coupon dates, nominal | obligacje.pl ("stałe 7.5%": the rate of every period) |
| Corporate, floating (WIBOR/WIRON + margin) | **the coupon rate of each period** + dates, nominal | obligacje.pl for the dates and the current period's rate (daily `coupons` job); past rates from your coupons, or typed in. Not computed: no WIBOR/WIRON fixings source |
| Retail bonds (EDO, COI, ROD) | series terms + CPI | obligacjeskarbowe.pl terms; GUS CPI; MF interest tables as a check |

### Corporate bonds: coupon periods (built 2026-10-14)
- **Stored per period** (`INST#<isin>/COUPON#<start>`, data-storage.md): first day, end (the next period's first day), record day, payment day, the annual rate and who set it (`manual`, `obligacje.pl`, `coupons`). A period without a rate gives no accrued interest: the bond is valued at the clean price and flagged "no rate" in Holdings.
- **Calculation** (`core/bonds/couponPeriods.ts`): ACT/365 as in the terms of issue: per bond `nominal × rate × days since the period started / 365`, rounded to the grosz, counted to the settlement day of a sale on the valuation date (T+2), as Catalyst quotes it. From the record day the whole coupon counts, for the bonds owned that day (trades settle T+2: a bond bought on the record day or the business day before doesn't get the coupon; checked against the coupons received, 2026-10-14) (a bond bought after it earns nothing until the next period); a coupon paid after its period's end stays counted until the payment day.
- **From obligacje.pl** (`coupons` job, mornings; a new bond's backfill too): the bond page lists the first days of the periods, the record days and the payment days (past and future) and the current rate, never past ones. The job adds missing periods and fills a missing rate; it never changes a stored date or rate. A different rate is kept aside (`otherRate`) and shown in the panel ("obligacje.pl shows 7,20 %: use it"). The site has had errors: on 2026-10-14 PLY1227's last two record days were listed a period early, so a record day that doesn't fall inside its period (at most 31 days before the payment) is dropped. A new period's rate is taken only a week in, or when it differs from the previous one (the site can show the old rate for a few days).
- **From your coupons:** each `COUPON` is matched to the period paid on or up to 10 days before its date. Before tax: the amount plus its `tax` (or, for rows not moved to that field, the tax in its note: "Pobrany podatek: 61.56 PLN"), the amount itself in IKE/IKZE accounts, otherwise 19 % assumed. Divided by the bonds held on the record day, it gives the coupon per bond, and the range of rates that round to it (bonds of 100 PLN: about ±0.02 %). The panel suggests the rate in 0.01 % steps that fits all of a period's coupons; one click stores it (`coupons`).
- **Check:** a coupon that differs from what the period's rate gives (more than rounding) is shown in red with the expected amount.

### BiznesRadar – Catalyst corporate bonds (used, 2026-10-12)
- `biznesradar.pl/notowania-historyczne/<CODE>[,<page>]`: daily open/max/min/close (clean, % of nominal), volume, turnover; 50 sessions per page, newest first; the page links the last page number. Lags a day (Monday evening it ended on Friday). `biznesradar.pl/notowania/<CODE>`: the latest quote in cells `pr_t_close`, `pr_t_open` …, its date in `pr_t_date`'s `<time datetime>`. Client: `jobs/lib/biznesradar.ts`.
- Coverage: every bond still listed, from its listing (KRU0827: 755 sessions since 2022-08-29). A redeemed bond answers 404: no history.
- Scraping a public site for personal use, one page every 2 s. The reference sheet uses it too (for corporate bonds).

### obligacje.pl – corporate bond terms
- `obligacje.pl/pl/obligacja/<CODE>`: issuer, ISIN, nominal, coupon type ("zmienne WIBOR 6M + 3.85%"), current rate (listed bonds only), first days of interest periods, record and payment dates, maturity. Used once, by hand, to build `data/private/catalyst.json` (ticker → ISIN, nominal, name); no past rates.

### gpwcatalyst.pl – Catalyst corporate bonds (not used)
- **Not in the GPW archive:** the gpw.pl archive has only treasury and state-guaranteed bonds (DS, IZ, PS, WZ, EUR, FPC…; checked 2026-10-10). Corporate bonds are only on gpwcatalyst.pl.
- **URL:** `https://gpwcatalyst.pl/notowania-obligacji-obligacje-korporacyjne`. One page lists all ~280 corporate bonds; codes can carry a suffix, e.g. ` /S` for the Warsaw Sustainable Segment.
- **Data:** issuer, code, segment, reference price, open, min/max, last trade date/time and volume, last price, change, number of trades, best bid/ask with order count and size, turnover. Interest tables (`statystyki-tabele-odsetkowe`) give accrued interest.
- **Snapshot only:** the latest session, with no archive or download. The page's "XLSX" button just exports the HTML table in the browser. It still showed Friday's session on Saturday, so it can be read any time before the next session opens.
- **A missed day is lost for good.** It can't be re-fetched later; it can only come from a backfill source.
- **Parsing:** the bid/ask cells contain sub-values, so data cells don't line up with header cells. Read cells by position, and check the expected count per row.
- **Clean price:** prices exclude accrued interest; market value = clean % × nominal + accrued interest.
- **Instruments list** `o-instrumentach-instrumenty-notowane`: every listed bond with its current nominal and accrued interest on one page. The reference sheet reads both from it (see reference/ReferenceFeatures.md); a candidate cross-check for our computed accrued interest.
- The reference sheet parses the quotes page by position too: ticker in the first or second cell, market code next, reference price 3 cells after the ticker, last price 9 cells after; rows with market other than `GPW` are skipped.

- **Unreachable from here since 2026-10-12** (TLS handshake hangs, home page included; GPW Benchmark too).

### Bossa (DM BOŚ) EOD files – Catalyst backfill candidate (gone)
- Checked 2026-10-12: `bossa.pl/pub/` redirects to `info.bossa.pl/pub/`, which only holds CFD reports; the EOD files are gone. The quote JSON below works and carries ISINs, but its data is frozen at 2026-10-02 (NOL3 outage).
- bossa.pl → Pliki z danymi → EOD (login required). Terms: personal, non-commercial use only.
- Historically the standard free source of full GPW/Catalyst history (MetaStock and text formats). **Current contents are not yet verified.**
- bossaAPI is not usable: NOL3 has been unavailable since 2026-10-02 and the new API is in a private pilot.
- **Website quote JSON (not verified):** the reference sheet reads current quotes from `bossa.pl/fl_api/API/GPW/v2/Q/C/<category>` (`_cat_shares`, `_cat_nConnect`, `_cat_etf`, `_cat_bonds`): one request per category, fields `_quote`, `_quote_ref`, `_change_pnts`, `_change_proc`. An undocumented endpoint behind the website: check terms and whether `_cat_bonds` covers Catalyst corporates before relying on it.

### GUS – CPI (monthly CSV)
- **Source:** "Miesięczne wskaźniki cen towarów i usług konsumpcyjnych od 1982 roku" on [stat.gov.pl](https://stat.gov.pl/obszary-tematyczne/ceny-handel/wskazniki-cen/wskazniki-cen-towarow-i-uslug-konsumpcyjnych-pot-inflacja-/miesieczne-wskazniki-cen-towarow-i-uslug-konsumpcyjnych-od-1982-roku/), the same file the reference sheet uses. No key. One CSV (~230 KB, Windows-1250, `;`) with every month since 1982 in five bases (previous month = 100, same month of the previous year = 100, December of the previous year = 100, …); months not published yet have an empty value. The file name changes with updates, so the link is found on the page.
- **Used for:** IZ indexation (previous month = 100 → `WR_k`), Performance's returns by year against inflation (December of the previous year = 100, `CPI_YTD`: December's figure is the year's inflation, December on December, exactly as GUS publishes it; compounding the one-decimal monthly figures misses it by up to ~0.3 pp), and the Indicators view (that, and the same month of the previous year = 100, `CPI_YOY`: 12-month inflation). Retail bonds take their rates from the MF file instead.
- Published around the 15th of the following month. The `monthly` job downloads the file on every run; the since-December and year-on-year figures are written from 2000 on when new or changed (older months are deleted: the 1989–90 hyperinflation would dwarf the charts) (GUS revises them). For the m/m chain it appends only months after the last stored one and never overwrites: for January the MF index keeps GUS's first (preliminary) figure, while the CSV later shows the revised one (2026-01: MF 0.6, CSV 100.7). The other 31 months 2024-01…2026-08 match the MF calculator exactly.
- **Not used:** the BDL API (`bdl.stat.gov.pl`) has CPI only as yearly data (to 2025). The DBW API (`api-dbw.stat.gov.pl`, no key) has monthly CPI (variable 305, section 1698 from 2026, totals: goods 14916914, households 6902025), but returns the whole breakdown per month (~19,500 rows, 4 pages) and its section id changed with COICOP 2018. Parser: `jobs/lib/gus.ts`.

### Retail bonds (obligacje detaliczne) – Ministry of Finance file
- **Source:** "Dane dotyczące obligacji detalicznych" (XLS) on [gov.pl/web/finanse/obligacje-detaliczne1](https://www.gov.pl/web/finanse/obligacje-detaliczne1), updated monthly. One tab per kind (EDO, COI, ROD, ROS, TOS, ROR, DOR …); per series: **ISIN**, term, sale period, issue and rollover price ("Cena zamiany", e.g. 99.90), the **rate actually paid in each year** (per month for ROR/DOR), the interest per bond the Ministry published (per period for COI/ROR/DOR, the total at maturity for EDO/ROD/ROS/TOS) and the margin.
- **Used for:** retail bond terms and rates, so no CPI calculation is needed (and no correction for March series, whose rates rest on a preliminary CPI). The `monthly` job downloads it (the attachment link changes with each update: found by its text), archives it in S3 and refreshes the instruments; the form's "Find" downloads it again when asked for a retail series not stored yet (a new month's, published a few days into the month); `imports/mf-retail/` loads a copy by hand. Parser: `core/mf/retailRates.ts`.
- **Method, verified against every fully published series in the file (157 EDO, 60 ROS, 51 TOS, all COI/ROR/DOR periods; unit test):** a period earns base × rate × months/12; capitalising kinds compound **unrounded** and round only the amount; payout kinds round each payout to the grosz; within a period interest accrues by days elapsed / days in the period. Values are gross (before the 19 % tax) and ignore the early-redemption fee, like the reference sheet.
- **Per lot:** interest runs from each purchase's own date (transaction field `valueDate`), so lots of one series bought days apart differ slightly. Checked against the reference sheet: all open lots identical to the grosz per bond on 2026-10-11.
- A period whose rate isn't in the file yet keeps the last rate and is flagged `rate_pending`.

### Foreign bonds at IBKR – composite venue FOREIGN-MIX (used, 2026-12-15)
No free source covers these bonds alone: onvista's history stopped answering on 2026-12-04, Börse Frankfurt has no history without its site's signed requests, and IBKR's marks reach back a year and only while a bond is held. So each source keeps its prices under its own venue, and a **composite series** under the virtual venue `FOREIGN-MIX` holds, per day, the price of the best venue that has one (`core/prices/foreignMix.ts`):

| Priority | Venue | Source | Prices | Status |
|---|---|---|---|---|
| 1 | `XFRA` | Börse Frankfurt (below) | from 2026-12-15, daily | used |
| 2 | `XSTU` | onvista, Börse Stuttgart closes (below) | 2020-05-12 (Bund), 2021-04-27 (OAT) – 2026-12-03 | stored history only; no longer fetched |
| 3 | `IBKR` | IBKR's mark prices (Flex, below) | the last year, daily | used |
| 4 | `CALC` | calculated between trades and maturity (below) | where nothing else is | used for matured bonds and bills without marks |

- **Rule:** a market's final price before a provisional quote, then the higher priority; a calculated price only when no market has one. Each composite row (`PX#FOREIGN-MIX#<date>`) keeps the source of the price it took and says which venue it came from (`fromVenue`). The instrument's venue is `FOREIGN-MIX`, so the valuation, the charts and the quality checks read the composite series and need nothing else.
- **Built by** the jobs that write the venues' prices: `eod-bonds` (Frankfurt, evenings) and `eod-ibkr` (IBKR, mornings) rebuild the last two weeks, "Update prices" today, the backfill the whole history. Only days whose price changes are written; a day that changed before today is revalued.
- **Checks:** a day on which two venues' final prices are more than 0.05 apart goes into the job's note (Frankfurt's and IBKR's closes were 0.013 apart on 2026-12-11; onvista's and IBKR's 0.117 apart on 2026-11-02). Each source's own job still fails, and the watchdog still reports a source that writes nothing for 120 h, even while another venue fills the series.
- **Instruments:** Bunds and OATs `"venue": "FOREIGN-MIX", "sourceIds": { "boerse-frankfurt": "XFRA" }`; US T-bills `"venue": "FOREIGN-MIX", "sourceIds": { "ibkr": "<conid>" }` (IBKR's marks are stored for every bond of the composite venue, matched by ISIN). Moved there on 2026-12-15 by `scripts/foreign-mix-migrate.ts`, which also moved IBKR's marks stored under `XSTU` since 2026-12-04 to `IBKR`. Matured bonds stay `CALC`.

### Foreign bonds at IBKR – Börse Frankfurt prices (used, 2026-12-15)
- **Source:** Börse Frankfurt's price API (unofficial, no key), the data behind boerse-frankfurt.de: `GET api.boerse-frankfurt.de/v1/data/price_information/single?isin=<isin>&mic=XFRA` gives the last price, when it was set (`timestampLastPrice`), the day's high, low and nominal traded, and the trading hours (08:00 – 17:30 Frankfurt time). Client: `jobs/lib/boerseFrankfurt.ts`.
- **Daily:** the `eod-bonds` job (22:10, ingestion.md) stores the day's last price as its close (`PX#XFRA#<date>`, source `boerse-frankfurt`, final once trading has ended, provisional before); "Update prices" stores it during the day. Clean price, % of nominal. Checked on 2026-12-11: within 0.013 of IBKR's mark for both bonds.
- **No history:** `price_history` answers empty without the site's signed client headers, which the app doesn't imitate: a missed day stays IBKR's mark.
- **Not covered:** US T-bills (not listed in Frankfurt).

### Foreign bonds at IBKR – onvista quotes (used 2026-10-14 – 2026-12-15, history kept)
- **Source:** the onvista.de API (unofficial, no key), the data behind onvista.de, a German financial portal (not an exchange or broker: it republishes the German exchanges' quotes). Two calls were used: `GET api.onvista.de/api/v1/bonds/ISIN:<isin>/snapshot` (the bond's id and a quote per exchange, each with an `idNotation`; also `funds/…` for ETFs) and `GET /api/v1/instruments/BOND/<id>/eod_history?idNotation=…&range=MAX&startDate=…` (daily open/high/low/close/volume; `FUND` for ETFs).
- **State:** `eod_history` has answered HTTP 429 to every request since 2026-12-04, from AWS and elsewhere: bot protection, not a rate limit. The snapshot still answered on 2026-12-15. Since 2026-12-15 the app calls neither: the daily close comes from Börse Frankfurt, live prices too, and the backfill no longer tries onvista. Filling an ETF's gaps from onvista (`backfill` with `fillGaps`) was removed with it. The client (`jobs/lib/onvista.ts`) was removed; it is in the git history.
- **Exchange:** Börse Stuttgart (venue `XSTU`): its market maker quoted the Bunds and OATs every trading day, even without trades. Checked on the three IBKR statement dates (2025-04-17, 2026-04-17, 2026-10-12): within 0.015 of IBKR's mark price for both bonds. Paris (the OAT's home market) had gaps and odd closes on onvista.
- **Kept:** the closes stored until 2026-12-03 (`PX#XSTU#…`, source `onvista`), the second venue of the composite series.

### Foreign bonds at IBKR – calculated prices (used for bills and matured bonds, 2026-10-13)
- Meant for zero-coupon government bonds (Bunds, OATs, US T-bills), short and held to maturity. The instrument's `pricePath` holds your trade prices (% of nominal 1000) and, while held, 100 % at maturity (parsed from IBKR's name, "DE Govt 0.0 Nov15'27"); the backfill stores one price per weekday in between at a constant yield (`core/prices/pricePath.ts`) as `PX#CALC#…`. Exact at every trade and at maturity; between them it ignores market moves (up to about 1 % for a two-year Bund). A new trade (re-import) recomputes the path. A bond of the composite venue (`FOREIGN-MIX`) uses the markets' prices and falls back to calculated ones only on days no market has a price.
- The trade prices in `pricePath` are IBKR's (statement `T. Price`); a new trade means adding its price to the instrument (re-import it) so the path is recomputed.
- IBKR is kept in its currencies (2026-10-13): trades, fees and redemptions in the currency paid (EUR, USD), conversions as `EXCHANGE`, cash per currency, the account's own currency EUR. Its transactions come from the IBKR activity statements (above). Before that they were converted from the sheet, which booked everything in PLN (currency positions `Waluty_EUR` bought and sold with PLN); `core/transactions/nativeLedger.ts` pairs those back (sheet conversion `--native IBKR=EUR`) and stays for converting the sheet.

### IBKR Flex Web Service – IBKR's mark prices (used, 2026-10-28)
- **What:** IBKR's own end-of-day mark price of every position held at IBKR, from an Activity Flex Query run by the `eod-ibkr` job (`jobs/lib/ibkrFlex.ts`, parsing in `core/prices/ibkrFlex.ts`). Prices only; transactions still come from the app.
- **Query** (Client Portal → Performance & Reports → Flex Queries, id 1688199, XML): Open Positions (Summary; ISIN, Conid, Symbol, Description, Asset Class, Currency, Report Date, Quantity, Mark Price, Position Value, Accrued Interest, Expiry, Level of Detail) and Prior Period Positions (ISIN, Conid, Symbol, Description, Asset Class, Currency, Expiry, Date, Price). The query's period is "Last Business Day"; the job asks for a range (`fd`/`td`, at most 365 days).
- **Token:** Flex Web Service token in the SST secret `IbkrFlexToken` on `dev` and `prod` (not `int`: nothing at IBKR is tested there). **It expires** on the date chosen when it was made, so it has to be renewed from time to time (see [Renewing the token](#renewing-the-ibkr-flex-token) below).
- **Calls:** `SendRequest?t=<token>&q=<query>&v=3[&fd=yyyymmdd&td=yyyymmdd]` answers a reference code and the URL to collect it; `GetStatement?t=<token>&q=<reference>&v=3` returns the statement after a few seconds (error 1019 until then). A `User-Agent` header is required. Plain HTTPS from Lambda, no gateway.
- **Prices:** % of nominal (bonds and bills), in the position's currency; one per US business day the position was held (no price on US holidays, e.g. 2026-07-03, 2026-09-07; also none on 2026-05-01 and 2026-07-16). A position appears from its settlement day: the trade day before it gets the trade price (the instrument's `pricePath`).
- **Used for:** the foreign bonds of the composite venue (`FOREIGN-MIX`, above; matched by ISIN) and instruments with venue `IBKR` and their conid in `sourceIds.ibkr`: `PX#IBKR#<date>`, source `ibkr` (the trade day: `trade`), always under the venue `IBKR`; the composite series takes them on the days Frankfurt has no close. Positions at IBKR that aren't instruments in the app go into the job's note (Status page). The comparison with the exchanges' closes is the composite series' (above). Until 2026-12-15 IBKR's marks of the onvista-priced bonds were written under `XSTU` (source `ibkr`) from 2026-12-04; the migration moved them to `IBKR`.
- **Not used:** TWS API / Client Portal Web API (need an always-on gateway with 2FA re-login, which doesn't fit the serverless design). IBKR trades from Flex: possible with a query with trades and cash, not built (road map 11).

#### Renewing the IBKR Flex token

**When:** the token expires on the date chosen when it was made. After that, every `eod-ibkr` run fails with `IBKR Flex SendRequest: 1012 Token has expired.` The prod failure triggers an alert e-mail and shows on the Status page and the Dashboard banner. Until it's renewed, no new IBKR marks are stored, and the composite series uses Frankfurt's closes alone (the US T-bills fall back to calculated prices). Last expired: 2026-12-17; the current one expires on the date in `packages/jobs/src/lib/ibkrToken.ts`. On prod the watchdog e-mails 14, 7, 3 and 1 days before that date and shows the remaining days in its note on the Status page.

**1. Generate a new token at IBKR**

1. Sign in to the IBKR Client Portal.
2. Open **Performance & Reports → Flex Queries**.
3. Open **Flex Web Service Configuration**: the gear (⚙) or info icon next to the Flex Queries heading. It shows the current token's status and expiry date.
4. Make sure **Flex Web Service Status** is on.
5. Choose **Generate New Token**. Pick the longest **expiration** offered. Leave the **IP address restriction** empty: the job runs in AWS Lambda, whose outgoing address isn't fixed.
6. Copy the token and note its expiry date. A new token replaces the old one, which stops working.

The Flex Query itself (id 1688199) stays as it is: the token belongs to the account, not to the query.

**2. Store it in the app**

From the repo root, with the AWS region set (`export AWS_REGION=eu-west-1`). Each command asks for the value, so the token isn't left in the shell history:

```bash
npx sst secret set IbkrFlexToken --stage prod
npx sst secret set IbkrFlexToken --stage dev
```

**3. Set the new expiry date and redeploy, so the functions use the token**

Change `IBKR_TOKEN_EXPIRES` in `packages/jobs/src/lib/ibkrToken.ts` to the new token's expiry date (IBKR's API doesn't tell it, and the warning before the next expiry depends on it), commit and push to `main`. An SST secret is put into the function bundles at deploy time, so setting it changes nothing until the next deploy:

- **prod:** through the pipeline, never `sst deploy --stage prod` by hand. The push with the new date does it.
- **dev:** `npx sst deploy --stage dev`.

The deploy must start after both secrets are set. A deploy already running picks up the value from before, and the job then fails with `1015 Token is invalid`: deploy again (seen 2026-12-18), by re-running the **Deploy prod** job of the latest green Continuous Delivery run: `gh run rerun <run id> --job <Deploy prod job id>`, or **Re-run job** on that job in GitHub Actions.

**4. Check**

The next `eod-ibkr` run (07:05 Warsaw time, Tue–Sat) should succeed: the Status page shows it `ok` with the number of marks written, and a recovery e-mail arrives. To check at once, invoke the prod `EodIbkrHandler` function (`portfolio-tracker-prod-EodIbkrHandlerFunction-…`) from the Lambda console with an empty event `{}`; it is safe to repeat (it rewrites the last 14 days).

### NBP API – exchange rates
- `api.nbp.pl/api/exchangerates/rates/a/{code}/{from}/{to}/` – table A mid rates, free, no key, max 93 days per request; a range without a table answers 404. Table A as a series starts on 2002-01-02 (EUR 3.5496). Client: `jobs/lib/nbp.ts`.
- Published around 11:45–12:15 on business days. Polish tax uses the rate from the business day before the transaction.
- **Used for:** valuing instruments and cash in another currency: value = quantity × close (or the cash) × the mid rate of the latest table on or before the day. Transactions in another currency count in PLN at the rate of the business day before (D-1, as Polish tax): purchase costs, sale proceeds, income, deposits (`core/valuation/fx.ts`). Paid in PLN at the broker's rate (Bossa), the cost is that PLN. Also the exchange-rate rows of the Indicators view.

### Optional / fallback
- **OpenFIGI** – ISIN → ticker per exchange (free).
- **Bundesbank** – daily prices/yields of listed federal securities by ISIN (free); backup for German Bunds (a candidate fifth venue of the composite series).
- **Cbonds** – 2-week trial; Catalyst and EU bond history. Check whether data may be kept afterwards.
- **Biznesradar** – per-bond price history pages; scrape slowly, only for gaps, check terms.

## Sources rejected

| Source | Reason |
|---|---|
| Stooq | API key + quotas + JavaScript challenge since 2026 (CSV download returns the challenge page, 2026-10-12) |
| Google Finance | No API: `GOOGLEFINANCE()` works only inside Google Sheets |
| Alpha Vantage, Massive (Polygon) | Free tiers too small, US focus |
| IBKR TWS / Web API | Needs an always-on gateway + 2FA |
| bossaAPI | NOL3 switched off; new API in pilot |
| GPW paid history (1,900 PLN per year of data) | Only if free/cheap options fail for Catalyst corporates |
