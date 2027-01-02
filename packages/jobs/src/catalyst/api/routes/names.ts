// The issuers' names as listed, and the company each belongs to.

import {
  type AiSwitch,
  entityIdOf,
  type Fetcher,
  KRS_REGISTER,
  krsExtract,
  leiRecords,
  NameLinkInput,
  sameName,
  shortName,
} from "@portfolio/core/catalyst/index";
import { fetchSource } from "../../../lib/http.ts";
import { catalystRepo } from "../../context.ts";
import { type Entity, SwitchInput, stripKeys, switchEntity } from "../data.ts";
import { isAgent, json, parseBody, pathParam, type Routes, userOf } from "../http.ts";

const gleifFetch: Fetcher = (url) => fetchSource(url, { minIntervalMs: 1100 });

/** A company from its LEI (GLEIF's record and, for a Polish one, the KRS extract), made if it isn't known. */
async function entityFromLei(lei: string): Promise<Entity | undefined> {
  const record = (await leiRecords(gleifFetch, [lei])).get(lei);
  if (!record) return undefined;
  const id = entityIdOf(record);
  const known = await catalystRepo.getEntity(id);
  if (known) return stripKeys(known);
  const krs = record.registeredAt === KRS_REGISTER && id === record.registeredAs ? id : null;
  const extract = krs ? await krsExtract(gleifFetch, krs).catch(() => undefined) : undefined;
  const now = new Date().toISOString();
  const entity: Entity = {
    entityId: id,
    shortName: shortName(record.legalName),
    legalName: record.legalName,
    country: record.country,
    krs,
    lei: record.lei,
    leiStatus: record.leiStatus,
    status: record.status,
    legalForm: extract?.legalForm ?? record.legalForm,
    ...(extract ? { pkd: extract.pkd, register: extract.register } : {}),
    createdAt: now,
    updatedAt: now,
  };
  await catalystRepo.putEntities([entity]);
  return entity;
}

/** A switch set on a name before it was linked passes to its company, unless the company has one already. */
async function passSwitch(entityId: string, ai: AiSwitch) {
  const entity = await catalystRepo.getEntity(entityId);
  if (!entity || entity.aiAnalysis) return;
  await catalystRepo.putEntities([{ ...stripKeys(entity), aiAnalysis: ai, updatedAt: new Date().toISOString() }]);
}

export const namesRoutes = {
  "GET /catalyst/names": async () => json(200, { names: (await catalystRepo.listNames()).map(stripKeys) }),

  "PUT /catalyst/names/{name}": async (event) => {
    // Link a listed name to a company (or unlink it), or confirm the link the code made (review → confirmed).
    const name = pathParam(event, "name");
    // The agent's link (with its evidence) is `resolved` when the names agree, else `review` until you confirm it; it
    // can make the company from its LEI (GLEIF and the KRS register, as the identity job does).
    const body = NameLinkInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const agent = isAgent(event);
    if (agent && !body.data.evidence) return json(400, { error: "evidence: the agent says why" });
    const before = await catalystRepo.getName(name);
    let entityId = body.data.entityId === undefined ? (before?.entityId ?? null) : body.data.entityId;
    let entity: Entity | undefined = entityId ? await catalystRepo.getEntity(entityId) : undefined;
    if (!entity && body.data.lei) {
      entity = await entityFromLei(body.data.lei);
      if (!entity) return json(400, { error: `GLEIF has no LEI ${body.data.lei}` });
      if (entityId && entityId !== entity.entityId)
        return json(400, { error: `LEI ${body.data.lei} is company ${entity.entityId}, not ${entityId}` });
      entityId = entity.entityId;
    }
    if (entityId && !entity) return json(400, { error: `No company ${entityId} (give its lei to make it)` });
    const by = userOf(event);
    // The agent linking a name you confirmed to the same company again (e.g. only to add a financing link) keeps it confirmed.
    const kept = agent && before?.status === "confirmed" && before.entityId === entityId;
    const status = !entityId
      ? ("unresolved" as const)
      : !agent || kept
        ? ("confirmed" as const)
        : sameName(name, entity!.legalName)
          ? ("resolved" as const)
          : ("review" as const);
    const item = {
      ...(before ? stripKeys(before) : {}),
      name,
      entityId,
      status,
      evidence: kept
        ? `${before!.evidence}; ${body.data.evidence} (${by})`
        : body.data.evidence
          ? `${body.data.evidence} (${by})`
          : entityId
            ? `${before?.evidence ? `${before.evidence}; ` : ""}confirmed by ${by}`
            : `unlinked by ${by}`,
      updatedAt: new Date().toISOString(),
    };
    await catalystRepo.putNames([item]);
    if (entityId && before?.aiAnalysis) await passSwitch(entityId, before.aiAnalysis);
    return json(200, item);
  },

  "PUT /catalyst/names/{name}/ai": async (event) => {
    // AI analysis for a listed name: on its company when it's linked, else kept on the name until it is.
    const name = pathParam(event, "name");
    const body = SwitchInput.safeParse(parseBody(event));
    if (!body.success) return json(400, { error: "body: { on: boolean }" });
    const before = await catalystRepo.getName(name);
    if (!before) return json(404, { error: `No listed name ${name}` });
    const ai: AiSwitch = { on: body.data.on, by: userOf(event), at: new Date().toISOString() };
    if (before.entityId) return switchEntity(before.entityId, ai);
    await catalystRepo.putNames([{ ...stripKeys(before), aiAnalysis: ai, updatedAt: ai.at }]);
    return json(200, { name, aiAnalysis: ai });
  },
} satisfies Routes;
