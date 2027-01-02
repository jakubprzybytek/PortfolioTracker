import { describe, expect, it } from "vitest";
import { IBKR_TOKEN_EXPIRES, tokenExpiry } from "../../src/lib/ibkrToken.ts";

const EXPIRES = "2027-03-31"; // the days before cross the change to summer time (2027-03-28)

describe("tokenExpiry", () => {
  it("quiet until two weeks before", () => {
    expect(tokenExpiry("2027-03-16", EXPIRES)).toEqual({});
  });

  it("e-mails 14, 7, 3 and 1 days before, and only notes it on the days between", () => {
    const mailed = Array.from({ length: 15 }, (_, i) => `2027-03-${17 + i}`).filter(
      (d) => d <= EXPIRES && tokenExpiry(d, EXPIRES).alert,
    );
    expect(mailed).toEqual(["2027-03-17", "2027-03-24", "2027-03-28", "2027-03-30"]);
    expect(tokenExpiry("2027-03-20", EXPIRES)).toEqual({ note: "the IBKR token expires in 11 days (2027-03-31)" });
  });

  it("says when, and where the steps are", () => {
    const { alert } = tokenExpiry("2027-03-17", EXPIRES);
    expect(alert?.subject).toBe("PortfolioTracker: the IBKR token expires in 14 days");
    expect(alert?.message).toContain("2027-03-31");
    expect(alert?.message).toContain("#renewing-the-ibkr-flex-token");
    expect(tokenExpiry("2027-03-30", EXPIRES).alert?.subject).toContain("expires tomorrow");
    expect(tokenExpiry(EXPIRES, EXPIRES)).toEqual({ note: "the IBKR token expires today (2027-03-31)" });
  });

  it("after the date: a note to renew it or to correct the date", () => {
    expect(tokenExpiry("2027-04-01", EXPIRES).note).toContain("was due to expire on 2027-03-31");
    expect(tokenExpiry("2027-04-01", EXPIRES).alert).toBeUndefined();
  });

  it("the date in use is a real one", () => {
    expect(new Date(IBKR_TOKEN_EXPIRES).toISOString().slice(0, 10)).toBe(IBKR_TOKEN_EXPIRES);
  });
});
