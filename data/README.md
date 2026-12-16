# Import files

Upload a file to the bucket under `imports/<kind>/` and the `Import` Lambda loads it (see `docs/backfill.md`):

| Kind | Path | Contents |
|---|---|---|
| `mf-calculator` | `imports/mf-calculator/<name>.xlsm` | Ministry of Finance `kalkulatorodsetek.xlsm` from [gov.pl/web/finanse/kalkulatory2](https://www.gov.pl/web/finanse/kalkulatory2): CPI reference index + treasury bond terms. Import this first. |
| `mf-retail` | `imports/mf-retail/<name>.xls` | Ministry of Finance "Dane dotyczące obligacji detalicznych" from [gov.pl/web/finanse/obligacje-detaliczne1](https://www.gov.pl/web/finanse/obligacje-detaliczne1): every retail bond series with its rates. Import before retail instruments. The `monthly` job also fetches it. |
| `prices` | `imports/prices/<name>.json` | Manual prices for assets without a price source: `[{ "isin": "ZZ…", "date": "2026-10-11", "price": 1000, "currency": "PLN" }]`. A new value is easier entered in the app (its settings: the cog in its chart panel). |
| `accounts` | `imports/accounts/<name>.json` | `[{ "account": "…", "baseCurrency": "EUR", "taxMode": "SELF" }]`: account metadata; `baseCurrency` only for an account kept in another currency than PLN; `taxMode` (`SELF`, `BROKER`, `TAX_FREE`) only when not the rule (set in the Tax view; a file without it keeps the stored one). |
| `instruments` | `imports/instruments/<name>.json` | Instruments to track ([instruments.json](instruments.json)). `"terms": "mf"` resolves bond terms from the calculator by code. A new instrument starts its own history backfill. |
| `coupons` | `imports/coupons/<name>.json` | Coupon periods of corporate bonds ([coupons.sample.json](coupons.sample.json)): `[{ "isin", "start", "end", "recordDate", "paymentDate", "datesSource", "rate": 0.0713, "rateSource": "manual" }]`. Easier in the app (its settings: the cog in its chart panel); the `coupons` job adds the dates from obligacje.pl. Mostly for restoring a backup. |
| `transactions` | `imports/transactions/<name>.json` | Your transactions ([transactions.sample.json](transactions.sample.json) shows the format). Re-importing the same file is safe: ids are derived from the row contents. |
| `notes` | `imports/notes/<name>.json` | Notes (Markdown): `[{ "id", "title", "body", "createdAt", "updatedAt" }]`. Written in the app (Notes view); for restoring a backup. Same id = the same note, replaced. |
| `limits` | `imports/limits/<name>.json` | IKE/IKZE limits per year, PLN: `[{ "year": 2026, "IKE": 28260, "IKZE": 16956 }]` (either kind may be missing). Set in the app (Cash flows); for restoring a backup. Replaces the stored limits as a whole. |

```sh
BUCKET=$(node -e "console.log(require('./.sst/outputs.json').files)")
aws s3 cp data/instruments.json s3://$BUCKET/imports/instruments/instruments.json
aws s3 cp my-transactions.json s3://$BUCKET/imports/transactions/2026-10.json
```

Transaction fields: `date`, `account`, `type` (`BUY`, `SELL`, `COUPON`, `REDEMPTION`, `WRITE_OFF`, `DEPOSIT`, `WITHDRAWAL`, `FEE`, `TAX`, `INTEREST`, `DIVIDEND`, `SPLIT`, `EXCHANGE`), `isin`, `quantity`, `price` (bonds: clean % of nominal; ETFs: in the instrument's currency), `fxRate` (paid in PLN for an instrument in another currency: the broker's PLN per unit), `ratio` (`SPLIT`: units after per unit before), `WRITE_OFF` (the issuer defaulted: `quantity` lost, `amount` 0; the remaining cost becomes a realised loss), `amount` (signed cash in `currency`: negative = money out), `fee` (in `currency`), `tax` (withheld at source on money in, in `currency`; `amount` is net of it), `currency` (what was paid or received; default PLN), `toAmount` and `toCurrency` (`EXCHANGE`: what came in), `settleDate` (BUY/SELL: the settlement day, when the broker reports it), `note`, optional `id`. Accounts: `baseCurrency` (e.g. EUR) for an account kept in several currencies.

Corporate bonds (Catalyst): `"type": "BOND_CORPORATE"`, `"venue": "CATALYST"`, `"sourceIds": { "biznesradar": "KRU0827" }`, `"nominal": 100`. Prices are clean % of the nominal; accrued interest comes from the bond's coupon periods (`coupons` above). A bond no longer quoted: `"venue": "MANUAL"`, no source, prices from `imports/prices/` (% of nominal).

Foreign government bonds at IBKR (EUR Bunds, OATs …, and US T-bills) are priced through the composite venue (docs/data-sources.md, "composite venue FOREIGN-MIX"): `"type": "BOND_IBKR"`, `"venue": "FOREIGN-MIX"`, `"nominal": 1000`, `currency` of the bond, and a `pricePath` with your trade price (it prices the trade day, which IBKR reports only from settlement). One listed in Frankfurt adds `"sourceIds": { "boerse-frankfurt": "XFRA" }` (its daily close from Börse Frankfurt); one that isn't (US T-bills) `"sourceIds": { "ibkr": "<conid>" }` (IBKR's id, in the Flex statement or the contract details). IBKR's mark prices are stored for both. Importing one (or switching an existing one to this venue) loads IBKR's prices from the first trade, at most a year back, and builds the composite series. Matured bonds: `"venue": "CALC"`, no source, a `pricePath` (below).

Older setups, still read: `"venue": "IBKR"` with `"sourceIds": { "ibkr": "<conid>" }` (IBKR's marks alone, no composite series), and `"venue": "XSTU"` with `"sourceIds": { "onvista": "STU" }` (onvista, which no longer answers: switch such a bond to `FOREIGN-MIX`).

ETF instruments: `"type": "ETF"`, `currency` of the listing, `venue` (`XAMS`, `XETR` …), `"sourceIds": { "yahoo": "VWRL.AS" }` and any `splits` (`[{ "date": "2025-12-15", "ratio": 100 }]`). Importing one loads its full price history from Yahoo and the NBP rates of its currency; recording a new split later reloads the history.

Any instrument may have an `assetClass` (`SHARES`, `BONDS`, `CASH`, `OTHER`) for the Dashboard's allocation, when the rule (by type; an ETF with "bond" in its name = bonds) gets it wrong. Usually set in the app (the instrument's settings: the cog in its chart panel); the monthly export keeps it.

`transactions.sample.json` (with `instruments.sample.json`, `prices.sample.json`, `coupons.sample.json` and `accounts.sample.json`) is **made-up data** for trying the app out.

## Restoring from a backup

The `Export` job writes `exports/<date>/{accounts,instruments,prices,coupons,transactions,notes,limits}.json` on the 1st of every month (docs/data-storage.md). Each file is in the format above, so a restore is uploading them, in this order, after the MF calculator and the retail-bond file:

```sh
D=exports/2026-11-01
for k in accounts instruments prices coupons transactions notes limits; do aws s3 cp s3://$BUCKET/$D/$k.json s3://$BUCKET/imports/$k/restore-$k.json; done
```

Transactions keep their ids and sources, so restoring into a table that still has them changes nothing.

## Transactions from the reference spreadsheet

The "Transakcje" tab of the Google Sheets tracker was converted once (2026-10-13) by `scripts/sheet-to-transactions.ts` and `packages/core/src/transactions/fromSheet.ts`; both were removed on 2026-10-29 (road map 25) and are in git history (before commit "Road map 25 (part 2)"). The app is now where transactions are entered: don't re-import the sheet into `prod` (its newer rows would duplicate them). IBKR comes from its statements instead (below).

## History before the app (2008–2022)

The source of truth for this history is the Google Sheet "Transactions 2008-2022" (id `1PdLbkDohaoB-p7-gB2ZGhRqYdTHtsM3jh4IzgHWHupI`): one tab per account (the import fields plus source, date and amount confidence, remarks and whether the row is in stage `test`), Instruments, Prices, Accounts, Open questions and Data Sources. Rebuild the import files from it:

```sh
node scripts/history-ledger-to-import.ts ~/Downloads/transactions-2008-2022.xlsx   # or a folder of tab dumps; optional 2nd arg: output folder
# → data/private/history/: instruments.json, prices.json, accounts.json, transactions.json (rows with "In test" = Yes); import in that order
```

On 2026-10-23 its output was identical to stage `test` (836 transactions, 33 instruments, 1004 prices, 6 accounts, all from these files, nothing entered in the app), and the stage was removed the same day (the history won't go to prod). To rebuild it: `npm run deploy -- --stage test`, then upload the four files to its files bucket in order: `imports/instruments/`, `imports/prices/`, `imports/accounts/`, `imports/transactions/` (the import Lambda starts the backfill and valuation; ~6,800 days from 2008). The IKE Bossa tab (2018–2022, from the broker's e-mails) is in the sheet only.

The first import of that history was built from an older "Bonds 2010-2015" sheet by `scripts/history-sheet-to-import.ts`, removed on 2026-10-29 (in git history): the "Transactions 2008-2022" sheet above has everything it had.

## IBKR transactions from activity statements

`scripts/ibkr-statements-to-transactions.ts` converts IBKR activity statements (Client Portal → Performance & Reports → Statements → Activity, CSV, at most a year each) into the IBKR account's transactions, in its currencies (rules: [docs/data-sources.md](../docs/data-sources.md)):

```sh
node scripts/ibkr-statements-to-transactions.ts ~/Downloads/statement-2024.csv ~/Downloads/statement-2025.csv ~/Downloads/statement-2026.csv
# → data/private/ibkr-from-statements.json; prints the cash per currency at the end (check it against the last statement's Cash Report)
```

Pass every statement since the account was opened: the file is the account's whole history. To replace what's stored, back up and delete the account's imported transactions (keep those entered in the app), then upload the file to `imports/transactions/`. Bills and bonds need their instruments imported first (`BOND_IBKR`: quoted bonds with the onvista source above; bills with a `pricePath` from the statement's trade prices).
