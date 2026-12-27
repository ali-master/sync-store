import { createSelectBox } from "./ui/select";
import { diffHTML, pre } from "./ui/json";
import {
  annotate,
  compareSessions,
  maxFileSize,
  parseTrace,
  redact,
  serializeTrace,
} from "./replay";
import { convergence, diagnose, lineage, flamegraph, type Budgets } from "./diagnostics";
import { inspectJSON, propertyHistory, query } from "./inspector";
import { watchTabs } from "./tabs";
import { mountLab } from "./lab";
import { generateTest, type Runner } from "./generate";
import { escape as h } from "./view";
import type { Trace, Resources } from "./recorder";
import type { DevtoolsPlugin } from "./plugins";
import type { mountUniverse } from "./universe";

export interface PanelOptions {
  dock?: {
    defaultOpen?: boolean;
    trigger?: HTMLButtonElement;
    reserveSpace?: boolean;
    label?: string;
  };
  plugins?: DevtoolsPlugin[];
  budgets?: Budgets;
  ask?: (trace: Trace, question: string) => Promise<{ text: string; evidence: number[] }>;
}
interface Context {
  read: () => Trace;
  position: () => number;
  pause: () => void;
  load: (trace: Trace, index: number) => void;
  select: (index: number) => void;
  resources: () => Resources[];
}
export function saveFile(name: string, text: string, type = "text/plain") {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const jump = (id: number) => `<button data-jump="${id}">#${id}</button>`;
export function studio(panel: HTMLElement, ctx: Context, options: PanelOptions) {
  const plugins = options.plugins ?? [];
  const pages = [
    "Timeline",
    "JSON X-Ray",
    "Sync DNA",
    "Health",
    "Profiler",
    "Universe",
    "Lab",
    "Sessions",
    "Tabs",
    "Tests",
    ...(options.ask ? ["AI"] : []),
    ...plugins.map((p) => p.name),
  ];
  const nav = panel.querySelector<HTMLElement>(".tools")!;
  const area = panel.querySelector<HTMLElement>(".studio")!;
  const log = panel.querySelector<HTMLElement>(".workspace")!;
  const menu = panel.querySelector<HTMLDialogElement>("dialog")!;
  const item = (i: number) => `<button data-page="${i}">${h(pages[i])}</button>`;
  nav.innerHTML =
    pages.map((_, i) => item(i)).join("") +
    '<button class="palette" aria-label="Command palette">⌘ K</button>';
  menu.innerHTML =
    '<input aria-label="Find command" placeholder="Jump to a tool…"><div>' +
    pages.map((_, i) => item(i)).join("") +
    "</div>";
  const find = menu.querySelector("input")!;
  find.oninput = () =>
    menu
      .querySelectorAll("button")
      .forEach(
        (b) => (b.hidden = !b.textContent?.toLowerCase().includes(find.value.toLowerCase())),
      );
  find.onkeydown = (e) => {
    if (e.key === "Enter")
      menu
        .querySelector("button:not([hidden])")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  };
  let page = 0,
    cleanup: (() => void) | undefined,
    universe: ReturnType<typeof mountUniverse> | undefined;
  const samples: { time: string; cache: number; listeners: number; leases: number }[] = [];
  let compare: Trace | undefined,
    revision = 0;

  function openPalette() {
    find.value = "";
    find.dispatchEvent(new Event("input"));
    menu.showModal();
    find.focus();
  }
  const shortcut = (e: KeyboardEvent) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "k" &&
      !panel.hidden &&
      panel.isConnected
    ) {
      e.preventDefault();
      openPalette();
    }
  };
  document.addEventListener("keydown", shortcut);
  function click(e: Event) {
    const b = (e.target as Element).closest("button");
    if (!b) return;
    if (b.classList.contains("palette")) openPalette();
    if (b.dataset.page !== undefined) {
      menu.close();
      page = Number(b.dataset.page);
      if (page !== 0 && pages[page] !== "Universe") ctx.pause();
      render();
    }
    if (b.dataset.jump !== undefined) {
      const idx = ctx.read().events.findIndex((v) => v.id === Number(b.dataset.jump));
      if (idx >= 0) {
        page = 0;
        ctx.select(idx);
        render();
      }
    }
  }
  panel.addEventListener("click", click);
  const input = (selector: string) => area.querySelector<HTMLInputElement>(selector)!;
  function fail(error: unknown) {
    area.textContent = error instanceof Error ? error.message : "Unable to open tool";
  }
  function render() {
    const version = ++revision;
    cleanup?.();
    cleanup = undefined;
    const trace = ctx.read(),
      pos = ctx.position(),
      event = trace.events[pos];
    if (pages[page] !== "Universe") {
      universe?.dispose();
      universe = undefined;
    }
    nav
      .querySelectorAll("button[data-page]")
      .forEach((b, i) => b.setAttribute("aria-pressed", String(i === page)));
    log.hidden = page !== 0;
    area.hidden = page === 0;
    if (!page) {
      area.replaceChildren();
      return;
    }
    if (universe) {
      universe.update(trace, pos);
      return;
    }
    area.replaceChildren();
    try {
      const plugin = plugins[page - (pages.length - plugins.length)];
      if (plugin) {
        cleanup = plugin.mount(area, structuredClone(trace), pos) || undefined;
        return;
      }
      switch (pages[page]) {
        case "JSON X-Ray": {
          if (!event?.payload) {
            area.innerHTML =
              "<h2>No values in this event</h2><p>Select a captured local or remote change. Values require captureValues on disposable data and are omitted above 32 KiB.</p>";
            break;
          }
          const payload = event.payload,
            rows = inspectJSON(event);
          area.innerHTML = `<div class="actions"><h2>${h(event.key ?? "JSON")} · ${event.bytes ?? 0} B</h2><input placeholder="$.theme" value="$" aria-label="JSONPath"><button class="query">Query</button></div><div class="result"></div>
       ${diffHTML(JSON.parse(payload.before), JSON.parse(payload.after), "layout")}
       <details><summary>Metadata · TTL ${event.ttl ?? "—"} ms · v${event.version ?? "—"}</summary>${pre(JSON.parse(payload.metadata ?? "null"))}</details>
       <h3>Property history</h3><span class="property"></span><div class="history"></div>`;
          input(".query").onclick = () => {
            try {
              input(".result").innerHTML = pre(
                query(JSON.parse(payload.after), input("input").value),
              );
            } catch {
              input(".result").textContent = "Invalid or unsupported JSONPath.";
            }
          };
          const history = (value: string) => {
            try {
              const records = propertyHistory(trace, event.key!, rows[Number(value)].path);
              const list = input(".history");
              list.innerHTML = records
                .map(
                  (r) =>
                    `<details><summary>#${r.id} · ${h(r.client)} · ${h(r.change)}</summary><div></div></details>`,
                )
                .join("");
              list.querySelectorAll("details").forEach((detail, i) => {
                detail.ontoggle = () => {
                  const r = records[i];
                  detail.querySelector("div")!.innerHTML = detail.open
                    ? jump(r.id) + diffHTML(r.before, r.after, "history-" + r.id)
                    : "";
                };
              });
            } catch {
              input(".history").textContent = "History exceeds inspection limits.";
            }
          };
          cleanup = createSelectBox(input(".property"), {
            label: "Property history",
            value: "0",
            options: rows.map((r, i) => ({
              value: String(i),
              label: `${r.path} · ${r.change} · ${r.bytes} B${r.duplicateOf ? " · duplicate of " + r.duplicateOf : ""}`,
            })),
            onValueChange: history,
          }).dispose;
          history("0");
          break;
        }
        case "Sync DNA": {
          if (!event) {
            area.textContent = "Waiting for a write.";
            break;
          }
          const chain = lineage(trace, event.id);
          area.innerHTML = `<h2>Write lineage · #${event.id}</h2><p>Linked events share a write or revision ID. Other rows only share the key.</p>
       ${event.key !== undefined ? pre(convergence(trace, event.key)) : ""}
       ${chain.map((e) => `<div class="strand">${jump(e.id)}<b>${h(e.client)}</b> ${h(e.kind)} · ${h(e.operation ?? e.key ?? "")} <code>${h(e.write ?? "")} ${h(e.revision ?? "")}</code><small>${e.evidence}</small></div>`).join("")}`;
          break;
        }
        case "Health": {
          const d = diagnose(trace, options.budgets);
          const longest = Math.max(1, ...d.spans.map((e) => e.durationMs!));
          area.innerHTML = `<div class="split"><div><h2>Why didn’t it sync?</h2>${d.findings.map((f) => `<div class="finding">${jump(f.id)} <b>${h(f.cause)}</b><br>${h(f.action)}</div>`).join("") || "<p>No issue detected in this window.</p>"}
       <h3>Outbox, subscriptions & cache</h3>${pre(ctx.resources())}<small>Current SDK resources · size in bytes. Empty for imported sessions.</small></div>
       <div><h2>Key heatmap · payload bytes</h2>${d.heat.map((k) => `<div class="heat" style="--pct:${(100 * k.events) / d.heat[0].events}%">${h(k.key)} · ${k.events} events · ${k.bytes} B · ${k.conflicts} conflicts</div>`).join("")}
       <h3>Protocol & request spans</h3>${d.spans.map((e) => `<div class="heat" style="--pct:${(100 * e.durationMs!) / longest}%">${jump(e.id)} ${h(e.protocol ?? e.kind)} ${h(e.operation ?? "")} ${e.statusCode ?? ""} · ${e.durationMs!.toFixed(1)} ms</div>`).join("") || "<p>No timed requests observed.</p>"}</div></div>`;
          break;
        }
        case "Profiler": {
          const graph = flamegraph(trace);
          const requests = trace.events.filter((e) => e.kind === "request");
          const capture = () => {
            const resources = ctx.resources();
            if (resources.length) {
              samples.push({
                time: new Date().toISOString().slice(11, 19),
                cache: resources.reduce((n, r) => n + r.cacheSize, 0),
                listeners: resources.reduce((n, r) => n + r.listeners, 0),
                leases: resources.reduce(
                  (n, r) => n + r.subscriptions.reduce((sum, k) => sum + k.leases, 0),
                  0,
                ),
              });
              if (samples.length > 60) samples.shift();
            }
            const max = Math.max(1, ...samples.map((s) => s.cache));
            input(".samples").innerHTML =
              samples
                .map(
                  (s) =>
                    `<div class="heat" style="--pct:${(100 * s.cache) / max}%">${s.time} · ${s.cache} cache bytes · ${s.listeners} listeners · ${s.leases} leases</div>`,
                )
                .join("") || "<p>Attach a live SDK client to sample memory.</p>";
          };
          area.innerHTML = `<div class="split"><div><h2>Write flamegraph</h2>
      ${
        graph
          .map(
            (
              g,
            ) => `<div class="span">${jump(g.first)} ${h(g.write)} · ${h(g.key ?? "")} · ${g.duration.toFixed(1)} ms · ${g.complete ? "ACK" : "open"}
      ${g.children.map((c) => `<div style="margin-left:${(100 * c.start) / g.duration}%;width:${Math.max(0.5, (100 * c.duration) / g.duration)}%;background:${c.success ? "#448680" : "#ba684e"}">${jump(c.id)} ${h(c.operation ?? "")}</div>`).join("")}</div>`,
          )
          .join("") || "<p>No instrumented writes.</p>"
      }
      <h3>HTTP & socket frames</h3>${requests.map((e) => `<div class="strand">${jump(e.id)} ${h(e.protocol ?? "")} ${h(e.operation ?? "")} ${e.statusCode ?? ""} · ${e.durationMs?.toFixed(2) ?? "incoming"} ${e.durationMs === undefined ? "" : "ms"}</div>`).join("")}</div>
      <div><h2>Cache & subscriptions</h2><button class="sample">Sample now</button><div class="samples"></div>${pre(ctx.resources())}</div></div>`;
          input(".sample").onclick = capture;
          capture();
          break;
        }
        case "Universe": {
          area.innerHTML =
            "<h2>Sync Universe</h2><small>Recent activity replay · drag to orbit · scroll to zoom · select a client to inspect</small>";
          import("./universe")
            .then((m) => {
              if (version !== revision) return;
              universe = m.mountUniverse(area, ctx.read(), (id) => {
                page = 0;
                ctx.select(ctx.read().events.findIndex((e) => e.id === id));
                render();
              });
              universe.update(ctx.read(), ctx.position());
            })
            .catch(() => {
              if (version === revision)
                area.innerHTML =
                  "<p>WebGL 2 unavailable. Use Timeline to inspect this session.</p>";
            });
          break;
        }
        case "Sessions": {
          const counts = compare && compareSessions(trace, compare);
          const comparison = counts
            ? diffHTML(
                Object.fromEntries(counts.map((r) => [r.kind, r.left])),
                Object.fromEntries(counts.map((r) => [r.kind, r.right])),
                "session-layout",
                ["Current", "Imported"],
              )
            : "";
          area.innerHTML = `<div class="actions"><button class="save">Save redacted .synctrace</button><button class="private">Save private copy</button><button class="open">Import</button><button class="compare">Compare</button><input type="file" accept=".synctrace,.json" hidden></div>
       <p>Private copies include notes, exposed keys and any captured values. Import replaces the current view.</p>
       <div class="actions"><input class="note" placeholder="Bookmark #${event?.id ?? "—"}" maxlength="512" aria-label="Bookmark"><button class="mark">Save bookmark</button></div>
       ${(trace.notes ?? []).map((n) => `<div class="strand">${jump(n.id)} ${h(n.text)}</div>`).join("")}
       ${compare ? "<h3>Current vs imported</h3>" + comparison + "<details><summary>Event count deltas</summary>" + pre(counts) + "</details>" : ""}<p role="status"></p>`;
          function save(includePrivate: boolean) {
            try {
              saveFile(
                "session.synctrace",
                serializeTrace(trace, { includePrivate }),
                "application/json",
              );
            } catch (e) {
              fail(e);
            }
          }
          input(".save").onclick = () => save(false);
          input(".private").onclick = () => {
            if (confirm("Save private data including captured values, keys and notes?")) save(true);
          };
          input(".mark").disabled = !event;
          input(".note").value = trace.notes?.find((n) => n.id === event?.id)?.text ?? "";
          input(".mark").onclick = () => {
            ctx.load(annotate(trace, event.id, input(".note").value), pos);
          };
          const file = input("[type=file]");
          let diff = false;
          input(".open").onclick = () => {
            diff = false;
            file.click();
          };
          input(".compare").onclick = () => {
            diff = true;
            file.click();
          };
          file.onchange = async () => {
            try {
              const f = file.files?.[0];
              if (!f) return;
              if (f.size > maxFileSize) throw new Error();
              const parsed = parseTrace(await f.text());
              if (version !== revision) return;
              if (diff) {
                compare = parsed;
                render();
              } else {
                compare = undefined;
                page = 0;
                ctx.load(parsed, parsed.events.length - 1);
                render();
              }
            } catch {
              if (version === revision)
                input("[role=status]").textContent = "Invalid session or file larger than 16 MiB.";
            } finally {
              file.value = "";
            }
          };
          break;
        }
        case "Tabs": {
          area.innerHTML =
            '<h2>Same-origin tabs</h2><p>Enter the channel used by publishTab in another development tab. Only redacted sessions are shared.</p><div class="actions"><input aria-label="Channel" placeholder="Channel"><button>Listen</button></div><div class="peers"></div>';
          const peers = new Map<string, Trace>();
          const list = input(".peers");
          input("button").onclick = () => {
            const channel = input("input").value.trim();
            if (!channel) return;
            cleanup?.();
            peers.clear();
            list.textContent = "Listening…";
            cleanup = watchTabs(channel, (id, t) => {
              if (t) peers.set(id, t);
              else peers.delete(id);
              list.replaceChildren();
              for (const [name, session] of peers) {
                const b = document.createElement("button");
                b.textContent =
                  "Tab " + name.slice(0, 8) + " · " + session.events.length + " events";
                b.onclick = () => {
                  page = 0;
                  ctx.load(session, session.events.length - 1);
                };
                list.append(b);
              }
            });
          };
          break;
        }
        case "Tests": {
          area.innerHTML =
            '<div class="actions"><h2>Generate a regression test</h2><span class="runner"></span><button class="download-test">Download test</button></div><pre></pre>';
          const update = (runner: string) =>
            (input("pre").textContent = generateTest(trace, runner as Runner));
          cleanup = createSelectBox(input(".runner"), {
            label: "Runner",
            value: "bun",
            options: ["bun", "vitest", "jest", "playwright"].map((value) => ({
              value,
              label: value,
            })),
            onValueChange: update,
          }).dispose;
          update("bun");
          input(".download-test").onclick = () =>
            saveFile("session.test.ts", input("pre").textContent!);
          break;
        }
        case "Lab":
          cleanup = mountLab(area, trace, pos);
          break;
        case "AI": {
          area.innerHTML =
            '<h2>Ask about this session</h2><textarea aria-label="Question" rows="3"></textarea><button>Send question and redacted events</button><pre></pre><div></div>';
          input("button").onclick = async () => {
            if (!confirm("Send this question and redacted diagnostics to your configured model?"))
              return;
            try {
              const answer = await options.ask!(redact(trace), input("textarea").value);
              if (version !== revision) return;
              input("pre").textContent = answer.text;
              input("div").innerHTML = answer.evidence
                .filter((id) => Number.isSafeInteger(id))
                .map(jump)
                .join("");
            } catch {
              if (version === revision) input("pre").textContent = "Provider request failed.";
            }
          };
          break;
        }
      }
    } catch (e) {
      fail(e);
    }
  }
  render();
  return {
    render,
    dispose() {
      revision++;
      cleanup?.();
      universe?.dispose();
      document.removeEventListener("keydown", shortcut);
      panel.removeEventListener("click", click);
    },
  };
}
