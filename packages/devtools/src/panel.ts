import { bindDock } from "./ui/dock";
import { createSelectBox } from "./ui/select";
import type { Devtools, Trace } from "./recorder";
import { renderReport } from "./report";
import { brand, clock, colors, escape, inspect, isIssue, summary, timeline } from "./view";
import { studio, type PanelOptions } from "./studio";
import { styles } from "./styles";

const icons = {
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  minimize: "M4 12h16",
  expand: "M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6",
  restore: "M10 4v6H4m16 0h-6V4M4 14h6v6m4 0v-6h6",
  prev: "M6 5v14m12-14L8 12l10 7Z",
  next: "M18 5v14M6 5l10 7-10 7Z",
  play: "M6 4v16l13-8Z",
  pause: "M8 5v14m8-14v14",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0l5 5",
};
function icon(name: keyof typeof icons) {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}

/** Mount inline in a target, or as a collapsible dock. Unmounting never closes SDK clients. */
export function mountDevtools(
  source: Devtools | Trace,
  target?: HTMLElement,
  options: PanelOptions = {},
): () => void {
  const host = document.createElement("div");
  host.dataset.syncDevtools = "";
  const badge =
    !target && options.dock?.label
      ? `<span class="dock-badge">${escape(options.dock.label)}</span>`
      : "";
  const root = host.attachShadow({ mode: "open" });
  const live = "snapshot" in source;
  let trace = live ? source.snapshot() : source;
  let cursor = trace.events.length - 1;
  let following = live;
  let timer: ReturnType<typeof setInterval> | undefined;
  let frame = 0;
  root.innerHTML = `<style>${styles}</style>
    <button class="launcher" aria-expanded="false" title="Open DevTools · Drag to a screen edge or use arrow keys" aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown" ${target ? "hidden" : ""}>${brand}${badge}</button>
    <section class="panel ${target ? "" : "dock"}" aria-label="Sync Store DevTools" ${target ? "" : "hidden"}>
      ${target ? "" : `<div class="grip" role="separator" aria-label="Resize DevTools" tabindex="0"></div><div class="dock-body">`}
      <header>${target ? "" : `<button class="move" aria-label="Move dock" aria-expanded="false" title="Drag to move · Click to choose a position"><svg width="16" height="20" viewBox="0 0 16 20" fill="currentColor" aria-hidden="true">${[4, 10, 16].map((y) => `<circle cx="5" cy="${y}" r="1.6"/><circle cx="11" cy="${y}" r="1.6"/>`).join("")}</svg></button>`}${brand}${badge}<span class="mode"></span>
        <button class="export">${icon("export")} Export report</button>
        ${
          target
            ? ""
            : `<button class="expand">${icon("expand")}${icon("restore")}</button>
        <button class="close" aria-label="Minimize DevTools">${icon("minimize")}</button>`
        }
      </header>
      <nav class="tools" aria-label="DevTools panels"></nav><dialog aria-label="Command palette"></dialog>
      <div class="toolbar">
        <h2>Timeline</h2><span class="position"></span>
        <div class="transport">
          <span class="speed"></span>
          <button class="prev" aria-label="Previous event">${icon("prev")}</button>
          <button class="play"></button>
          <button class="next" aria-label="Next event">${icon("next")}</button>
          <button class="latest">${live ? "Go live" : "Latest"}</button>
        </div>
      </div>
      <div class="scope">
        <div class="tracks"></div>
        <input type="range" min="0" aria-label="Event cursor">
      </div>
      <div class="legend"><span>Event order</span><span>Peak · queued writes (0–5+)</span><button class="issues" title="Jump to next issue"></button></div>
      <div class="studio" hidden></div>
      <div class="workspace">
        <div class="log">
          <div class="filters"><h2>Event stream</h2><span class="count"></span>
            <label>${icon("search")}<input type="search" aria-label="Filter events" placeholder="Filter events…"></label>
          </div>
          <div class="columns"><span>Time · UTC</span><span>Client</span><span>Event</span><span>Key / state</span></div>
          <div class="rows" role="group" aria-label="Recorded events"></div>
        </div>
        <aside><h2>Inspector</h2><div class="detail"></div><button class="related"></button></aside>
      </div>
    ${target ? "" : "</div>"}
    </section>`;
  (target ?? document.body).append(host);
  const el = (selector: string) => root.querySelector<HTMLElement>(selector)!;
  const range = root.querySelector<HTMLInputElement>("[type=range]")!;
  const search = root.querySelector<HTMLInputElement>("[type=search]")!;
  const panel = el(".panel");
  const rows = el(".rows");
  let tracks = new Map(trace.initial.map((s, i) => [s.client, colors[i % colors.length]]));

  let imported = false;
  const tools = studio(
    panel,
    {
      read: () => trace,
      position: () => cursor,
      pause: stop,
      select,
      resources: () => (live && !imported ? source.resources() : []),
      load(next, index) {
        stop();
        imported = true;
        trace = next;
        cursor = index;
        tracks = new Map(trace.initial.map((s, i) => [s.client, colors[i % colors.length]]));
        search.value = "";
        refresh();
      },
    },
    options,
  );
  function renderRows() {
    const query = search.value.toLowerCase().trim();
    const matches = trace.events
      .map((event, index) => ({ event, index }))
      .filter(({ event: e }) =>
        [e.client, e.kind, e.key, e.state].some((v) => v?.toLowerCase().includes(query)),
      );
    el(".count").textContent = String(matches.length);
    const focused = root.activeElement?.closest<HTMLElement>("[data-id]")?.dataset.id;
    rows.innerHTML =
      matches
        .reverse()
        .map(
          ({ event, index }) => `
      <button data-id="${index}" style="--track:${tracks.get(event.client)}">
        <time>${clock(event.at)}</time><span class="name">${escape(event.client)}</span>
        <span><b class="kind">${escape(event.kind)}</b></span><code>${escape(summary(event))}</code>
      </button>`,
        )
        .join("") || `<p>${query ? "No matching events." : "Listening for SDK events…"}</p>`;
    if (focused)
      rows.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus({ preventScroll: true });
  }

  function draw() {
    const { events } = trace;
    const event = events[cursor];
    const playing = timer !== undefined;
    const running = following || playing;
    el(".mode").textContent = following
      ? "Live"
      : playing
        ? "Replay"
        : live
          ? "Paused"
          : "Recorded";
    el(".mode").classList.toggle("running", running);
    el(".position").textContent = `${cursor + 1} / ${events.length}`;
    el(".play").innerHTML = icon(running ? "pause" : "play");
    el(".play").setAttribute("aria-label", running ? "Pause view" : "Replay events");
    el(".prev").toggleAttribute("disabled", cursor <= 0);
    el(".next").toggleAttribute("disabled", cursor >= events.length - 1);
    el(".play").toggleAttribute("disabled", !events.length && !following);
    range.max = String(Math.max(0, events.length - 1));
    range.value = String(cursor);
    range.disabled = events.length < 2;
    const problems = events.filter(isIssue);
    const issues = el(".issues");
    issues.textContent =
      problems.length === 1
        ? "1 issue ↗"
        : problems.length + " issues" + (problems.length ? " ↗" : "");
    issues.toggleAttribute("disabled", !problems.length);
    const related = el(".related");
    related.hidden = event?.key === undefined;
    if (!related.hidden) {
      const count = events.filter((e) => e.key === event.key).length;
      related.textContent =
        count > 1 ? `Next on this key · ${count} events →` : "Only event on this key";
      related.toggleAttribute("disabled", count < 2);
    }
    el(".tracks").innerHTML = timeline(trace, cursor);
    rows.querySelector("[aria-current]")?.removeAttribute("aria-current");
    const row = rows.querySelector<HTMLElement>(`[data-id="${cursor}"]`);
    if (row) {
      row.setAttribute("aria-current", "true");
      if (
        row.offsetTop < rows.scrollTop ||
        row.offsetTop + row.offsetHeight > rows.scrollTop + rows.clientHeight
      ) {
        rows.scrollTop = row.offsetTop - rows.clientHeight / 2;
      }
    }
    el(".detail").innerHTML = event
      ? `
      <div class="selected" style="--track:${tracks.get(event.client)}"><b class="kind">${escape(event.kind)}</b>
      <strong>${escape(summary(event))}</strong><span>#${escape(event.id)}</span></div>
      ${inspect(event)}`
      : "<p>Choose an event to inspect its client state.</p>";
    tools.render();
  }

  function refresh() {
    frame = 0;
    if (live && following) {
      trace = source.snapshot();
      tracks = new Map(trace.initial.map((s, i) => [s.client, colors[i % colors.length]]));
      cursor = trace.events.length - 1;
    }
    renderRows();
    draw();
  }
  function stop() {
    following = false;
    clearInterval(timer);
    timer = undefined;
  }
  function select(index: number) {
    stop();
    cursor = index;
    draw();
  }
  function jump(matches: (event: Trace["events"][number]) => boolean) {
    const next = trace.events.findIndex((e, i) => i > cursor && matches(e));
    const index = next === -1 ? trace.events.findIndex(matches) : next;
    if (index >= 0) {
      search.value = "";
      renderRows();
      select(index);
    }
  }
  el(".issues").onclick = () => jump(isIssue);
  el(".related").onclick = () => jump((event) => event.key === trace.events[cursor].key);
  range.oninput = () => select(range.valueAsNumber);
  search.oninput = () => {
    renderRows();
    draw();
  };
  rows.onclick = (e) => {
    const id = (e.target as Element).closest<HTMLElement>("button")?.dataset.id;
    if (id) select(Number(id));
  };
  el(".prev").onclick = () => select(cursor - 1);
  el(".next").onclick = () => select(cursor + 1);
  let speed = 1;
  const speedControl = createSelectBox(el(".speed"), {
    label: "Playback speed",
    value: "1",
    options: ["0.5", "1", "2", "4"].map((value) => ({ value, label: value + "×" })),
    onValueChange(value) {
      speed = Number(value);
      if (timer !== undefined) {
        stop();
        el(".play").click();
      }
    },
  });
  el(".play").onclick = () => {
    if (following || timer !== undefined) return select(cursor);
    if (cursor === trace.events.length - 1) cursor = 0;
    if (cursor < trace.events.length - 1) {
      timer = setInterval(() => {
        cursor++;
        if (cursor === trace.events.length - 1) stop();
        draw();
      }, 500 / speed);
    }
    draw();
  };
  el(".latest").onclick = () => {
    stop();
    following = live;
    imported = false;
    cursor = trace.events.length - 1;
    refresh();
  };
  el(".export").onclick = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([renderReport(trace)], { type: "text/html" }));
    link.download = "sync-store-trace.html";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  let detachDock: (() => void) | undefined;
  if (!target) {
    el(".export").before(el(".tools"));
    let rendered = false;
    detachDock = bindDock(
      host,
      panel,
      root.querySelector<HTMLButtonElement>(".launcher")!,
      options.dock,
      () => {
        if (!rendered || following) refresh();
        rendered = true;
      },
      () => {
        if (timer !== undefined) {
          stop();
          rendered = false;
        }
      },
    );
  } else refresh();
  const unsubscribe = live
    ? source.subscribe(() => {
        if (following && !panel.hidden && !frame) frame = requestAnimationFrame(refresh);
      })
    : undefined;
  return () => {
    detachDock?.();
    unsubscribe?.();
    speedControl.dispose();
    tools.dispose();
    stop();
    cancelAnimationFrame(frame);
    host.remove();
  };
}
