/** Dock, settings tab, and editor styles; injected through the module style lifecycle. */
export const PORTRAIT_STUDIO_CSS = `
.lps-dock {
  --lps-border: var(--lumiverse-suite-border, var(--lumiverse-border, rgb(255 255 255 / 18%)));
  --lps-accent: var(--lumiverse-suite-accent, var(--lumiverse-primary, #a78bfa));
  --lps-glass: color-mix(in srgb, var(--lumiverse-suite-surface, #111318) 86%, transparent);
  border: 1px solid var(--lps-border);
  border-radius: var(--lumiverse-radius-lg, 16px);
  box-shadow: var(--lumiverse-shadow-lg, 0 18px 48px rgb(0 0 0 / 32%));
  box-sizing: border-box;
  color: var(--lumiverse-suite-text, var(--lumiverse-text, #f8fafc));
  cursor: grab;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  height: 100%;
  overflow: hidden;
  position: relative;
  touch-action: none;
  user-select: none;
  width: 100%;
}
.lps-dock *, .lps-dock *::before, .lps-dock *::after { box-sizing: border-box; }
.lps-dock [hidden] { display: none !important; }
.lps-dock__stage, .lps-dock__member-image { background: var(--lps-glass); height: 100%; min-height: 0; overflow: hidden; position: relative; width: 100%; }
.lps-dock__layer { height: 100%; inset: 0; object-fit: cover; object-position: center top; opacity: 0; pointer-events: none; position: absolute; transition: opacity var(--lps-fade, 450ms) ease; width: 100%; }
.lps-dock__layer[data-visible='true'] { opacity: 1; }
.lps-dock__placeholder { align-items: center; color: var(--lumiverse-suite-text-muted, #b8b6c3); display: flex; font-size: 32px; font-weight: 700; inset: 0; justify-content: center; position: absolute; }
.lps-dock__name { background: linear-gradient(transparent, rgb(0 0 0 / 62%)); bottom: 0; font-size: 12px; font-weight: 650; left: 0; opacity: 0; overflow: hidden; padding: 18px 10px 7px; pointer-events: none; position: absolute; right: 0; text-overflow: ellipsis; transition: opacity 140ms; white-space: nowrap; }
.lps-dock[data-layout='members'] .lps-dock__name { bottom: 64px; }
.lps-dock__members { display: flex; gap: 4px; height: 64px; overflow-x: auto; padding: 4px; background: var(--lps-glass); }
.lps-dock__member { background: none; border: 2px solid transparent; border-radius: 8px; cursor: pointer; flex: 0 0 52px; height: 100%; overflow: hidden; padding: 0; }
.lps-dock__member[data-active='true'] { border-color: var(--lps-accent); }
.lps-dock__member .lps-dock__placeholder { font-size: 16px; }
.lps-dock__controls { background: var(--lps-glass); border: 1px solid var(--lps-border); border-radius: 8px; display: inline-flex; gap: 2px; opacity: 0; padding: 2px; position: absolute; right: 6px; top: 6px; transition: opacity 140ms; }
.lps-dock__control { align-items: center; background: transparent; border: 0; border-radius: 6px; color: inherit; cursor: pointer; display: inline-flex; font-size: 15px; height: 28px; justify-content: center; width: 28px; }
.lps-dock__control:hover, .lps-dock__control:focus-visible { background: var(--lumiverse-fill-hover, rgb(255 255 255 / 12%)); color: var(--lps-accent); outline: 0; }
.lps-dock__resize { bottom: 0; cursor: nwse-resize; height: 18px; opacity: 0; position: absolute; right: 0; touch-action: none; width: 18px; background: linear-gradient(135deg, transparent 50%, var(--lps-border) 50%); }
.lps-dock:hover .lps-dock__controls, .lps-dock:focus-within .lps-dock__controls,
.lps-dock:hover .lps-dock__name, .lps-dock:hover .lps-dock__resize { opacity: 1; }
@media (hover: none) { .lps-dock__controls, .lps-dock__resize { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .lps-dock__layer, .lps-dock__controls, .lps-dock__name { transition: none; } }

.lps-pdock {
  background: transparent;
  /* --lps-frame-opacity fades the border and shadow; the theme shadow can't be scaled, so a faded frame uses the default shadow. */
  border: 1px solid color-mix(in srgb, var(--lumiverse-border-subtle, rgb(148 163 184 / 18%)) var(--lps-frame-opacity, 100%), transparent);
  border-radius: var(--lumiverse-radius-lg, 18px);
  box-shadow: var(--lumiverse-shadow-lg, 0 18px 48px rgb(0 0 0 / 32%));
  box-sizing: border-box;
  cursor: move;
  display: grid;
  height: 100%;
  isolation: isolate;
  overflow: hidden;
  position: relative;
  touch-action: none;
  user-select: none;
  width: 100%;
}
.lps-pdock[data-pinned='true'] { cursor: default; }
.lps-pdock[data-frame='faded'] { box-shadow: 0 18px 48px color-mix(in srgb, rgb(0 0 0 / 32%) var(--lps-frame-opacity, 100%), transparent); }
.lps-pdock[data-frame='none'] { border-color: transparent; box-shadow: none; }
.lps-pdock__stage, .lps-pdock .lps-dock__members { opacity: var(--lps-dock-opacity, 1); }
/* Docked: pinned to the chat body's edge; .lps-pdock-lane reserves its share of the chat row. */
.lps-pdock[data-host='side'] { max-height: 100%; position: absolute; z-index: 30; }
.lps-pdock-lane { align-self: flex-start; flex: 0 0 auto; height: 0; pointer-events: none; }
.lps-pdock *, .lps-pdock *::before, .lps-pdock *::after { box-sizing: border-box; }
.lps-pdock [hidden] { display: none !important; }
.lps-pdock__stage { height: 100%; min-height: 0; overflow: hidden; position: relative; width: 100%; }
/* The image bleeds 1px past the stage so sub-pixel placement never leaves a see-through seam at an edge. */
.lps-pdock .lps-dock__layer { height: calc(100% + 2px); inset: -1px; object-position: center bottom; width: calc(100% + 2px); }
.lps-pdock__controls {
  align-items: center;
  background: color-mix(in srgb, var(--lumiverse-surface, #111827) 90%, transparent);
  border: 1px solid var(--lumiverse-border-subtle, rgb(148 163 184 / 20%));
  border-radius: 8px;
  box-shadow: var(--lumiverse-shadow-sm, 0 4px 12px rgb(0 0 0 / 22%));
  display: inline-flex;
  gap: 2px;
  opacity: 0;
  padding: 3px;
  pointer-events: none;
  position: absolute;
  right: 6px;
  top: 6px;
  transition: opacity var(--lumiverse-transition-fast, 120ms);
  z-index: 3;
}
.lps-pdock:hover .lps-pdock__controls, .lps-pdock:focus-within .lps-pdock__controls { opacity: 1; pointer-events: auto; }
.lps-pdock__controls button {
  background: transparent;
  border: 0;
  border-radius: 6px;
  color: var(--lumiverse-text, #f8fafc);
  cursor: pointer;
  display: inline-grid;
  font: inherit;
  font-size: calc(11px * var(--lumiverse-font-scale, 1));
  font-weight: 700;
  height: var(--lps-control-size, 28px);
  padding: 0;
  place-items: center;
  transition: background var(--lumiverse-transition-fast, 120ms), color var(--lumiverse-transition-fast, 120ms), transform var(--lumiverse-transition-fast, 120ms);
  width: var(--lps-control-size, 28px);
}
.lps-pdock__controls button svg { height: calc(var(--lps-control-size, 28px) * 0.55); width: calc(var(--lps-control-size, 28px) * 0.55); }
.lps-pdock[data-hover-controls='false'] .lps-pdock__controls { display: none; }
.lps-pdock[data-layout='members'] { grid-template-rows: minmax(0, 1fr) auto; }
.lps-pdock__controls button:hover, .lps-pdock__controls button:focus-visible {
  background: var(--lumiverse-surface-hover, rgb(148 163 184 / 14%));
  color: var(--lumiverse-primary, #a78bfa);
  outline: none;
  transform: translateY(-1px);
}
.lps-pdock__resize { background: transparent; border: 0; display: block; opacity: 0; padding: 0; position: absolute; touch-action: none; z-index: 2; }
.lps-pdock:hover .lps-pdock__resize, .lps-pdock:focus-within .lps-pdock__resize { opacity: 1; }
.lps-pdock[data-pinned='true'] .lps-pdock__resize { display: none; }
.lps-pdock__resize--n, .lps-pdock__resize--s { cursor: ns-resize; height: 10px; left: 12px; right: 12px; }
.lps-pdock__resize--n { top: 0; }
.lps-pdock__resize--s { bottom: 0; }
.lps-pdock__resize--e, .lps-pdock__resize--w { bottom: 12px; cursor: ew-resize; top: 12px; width: 10px; }
.lps-pdock__resize--e { right: 0; }
.lps-pdock__resize--w { left: 0; }
.lps-pdock__resize--ne, .lps-pdock__resize--nw, .lps-pdock__resize--se, .lps-pdock__resize--sw { height: 24px; width: 24px; }
.lps-pdock__resize--ne { cursor: nesw-resize; right: 0; top: 0; }
.lps-pdock__resize--nw { cursor: nwse-resize; left: 0; top: 0; }
.lps-pdock__resize--se { bottom: 0; cursor: nwse-resize; right: 0; }
.lps-pdock__resize--sw { bottom: 0; cursor: nesw-resize; left: 0; }
.lps-pdock__resize--ne::after, .lps-pdock__resize--nw::after, .lps-pdock__resize--se::after, .lps-pdock__resize--sw::after {
  border-color: color-mix(in srgb, var(--lumiverse-primary, #a78bfa) 72%, white);
  border-style: solid;
  content: '';
  height: 9px;
  position: absolute;
  width: 9px;
}
.lps-pdock__resize--ne::after { border-width: 2px 2px 0 0; right: 4px; top: 4px; }
.lps-pdock__resize--nw::after { border-width: 2px 0 0 2px; left: 4px; top: 4px; }
.lps-pdock__resize--se::after { border-width: 0 2px 2px 0; bottom: 4px; right: 4px; }
.lps-pdock__resize--sw::after { border-width: 0 0 2px 2px; bottom: 4px; left: 4px; }
@media (hover: none) { .lps-pdock__controls { opacity: 1; pointer-events: auto; } }
@media (prefers-reduced-motion: reduce) { .lps-pdock__controls, .lps-pdock__controls button { transition: none; } }

[data-portrait-studio-settings], [data-portrait-studio-editor] {
  --lps-muted: var(--lumiverse-suite-text-muted, var(--lumiverse-text-muted, #b9b2c7));
  --lps-border: var(--lumiverse-suite-border, var(--lumiverse-border, #494052));
  --lps-accent: var(--lumiverse-suite-accent, var(--lumiverse-primary, #9370db));
  --lps-field: var(--lumiverse-suite-surface-elevated, var(--lumiverse-fill-subtle, rgb(255 255 255 / 5%)));
  color: var(--lumiverse-suite-text, var(--lumiverse-text, #eeeaf5));
  font-family: var(--lumiverse-suite-font-family, var(--lumiverse-font-family, sans-serif));
  font-size: 14px;
  line-height: 1.5;
}
[data-portrait-studio-settings] *, [data-portrait-studio-editor] * { box-sizing: border-box; }
[data-portrait-studio-settings] [hidden], [data-portrait-studio-editor] [hidden] { display: none !important; }
[data-portrait-studio-settings] { display: grid; gap: 18px; margin-inline: auto; max-width: 760px; padding: clamp(12px, 3vw, 24px); }
[data-portrait-studio-settings] h2 { font-size: 22px; font-weight: 650; letter-spacing: -.02em; line-height: 1.25; margin: 0 0 4px; }
[data-portrait-studio-settings] h3 { font-size: 15px; font-weight: 650; margin: 0 0 8px; }
[data-portrait-studio-settings] p, [data-portrait-studio-editor] p { margin: 0; }
.lps-muted { color: var(--lps-muted); font-size: 13px; }
.lps-card { border: 1px solid var(--lps-border); border-radius: 12px; display: grid; gap: 10px; padding: 14px; }
.lps-row { align-items: center; display: flex; flex-wrap: wrap; gap: 10px; }
.lps-row > label { align-items: center; display: inline-flex; gap: 8px; }
.lps-field { display: grid; gap: 4px; }
.lps-field > span { color: var(--lps-muted); font-size: 12px; font-weight: 600; }
.lps-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); }
.lps-input, .lps-select { background: var(--lps-field); border: 1px solid var(--lps-border); border-radius: 8px; color: inherit; font: inherit; min-height: 34px; padding: 5px 9px; width: 100%; }
.lps-range { accent-color: var(--lps-accent); width: 100%; }
.lps-input:focus-visible, .lps-select:focus-visible, .lps-button:focus-visible { outline: 2px solid var(--lps-accent); outline-offset: 1px; }
.lps-button { background: var(--lps-field); border: 1px solid var(--lps-border); border-radius: 8px; color: inherit; cursor: pointer; font: inherit; font-weight: 600; min-height: 34px; padding: 5px 12px; }
.lps-button:hover { border-color: var(--lps-accent); }
.lps-button[data-primary='true'] { background: var(--lps-accent); border-color: var(--lps-accent); color: #fff; }
.lps-button:disabled { cursor: not-allowed; opacity: .5; }
.lps-segment { border: 1px solid var(--lps-border); border-radius: 10px; display: inline-flex; flex-wrap: wrap; overflow: hidden; }
.lps-segment button { background: transparent; border: 0; color: inherit; cursor: pointer; font: inherit; padding: 6px 12px; }
.lps-segment button[aria-pressed='true'] { background: var(--lps-accent); color: #fff; }
.lps-status { color: var(--lps-muted); font-size: 13px; min-height: 20px; }
.lps-status[data-tone='error'] { color: var(--lumiverse-danger, #f87171); }

[data-portrait-studio-editor] { display: grid; gap: 12px; }
.lps-tiles { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); }
.lps-tile { border: 2px solid var(--lps-border); border-radius: 12px; display: grid; gap: 6px; overflow: hidden; padding-bottom: 8px; }
.lps-tile[data-selected='true'] { border-color: var(--lps-accent); }
.lps-tile__thumb { aspect-ratio: 3 / 4; background: var(--lps-field); border: 0; cursor: pointer; display: block; padding: 0; position: relative; width: 100%; }
.lps-tile__thumb img { height: 100%; inset: 0; object-fit: cover; position: absolute; width: 100%; }
.lps-tile__badge { background: var(--lps-accent); border-radius: 999px; color: #fff; font-size: 11px; font-weight: 700; left: 6px; padding: 1px 8px; position: absolute; top: 6px; }
.lps-tile__label { font-size: 12px; font-weight: 600; overflow: hidden; padding-inline: 8px; text-overflow: ellipsis; white-space: nowrap; }
.lps-tile__body { display: grid; gap: 6px; padding-inline: 8px; }
.lps-tile__body label { align-items: center; display: inline-flex; font-size: 12px; gap: 6px; }
.lps-tile__body .lps-input { font-size: 12px; min-height: 30px; }
.lps-editor-footer { background: inherit; bottom: 0; display: flex; gap: 8px; justify-content: flex-end; padding-top: 6px; position: sticky; }
`
