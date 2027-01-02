import type { ReviewRow } from "@portfolio/core";
import { type IssuerRisk, riskRulesOf, withRisk } from "@portfolio/core/holdsell/risk";
import { useMemo } from "react";
import { useApi } from "../app/useApi.ts";
import type { HoldSellResponse } from "./HoldSellView.tsx";

/**
 * Buy, hold or sell's verdicts with the risk counted (core/holdsell/risk.ts): the yields from PT's API, the corporate
 * bonds' issuers from Catalyst's. Nothing until both have answered, so a "buy more" never shows and then goes; when
 * Catalyst can't be asked, corporate bonds aren't "buy more".
 */
export function useVerdicts(wanted = true) {
  const base = useApi<Omit<HoldSellResponse, "rows"> & { rows: ReviewRow[] }>(wanted ? "/hold-sell" : null);
  const isins = [...new Set((base.data?.rows ?? []).filter((r) => r.type === "BOND_CORPORATE").map((r) => r.isin))]
    .sort()
    .slice(0, 60);
  const issuers = useApi<{ signals: IssuerRisk[] }>(isins.length ? "/catalyst/signals" : null, {
    isins: isins.join(","),
  });
  const waiting = isins.length > 0 && !issuers.data && !issuers.error;
  const data = useMemo(
    (): HoldSellResponse | undefined =>
      base.data && !waiting
        ? {
            ...base.data,
            rows: withRisk(
              base.data.rows,
              isins.length ? issuers.data?.signals : [],
              riskRulesOf(base.data.assumptions),
            ),
          }
        : undefined,
    [base.data, issuers.data, waiting, isins.length],
  );
  return { data, error: base.error, loading: base.loading || waiting };
}
