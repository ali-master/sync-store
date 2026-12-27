import { uiStyles } from "./ui/styles";
export const styles = /* css */ `
:host, body {
  all: initial;
  color-scheme: dark;
  --bg: #101419;
  --line: #2a3039;
  --text: #ebeff5;
  --sub: #a0abbc;
  --mint: #61ebbd;
  --mono: 12px/1.5 "SFMono-Regular", Consolas, monospace;
  --gutter: 164px;
  color: var(--text);
  font: 14px/1.5 Inter, system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
:host, body { display: block }
body { margin: 0; background: var(--bg) }
* { box-sizing: border-box }
[hidden] { display: none !important }
button, input { font: inherit; color: inherit; background: transparent; border: 0; padding: 0; margin: 0 }
button, summary { cursor: pointer }
button, .brand, header, .toolbar, .transport, .filters, label, .legend, .selected {
  display:flex; align-items:center; gap:10px;
}
button { justify-content:center; border-radius:7px; height:34px }
button:hover { background:#ffffff0b }
button:disabled { opacity:.36; cursor:default }
:focus-visible { outline:2px solid var(--mint); outline-offset:-2px }
h2 { font-size:15px; font-weight:580; letter-spacing:-.03em; margin:0 }
p { padding:18px; color:var(--sub) }
.panel, .report {
  container-type:inline-size;
  background:var(--bg); margin:auto; border:1px solid var(--line); border-radius:18px; overflow:hidden;
}
.report { max-width:1100px; padding:20px; border:none }
.report h2 { margin:26px 0 14px }
details { border-bottom:1px solid var(--line); padding:12px 0; font:var(--mono); overflow-wrap:anywhere }
.report header { padding:0; justify-content:space-between }
.launcher, .dock {position:fixed;z-index:2147483646}
.launcher, .launcher-guide {
  --signal:#61ebbd;
  border-radius:26px;
}
button.launcher {
  height:48px;width:max-content;max-width:calc(100vw - 12px);padding:0 12px 0 8px;gap:9px;
  cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  background:linear-gradient(112deg,#1d2c30,#151b24 55%,#191e2a);border:1px solid #394957;
  box-shadow:0 9px 28px #08162838,0 2px 6px #07111c29,inset 0 1px #ffffff12;
}
.launcher::after {
  content:"";width:10px;height:16px;flex-shrink:0;
  background:radial-gradient(circle,#9daebf 1.3px,transparent 1.5px) center / 5px 5px;
}
.launcher .brand {font-size:14px;gap:7px}
.launcher .brand svg {filter:drop-shadow(0 0 7px #61ebbd26)}
.launcher:is(:hover,:focus-visible) {border-color:#67cdb2;box-shadow:0 8px 26px #0f172a40,0 0 0 3px #61ebbd24}
.launcher.dragging {cursor:grabbing;border-color:var(--signal);box-shadow:0 12px 30px #17243359,0 0 0 4px #61ebbd40}
.launcher-guide {
  position:fixed;pointer-events:none;z-index:2147483645;border:1px dashed #3ecda3;
  background:repeating-linear-gradient(115deg,#61ebbd26 0 2px,transparent 2px 7px),#122a36b8;
  box-shadow:0 0 0 3px #61ebbd25,inset 0 0 14px #61ebbd30;
}
:is(.launcher,.launcher-guide)::before {
  content:"";position:absolute;background:var(--signal);border-radius:8px;
  box-shadow:0 0 8px #61ebbd99;
}
:is(.launcher,.launcher-guide)[data-edge=top]::before {inset:-1px calc(50% - 20px) auto;height:3px}
:is(.launcher,.launcher-guide)[data-edge=bottom]::before {inset:auto calc(50% - 20px) -1px;height:3px}
:is(.launcher,.launcher-guide)[data-edge=left]::before {inset:calc(50% - 8px) auto calc(50% - 8px) 0;width:3px}
:is(.launcher,.launcher-guide)[data-edge=right]::before {inset:calc(50% - 8px) 0 calc(50% - 8px) auto;width:3px}
.launcher-guide::after {
  content:"";position:absolute;top:50%;left:50%;height:2px;width:var(--distance);
  transform-origin:left center;background:repeating-linear-gradient(90deg,#24be96 0 5px,transparent 5px 10px);
}
.launcher-guide[data-edge=right]::after {transform:rotate(180deg)}
.launcher-guide[data-edge=top]::after {transform:rotate(90deg)}
.launcher-guide[data-edge=bottom]::after {transform:rotate(-90deg)}
@media(prefers-reduced-motion:no-preference){
 .launcher {transition:border-color .16s,box-shadow .16s}
 .launcher-guide::after {animation:pull .42s linear infinite}
 .launcher-guide::before {animation:beacon .75s ease-in-out infinite alternate}
 .launcher:not([hidden]) .brand svg {animation:reveal .35s ease-out}
}
@keyframes pull {to {background-position:-10px 0}}
@keyframes beacon {to {box-shadow:0 0 0 5px #61ebbd4d,0 0 20px 4px #61ebbd99}}
@keyframes reveal {from {transform:scale(.72) rotate(-12deg)} 70% {transform:scale(1.09)}}
@media(max-width:500px){
 .launcher .brand {font-size:0;gap:0}
 .launcher .brand span {margin-left:7px;color:#fff;font-size:13px;font-weight:600}
}
@media(max-width:245px){.launcher .brand span {display:none}}

header { min-height:68px; padding:14px 24px; border-bottom:1px solid var(--line); gap:16px }
.brand { font-weight:650; letter-spacing:-.04em; font-size:18px; color:#fff; white-space:nowrap; gap:9px }
.brand span { color:var(--sub); font-weight:450; margin-left:-3px }
.mode, .count, .kind { display:inline-flex; align-items:center; border-radius:5px; font:var(--mono); padding:2px 7px; color:var(--sub); background:#232b35 }
.mode { gap:6px; font-size:11px; text-transform:uppercase; letter-spacing:.06em }
.mode::before, .name::before, .issues::before {
  content:""; display:inline-block; width:6px; height:6px; border-radius:50%; background:currentColor
}
.running { color:var(--mint); background:#61ebbd14 }
.export, .latest { border:1px solid #343d48; font-size:13px; font-weight:500; padding:0 12px; background:#1b222a }
.export { margin-left:auto }
.close { width:32px }
.toolbar { padding:19px 24px 15px }
.position, .legend, .client small, .selected span { font:var(--mono); color:var(--sub) }
.speed.sx-box {width:69px}
.sx-box.scenario {width:146px;--sx-menu-width:190px}
.sx-box.runner {width:130px}
.sx-box.property {width:min(100%,380px)}
.sx-box.speed button.sx-trigger {padding:5px 7px;gap:2px;font:var(--mono)}
.studio .sx-box .sx-trigger {font:var(--mono)}
@container (max-width:395px){.transport{gap:1px!important}.speed.sx-box{width:56px}.sx-box.speed button.sx-trigger{padding:3px}.transport>button:not(.latest){width:27px!important}.toolbar{flex-wrap:wrap}}
.transport { margin-left:auto; gap:5px }
.transport>button:not(.latest) { width:34px }
.play { background:var(--mint); color:#0a201b }
.play:hover { background:#9ef5db }
.latest { margin-left:6px }
.scope { position:relative }
.tracks { position:relative; margin:0 24px 0 calc(var(--gutter) + 24px); background:radial-gradient(#303741 .85px, transparent .95px) center / 12px 12px }
.lane { position:relative; border-bottom:1px solid var(--line); color:var(--track) }
.lane:first-child { border-top:1px solid var(--line) }
.client { position:absolute; left:calc(-1 * var(--gutter)); width:var(--gutter); top:50%; transform:translateY(-50%); padding-right:10px }
.client b { display:block; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; font-weight:550 }
.client small { display:block; font-size:11px; margin-top:3px }
.lane svg { width:100%; height:76px; display:block; border-inline:1px solid var(--line) }
.cursor { position:absolute; inset-block:0; width:1px; background:#e8efffcc; box-shadow:0 0 12px #fff6 }
.cursor::before { content:""; position:absolute; top:-2px; left:-5px; border:5px solid transparent; border-top:8px solid white }
input[type=range] { position:absolute; inset:0 24px 0 calc(var(--gutter) + 24px); height:100%; width:calc(100% - var(--gutter) - 48px); opacity:0; cursor:ew-resize }
.scope:focus-within .tracks { outline:2px solid var(--mint) }
.legend { padding:12px 24px 18px; font-size:11px; gap:18px }
.legend span:first-child { margin-right:auto }
.issues { height:24px; color:#ffad86; gap:6px; padding:0 6px; background:#ff986e0e }
.related { color:var(--mint); font-size:13px; margin:0 16px 16px; padding:0 6px }
.thread { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; filter: drop-shadow(0 1px 5px #b29bff) }
.workspace { display:grid; grid-template-columns:minmax(0, 1fr) minmax(312px, 32%); border-top:1px solid var(--line) }
.filters, aside h2 { height:62px; padding:0 22px; display:flex; align-items:center }
.filters label { margin-left:auto; color:var(--sub); background:#0b0f13; padding:7px 10px; border:1px solid var(--line); border-radius:7px; font-size:13px }
label:focus-within { border-color:var(--mint) }
input[type=search] { width:140px; min-width:0; outline:0 }
input::placeholder { color:#8d98a7 }
.columns, .rows button { display:grid; grid-template-columns:110px 1fr 1.2fr 1.25fr; gap:8px; text-align:left; padding-inline:22px; align-items:center }
.columns { color:var(--sub); font-size:11px; letter-spacing:.06em; text-transform:uppercase; height:34px; background:#191f26; border-block:1px solid var(--line) }
.rows { height:clamp(240px, 36vh, 480px); overflow:auto; position:relative; scrollbar-color:#39414b transparent; overscroll-behavior:contain }
.rows button { width:100%; border-bottom:1px solid #222831; height:43px; border-radius:0; font-size:13px }
.rows button[aria-current] { background:#61ebbd0e; box-shadow:inset 3px 0 var(--mint) }
.rows button > * { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.name::before { color:var(--track); margin-right:7px }
time, code, dd { font:var(--mono) }
time, dt { color:var(--sub) }
.kind { color:var(--track); background:color-mix(in srgb, var(--track) 10%, transparent) }
aside { border-left:1px solid var(--line); background:linear-gradient(145deg,#191f26,#11151b); min-width:0 }
.selected { padding:0 22px 18px; overflow-wrap:anywhere }
.selected span { margin-left:auto }
dl { margin:0 22px 20px; font-size:13px }
dl div { border-top:1px solid var(--line); display:flex; justify-content:space-between; gap:10px; padding:11px 0 }
dd { margin:0; text-align:right; overflow-wrap:anywhere }
@container (max-width:840px) {
  .workspace { grid-template-columns:1fr }
  aside { border:0; border-top:1px solid var(--line) }
}
@container (max-width:600px) {
  .scope, .report .tracks { --gutter:100px }
  header,.toolbar,.filters,.legend,.columns,.rows button { padding-inline:12px; gap:7px }
  header { flex-wrap:wrap; min-height:58px }
  .brand { font-size:15px }
  .brand svg { width:24px }
  .export { width:34px; font-size:0; gap:0; padding:0 }
  .mode { font-size:10px }
  .latest { padding-inline:6px; margin-left:0 }
  .toolbar h2, .legend span:first-child { display:none }
  .legend { justify-content:space-between; font-size:10px }
  .client small { font-size:10px }
  .client { padding-right:6px }
  .tracks { margin-left:calc(12px + var(--gutter)); margin-right:12px }
  input[type=range] { left:calc(12px + var(--gutter)); width:calc(100% - var(--gutter) - 24px) }
  .filters label { width:44% }
  input[type=search] { width:100% }
  .columns,.rows button { grid-template-columns:1fr 1fr 1fr }
  time,.columns span:first-child { display:none }
  .rows { height:208px }
}

.tools,.actions,.strand { display:flex;gap:6px;align-items:center }
.tools {overflow-x:auto;border-bottom:1px solid var(--line);padding:7px 14px;scrollbar-width:thin}
.tools button,dialog button,.studio button {padding:0 12px;white-space:nowrap;font-size:13px;color:var(--sub)}
.tools button[aria-pressed=true],.studio button { color:var(--mint); background:#61ebbd10 }
.tools .palette { margin-left:auto;border:1px solid var(--line) }
dialog { background:#151a21;border:1px solid #485260;border-radius:14px;color:var(--text);width:min(360px,90%);padding:12px }
dialog button { width:100%;justify-content:start }
dialog::backdrop { background:#05080c99;backdrop-filter:blur(4px) }
.studio { padding:20px;max-height:54vh;min-height:320px;overflow:auto;overscroll-behavior:contain;border-top:1px solid var(--line);scrollbar-color:#39414b transparent;overflow-wrap:anywhere }
.studio h3 { font-weight:550;font-size:14px;color:var(--sub) }
.studio p { padding:0 }
.actions,.strand { flex-wrap:wrap;margin:8px 0 }
.studio pre {white-space:pre-wrap;max-height:270px;overflow:auto;font:var(--mono);background:#0b0f13;padding:12px;border-radius:8px }
.studio button,.studio .heat button { display:inline-flex }
.studio input,.studio textarea,dialog input { font:var(--mono);padding:8px;background:#0b0f13;color:var(--text);border:1px solid var(--line);border-radius:8px;max-width:100% }
.studio textarea,dialog input { width:100% }
.studio details { padding-left:12px }
.studio canvas {max-width:100%}
.split { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:18px }
.split>div {min-width:0}
.heat,.finding,.strand {background:linear-gradient(to right,#73c6ff18 var(--pct,0%),transparent var(--pct,0%));border-bottom:1px solid var(--line);padding:8px;font:var(--mono)}
.strand small { margin-left:auto;color:var(--sub) }
.strand b {color:#b29bff}
.span {background:#223047;padding:5px;margin:6px 0;font:var(--mono)}
.span div {white-space:nowrap;margin-top:3px;min-height:28px}
@container (max-width:600px){.studio{padding:12px}.tools{padding:5px}.tools .palette{position:sticky;right:0;background:#191e26}}

.studio .jx-edit input {width:100%}
.studio .jx-edit {max-width:100%}
.studio .jx-edit textarea {margin:0}
.studio .history .jx-diff {margin-top:5px}
.studio .history .jx-scroll {max-height:180px}
.studio .history {margin-top:12px}
.studio .history>details {padding:8px 0;border-top:1px solid var(--line)}
.studio .jx-code {line-height:1.75}
.studio .actions input[aria-label=JSONPath] {flex:1;min-width:100px}
:host([data-reserve]) {height:calc(var(--dock-height) + 24px)}
.dock {
  inset:auto; margin:0; transform-origin:top left;

  border-color:#39434e; box-shadow:0 12px 44px #07142252,0 2px 6px #07142226;
  animation:dock-in .22s cubic-bezier(.22,1,.36,1)
}
@keyframes dock-in {from {transform:translateY(24px);opacity:0}}
@media(prefers-reduced-motion:reduce){.dock {animation:none}}
.dock-body {display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;height:100%}
.dock-body > * {flex-shrink:0}
.dock header {position:sticky;top:0;z-index:3;background:#151b22;min-height:56px;padding:12px 14px 8px;gap:8px}
.grip {position:absolute;z-index:5;inset:0 calc(50% - 48px) auto;height:12px;cursor:ns-resize;touch-action:none;user-select:none;display:grid;place-items:center}
.grip::before {content:"";width:48px;height:4px;background:#52606f;border-radius:4px;transition:background .15s}
.grip:is(:hover,:active,:focus-visible)::before {background:var(--mint)}
.dock .brand {font-size:15px;gap:7px}
.dock .brand svg {width:26px}
.dock-badge {font:600 10px/20px system-ui;letter-spacing:.08em;text-transform:uppercase;background:#ac92ff24;color:#cdbbff;padding-inline:7px;border-radius:6px}
.dock .tools {flex:1;padding:0 6px;border:0;gap:2px}
.dock .tools button {padding:0 9px}
.dock header > button {flex-shrink:0}
.expand {width:32px}
.expand[aria-pressed=false] svg:last-child,.expand[aria-pressed=true] svg:first-child {display:none}
.dock .toolbar,.dock .legend {padding-block:8px}
.dock .lane svg {height:44px}
.dock .client small {margin-top:0}
.dock:has(.studio:not([hidden])) :is(.scope,.legend) {display:none}
.dock .studio {flex:1 0 190px;min-height:190px;max-height:none}
.dock :is(.filters,aside h2) {height:48px}
.dock .columns {height:28px}
.dock .rows button {height:36px}
@container (min-width:841px){
  .dock .workspace {flex:1 0 190px;min-height:190px;grid-template-rows:minmax(0,1fr)}
  .dock .log {display:grid;grid-template-rows:auto auto 1fr;min-width:0}
  .dock .rows {height:auto;min-height:0}
  .dock aside {overflow:auto}
}
@container (min-width:1121px) and (max-width:1340px){
  .dock .export {width:34px;font-size:0;gap:0;padding:0}
  .dock .tools button {padding:0 6px}
}
@container (max-width:1120px){
  .dock header {flex-wrap:wrap}
  .dock .tools {order:1;flex:0 0 100%;padding:0}
}
@container (max-width:600px){
  .dock header {padding-inline:8px;gap:4px}
  .dock .lane svg {height:54px}
  .dock .mode {display:none}
  .dock .brand {font-size:13px;gap:5px}
  .dock .brand svg {width:21px}
  .dock header > button {width:29px}
  .dock .workspace {grid-template-columns:minmax(0,1fr)}
}
@container (max-width:350px){
  .dock header .brand span {display:none}
}
.dock .move,.dock .brand {cursor:grab;-webkit-touch-callout:none;touch-action:none;user-select:none;-webkit-user-select:none}
.dock .move {color:#a7b6c8;width:27px;background:#ffffff06;border:1px solid #ffffff0d}
.dock .move:hover,.dock .move[aria-expanded=true]{background:#61ebbd15;color:var(--mint)}
.dock.dragging {opacity:.5;filter:saturate(.6)}
.dock.dragging .move,.dock.dragging .brand {cursor:grabbing}
.dock:is([data-place=left],[data-place=right]) .grip {inset:calc(50% - 52px) 0 auto auto;width:14px;height:104px;cursor:ew-resize}
.dock[data-place=right] .grip {left:0;right:auto}
.dock:is([data-place=left],[data-place=right]) .grip::before {width:4px;height:54px}
.dock[data-place=floating] {border-color:#64607f;box-shadow:0 24px 70px #080f2459,0 6px 12px #080f2426}
.dock[data-place=floating] .grip {inset:auto 0 0 auto;width:24px;height:24px;cursor:nwse-resize;background:#131821;border-radius:10px 0 0}
.dock[data-place=floating] .grip::before {width:12px;height:12px;mask:repeating-linear-gradient(135deg,transparent 0 5px,black 5px 7px)}
.placements {
  position:absolute;z-index:6;left:8px;top:50px;display:flex;gap:4px;
  padding:6px;border-radius:14px;border:1px solid #394658;background:#1a222e;
  box-shadow:0 10px 26px #0007;transform-origin:20px top
}
.placements button {display:grid;justify-items:center;gap:5px;height:58px;width:60px;font-size:11px;color:#b1bfce}
.placements button:hover,.placements button:focus-visible {color:white}
.placements button[aria-pressed=true] {background:#61ebbd16;color:var(--mint)}
.placements i {width:26px;height:20px;border-radius:5px;border:1px solid currentColor;display:flex;padding:2px}
.placements i::before {content:"";border-radius:2px;background:currentColor;width:42%}
.placements [data-place=right] i {justify-content:flex-end}
.placements [data-place=bottom] i::before {align-self:end;width:100%;height:44%}
.placements [data-place=floating] i::before {margin:auto;width:68%;height:72%}
.dock-guides {position:fixed;inset:0;pointer-events:none;z-index:2147483647;--glow:#61ebbd}
.dock-guides[data-place=floating] {--glow:#b99aff}
.landing {
  position:absolute;border:2px solid var(--glow);border-radius:18px;display:grid;place-items:center;
  box-shadow:inset 0 0 60px #61ebbd1a,0 10px 44px #0e223438;
  background:radial-gradient(#ffffff44 1px,transparent 1.15px) center / 14px 14px,#101a2d73;
  -webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);
}
.landing strong {font:600 13px/1.5 system-ui;color:var(--glow);border-radius:30px;background:#101823;padding:10px 18px;box-shadow:0 4px 24px #0004}
.dock-guides i {position:absolute;inset:calc(50% - 52px) auto auto 18px;height:104px;width:8px;border-radius:8px;background:#fff9;box-shadow:0 0 0 5px #17243399}
.dock-guides .east {left:auto;right:18px}
.dock-guides .south {inset:auto auto 18px calc(50% - 52px);height:8px;width:104px}
.dock-guides[data-place=left] .west,.dock-guides[data-place=right] .east,.dock-guides[data-place=bottom] .south {background:var(--mint);box-shadow:0 0 0 6px #101823,0 0 30px 6px var(--mint);transform:scale(1.15)}
@media(prefers-reduced-motion:no-preference){
 .placements,.landing strong {animation:pop-in .2s cubic-bezier(.15,.9,.28,1.3)}
 .dock-guides i,.placements button,.dock .move {transition:transform .16s ease-out,background .16s,color .16s,box-shadow .16s}
 .landing {transition:width .18s,height .18s,left .13s,top .13s,border-color .2s}
 .dock-guides[data-place=floating] .landing {transition-duration:.14s,.14s,0s,0s,.2s}
}
@keyframes pop-in {from {transform:scale(.82);opacity:0}}
${uiStyles}
`;
