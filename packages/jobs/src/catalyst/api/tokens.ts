// The agent's tokens as stored: read by their routes and by the check of a request made with one.

import type { FeedToken } from "../../lib/feedToken.ts";
import { AGENT_TOKENS_SETTING, type AgentToken, allTokens, LEGACY_AGENT_TOKEN_SETTING } from "../agentTokens.ts";
import { catalystRepo } from "../context.ts";

/** The agent's tokens in force: the list, and the single token of before while it's in its own setting (agentTokens.ts). */
export async function agentTokens(): Promise<{
  list: AgentToken[] | null;
  legacy: FeedToken | null;
  all: AgentToken[];
}> {
  const [list, legacy] = await Promise.all([
    catalystRepo.getSetting<AgentToken[] | null>(AGENT_TOKENS_SETTING),
    catalystRepo.getSetting<FeedToken | null>(LEGACY_AGENT_TOKEN_SETTING),
  ]);
  return { list: list ?? null, legacy: legacy ?? null, all: allTokens(list, legacy) };
}

/** Stores the list; the legacy token, now in it (or revoked), leaves its own setting. */
export async function saveAgentTokens(list: AgentToken[], hadLegacy: boolean): Promise<void> {
  await catalystRepo.putSetting(AGENT_TOKENS_SETTING, list);
  if (hadLegacy) await catalystRepo.putSetting(LEGACY_AGENT_TOKEN_SETTING, null);
}
