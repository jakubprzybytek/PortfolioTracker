import { type AllocationNode, allocationTree, findNode, gainWithIncome } from "@portfolio/core/allocation/tree";
import { HEADING, treemap } from "@portfolio/core/allocation/treemap";
import { positionsXirr } from "@portfolio/core/valuation/xirr";
import { type PointerEvent as ReactPointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Snapshot } from "../app/types.ts";
import { CLASS_COLORS } from "../ui/Allocation.tsx";
import { fmtNum, fmtPln } from "../ui/format.ts";
import { useRememberedOpen } from "./Targets.tsx";

type ColourBy = "class" | "gain" | "xirr";
const COLOUR_LABELS: Record<ColourBy, string> = { class: "Class", gain: "Gain with income", xirr: "XIRR" };
/** The gain (%) and the annual return (%) with the strongest colour. */
const STRONGEST = { gain: 30, xirr: 15 };
const YEAR = 365;

const signed = (v: number | null) => (v === null ? "–" : `${v < 0 ? "−" : "+"}${fmtNum(Math.abs(v), 1)}%`);
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${Math.round(pct)}%, var(--panel))`;
/** A group is a card: its outline and heading strip lighter with each level, plain inside, so that levels stay apart. */
const LEVELS = {
  class: { edge: [100, 80, 60, 45], strip: [100, 46, 28, 15] },
  neutral: { edge: [75, 60, 48, 38], strip: [42, 26, 16, 9] },
};
/** Bonds: the deeper the red, the more credit risk. */
const bondTint = (key: string) => (key.includes("/Corporate/") ? 42 : key.includes("/Retail/") ? 17 : 25);

/**
 * Where the money is, as a treemap of the latest snapshot: class › origin › a bond's issuer › every asset, over all
 * accounts, sized by value (core/allocation). A group's heading zooms into it; the path above leads back out. Coloured
 * by class, by gain with the income received, or by XIRR (assets held under a year striped: a short move stretched to a
 * year). A pointer or a tap on a tile gives its details; "Figures" lists everything as a table.
 */
export function AllocationMap({ snapshot }: { snapshot: Snapshot }) {
  const tree = useMemo(() => allocationTree(snapshot, snapshot.labels), [snapshot]);
  const [colour, setColour] = useState<ColourBy>("class");
  const [zoom, setZoom] = useState("");
  const [figures, toggleFigures] = useRememberedOpen("dashboard.allocationFiguresOpen");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tip, setTip] = useState<{ node: AllocationNode; x: number; y: number } | null>(null);
  const map = useRef<HTMLDivElement>(null);
  const tipBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = map.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [tip]);

  // Each node's XIRR, from its positions' own cash flows (as in Holdings), and the days since an asset's first one.
  const returns = useMemo(() => {
    const m = new Map<string, { xirr: number | null; days: number | null }>();
    const walk = (n: AllocationNode) => {
      const flows = n.positions.map((p) => snapshot.flows?.[p] ?? []);
      const x = n.positions.length ? positionsXirr(flows, n.positionsValue, snapshot.date) : null;
      const first = flows.flatMap((f) => (f[0] ? [f[0][0]] : [])).sort()[0];
      m.set(n.key, {
        xirr: x === null ? null : x * 100,
        days: first ? Math.round((Date.parse(snapshot.date) - Date.parse(first)) / 86_400_000) : null,
      });
      n.children.forEach(walk);
    };
    walk(tree);
    return m;
  }, [tree, snapshot]);

  // The zoomed group can be gone after a revaluation: then all.
  const shown = findNode(tree, zoom) ?? tree;
  const boxes = useMemo(() => treemap(shown, size.w, size.h), [shown, size]);
  const path: AllocationNode[] = [tree];
  for (let at = tree; at !== shown; ) {
    const next = at.children.find((c) => shown.key === c.key || shown.key.startsWith(`${c.key}/`));
    if (!next) break;
    path.push(next);
    at = next;
  }

  const share = (n: AllocationNode) => {
    const p = tree.value ? (n.value / tree.value) * 100 : 0;
    return p < 0.05 ? "<0,1%" : `${fmtNum(p, 1)}%`;
  };
  const isYoung = (n: AllocationNode) => {
    const days = returns.get(n.key)?.days;
    return !!n.asset && days != null && days < YEAR;
  };
  const xirrText = (n: AllocationNode) => {
    const x = returns.get(n.key)?.xirr ?? null;
    return `${signed(x)}${x !== null && isYoung(n) ? "*" : ""}`;
  };
  const figure = (n: AllocationNode) =>
    colour === "class" ? share(n) : colour === "gain" ? signed(gainWithIncome(n)) : xirrText(n);
  const levelTint = (n: AllocationNode, part: "edge" | "strip", depth: number) => {
    const steps = LEVELS[colour === "class" ? "class" : "neutral"][part];
    return tint(
      colour === "class" ? CLASS_COLORS[n.assetClass!] : "var(--muted)",
      steps[Math.min(depth, steps.length - 1)]!,
    );
  };
  const fill = (n: AllocationNode) => {
    if (colour === "class") return tint(CLASS_COLORS[n.assetClass!], n.assetClass === "BONDS" ? bondTint(n.key) : 28);
    const v = colour === "gain" ? gainWithIncome(n) : (returns.get(n.key)?.xirr ?? null);
    return v === null
      ? "var(--border)"
      : tint(
          v < 0 ? "var(--sig-red)" : "var(--inc-interest)",
          6 + (Math.min(Math.abs(v), STRONGEST[colour]) / STRONGEST[colour]) * 54,
        );
  };

  // A tag or a figure that doesn't fit its tile is left out, never cut (it's in the details and the table).
  useLayoutEffect(() => {
    for (const line of map.current?.querySelectorAll<HTMLElement>(".tree-tile > span, .tree-group > span") ?? []) {
      const extras = line.querySelectorAll<HTMLElement>(".tree-tag, .tree-inline");
      line.hidden = false;
      for (const x of extras) x.hidden = false;
      const cut = () => line.scrollWidth > line.clientWidth;
      for (const x of extras) if (cut()) x.hidden = true;
      if (line.classList.contains("tree-figure") && cut()) line.hidden = true;
    }
  });
  // The details beside the pointer, kept on the screen.
  useLayoutEffect(() => {
    const el = tipBox.current;
    if (!el || !tip) return;
    el.style.left = `${Math.max(8, Math.min(tip.x + 12, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${tip.y + 16 + el.offsetHeight > window.innerHeight ? tip.y - el.offsetHeight - 10 : tip.y + 16}px`;
  }, [tip]);

  const zoomTo = (key: string) => {
    setZoom(key);
    setTip(null);
  };
  const pointAt = (node: AllocationNode) => (e: ReactPointerEvent) => setTip({ node, x: e.clientX, y: e.clientY });
  const tipDays = tip ? returns.get(tip.node.key)?.days : null;

  return (
    <div className="tree-panel panel" data-testid="alloc-map">
      <div className="tree-head">
        <nav className="tree-path" aria-label="Zoom" data-testid="alloc-path">
          {path.map((n, i) =>
            i === path.length - 1 ? (
              <span key={n.key}>
                <strong>{n.name}</strong>{" "}
                <span className="muted">
                  {share(n)} · {fmtPln(n.value)}
                </span>
              </span>
            ) : (
              <span key={n.key}>
                <button type="button" className="link" onClick={() => zoomTo(n.key)}>
                  {n.name}
                </button>{" "}
                ›
              </span>
            ),
          )}
        </nav>
        <span className="tree-colour">
          <span className="muted">Colour</span>
          <span className="segmented" data-testid="alloc-colour">
            {(Object.keys(COLOUR_LABELS) as ColourBy[]).map((k) => (
              <button
                key={k}
                type="button"
                className={k === colour ? "active" : ""}
                aria-pressed={k === colour}
                onClick={() => setColour(k)}
                data-testid={`alloc-colour-${k}`}
              >
                {COLOUR_LABELS[k]}
              </button>
            ))}
          </span>
        </span>
      </div>
      <div className="tree-map" ref={map} onPointerLeave={(e) => e.pointerType !== "touch" && setTip(null)}>
        {boxes.map(({ node: n, names, group, depth, x, y, w, h }) => {
          const place = { left: x, top: y, width: w, height: h };
          const name = names.join(" · ");
          if (group)
            return (
              <button
                key={n.key}
                type="button"
                className={`tree-group ${depth === 0 ? "tree-outer" : ""} ${depth === 0 && colour === "class" ? `tree-on-${n.assetClass}` : ""}`}
                style={{ ...place, borderColor: levelTint(n, "edge", depth) }}
                onClick={() => zoomTo(n.key)}
                onPointerMove={() => setTip(null)}
                title={`Zoom into ${name}`}
                data-testid={`alloc-${n.key}`}
              >
                <span
                  style={{ height: HEADING - (depth === 0 ? 2 : 1), backgroundColor: levelTint(n, "strip", depth) }}
                >
                  {name}
                  <span className="tree-inline"> {figure(n)}</span>
                </span>
              </button>
            );
          const twoLines = h >= 38;
          return (
            <div
              key={n.key}
              className={`tree-tile${w < 76 ? " tree-small" : ""}${h < 24 ? " tree-flat" : ""}${colour === "xirr" && isYoung(n) ? " tree-young" : ""}`}
              style={{ ...place, backgroundColor: fill(n) }}
              onPointerMove={pointAt(n)}
              onPointerDown={pointAt(n)}
              data-testid={`alloc-${n.key}`}
            >
              {w >= 38 && h >= 16 && (
                <span>
                  <b>{name}</b>
                  {n.asset?.etf && <i className="tree-tag">ETF</i>}
                  {!twoLines && w >= 110 && <span className="tree-inline"> {figure(n)}</span>}
                </span>
              )}
              {w >= 38 && twoLines && <span className="tree-figure">{figure(n)}</span>}
            </div>
          );
        })}
      </div>
      <p className="muted hint tree-note">
        {colour === "class" &&
          "Among bonds, a deeper red is more credit risk: government light, corporate deep, held directly or through an ETF. "}
        {colour === "gain" &&
          `Value and the coupons and dividends received, against cost; strongest colour from ${STRONGEST.gain}%. Profit on units already sold isn't in it. `}
        {colour === "xirr" &&
          `Annual return with income, fees and taxes; strongest colour from ${STRONGEST.xirr}% a year. Striped and *: held under a year, a short move stretched to a full one. None under 30 days. `}
        <button
          type="button"
          className="link"
          aria-expanded={figures}
          onClick={toggleFigures}
          data-testid="alloc-figures-toggle"
        >
          Figures {figures ? "▾" : "▸"}
        </button>
      </p>
      {figures && <Figures tree={shown} share={share} xirrText={xirrText} />}
      {tip && (
        <div className="info-tip-pop tree-tip" role="tooltip" ref={tipBox} data-testid="alloc-tip">
          <strong>{tip.node.name}</strong>
          {tip.node.asset && tip.node.asset.title !== tip.node.name && (
            <span className="muted">{tip.node.asset.title}</span>
          )}
          <span>
            {fmtPln(tip.node.value)} · {share(tip.node)}
          </span>
          {tip.node.positions.length > 0 && (
            <span>
              Gain with income {signed(gainWithIncome(tip.node))} · XIRR {xirrText(tip.node)}
            </span>
          )}
          {tipDays != null && tipDays < YEAR && <span className="muted">first bought {tipDays} days ago</span>}
        </div>
      )}
    </div>
  );
}

/** Everything in the shown group, a row per group and asset, indented by level. */
function Figures({
  tree,
  share,
  xirrText,
}: {
  tree: AllocationNode;
  share: (n: AllocationNode) => string;
  xirrText: (n: AllocationNode) => string;
}) {
  const rows: { n: AllocationNode; depth: number }[] = [];
  const walk = (n: AllocationNode, depth: number) => {
    for (const c of n.children) {
      rows.push({ n: c, depth });
      walk(c, depth + 1);
    }
  };
  walk(tree, 0);
  return (
    <div className="tree-figures">
      <table className="static" data-testid="alloc-figures">
        <thead>
          <tr>
            <th>Group</th>
            <th>Share</th>
            <th>Value</th>
            <th title="Value and the income received, against cost">Gain</th>
            <th>XIRR</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ n, depth }) => (
            <tr key={n.key} title={n.asset?.title}>
              <td className="left" style={{ paddingLeft: `${8 + depth * 14}px` }}>
                {depth === 0 || !n.asset ? <strong>{n.name}</strong> : n.name}
                {n.asset?.etf && <i className="tree-tag">ETF</i>}
              </td>
              <td>{share(n)}</td>
              <td>{fmtPln(n.value)}</td>
              <td>{signed(gainWithIncome(n))}</td>
              <td>{xirrText(n)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
