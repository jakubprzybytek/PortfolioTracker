import { useState } from "react";
import { API_URL, apiSend } from "../app/api.ts";
import { fmtTime } from "../ui/format.ts";

/** The spreadsheet feed's token: when it was made and last used (the token itself is shown only when made). */
export type Feed = { createdAt: string; lastUsedAt: string | null } | null;

/** The feed's URL for IMPORTDATA: on the site's own domain (the Router passes /api to the API). */
export const feedUrl = (token: string, year: string) => {
  const url = new URL(`${API_URL}/feeds/cash-flows.csv`, window.location.origin);
  url.searchParams.set("year", year);
  url.searchParams.set("token", token);
  return url.toString();
};

/**
 * The spreadsheet link: create one (its token is shown only then, in a ready IMPORTDATA formula), replace it or
 * revoke it; replacing and revoking ask first, since the spreadsheet using the old link stops getting figures.
 */
export function FeedPanel({ year, feed, onChange }: { year: string; feed: Feed | undefined; onChange: () => void }) {
  const [made, setMade] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"replace" | "revoke" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setConfirm(null);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const create = () =>
    run(async () => {
      const r = await apiSend<{ token: string }>("POST", "/feed-token");
      setMade(r.token);
      setCopied(false);
    });
  const revoke = () =>
    run(async () => {
      await apiSend("DELETE", "/feed-token");
      setMade(null);
    });
  const formula = made ? `=IMPORTDATA("${feedUrl(made, year)}")` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(formula);
      setCopied(true);
    } catch {
      setError("Couldn't copy: select the formula and copy it.");
    }
  };

  return (
    <section className="panel cf-feed" data-testid="cf-feed">
      <h3>Spreadsheet link</h3>
      <p className="muted">
        The table above as CSV, for a spreadsheet: paste the formula into a cell and the summary (a header, the total,
        one row per account) fills in from there. Anyone with the link can read these figures, so share the spreadsheet
        with care.
      </p>
      {feed === undefined && <p className="muted">Loading…</p>}
      {feed === null && !made && <p data-testid="cf-feed-state">No link.</p>}
      {feed && (
        <p data-testid="cf-feed-state">
          Link created {fmtTime(feed.createdAt)},{" "}
          {feed.lastUsedAt ? `last used ${fmtTime(feed.lastUsedAt)}` : "not used yet"}.
        </p>
      )}
      {made && (
        <div className="cf-made">
          <div className="cf-formula">
            <input
              readOnly
              value={formula}
              onFocus={(e) => e.target.select()}
              aria-label="IMPORTDATA formula"
              data-testid="cf-formula"
            />
            <button type="button" className="primary" onClick={() => void copy()} data-testid="cf-copy">
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="muted">
            Shown only now: the app keeps only a fingerprint of it. For {year}; change the year in the formula for
            another.
          </p>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="cf-buttons">
        {confirm ? (
          <>
            <span>The spreadsheet using the current link stops getting figures.</span>
            <button
              type="button"
              className="danger"
              onClick={() => void (confirm === "replace" ? create() : revoke())}
              disabled={busy}
              data-testid="cf-confirm"
            >
              {confirm === "replace" ? "Replace" : "Revoke"}
            </button>
            <button type="button" className="link" onClick={() => setConfirm(null)} disabled={busy}>
              Cancel
            </button>
          </>
        ) : feed ? (
          <>
            <button
              type="button"
              className="primary"
              onClick={() => setConfirm("replace")}
              disabled={busy}
              data-testid="cf-replace"
            >
              Create new link
            </button>
            <button
              type="button"
              className="danger-link"
              onClick={() => setConfirm("revoke")}
              disabled={busy}
              data-testid="cf-revoke"
            >
              Revoke
            </button>
          </>
        ) : (
          feed === null &&
          !made && (
            <button
              type="button"
              className="primary"
              onClick={() => void create()}
              disabled={busy}
              data-testid="cf-create"
            >
              Create link
            </button>
          )
        )}
      </div>
    </section>
  );
}
