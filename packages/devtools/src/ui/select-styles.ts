export const selectStyles = /* css */ `
.sx-box {
  display: inline-flex;
  vertical-align: middle;
  min-width: 0;
  max-width: 100%;
  --sx-ease: cubic-bezier(0.2, 0.8, 0.25, 1);
}
.sx-box button.sx-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  box-sizing: border-box;
  width: 100%;
  height: auto;
  min-width: 0;
  min-height: 34px;
  color: var(--jx-fg);
  background: var(--jx-bg);
  border: 1px solid var(--jx-line);
  cursor: pointer;
  padding: 7px 10px;
  border-radius: 9px;
  font:
    500 13px/1.45 system-ui,
    sans-serif;
  text-align: start;
  transition:
    border-color 0.2s,
    box-shadow 0.2s,
    transform 0.2s var(--sx-ease);
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
}
.sx-trigger > span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.sx-box .sx-trigger:enabled:is(:hover, :focus-visible, [aria-expanded="true"]) {
  border-color: var(--jx-mint);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--jx-mint) 13%, transparent);
}
.sx-box .sx-trigger:focus-visible {
  outline: 2px solid var(--jx-mint);
  outline-offset: 2px;
}
.sx-box .sx-trigger:active:enabled {
  transform: scale(0.97);
}
.sx-box .sx-trigger:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.sx-box svg {
  display: block;
  width: 16px;
  height: 16px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  color: var(--jx-mint);
}
.sx-trigger svg {
  transition: transform 0.32s cubic-bezier(0.2, 1.7, 0.3, 1);
}
.sx-trigger[aria-expanded="true"] svg {
  transform: rotate(180deg);
}
.sx-list[hidden] {
  display: none !important;
}
.sx-list:not([hidden]) {
  box-sizing: border-box;
  position: fixed;
  inset: auto;
  z-index: 2147483647;
  width: var(--sx-menu-width, max-content);
  max-width: min(440px, 100vw - 16px);
  margin: 0;
  padding: 5px;
  background: var(--jx-panel);
  color: var(--jx-fg);
  border-radius: 14px;
  border: 1px solid var(--jx-line);
  box-shadow:
    0 16px 40px #01081533,
    0 3px 8px #0108150d;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--jx-muted) transparent;
  white-space: normal;
  text-align: start;
  text-transform: none;
  letter-spacing: normal;
  -webkit-user-select: none;
  user-select: none;
  cursor: default;
}
.sx-option {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  box-sizing: border-box;
  font:
    500 13px/1.45 system-ui,
    sans-serif;
  padding: 9px 12px;
  border-radius: 9px;
  overflow-wrap: anywhere;
  transition:
    background 0.16s,
    padding 0.2s var(--sx-ease);
  cursor: pointer;
}
.sx-option > span {
  flex: 1;
  min-width: 0;
}
.sx-option > span:only-child,
.sx-option > span:last-child {
  padding-inline-end: 25px;
}
.sx-option[aria-disabled="true"] {
  opacity: 0.48;
  cursor: not-allowed;
}
.sx-option[data-active]:not([aria-selected="true"]) {
  padding-inline-start: 16px;
  background: color-mix(in srgb, var(--jx-key) 10%, transparent);
}
.sx-option[aria-selected="true"] {
  background: color-mix(in srgb, var(--jx-mint) 12%, transparent);
  color: var(--jx-mint);
}
.sx-option[data-active] {
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 16%, transparent);
}
.sx-option > svg:first-child {
  box-sizing: border-box;
  width: 26px;
  height: 26px;
  padding: 5px;
  border-radius: 8px;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
.sx-option:nth-child(2) > svg:first-child {
  color: var(--jx-key);
}
.sx-option:nth-child(3) > svg:first-child {
  color: var(--jx-blue);
}
.sx-option:nth-child(4) > svg:first-child {
  color: var(--jx-number);
}
.sx-option:nth-child(5) > svg:first-child {
  color: var(--jx-coral);
}
.sx-option:nth-child(6) > svg:first-child {
  color: var(--jx-boolean);
}
.sx-option > svg:last-child {
  animation: jx-pop 0.35s ease;
}
@media (pointer: coarse) {
  .sx-option {
    min-height: 44px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sx-box * {
    animation: none !important;
    transition: none !important;
  }
}
@media (forced-colors: active) {
  .sx-option[data-active] {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
  .sx-option[aria-selected="true"] {
    color: Highlight;
  }
}
`;
