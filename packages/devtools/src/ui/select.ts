export type Choice = { value: string; label: string; disabled?: boolean; icon?: string };
export interface SelectProps {
  label: string;
  value?: string;
  options: readonly Choice[];
  disabled?: boolean;
  controlled?: boolean;
  onValueChange: (value: string) => void;
}

let nextId = 0;
const icon = (path: string) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const stroke = document.createElementNS(svg.namespaceURI, "path");
  stroke.setAttribute("d", path);
  svg.append(stroke);
  return svg;
};

// Keep focus on the trigger. A manual popover escapes overflow without leaving the
// containing dialog or shadow tree, so the active option stays in the same ARIA scope.
export function createSelectBox(host: HTMLElement, initial: SelectProps) {
  const trigger = document.createElement("button");
  const text = document.createElement("span");
  const list = document.createElement("span");
  list.id = "sync-options-" + ++nextId;
  list.className = "sx-list";
  list.setAttribute("role", "listbox");
  list.hidden = true;
  if (typeof list.showPopover === "function") list.popover = "manual";
  trigger.type = "button";
  trigger.className = "sx-trigger";
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-controls", list.id);
  trigger.setAttribute("aria-expanded", "false");
  trigger.append(text, icon("M6 9l6 6 6-6"));
  host.classList.add("sx-box");
  host.append(trigger, list);
  let props = initial,
    active = -1,
    prefix = "",
    typedAt = 0;
  let listeners: AbortController | undefined;
  let motion: Animation | undefined;
  let above = false;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const selected = () => props.options.findIndex((item) => item.value === props.value);

  function place() {
    const rect = trigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 14;
    const over = rect.top - 14;
    if (rect.bottom < 0 || rect.top > innerHeight || !rect.width) return close(true);
    above = below < Math.min(list.scrollHeight + 2, 300) && over > below;
    const css = list.style;
    css.minWidth = Math.min(innerWidth - 16, Math.max(rect.width, 160)) + "px";
    css.maxHeight = Math.min(340, Math.max(60, above ? over : below)) + "px";
    css.left = Math.max(8, Math.min(rect.left, innerWidth - list.offsetWidth - 8)) + "px";
    css.top = Math.max(8, above ? rect.top - 5 - list.offsetHeight : rect.bottom + 5) + "px";
    css.transformOrigin = above ? "bottom" : "top";
  }

  function hide() {
    if (list.popover && list.isConnected && list.matches(":popover-open")) list.hidePopover();
    list.hidden = true;
    list.replaceChildren();
  }
  function animate(open: boolean) {
    motion?.cancel();
    const finish = () => {
      if (!open && !listeners) hide();
    };
    if (reduced.matches) return finish();
    const folded = { opacity: 0, transform: "translateY(" + (above ? 6 : -6) + "px) scale(.96)" };
    const full = { opacity: 1, transform: "none" };
    motion = list.animate(open ? [folded, full] : [full, folded], {
      duration: open ? 200 : 130,
      easing: "cubic-bezier(.2,.8,.25,1)",
    });
    motion.onfinish = finish;
  }

  function close(immediate = false) {
    listeners?.abort();
    listeners = undefined;
    trigger.setAttribute("aria-expanded", "false");
    trigger.removeAttribute("aria-activedescendant");
    prefix = "";
    list.inert = true;
    if (immediate) {
      motion?.cancel();
      hide();
    } else animate(false);
  }

  function focus(index: number, reveal = true) {
    if (!props.options[index] || props.options[index].disabled) return;
    list.children[active]?.removeAttribute("data-active");
    active = index;
    const item = list.children[index] as HTMLElement;
    item.dataset.active = "";
    trigger.setAttribute("aria-activedescendant", item.id);
    if (!reveal) return;
    const top = item.offsetTop,
      end = top + item.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top - 5;
    else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight + 5;
  }

  function move(direction: number, from = active) {
    const n = props.options.length;
    for (let i = 1; i <= n; i++) {
      const index = (from + direction * i + n) % n;
      if (!props.options[index].disabled) return focus(index);
    }
  }

  function renderItems() {
    list.replaceChildren(
      ...props.options.map((choice, i) => {
        const row = document.createElement("span");
        row.id = list.id + "-" + i;
        row.dataset.index = String(i);
        row.className = "sx-option";
        row.setAttribute("role", "option");
        row.setAttribute("aria-selected", String(choice.value === props.value));
        if (choice.disabled) row.setAttribute("aria-disabled", "true");
        if (choice.icon) row.append(icon(choice.icon));
        const label = document.createElement("span");
        label.textContent = choice.label;
        row.append(label);
        if (choice.value === props.value) row.append(icon("M5 12l4 4L19 6"));

        return row;
      }),
    );
    place();
    active = -1;
    const index = selected();
    if (index >= 0 && !props.options[index].disabled) focus(index);
    else move(1);
  }

  function open() {
    if (trigger.disabled || listeners) return;
    trigger.focus({ preventScroll: true });
    listeners = new AbortController();
    const { signal } = listeners;
    trigger.setAttribute("aria-expanded", "true");
    list.hidden = false;
    list.inert = false;
    if (list.popover && !list.matches(":popover-open")) list.showPopover();
    renderItems();
    animate(true);
    const outside = (e: Event) => {
      if (!e.composedPath().includes(host)) close();
    };
    const position = (e: Event) => {
      if (e.target !== list) place();
    };
    document.addEventListener("pointerdown", outside, { signal, capture: true });
    document.addEventListener("focusin", outside, { signal, capture: true });
    window.addEventListener("resize", place, { signal });
    window.addEventListener("blur", () => close(true), { signal });
    window.addEventListener("scroll", position, { signal, capture: true });
    const root = host.getRootNode();
    if (root instanceof ShadowRoot)
      root.addEventListener("scroll", position, { signal, capture: true });
  }
  function choose(index: number) {
    const option = props.options[index];
    if (!listeners || !option || option.disabled) return;
    close();
    trigger.focus({ preventScroll: true });
    if (option.value === props.value) return;
    if (!props.controlled) update({ ...props, value: option.value });
    props.onValueChange(option.value);
  }
  trigger.onclick = () => (listeners ? close() : open());
  function optionIndex(event: MouseEvent) {
    const row = (event.target as Element).closest<HTMLElement>('[role="option"]');
    return row ? Number(row.dataset.index) : -1;
  }
  list.onmousedown = (e) => e.preventDefault();
  list.onpointermove = (e) => {
    const i = optionIndex(e);
    if (e.pointerType === "mouse" && i !== active) focus(i, false);
  };
  list.onclick = (e) => {
    e.preventDefault();
    choose(optionIndex(e));
  };
  trigger.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.key === "Tab") {
      if (listeners) close();
      return;
    }
    if (e.key === "Escape" && !listeners) return;
    const shown = !!listeners;
    if (e.key === "Escape") close();
    else if (e.key === "Enter" || e.key === " ") {
      if (shown) choose(active);
      else open();
    } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) {
      open();
      if (e.key === "Home") move(1, -1);
      else if (e.key === "End") move(-1, 0);
      else if (shown) move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key.length === 1) {
      open();
      const now = performance.now(),
        letter = e.key.toLocaleLowerCase();
      prefix = now - typedAt > 650 || prefix === letter ? letter : prefix + letter;
      typedAt = now;
      const n = props.options.length;
      for (let i = 0; i < n; i++) {
        const index = (active + i + (prefix.length === 1 ? 1 : 0)) % n,
          choice = props.options[index];
        if (!choice.disabled && choice.label.toLocaleLowerCase().startsWith(prefix)) {
          focus(index);
          break;
        }
      }
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  function update(next: SelectProps) {
    const changed =
      listeners &&
      (next.value !== props.value ||
        next.options.length !== props.options.length ||
        next.options.some((item, i) => {
          const old = props.options[i];
          return (
            item.value !== old.value ||
            item.label !== old.label ||
            item.icon !== old.icon ||
            item.disabled !== old.disabled
          );
        }));
    props = next;
    trigger.disabled = !!props.disabled || !props.options.some((o) => !o.disabled);
    trigger.setAttribute("aria-label", props.label);
    list.setAttribute("aria-label", props.label);
    const caption = props.options[selected()]?.label ?? (props.value || "Select");
    if (text.textContent !== caption) text.textContent = caption;
    if (trigger.disabled) close(true);
    else if (listeners && changed) renderItems();
  }
  update(initial);
  return {
    update,
    dispose() {
      close(true);
      trigger.remove();
      list.remove();
      host.classList.remove("sx-box");
    },
  };
}
