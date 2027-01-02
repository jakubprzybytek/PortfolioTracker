// The Catalyst module's API (/api/catalyst/*, infra/catalyst.ts): the same login and groups as PT's API.
//   GET  /catalyst/status                 what the module holds, its jobs' latest runs, failed requests
//   GET  /catalyst/bonds                  the screen: every listed bond's row with its terms, and the State's curves
//   GET  /catalyst/signals?isins=         the issuers of the bonds held and their scorecards' colours (Buy, hold or sell)
//   GET  /catalyst/bonds/{isin}?from=     one bond: terms, interest periods, sessions and quotes of its main market
//   GET  /catalyst/settings/assumptions   the assumptions in use, the saved ones, the defaults, the retail offers
//   PUT  /catalyst/settings/assumptions   save them ({ reset: true }: back to the defaults); the metrics are recomputed
//   GET  /catalyst/views, PUT /catalyst/views   the saved views of the screen (name + URL parameters)
//   GET  /catalyst/entities[/{id}]        the companies (with their latest judgement's date); one company: scorecard,
//                                         years, filings, judgements, collected figures, track record
//   GET  /catalyst/entities/{id}/prices   its bonds' traded prices since 2017, its events and GPW's measures, the moves after
//   GET  /catalyst/entities/{id}/years/{period}   a year's statement lines as printed
//   GET  /catalyst/entities/{id}/filings/{sha}    a link to a report's original (15 minutes)
//   GET  /catalyst/work                   what needs doing for the companies with AI analysis on (`catalyst work`)
//   POST /catalyst/entities/{id}/analyses|figures|known   a judgement, collected figures, hand-read figures
//   GET  /catalyst/checklist, PUT /catalyst/checklist/{id}/{year}/{scope}   reports to download by hand
//   POST /catalyst/entities/{id}/documents, GET …/documents/{sha}   a company's other documents, and a link to one
//   POST /catalyst/entities/{id}/events, POST …/events/{eventId}/retract   what its reports say about payments
//   PUT  /catalyst/bonds/{isin}/schedule  a bond's amortization schedule, read from its terms of issue
//   GET|POST /catalyst/agent-tokens, DELETE …/{id}   the agent's named tokens (yours only: each shown once, only its
//                                         SHA-256 kept; several at once, one per machine)
//   ANY  /catalyst/agent/{proxy+}         the agent's way in (bearer token): the reads and the writes it may make
//                                         (core/catalyst/agent.ts, AGENT_WRITES), as the routes above
// The routes are in catalyst/api/routes/, one file per topic, listed in catalyst/api/routeKeys.ts.

import { agentMayCall } from "@portfolio/core/catalyst/index";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import { hasAnyGroup } from "../../lib/access.ts";
import { shouldTouch } from "../../lib/feedToken.ts";
import { AGENT_TOKENS_SETTING, LEGACY_AGENT_TOKEN_SETTING, LEGACY_ID, matchToken } from "../agentTokens.ts";
import { type Handler, json } from "../api/http.ts";
import { CATALYST_ROUTE_KEYS, type CatalystRouteKey } from "../api/routeKeys.ts";
import { agentTokensRoutes } from "../api/routes/agentTokens.ts";
import { bondsRoutes } from "../api/routes/bonds.ts";
import { companiesRoutes } from "../api/routes/companies.ts";
import { filingsRoutes } from "../api/routes/filings.ts";
import { judgementsRoutes } from "../api/routes/judgements.ts";
import { namesRoutes } from "../api/routes/names.ts";
import { settingsRoutes } from "../api/routes/settings.ts";
import { agentTokens } from "../api/tokens.ts";
import { catalystRepo } from "../context.ts";

const ACCESS_GROUPS = (process.env["ACCESS_GROUPS"] ?? "portfolio-tracker").split(",");

/** Every route's handler. A route of CATALYST_ROUTE_KEYS without one fails the type check. */
const ROUTES: Record<CatalystRouteKey, Handler> = {
  ...bondsRoutes,
  ...companiesRoutes,
  ...namesRoutes,
  ...filingsRoutes,
  ...judgementsRoutes,
  ...settingsRoutes,
  ...agentTokensRoutes,
};

export async function handler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyResultV2> {
  if (event.routeKey === AGENT_ROUTE) return agentHandler(event);
  if (!hasAnyGroup(event.requestContext.authorizer?.jwt?.claims, ACCESS_GROUPS))
    return json(403, { error: "This account has no access" });
  const handle = Object.hasOwn(ROUTES, event.routeKey) ? ROUTES[event.routeKey as CatalystRouteKey] : undefined;
  if (!handle) return json(404, { error: `No route ${event.routeKey}` });
  try {
    return await handle(event);
  } catch (err) {
    const requestId = event.requestContext.requestId;
    console.error(`${event.routeKey} failed (request ${requestId}):`, err);
    return json(500, { error: `Something went wrong on the server (request ${requestId})` });
  }
}

const AGENT_ROUTE = "ANY /catalyst/agent/{proxy+}";

/** The Catalyst routes as patterns: "GET /catalyst/entities/{id}" matches "GET /catalyst/entities/0000533217". */
const PATTERNS = CATALYST_ROUTE_KEYS.map((key) => {
  const [method, path] = key.split(" ") as [string, string];
  const names: string[] = [];
  const re = new RegExp(
    `^${path.replace(/\{(\w+)\}/g, (_m, n: string) => {
      names.push(n);
      return "([^/]+)";
    })}$`,
  );
  return { key, method, re, names };
});

/**
 * `/catalyst/agent/<route>` with `Authorization: Bearer <agent token>`: the token's hash against the stored one, then
 * the route if the agent may call it (core/catalyst/agent.ts), as `agent (<x-catalyst-by>; <the token's name>)`.
 */
async function agentHandler(event: APIGatewayProxyEventV2WithJWTAuthorizer): Promise<APIGatewayProxyResultV2> {
  const auth = event.headers["authorization"] ?? event.headers["Authorization"] ?? "";
  const token = /^Bearer (\S+)$/.exec(auth)?.[1];
  const list = (await agentTokens()).all;
  const stored = matchToken(token, list);
  if (!stored) return json(401, { error: "Not an agent token in force (make one in the Catalyst settings)" });
  // Only the one field, and only while the entry's hash is still this token's: a put of what was read could bring back
  // a token revoked in between.
  if (shouldTouch(stored)) {
    const at = new Date().toISOString();
    if (stored.id === LEGACY_ID)
      await catalystRepo.setSettingFieldIfHash(LEGACY_AGENT_TOKEN_SETTING, stored.hash, "lastUsedAt", at);
    else
      await catalystRepo.setSettingListFieldIfHash(
        AGENT_TOKENS_SETTING,
        list.indexOf(stored) - (list[0]?.id === LEGACY_ID ? 1 : 0),
        stored.hash,
        "lastUsedAt",
        at,
      );
  }
  const rest = event.rawPath.split("/catalyst/agent/")[1] ?? "";
  const path = `/catalyst/${rest}`;
  const method = event.requestContext.http.method;
  const match = PATTERNS.filter((p) => p.method === method)
    .map((p) => ({ p, m: p.re.exec(path) }))
    .find((x) => x.m);
  if (!match) return json(404, { error: `No route ${method} ${path}` });
  if (!agentMayCall(match.p.key)) return json(403, { error: `The agent token can't call ${match.p.key}` });
  const by = (event.headers["x-catalyst-by"] ?? "").replace(/[^\w .:/()-]/g, "").slice(0, 80) || "unnamed";
  const routed: APIGatewayProxyEventV2WithJWTAuthorizer = {
    ...event,
    routeKey: match.p.key,
    pathParameters: Object.fromEntries(match.p.names.map((n, i) => [n, match.m![i + 1]!])),
    requestContext: {
      ...event.requestContext,
      authorizer: {
        principalId: "agent",
        integrationLatency: 0,
        jwt: { claims: { email: `agent (${by}; ${stored.name})`, agent: "true" }, scopes: [] },
      },
    },
  };
  try {
    return await ROUTES[match.p.key](routed);
  } catch (err) {
    const requestId = event.requestContext.requestId;
    console.error(`agent ${match.p.key} failed (request ${requestId}):`, err);
    return json(500, { error: `Something went wrong on the server (request ${requestId})` });
  }
}
