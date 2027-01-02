import type { CatalystBondItem, CatalystLinkItem, CatalystTermsItem } from "@portfolio/core/catalyst/index";
import { describe, expect, it } from "vitest";
import { groupMembers, listedBondsOf } from "../../src/catalyst/analysis.ts";

const entities = [
  { entityId: "GRANBERO" },
  { entityId: "KEMBERTON", financialsEntityId: "GRANBERO" },
  { entityId: "GHELAMCO-INVEST", financialsEntityId: "GRANBERO" },
  { entityId: "OTHER" },
];

describe("a group's bonds", () => {
  it("a financing vehicle counts its group's and its sibling vehicles' bonds; the group counts its vehicles'", () => {
    expect(groupMembers(entities[1]!, entities).sort()).toEqual(["GHELAMCO-INVEST", "GRANBERO", "KEMBERTON"]);
    expect(groupMembers(entities[0]!, entities).sort()).toEqual(["GHELAMCO-INVEST", "GRANBERO", "KEMBERTON"]);
    expect(groupMembers(entities[3]!, entities)).toEqual(["OTHER"]);
  });

  it("lists the listed bonds of every member", () => {
    const bond = (isin: string, code: string) =>
      ({
        isin,
        code,
        status: "listed",
        maturity: "2027-06-30",
        currency: "PLN",
        nominal: 1000,
      }) as unknown as CatalystBondItem;
    const bonds = [bond("PLKEM0000001", "KEM0631"), bond("PLGHE0000001", "GHE0627"), bond("PLOTH0000001", "OTH0627")];
    const links = [
      ["PLKEM0000001", "KEMBERTON"],
      ["PLGHE0000001", "GHELAMCO-INVEST"],
      ["PLOTH0000001", "OTHER"],
    ].map(([isin, entityId]) => ({ isin, entityId }) as CatalystLinkItem);
    const terms = new Map(
      bonds.map((b) => [
        b.isin,
        {
          isin: b.isin,
          issueValue: { amount: 100_000_000, nominal: 1000, currency: "PLN" },
        } as unknown as CatalystTermsItem,
      ]),
    );
    expect(
      listedBondsOf(groupMembers(entities[1]!, entities), bonds, links, terms)
        .map((b) => b.name)
        .sort(),
    ).toEqual(["GHE0627", "KEM0631"]);
    expect(listedBondsOf("KEMBERTON", bonds, links, terms).map((b) => b.name)).toEqual(["KEM0631"]);
  });
});
