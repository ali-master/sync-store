import type { Trace, TraceEvent } from "./recorder";

import { escape } from "./ui/json";
export { escape };

export const clock = (at: number) => new Date(at).toISOString().slice(11, 23);
export const colors = ["#5de3bc", "#b29bff", "#6dbfff", "#ffba75"];
export const brand = `<strong class="brand"><svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
<rect width="32" height="32" rx="9" fill="#61ebbd"/><path d="M5 16h5l3-9 5 18 4-13 2 4h3" stroke="#101c1b" stroke-width="2.4" stroke-linejoin="round" fill="none"/></svg>
Sync Store <span>DevTools</span></strong>`;

export function summary(event: TraceEvent) {
  return (
    event.key ??
    (event.kind === "status" ? event.state : event.connected ? "Connected" : "Disconnected")
  );
}
export function isIssue(event: TraceEvent) {
  return (
    event.success === false ||
    ["failed", "conflict", "error", "quota-exceeded", "performance-warning"].includes(event.kind)
  );
}

export function inspect(event: TraceEvent) {
  const fields = [
    ["Client", event.client],
    ["Time · UTC", clock(event.at)],
    ["Transport", event.connected ? "Connected" : "Disconnected"],
    ["Sync state", event.state],
    ["Pending writes", event.pending],
    ["Last client ACK", event.acknowledgedAt === null ? "—" : clock(event.acknowledgedAt)],
  ];
  if (event.operation) fields.push(["Operation", event.operation]);
  if (event.write) fields.push(["Write", event.write]);
  if (event.revision) fields.push(["Revision", event.revision]);
  if (event.durationMs !== undefined)
    fields.push(["Duration", event.durationMs.toFixed(2) + " ms"]);
  if (event.bytes !== undefined) fields.push(["JSON size", event.bytes + " B"]);
  if (event.statusCode) fields.push(["HTTP status", event.statusCode]);
  if (event.before && event.after) fields.push(["Value type", event.before + " → " + event.after]);
  return `<dl>${fields.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join("")}</dl>`;
}

/** Each horizontal slot represents one observed event, irrespective of elapsed wall time. */
export function timeline({ initial, events }: Trace, cursor: number) {
  const width = 1000;
  const step = width / Math.max(1, events.length);
  const x = (index: number) => Math.round((index + 0.5) * step * 100) / 100;
  const key = events[cursor]?.key;
  const points: { x: number; y: number }[] = [];
  const lanes = initial.map((start, lane) => {
    const color = colors[lane % colors.length];
    let current = start;
    let path = "M0 54";
    let dots = "";
    events.forEach((event, index) => {
      if (event.client !== start.client) return;
      if (index <= cursor) current = event;
      const pos = x(index);
      const y = 41 - Math.min(5, event.pending) * 6;
      const radius = Math.min(10, step * 0.45);
      path += `H${pos - radius}L${pos} ${y}L${pos + radius} 54`;
      const warning = isIssue(event);
      if (key !== undefined && event.key === key) {
        points.push({ x: pos, y: lane * 72 + y });
        dots += `<circle cx="${pos}" cy="${y}" r="9" stroke="${color}" fill="${color}" fill-opacity=".2"/>`;
      }
      dots += `<circle cx="${pos}" cy="${y}" r="${index === cursor ? 6 : 3.2}" fill="${warning ? "#ff986e" : color}" stroke="#11161b" stroke-width="1.5"/>`;
    });
    return `<div class="lane" style="--track:${color}">
      <div class="client"><b>${escape(start.client)}</b><small>${escape(current.state)} · ${escape(current.pending)} queued</small></div>
      <svg viewBox="0 0 1000 72" preserveAspectRatio="none" aria-hidden="true">
        <path d="${path}H1000V72H0Z" fill="currentColor" opacity=".07"/>
        <path d="${path}H1000" stroke="currentColor" fill="none" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
        ${dots}
      </svg></div>`;
  });
  points.sort((a, b) => a.x - b.x);
  const links = points.slice(1).map(({ x, y }, i) => {
    const from = points[i];
    const mid = (from.x + x) / 2;
    return `M${from.x} ${from.y}C${mid} ${from.y} ${mid} ${y} ${x} ${y}`;
  });
  return `${lanes.join("")}
    ${
      !links.length
        ? ""
        : `<svg class="thread" viewBox="0 0 1000 ${72 * initial.length}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${links.join("")}" stroke="#e2ecff" stroke-width="1.5" stroke-dasharray="4 5" vector-effect="non-scaling-stroke" fill="none"/>
    </svg>`
    }
    ${cursor < 0 ? "" : `<div class="cursor" style="left:${x(cursor) / 10}%"></div>`}`;
}
