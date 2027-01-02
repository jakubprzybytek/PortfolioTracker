// Reports and other documents: uploading, storing, a year's lines, and links to the originals.

import { randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { today } from "@portfolio/core";
import type { ParsedFiling } from "@portfolio/core/catalyst/filings/filingParser";
import { DocumentInput, MAX_UPLOAD_BYTES, UploadUrlInput } from "@portfolio/core/catalyst/index";
import { Resource } from "sst";
import { z } from "zod";
import { analysisInputs, analysisOf } from "../../analysis.ts";
import { catalystRepo } from "../../context.ts";
import { storeDocument } from "../../documents.ts";
import { FilingRefused, storeFiling } from "../../filings.ts";
import { isAgent, json, parseBody, pathParam, type Routes, userOf } from "../http.ts";

const s3 = new S3Client({});

const CONTENT_TYPE: Record<"xml" | "zip" | "xhtml" | "pdf", string> = {
  xml: "application/xml",
  zip: "application/zip",
  xhtml: "application/xhtml+xml",
  pdf: "application/pdf",
};

const FilingInput = z
  .object({
    entityId: z.string().min(1).max(40),
    uploadKey: z.string().regex(/^catalyst\/uploads\/[0-9a-f-]{36}$/),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    extension: z.enum(["xml", "zip", "xhtml", "pdf"]),
    fileName: z.string().max(200),
    filing: z
      .object({
        format: z.enum(["krs-xml", "esef", "ifrs-text", "ai-pdf"]),
        scope: z.enum(["single", "group"]),
        periods: z.array(z.object({ periodEnd: z.string(), lines: z.array(z.unknown()) }).passthrough()).min(1),
        checks: z.array(z.string()),
      })
      .passthrough(),
    enteredBy: z.string().max(100).optional(),
    force: z.boolean().optional(),
    dryRun: z.boolean().optional(),
  })
  .strict();

const ReviewInput = z
  .object({ status: z.enum(["parsed", "hand-checked", "flagged"]), note: z.string().max(500).optional() })
  .strict();

export const filingsRoutes = {
  "POST /catalyst/filings/upload-url": async (event) => {
    // Where the CLI puts a report before importing it (API Gateway takes at most 10 MB; ESEF packages run to 30). The
    // size is signed into the URL (content-length), so S3 refuses a file of any other size: none above the limit.
    const body = UploadUrlInput.safeParse(parseBody(event));
    if (!body.success) {
      const size = (parseBody(event) as { size?: unknown } | undefined)?.size;
      if (typeof size === "number" && size > MAX_UPLOAD_BYTES)
        return json(413, {
          error: `The file is ${(size / 1024 / 1024).toFixed(1)} MB; at most ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`,
        });
      return json(400, { error: "body: { size }: the file's size in bytes" });
    }
    const key = `catalyst/uploads/${randomUUID()}`;
    const url = await getSignedUrl(
      s3,
      new PutObjectCommand({ Bucket: Resource.Files.name, Key: key, ContentLength: body.data.size }),
      { expiresIn: 900 },
    );
    return json(200, { key, url });
  },

  "POST /catalyst/filings": async (event) => {
    // A report read on the user's machine: the parsed filing, checked again here and stored (../filings.ts).
    const body = FilingInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const b = body.data;
    try {
      const result = await storeFiling({
        entityId: b.entityId,
        filing: b.filing as unknown as ParsedFiling,
        sha256: b.sha256,
        extension: b.extension,
        contentType: CONTENT_TYPE[b.extension],
        fileName: b.fileName,
        original: { uploadKey: b.uploadKey },
        // The agent's imports are recorded as the agent's, whatever it sends.
        enteredBy: isAgent(event) ? userOf(event) : (b.enteredBy ?? userOf(event)),
        force: b.force ?? false,
        dryRun: b.dryRun ?? false,
      });
      const { rows, ...rest } = result;
      // A dry run also shows the scorecard the company would get with these years.
      let preview: unknown;
      const entity = result.dryRun ? await catalystRepo.getEntity(b.entityId) : undefined;
      if (entity) {
        const stored = (await catalystRepo.listYears(b.entityId)).filter((y) => !result.stored.includes(y.period));
        const a = await analysisOf({ ...entity, financialsEntityId: undefined }, await analysisInputs(today()), [
          ...stored,
          ...rows,
        ]);
        preview = {
          state: a.state,
          ruleSet: a.ruleSet,
          confidence: a.scorecard?.confidence?.level ?? null,
          dimensions:
            a.scorecard?.dimensions.map((d) => ({
              name: d.name,
              signal: d.signal,
              ...(d.trend ? { arrow: d.trend.arrow } : {}),
              metrics: d.metrics.filter((m) => m.scored !== false).map((m) => `${m.name} ${m.formattedValue}`),
            })) ?? [],
        };
      }
      return json(200, {
        ...rest,
        years: rows.map((r) => ({
          period: r.period,
          column: r.column,
          months: r.months,
          figures: Object.fromEntries(Object.entries(r.figures).map(([k, v]) => [k, v?.value])),
        })),
        ...(preview ? { scorecard: preview } : {}),
      });
    } catch (err) {
      if (err instanceof FilingRefused) return json(422, { error: err.message });
      throw err;
    }
  },

  "GET /catalyst/entities/{id}/filings/{sha}": async (event) => {
    // A link to a report's original, valid 15 minutes.
    const id = pathParam(event, "id");
    const sha = pathParam(event, "sha");
    const filing = (await catalystRepo.listFilings(id)).find((f) => f.sha256 === sha);
    if (!filing) return json(404, { error: `No filing ${sha} of ${id}` });
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: Resource.Files.name,
        Key: filing.key,
        ResponseContentDisposition: `inline; filename="${filing.fileName.replace(/["\\]/g, "")}"`,
      }),
      { expiresIn: 900 },
    );
    return json(200, { url, fileName: filing.fileName });
  },

  "GET /catalyst/entities/{id}/years/{period}": async (event) => {
    // A year's statement lines as printed (the Financials tab's full statements, the lines behind a figure).
    const id = pathParam(event, "id");
    const period = pathParam(event, "period");
    const year = (await catalystRepo.listYears(id)).find((y) => y.period === period);
    if (!year) return json(404, { error: `No year ${period} of ${id}` });
    return json(200, {
      period,
      currency: year.currency,
      presentedUnit: year.presentedUnit,
      lines: year.lines,
      figures: year.figures,
    });
  },

  "PUT /catalyst/entities/{id}/years/{period}": async (event) => {
    // Your review of a year: hand-checked (the figures match the printed report) or flagged (something's wrong).
    const id = pathParam(event, "id");
    const period = pathParam(event, "period");
    const body = ReviewInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, { error: 'body: { status: "parsed" | "hand-checked" | "flagged", note?: string }' });
    const year = (await catalystRepo.listYears(id)).find((y) => y.period === period);
    if (!year) return json(404, { error: `No year ${period} of ${id}` });
    const { PK: _p, SK: _s, ...row } = year;
    const review = {
      status: body.data.status,
      ...(body.data.note ? { note: body.data.note } : {}),
      at: new Date().toISOString(),
      by: userOf(event),
    };
    await catalystRepo.putYears([{ ...row, review }]);
    return json(200, { period, review });
  },

  "POST /catalyst/entities/{id}/documents": async (event) => {
    // A document a judgement rests on, uploaded first (filings/upload-url); one already held isn't stored again.
    const id = pathParam(event, "id");
    const body = DocumentInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const { dryRun, sourceUrl, ...b } = body.data;
    try {
      const r = await storeDocument({
        entityId: id,
        ...b,
        ...(sourceUrl ? { sourceUrl } : {}),
        by: userOf(event),
        dryRun: dryRun ?? false,
      });
      const { key: _k, ...document } = r.document;
      return json(r.stored ? 201 : 200, { ...document, stored: r.stored, duplicate: r.duplicate });
    } catch (err) {
      if (err instanceof FilingRefused)
        return json(err.message.startsWith("No company") ? 404 : 422, { error: err.message });
      throw err;
    }
  },

  "GET /catalyst/entities/{id}/documents/{sha}": async (event) => {
    const id = pathParam(event, "id");
    const sha = pathParam(event, "sha");
    const doc = (await catalystRepo.listDocuments(id)).find((d) => d.sha256 === sha);
    if (!doc) return json(404, { error: `No document ${sha} of ${id}` });
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({
        Bucket: Resource.Files.name,
        Key: doc.key,
        ResponseContentDisposition: `inline; filename="${doc.fileName.replace(/["\\]/g, "")}"`,
      }),
      { expiresIn: 900 },
    );
    return json(200, { url, fileName: doc.fileName });
  },
} satisfies Routes;
