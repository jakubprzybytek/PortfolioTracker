// Every route of the Catalyst API, once: infra/catalyst.ts creates them in API Gateway from this list, and
// catalyst/handlers/api.ts must have a handler for each (the type check fails otherwise). No imports here: the SST
// config loads this file.

export const CATALYST_ROUTE_KEYS = [
  "GET /catalyst/bonds",
  "GET /catalyst/signals",
  "GET /catalyst/bonds/{isin}",
  "PUT /catalyst/bonds/{isin}/schedule",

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
  "GET /catalyst/entities/{id}/filings/{sha}",
  "GET /catalyst/entities/{id}/years/{period}",
  "PUT /catalyst/entities/{id}/years/{period}",
  "POST /catalyst/entities/{id}/documents",
  "GET /catalyst/entities/{id}/documents/{sha}",

  "GET /catalyst/work",
  "POST /catalyst/entities/{id}/analyses",
  "POST /catalyst/entities/{id}/figures",
  "POST /catalyst/entities/{id}/known",
  "POST /catalyst/entities/{id}/events",
  "POST /catalyst/entities/{id}/events/{eventId}/retract",
  "GET /catalyst/checklist",
  "PUT /catalyst/checklist/{id}/{year}/{scope}",

  "GET /catalyst/settings/assumptions",
  "PUT /catalyst/settings/assumptions",
  "GET /catalyst/views",
  "PUT /catalyst/views",
  "GET /catalyst/status",

  "GET /catalyst/agent-tokens",
  "POST /catalyst/agent-tokens",
  "DELETE /catalyst/agent-tokens/{id}",
] as const;

export type CatalystRouteKey = (typeof CATALYST_ROUTE_KEYS)[number];
