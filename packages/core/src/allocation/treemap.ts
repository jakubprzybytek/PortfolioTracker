// The treemap's geometry: where each box of the allocation tree goes in a rectangle (squarified, Bruls et al. 2000:
// boxes as square as possible, largest first). Pure, so it's unit-tested.

import type { AllocationNode } from "./tree.ts";

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface TreemapBox extends Box {
  node: AllocationNode;
  /** A box standing for several levels with one child each: "Shares · Foreign". */
  names: string[];
  /** A group's box has a heading and the boxes of what's in it; a tile has none. */
  group: boolean;
  /** How many boxes it lies in: 0 for the outermost level. */
  depth: number;
}

/** Height of a group's heading. */
export const HEADING = 21;
/** Free space around a tile and around a group, so that groups stand apart more than what's in them; and inside a group's edge. */
const GAP = { tile: 1, group: 2 };
const INSET = 3;

export function squarify<T extends { value: number }>(items: T[], { x, y, w, h }: Box): [T, Box][] {
  const sum = items.reduce((s, i) => s + i.value, 0);
  if (w <= 0 || h <= 0 || sum <= 0) return [];
  const scale = (w * h) / sum;
  const queue = items.filter((i) => i.value > 0).map((item) => ({ item, area: item.value * scale }));
  const out: [T, Box][] = [];
  while (queue.length) {
    const side = Math.min(w, h);
    const row: typeof queue = [];
    let area = 0;
    let best = Infinity;
    // Add to the row as long as its worst box gets no more stretched.
    while (queue.length) {
      const total = area + queue[0]!.area;
      const worst = Math.max(
        ...[...row, queue[0]!].map((r) =>
          Math.max((side * side * r.area) / (total * total), (total * total) / (side * side * r.area)),
        ),
      );
      if (row.length && worst > best) break;
      best = worst;
      area = total;
      row.push(queue.shift()!);
    }
    const depth = area / side;
    let at = 0;
    for (const r of row) {
      const length = r.area / depth;
      out.push([r.item, w >= h ? { x, y: y + at, w: depth, h: length } : { x: x + at, y, w: length, h: depth }]);
      at += length;
    }
    if (w >= h) {
      x += depth;
      w -= depth;
    } else {
      y += depth;
      h -= depth;
    }
  }
  return out;
}

/** Every box to draw for what's in `root`, outer ones first. A level with one child adds no box of its own. */
export function treemap(root: AllocationNode, width: number, height: number): TreemapBox[] {
  const out: TreemapBox[] = [];
  const place = (first: AllocationNode, outer: Box, depth: number) => {
    const gap = first.children.length ? GAP.group : GAP.tile;
    const box = { x: outer.x + gap, y: outer.y + gap, w: outer.w - 2 * gap, h: outer.h - 2 * gap };
    if (box.w < 1 || box.h < 1) return;
    let node = first;
    const names = [node.name];
    while (node.children.length === 1 && !node.children[0]!.asset) {
      node = node.children[0]!;
      names.push(node.name);
    }
    // A lone asset: the group's name, the asset in the details.
    if (node.children.length === 1) {
      out.push({ ...box, node: node.children[0]!, names: [names[0]!], group: false, depth });
      return;
    }
    const group = node.children.length > 0 && box.w >= 26 && box.h >= HEADING + 16;
    out.push({ ...box, node, names, group, depth });
    if (group)
      for (const [child, b] of squarify(node.children, {
        x: box.x + INSET,
        y: box.y + HEADING + 1,
        w: box.w - 2 * INSET,
        h: box.h - HEADING - 1 - INSET,
      }))
        place(child, b, depth + 1);
  };
  for (const [child, b] of squarify(root.children, { x: 0, y: 0, w: width, h: height })) place(child, b, 0);
  return out;
}
