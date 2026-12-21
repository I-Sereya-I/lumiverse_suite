/**
 * Stylesheet for the Suite homepage character library. Ported from the core
 * `HomepageCharacterLibrary.module.css`. Every selector is scoped under the module root
 * (`[data-lumiverse-module="homepage_library"]`) so the rules cannot leak into the
 * native landing page. Colours, radii and type come from host CSS variables.
 */

const S = '[data-lumiverse-module="homepage_library"]'

export const HOMEPAGE_SUITE_CSS = `
${S} .hl-library {
  display: grid;
  gap: 12px;
  position: relative;
  left: 50%;
  width: calc((100vw / var(--lumiverse-ui-scale, 1)) - 48px);
  max-width: none;
  transform: translateX(-50%);
  margin-bottom: 18px;
  padding: 14px;
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: var(--lumiverse-radius-lg, 14px);
  background: color-mix(in srgb, var(--lumiverse-surface, #15121f) 88%, transparent);
  color: var(--lumiverse-text, #e8e4f0);
  box-sizing: border-box;
}

${S} .hl-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

/* No font-size here: core's h2 and h3 keep the UA heading size. A fixed 1.1em shrank the title block and pulled the grid up about 8px. */
${S} .hl-header h2,
${S} .hl-preview h3 {
  margin: 0;
  color: var(--lumiverse-text, #e8e4f0);
}

${S} .hl-header p,
${S} .hl-preview p {
  margin: 4px 0 0;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
}

${S} .hl-search-field {
  display: inline-flex;
  align-items: center;
  flex: 0 1 auto;
  margin-left: auto;
  gap: 7px;
  width: min(280px, 45vw);
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.2));
  border-radius: var(--lumiverse-radius-md, 10px);
  background: var(--lumiverse-input-bg, rgba(0, 0, 0, 0.25));
  color: var(--lumiverse-text-muted, #a09ab0);
  padding: 0 11px;
}

${S} .hl-search-field:focus-within {
  border-color: var(--lumiverse-primary-muted, var(--lumiverse-primary, #9370db));
}

${S} .hl-search {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--lumiverse-text, #e8e4f0);
  padding: 9px 0;
  font-family: inherit;
  font-size: calc(13px * var(--lumiverse-font-scale, 1));
}

${S} .hl-search:focus {
  outline: none;
}

/* Button chrome mirrors core's shared Button (.btn, .btnSm, .btnGhost, .btnPrimary) token for token. */
${S} .hl-btn,
${S} .hl-btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid var(--lumiverse-border, rgba(255, 255, 255, 0.2));
  border-radius: var(--lumiverse-radius, 8px);
  background: transparent;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-family: inherit;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background var(--lumiverse-transition-fast, 120ms),
    color var(--lumiverse-transition-fast, 120ms),
    border-color var(--lumiverse-transition-fast, 120ms);
}

/* Secondary, small: Settings, Descending, Retry. */
${S} .hl-btn {
  padding: 5px 10px;
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
}

${S} .hl-btn:hover {
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.05));
  color: var(--lumiverse-text, #e8e4f0);
}

/* Ghost: the preview's Edit button. Transparent border until hover, as in core. */
${S} .hl-btn-ghost {
  border-color: transparent;
}

${S} .hl-btn-ghost:hover {
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.05));
  border-color: transparent;
}

/* Primary, default size: Open in chat / Start chat. */
${S} .hl-btn-primary {
  padding: 8px 14px;
  font-size: calc(13px * var(--lumiverse-font-scale, 1));
  background: var(--lumiverse-primary, #9370db);
  border-color: var(--lumiverse-primary, #9370db);
  color: var(--lumiverse-primary-contrast, #fff);
}

${S} .hl-btn-primary:hover {
  background: var(--lumiverse-primary-hover, var(--lumiverse-primary, #9370db));
  color: var(--lumiverse-primary-contrast, #fff);
}

${S} .hl-btn:disabled,
${S} .hl-btn-primary:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

${S} .hl-settings-btn {
  flex: 0 0 auto;
}

${S} .hl-edit-btn {
  align-self: start;
}

${S} .hl-icon {
  flex: 0 0 auto;
}

${S} .hl-btn:focus-visible,
${S} .hl-btn-primary:focus-visible,
${S} .hl-filter:focus-visible,
${S} .hl-preview-controls button:focus-visible,
${S} .hl-lorebooks button:focus-visible {
  outline: 2px solid var(--lumiverse-primary, #9370db);
  outline-offset: 2px;
}

${S} .hl-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

${S} .hl-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

${S} .hl-filter {
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: 999px;
  background: transparent;
  color: var(--lumiverse-text-muted, #a09ab0);
  padding: 7px 10px;
  font: inherit;
  cursor: pointer;
}

${S} .hl-filter[aria-pressed='true'] {
  background: var(--lumiverse-primary-soft, rgba(147, 112, 219, 0.2));
  color: var(--lumiverse-text, #e8e4f0);
}

${S} .hl-select {
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: var(--lumiverse-radius-md, 10px);
  background: var(--lumiverse-input-bg, rgba(0, 0, 0, 0.25));
  color: var(--lumiverse-text, #e8e4f0);
  padding: 7px 9px;
  font: inherit;
}

${S} .hl-state {
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(13px * var(--lumiverse-font-scale, 1));
}

${S} .hl-state[data-state='error'] {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--lumiverse-danger, #e5484d);
}

${S} .hl-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
  max-width: 100%;
  overflow: hidden;
}

${S} .hl-body[data-panel-open='true'] {
  grid-template-columns: minmax(0, 1fr) minmax(
    0,
    min(
      var(--hl-layout-width, var(--hl-panel-width, 420px)),
      calc((100vw / var(--lumiverse-ui-scale, 1)) - 48px)
    )
  );
}

${S} .hl-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--character-card-width, 170px)), 1fr));
  gap: var(--character-grid-gap, 10px);
  min-width: 0;
}

${S} .hl-grid[data-view-mode='single'],
${S} .hl-grid[data-view-mode='list'] {
  grid-template-columns: minmax(0, 1fr);
}

${S} .hl-grid[data-view-mode='single'] .hl-card {
  max-width: var(--character-card-width, 170px);
}

${S} .hl-grid[data-view-mode='list'] .hl-card {
  flex-direction: row;
  align-items: stretch;
  min-height: 76px;
}

${S} .hl-grid[data-view-mode='list'] .hl-image-frame {
  flex: 0 0 76px;
  width: 76px;
  height: 76px;
  min-height: 76px;
}

${S} .hl-grid[data-view-mode='list'] .hl-card-footer {
  position: static;
  inset: auto;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  max-height: none;
  padding: 8px 10px;
  overflow: visible;
  border: 0;
  border-left: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
}

${S} .hl-status {
  display: grid;
  gap: 8px;
  min-width: 0;
}

${S} .hl-status:empty {
  display: none;
}

${S} .hl-tail {
  grid-column: 1 / -1;
  display: grid;
  gap: 8px;
  min-width: 0;
}

${S} .hl-tail > .hl-state {
  grid-column: 1 / -1;
  min-width: 0;
}

${S} .hl-loading-more {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 0;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
}

${S} .hl-sentinel {
  grid-column: 1 / -1;
  height: 1px;
  pointer-events: none;
}

${S} .hl-card {
  position: relative;
  display: flex;
  flex-direction: column;
  text-align: left;
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: var(--lumiverse-radius-md, 10px);
  background: var(--lumiverse-card-bg, rgba(20, 16, 30, 0.9));
  color: inherit;
  padding: 0;
  overflow: hidden;
  cursor: pointer;
  min-width: 0;
  font: inherit;
  transition:
    border-color var(--lumiverse-transition-fast, 120ms),
    transform var(--lumiverse-transition-fast, 120ms),
    box-shadow var(--lumiverse-transition-fast, 120ms);
}

${S} .hl-card:hover,
${S} .hl-card:focus-visible,
${S} .hl-card[data-selected='true'] {
  border-color: var(--lumiverse-primary, #9370db);
  box-shadow: 0 14px 34px color-mix(in srgb, var(--lumiverse-primary, #9370db) 18%, transparent);
  transform: translateY(-1px);
}

${S} .hl-image-frame {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: var(--character-image-height, 226px);
  min-height: var(--character-image-height, 226px);
  overflow: hidden;
  background: var(--lumiverse-card-image-bg, rgba(0, 0, 0, 0.35));
}

${S} .hl-card img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform var(--lumiverse-transition-fast, 120ms);
}

${S} .hl-card:hover img {
  transform: scale(1.025);
}

${S} .hl-card-footer {
  display: grid;
  align-content: start;
  gap: 4px;
  min-height: 72px;
  padding: 9px 10px 10px;
  border-top: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
}

${S} .hl-card[data-footer-mode='compact'] .hl-card-footer {
  position: absolute;
  inset: auto 8px 8px;
  z-index: 1;
  min-height: 0;
  max-height: calc(var(--character-footer-max-height, 68px) * var(--lumiverse-font-scale, 1));
  gap: 5px;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 0;
  background: transparent;
}

${S} .hl-card[data-footer-mode='compact'][data-name-background='true'] .hl-card-name {
  justify-self: start;
  max-width: 100%;
  padding: 2px 7px 3px;
  border-radius: var(--lumiverse-radius-sm, 6px);
  background: var(--lumiverse-scene-text-scrim, rgba(0, 0, 0, 0.55));
  box-shadow: 0 1px 8px rgba(0, 0, 0, 0.45);
}

${S} .hl-card[data-footer-mode='spacious'] .hl-card-footer {
  min-height: 92px;
  gap: 6px;
}

${S} .hl-card-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 700;
  color: var(--lumiverse-text, #e8e4f0);
  line-height: 1.15;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9), 0 0 10px rgba(0, 0, 0, 0.65);
}

${S} .hl-card-meta {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
}

${S} .hl-card-description {
  display: -webkit-box;
  overflow: hidden;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
  line-height: 1.3;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

${S} .hl-tags {
  display: flex;
  flex-wrap: wrap;
  align-content: flex-start;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  gap: 4px;
  overflow: hidden;
  max-height: calc(var(--character-tags-max-height, 20px) * var(--lumiverse-font-scale, 1));
  margin-top: 1px;
  box-sizing: border-box;
}

${S} .hl-tag,
${S} .hl-tag-overflow {
  flex: 0 0 auto;
  height: calc(20px * var(--lumiverse-font-scale, 1));
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid;
  border-radius: var(--lumiverse-radius-sm, 6px);
  padding: 2px 6px;
  font-size: calc(10px * var(--lumiverse-font-scale, 1));
  line-height: calc(14px * var(--lumiverse-font-scale, 1));
  box-sizing: border-box;
}

${S} .hl-tag {
  border-color: rgba(var(--tag-rgb), 0.3);
  background: rgba(var(--tag-rgb), 0.15);
  color: color-mix(in srgb, rgb(var(--tag-rgb)) 70%, var(--lumiverse-text, #e8e4f0));
}

${S} .hl-card[data-footer-mode='compact'] .hl-tag,
${S} .hl-card[data-footer-mode='compact'] .hl-tag-overflow {
  font-weight: 700;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
  filter: saturate(1.2) brightness(1.08);
  box-shadow: 0 1px 5px rgba(0, 0, 0, 0.35);
}

${S} .hl-card[data-footer-mode='compact'] .hl-tag {
  border-color: rgba(var(--tag-rgb), 0.9);
  background: rgba(var(--tag-rgb), 0.72);
  color: var(--lumiverse-text, #e8e4f0);
}

${S} .hl-tag-overflow {
  border-color: var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.05));
  color: var(--lumiverse-text-muted, #a09ab0);
}

${S} .hl-preview {
  position: relative;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: var(--lumiverse-radius-lg, 14px);
  background:
    radial-gradient(circle at 50% -10%, color-mix(in srgb, var(--lumiverse-primary, #9370db) 13%, transparent), transparent 42%),
    var(--lumiverse-surface-raised, #1d1930);
  padding: 10px 10px 62px;
  box-shadow: var(--lumiverse-shadow-xl, 0 20px 60px rgba(0, 0, 0, 0.5));
  overflow: hidden;
}

${S} .hl-preview-body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 6px;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  overflow-x: hidden;
  overflow-y: auto;
}

${S} .hl-preview-metadata {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 6px;
  min-width: 0;
}

${S} .hl-preview[data-pinned='true'] {
  position: fixed;
  top: 108px;
  right: 24px;
  bottom: auto;
  z-index: var(--z-homepage-preview-panel, 9990);
  width: min(
    var(--hl-preview-auto-width, var(--hl-panel-width, 420px)),
    calc((100vw / var(--lumiverse-ui-scale, 1)) - 48px)
  );
  max-height: calc(100dvh - 126px);
}

${S} .hl-preview[data-pinned='false'] {
  position: relative;
  top: auto;
}

${S} .hl-resize-handle {
  position: absolute;
  inset: 0 auto 0 -7px;
  width: 14px;
  cursor: ew-resize;
  touch-action: none;
}

${S} .hl-preview-controls {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}

${S} .hl-preview-controls button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--lumiverse-btn-icon-sm, 28px);
  height: var(--lumiverse-btn-icon-sm, 28px);
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: var(--lumiverse-radius, 8px);
  background: transparent;
  color: var(--lumiverse-text-muted, #a09ab0);
  cursor: pointer;
  font: inherit;
}

${S} .hl-preview-image-frame {
  position: relative;
  display: block;
  width: min(100%, var(--hl-preview-image-width, 100%));
  margin-inline: auto;
  min-width: 0;
  max-width: 100%;
  height: auto;
  overflow: hidden;
  isolation: isolate;
  background: var(--lumiverse-card-image-bg, rgba(0, 0, 0, 0.35));
  border-radius: var(--lumiverse-radius-md, 10px);
}

${S} .hl-preview-image-frame::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  background: var(--lumiverse-fill-hover, rgba(255, 255, 255, 0.04));
  pointer-events: none;
}

${S} .hl-preview-image-frame > img {
  position: relative;
  display: block;
  width: 100% !important;
  height: auto !important;
  min-width: 0 !important;
  min-height: 0 !important;
  max-width: 100% !important;
  max-height: 100% !important;
  transform: none !important;
  z-index: 2;
}

${S} .hl-image-height {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(11px * var(--lumiverse-font-scale, 1));
  font-variant-numeric: tabular-nums;
}

${S} .hl-image-height input {
  width: 100%;
  min-width: 0;
  max-width: 100%;
}

${S} .hl-preview-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 10px;
}

${S} .hl-preview-header > div {
  min-width: 0;
}

${S} .hl-preview-header h3,
${S} .hl-preview-header p {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

${S} .hl-preview-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

${S} .hl-preview-tags > span {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 4px;
  height: 24px;
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: 999px;
  padding: 4px 8px;
  box-sizing: border-box;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(11px * var(--lumiverse-font-scale, 1));
}

${S} .hl-preview-tags > .hl-preview-tag {
  border-color: rgba(var(--tag-rgb), 0.3);
  background: rgba(var(--tag-rgb), 0.15);
  color: color-mix(in srgb, rgb(var(--tag-rgb)) 70%, var(--lumiverse-text, #e8e4f0));
}

${S} .hl-preview-description {
  display: -webkit-box;
  overflow: hidden;
  color: var(--lumiverse-text-muted, #a09ab0);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
  line-height: 1.4;
  white-space: pre-wrap;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
}

${S} .hl-preview-section {
  display: grid;
  gap: 7px;
  min-width: 0;
  max-width: 100%;
}

${S} .hl-preview-section h4 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--lumiverse-text, #e8e4f0);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
}

${S} .hl-preview-section p {
  margin: 0;
}

${S} .hl-lorebooks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  max-height: 28px;
  overflow: hidden;
}

${S} .hl-lorebooks button,
${S} .hl-last-chat {
  border: 1px solid var(--lumiverse-border-subtle, rgba(255, 255, 255, 0.12));
  border-radius: var(--lumiverse-radius, 8px);
  padding: 7px 9px;
  color: var(--lumiverse-text-muted, #a09ab0);
  font: inherit;
  font-size: calc(11px * var(--lumiverse-font-scale, 1));
}

${S} .hl-lorebooks button {
  min-width: 0;
  max-width: 100%;
  background: var(--lumiverse-fill-subtle, rgba(255, 255, 255, 0.05));
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

${S} .hl-lorebooks button:hover {
  color: var(--lumiverse-text, #e8e4f0);
  border-color: var(--lumiverse-border, rgba(255, 255, 255, 0.2));
}

${S} .hl-last-chat {
  display: grid;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
  min-height: 0;
  max-height: 68px;
  overflow: hidden;
}

${S} .hl-last-chat strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--lumiverse-text, #e8e4f0);
}

${S} .hl-last-chat p {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

${S} .hl-open-chat {
  position: absolute;
  inset: auto 12px 12px;
  z-index: 4;
  width: auto;
}

${S} .hl-backdrop {
  position: absolute;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none;
}

${S} .hl-backdrop-layer {
  position: absolute;
  pointer-events: none;
}

@media (max-width: 760px) {
  ${S} .hl-header {
    display: grid;
  }

  ${S} .hl-body,
  ${S} .hl-body[data-panel-open='true'] {
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
    min-width: 0;
    overflow: hidden;
  }

  ${S} .hl-search-field,
  ${S} .hl-btn.hl-settings-btn {
    width: 100%;
  }

  ${S} .hl-library {
    padding: 12px;
    left: auto;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    transform: none;
  }

  ${S} .hl-grid[data-view-mode='grid'] {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--character-grid-gap, 10px);
  }

  ${S} .hl-grid[data-view-mode='single'] .hl-card {
    max-width: none;
  }

  ${S} .hl-preview-controls {
    position: relative;
    top: auto;
    z-index: 10;
  }

  ${S} .hl-preview-controls button {
    min-width: 44px;
    min-height: 44px;
  }

  ${S} .hl-preview[data-pinned] {
    position: fixed;
    inset-block-start: calc(64px + env(safe-area-inset-top));
    inset-block-end: auto;
    left: 50%;
    right: auto;
    z-index: var(--z-homepage-preview-panel, 9990);
    width: min(
      var(--hl-preview-auto-width, var(--hl-panel-width, 420px)),
      calc((100vw / var(--lumiverse-ui-scale, 1)) - 24px)
    );
    max-width: calc((100vw / var(--lumiverse-ui-scale, 1)) - 24px);
    max-height: calc(100dvh - 76px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    transform: translateX(-50%);
    background-color: var(--lumiverse-bg-deep, #0a0812);
    overflow: hidden;
    isolation: isolate;
  }

  ${S} .hl-preview[data-pinned]::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 1;
    border-radius: inherit;
    pointer-events: none;
    background-image: var(--hl-grid-image, none);
    background-position: var(--hl-grid-position, 0 0);
    background-size: var(--hl-grid-size, auto);
    background-repeat: var(--hl-grid-repeat, repeat);
    opacity: var(--hl-grid-opacity, 0);
  }

  ${S} .hl-preview-body {
    position: relative;
    z-index: 2;
  }

  ${S} .hl-resize-handle {
    display: none;
  }

  ${S} .hl-grid[data-view-mode='grid'] .hl-image-frame,
  ${S} .hl-grid[data-view-mode='single'] .hl-image-frame {
    height: min(var(--character-image-height, 226px), 62vw);
    min-height: min(var(--character-image-height, 226px), 62vw);
  }
}
`
