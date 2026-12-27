import { highlight } from "./json";

// Keep selection, undo, keyboard navigation and form submission on the native field.
export function colorEditor(node: HTMLTextAreaElement | HTMLInputElement | null) {
  if (!node) return;
  const field = node;
  const layer = document.createElement("span");
  layer.className = "jx-overlay";
  layer.ariaHidden = "true";
  field.after(layer);
  const sync = () => {
    layer.scrollTop = field.scrollTop;
    layer.scrollLeft = field.scrollLeft;
  };
  function measure() {
    const css = getComputedStyle(field);
    Object.assign(layer.style, {
      font: css.font,
      lineHeight: css.lineHeight,
      letterSpacing: css.letterSpacing,
      padding: css.padding,
      tabSize: css.tabSize,
      textAlign: css.textAlign,
      left: field.offsetLeft + field.clientLeft + "px",
      top: field.offsetTop + field.clientTop + "px",
      width: field.clientWidth + "px",
      height: field.clientHeight + "px",
      whiteSpace: field.tagName === "INPUT" ? "pre" : css.whiteSpace,
      overflowWrap: css.overflowWrap,
    });
    sync();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  function paint() {
    const text = field.value;
    clearTimeout(timer);
    const render = () => {
      layer.innerHTML = text ? highlight(text) + "\u200b" : "";
      field.classList.toggle("jx-painted", Boolean(text));
      measure();
    };
    if (text.length > 131072) {
      // Preserve native input responsiveness while a large paste settles.
      field.classList.remove("jx-painted");
      layer.replaceChildren();
      timer = setTimeout(render, 250);
    } else render();
  }
  const size = new ResizeObserver(measure);
  const value = new MutationObserver(paint);
  size.observe(field);
  value.observe(field, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["value"],
  });
  field.addEventListener("scroll", sync);
  field.addEventListener("input", paint);
  paint();
  return () => {
    clearTimeout(timer);
    size.disconnect();
    value.disconnect();
    field.removeEventListener("scroll", sync);
    field.removeEventListener("input", paint);
    field.classList.remove("jx-painted");
    layer.remove();
  };
}
