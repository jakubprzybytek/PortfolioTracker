import { countryFromIsin, countryName } from "@portfolio/core/tax/country";
import { useState } from "react";
import { apiSend } from "../app/api.ts";
import { useTxForm } from "../app/txForm.ts";

/** Issuers' countries offered in the list; the current one is added when it isn't among them. */
const COMMON = [
  "US",
  "DE",
  "FR",
  "GB",
  "IT",
  "ES",
  "NL",
  "AT",
  "BE",
  "IE",
  "LU",
  "FI",
  "PT",
  "GR",
  "SE",
  "DK",
  "NO",
  "CH",
  "PL",
  "CZ",
  "HU",
  "RO",
  "SK",
  "SI",
  "HR",
  "LT",
  "LV",
  "EE",
  "CA",
  "MX",
  "BR",
  "CL",
  "JP",
  "KR",
  "CN",
  "AU",
  "NZ",
  "SG",
  "IL",
  "TR",
  "ZA",
];

/**
 * The issuer's country on the instrument page, for tax (PIT/ZG per country, foreign tax): the ISIN's first two
 * letters by default, marked "(ISIN)"; Eurobonds (XS…) have none and need it set. Choosing the ISIN's again clears it.
 */
export function CountrySelect({ isin, code, value }: { isin: string; code: string; value: string | undefined }) {
  const { saved } = useTxForm();
  const rule = countryFromIsin(isin);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = value ?? rule ?? "";
  const options = [...new Set([...(rule ? [rule] : []), ...(value ? [value] : []), ...COMMON])].sort((a, b) =>
    countryName(a).localeCompare(countryName(b)),
  );
  const change = async (next: string) => {
    setPending(next);
    setError(null);
    try {
      await apiSend("PUT", `/instruments/${isin}/country`, { country: next === "" || next === rule ? null : next });
      saved(`${code}: country ${next ? countryName(next) : "not set"}${next === rule ? " (from the ISIN)" : ""}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(null);
    }
  };
  return (
    <label className="asset-class" title="The issuer's country, for tax">
      <span className="muted">Country</span>
      <select
        value={pending ?? current}
        disabled={pending !== null}
        onChange={(e) => void change(e.target.value)}
        data-testid="country-select"
      >
        {!rule && <option value="">— not set —</option>}
        {options.map((c) => (
          <option key={c} value={c}>
            {countryName(c)} ({c}){c === rule ? " · ISIN" : ""}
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
