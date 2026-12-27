import { selectStyles } from "./select-styles";
export const uiStyles = /* css */ `
:root,
:host {
  --jx-key: #245baf;
  --jx-string: #04745b;
  --jx-number: #a44709;
  --jx-boolean: #9135ba;
  --jx-null: #b9315b;
  --jx-muted: #627084;
  --jx-line: #dce1ea;
  --jx-bg: #fbfcff;
  --jx-panel: #f1f5f9;
  --jx-fg: #192639;
  --jx-mint: #00795d;
  --jx-coral: #bc354e;
  --jx-blue: #525dce;
}
.dark,
:host {
  --jx-key: #8acbff;
  --jx-string: #87e8c2;
  --jx-number: #ffc18b;
  --jx-boolean: #cfafff;
  --jx-null: #ff94ae;
  --jx-muted: #94a4bc;
  --jx-line: #2a3543;
  --jx-bg: #0d1219;
  --jx-panel: #151c26;
  --jx-fg: #e9f1fb;
  --jx-mint: #61ebbd;
  --jx-coral: #ff899b;
  --jx-blue: #afb2ff;
}
.jx-key {
  color: var(--jx-key);
}
.jx-string {
  color: var(--jx-string);
}
.jx-number {
  color: var(--jx-number);
}
.jx-boolean {
  color: var(--jx-boolean);
}
.jx-null {
  color: var(--jx-null);
}
.jx-mark,
.jx-index {
  color: var(--jx-muted);
}
.jx-edit {
  position: relative;
  display: block;
  min-width: 0;
}
.jx-edit textarea {
  display: block;
  width: 100%;
}
.jx-edit .jx-painted {
  color: transparent !important;
  caret-color: var(--jx-fg);
  text-shadow: none;
}
.jx-edit .jx-painted::selection {
  background: color-mix(in srgb, var(--jx-key) 24%, transparent);
}
.jx-overlay {
  position: absolute;
  overflow: hidden;
  pointer-events: none;
  user-select: none;
  box-sizing: border-box;
  color: var(--jx-fg);
  text-transform: none;
}
.jx-diff {
  container-type: inline-size;
  min-width: 0;
  margin: 12px 0;
  color: var(--jx-fg);
  font:
    500 12px/1.5 system-ui,
    sans-serif;
}
.jx-controls,
.jx-count,
.jx-modes,
.jx-diff label {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}
.jx-controls {
  margin-bottom: 10px;
  gap: 14px;
}
.jx-count {
  margin-inline-end: auto;
  gap: 5px;
}
.jx-count b {
  font-weight: 550;
  padding: 4px 8px;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
  border-radius: 7px;
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: var(--jx-mint);
}
.jx-count b:nth-child(2) {
  color: var(--jx-coral);
}
.jx-count b:last-child {
  color: var(--jx-blue);
}
.jx-diff label {
  cursor: pointer;
  white-space: nowrap;
  gap: 6px;
  user-select: none;
}
.jx-modes {
  background: var(--jx-bg);
  padding: 3px;
  border: 1px solid var(--jx-line);
  border-radius: 10px;
  gap: 1px;
}
.jx-modes label {
  padding: 4px 9px;
  border-radius: 7px;
  color: var(--jx-muted);
  transition:
    background 0.22s,
    color 0.22s;
}
.jx-modes label:has(:checked) {
  color: var(--jx-mint);
}
.jx-scroll {
  border: 1px solid var(--jx-line);
  border-radius: 13px;
  background: var(--jx-bg);
  max-height: 360px;
  overflow: auto;
  overscroll-behavior: contain;
}
.jx-head,
.jx-pair {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) 32px minmax(0, 1fr);
  align-items: stretch;
}
.jx-head {
  background: var(--jx-panel);
  border-bottom: 1px solid var(--jx-line);
  position: sticky;
  top: 0;
  z-index: 2;
  align-items: center;
  font-size: 13px;
  font-weight: 650;
}
.jx-head span {
  padding: 10px 0;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.jx-head span:first-child {
  grid-column: 2;
  color: var(--jx-coral);
}
.jx-head span:last-child {
  padding-inline-start: 12px;
  color: var(--jx-mint);
}
.jx-head span::before {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
  box-shadow: 0 0 0 4px color-mix(in srgb, currentColor 10%, transparent);
}
.jx-head strong {
  text-align: center;
  color: var(--jx-muted);
}
.jx-head small,
.jx-cell small {
  font:
    11px/1.45 ui-monospace,
    monospace;
  color: var(--jx-muted);
  padding: 1px 5px;
  border: 1px solid var(--jx-line);
  border-radius: 5px;
}
.jx-lines {
  padding: 6px 0;
  font:
    12px/20px "SFMono-Regular",
    Consolas,
    monospace;
}
.jx-lines details.jx-group {
  padding: 0;
  margin: 0;
}
.jx-lines summary {
  list-style: none;
  cursor: pointer;
}
.jx-lines summary::-webkit-details-marker {
  display: none;
}
.jx-pair {
  position: relative;
  animation: jx-reveal 0.28s ease-out;
}
.jx-pair:hover {
  background: color-mix(in srgb, var(--jx-key) 7%, transparent);
}
.jx-num,
.jx-link {
  display: grid;
  place-items: center;
  user-select: none;
  color: var(--jx-muted);
  font-size: 10px;
}
.jx-num {
  opacity: 0.78;
}
.jx-cell {
  padding: 4px 10px 4px calc(7px + min(22%, var(--level) * 17px));
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  min-width: 0;
}
.jx-link {
  font-size: 14px;
  position: relative;
  isolation: isolate;
  background: linear-gradient(var(--jx-line), var(--jx-line)) center/1px 100% no-repeat;
}
.jx-link::after {
  content: "";
  position: absolute;
  inset: auto;
  width: 20px;
  height: 20px;
  background: var(--jx-bg);
  z-index: -1;
  border-radius: 50%;
}
.jx-pair:is(.jx-changed, .jx-added, .jx-removed) .jx-link::after {
  border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
  background: color-mix(in srgb, currentColor 10%, var(--jx-bg));
  animation: jx-pop 0.4s ease both;
}
.jx-pair:hover .jx-link {
  transform: scale(1.13);
}
.jx-link {
  transition: transform 0.2s;
}
.jx-cell mark {
  border-radius: 3px;
  color: var(--jx-mint);
  background: color-mix(in srgb, currentColor 14%, transparent);
  box-shadow: 0 1px 0 currentColor;
}
.jx-left mark {
  color: var(--jx-coral);
}
.jx-diff .jx-modes {
  isolation: isolate;
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.jx-modes::before {
  content: "";
  position: absolute;
  inset: 3px auto 3px 3px;
  width: calc(50% - 3px);
  border-radius: 7px;
  z-index: -1;
  background: color-mix(in srgb, var(--jx-mint) 13%, var(--jx-panel));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--jx-mint) 18%, transparent);
  transition: transform 0.3s cubic-bezier(0.2, 1.35, 0.35, 1);
}
.jx-modes:has(.jx-inline:checked)::before {
  transform: translateX(100%);
}
.jx-diff .jx-modes label {
  justify-content: center;
}

.jx-pair:is(.jx-changed, .jx-added, .jx-removed) .jx-cell {
  animation: jx-sweep 0.45s ease-out;
}
@keyframes jx-sweep {
  from {
    opacity: 0.25;
    transform: translateX(-4px);
  }
}
.jx-pair {
  isolation: isolate;
}
.jx-branch .jx-num {
  font-size: 0;
}
.jx-branch .jx-num::after {
  content: "›";
  font-size: 18px;
  transition: transform 0.2s;
}
.jx-group[open] > summary .jx-num::after {
  transform: rotate(90deg);
}
.jx-end .jx-num {
  visibility: hidden;
}
.jx-changed .jx-link {
  color: var(--jx-blue);
}
.jx-added .jx-link {
  color: var(--jx-mint);
}
.jx-removed .jx-link {
  color: var(--jx-coral);
}
:is(.jx-removed, .jx-changed) > .jx-left {
  background: color-mix(in srgb, var(--jx-coral) 10%, transparent);
  box-shadow: inset 2px 0 var(--jx-coral);
}
:is(.jx-added, .jx-changed) > .jx-right {
  background: color-mix(in srgb, var(--jx-mint) 10%, transparent);
  box-shadow: inset -2px 0 var(--jx-mint);
}
.jx-gap {
  display: block;
  color: var(--jx-muted);
  font-size: 11px;
  background: repeating-linear-gradient(
    120deg,
    transparent 0 6px,
    color-mix(in srgb, var(--jx-line) 50%, transparent) 6px 7px
  );
}
.jx-empty {
  padding: 12px;
  text-align: center;
  color: var(--jx-muted);
}
.jx-diff:has(.jx-filter :checked) :is(.jx-same, .jx-group:not(:has(.jx-changed, .jx-added, .jx-removed))) {
  display: none;
}
.jx-diff:has(.jx-inline:checked) .jx-pair {
  grid-template-columns: 32px minmax(0, 1fr);
}
.jx-diff:has(.jx-inline:checked) .jx-cell {
  grid-column: 2;
}
.jx-diff:has(.jx-inline:checked)
  :is(
    .jx-link,
    .jx-same .jx-right,
    .jx-branch .jx-right,
    .jx-end .jx-right,
    .jx-added .jx-left,
    .jx-removed .jx-right
  ) {
  display: none;
}
.jx-diff:has(.jx-inline:checked) :is(.jx-removed, .jx-changed) .jx-left::before {
  content: "− ";
  color: var(--jx-coral);
}
.jx-diff:has(.jx-inline:checked) :is(.jx-added, .jx-changed) .jx-right::before {
  content: "+ ";
  color: var(--jx-mint);
}
@container (max-width:520px) {
  .jx-head,
  .jx-pair {
    grid-template-columns: 15px minmax(0, 1fr) 18px minmax(0, 1fr);
  }
  .jx-lines {
    font-size: 11px;
  }
  .jx-cell {
    padding-inline: 4px;
  }
  .jx-head span {
    font-size: 12px;
    gap: 4px;
  }
  .jx-head small {
    border: none;
  }
  .jx-controls {
    gap: 8px;
  }
  .jx-count b {
    padding: 3px 5px;
    font-size: 11px;
  }
}
${selectStyles}
input:is([type="checkbox"], [type="radio"]):not([hidden]) {
  appearance: none;
  display: inline-grid;
  place-items: center;
  flex: none;
  margin: 0;
  padding: 0;
  width: 17px;
  height: 17px;
  border: 1.5px solid var(--jx-muted);
  border-radius: 5px;
  background: var(--jx-bg);
  cursor: pointer;
  transition:
    background 0.2s,
    box-shadow 0.2s,
    border-color 0.2s;
}
input[type="radio"]:not([hidden]) {
  border-radius: 50%;
  width: 14px;
  height: 14px;
}
input:is([type="checkbox"], [type="radio"]):not([hidden])::before {
  content: "";
  width: 11px;
  height: 11px;
  background: var(--jx-bg);
  clip-path: polygon(5% 48%, 18% 34%, 40% 56%, 82% 10%, 97% 26%, 41% 90%);
  transform: scale(0);
}
input[type="radio"]:not([hidden])::before {
  clip-path: circle(33%);
  background: var(--jx-mint);
}
input:is([type="checkbox"], [type="radio"]):checked:not([hidden]) {
  border-color: var(--jx-mint);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--jx-mint) 13%, transparent);
}
input[type="checkbox"]:checked:not([hidden]) {
  background: var(--jx-mint);
}
input:is([type="checkbox"], [type="radio"]):checked:not([hidden])::before {
  animation: jx-pop 0.32s both;
  transform: scale(1);
}
input:is([type="checkbox"], [type="radio"]):focus-visible {
  outline: 2px solid var(--jx-key);
  outline-offset: 3px;
}
input:is([type="checkbox"], [type="radio"]):disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
@keyframes jx-reveal {
  from {
    opacity: 0;
    transform: translateY(-3px);
  }
}
@keyframes jx-pop {
  0% {
    transform: scale(0) rotate(-35deg);
  }
  65% {
    transform: scale(1.25) rotate(4deg);
  }
  100% {
    transform: scale(1);
  }
}
@media (prefers-reduced-motion: reduce) {
  .jx-diff *,
  .jx-diff *::before,
  .jx-diff *::after,
  input:is([type="checkbox"], [type="radio"]),
  input:is([type="checkbox"], [type="radio"])::before {
    animation: none !important;
    transition: none !important;
  }
}
@media (forced-colors: active) {
  input:is([type="checkbox"], [type="radio"]):not([hidden]) {
    appearance: auto;
  }
  .jx-overlay,
  input:is([type="checkbox"], [type="radio"])::before {
    display: none;
  }
  .jx-edit .jx-painted {
    color: CanvasText !important;
  }
}
`;
