// One-off (2026-12): the active foreign bonds at IBKR move to the composite venue FOREIGN-MIX (core/prices/foreignMix.ts,
// docs/data-sources.md "Foreign bonds at IBKR"):
//   - bonds priced from onvista (venue XSTU): venue FOREIGN-MIX, sourceIds { "boerse-frankfurt": "XFRA" } instead of
//     onvista; IBKR's marks stored under XSTU since 2026-12-04 (source ibkr) move to the venue IBKR, so XSTU keeps
//     onvista's closes only;
//   - bonds priced from IBKR alone (venue IBKR: US T-bills): venue FOREIGN-MIX, sourceIds as they are;
//   - then each bond's backfill (IBKR's marks of the last year, the composite series over all its venues' history),
//     which queues the revaluation of the bond.
// Calculated (CALC) and inactive bonds stay as they are.
//   node scripts/foreign-mix-migrate.ts <market table> <backfill function>            # dry run
//   node scripts/foreign-mix-migrate.ts <market table> <backfill function> --write    # writes, then starts the backfills
// Each instrument is only changed if its venue is still the one read.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { FOREIGN_MIX_VENUE, type InstrumentItem, type PriceItem } from "@portfolio/core";

const [market, backfill, flag] = process.argv.slice(2);
if (!market || !backfill)
  throw new Error("Usage: node scripts/foreign-mix-migrate.ts <market table> <backfill function> [--write]");
const write = flag === "--write";
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const lambda = new LambdaClient({});

async function scanAll<T>(params: ConstructorParameters<typeof ScanCommand>[0]): Promise<T[]> {
  const out: T[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(new ScanCommand({ ...params, ExclusiveStartKey: start }));
    out.push(...((res.Items ?? []) as T[]));
    start = res.LastEvaluatedKey;
  } while (start);
  return out;
}

async function prices(isin: string, venue: string): Promise<PriceItem[]> {
  const out: PriceItem[] = [];
  let start: Record<string, unknown> | undefined;
  do {
    const res = await doc.send(
      new QueryCommand({
        TableName: market,
        KeyConditionExpression: "PK = :pk AND begins_with(SK, :px)",
        ExpressionAttributeValues: { ":pk": `INST#${isin}`, ":px": `PX#${venue}#` },
        ExclusiveStartKey: start,
      }),
    );
    out.push(...((res.Items ?? []) as PriceItem[]));
    start = res.LastEvaluatedKey;
  } while (start);
  return out;
}

async function batch(requests: Record<string, unknown>[]) {
  for (let i = 0; i < requests.length; i += 25) {
    let pending: Record<string, unknown>[] | undefined = requests.slice(i, i + 25);
    while (pending?.length) {
      const res = await doc.send(new BatchWriteCommand({ RequestItems: { [market!]: pending } }));
      pending = res.UnprocessedItems?.[market!] as Record<string, unknown>[] | undefined;
    }
  }
}

const bonds = (
  await scanAll<InstrumentItem>({
    TableName: market,
    FilterExpression: "begins_with(PK, :p) AND SK = :m AND #t = :b",
    ExpressionAttributeNames: { "#t": "type" },
    ExpressionAttributeValues: { ":p": "INST#", ":m": "META", ":b": "BOND_IBKR" },
  })
).filter((i) => i.active && (i.venue === "XSTU" || i.venue === "IBKR"));

if (bonds.length === 0) console.log("No active foreign bond on XSTU or IBKR: nothing to do.");
for (const inst of bonds) {
  const { onvista: _onvista, ...rest } = inst.sourceIds;
  const sourceIds = inst.venue === "XSTU" ? { ...rest, "boerse-frankfurt": "XFRA" } : inst.sourceIds;
  const marks = inst.venue === "XSTU" ? (await prices(inst.isin, "XSTU")).filter((p) => p.source === "ibkr") : [];
  const haveIbkr = new Set((await prices(inst.isin, "IBKR")).map((p) => p.date));
  const toMove = marks.filter((p) => !haveIbkr.has(p.date));
  console.log(
    `${inst.code}: venue ${inst.venue} → ${FOREIGN_MIX_VENUE}, sourceIds ${JSON.stringify(inst.sourceIds)} → ${JSON.stringify(sourceIds)}; ` +
      `${marks.length} IBKR marks under XSTU (${marks.map((p) => p.date).join(", ") || "none"}): ${toMove.length} copied to IBKR, all removed from XSTU`,
  );
  if (!write) continue;
  await batch(toMove.map((p) => ({ PutRequest: { Item: { ...p, SK: `PX#IBKR#${p.date}`, venue: "IBKR" } } })));
  await batch(marks.map((p) => ({ DeleteRequest: { Key: { PK: p.PK, SK: p.SK } } })));
  await doc.send(
    new UpdateCommand({
      TableName: market,
      Key: { PK: inst.PK, SK: "META" },
      UpdateExpression: "SET venue = :v, sourceIds = :s, updatedAt = :u",
      ConditionExpression: "venue = :old",
      ExpressionAttributeValues: {
        ":v": FOREIGN_MIX_VENUE,
        ":s": sourceIds,
        ":u": new Date().toISOString(),
        ":old": inst.venue,
      },
    }),
  );
  await lambda.send(
    new InvokeCommand({
      FunctionName: backfill,
      InvocationType: "Event",
      Payload: new TextEncoder().encode(JSON.stringify({ isin: inst.isin })),
    }),
  );
  console.log(`  written; backfill started`);
}
if (!write && bonds.length) console.log("Dry run: add --write to apply.");
