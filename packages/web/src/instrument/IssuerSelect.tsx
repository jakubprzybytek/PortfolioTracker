import { defaultIssuer, ISSUERS, type Issuer } from "@portfolio/core/allocation/tree";
import { useState } from "react";
import { apiSend } from "../app/api.ts";
import { useTxForm } from "../app/txForm.ts";

const LABELS: Record<Issuer, string> = { GOVERNMENT: "Government", CORPORATE: "Corporate" };

/**
 * A bond's or bond fund's issuer on the instrument page: the rule's (by type; a fund by its name) is marked "(rule)";
 * another choice sets it by hand, choosing the rule's again clears it. A fund whose name doesn't say needs it chosen.
 */
export function IssuerSelect({
  isin,
  code,
  type,
  name,
  value,
}: {
  isin: string;
  code: string;
  type: string;
  name: string;
  value: Issuer | undefined;
}) {
  const { saved } = useTxForm();
  const rule = defaultIssuer({ type, name });
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const change = async (next: string) => {
    setPending(next);
    setError(null);
    try {
      await apiSend("PUT", `/instruments/${isin}/issuer`, { issuer: next === "" || next === rule ? null : next });
      saved(`${code}: issuer ${next ? LABELS[next as Issuer] : "not set"}${next === rule ? " (the rule)" : ""}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(null);
    }
  };
  return (
    <label className="asset-class" title="The issuer in the Dashboard's allocation">
      <span className="muted">Issuer</span>
      <select
        value={pending ?? value ?? rule ?? ""}
        disabled={pending !== null}
        onChange={(e) => void change(e.target.value)}
        data-testid="issuer-select"
      >
        {!rule && <option value="">Not set</option>}
        {ISSUERS.map((i) => (
          <option key={i} value={i}>
            {LABELS[i]}
            {i === rule ? " (rule)" : ""}
          </option>
        ))}
      </select>
      {pending !== null && <span className="spinner" aria-hidden />}
      {error && (
        <span className="error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
