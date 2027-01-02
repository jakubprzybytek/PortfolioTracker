// Money in and out, the spreadsheet feed's token, and the IKE/IKZE limits.

import {
  cashFlows,
  contributionLimits,
  LIMIT_KINDS,
  LIMITS_SETTING,
  moneyFlow,
  setYearLimits,
  today,
  type YearLimit,
} from "@portfolio/core";
import type { APIGatewayProxyResultV2 } from "aws-lambda";
import { repo } from "../../lib/context.ts";
import { FEED_TOKEN_SETTING, type FeedToken, newFeedToken } from "../../lib/feedToken.ts";
import { fxHistoryOf } from "../data.ts";
import { bodyOf, json, type Routes } from "../http.ts";

/** The IKE/IKZE limits per year and what was paid in towards them (core/limits). */
async function limits(): Promise<APIGatewayProxyResultV2> {
  const [txs, limits] = await Promise.all([repo.listTransactions(), repo.getSetting<YearLimit[]>(LIMITS_SETTING)]);
  return json(200, contributionLimits(txs, limits ?? [], Number(today().slice(0, 4)), await fxHistoryOf(txs, today())));
}

export const cashFlowsRoutes = {
  "GET /cash-flows": async ({ q }) => {
    // Deposits and withdrawals per account and month of `?year=` (default this year), and the spreadsheet feed's state.
    // `money`: where the money came from and went, by asset class, over all accounts or the `?account=` alone.
    const year = q["year"] ?? today().slice(0, 4);
    if (!/^\d{4}$/.test(year)) return json(400, { error: "year: four digits" });
    const [txs, instruments, token] = await Promise.all([
      repo.listTransactions(),
      repo.listInstruments(),
      repo.getSetting<FeedToken>(FEED_TOKEN_SETTING),
    ]);
    const fx = await fxHistoryOf(txs, today());
    const report = cashFlows(txs, Number(year), fx);
    return json(200, {
      ...report,
      money: moneyFlow(txs, instruments, Number(year), fx, q["account"] || null),
      feed: token ? { createdAt: token.createdAt, lastUsedAt: token.lastUsedAt ?? null } : null,
    });
  },
  "POST /feed-token": async () => {
    // A new token for the feed, replacing any before it (that one stops working at once); returned only here.
    const { token, stored } = newFeedToken();
    await repo.putSetting(FEED_TOKEN_SETTING, stored);
    return json(201, { token, createdAt: stored.createdAt });
  },
  "DELETE /feed-token": async () => {
    await repo.deleteSetting(FEED_TOKEN_SETTING);
    return json(200, { feed: null });
  },
  "GET /limits": limits,
  "PUT /limits/{year}": async ({ event }) => {
    // A year's limits: { IKE, IKZE }, each a positive number in PLN or null (none); a year with neither is removed.
    const year = Number(event.pathParameters?.["year"]);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return json(400, { error: "year: 2000–2100" });
    const body = (bodyOf(event) ?? {}) as Record<string, unknown>;
    const set: Partial<Record<(typeof LIMIT_KINDS)[number], number | null>> = {};
    for (const k of LIMIT_KINDS) {
      const v = body[k];
      if (v === undefined || v === null) set[k] = null;
      else if (typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1e7) set[k] = Math.round(v * 100) / 100;
      else return json(400, { error: `${k}: a positive amount in PLN, or null` });
    }
    const stored = (await repo.getSetting<YearLimit[]>(LIMITS_SETTING)) ?? [];
    const next = setYearLimits(stored, year, set);
    if (next.length) await repo.putSetting(LIMITS_SETTING, next);
    else await repo.deleteSetting(LIMITS_SETTING);
    return limits();
  },
} satisfies Routes;
