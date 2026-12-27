import { JSONPath } from "jsonpath-plus";
import type { Trace, TraceEvent } from "./model";

export function query(value: unknown, path: string) {
  // Only property, index, wildcard and recursive descent selectors. No script expressions.
  if (
    path.length > 256 ||
    path.split("..").length > 2 ||
    "$" + (path.slice(1).match(/\.{1,2}(?:[\w-]+|\*)|\[(?:\d+|\*)\]/g) ?? []).join("") !== path
  )
    throw new Error("Use $.property, [index], [*] or $..property");
  if (path === "$") return [value];
  if (!value || typeof value !== "object") return [];
  return JSONPath({ path, json: value as object, eval: false, wrap: true }) as unknown[];
}
export function fields(value: unknown) {
  const result = new Map<string, { value: unknown; bytes: number; type: string }>();
  const visit = (v: unknown, path: string, depth: number) => {
    if (depth > 48 || result.size >= 2048)
      throw new RangeError("JSON exceeds the inspector's depth or node limit");
    result.set(path, {
      value: v,
      bytes: new TextEncoder().encode(JSON.stringify(v)).length,
      type: v === null ? "null" : Array.isArray(v) ? "array" : typeof v,
    });
    if (v && typeof v === "object")
      for (const [k, child] of Object.entries(v))
        visit(
          child,
          path +
            (Array.isArray(v)
              ? `[${k}]`
              : /^[\w-]+$/.test(k)
                ? "." + k
                : "[" + JSON.stringify(k) + "]"),
          depth + 1,
        );
  };
  visit(value, "$", 0);
  return result;
}
export function inspectJSON(event: TraceEvent) {
  if (!event.payload)
    throw new Error("No values captured. Enable captureValues only for disposable test data.");
  const left = fields(JSON.parse(event.payload.before)),
    right = fields(JSON.parse(event.payload.after));
  const seen = new Map<string, string>();
  return [...new Set([...left.keys(), ...right.keys()])].map((path) => {
    const a = left.get(path),
      b = right.get(path);
    const encoded = JSON.stringify(b?.value);
    const duplicateOf = seen.get(encoded);
    if (b && !duplicateOf) seen.set(encoded, path);
    return {
      path,
      before: a?.value,
      after: b?.value,
      bytes: b?.bytes ?? 0,
      duplicateOf,
      change: !a
        ? "added"
        : !b
          ? "removed"
          : a.type !== b.type
            ? "type"
            : JSON.stringify(a.value) !== encoded
              ? "changed"
              : "same",
    };
  });
}
export function propertyHistory(trace: Trace, key: string, path: string) {
  return trace.events
    .filter((e) => e.key === key && e.payload)
    .flatMap((e) => {
      const row = inspectJSON(e).find((f) => f.path === path);
      return row && row.change !== "same" ? [{ id: e.id, client: e.client, ...row }] : [];
    });
}
