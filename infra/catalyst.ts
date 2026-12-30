// The Catalyst module (docs/catalyst.md, docs/stories/1-catalyst-phase1-plan.md): the whole Catalyst bond market, apart from the
// portfolio. Its own table, a FIFO queue for the work that doesn't come from a schedule (metrics, backfill), the worker
// that runs it, and the module's API routes on PT's API. Called from sst.config.ts with what it shares.

import { JOBS } from "../packages/jobs/src/lib/jobs.ts";

const WARSAW = "Europe/Warsaw";

export interface CatalystShared {
  /** PT's function settings (memory, architecture, logs, timeout), without its table links. */
  defaults: Pick<sst.aws.FunctionArgs, "timeout" | "memory" | "architecture" | "logging">;
  /** What every function may use: the files bucket and, on prod, the alerts topic. */
  link: unknown[];
  alerts?: sst.aws.SnsTopic;
  /** PT's market table: the worker reads the retail-bond series on offer (SERIES#…) and nothing else. */
  market: { name: $util.Input<string>; arn: $util.Input<string> };
  /** The site, for the daily report's links. */
  appUrl?: string;
  /** Where the daily report goes (prod: the `AlertEmail` secret); none: it's logged, not sent. */
  reportTo?: $util.Input<string>;
}

/** The daily report's sender: CatalystViewer's domain, verified in SES (eu-west-1). */
const REPORT_FROM = "Portfolio Tracker <notifications@catalyst-sender.albedoonline.com>";

/** The table, the queue and its worker; and what PT's watchdog and Status page need to read the Catalyst job runs. */
export function catalystModule({ defaults, link, alerts, market, appUrl, reportTo }: CatalystShared) {
  const prod = $app.stage === "prod";

  // --- storage ---------------------------------------------------------------------------------
  // One table, same key schema as PT's (docs/catalyst.md, "Storage"); job runs expire by TTL.
  const table = new sst.aws.Dynamo("Catalyst", {
    fields: { PK: "string", SK: "string", GSI1PK: "string", GSI1SK: "string" },
    primaryIndex: { hashKey: "PK", rangeKey: "SK" },
    globalIndexes: { GSI1: { hashKey: "GSI1PK", rangeKey: "GSI1SK" } },
    ttl: "ttl",
    deletionProtection: prod,
    transform: {
      table: (args) => {
        args.pointInTimeRecovery = { enabled: true };
      },
    },
  });

  // --- queue and worker ------------------------------------------------------------------------
  // One message group: messages run one at a time, in order. Up to 10 waiting make one run (the worker merges the
  // metrics requests among them), so a burst of writes recomputes once. 3 failures → the dead-letter queue (14 days).
  const deadLetter = new sst.aws.Queue("CatalystDeadLetter", { fifo: true, transform: { queue: { messageRetentionSeconds: 14 * 24 * 3600 } } });
  const queue = new sst.aws.Queue("CatalystQueue", { fifo: true, visibilityTimeout: "16 minutes", dlq: { queue: deadLetter.arn, retry: 3 } });
  const worker = new sst.aws.Function("CatalystWorker", {
    ...defaults,
    handler: "packages/jobs/src/catalyst/handlers/worker.handler",
    timeout: "15 minutes",
    // CPU grows with memory: the metrics read ~1,000 bonds' sessions and compute their yields.
    memory: "1 GB",
    link: [...link, table, queue],
    environment: { MARKET_TABLE: market.name },
    permissions: [{ actions: ["dynamodb:GetItem"], resources: [market.arn], conditions: [{ test: "ForAllValues:StringLike", variable: "dynamodb:LeadingKeys", values: ["SERIES#*"] }] }],
  });
  queue.subscribe(worker.arn, { batch: { size: 10 } });

  if (alerts)
    new aws.cloudwatch.MetricAlarm("CatalystDeadLetterNotEmpty", {
      // Named with the app's prefix: the deploy role may only create alarms named so (infra/github/README.md).
      name: `portfolio-tracker-${$app.stage}-catalyst-dead-letter`,
      alarmActions: [alerts.arn],
      okActions: [alerts.arn],
      treatMissingData: "notBreaching",
      evaluationPeriods: 1,
      period: 300,
      alarmDescription: "A Catalyst request (metrics or backfill) failed 3 times and waits in the dead-letter queue (kept 14 days)",
      namespace: "AWS/SQS",
      metricName: "ApproximateNumberOfMessagesVisible",
      dimensions: { QueueName: deadLetter.nodes.queue.name },
      statistic: "Maximum",
      comparisonOperator: "GreaterThanThreshold",
      threshold: 0,
    });

  // --- scheduled jobs (docs/catalyst.md, "Jobs") -----------------------------------------------
  const job = (handler: string, timeout: "5 minutes" | "15 minutes" = "5 minutes") => ({ ...defaults, handler, timeout, link: [...link, table, queue] });
  // The daily file: in the evening (GPW publishes it between about 19:00 and 20:00: 19:03 on 2026-11-04, 19:51 on
  // 11-05), and a morning recheck (a file published late, a day missed).
  new sst.aws.CronV2("CatalystDaily", { function: job("packages/jobs/src/catalyst/handlers/daily.handler"), schedule: JOBS["catalyst-daily"].schedules.CatalystDaily, timezone: WARSAW, retries: 2 });
  // Names short enough that "portfolio-tracker-<stage>-<Name>HandlerFunction-<8>" fits Lambda's 64 characters: a
  // longer one is cut ("portfolio-track-…") and the deploy role, limited to portfolio-tracker-*, can't create it.
  new sst.aws.CronV2("CatalystRecheck", { function: job("packages/jobs/src/catalyst/handlers/daily.handler"), schedule: JOBS["catalyst-daily"].schedules.CatalystRecheck, timezone: WARSAW, event: { morning: true }, retries: 2 });

  // The order books at the end of the session (17:20, after the closing auction), and early the next morning in case
  // the evening run missed it (07:45, before the pre-opening: the pages still show the last session).
  new sst.aws.CronV2("CatalystQuotes", { function: job("packages/jobs/src/catalyst/handlers/quotes.handler"), schedule: JOBS["catalyst-quotes"].schedules.CatalystQuotes, timezone: WARSAW, retries: 2 });
  new sst.aws.CronV2("CatalystQuotesAm", { function: job("packages/jobs/src/catalyst/handlers/quotes.handler"), schedule: JOBS["catalyst-quotes"].schedules.CatalystQuotesAm, timezone: WARSAW, event: { morning: true }, retries: 2 });

  // Bond terms from obligacje.pl: bonds without terms (150 a run, 2 s apart), floating rates a week into a new period.
  new sst.aws.CronV2("CatalystTerms", { function: job("packages/jobs/src/catalyst/handlers/terms.handler", "15 minutes"), schedule: JOBS["catalyst-terms"].schedules.CatalystTerms, timezone: WARSAW, retries: 2 });

  // GPW's suspensions and exclusions and Catalyst's markings: why bonds stop trading early (one request per page).
  new sst.aws.CronV2("CatalystExits", { function: job("packages/jobs/src/catalyst/handlers/exits.handler"), schedule: JOBS["catalyst-exits"].schedules.CatalystExits, timezone: WARSAW, retries: 2 });

  // The daily report of bonds that joined or left the market, after the terms (09:30) and GPW's measures (10:00). It
  // may send e-mail only on the stage that has a recipient (prod); identity/* as CatalystViewer: while SES is in its
  // sandbox, the recipient's verified identity is checked too.
  new sst.aws.CronV2("CatalystReport", {
    function: {
      ...job("packages/jobs/src/catalyst/handlers/report.handler"),
      environment: { APP_URL: appUrl ?? "", REPORT_FROM, ...(reportTo ? { REPORT_TO: reportTo } : {}) },
      permissions: reportTo ? [{ actions: ["ses:SendEmail"], resources: [$interpolate`arn:aws:ses:${aws.getRegionOutput().name}:${aws.getCallerIdentityOutput().accountId}:identity/*`] }] : [],
    },
    schedule: JOBS["catalyst-report"].schedules.CatalystReport,
    timezone: WARSAW,
    retries: 2,
  });

  // PT's watchdog and Status page list the Catalyst jobs too: they may read the job runs (JOB#…) of this table only.
  const seriesReader = {
    environment: { MARKET_TABLE: market.name },
    permissions: [{ actions: ["dynamodb:GetItem"], resources: [market.arn], conditions: [{ test: "ForAllValues:StringLike", variable: "dynamodb:LeadingKeys", values: ["SERIES#*"] }] }],
  };

  // The monthly backup of what exists nowhere else (settings, companies and names, years, filings, judgements, documents,
  // known answers, the checklist): exports/<date>/catalyst/ in the files bucket.
  new sst.aws.CronV2("CatalystExport", { function: job("packages/jobs/src/catalyst/handlers/export.handler"), schedule: JOBS["catalyst-export"].schedules.CatalystExport, timezone: WARSAW, retries: 2 });

  const jobRunsReader = {
    environment: { CATALYST_TABLE: table.name },
    permissions: [{ actions: ["dynamodb:Query"], resources: [table.arn], conditions: [{ test: "ForAllValues:StringLike", variable: "dynamodb:LeadingKeys", values: ["JOB#*"] }] }],
  };

  // PT's data-quality check reads the bonds' sessions (D#…, the daily file's public market data): a day listed without a
  // trade is not a missing price; and the suspensions in force (EXITS). Those items only, read only.
  const sessionsReader = {
    environment: { CATALYST_TABLE: table.name },
    permissions: [{ actions: ["dynamodb:Query", "dynamodb:GetItem"], resources: [table.arn], conditions: [{ test: "ForAllValues:StringLike", variable: "dynamodb:LeadingKeys", values: ["BOND#*", "EXITS"] }] }],
  };

  return { table, queue, deadLetter, worker, jobRunsReader, seriesReader, sessionsReader };
}

/** The module's API routes on PT's API (same login and groups). */
export function catalystApi(
  { table, queue, deadLetter, seriesReader }: ReturnType<typeof catalystModule>,
  { defaults, link, api, auth, accessGroups }: CatalystShared & { api: sst.aws.ApiGatewayV2; auth: sst.aws.ApiGatewayV2RouteArgs; accessGroups: string },
) {
  // One function behind every route: one warm container instead of a cold start per route (each route had its own
  // function, the same bundle). 2 GB for the CPU (it grows with memory): the routes are CPU-bound, unmarshalling the
  // lists and making many small queries; on dev 2 GB took 0.4-0.45x the time of 1 GB (screen 0.97 -> 0.41 s, work
  // 2.0 -> 0.9 s), so about the same cost in GB-seconds.
  const apiFunction = new sst.aws.Function("CatalystApi", {
    ...defaults,
    handler: "packages/jobs/src/catalyst/handlers/api.handler",
    timeout: "30 seconds",
    memory: "2 GB",
    link: [...link, table, queue, deadLetter],
    environment: { ACCESS_GROUPS: accessGroups, ...seriesReader.environment },
    permissions: seriesReader.permissions,
  });
  for (const route of [
    "GET /catalyst/status",
    "GET /catalyst/bonds",
    "GET /catalyst/signals",
    "GET /catalyst/bonds/{isin}",
    "GET /catalyst/settings/assumptions",
    "PUT /catalyst/settings/assumptions",
    "GET /catalyst/views",
    "PUT /catalyst/views",
    "GET /catalyst/entities",
    "GET /catalyst/entities/{id}",
    "GET /catalyst/entities/{id}/prices",
    "PUT /catalyst/entities/{id}",
    "PUT /catalyst/entities/{id}/ai",
    "GET /catalyst/names",
    "PUT /catalyst/names/{name}",
    "PUT /catalyst/names/{name}/ai",
    "POST /catalyst/filings/upload-url",
    "POST /catalyst/filings",
    "GET /catalyst/entities/{id}/years/{period}",
    "PUT /catalyst/entities/{id}/years/{period}",
    "GET /catalyst/entities/{id}/filings/{sha}",
    "GET /catalyst/work",
    "POST /catalyst/entities/{id}/analyses",
    "POST /catalyst/entities/{id}/figures",
    "POST /catalyst/entities/{id}/known",
    "GET /catalyst/checklist",
    "PUT /catalyst/checklist/{id}/{year}/{scope}",
    "POST /catalyst/entities/{id}/documents",
    "GET /catalyst/entities/{id}/documents/{sha}",
    "POST /catalyst/entities/{id}/events",
    "POST /catalyst/entities/{id}/events/{eventId}/retract",
    "PUT /catalyst/bonds/{isin}/schedule",
    "GET /catalyst/agent-tokens",
    "POST /catalyst/agent-tokens",
    "DELETE /catalyst/agent-tokens/{id}",
  ])
    api.route(route, apiFunction.arn, auth);
  // The agent's way in: no Cognito login; the function checks the agent token and what it may call (N7).
  api.route("ANY /catalyst/agent/{proxy+}", apiFunction.arn);
}
