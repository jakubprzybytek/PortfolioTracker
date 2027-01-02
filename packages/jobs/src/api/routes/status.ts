// How the jobs ran, and what the data-quality check found.

import { GetQueueAttributesCommand, SQSClient } from "@aws-sdk/client-sqs";
import { Resource } from "sst";
import { jobRuns, repo } from "../../lib/context.ts";
import { JOB_NAMES } from "../../lib/jobs.ts";
import { json, type Routes } from "../http.ts";

const sqs = new SQSClient({});

/** Revaluation requests waiting in the dead-letter queue (null when it can't be read). */
async function deadLetterCount(): Promise<number | null> {
  try {
    const res = await sqs.send(
      new GetQueueAttributesCommand({
        QueueUrl: Resource.ValuationDeadLetter.url,
        AttributeNames: ["ApproximateNumberOfMessages"],
      }),
    );
    return Number(res.Attributes?.["ApproximateNumberOfMessages"] ?? 0);
  } catch (err) {
    console.error(JSON.stringify({ event: "dead-letter count failed", error: String(err) }));
    return null;
  }
}

export const statusRoutes = {
  "GET /status": async () => {
    // Every job's latest run (lib/jobs.ts), and how many revaluations failed 3 times and wait in the dead-letter
    // queue (a later successful run doesn't revalue their range).
    const [runs, deadLetter] = await Promise.all([
      Promise.all(JOB_NAMES.map(async (j) => [j, (await jobRuns(j).latest(j)) ?? null] as const)),
      deadLetterCount(),
    ]);
    return json(200, { now: new Date().toISOString(), jobs: Object.fromEntries(runs), deadLetter });
  },
  "GET /quality": async () => {
    // The latest data-quality report (the `quality` job), or null before its first run.
    return json(200, (await repo.getQualityReport()) ?? null);
  },
} satisfies Routes;
