// What every route shares: its type, the answers, and reading the request.

import { ACCOUNT_NAME, type IsoDate } from "@portfolio/core";
import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import type { RouteKey } from "./routeKeys.ts";

/** What a route gets: the request, its query, the ISIN in the path and the date range asked for. */
export interface RouteContext {
  event: APIGatewayProxyEventV2WithJWTAuthorizer;
  q: Record<string, string | undefined>;
  isin: string | undefined;
  from: IsoDate;
  to: IsoDate;
  route: string;
}
export type Route = (c: RouteContext) => Promise<APIGatewayProxyResultV2>;
/** One topic's routes (api/routes/*.ts): only routes in ROUTE_KEYS. */
export type Routes = Partial<Record<RouteKey, Route>>;

export const json = (status: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/** What's wrong with a body, from its schema's issues: "field: message; …". */
export const issuesOf = (error: { issues: { path: PropertyKey[]; message: string }[] }): string =>
  error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ");

/** A request the API refuses with a 400 and this message, wherever it's found. */
export class BadRequest extends Error {}

/** A query parameter that must be a date (YYYY-MM-DD); anything else is a 400. */
export function dateParam(q: Record<string, string | undefined>, name: string): IsoDate {
  const v = q[name];
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))
    throw new BadRequest(`?${name}= must be a date (YYYY-MM-DD)`);
  return v as IsoDate;
}

/** An account name from the query: as the transaction schema allows (no "#", which separates key parts). */
export function accountParam(q: Record<string, string | undefined>): string | undefined {
  const v = q["account"];
  if (v !== undefined && !ACCOUNT_NAME.test(v)) throw new BadRequest("?account= isn't a valid account name");
  return v;
}

/** Who made a change: the Cognito user name, else its sub. */
export const userOf = (event: APIGatewayProxyEventV2WithJWTAuthorizer): string => {
  const claims = event.requestContext.authorizer?.jwt?.claims ?? {};
  return String(claims["username"] ?? claims["cognito:username"] ?? claims["sub"] ?? "unknown");
};

/** JSON body of a POST/PUT (API Gateway may pass it base64-encoded); not JSON → 400. */
export const bodyOf = (event: APIGatewayProxyEventV2WithJWTAuthorizer): unknown => {
  if (!event.body) return undefined;
  try {
    return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body);
  } catch {
    throw new BadRequest("The request body isn't valid JSON");
  }
};
