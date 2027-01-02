// Job runs (JOB#<job> / RUN#<startedAt>, docs/data-storage.md): one store per table, so a module with its own table
// (Catalyst, docs/catalyst.md) keeps its jobs' runs there while the Status page and the watchdog read them all.

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { type JobRunItem, keys } from "./items.ts";

/** What the store needs of a DynamoDB document client (the real one, or a fake in tests). */
export interface DocumentSender {
  send(
    command: PutCommand | QueryCommand,
  ): Promise<{ Items?: Record<string, unknown>[]; LastEvaluatedKey?: Record<string, unknown> }>;
}

/** Runs are kept 90 days (DynamoDB TTL). */
export const JOB_RUN_TTL_DAYS = 90;

export class JobRunStore {
  private readonly doc: DocumentSender;
  private readonly table: () => string;

  /** `table`: the table's name, read on every call (a getter, so an unlinked table fails only when used). */
  constructor(doc: DocumentSender, table: () => string) {
    this.doc = doc;
    this.table = table;
  }

  /** A store with its own client, for a table whose other items this code doesn't touch. */
  static forTable(table: () => string): JobRunStore {
    return new JobRunStore(
      DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } }),
      table,
    );
  }

  async put(item: Omit<JobRunItem, "PK" | "SK" | "ttl">, now = Date.now()): Promise<void> {
    const ttl = Math.floor(now / 1000) + JOB_RUN_TTL_DAYS * 86_400;
    await this.doc.send(
      new PutCommand({ TableName: this.table(), Item: { ...keys.jobRun(item.job, item.startedAt), ...item, ttl } }),
    );
  }

  /** The job's runs started at or after `since` (ISO), newest first. */
  async recent(job: string, since: string): Promise<JobRunItem[]> {
    const out: JobRunItem[] = [];
    let ExclusiveStartKey: Record<string, unknown> | undefined;
    do {
      const res = await this.doc.send(
        new QueryCommand({
          TableName: this.table(),
          KeyConditionExpression: "PK = :pk AND SK BETWEEN :from AND :to",
          ExpressionAttributeValues: { ":pk": `JOB#${job}`, ":from": `RUN#${since}`, ":to": "RUN#~" },
          ScanIndexForward: false,
          ExclusiveStartKey,
        }),
      );
      out.push(...((res.Items ?? []) as unknown as JobRunItem[]));
      ExclusiveStartKey = res.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return out;
  }

  /** The job's most recent run (one item read, not its 90 days of runs). */
  async latest(job: string): Promise<JobRunItem | undefined> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table(),
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :run)",
        ExpressionAttributeValues: { ":pk": `JOB#${job}`, ":run": "RUN#" },
        ScanIndexForward: false,
        Limit: 1,
      }),
    );
    return res.Items?.[0] as JobRunItem | undefined;
  }

  /**
   * When the watchdog first found `job` without a single run (JOB#watchdog / SEEN#<job>, next to the watchdog's own
   * runs): a job just added gets its schedule's time to run before it counts as never run. Records `now` the first
   * time. Kept 90 days, like the runs: by then the job has run, or has long been reported.
   */
  async firstSeen(job: string, now = Date.now()): Promise<string> {
    const res = await this.doc.send(
      new QueryCommand({
        TableName: this.table(),
        KeyConditionExpression: "PK = :pk AND SK = :sk",
        ExpressionAttributeValues: { ":pk": "JOB#watchdog", ":sk": `SEEN#${job}` },
      }),
    );
    const seen = res.Items?.[0]?.["seenAt"];
    if (typeof seen === "string") return seen;
    const seenAt = new Date(now).toISOString();
    const ttl = Math.floor(now / 1000) + JOB_RUN_TTL_DAYS * 86_400;
    await this.doc.send(
      new PutCommand({ TableName: this.table(), Item: { PK: "JOB#watchdog", SK: `SEEN#${job}`, job, seenAt, ttl } }),
    );
    return seenAt;
  }
}
