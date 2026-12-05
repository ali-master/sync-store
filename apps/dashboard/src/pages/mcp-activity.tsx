import { useId, useState } from "react";
import { Activity, CalendarClock, TriangleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Card } from "@/components/motion/card";

type Series = { _id: { hour: string; status: string }; count: number }[];
const hour = 3_600_000;
const formatHour = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const number = new Intl.NumberFormat();

export function McpActivity({ series }: { series: Series }) {
  const gradient = useId(),
    reduce = useReducedMotion(),
    [inspect, setInspect] = useState<number | null>(null);
  const end = Math.floor(Date.now() / hour) * hour;
  const buckets = Array.from({ length: 24 }, (_, i) => ({
    at: end - (23 - i) * hour,
    calls: 0,
    errors: 0,
  }));
  const totals: Record<string, number> = {};
  for (const { _id, count } of series) {
    totals[_id.status] = (totals[_id.status] ?? 0) + count;
    const bucket = buckets[(Date.parse(_id.hour) - buckets[0].at) / hour];
    if (!bucket) continue;
    if (_id.status === "started") bucket.calls += count;
    if (_id.status === "failed" || _id.status === "denied") bucket.errors += count;
  }
  const selected = buckets[inspect ?? 23],
    peak = Math.max(1, ...buckets.map((b) => b.calls));
  const x = (i: number) => 12 + i * (576 / 23),
    y = (calls: number) => 133 - (calls / peak) * 118;
  const line = buckets.map((b, i) => (i ? "L" : "M") + x(i) + " " + y(b.calls)).join(" ");
  return (
    <Card className="mcp-activity">
      <div className="mcp-summary">
        <div className="mcp-kicker">
          <Activity size={15} /> MCP TRAFFIC
        </div>
        <h2>Invocation activity</h2>
        <strong className="mcp-total">{number.format(totals.started ?? 0)}</strong>
        <span>calls in the last 24 hours</span>
        <dl>
          {[
            ["Success", "success"],
            ["Failed", "failed"],
            ["Denied", "denied"],
          ].map(([label, key]) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>{number.format(totals[key] ?? 0)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="mcp-plot">
        <div className="mcp-plot-head">
          <div className="mcp-kicker">
            <CalendarClock size={14} /> HOURLY VOLUME
          </div>
          <time>{formatHour.format(selected.at)}</time>
        </div>
        <div className="mcp-readout">
          <b>{number.format(selected.calls)}</b> calls{" "}
          <span>
            <TriangleAlert size={13} />
            {selected.errors} failed or denied
          </span>
        </div>
        <div className="mcp-sheet" onPointerLeave={() => setInspect(null)}>
          <svg viewBox="0 0 600 145" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="var(--mcp-ink)" stopOpacity=".25" />
                <stop offset="1" stopColor="var(--mcp-ink)" stopOpacity=".02" />
              </linearGradient>
            </defs>
            {[15, 74, 133].map((v) => (
              <path
                key={v}
                d={"M0 " + v + "H600"}
                stroke="currentColor"
                opacity=".19"
                strokeDasharray="3 5"
              />
            ))}
            <path d={line + " L588 133 H12 Z"} fill={"url(#" + gradient + ")"} />
            <motion.path
              d={line}
              fill="none"
              stroke="var(--mcp-ink)"
              strokeWidth="3"
              vectorEffect="non-scaling-stroke"
              initial={reduce ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: reduce ? 0 : 0.65 }}
            />
            {buckets.map((b, i) =>
              b.errors > 0 ? (
                <path key={i} d={`M${x(i)} 135l-4 7h8z`} fill="var(--mcp-alert)" />
              ) : null,
            )}
            <path d={`M${x(inspect ?? 23)} 5V133`} stroke="var(--mcp-ink)" strokeDasharray="2 4" />
            <circle cx={x(inspect ?? 23)} cy={y(selected.calls)} r="4" fill="var(--mcp-ink)" />
          </svg>
          <input
            aria-label="Inspect hourly MCP traffic"
            aria-valuetext={
              formatHour.format(selected.at) +
              ", " +
              selected.calls +
              " calls, " +
              selected.errors +
              " failed or denied"
            }
            type="range"
            min="0"
            max="23"
            value={inspect ?? 23}
            onChange={(e) => setInspect(Number(e.target.value))}
            onPointerMove={(e) => {
              if (e.pointerType === "mouse") {
                const rect = e.currentTarget.getBoundingClientRect();
                setInspect(
                  Math.max(
                    0,
                    Math.min(23, Math.round(((e.clientX - rect.left) / rect.width) * 23)),
                  ),
                );
              }
            }}
          />
        </div>
        <div className="mcp-axis">
          {[0, 8, 16, 23].map((i) => (
            <time key={i}>{formatHour.format(buckets[i].at)}</time>
          ))}
        </div>
      </div>
    </Card>
  );
}
