// What every Catalyst route shares: its type, the answers, and reading the request.

import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import type { CatalystRouteKey } from "./routeKeys.ts";

export const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

export const json = (status: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export function parseBody(event: APIGatewayProxyEventV2WithJWTAuthorizer): unknown {
  try {
    return JSON.parse(event.body ?? "{}");
  } catch {
    return undefined;
  }
}

/** Who made a change: the e-mail in the login token, else its user name. */
export function userOf(event: APIGatewayProxyEventV2WithJWTAuthorizer): string {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  return String(claims["email"] ?? claims["username"] ?? claims["cognito:username"] ?? claims["sub"] ?? "unknown");
}

/** A path parameter, decoded (names carry spaces and Polish letters). */
export function pathParam(event: APIGatewayProxyEventV2WithJWTAuthorizer, key: string): string {
  const raw = event.pathParameters?.[key] ?? "";
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** A request made through the agent token. */
export const isAgent = (event: APIGatewayProxyEventV2WithJWTAuthorizer) =>
  event.requestContext.authorizer?.jwt?.claims?.["agent"] === "true";

export type Handler = (event: APIGatewayProxyEventV2WithJWTAuthorizer) => Promise<APIGatewayProxyResultV2>;

/** One topic's routes (catalyst/api/routes/*.ts): only routes in CATALYST_ROUTE_KEYS. */
export type Routes = Partial<Record<CatalystRouteKey, Handler>>;
