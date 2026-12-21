// Generated from lore-indicator.css, which is the authoring source. Regenerate this file when the stylesheet changes;
// tests/modules/lore-indicator-styles.test.ts fails when the two drift apart.
export const LORE_INDICATOR_CSS = `[data-lumiverse-module="lore_indicator"] {
  --li-bg: color-mix(in srgb, var(--lcs-glass-bg, #15151a) 90%, transparent);
  --li-bg-raised: var(--lumiverse-fill-hover, rgb(255 255 255 / 10%));
  --li-text: var(--lumiverse-text, rgba(255, 255, 255, 0.92));
  --li-muted: var(--lumiverse-text-muted, rgba(255, 255, 255, 0.68));
  --li-border: var(--lumiverse-border, rgba(255, 255, 255, 0.14));
  --li-accent: var(--lumiverse-primary-text, var(--lumiverse-primary, #a78bfa));
  --li-shadow: var(--lumiverse-shadow, 0 10px 32px rgba(0, 0, 0, 0.32));
  --li-icon-size: var(--lore-indicator-icon-size, 16px);
  --li-text-size: var(--lore-indicator-text-size, 12px);
  --li-marker-constant: var(--lore-indicator-constant-color, #f59e0b);
  --li-marker-sticky: var(--lore-indicator-sticky-color, #ec4899);
  --li-marker-keyword: var(--lore-indicator-keyword-color, #3b82f6);
  --li-marker-vector: var(--lore-indicator-vector-color, #8b5cf6);
  color: var(--li-text);
  font-family: inherit;
  font-size: calc(var(--li-text-size) * var(--lumiverse-font-scale, 1));
}

[data-lumiverse-module="lore_indicator"] button,
[data-lumiverse-module="lore_indicator"] input,
[data-lumiverse-module="lore_indicator"] select {
  color: inherit;
  font: inherit;
}

[data-lumiverse-module="lore_indicator"] button:focus-visible,
[data-lumiverse-module="lore_indicator"] input:focus-visible,
[data-lumiverse-module="lore_indicator"] select:focus-visible {
  outline: 2px solid var(--lumiverse-focus-ring, #c9b5ff);
  outline-offset: 2px;
}

.lumiverse-lore-indicator__trigger,
.lumiverse-lore-indicator__palette-trigger {
  align-items: center;
  background: var(--li-bg);
  border: 1px solid var(--li-border);
  border-radius: 7px;
  box-shadow: none;
  color: var(--li-text);
  cursor: pointer;
  display: inline-flex;
  gap: 6px;
  min-height: 38px;
  padding: 7px 10px;
}

.lumiverse-lore-indicator__trigger:hover,
.lumiverse-lore-indicator__palette-trigger:hover,
.lumiverse-lore-indicator__strip-item:hover,
.lumiverse-lore-indicator__filter:hover,
.lumiverse-lore-indicator__open:hover,
.lumiverse-lore-indicator__more:hover,
.lumiverse-lore-indicator__popover-control:hover {
  background: var(--li-bg-raised);
}

.lumiverse-lore-indicator__popover {
  background: var(--li-bg);
  border: 1px solid var(--li-border);
  border-radius: 10px;
  box-shadow: var(--li-shadow);
  color: var(--li-text);
  min-width: 260px;
  overflow: auto;
  padding: 8px;
}

.lumiverse-lore-indicator__popover--v2 {
  display: block;
  max-height: calc(100vh - 24px);
  position: fixed;
  z-index: 10020;
}

.lumiverse-lore-indicator__popover--v2 .lumiverse-lore-indicator__panel {
  display: grid;
  grid-template-columns: repeat(var(--lumiverse-lore-columns, 1), minmax(0, 1fr));
  max-width: inherit;
}

.lumiverse-lore-indicator__panel {
  background: var(--li-bg);
  border: 1px solid var(--li-border);
  border-radius: 10px;
  box-sizing: border-box;
  color: var(--li-text);
  display: flex;
  flex-direction: column;
  gap: 0;
  max-height: 100%;
  min-width: 0;
  overflow: auto;
  padding: 0;
}

.lumiverse-lore-indicator__header,
.lumiverse-lore-indicator__metrics,
.lumiverse-lore-indicator__filters,
.lumiverse-lore-indicator__footer,
.lumiverse-lore-indicator__strip,
.lumiverse-lore-indicator__config-item {
  align-items: center;
  display: flex;
}

.lumiverse-lore-indicator__header {
  border-bottom: 1px solid var(--li-border);
  gap: 10px;
  justify-content: space-between;
  padding: 10px 13px;
}

.lumiverse-lore-indicator__title {
  white-space: nowrap;
}

.lumiverse-lore-indicator__metrics {
  color: var(--li-muted);
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.lumiverse-lore-indicator__metric strong,
.lumiverse-lore-indicator__tokens {
  font-variant-numeric: tabular-nums;
}

.lumiverse-lore-indicator__budget {
  display: grid;
  gap: 4px;
  padding: 8px 12px 0;
}

.lumiverse-lore-indicator__budget-track {
  background: color-mix(in srgb, var(--li-text) 14%, transparent);
  border-radius: 999px;
  height: 5px;
  overflow: hidden;
}

.lumiverse-lore-indicator__budget-fill {
  background: var(--li-accent);
  display: block;
  height: 100%;
  transition: width 120ms ease;
}

.lumiverse-lore-indicator__filters {
  flex-wrap: wrap;
  gap: 4px;
  padding: 8px 12px;
}

.lumiverse-lore-indicator__filter,
.lumiverse-lore-indicator__popover-control,
.lumiverse-lore-indicator__more,
.lumiverse-lore-indicator__open {
  background: transparent;
  border: 1px solid var(--li-border);
  border-radius: 6px;
  cursor: pointer;
  padding: 4px 8px;
}

.lumiverse-lore-indicator__filter[aria-pressed="true"] {
  background: color-mix(in srgb, var(--li-accent) 25%, transparent);
  border-color: var(--li-accent);
}

.lumiverse-lore-indicator__search {
  color: var(--li-muted);
  display: grid;
  gap: 4px;
  padding: 10px 12px 0;
}

.lumiverse-lore-indicator__search input,
.lumiverse-lore-indicator__config-label input,
.lumiverse-lore-indicator__config-label select {
  background: color-mix(in srgb, var(--li-bg) 76%, black);
  border: 1px solid var(--li-border);
  border-radius: 6px;
  box-sizing: border-box;
  min-height: 30px;
  padding: 4px 8px;
  width: 100%;
}

.lumiverse-lore-indicator__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 6px 8px;
}

.lumiverse-lore-indicator__group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.lumiverse-lore-indicator__group h4,
.lumiverse-lore-indicator__detail h3 {
  font-size: 1em;
  margin: 0;
}

.lumiverse-lore-indicator__entry {
  align-items: center;
  background: transparent;
  border: 1px solid transparent;
  border-left: 3px solid var(--li-type-color, var(--li-accent));
  border-radius: 6px;
  cursor: pointer;
  display: flex;
  gap: 8px;
  min-height: 38px;
  min-width: 0;
  padding: 7px 8px;
  text-align: left;
  width: 100%;
}

.lumiverse-lore-indicator__entry[aria-current="true"] {
  background: color-mix(in srgb, var(--li-accent) 18%, transparent);
  border-color: color-mix(in srgb, var(--li-accent) 70%, transparent);
}

.lumiverse-lore-indicator__entry:hover {
  background: var(--li-bg-raised);
  border-color: var(--li-border);
  border-left-color: var(--li-type-color, var(--li-accent));
}

.lumiverse-lore-indicator__marker {
  align-items: center;
  background: var(--li-type-color, var(--li-accent));
  border-radius: 50%;
  display: inline-flex;
  flex: 0 0 var(--li-icon-size);
  font-size: var(--li-icon-size);
  height: var(--li-icon-size);
  justify-content: center;
}

.lumiverse-lore-indicator__entry[data-activation="constant"] { --li-type-color: var(--li-marker-constant); }
.lumiverse-lore-indicator__entry[data-activation="sticky"] { --li-type-color: var(--li-marker-sticky); }
.lumiverse-lore-indicator__entry[data-activation="keyword"] { --li-type-color: var(--li-marker-keyword); }
.lumiverse-lore-indicator__entry[data-activation="vector"] { --li-type-color: var(--li-marker-vector); }

.lumiverse-lore-indicator__entry[data-marker-icon] .lumiverse-lore-indicator__marker {
  font-size: 0;
}

.lumiverse-lore-indicator__entry[data-marker-icon] .lumiverse-lore-indicator__marker::before {
  content: attr(data-marker-icon);
  font-size: var(--li-icon-size);
}

.lumiverse-lore-indicator__entry-identity {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.lumiverse-lore-indicator__entry-identity strong,
.lumiverse-lore-indicator__book,
.lumiverse-lore-indicator__type {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lumiverse-lore-indicator__book,
.lumiverse-lore-indicator__type,
.lumiverse-lore-indicator__empty,
.lumiverse-lore-indicator__footer {
  color: var(--li-muted);
}

.lumiverse-lore-indicator__type {
  flex: 0 0 auto;
  font-size: 0.9em;
}

.lumiverse-lore-indicator__detail {
  border-top: 1px solid var(--li-border);
  display: grid;
  gap: 8px;
  padding: 12px;
}

.lumiverse-lore-indicator__detail dl {
  display: grid;
  gap: 4px 10px;
  grid-template-columns: max-content minmax(0, 1fr);
  margin: 0;
}

.lumiverse-lore-indicator__detail dt { color: var(--li-muted); }
.lumiverse-lore-indicator__detail dd { margin: 0; overflow-wrap: anywhere; }

.lumiverse-lore-indicator__footer {
  border-top: 1px solid var(--li-border);
  font-size: 0.9em;
  gap: 8px;
  justify-content: flex-end;
  padding: 8px 12px;
}

.lumiverse-lore-indicator__v4-root {
  box-sizing: border-box;
  min-width: 0;
  position: relative;
  width: 100%;
}

.lumiverse-lore-indicator__body-layer {
  inset: 0;
  pointer-events: none;
  position: fixed;
  z-index: 10020;
}

.lumiverse-lore-indicator__strip {
  box-sizing: border-box;
  flex-wrap: wrap;
  min-height: 32px;
  min-width: 0;
  padding: 4px 0;
  width: 100%;
}

.lumiverse-lore-indicator__strip-item {
  align-items: center;
  background: transparent;
  border: 1px solid var(--li-border);
  border-radius: 6px;
  cursor: pointer;
  display: inline-flex;
  min-height: 28px;
  padding: 4px 8px;
}

.lumiverse-lore-indicator__popover--panel,
.lumiverse-lore-indicator__popover--config {
  max-height: min(560px, calc(100vh - 180px));
  pointer-events: auto;
  position: fixed;
  z-index: 10021;
}

.lumiverse-lore-indicator__popover--panel { display: flex; flex-direction: column; }
.lumiverse-lore-indicator__popover--panel > .lumiverse-lore-indicator__panel { min-height: 0; }
.lumiverse-lore-indicator__popover--config { overflow-y: auto; }

.lumiverse-lore-indicator__config-label {
  color: var(--li-muted);
  display: grid;
  gap: 4px;
  margin: 8px 0;
}

.lumiverse-lore-indicator__config-items {
  display: grid;
  gap: 4px;
  margin: 12px 0;
}

.lumiverse-lore-indicator__config-item {
  border-bottom: 1px solid var(--li-border);
  cursor: grab;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 0;
}

.lumiverse-lore-indicator__config-item:active { cursor: grabbing; }
.lumiverse-lore-indicator__config-item[data-dragging="true"] { opacity: 0.55; }
.lumiverse-lore-indicator__config-item[data-drop-target="true"] {
  border-color: var(--li-accent);
  outline: 1px solid var(--li-accent);
}

.lumiverse-lore-indicator__config-item span { flex: 1; min-width: 100px; }
.lumiverse-lore-indicator__config-item select { max-width: 150px; }

.lumiverse-lore-indicator__settings {
  display: grid;
  gap: 10px;
}

.lumiverse-lore-indicator__settings-field,
.lumiverse-lore-indicator__settings-check,
.lumiverse-lore-indicator__settings-appearance {
  align-items: center;
  display: flex;
  gap: 8px;
}

.lumiverse-lore-indicator__settings-field {
  justify-content: space-between;
}

.lumiverse-lore-indicator__settings-field > span:first-child,
.lumiverse-lore-indicator__settings-appearance > strong {
  color: var(--li-muted);
}

.lumiverse-lore-indicator__settings-field input[type="range"] {
  flex: 1;
  min-width: 120px;
}

.lumiverse-lore-indicator__settings-group {
  border: 1px solid var(--li-border);
  border-radius: 6px;
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 8px;
}

.lumiverse-lore-indicator__settings-group legend {
  color: var(--li-muted);
  padding: 0 4px;
}

.lumiverse-lore-indicator__settings-check {
  justify-content: flex-start;
}

.lumiverse-lore-indicator__settings-appearance {
  align-items: flex-start;
  flex-wrap: wrap;
}

.lumiverse-lore-indicator__settings-appearance > strong {
  min-width: 72px;
  padding-top: 6px;
  text-transform: capitalize;
}

.lumiverse-lore-indicator__settings-appearance .lumiverse-lore-indicator__settings-field {
  flex: 1 1 140px;
}

.lumiverse-lore-indicator__settings-reset {
  background: transparent;
  border: 1px solid var(--li-border);
  border-radius: 6px;
  cursor: pointer;
  padding: 6px 10px;
}

.lumiverse-lore-indicator__palette-layer {
  inset: 0;
  pointer-events: none;
  position: fixed;
  z-index: 10010;
}

.lumiverse-lore-indicator__palette-layer[hidden] { display: none; }

.lumiverse-lore-indicator__palette-dialog {
  background: var(--li-bg);
  border: 1px solid var(--li-border);
  border-radius: 10px;
  box-shadow: var(--li-shadow);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-height: 260px;
  min-width: 360px;
  overflow: hidden;
  pointer-events: auto;
  position: absolute;
}

.lumiverse-lore-indicator__palette-dragbar {
  align-items: center;
  cursor: move;
  display: flex;
  justify-content: space-between;
  padding: 8px 10px;
  user-select: none;
}

.lumiverse-lore-indicator__palette-dragbar button,
.lumiverse-lore-indicator__palette-resize {
  background: transparent;
  border: 0;
  cursor: pointer;
  padding: 4px 6px;
}

.lumiverse-lore-indicator__palette-dialog > .lumiverse-lore-indicator__panel {
  border: 0;
  border-radius: 0;
  flex: 1;
  min-height: 0;
}

.lumiverse-lore-indicator__palette-resize {
  bottom: 2px;
  cursor: nwse-resize;
  position: absolute;
  right: 2px;
}

@media (max-width: 640px) {
  .lumiverse-lore-indicator__header { align-items: flex-start; flex-direction: column; }
  .lumiverse-lore-indicator__metrics { justify-content: flex-start; }
  .lumiverse-lore-indicator__palette-dialog { min-width: min(360px, calc(100vw - 32px)); }
}

/* Suite renderer: inline trigger icons, core-style compact rows, and book headings. */
.lumiverse-lore-indicator__type-icon,
.lumiverse-lore-indicator__trigger-icon {
  align-items: center;
  display: inline-flex;
  flex: 0 0 auto;
  height: var(--li-icon-size);
  justify-content: center;
  width: var(--li-icon-size);
}

.lumiverse-lore-indicator__type-icon svg,
.lumiverse-lore-indicator__trigger-icon svg {
  height: 100%;
  width: 100%;
}

.lumiverse-lore-indicator__marker[data-display="icons"],
.lumiverse-lore-indicator__marker[data-marker-mode="icons"] {
  background: transparent;
}

.lumiverse-lore-indicator__header--compact {
  align-items: center;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.lumiverse-lore-indicator__list--compact {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: min(60vh, 480px);
  overflow-y: auto;
  padding: 4px 0;
}

.lumiverse-lore-indicator__book-heading {
  align-items: center;
  color: var(--li-muted);
  display: flex;
  font-size: calc(var(--li-text-size) * 0.9);
  gap: 6px;
  padding: 6px 4px 2px;
}

.lumiverse-lore-indicator__book-heading svg {
  flex: 0 0 auto;
  height: 11px;
  width: 11px;
}

.lumiverse-lore-indicator__book-heading strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lumiverse-lore-indicator__entry--compact {
  align-items: center;
  display: flex;
  gap: 8px;
  padding: 4px 6px;
  text-align: left;
  width: 100%;
}

.lumiverse-lore-indicator__entry-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lumiverse-lore-indicator__book[data-empty="true"] {
  min-width: 0;
}
`
