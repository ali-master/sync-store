import { useEffect, useRef, useState } from "react";
import { GitBranch, GitCommitHorizontal, GitMerge, ChevronRight, Waypoints } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { graphWindow } from "@/lib/flag-history";
import type { FlagCommit, FlagHead } from "../../../../packages/flags/src";

const colors = ["#56e7bc", "#b7a3ff", "#ffbd77", "#75caff", "#fa9abb", "#d4e66e"];
export function branchColor(branch: string, heads: FlagHead[]) {
  if (branch === "main") return colors[0];
  const index = heads.findIndex((h) => h.branch === branch);
  return colors[1 + (Math.max(0, index - 1) % (colors.length - 1))];
}

export function BranchGraph({
  commits,
  newest,
  heads,
  branch,
  version,
  select,
  checkout,
  audit,
}: {
  commits: FlagCommit[];
  newest: number;
  heads: FlagHead[];
  branch: string;
  version: number;
  select: (branch: string) => void;
  checkout: (version: number) => void;
  audit: (version: number) => void;
}) {
  const reduced = useReducedMotion();
  const [hover, focus] = useState<number>();
  const viewport = useRef<HTMLDivElement>(null);
  const nodes = graphWindow(commits, version);
  const selected = commits.find((c) => c.version === version);
  const active = commits.find((c) => c.version === hover) ?? selected;
  const lanes = [...new Set(["main", ...nodes.map((n) => n.branch), branch])];
  const count = nodes.length;
  const height = Math.max(130, lanes.length * 48 + 16);
  const y = (name: string) => height / 2 + (lanes.indexOf(name) - (lanes.length - 1) / 2) * 48;
  const x = (index: number) => (count === 1 ? 50 : 5 + (index * 90) / (count - 1));
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const node = el.querySelector<HTMLElement>('[aria-current="true"]');
    const gutter = (node?.offsetParent as HTMLElement | null)?.offsetLeft ?? 0;
    el.scrollLeft = node ? node.offsetLeft - (el.clientWidth - gutter) / 2 : el.scrollWidth;
    el.scrollTop = node ? node.offsetTop - el.clientHeight / 2 : 0;
  }, [version, count, nodes[0]?.version]);
  return (
    <section
      aria-label="Branch graph"
      className="isolate relative overflow-hidden rounded-[22px] border border-white/10 bg-[#10232c] text-white shadow-sm"
    >
      <div
        aria-hidden
        className="absolute inset-0 -z-10"
        style={{
          background:
            "radial-gradient(ellipse at 88% 0%, #0c584e99, transparent 56%), radial-gradient(ellipse at 0% 100%, #38346573,transparent 58%),linear-gradient(112deg,#111e29,#102731)",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-0 -z-10 opacity-20"
        style={{
          backgroundImage: "radial-gradient(#9dbfc5 0.75px, transparent 1px)",
          backgroundSize: "16px 16px",
          maskImage: "linear-gradient(transparent,black 30%,black 75%,transparent)",
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 pt-4">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Waypoints size={17} className="text-emerald-300" />
          Branch graph
        </h2>
        <div className="flex items-center gap-3 text-xs text-[#b7cbd4]">
          <span>
            {heads.length} {heads.length === 1 ? "branch" : "branches"}
          </span>
          <span className="h-3 w-px bg-white/20" />
          <span>
            {count === 1
              ? "1 revision"
              : nodes.at(-1)?.version === newest
                ? "Latest " + count + " revisions"
                : "v" + nodes[0]?.version + " – v" + nodes.at(-1)?.version}
          </span>
        </div>
      </div>
      <div
        ref={viewport}
        className="relative my-2 max-h-60 overflow-auto [scrollbar-width:thin] [scrollbar-color:#506777_transparent]"
      >
        <div className="relative" style={{ height, minWidth: Math.max(320, count * 57 + 144) }}>
          <div className="sticky left-0 z-10 h-full w-[128px] bg-linear-to-r from-[#142333] via-[#142333] via-90% to-transparent @4xl:bg-none @xl:w-[162px]">
            {lanes.map((lane) => (
              <button
                type="button"
                key={lane}
                title={"Open " + lane}
                onClick={() => select(lane)}
                aria-pressed={branch === lane}
                className="absolute left-3 flex max-w-[105px] -translate-y-1/2 cursor-pointer items-center gap-1.5 rounded-lg border border-transparent px-2 py-1.5 font-mono text-xs font-medium hover:bg-white/10 focus-visible:outline-white aria-pressed:border-white/15 aria-pressed:bg-white/10 @xl:left-4 @xl:max-w-[140px]"
                style={{ top: y(lane), color: branchColor(lane, heads) }}
              >
                <GitBranch size={13} className="shrink-0" />
                <span className="truncate">{lane}</span>
              </button>
            ))}
          </div>
          <div className="absolute inset-y-0 right-5 left-[125px] @xl:left-[162px]">
            <svg
              aria-hidden
              className="absolute size-full overflow-visible"
              viewBox={`0 0 1000 ${height}`}
              preserveAspectRatio="none"
              fill="none"
            >
              {count === 1 &&
                Array.from({ length: 16 }, (_, i) => {
                  const spread = (i - 7.5) * 7;
                  return (
                    <motion.path
                      key={i}
                      d={`M0 ${65 + spread} C210 ${65 - spread * 1.6} 265 ${65 + spread * 1.4} 500 65 S800 ${65 + spread * 1.7} 1000 ${65 - spread}`}
                      stroke={i < 8 ? "#68edc3" : "#aaa0ff"}
                      opacity={0.24 - Math.abs(spread) / 330}
                      vectorEffect="non-scaling-stroke"
                      initial={reduced ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.6 }}
                    />
                  );
                })}
              {lanes.map((lane) => (
                <path
                  key={lane}
                  d={`M0 ${y(lane)}H1000`}
                  stroke="white"
                  opacity=".18"
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray="3 5"
                />
              ))}
              {nodes.map((node, index) =>
                [node.parent, node.mergedFrom].map((id, i) => {
                  if (id == null) return null;
                  const from = nodes.findIndex((n) => n.version === id);
                  const parent = nodes[from];
                  const start = parent ? x(from) * 10 : 0,
                    end = x(index) * 10;
                  const y1 = y(parent?.branch ?? node.branch),
                    y2 = y(node.branch);
                  const bend = Math.min((end - start) / 2, 58);
                  const path =
                    i === 0
                      ? `M${start} ${y1} C${start + bend} ${y1},${start + bend} ${y2},${start + bend * 2} ${y2} H${end}`
                      : `M${start} ${y1} H${end - bend * 2} C${end - bend} ${y1},${end - bend} ${y2},${end} ${y2}`;
                  return (
                    <motion.path
                      key={node.version + "-" + i}
                      d={path}
                      initial={reduced ? false : { pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.44, delay: index * 0.04 }}
                      stroke={branchColor(i === 1 && parent ? parent.branch : node.branch, heads)}
                      strokeWidth={2.25}
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                }),
              )}
            </svg>
            {nodes.map((node, i) => {
              const color = branchColor(node.branch, heads);
              const current = node.version === version;
              const isHead = heads.some((h) => h.version === node.version);
              const MergeIcon = node.action === "merge" ? GitMerge : null;
              return (
                <button
                  type="button"
                  key={node.version}
                  aria-current={current ? "true" : undefined}
                  aria-label={`Checkout v${node.version} · ${node.branch} · ${node.message}`}
                  title={node.message}
                  onPointerEnter={() => focus(node.version)}
                  onPointerLeave={() => focus(undefined)}
                  onFocus={() => focus(node.version)}
                  onBlur={() => focus(undefined)}
                  onClick={() => checkout(node.version)}
                  className="group absolute grid size-10 -translate-1/2 cursor-pointer place-items-center rounded-full focus-visible:outline-white"
                  style={{ left: x(i) + "%", top: y(node.branch), color }}
                >
                  <motion.span
                    initial={reduced ? false : { scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{
                      delay: reduced ? 0 : i * 0.04,
                      type: "spring",
                      stiffness: 300,
                      damping: 20,
                    }}
                    className="relative grid place-items-center"
                  >
                    {current && (
                      <span
                        className="absolute size-8 rounded-full border opacity-40"
                        style={{ boxShadow: "0 0 22px 4px " + color + "60" }}
                      />
                    )}
                    <span
                      className={
                        "grid place-items-center rounded-full border-2 group-hover:scale-125 motion-safe:transition-transform " +
                        (MergeIcon ? "size-5" : isHead ? "size-4" : "size-3")
                      }
                      style={{
                        backgroundColor: current || isHead ? color : "#132332",
                        boxShadow: "0 0 0 3px #142630",
                      }}
                    >
                      {MergeIcon ? (
                        <MergeIcon
                          size={12}
                          style={{ color: current || isHead ? "#132332" : color }}
                        />
                      ) : (
                        isHead && <span className="size-1.5 rounded-full bg-[#11262d]" />
                      )}
                    </span>
                  </motion.span>
                  <span
                    className={
                      "absolute -top-2 font-mono text-[11px] group-hover:text-white " +
                      (current || isHead ? "font-semibold" : "text-slate-400")
                    }
                  >
                    v{node.version}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-white/10 bg-black/15 px-5 py-3 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <GitCommitHorizontal size={17} className="shrink-0 text-slate-400" />
          <span
            className="font-mono font-semibold"
            style={{ color: branchColor(active?.branch ?? branch, heads) }}
          >
            v{active?.version ?? version}
          </span>
          <span className="truncate text-slate-200">
            {active?.message ?? "Historical snapshot"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => audit(version)}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-emerald-200 hover:text-white"
        >
          View audit
          <ChevronRight size={14} />
        </button>
      </div>
    </section>
  );
}
