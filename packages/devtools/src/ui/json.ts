export const escape = (value: string | number) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Tokenize the original spelling so incomplete edits, whitespace and large integers survive.
const token = /"(?:[^"\\]|\\[\s\S])*"|-?\d[\d.eE+-]*|\b(?:true|false|null)\b|[{}[\],:]/g;
export function highlight(text: string) {
  let html = "",
    cursor = 0;
  for (const match of text.matchAll(token)) {
    const s = match[0],
      end = match.index + s.length;
    const type =
      s[0] === '"'
        ? /^\s*:/.test(text.slice(end))
          ? "key"
          : "string"
        : s === "null"
          ? "null"
          : s === "false" || s === "true"
            ? "boolean"
            : /[-0-9]/.test(s[0])
              ? "number"
              : "mark";
    html +=
      escape(text.slice(cursor, match.index)) +
      '<span class="jx-' +
      type +
      '">' +
      escape(s) +
      "</span>";
    cursor = end;
  }
  return html + escape(text.slice(cursor));
}
export function json(value: unknown) {
  return highlight(JSON.stringify(value, null, 2) ?? "Absent");
}
export function pre(value: unknown) {
  return '<pre class="jx-code">' + json(value) + "</pre>";
}

const kind = (v: unknown) => (Array.isArray(v) ? "array" : v === null ? "null" : typeof v);
const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v) ?? "").length;

// Keep shared prefixes and suffixes in context, including escaped quotes and Unicode.
function changedStrings(before: string, after: string) {
  const a = Array.from(before),
    b = Array.from(after);
  let start = 0,
    tail = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (tail < Math.min(a.length, b.length) - start && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
  const quote = (part: string[]) => escape(JSON.stringify(part.join("")).slice(1, -1));
  const render = (text: string[]) => {
    const end = text.length - tail;
    const middle = quote(text.slice(start, end));
    return `<span class="jx-string">"${quote(text.slice(0, start))}${middle ? "<mark>" + middle + "</mark>" : ""}${quote(text.slice(end))}"</span>`;
  };
  return [render(a), render(b)];
}

// Undefined is an absent field. Null, false, zero and empty strings are all data.
export function diffHTML(
  before: unknown,
  after: unknown,
  name: string,
  labels = ["Before", "After"],
) {
  const count = { added: 0, removed: 0, changed: 0 };
  let line = 0;
  function walk(a: unknown, b: unknown, depth: number, key?: string, array = false): string {
    const index = ++line;
    const type = kind(a);
    const group = type === kind(b) && (type === "object" || type === "array");
    const title =
      key === undefined
        ? ""
        : array
          ? '<span class="jx-index">[' + escape(key) + "] </span>"
          : '<span class="jx-key">' +
            escape(JSON.stringify(key)) +
            '</span><span class="jx-mark">: </span>';
    const same = Object.is(a, b);
    const change = same
      ? "same"
      : a === undefined
        ? "added"
        : b === undefined
          ? "removed"
          : "changed";
    function row(state: string, left: string, right: string) {
      const symbol =
        state === "added" ? "+" : state === "removed" ? "−" : state === "changed" ? "→" : "·";
      return `<span class="jx-pair jx-${state}" style="--level:${depth}"><span class="jx-num">${index}</span><span class="jx-cell jx-left">${left}</span><span class="jx-link" aria-label="${state}">${symbol}</span><span class="jx-cell jx-right">${right}</span></span>`;
    }
    if (group && depth < 32) {
      const left = a as Record<string, unknown>,
        right = b as Record<string, unknown>;
      const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
      const [open, close] = type === "array" ? ["[", "]"] : ["{", "}"];
      if (!keys.size) return row("same", title + open + close, title + open + close);
      const children = [...keys]
        .map((k) =>
          walk(
            Object.hasOwn(left, k) ? left[k] : undefined,
            Object.hasOwn(right, k) ? right[k] : undefined,
            depth + 1,
            k,
            type === "array",
          ),
        )
        .join("");
      const label = (v: object) => title + open + " <small>" + Object.keys(v).length + "</small>";
      return `<details class="jx-group" ${depth < 3 ? "open" : ""}><summary>${row("branch", label(left), label(right))}</summary>${children}${row("end", close, close)}</details>`;
    }
    if (change !== "same") count[change]++;
    if (!same && typeof a === "string" && typeof b === "string") {
      const [oldText, newText] = changedStrings(a, b);
      return row(change, title + oldText, title + newText);
    }
    const value = (v: unknown) =>
      v === undefined ? '<i class="jx-gap">Absent</i>' : title + json(v);
    return row(change, value(a), value(b));
  }
  const lines = walk(before, after, 0);
  const head = (label: string, v: unknown) =>
    `<span>${escape(label)} <small>${size(v)} B</small></span>`;
  return `<section class="jx-diff" aria-label="JSON comparison">
    <div class="jx-controls"><div class="jx-count"><b>+${count.added} added</b><b>−${count.removed} removed</b><b>~${count.changed} changed</b></div>
    <label class="jx-filter"><input type="checkbox"> Changes only</label>
    <div class="jx-modes" role="radiogroup" aria-label="Diff layout"><label><input type="radio" name="${escape(name)}" checked>Split</label><label><input type="radio" name="${escape(name)}" class="jx-inline">Inline</label></div></div>
    <div class="jx-scroll"><div class="jx-head">${head(labels[0], before)}<strong>→</strong>${head(labels[1], after)}</div>
    <div class="jx-lines">${lines}</div>${count.added + count.removed + count.changed === 0 ? '<div class="jx-empty">No changes</div>' : ""}</div></section>`;
}
