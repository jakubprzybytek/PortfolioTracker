// The issuer's country of an instrument, for tax: PIT/ZG is filed per country, and the foreign-tax credit depends on
// the treaty with it. The ISIN's first two letters give it, except for international codes (Eurobonds: XS, EU…), where
// it is set by hand (InstrumentItem.country).

/** ISIN prefixes that aren't a country: international (Euroclear/Clearstream) and EU-level issuers. */
const NOT_A_COUNTRY = new Set(["XS", "XC", "XA", "XB", "XD", "XF", "EU", "QS", "QT", "ZZ"]);

/** The country the ISIN's prefix gives, or undefined when it's not a country (XS…). */
export function countryFromIsin(isin: string): string | undefined {
  const p = isin.slice(0, 2).toUpperCase();
  return /^[A-Z]{2}$/.test(p) && !NOT_A_COUNTRY.has(p) ? p : undefined;
}

/** The instrument's country: set by hand, else from the ISIN; undefined when neither gives one. */
export const countryOf = (i: { isin: string; country?: string }): string | undefined =>
  i.country ?? countryFromIsin(i.isin);

const names =
  typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["en"], { type: "region" }) : undefined;

/** "US" → "United States"; the code itself when unknown. */
export function countryName(code: string | undefined): string {
  if (!code) return "country not set";
  try {
    return names?.of(code) ?? code;
  } catch {
    return code;
  }
}
