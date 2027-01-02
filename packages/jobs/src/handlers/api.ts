// HTTP API for the UI (see docs/ui.md): one function behind every route. The routes are in api/routes/, one file per
// topic, and listed in api/routeKeys.ts. Every route needs a Cognito login (checked by API Gateway) in one of the
// stage's access groups (checked here). The one route without a login, the spreadsheet feed, is a function of its own
// (feed.ts).

import { createHash } from "node:crypto";
import { addDays, today } from "@portfolio/core";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import { BadRequest, dateParam, ISIN, json, type Route } from "../api/http.ts";
import type { RouteKey } from "../api/routeKeys.ts";
import { cashFlowsRoutes } from "../api/routes/cashFlows.ts";
import { couponsRoutes } from "../api/routes/coupons.ts";
import { holdingsRoutes } from "../api/routes/holdings.ts";
import { holdSellRoutes } from "../api/routes/holdSell.ts";
import { indicatorsRoutes } from "../api/routes/indicators.ts";
import { instrumentsRoutes } from "../api/routes/instruments.ts";
import { notesRoutes } from "../api/routes/notes.ts";
import { performanceRoutes } from "../api/routes/performance.ts";
import { pricesRoutes } from "../api/routes/prices.ts";
import { statusRoutes } from "../api/routes/status.ts";
import { targetsRoutes } from "../api/routes/targets.ts";
import { taxRoutes } from "../api/routes/tax.ts";
import { transactionsRoutes } from "../api/routes/transactions.ts";
import { hasAnyGroup } from "../lib/access.ts";

/** Comma-separated, set per stage in sst.config.ts (accessGroups). */
const ACCESS_GROUPS = (process.env["ACCESS_GROUPS"] ?? "portfolio-tracker").split(",");

/** Every route's handler. A route of ROUTE_KEYS without one fails the type check. */
const ROUTES: Record<RouteKey, Route> = {
  ...holdingsRoutes,
  ...performanceRoutes,
  ...cashFlowsRoutes,
  ...taxRoutes,
  ...instrumentsRoutes,
  ...couponsRoutes,
  ...pricesRoutes,
  ...indicatorsRoutes,
  ...transactionsRoutes,
  ...notesRoutes,
  ...holdSellRoutes,
  ...targetsRoutes,
  ...statusRoutes,
};

/**
 * Every response: no caching by proxies, and a GET's 200 gets an ETag of its body; asked again with it, an unchanged
 * answer is a bodiless 304 instead of the whole JSON. The site sends it as `x-if-none-match` (web/src/app/api.ts):
 * CloudFront, caching nothing for /api, drops a standard If-None-Match before it reaches here.
 */
export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyResultV2> {
  const res = (await respond(event)) as Exclude<APIGatewayProxyResultV2, string>;
  const headers = { ...res.headers, "cache-control": "private, no-cache" };
  if (event.requestContext.http.method !== "GET" || res.statusCode !== 200 || typeof res.body !== "string")
    return { ...res, headers };
  const etag = `"${createHash("sha256").update(res.body).digest("base64url").slice(0, 27)}"`;
  // CloudFront compresses the answer and makes the ETag weak (W/"…"), which the browser sends back as it is.
  const asked = [event.headers["if-none-match"], event.headers["x-if-none-match"]]
    .flatMap((h) => (h ?? "").split(","))
    .map((t) => t.trim().replace(/^W\//, ""));
  if (asked.includes(etag)) return { statusCode: 304, headers: { ...headers, etag } };
  return { ...res, headers: { ...headers, etag } };
}

async function respond(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyResultV2> {
  if (!hasAnyGroup(event.requestContext.authorizer?.jwt?.claims, ACCESS_GROUPS))
    return json(403, { error: "This account has no access" });
  const route = event.routeKey; // e.g. "GET /holdings"
  const q = event.queryStringParameters ?? {};
  const isin = event.pathParameters?.["isin"];

  try {
    const from = q["from"] ? dateParam(q, "from") : addDays(today(), -365);
    const to = q["to"] ? dateParam(q, "to") : today();
    const handle = Object.hasOwn(ROUTES, route) ? ROUTES[route as RouteKey] : undefined;
    if (!handle) return json(404, { error: `No route ${route}` });
    // Path parameters checked once for every route that has them (the handlers narrow the type again).
    if (route.includes("{isin}") && !(isin && ISIN.test(isin))) return json(400, { error: "Invalid ISIN" });
    return await handle({ event, q, isin, from, to, route });
  } catch (err) {
    if (err instanceof BadRequest) return json(400, { error: err.message });
    // The details (table names, SDK messages) stay in the log; the browser gets the request id to find them.
    const requestId = event.requestContext.requestId;
    console.error(`${route} failed (request ${requestId}):`, err);
    return json(500, { error: `Something went wrong on the server (request ${requestId})` });
  }
}
