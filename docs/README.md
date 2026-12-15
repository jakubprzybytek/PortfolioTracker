# PortfolioTracker documents

What the app is and its status: the root [README](../README.md). How it fits together: [architecture.md](architecture.md).

| Document | Contents |
|---|---|
| [architecture.md](architecture.md) | Components and data flow, domains and sign-in, stack, key decisions, running cost |
| [data-sources.md](data-sources.md) | Where each price comes from, per holding; IZ indexation; accrued interest |
| [data-storage.md](data-storage.md) | DynamoDB tables (`market`, `transactions`, `holdings`): items, keys, access patterns |
| [ingestion.md](ingestion.md) | Scheduled daily jobs, valuation, data quality rules |
| [backfill.md](backfill.md) | How history is loaded: triggers and order per source |
| [ui.md](ui.md) | Visualisation: holdings table and charts |
| [development.md](development.md) | Running locally, checking changes in the browser, tests, continuous delivery (every change goes to prod; when to ask first) |
| [tax-foreign-bonds.md](tax-foreign-bonds.md) | Polish tax on foreign bonds at a foreign broker: settled rules (exchange-rate day, sale, coupon, redemption, discount, US/DE withholding) each with its source, open questions, what it means for the app |
| [catalyst.md](catalyst.md) | Catalyst module (proposal): the whole Catalyst bond market with yields, risk premium and liquidity; issuer analysis (CV's methodology: filed reports read by code, 7-dimension scorecard) with an AI agent working through a CLI |
| [catalyst-methodology.md](catalyst-methodology.md) | How a Catalyst bond issuer is judged: identity, reports, statement lines, rule sets, thresholds, refinancing, data confidence, the judgement (moved from CatalystViewer, v1.75) |
| [catalyst-default-calibration.md](catalyst-default-calibration.md) | Testing the scorecard on past Catalyst defaults (Ghelamco, Kemberton, GetBack, Kania, Medius, Gant): what is on dev and prod, the survivors' colours, findings, how to resume |
| [nfr-analysis.md](nfr-analysis.md) | Non-functional review (observability, resilience, performance, security, durability, maintainability): findings and a suggested order of work |
| [reference/ReferenceFeatures.md](reference/ReferenceFeatures.md) | Feature inventory of the Google Sheets tracker the app reproduces (with its Apps Script code) |
| [stories/](stories/) | Implementation plans: [1 Catalyst phase 1](stories/1-catalyst-phase1-plan.md), [2 Catalyst phase 2](stories/2-catalyst-phase2-plan.md), [3 Catalyst premium history](stories/3-catalyst-premium-history-plan.md) |
| [archive/](archive/README.md) | History: the October 2026 road map and outstanding work |
