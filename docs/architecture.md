# Architecture

PortfolioTracker is a serverless SST v4 app on AWS (`eu-west-1`): scheduled jobs collect prices into DynamoDB, a queued valuation job values the portfolio every day, and a React site behind a CloudFront router shows it. It costs nothing when idle. What each part does in depth: [ingestion.md](ingestion.md), [data-storage.md](data-storage.md), [data-sources.md](data-sources.md), [ui.md](ui.md).

## Architecture

```
                    ┌──────────────────────────── AWS (SST v4) ─────────────────────────────┐
CronV2 (Warsaw) ────┼─► eod-etf       19:00 (+07:00)    ETFs (Yahoo)                         │
                    ├─► eod-catalyst  19:30 (+08:00)    corporate bonds (BiznesRadar)        │
                    ├─► eod-gpw       20:30, 22:00 (+07:15 final)  treasury bonds (GPW XLS)  ├─► DynamoDB: market,
                    ├─► eod-bonds     22:10             IBKR bonds (Börse Frankfurt)         │   transactions, holdings
                    ├─► coupons       09:00             coupon periods (obligacje.pl)        │
                    ├─► fx            12:30, 16:30      NBP table A                          │
                    ├─► monthly       16th 10:00        CPI, IZ index, retail rates          │
                    ├─► export        1st 04:00         backup → S3 exports/<date>/          │
                    └─► valuation     22:30, 07:30 ──┐                                       │
                                                     ▼                                       │
  import, backfill, fx, monthly, coupons, api, live ──► ValuationQueue (FIFO, one at a time) ──► valuation
                                                     └─ 3 failures → ValuationDeadLetter     │
S3 upload imports/… ──► import (instruments, transactions, MF files) ──► backfill (history)  │
every job ──► S3 raw archive (write-only originals)                                          │
                                                                                             │
<stage>.portfoliotracker.albedoonline.com (Router/CloudFront)   login: Cognito (shared pool) │
   ├─ /*     ──► React UI (StaticSite)                                                       │
   └─ /api/* ──► ApiGatewayV2 ──► api ───────────────────────────────────────────────────────┘
                                  └─ POST /prices/refresh ──► live (today's quotes) ──► ValuationQueue
```

Each stage has one domain, `<stage>.portfoliotracker.albedoonline.com` (prod: `portfoliotracker.albedoonline.com`; Route 53 zone `albedoonline.com`, certificate from SST): the site at `/`, the API at `/api/*`. The CloudFront `Router` strips the prefix and forwards to API Gateway, so the site and the API share one origin and need no CORS. Sign-in: the shared Cognito pool `AlbedoUserPool` with an app client per stage, and the group `portfolio-tracker` required by the API ([ui.md](ui.md#access), [development.md](development.md#sign-in-and-access)).

## Stack

Latest versions as of 2026-10-10; check `npm view <pkg> version` before adding anything new.

| Part | Choice | Version |
|---|---|---|
| Infra-as-code | SST | 4.17.2 |
| Language | TypeScript, Node 24 | 7.0.2 |
| Data | DynamoDB + S3 via `@aws-sdk/client-dynamodb`, `@aws-sdk/lib-dynamodb` | 3.1149.0 |
| XLS parsing | SheetJS (`xlsx`, vendored tarball from cdn.sheetjs.com) | 0.20.3 |
| UI | Vite + React | 8.3.4 / 19.3.0 |
| Charts | Recharts (table is plain React: TanStack Table v9 has a new API not worth adopting for one table) | 3.10.1 |
| Tests | Vitest / Playwright | 5.0.3 / 1.64.0 |

## The API's code

One Lambda (`PortfolioApi`, 2 GB) serves every route of the main API, so a view finds it warm instead of waking a function per route; the spreadsheet feed (no login) and the Catalyst module have their own.

| File in `packages/jobs/src` | What it holds |
|---|---|
| `api/routeKeys.ts` | Every route, once. `sst.config.ts` creates them in API Gateway from it |
| `api/routes/<topic>.ts` | The handlers of one topic (`holdings`, `performance`, `cashFlows`, `tax`, `instruments`, `coupons`, `prices`, `indicators`, `transactions`, `notes`, `holdSell`, `targets`, `status`): read the request, call `core`, answer |
| `api/http.ts` | What every route shares: the types, `json`, reading the query and the body |
| `api/data.ts` | What several topics read |
| `handlers/api.ts` | The Lambda: group check, ETag, errors, and the table of all routes |

**Adding a route:** its key in `routeKeys.ts` and its handler in the topic's file. A key without a handler, or a handler without a key, fails `npm run typecheck`. Calculations belong in `packages/core`, not in a route.

The Catalyst API (`CatalystApi`) has the same layout under `packages/jobs/src/catalyst/`: `api/routeKeys.ts` (read by `infra/catalyst.ts`), `api/routes/<topic>.ts` (`bonds`, `companies`, `names`, `filings`, `judgements`, `settings`, `agentTokens`), `api/http.ts`, `api/data.ts`, and `handlers/api.ts`, which also lets the agent in ([catalyst.md](catalyst.md)). Two differences: a handler gets the request itself, and a change is recorded under the e-mail address rather than the user name.

## The site's code

`packages/web/src`, a folder per view:

| Folder | What's in it |
|---|---|
| `app/` | The frame: menu, login, addresses (`route.ts`), loading data (`api.ts`, `useApi.ts`), the API's types |
| `ui/` | What several views share: filters, charts, icons, sorting, number formats; `base.css` |
| `dashboard/`, `holdings/`, `cashflows/`, `catalyst/`, … | One view each: its screen (`<Name>View.tsx`), its parts and its styles (`<folder>.css`) |

- **Parts:** a part lives with the view it belongs to, even if another view shows it too (the limits of Cash flows on the Dashboard); one that belongs to no view goes to `ui/`.
- **Styles:** `styles.css` only imports the others, `ui/base.css` first. A view's file has rules for classes only that folder uses; a rule two folders need belongs in `ui/base.css`.
- **Browser tests:** `packages/web/e2e/<view>.spec.ts`; `app.spec.ts` is the frame, `lists.spec.ts` what the lists share (filter, sorting, sticky headers).
- **A new view:** a folder, its `import()` in `app/App.tsx`, its address in `app/route.ts`, its CSS in `styles.css`, a spec file.

## Key decisions

1. **DynamoDB on-demand is the only database.** No idle cost, no cold start; Aurora Serverless was rejected because polling keeps it awake. Volume is tiny.
   Three tables by lifecycle: `market` (instruments, prices, reference data; rebuildable), `transactions` (your input; the only irreplaceable data) and `holdings` (snapshots computed by valuation). See [data-storage.md](data-storage.md).
2. **Transactions are entered by you.** The history came from file imports (the spreadsheet, converted; IBKR from its activity statements); new ones are added in the app ("Add transaction" form on Transactions, docs/ui.md), which is now the record. Sources: data-sources.md, "Where transactions come from". Coupon payments you enter are also used to check the calculated accrued interest.
3. **Accrued interest is computed, not fetched.** It comes from each bond's terms. Corporate bonds keep their interest periods with a rate each: the dates and the current rate come from obligacje.pl, past rates from your coupons or typed in; a period without a rate gives no accrued interest (see data-sources.md).
4. **ISIN is the internal key.** Each source's code/ticker is a mapping on the instrument.
5. **Store raw, unadjusted prices**; events (coupons, redemptions, splits, dividends) are stored separately.
6. **One code path for daily and backfill.** Every source adapter is `fetch → archive → parse → validate → upsert`; only the trigger and date range differ.
7. **Every job is idempotent and repairs gaps** over a look-back window (Catalyst bonds too: BiznesRadar's history page covers the last ~50 sessions).
8. **Keep every downloaded original in S3** (write-only) so parsers can be fixed and re-run.
9. **Values are recorded from day one.** Where no free history exists, the app's own database becomes the history.

## Estimated running cost

| Item | Monthly |
|---|---|
| DynamoDB (≈ 10k writes, few k reads, < 1 GB) | < $0.10 |
| Lambda, EventBridge, HTTP API, static site | ≈ $0 (free tier) |
| S3 raw archive | < $0.10 |
| EODHD (only if Yahoo gets blocked) | ≈ $20 |
