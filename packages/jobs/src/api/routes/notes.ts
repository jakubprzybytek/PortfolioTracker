// Notes.

import { NoteFields, type NoteItem, newNoteId } from "@portfolio/core";
import type { APIGatewayProxyResultV2 } from "aws-lambda";
import { repo } from "../../lib/context.ts";
import { bodyOf, issuesOf, json, type RouteContext, type Routes } from "../http.ts";

const noteOf = ({ PK: _p, SK: _s, GSI1PK: _g, GSI1SK: _h, ...n }: NoteItem) => n;

/** Adds (POST) or changes (PUT) a note. */
async function saveNote({ event, route }: RouteContext): Promise<APIGatewayProxyResultV2> {
  const parsed = NoteFields.safeParse(bodyOf(event));
  if (!parsed.success) return json(400, { error: issuesOf(parsed.error) });
  const now = new Date().toISOString();
  let existing: NoteItem | undefined;
  if (route.startsWith("PUT")) {
    existing = await repo.getNote(event.pathParameters?.["id"] ?? "");
    if (!existing) return json(404, { error: "No such note" });
  }
  const note = {
    ...parsed.data,
    id: existing?.id ?? newNoteId(),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  await repo.putNotes([note]);
  return json(existing ? 200 : 201, note);
}

export const notesRoutes = {
  "GET /notes": async () => {
    // All notes, the last changed first.
    const notes = (await repo.listNotes()).map(noteOf);
    return json(
      200,
      notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
  },
  "POST /notes": saveNote,
  "PUT /notes/{id}": saveNote,
  "DELETE /notes/{id}": async ({ event }) => {
    const existing = await repo.getNote(event.pathParameters?.["id"] ?? "");
    if (!existing) return json(404, { error: "No such note" });
    await repo.deleteNote(existing.id);
    return json(200, noteOf(existing));
  },
} satisfies Routes;
