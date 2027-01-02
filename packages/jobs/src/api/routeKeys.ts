// Every route of the API, once: sst.config.ts creates them in API Gateway from this list, and handlers/api.ts must have
// a handler for each (the type check fails otherwise). No imports here: the SST config loads this file.

export const ROUTE_KEYS = [
  "GET /holdings",
  "GET /holdings/history",
  "GET /accounts",

  "GET /portfolio/history",
  "GET /portfolio/years",

  "GET /cash-flows",
  "POST /feed-token",
  "DELETE /feed-token",
  "GET /limits",
  "PUT /limits/{year}",

  "GET /sales",
  "GET /tax",
  "PUT /accounts/{account}/tax-mode",

  "GET /instruments",
  "GET /instruments/lookup",
  "POST /instruments",
  "PUT /instruments/{isin}/asset-class",
  "PUT /instruments/{isin}/country",
  "PUT /instruments/{isin}/issuer",
  "PUT /instruments/{isin}/regions",

  "GET /instruments/{isin}/coupons",
  "POST /instruments/{isin}/coupons",
  "PUT /instruments/{isin}/coupons/{start}",
  "DELETE /instruments/{isin}/coupons/{start}",

  "GET /prices",
  "POST /prices/refresh",
  "GET /instruments/{isin}/prices",
  "POST /instruments/{isin}/prices",
  "DELETE /instruments/{isin}/prices/{date}",

  "GET /indicators",
  "GET /indicators/{id}",

  "GET /transactions",
  "POST /transactions",
  "PUT /transactions/{id}",
  "DELETE /transactions/{id}",
  "GET /transactions/log",
  "GET /instruments/{isin}/transactions",

  "GET /notes",
  "POST /notes",
  "PUT /notes/{id}",
  "DELETE /notes/{id}",

  "GET /hold-sell",
  "PUT /hold-sell/assumptions",
  "GET /upcoming",

  "GET /targets",
  "PUT /targets",
  "GET /regions",
  "PUT /regions/targets",

  "GET /status",
  "GET /quality",
] as const;

export type RouteKey = (typeof ROUTE_KEYS)[number];
