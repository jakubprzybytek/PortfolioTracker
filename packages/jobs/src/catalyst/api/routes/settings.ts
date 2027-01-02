// The assumptions, the saved views, and the module's status.

import { GetQueueAttributesCommand, SQSClient } from "@aws-sdk/client-sqs";
import { today } from "@portfolio/core";
import {
  type CatalystAssumptions,
  CatalystAssumptionsInput,
  type CatalystViews,
  CatalystViewsInput,
  catalystAssumptions,
} from "@portfolio/core/catalyst/index";
import { Resource } from "sst";
import { jobRuns } from "../../../lib/context.ts";
import { JOB_NAMES, jobTable } from "../../../lib/jobs.ts";
import { catalystRepo, queueCatalyst } from "../../context.ts";
import { ASSUMPTIONS_SETTING, offersOn, VIEWS_SETTING } from "../../metrics.ts";
import { json, type Routes } from "../http.ts";

const sqs = new SQSClient({});

/** Requests that failed 3 times and wait in the dead-letter queue (null when it can't be read). */
async function deadLetterCount(): Promise<number | null> {
  try {
    const res = await sqs.send(
      new GetQueueAttributesCommand({
        QueueUrl: Resource.CatalystDeadLetter.url,
        AttributeNames: ["ApproximateNumberOfMessages"],
      }),
    );
    return Number(res.Attributes?.["ApproximateNumberOfMessages"] ?? 0);
  } catch (err) {
    console.error(JSON.stringify({ event: "dead-letter count failed", error: String(err) }));
    return null;
  }
}

async function assumptionsNow() {
  const date = (await catalystRepo.latestDay())?.date ?? today();
  const [saved, offers] = await Promise.all([
    catalystRepo.getSetting<Partial<CatalystAssumptions>>(ASSUMPTIONS_SETTING),
    offersOn(date),
  ]);
  const { defaults, assumptions } = catalystAssumptions(saved, offers);
  return {
    assumptions,
    defaults,
    saved: saved ?? null,
    offers: offers.map((o) => ({
      series: o.series,
      kind: o.kind,
      termMonths: o.termMonths,
      firstRate: o.rates[0] ?? null,
      margin: o.margin ?? null,
    })),
  };
}

export const settingsRoutes = {
  "GET /catalyst/settings/assumptions": async () => json(200, await assumptionsNow()),

  "PUT /catalyst/settings/assumptions": async (event) => {
    let body: unknown;
    try {
      body = JSON.parse(event.body ?? "{}");
    } catch {
      return json(400, { error: "body: not JSON" });
    }
    if ((body as { reset?: unknown }).reset === true) {
      await catalystRepo.putSetting(ASSUMPTIONS_SETTING, null);
    } else {
      const parsed = CatalystAssumptionsInput.safeParse(body);
      if (!parsed.success)
        return json(400, {
          error: parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "),
        });
      if (parsed.data.alternative === "rate" && parsed.data.altRate === undefined)
        return json(400, { error: "altRate: needed with the alternative 'rate'" });
      await catalystRepo.putSetting(ASSUMPTIONS_SETTING, parsed.data);
    }
    await queueCatalyst({ kind: "metrics" });
    return json(200, await assumptionsNow());
  },

  "GET /catalyst/views": async () =>
    json(200, { views: (await catalystRepo.getSetting<CatalystViews>(VIEWS_SETTING)) ?? [] }),

  "PUT /catalyst/views": async (event) => {
    let body: unknown;
    try {
      body = JSON.parse(event.body ?? "{}");
    } catch {
      return json(400, { error: "body: not JSON" });
    }
    const parsed = CatalystViewsInput.safeParse((body as { views?: unknown }).views);
    if (!parsed.success)
      return json(400, { error: parsed.error.issues.map((i) => `views.${i.path.join(".")}: ${i.message}`).join("; ") });
    await catalystRepo.putSetting(VIEWS_SETTING, parsed.data);
    return json(200, { views: parsed.data });
  },

  "GET /catalyst/status": async () => {
    // How many bonds the module holds, the latest run of each of its jobs, and failed requests.
    const jobs = JOB_NAMES.filter((j) => jobTable(j) === "catalyst");
    const [bonds, runs, deadLetter] = await Promise.all([
      catalystRepo.countBonds(),
      Promise.all(jobs.map(async (j) => [j, (await jobRuns(j).latest(j)) ?? null] as const)),
      deadLetterCount(),
    ]);
    return json(200, { bonds, jobs: Object.fromEntries(runs), deadLetter });
  },
} satisfies Routes;
