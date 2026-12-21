/** Suite-owned connections picker styles. Every selector is scoped under the module root attribute. */
export const CONNECTIONS_PICKER_CSS = String.raw`
[data-lumiverse-module="connections_picker"] [hidden] { display: none !important; }
[data-lumiverse-module="connections_picker"] *,
[data-lumiverse-module="connections_picker"] *::before,
[data-lumiverse-module="connections_picker"] *::after { box-sizing: border-box; }
[data-lumiverse-module="connections_picker"] button,
[data-lumiverse-module="connections_picker"] input { color: inherit; font: inherit; }
[data-lumiverse-module="connections_picker"] h2,
[data-lumiverse-module="connections_picker"] h3 { font-family: inherit; }

[data-lumiverse-module="connections_picker"].connections-picker {
  --connections-bg: var(--lcs-glass-bg, #15151a);
  --connections-raised: color-mix(in srgb, var(--connections-bg) 78%, var(--lumiverse-fill-hover, rgb(255 255 255 / 10%)) 22%);
  --connections-border: var(--lcs-glass-border, var(--lumiverse-border, rgb(255 255 255 / 14%)));
  --connections-border-hover: var(--lcs-glass-border-hover, var(--lumiverse-border-hover, rgb(255 255 255 / 24%)));
  --connections-muted: var(--lumiverse-text-muted, #b8b6c3);
  --connections-dim: var(--lumiverse-text-dim, var(--lumiverse-text-muted, #9b99a8));
  --connections-row-pad: 10px;
  --connections-row-gap: 8px;
  /* Core's ConnectionsPicker surface: glass tinted toward the elevated background, blurred, at the user's opacity. */
  background: color-mix(in srgb, var(--connections-bg) 82%, var(--lumiverse-bg-elevated, rgb(35 30 48 / 90%)) 18%);
  backdrop-filter: blur(var(--lcs-glass-strong-blur, 12px));
  -webkit-backdrop-filter: blur(var(--lcs-glass-strong-blur, 12px));
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius-lg, 12px);
  box-shadow: var(--lumiverse-shadow-lg, 0 18px 48px rgb(0 0 0 / 32%));
  color: var(--lumiverse-text, #f8fafc);
  container-type: inline-size;
  display: flex;
  flex-direction: column;
  font: inherit;
  gap: 10px;
  height: 100%;
  min-height: 0;
  min-width: 0;
  opacity: var(--connections-opacity, 0.96);
  overflow: hidden;
  padding: 12px;
  width: 100%;
}
[data-lumiverse-module="connections_picker"].connections-picker--compact { --connections-row-pad: 7px; --connections-row-gap: 6px; }
[data-lumiverse-module="connections_picker"].connections-picker--spacious { --connections-row-pad: 13px; --connections-row-gap: 11px; }

[data-lumiverse-module="connections_picker"] .connections-picker__header {
  align-items: center;
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
[data-lumiverse-module="connections_picker"] .connections-picker__title { font-size: calc(14px * var(--lumiverse-font-scale, 1)); margin: 0; white-space: nowrap; }
[data-lumiverse-module="connections_picker"] .connections-picker__summary { align-items: center; display: flex; flex: 1 1 160px; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__summary-text { display: flex; flex-direction: column; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__summary-text strong,
[data-lumiverse-module="connections_picker"] .connections-picker__summary-text small,
[data-lumiverse-module="connections_picker"] .connections-picker__profile-label strong,
[data-lumiverse-module="connections_picker"] .connections-picker__profile-label small,
[data-lumiverse-module="connections_picker"] .connections-picker__card-main strong,
[data-lumiverse-module="connections_picker"] .connections-picker__card-main small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-lumiverse-module="connections_picker"] .connections-picker__summary-text small { color: var(--connections-dim); font-size: calc(11px * var(--lumiverse-font-scale, 1)); }

[data-lumiverse-module="connections_picker"] .connections-picker__variants {
  align-items: center;
  background: var(--lumiverse-fill-subtle, rgb(255 255 255 / 6%));
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius, 8px);
  display: inline-flex;
  flex: 0 0 auto;
  gap: 3px;
  padding: 2px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__variant {
  background: transparent;
  border: 0;
  border-radius: var(--lumiverse-radius-sm, 6px);
  color: var(--connections-muted);
  cursor: pointer;
  font-size: 11px;
  font-weight: 700;
  height: 24px;
  min-width: 26px;
  padding: 0 7px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__variant[aria-pressed='true'] {
  background: var(--lumiverse-fill-hover, rgb(255 255 255 / 12%));
  box-shadow: inset 0 0 0 1px var(--connections-border-hover);
  color: var(--lumiverse-text, #fff);
}

[data-lumiverse-module="connections_picker"] .connections-picker__search-box {
  align-items: center;
  background: var(--lumiverse-fill-subtle, rgb(255 255 255 / 6%));
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius, 8px);
  display: flex;
  flex: 1 1 160px;
  min-width: 0;
  padding: 0 10px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__search-box:focus-within { border-color: var(--connections-border-hover); }
[data-lumiverse-module="connections_picker"] .connections-picker__search { background: transparent; border: 0; min-height: 32px; min-width: 0; outline: 0; width: 100%; }

[data-lumiverse-module="connections_picker"] .connections-picker__icon-button,
[data-lumiverse-module="connections_picker"] .connections-picker__link {
  align-items: center;
  background: transparent;
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius, 8px);
  color: var(--connections-muted);
  cursor: pointer;
  display: inline-flex;
  flex: 0 0 auto;
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
  justify-content: center;
  min-height: 30px;
  padding: 4px 10px;
  white-space: nowrap;
}
/* Icon-only controls are square; the label lives in aria-label and the title tooltip. */
[data-lumiverse-module="connections_picker"] .connections-picker__icon-button { height: 30px; min-width: 30px; padding: 0 7px; }
[data-lumiverse-module="connections_picker"] .connections-picker__icon-button:hover,
[data-lumiverse-module="connections_picker"] .connections-picker__link:hover { background: var(--connections-raised); color: var(--lumiverse-text, #fff); }
[data-lumiverse-module="connections_picker"] .connections-picker__icon-button[aria-pressed='true'] { background: var(--connections-raised); color: var(--lumiverse-text, #fff); }
[data-lumiverse-module="connections_picker"] .connections-picker__icon { display: block; flex: 0 0 auto; pointer-events: none; }

[data-lumiverse-module="connections_picker"] .connections-picker__tabs-row { align-items: center; display: flex; flex: 0 0 auto; flex-wrap: wrap; gap: 8px; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__tabs { display: flex; flex: 1 1 auto; gap: 6px; min-width: 0; overflow-x: auto; padding-bottom: 2px; }
[data-lumiverse-module="connections_picker"] .connections-picker__tab {
  background: transparent;
  border: 1px solid var(--connections-border);
  border-radius: 999px;
  color: var(--connections-muted);
  cursor: pointer;
  flex: 0 0 auto;
  min-height: 28px;
  padding: 4px 10px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__tab:hover,
[data-lumiverse-module="connections_picker"] .connections-picker__tab[aria-pressed='true'] {
  background: var(--connections-raised);
  border-color: var(--tag-color, var(--connections-border-hover));
  color: var(--lumiverse-text, #fff);
}

[data-lumiverse-module="connections_picker"] .connections-picker__body {
  display: grid;
  flex: 1 1 auto;
  gap: 10px;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
}
[data-lumiverse-module="connections_picker"] .connections-picker__lists { display: flex; flex-direction: column; gap: 10px; min-height: 0; min-width: 0; overflow: auto; }
[data-lumiverse-module="connections_picker"] .connections-picker__models { display: flex; flex-direction: column; gap: 6px; min-height: 0; min-width: 0; overflow: auto; }
[data-lumiverse-module="connections_picker"] .connections-picker__models-head { align-items: baseline; display: flex; gap: 8px; }
[data-lumiverse-module="connections_picker"] .connections-picker__models-head h3 { color: var(--connections-dim); font-size: 11px; margin: 0; text-transform: uppercase; }
[data-lumiverse-module="connections_picker"] .connections-picker__models-provider { color: var(--connections-dim); font-size: 11px; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-host { min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-select { background: var(--connections-raised); border: 1px solid var(--connections-border); border-radius: 8px; color: inherit; font: inherit; min-height: 32px; min-width: 0; padding: 0 8px; width: 100%; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-refresh { align-self: flex-start; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-block h4 { color: var(--connections-dim); font-size: 11px; font-weight: 700; margin: 4px 0 0; text-transform: uppercase; }
[data-lumiverse-module="connections_picker"] .connections-picker__chips { display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-chip,
[data-lumiverse-module="connections_picker"] .connections-picker__tag-chip {
  background: transparent;
  border: 1px solid var(--connections-border);
  border-radius: 999px;
  color: var(--connections-muted);
  cursor: pointer;
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
  max-width: 100%;
  overflow: hidden;
  padding: 2px 9px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-lumiverse-module="connections_picker"] .connections-picker__model-chip[aria-pressed='true'],
[data-lumiverse-module="connections_picker"] .connections-picker__tag-chip[aria-pressed='true'] {
  background: var(--connections-raised);
  border-color: var(--tag-color, var(--connections-border-hover));
  color: var(--lumiverse-text, #fff);
}
[data-lumiverse-module="connections_picker"] .connections-picker__tag-chip { border-left: 3px solid var(--tag-color, var(--connections-border)); }
[data-lumiverse-module="connections_picker"] .connections-picker__model-star { flex: 0 0 auto; min-height: 26px; padding: 0 6px; }
[data-lumiverse-module="connections_picker"] .connections-picker__model-star[aria-pressed='true'] { color: var(--lumiverse-warning, #f6b73c); }

[data-lumiverse-module="connections_picker"] .connections-picker__group { display: flex; flex-direction: column; gap: var(--connections-row-gap); min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__group > h3 {
  color: var(--connections-dim);
  flex: 0 0 auto;
  font-size: calc(11px * var(--lumiverse-font-scale, 1));
  font-weight: 700;
  letter-spacing: 0;
  margin: 0;
  padding: 4px 2px;
  text-transform: uppercase;
}
[data-lumiverse-module="connections_picker"] .connections-picker__row {
  align-items: stretch;
  background: var(--lumiverse-fill-subtle, rgb(255 255 255 / 6%));
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius, 8px);
  display: flex;
  min-width: 0;
  overflow: hidden;
}
[data-lumiverse-module="connections_picker"] .connections-picker__profile {
  align-items: center;
  background: transparent;
  border: 0;
  cursor: pointer;
  display: flex;
  flex: 1;
  gap: 8px;
  min-width: 0;
  padding: var(--connections-row-pad);
  text-align: left;
}
[data-lumiverse-module="connections_picker"] .connections-picker__profile[aria-pressed='true'] { background: var(--connections-raised); }
[data-lumiverse-module="connections_picker"] .connections-picker__profile-label { display: flex; flex: 1; flex-direction: column; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__profile-label strong { font-size: calc(13px * var(--lumiverse-font-scale, 1)); }
[data-lumiverse-module="connections_picker"] .connections-picker__profile-label small { color: var(--connections-dim); font-size: calc(11px * var(--lumiverse-font-scale, 1)); }
[data-lumiverse-module="connections_picker"] .connections-picker__active-mark { color: var(--lumiverse-success, #4ade80); flex: 0 0 auto; font-size: 10px; font-weight: 700; text-transform: uppercase; }
[data-lumiverse-module="connections_picker"] .connections-picker__fav {
  align-items: center;
  background: transparent;
  border: 0;
  border-left: 1px solid var(--connections-border);
  color: var(--connections-dim);
  cursor: pointer;
  display: inline-flex;
  flex: 0 0 36px;
  justify-content: center;
  padding: 0;
}
[data-lumiverse-module="connections_picker"] .connections-picker__fav:hover,
[data-lumiverse-module="connections_picker"] .connections-picker__fav[aria-pressed='true'] { color: var(--lumiverse-warning, #f6b73c); }
[data-lumiverse-module="connections_picker"] .connections-picker__fav[aria-pressed='true'] { background: var(--lumiverse-fill-hover, rgb(255 255 255 / 10%)); }

[data-lumiverse-module="connections_picker"] .connections-picker__cards {
  display: grid;
  gap: var(--connections-row-gap);
  grid-auto-columns: minmax(170px, 220px);
  grid-auto-flow: column;
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 4px;
  scroll-snap-type: x proximity;
}
[data-lumiverse-module="connections_picker"] .connections-picker__rail { min-width: 0; position: relative; }
[data-lumiverse-module="connections_picker"] .connections-picker__card {
  background: var(--lumiverse-fill-subtle, rgb(255 255 255 / 6%));
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius, 8px);
  display: flex;
  min-width: 0;
  overflow: hidden;
  scroll-snap-align: start;
}
[data-lumiverse-module="connections_picker"] .connections-picker__card[data-active='true'] { border-color: var(--connections-border-hover); }
[data-lumiverse-module="connections_picker"] .connections-picker__card-main {
  align-items: flex-start;
  background: transparent;
  border: 0;
  cursor: pointer;
  display: flex;
  flex: 1;
  flex-direction: row;
  gap: 8px;
  min-width: 0;
  padding: var(--connections-row-pad);
  text-align: left;
}
[data-lumiverse-module="connections_picker"] .connections-picker__card-text { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
[data-lumiverse-module="connections_picker"] .connections-picker__card-icon,
[data-lumiverse-module="connections_picker"] .connections-picker__summary-icon {
  align-items: center;
  color: var(--connections-muted);
  display: inline-flex;
  flex: 0 0 auto;
  height: 26px;
  justify-content: center;
  width: 26px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__card-icon {
  background: var(--lumiverse-fill-hover, rgb(255 255 255 / 10%));
  border-radius: var(--lumiverse-radius-sm, 6px);
}
[data-lumiverse-module="connections_picker"] .connections-picker__card-check,
[data-lumiverse-module="connections_picker"] .connections-picker__summary-check {
  color: var(--lumiverse-success, #4ade80);
  display: inline-flex;
  flex: 0 0 auto;
}
[data-lumiverse-module="connections_picker"] .connections-picker__card-main[aria-pressed='true'] { background: var(--connections-raised); }
[data-lumiverse-module="connections_picker"] .connections-picker__card-main small { color: var(--connections-dim); font-size: 11px; max-width: 100%; }
[data-lumiverse-module="connections_picker"] .connections-picker__fav--card { flex: 0 0 30px; }
[data-lumiverse-module="connections_picker"] .connections-picker__rail-arrow {
  align-items: center;
  background: var(--connections-raised);
  border: 1px solid var(--connections-border);
  border-radius: 999px;
  color: var(--lumiverse-text, #fff);
  cursor: pointer;
  display: inline-flex;
  height: 26px;
  justify-content: center;
  padding: 0;
  position: absolute;
  top: 35%;
  width: 26px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__rail-arrow--previous { left: -4px; }
[data-lumiverse-module="connections_picker"] .connections-picker__rail-arrow--next { right: -4px; }

[data-lumiverse-module="connections_picker"] .connections-picker__empty { color: var(--connections-dim); font-size: calc(12px * var(--lumiverse-font-scale, 1)); margin: 0; padding: 6px 2px; }
[data-lumiverse-module="connections_picker"] .connections-picker__notice {
  background: var(--connections-raised);
  border: 1px solid var(--connections-border);
  border-radius: var(--lumiverse-radius, 8px);
  font-size: calc(12px * var(--lumiverse-font-scale, 1));
  margin: 0;
  padding: 6px 8px;
}
[data-lumiverse-module="connections_picker"] .connections-picker__footer { align-items: center; color: var(--connections-dim); display: flex; flex: 0 0 auto; font-size: calc(12px * var(--lumiverse-font-scale, 1)); gap: 8px; justify-content: space-between; }

/* Variant A: compact anchored strip with a horizontal card rail and an optional model panel. */
[data-lumiverse-module="connections_picker"].connections-picker--a { height: auto; }
[data-lumiverse-module="connections_picker"].connections-picker--a .connections-picker__body { display: flex; flex-direction: column; }
[data-lumiverse-module="connections_picker"] .connections-picker__search-toggle[aria-pressed='true'] { color: var(--lumiverse-text, #fff); }

/* Resize grip: a sibling of the picker inside the host float, so it is scoped to the float root. */
[data-connections-picker-float] > .connections-picker__resize {
  background: linear-gradient(135deg, transparent 0 52%, var(--lcs-glass-border-hover, rgb(255 255 255 / 24%)) 52% 60%, transparent 60% 74%, var(--lcs-glass-border-hover, rgb(255 255 255 / 24%)) 74% 82%, transparent 82%);
  bottom: 0;
  cursor: nwse-resize;
  height: 18px;
  position: absolute;
  right: 0;
  touch-action: none;
  width: 18px;
  z-index: 1;
}
[data-connections-picker-float] > .connections-picker__resize[hidden] { display: none; }
[data-lumiverse-module="connections_picker"].connections-picker--a .connections-picker__lists { flex: 0 0 auto; }
[data-lumiverse-module="connections_picker"].connections-picker--a .connections-picker__models { border-top: 1px solid var(--connections-border); flex: 1 1 auto; padding-top: 8px; }

/* Variant B: connection list beside the model panel. */
[data-lumiverse-module="connections_picker"].connections-picker--b .connections-picker__body { grid-template-columns: minmax(220px, 0.9fr) minmax(0, 1.1fr); }
[data-lumiverse-module="connections_picker"].connections-picker--b .connections-picker__models { border-left: 1px solid var(--connections-border); padding-left: 10px; }

/* Variant C: favourites and recents, all connections, then models. */
[data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__body { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1.1fr); }
[data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__lists { display: grid; gap: 10px; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); overflow: hidden; }
[data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__column { display: flex; flex-direction: column; gap: 10px; min-height: 0; min-width: 0; overflow: auto; }
[data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__models { border-left: 1px solid var(--connections-border); padding-left: 10px; }

[data-lumiverse-module="connections_picker"] button:focus-visible,
[data-lumiverse-module="connections_picker"] input:focus-visible { outline: 2px solid var(--lumiverse-primary, #a78bfa); outline-offset: 2px; }

@container (max-width: 760px) {
  [data-lumiverse-module="connections_picker"].connections-picker--b .connections-picker__body,
  [data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__body { grid-template-columns: minmax(0, 1fr); overflow: auto; }
  [data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__lists { grid-template-columns: minmax(0, 1fr); }
  [data-lumiverse-module="connections_picker"].connections-picker--b .connections-picker__models,
  [data-lumiverse-module="connections_picker"].connections-picker--c .connections-picker__models { border-left: 0; padding-left: 0; }
  [data-lumiverse-module="connections_picker"] .connections-picker__search-box { flex-basis: 100%; order: 3; }
}
`
