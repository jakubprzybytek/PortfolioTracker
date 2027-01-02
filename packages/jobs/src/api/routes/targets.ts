// The target share per asset class and per region.

import { type FundRegions, type RegionTargets, RegionTargetsInput, type Targets, TargetsInput } from "@portfolio/core";
import { repo } from "../../lib/context.ts";
import { bodyOf, issuesOf, json, type Routes } from "../http.ts";

/** Where the target allocation is kept (settings). */
const TARGETS_SETTING = "targets";

/** Where the target share per region is kept (settings). */
const REGION_TARGETS_SETTING = "regionTargets";

export const targetsRoutes = {
  "GET /targets": async () => {
    // The target share and band per asset class (road map 8); null until set.
    return json(200, { targets: (await repo.getSetting<Targets>(TARGETS_SETTING)) ?? null });
  },
  "PUT /targets": async ({ event }) => {
    // The targets to keep; { reset: true } removes them.
    const body = bodyOf(event) as Record<string, unknown> | undefined;
    if (body?.["reset"] === true) {
      await repo.deleteSetting(TARGETS_SETTING);
      return json(200, { targets: null });
    }
    const parsed = TargetsInput.safeParse(body);
    if (!parsed.success) return json(400, { error: issuesOf(parsed.error) });
    await repo.putSetting(TARGETS_SETTING, parsed.data);
    return json(200, { targets: parsed.data });
  },
  "GET /regions": async () => {
    // The equity funds' regions (by ISIN, from the instruments) and the target per region (null until set); the app
    // sums them over the latest snapshot's holdings (core/regions).
    const funds: Record<string, FundRegions> = {};
    for (const i of await repo.listInstruments())
      if (i.regions) funds[i.isin] = { regions: i.regions, regionsAsOf: i.regionsAsOf ?? "" };
    return json(200, { funds, targets: (await repo.getSetting<RegionTargets>(REGION_TARGETS_SETTING)) ?? null });
  },
  "PUT /regions/targets": async ({ event }) => {
    // The targets per region to keep; { reset: true } removes them.
    const body = bodyOf(event) as Record<string, unknown> | undefined;
    if (body?.["reset"] === true) {
      await repo.deleteSetting(REGION_TARGETS_SETTING);
      return json(200, { targets: null });
    }
    const parsed = RegionTargetsInput.safeParse(body);
    if (!parsed.success) return json(400, { error: issuesOf(parsed.error) });
    await repo.putSetting(REGION_TARGETS_SETTING, parsed.data);
    return json(200, { targets: parsed.data });
  },
} satisfies Routes;
