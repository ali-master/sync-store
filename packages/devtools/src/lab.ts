import { createSelectBox } from "./ui/select";
import { json } from "./ui/json";
import { colorEditor } from "./ui/editor";
import { z } from "zod";
import { eventKind, type Trace } from "./model";
import { fork, scenarios, simulate, faultsSchema, type Faults } from "./simulation";
import { escape as h } from "./view";

const integer = z.number().int().nonnegative();
const ruleSchema = z
  .object({
    key: z.string().optional(),
    kind: eventKind.optional(),
    pendingAbove: integer.optional(),
    bytesAbove: integer.optional(),
    retryAbove: integer.optional(),
  })
  .strict();
export function mountLab(area: HTMLElement, trace: Trace, pos: number) {
  const event = trace.events[pos];
  let tick = trace.events.length;
  let branch = trace;
  const branches = new Map<string, { trace: Trace; tick: number; faults: Faults }>();
  const el = (selector: string) => area.querySelector<HTMLInputElement>(selector)!;
  area.innerHTML = `<div class="actions"><h2>Chaos lab</h2><span class="scenario"></span>
   <button class="fork">Fork at #${event?.id ?? 0}</button><button class="reset">Reset</button><button class="step">Step</button><button class="run">Continue</button><button class="policies">Compare policies</button></div>
   <div class="split"><div><h3>Network model · isolated JSON</h3><span class="jx-edit"><textarea aria-label="Fault settings" rows="5">{}</textarea></span>
   <div class="actions"><span class="jx-edit"><input class="break" aria-label="Breakpoint" placeholder='{"pendingAbove": 2}'></span><button class="until">Run to breakpoint</button></div>
   <details><summary>Replace a local write in this branch</summary><input class="replace" aria-label="Local event number" type="number" placeholder="Event number"><span class="jx-edit"><input class="value" aria-label="Alternative JSON" placeholder='{"theme":"blue"}'></span><button class="edit">Apply edit</button></details>
   <div class="actions"><input class="name" aria-label="Branch name" placeholder="Branch name" maxlength="64"><button class="save">Save branch</button></div>
   <div class="branches"></div></div><div><h3 class="progress"></h3><pre></pre></div></div>`;
  const settings = el("textarea");
  const editors = [settings, el(".break"), el(".value")].map(colorEditor);
  function run(mode: string) {
    try {
      const faults = faultsSchema.parse(JSON.parse(settings.value));
      const rule = el(".break").value.trim();
      if (mode === "reset") {
        tick = 0;
        branch = trace;
      }
      if (mode === "step") tick = Math.min(tick + 1, branch.events.length);
      if (mode === "fork") {
        branch = fork(trace, event.id, trace.events.slice(pos + 1));
        tick = pos + 1;
      }
      if (mode === "edit") {
        const id = Number(el(".replace").value);
        const old = branch.events.find((e) => e.id === id && e.kind === "local");
        if (!old) throw new Error("Choose a local write.");
        const after = JSON.stringify(JSON.parse(el(".value").value));
        branch = {
          ...branch,
          events: branch.events.map((e) =>
            e.id === id
              ? {
                  ...e,
                  bytes: new TextEncoder().encode(after).length,
                  payload: { before: e.payload?.before ?? "null", after },
                }
              : e,
          ),
        };
      }
      const start = mode === "run" ? tick : 0;
      if (["run", "until", "policies"].includes(mode)) tick = branch.events.length;
      const breakpoint =
        rule && ["run", "until"].includes(mode) ? ruleSchema.parse(JSON.parse(rule)) : undefined;
      const result = simulate(branch, faults, tick, breakpoint, start);
      if (result.stoppedAt) tick = branch.events.findIndex((e) => e.id === result.stoppedAt) + 1;
      el(".progress").textContent =
        `${result.stoppedAt ? "Paused · " : ""}Step ${tick} / ${branch.events.length} · ${result.pending.length} queued`;
      if (mode === "save") {
        const name = el(".name").value.trim();
        if (!name || (!branches.has(name) && branches.size >= 8))
          throw new Error("Name up to eight branches.");
        branches.set(name, { trace: branch, tick, faults });
        el(".branches").innerHTML = Array.from(
          branches,
          ([name, b], i) => `<button data-branch="${i}">${h(name)} · step ${b.tick}</button>`,
        ).join("");
      }
      let data: unknown = result;
      if (mode === "policies")
        data = (["first", "last", "merge"] as const).map((policy) => ({
          policy,
          values: simulate(branch, { ...faults, policy }, tick).values,
        }));
      if (mode === "save")
        data = Array.from(branches, ([name, b]) => {
          const r = simulate(b.trace, b.faults, b.tick);
          return { name, values: r.values, pending: r.pending.length, retries: r.retries };
        });
      el("pre").innerHTML = json(data);
    } catch {
      el("pre").textContent =
        "Check the fault settings, breakpoint, branch name or local write. Use valid JSON.";
    }
  }
  const icons: Record<string, string> = {
    "Clean network": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6",
    "Subway Mode": "M3 8h17l-4-4M21 16H4l4 4",
    "Elevator Mode": "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4",
    "Airplane Mode": "M3 14l8-5V4a1 1 0 0 1 2 0v5l8 5v2l-8-2v4l2 2v1l-3-1-3 1v-1l2-2v-4l-8 2z",
    "Black Friday": "M14 2 5 14h6l-1 8 9-12h-6z",
    "Zombie Client": "M21 12a9 9 0 1 1-3-7l2 2m0-5v5h-5M12 7v5l3 2",
  };
  const scenario = createSelectBox(el(".scenario"), {
    label: "Scenario",
    value: "Clean network",
    options: Object.keys(scenarios).map((value) => ({ value, label: value, icon: icons[value] })),
    onValueChange(value) {
      settings.value = JSON.stringify(scenarios[value], null, 2);
      settings.dispatchEvent(new Event("input"));
      run("until");
    },
  });
  el(".branches").onclick = (e) => {
    const index = (e.target as HTMLElement).dataset.branch;
    if (index === undefined) return;
    const [name, b] = [...branches][Number(index)];
    branch = b.trace;
    tick = b.tick;
    settings.value = JSON.stringify(b.faults, null, 2);
    settings.dispatchEvent(new Event("input"));
    el(".name").value = name;
    run("view");
  };
  el(".fork").disabled = !event;
  for (const b of ["reset", "step", "run", "until", "policies", "fork", "save", "edit"])
    el("." + b).onclick = () => run(b);
  run("view");
  return () => {
    scenario.dispose();
    editors.forEach((dispose) => dispose?.());
  };
}
