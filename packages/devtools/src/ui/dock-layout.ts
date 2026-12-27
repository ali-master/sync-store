export const placements = ["left", "bottom", "right", "floating"] as const;
export type Placement = (typeof placements)[number];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const edges = ["top", "right", "bottom", "left"] as const;
export type Edge = (typeof edges)[number];
export interface Layout {
  launcher: { edge: Edge; offset: number };
  place: Placement;
  expanded: boolean;
  bottom: number;
  left: number;
  right: number;
  floating: Box;
}

const key = "sync-store:devtools:dock:v1";
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

export function loadLayout(): Layout {
  const layout: Layout = {
    launcher: { edge: "bottom", offset: 1 },
    place: "bottom",
    expanded: false,
    bottom: 56,
    left: 460,
    right: 460,
    floating: { x: (innerWidth - 820) / 2, y: (innerHeight - 550) / 2, width: 820, height: 550 },
  };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (placements.includes(saved?.place)) {
      const anchor = saved.launcher;
      if (edges.includes(anchor?.edge) && Number.isFinite(anchor.offset)) {
        layout.launcher = { edge: anchor.edge, offset: Math.min(1, Math.max(0, anchor.offset)) };
      }
      layout.place = saved.place;
      layout.expanded = saved.expanded === true;
      for (const side of ["left", "right", "bottom"] as const)
        if (Number.isFinite(saved[side])) layout[side] = saved[side];
      for (const field of ["x", "y", "width", "height"] as const)
        if (Number.isFinite(saved.floating?.[field]))
          layout.floating[field] = saved.floating[field];
    }
  } catch {
    /* Storage can be blocked in embedded previews. */
  }
  return layout;
}

export function saveLayout(layout: Layout) {
  try {
    localStorage.setItem(key, JSON.stringify(layout));
  } catch {
    /* The mounted dock still keeps its layout in memory. */
  }
}

export function dropTarget(x: number, y: number): Placement {
  const edge = Math.min(innerWidth * 0.14, 100);
  if (x <= edge) return "left";
  if (x >= innerWidth - edge) return "right";
  return y >= innerHeight - Math.min(innerHeight * 0.16, 100) ? "bottom" : "floating";
}

export function viewport() {
  const gap = innerWidth <= 600 ? 5 : 12;
  const w = Math.max(1, document.documentElement.clientWidth - 2 * gap);
  const h = Math.max(1, innerHeight - 2 * gap);
  return { x: gap, y: gap, width: w, height: h };
}

// Clamp the displayed rectangle, leaving preferences intact on smaller screens.
export function bounds(layout: Layout): Box {
  const { x: gap, width: w, height: h } = viewport();
  const { place: side, expanded } = layout;
  if (side === "bottom") {
    const height = Math.min(
      h,
      Math.round((innerHeight * clamp(expanded ? 96 : layout.bottom, 32, 96)) / 100),
    );
    return { x: gap, y: gap + h - height, width: w, height };
  }
  if (expanded) return { x: gap, y: gap, width: w, height: h };
  if (side !== "floating") {
    const width = clamp(layout[side], 360, w);
    return { x: side === "left" ? gap : gap + w - width, y: gap, width, height: h };
  }
  const f = layout.floating;
  const width = clamp(f.width, 360, w),
    height = clamp(f.height, 280, h);
  return {
    x: clamp(f.x, gap, gap + w - width),
    y: clamp(f.y, gap, gap + h - height),
    width,
    height,
  };
}
