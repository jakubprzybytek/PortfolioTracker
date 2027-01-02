# PortfolioTracker

A small personal portfolio tracker. You enter your transactions in the app (the history came from file imports); the app collects prices, values the portfolio every day (bonds with accrued interest and inflation indexation) and shows tables and charts. Serverless on AWS, costs nothing when idle.

It covers Polish treasury, corporate and retail bonds, ETFs, foreign government bonds at IBKR, hand-valued assets and cash in several currencies. Live at https://portfoliotracker.albedoonline.com.

## How it works

Scheduled jobs collect prices (GPW, BiznesRadar, Yahoo, Börse Frankfurt, IBKR, NBP, the Ministry of Finance) into DynamoDB; a valuation job, queued after every change, values the portfolio for each day; a React site behind a CloudFront router shows it, with an API under `/api` on the same domain. Sign-in with the shared Cognito pool; the API requires the group `portfolio-tracker`. Details: [docs/architecture.md](docs/architecture.md).

## Layout

```
packages/core   parsers, bond maths, valuation, DynamoDB repository (pure TypeScript, unit-tested)
packages/jobs   Lambda handlers: daily price jobs, live, fx, monthly, valuation, backfill, import, export, api; integration tests
                (src/api/routes: the API's routes, one file per topic)
packages/web    Vite + React dashboard (a folder per view in src/); Playwright E2E tests (a file per view in e2e/)
data/           import files (instruments, sample transactions) – see data/README.md
scripts/        one-off converters and migrations (IBKR statements, Catalyst imports)
sst.config.ts   infrastructure (SST v4)
docs/           documentation (index: docs/README.md)
```

## Documentation

The index of every document is [docs/README.md](docs/README.md). Start with:

- [docs/architecture.md](docs/architecture.md): components, domains and sign-in, stack, key decisions, running cost
- [docs/development.md](docs/development.md): stages, running locally, sign-in and access, tests, delivery, deviations
- [docs/ingestion.md](docs/ingestion.md): the jobs and their schedule, valuation, data quality, failure handling
- [docs/data-storage.md](docs/data-storage.md) and [docs/data-sources.md](docs/data-sources.md): tables and where each price comes from
- [data/README.md](data/README.md): import files, restoring a backup, converters
- [infra/github/README.md](infra/github/README.md): the deploy role and its policies

## Status

The whole portfolio is in the app: every account and asset type from the reference spreadsheet, priced daily and valued with accrued interest and inflation indexation; transactions are entered in the app. The Catalyst module (the whole Catalyst bond market and issuer analysis, moved over from CatalystViewer) is built: [docs/catalyst.md](docs/catalyst.md), plans in [docs/stories/](docs/stories/). CatalystViewer keeps running in maintenance mode.

Open items, not planned now:

- Benchmarks: the money-weighted variant (your own deposits put into the benchmark) and a benchmark following your own targets.
- IBKR trades without downloading statements (Flex Web Service; needs a duplicate check against what's entered in the app).
- The spreadsheet's dividends assigned to each sale; a CPI or WIBOR path per year in "Buy, hold or sell".
- Price gaps the `quality` job reports (Status page).

The road map up to October 2026, with what was done about each item: [docs/archive/road-map-2026-10.md](docs/archive/road-map-2026-10.md).
