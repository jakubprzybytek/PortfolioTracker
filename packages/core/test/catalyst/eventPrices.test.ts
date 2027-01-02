import { describe, expect, it } from "vitest";
import { markedEvents, type PricedBond, reactionTo } from "../../src/catalyst/eventPrices.ts";
import type { PaymentEvent } from "../../src/catalyst/paymentEvents.ts";

const bond = (code: string, points: [string, number][]): PricedBond => ({
  isin: `PL${code}`,
  code,
  maturity: null,
  status: "listed",
  points: points.map(([date, close]) => ({ date, close })),
});

describe("reactionTo", () => {
  const a = bond("A", [
    ["2020-01-02", 100],
    ["2020-02-27", 99],
    ["2020-03-04", 90],
    ["2020-03-25", 80],
  ]);
  const b = bond("B", [
    ["2020-02-20", 101],
    ["2020-03-20", 95],
  ]);
  // Its last trade before the event is too old (over 60 days).
  const stale = bond("C", [
    ["2019-10-01", 100],
    ["2020-03-03", 50],
  ]);

  it("the median move a week and a month after, of the bonds that traded before and after", () => {
    const r = reactionTo("2020-03-02", [a, b, stale]);
    expect(r.bonds).toBe(2);
    expect(r.before).toBe(100); // 99 and 101
    expect(r.week).toBe(-9); // only A traded within the week
    expect(r.month).toBe(-12.5); // A −19, B −6
  });

  it("nothing traded after: no bond counts", () => {
    expect(reactionTo("2020-04-30", [a, b])).toEqual({ bonds: 0, before: null, week: null, month: null });
  });
});

describe("markedEvents", () => {
  const event = (e: Partial<PaymentEvent>): PaymentEvent => ({
    id: "e",
    kind: "other",
    date: "2020-03-01",
    isins: [],
    text: "x",
    source: "ESPI 1/2020",
    by: "agent",
    at: "",
    ...e,
  });

  it("the issuer's events on their publication day, GPW's telling measures merged per day; notes, retracted and routine ones left out", () => {
    const out = markedEvents(
      [
        event({ id: "a", severity: "flag", tags: ["art-233"], published: "2020-03-02", isins: ["PLA"] }),
        event({ id: "b", kind: "missed-payment", date: "2020-04-06" }),
        event({ id: "c", kind: "reviewed", date: "2020-05-01" }),
        event({ id: "d", kind: "waiver", retracted: { at: "", by: "", reason: "wrong" } }),
      ],
      [
        {
          isin: "PLA",
          code: "A",
          published: "2020-04-10T08:00:00",
          action: "suspension",
          reason: "KNF's demand",
          signal: "distress",
        },
        {
          isin: "PLB",
          code: "B",
          published: "2020-04-10T08:00:00",
          action: "suspension",
          reason: "KNF's demand",
          signal: "distress",
        },
        {
          isin: "PLA",
          code: "A",
          published: "2020-02-01T08:00:00",
          action: "suspension",
          reason: "before a redemption",
          signal: "routine",
        },
      ],
      (isin) => isin.slice(2),
    );
    expect(out.map((e) => [e.day, e.label, e.weight, e.codes.join(), e.undated ?? false])).toEqual([
      ["2020-03-02", "art-233", "flag", "A", false],
      ["2020-04-06", "payment missed", "flag", "", true],
      ["2020-04-10", "GPW suspended", "flag", "A,B", false],
    ]);
  });
});
