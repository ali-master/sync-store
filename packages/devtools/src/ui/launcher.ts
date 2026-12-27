import { saveLayout, viewport, type Edge, type Layout } from "./dock-layout";

const horizontal = (edge: Edge) => edge === "top" || edge === "bottom";
const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));

// A fraction of the available travel keeps the entire button on screen after resize.
function travel(button: HTMLButtonElement) {
  const area = viewport();
  return {
    x: area.x,
    y: area.y,
    width: Math.max(0, area.width - button.offsetWidth),
    height: Math.max(0, area.height - button.offsetHeight),
  };
}
function point({ edge, offset }: Layout["launcher"], area: ReturnType<typeof travel>) {
  const x = horizontal(edge) ? offset : Number(edge === "right");
  const y = horizontal(edge) ? Number(edge === "bottom") : offset;
  return { x: area.x + Math.round(x * area.width), y: area.y + Math.round(y * area.height) };
}
function place(el: HTMLElement, x: number, y: number) {
  el.style.left = x + "px";
  el.style.top = y + "px";
}

export function bindLauncher(button: HTMLButtonElement, layout: Layout) {
  const guide = document.createElement("div");
  guide.className = "launcher-guide";
  guide.setAttribute("aria-hidden", "true");
  guide.hidden = true;
  button.before(guide);
  let snap: Animation | undefined;

  function render() {
    if (button.hidden) return;
    const target = point(layout.launcher, travel(button));
    button.dataset.edge = layout.launcher.edge;
    place(button, target.x, target.y);
  }
  function settle(anchor: Layout["launcher"], cancel = false) {
    const from = button.getBoundingClientRect();
    snap?.cancel();
    if (!cancel) {
      layout.launcher = anchor;
      saveLayout(layout);
    }
    render();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = button.getBoundingClientRect();
    const dx = from.x - to.x,
      dy = from.y - to.y;
    snap = button.animate(
      [
        { transform: `translate(${dx}px,${dy}px)`, easing: "cubic-bezier(.24,.76,.26,1)" },
        {
          transform: `translate(${-Math.sign(dx) * 3}px,${-Math.sign(dy) * 3}px) scale(1.02)`,
          boxShadow: "0 0 0 6px #61ebbd42,0 6px 26px #14243440",
          offset: 0.72,
        },
        { transform: "none" },
      ],
      { duration: 360 },
    );
  }

  function start() {
    const area = travel(button);
    const from = button.getBoundingClientRect();
    snap?.cancel();
    guide.style.width = button.offsetWidth + "px";
    guide.style.height = button.offsetHeight + "px";
    let next = layout.launcher;
    return {
      move(dx: number, dy: number, pointer: PointerEvent) {
        const x = clamp(from.x + dx - area.x, area.width);
        const y = clamp(from.y + dy - area.y, area.height);
        // A wide button can touch both sides on mobile. Snap to the release point.
        const { clientX, clientY } = pointer;
        const right = innerWidth - clientX,
          bottom = innerHeight - clientY;
        const side = Math.min(clientX, right) < Math.min(clientY, bottom);
        const edge = side
          ? clientX < right
            ? "left"
            : "right"
          : clientY < bottom
            ? "top"
            : "bottom";
        next = { edge, offset: side ? y / (area.height || 1) : x / (area.width || 1) };
        const target = point(next, area);
        place(button, area.x + x, area.y + y);
        place(guide, target.x, target.y);
        guide.dataset.edge = edge;
        guide.style.setProperty(
          "--distance",
          Math.hypot(target.x - area.x - x, target.y - area.y - y) + "px",
        );
        guide.hidden = false;
        button.classList.add("dragging");
        button.dataset.edge = edge;
      },
      finish(cancel: boolean) {
        guide.hidden = true;
        button.classList.remove("dragging");
        settle(next, cancel);
      },
    };
  }
  function nudge(dx: number, dy: number) {
    const area = travel(button);
    const pos = point(layout.launcher, area);
    let { edge } = layout.launcher;
    const x = pos.x - area.x + dx * 16;
    const y = pos.y - area.y + dy * 16;
    if (dx && (!horizontal(edge) || x < 0 || x > area.width)) edge = dx < 0 ? "left" : "right";
    if (dy && (horizontal(edge) || y < 0 || y > area.height)) edge = dy < 0 ? "top" : "bottom";
    const offset = horizontal(edge) ? x / (area.width || 1) : y / (area.height || 1);
    settle({ edge, offset: clamp(offset, 1) });
  }
  return { start, render, nudge };
}
