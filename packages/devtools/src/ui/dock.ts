import { bindLauncher } from "./launcher";
import type { PanelOptions } from "../studio";
import {
  bounds,
  dropTarget,
  loadLayout,
  placements,
  saveLayout,
  viewport,
  type Box,
  type Layout,
  type Placement,
} from "./dock-layout";

const labels = { left: "Left", bottom: "Bottom", right: "Right", floating: "Float" };
function position(element: HTMLElement, box: Box) {
  Object.assign(element.style, {
    left: box.x + "px",
    top: box.y + "px",
    width: box.width + "px",
    height: box.height + "px",
  });
}

export function bindDock(
  host: HTMLElement,
  panel: HTMLElement,
  launcher: HTMLButtonElement,
  options: PanelOptions["dock"],
  resume: () => void,
  suspend: () => void,
) {
  const close = panel.querySelector<HTMLButtonElement>(".close")!;
  const expand = panel.querySelector<HTMLButtonElement>(".expand")!;
  const move = panel.querySelector<HTMLButtonElement>(".move")!;
  const grip = panel.querySelector<HTMLElement>(".grip")!;
  const trigger = options?.trigger;
  const menu = document.createElement("div");
  menu.className = "placements";
  menu.hidden = true;
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", "Dock position");
  menu.innerHTML = placements
    .map(
      (side) => `<button data-place="${side}"><i aria-hidden="true"></i>${labels[side]}</button>`,
    )
    .join("");
  panel.append(menu);

  const guides = document.createElement("div");
  guides.className = "dock-guides";
  guides.hidden = true;
  guides.setAttribute("aria-hidden", "true");
  guides.innerHTML = `<div class="landing"><strong></strong></div><i class="west"></i><i class="east"></i><i class="south"></i>`;
  panel.after(guides);
  const landing = guides.querySelector<HTMLElement>(".landing")!;
  const caption = landing.querySelector("strong")!;
  const layout = loadLayout();
  const buttonPosition = bindLauncher(launcher, layout);
  let flight: Animation | undefined;

  function render() {
    const { place, expanded } = layout;
    const box = bounds(layout);
    const screen = viewport();
    position(panel, box);
    panel.dataset.place = place;
    const bottom = place === "bottom";
    const floating = place === "floating";
    const value = bottom ? (expanded ? 96 : Math.min(96, Math.max(32, layout.bottom))) : box.width;
    grip.setAttribute("aria-orientation", bottom ? "horizontal" : "vertical");
    grip.setAttribute("aria-valuemin", String(bottom ? 32 : Math.min(360, box.width)));
    grip.setAttribute(
      "aria-valuemax",
      String(bottom ? 96 : floating ? screen.width + screen.x - box.x : screen.width),
    );
    grip.setAttribute("aria-valuenow", String(value));
    grip.setAttribute(
      "aria-valuetext",
      bottom
        ? value + "% of window height"
        : floating
          ? box.width + " × " + box.height + " pixels"
          : box.width + " pixels wide",
    );
    grip.title = floating ? "Resize · Use arrow keys for width and height" : "Resize dock";
    expand.setAttribute("aria-label", expanded ? "Restore dock" : "Expand dock");
    expand.setAttribute("aria-pressed", String(expanded));
    for (const button of menu.querySelectorAll("button"))
      button.setAttribute("aria-pressed", String(button.dataset.place === place));
    host.style.setProperty("--dock-height", box.height + "px");
    const reserve = !panel.hidden && options?.reserveSpace;
    host.toggleAttribute("data-reserve", !!reserve && bottom);
    if (reserve && !bottom && !floating && innerWidth - box.width >= 400) {
      host.dataset.edge = place;
      host.style.setProperty("--dock-width", box.width + "px");
    } else delete host.dataset.edge;
    buttonPosition.render();
  }
  function commit(next: Layout, maximize = false) {
    const from = panel.getBoundingClientRect();
    Object.assign(layout, next);
    layout.expanded = maximize;
    saveLayout(layout);
    flight?.cancel();
    render();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const to = bounds(layout);
    const dx = from.x - to.x,
      dy = from.y - to.y;
    flight = panel.animate(
      [
        {
          transform: `translate(${dx}px,${dy}px) scale(${from.width / to.width},${from.height / to.height})`,
          opacity: 0.68,
        },
        { transform: "none", opacity: 1 },
      ],
      { duration: 340, easing: "cubic-bezier(.2,.85,.22,1.04)" },
    );
  }
  function picker(open: boolean) {
    menu.hidden = !open;
    move.setAttribute("aria-expanded", String(open));
    if (open)
      menu.querySelector<HTMLButtonElement>("[aria-pressed=true]")!.focus({ preventScroll: true });
  }
  menu.onkeydown = (e) => {
    const [step] = arrows(e.key);
    if (!step) return;
    const buttons = Array.from(menu.querySelectorAll("button"));
    const index = buttons.indexOf(e.target as HTMLButtonElement);
    e.preventDefault();
    buttons[(index + step + buttons.length) % buttons.length].focus({ preventScroll: true });
  };
  menu.onclick = (e) => {
    const button = (e.target as Element).closest("button");
    if (!button) return;
    picker(false);
    commit({ ...layout, place: button.dataset.place as Placement });
    move.focus({ preventScroll: true });
  };
  function outside(e: Event) {
    if (!menu.hidden && !e.composedPath().includes(menu) && !e.composedPath().includes(move))
      picker(false);
  }
  document.addEventListener("pointerdown", outside, true);
  document.addEventListener("focusin", outside, true);
  expand.onclick = () => commit(layout, !layout.expanded);

  function resize(start: Box, dx: number, dy: number) {
    const side = layout.place;
    layout.expanded = false;
    if (side === "bottom")
      layout.bottom = Math.min(
        96,
        Math.max(32, Math.round(((start.height - dy) * 100) / innerHeight)),
      );
    else if (side === "floating") {
      const screen = viewport();
      layout.floating = {
        ...start,
        width: Math.min(start.width + dx, screen.width + screen.x - start.x),
        height: Math.min(start.height + dy, screen.height + screen.y - start.y),
      };
      layout.floating = bounds(layout);
    } else {
      layout[side] = start.width + (side === "left" ? dx : -dx);
      layout[side] = bounds(layout).width;
    }
    render();
  }

  let cancelDrag: (() => void) | undefined;
  let dragged = false;
  move.onclick = (e) => {
    if (!dragged || !e.detail) picker(!!menu.hidden);
  };
  function startDrag(e: PointerEvent) {
    if (e.button !== 0 || !e.isPrimary || cancelDrag) return;
    const handle = e.currentTarget as HTMLElement;
    const resizing = handle === grip;
    const launcherDrag = handle === launcher ? buttonPosition.start() : undefined;
    dragged = false;
    if (handle !== move) picker(false);
    flight?.cancel();
    const start = bounds(layout);
    const original = { ...layout };
    const offsetX = e.clientX - start.x,
      offsetY = e.clientY - start.y;
    handle.setPointerCapture(e.pointerId);
    const events = new AbortController();
    const signal = events.signal;
    const floatWidth = bounds({ ...layout, place: "floating", expanded: false }).width;
    let next = layout;
    function update(pointer: PointerEvent) {
      if (pointer.pointerId !== e.pointerId) return;
      const dx = pointer.clientX - e.clientX,
        dy = pointer.clientY - e.clientY;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      if (!dragged) picker(false);
      dragged = true;
      if (launcherDrag) return launcherDrag.move(dx, dy, pointer);
      if (resizing) {
        resize(start, dx, dy);
        return;
      }
      const place = dropTarget(pointer.clientX, pointer.clientY);
      next = { ...layout, place, expanded: false };
      if (place === "floating") {
        next.floating = {
          ...layout.floating,
          x: pointer.clientX - Math.min(offsetX, floatWidth - 40),
          y: pointer.clientY - offsetY,
        };
      }
      const box = bounds(next);
      if (place === "floating") next.floating = box;
      guides.hidden = false;
      guides.dataset.place = place;
      panel.classList.add("dragging");
      position(landing, box);
      caption.textContent = `${labels[place]}  ·  ${box.width} × ${box.height}`;
    }
    function finish(cancel: boolean) {
      events.abort();
      cancelDrag = undefined;
      if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      guides.hidden = true;
      panel.classList.remove("dragging");
      if (!dragged) return;
      if (launcherDrag) return launcherDrag.finish(cancel);
      if (cancel) {
        Object.assign(layout, original);
        render();
      } else if (resizing) saveLayout(layout);
      else commit(next);
    }
    cancelDrag = () => finish(true);
    handle.addEventListener("pointermove", update, { signal });
    handle.addEventListener(
      "pointerup",
      (event) => {
        if (event.pointerId !== e.pointerId) return;
        update(event);
        finish(false);
      },
      { signal },
    );
    handle.addEventListener("lostpointercapture", cancelDrag, { signal });
    handle.addEventListener("pointercancel", cancelDrag, { signal });
    window.addEventListener("blur", cancelDrag, { signal });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(true);
        }
      },
      { capture: true, signal },
    );
  }
  launcher.onpointerdown = startDrag;
  launcher.onkeydown = (e) => {
    const [dx, dy] = arrows(e.key);
    if ((!dx && !dy) || cancelDrag) return;
    e.preventDefault();
    buttonPosition.nudge(dx, dy);
  };
  move.onpointerdown = startDrag;
  panel.querySelector<HTMLElement>(".brand")!.onpointerdown = startDrag;
  grip.onpointerdown = startDrag;
  function arrows(key: string) {
    switch (key) {
      case "ArrowLeft":
        return [-1, 0];
      case "ArrowRight":
        return [1, 0];
      case "ArrowUp":
        return [0, -1];
      case "ArrowDown":
        return [0, 1];
      default:
        return [0, 0];
    }
  }
  move.onkeydown = (e) => {
    if (layout.place !== "floating" || layout.expanded) return;
    const [dx, dy] = arrows(e.key);
    if (!dx && !dy) return;
    e.preventDefault();
    const box = bounds(layout);
    layout.floating = { ...box, x: box.x + dx * 16, y: box.y + dy * 16 };
    layout.floating = bounds(layout);
    render();
    saveLayout(layout);
  };
  grip.onkeydown = (e) => {
    const { place } = layout;
    const bottom = place === "bottom";
    const [x, y] = arrows(e.key);
    if (e.key === "Home" || e.key === "End") {
      const delta = (e.key === "End" ? 1 : -1) * Math.max(innerWidth, innerHeight);
      resize(bounds(layout), place === "right" ? -delta : delta, bottom ? -delta : delta);
    } else if ((x && !bottom) || (y && (bottom || place === "floating"))) {
      resize(bounds(layout), x * 16, y * (bottom ? innerHeight * 0.04 : 16));
    } else return;
    e.preventDefault();
    saveLayout(layout);
  };

  function show(visible: boolean, focus = true) {
    cancelDrag?.();
    picker(false);
    panel.hidden = !visible;
    launcher.hidden = visible;
    render();
    for (const button of [trigger, launcher])
      button?.setAttribute("aria-expanded", String(visible));
    if (visible) resume();
    else suspend();
    if (focus) (visible ? close : launcher).focus({ preventScroll: true });
  }
  const toggle = () => show(!!panel.hidden);
  trigger?.addEventListener("click", toggle);
  launcher.onclick = (event) => {
    if (!dragged || !event.detail) toggle();
  };
  close.onclick = toggle;
  panel.onkeydown = (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || panel.querySelector("dialog[open]")) return;
    if (!menu.hidden) {
      picker(false);
      move.focus();
    } else if (!(e.target instanceof HTMLInputElement && e.target.type === "search")) show(false);
    else return;
    e.stopPropagation();
  };
  function onResize() {
    cancelDrag?.();
    render();
  }
  window.addEventListener("resize", onResize);
  if (options?.defaultOpen) show(true, false);
  else {
    trigger?.setAttribute("aria-expanded", "false");
    buttonPosition.render();
  }
  return () => {
    cancelDrag?.();
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("focusin", outside, true);
    window.removeEventListener("resize", onResize);
    trigger?.removeEventListener("click", toggle);
    trigger?.removeAttribute("aria-expanded");
  };
}
