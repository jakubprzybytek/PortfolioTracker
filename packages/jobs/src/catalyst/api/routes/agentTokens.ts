// The agent's tokens.

import { AgentTokenInput, addToken, removeToken, viewOf } from "../../agentTokens.ts";
import { json, parseBody, pathParam, type Routes } from "../http.ts";
import { agentTokens, saveAgentTokens } from "../tokens.ts";

export const agentTokensRoutes = {
  "GET /catalyst/agent-tokens": async () => json(200, { tokens: (await agentTokens()).all.map(viewOf) }),

  "POST /catalyst/agent-tokens": async (event) => {
    // A new named token beside the others; the token itself is returned only here.
    const body = AgentTokenInput.safeParse(parseBody(event));
    if (!body.success)
      return json(400, {
        error: `body: ${body.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      });
    const { legacy, all } = await agentTokens();
    const added = addToken(all, body.data.name);
    if ("error" in added) return json(409, { error: added.error });
    await saveAgentTokens(added.list, !!legacy);
    return json(201, { ...viewOf(added.made), token: added.token });
  },

  "DELETE /catalyst/agent-tokens/{id}": async (event) => {
    // Only this token stops working, at once; the others go on.
    const { legacy, all } = await agentTokens();
    const list = removeToken(all, pathParam(event, "id"));
    if (!list) return json(404, { error: "No such token" });
    await saveAgentTokens(list, !!legacy);
    return json(200, { tokens: list.map(viewOf) });
  },
} satisfies Routes;
