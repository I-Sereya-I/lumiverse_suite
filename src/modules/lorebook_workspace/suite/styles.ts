/**
 * Styles for the suite-owned lorebook renderer. Every selector is scoped under
 * `.lw-suite`, so the sheet cannot restyle host surfaces. Colours and sizes come
 * from the host's own `--lumiverse-*` tokens (the same ones core's lorebook CSS
 * reads), with literal fallbacks for hosts that do not define them.
 *
 * Selector rule: a rule that styles the workspace root must not be written as a
 * descendant of `.lw-suite`, because the root carries `.lw-suite` on the same node.
 * Root rules use a compound selector such as `.lw-suite.lw-workspace`.
 */
export const SUITE_STYLES = String.raw`
.lw-suite{--lw-bg:var(--lumiverse-bg,#1c1826);--lw-fill:var(--lumiverse-fill-subtle,rgba(255,255,255,.04));--lw-fill-hover:var(--lumiverse-fill-hover,rgba(255,255,255,.07));--lw-border:var(--lumiverse-border,rgba(147,112,219,.18));--lw-text:var(--lumiverse-text,rgba(255,255,255,.9));--lw-muted:var(--lumiverse-text-muted,rgba(255,255,255,.65));--lw-primary:var(--lumiverse-primary,#9370db);--lw-primary-contrast:var(--lumiverse-primary-contrast,#fff);--lw-warn:#ffd27a;--lw-error:#ff9d9d;--lw-success:#9be3b3;box-sizing:border-box;min-width:0;min-height:0;color:var(--lw-text);font-family:inherit;font-size:calc(12px * var(--lumiverse-font-scale,1));line-height:1.4}
.lw-suite *,.lw-suite *::before,.lw-suite *::after{box-sizing:border-box}
.lw-suite [hidden]{display:none!important}
.lw-suite button,.lw-suite input,.lw-suite select,.lw-suite textarea{font:inherit;color:inherit}
.lw-suite input[type=text],.lw-suite input[type=search],.lw-suite input[type=number],.lw-suite select{min-height:30px;padding:4px 8px;border:1px solid var(--lw-border);border-radius:7px;background:var(--lw-bg);min-width:0;max-width:100%;outline:none}
.lw-suite textarea{width:100%;min-height:60px;padding:6px 10px;border:1px solid var(--lw-border);border-radius:6px;background:var(--lw-bg);resize:vertical;outline:none;font-family:inherit}
.lw-suite input:focus,.lw-suite select:focus,.lw-suite textarea:focus{border-color:var(--lw-primary)}
.lw-suite input[type=checkbox]{accent-color:var(--lw-primary);margin:0;flex:0 0 auto}
.lw-suite input[type=checkbox]:focus-visible,.lw-suite button:focus-visible{outline:2px solid var(--lw-primary);outline-offset:1px}
.lw-suite .lw-button{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:30px;padding:5px 10px;border:1px solid var(--lw-border);border-radius:7px;background:var(--lw-fill);cursor:pointer;white-space:nowrap}
.lw-suite .lw-button:hover:not(:disabled){border-color:var(--lw-primary);color:var(--lw-primary)}
.lw-suite .lw-button:disabled{opacity:.45;cursor:default}
.lw-suite .lw-primary{background:var(--lw-primary);border-color:transparent;color:var(--lw-primary-contrast)}
.lw-suite .lw-primary:hover:not(:disabled){color:var(--lw-primary-contrast);filter:brightness(1.08)}
.lw-suite .lw-danger{color:#ff8a8a}
.lw-suite .lw-icon{padding:4px 10px}
.lw-suite .lw-link{background:none;border:0;padding:0;cursor:pointer;text-align:left;color:var(--lw-text);font-weight:500;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lw-suite .lw-link:hover{color:var(--lw-primary);text-decoration:underline;text-underline-offset:2px}
.lw-suite .lw-switch{min-height:22px;border:1px solid var(--lw-border);border-radius:999px;background:var(--lw-fill);padding:1px 8px;cursor:pointer;font-size:calc(11px * var(--lumiverse-font-scale,1));color:var(--lw-muted)}
.lw-suite .lw-switch.is-on{color:var(--lw-text);border-color:var(--lw-primary)}
.lw-suite .lw-switch:disabled{opacity:.5}

/* Workspace shell: the half and full-screen workspaces share one root node. */
.lw-suite.lw-workspace{position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;background:var(--lw-bg);border-left:1px solid var(--lw-border);isolation:isolate}
.lw-suite.lw-workspace[data-lumiverse-lorebook-mode=enhanced]{position:fixed;inset:0;z-index:10006;width:calc(100vw / var(--lumiverse-ui-scale,1));height:var(--app-scaled-viewport-height,calc(100dvh / var(--lumiverse-ui-scale,1)));max-height:none;border:0;border-radius:0}
.lw-suite .lw-workspace-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 12px;flex:0 0 auto;min-height:52px;padding:8px 12px;border-bottom:1px solid var(--lw-border)}
.lw-suite .lw-workspace-title{font-size:calc(14px * var(--lumiverse-font-scale,1));font-weight:600;min-width:0}
.lw-suite .lw-workspace-actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.lw-suite .lw-workspace-body{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);flex:1 1 auto;min-width:0;min-height:0}

/* Panes. The table and editor boxes are the grid items in both the workspace and the in-page layout. */
.lw-suite .lw-pane{display:flex;flex-direction:column;min-width:0;min-height:0;overflow:hidden}
.lw-suite .lw-pane-table{padding:8px 10px 10px}
.lw-suite .lw-pane-editor{overflow:auto;border-left:1px solid var(--lw-border)}

/* In-page layout: table and editor side by side in the lorebook mount point. */
.lw-suite.lw-inpage{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:0;height:min(72vh,720px);min-width:0;min-height:0;overflow:hidden;border:1px solid var(--lw-border);border-radius:8px;background:var(--lw-bg)}
.lw-suite.lw-inpage>.lw-pane-table{padding:8px 10px 10px}

/* Table pane */
.lw-suite.lw-table{display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;height:100%}
.lw-suite .lw-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;min-width:0}
.lw-suite .lw-toolbar .lw-search{flex:1 1 160px;min-width:140px}
.lw-suite .lw-field-inline{display:flex;align-items:center;gap:6px;flex:0 1 170px;min-width:0}
.lw-suite .lw-field-inline select{width:100%}
.lw-suite .lw-bulk{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 8px;margin-bottom:8px;border:1px dashed var(--lw-border);border-radius:8px;background:var(--lw-fill)}
.lw-suite .lw-bulk-count{font-weight:600;margin-right:4px;white-space:nowrap}
.lw-suite .lw-number{width:84px}
.lw-suite .lw-status{color:var(--lw-muted);padding:2px 2px 4px}
.lw-suite .lw-status:empty,.lw-suite .lw-notice:empty{display:none}
.lw-suite .lw-notice{padding:2px 2px 4px;font-size:calc(11.5px * var(--lumiverse-font-scale,1))}
.lw-suite .lw-notice[data-tone=error]{color:var(--lw-error)}
.lw-suite .lw-notice[data-tone=success]{color:var(--lw-success)}
.lw-suite .lw-tablewrap{flex:1 1 auto;min-height:0;overflow:auto;border:1px solid var(--lw-border);border-radius:8px;background:var(--lw-bg)}
.lw-suite table.lw-entries{width:100%;min-width:720px;border-collapse:separate;border-spacing:0;table-layout:fixed}
.lw-suite .lw-entries th,.lw-suite .lw-entries td{padding:6px 8px;border-bottom:1px solid var(--lw-border);text-align:left;vertical-align:middle;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lw-suite .lw-entries thead th{position:sticky;top:0;z-index:1;background:var(--lw-bg);font-size:calc(10.5px * var(--lumiverse-font-scale,1));font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--lw-muted)}
.lw-suite .lw-entries tbody tr:hover td{background:var(--lw-fill-hover)}
.lw-suite .lw-entries tr.is-selected td{background:var(--lumiverse-primary-015,rgba(147,112,219,.14))}
.lw-suite .lw-entries tr.is-selected td:first-child{box-shadow:inset 3px 0 0 var(--lw-primary)}
.lw-suite .lw-entries tr.is-disabled td.lw-col-title,.lw-suite .lw-entries tr.is-disabled td.lw-col-keys{opacity:.6}
.lw-suite .lw-entries .lw-col-check{width:30px;padding-left:9px;padding-right:4px}
.lw-suite .lw-entries .lw-col-state{width:50px}
.lw-suite .lw-entries .lw-col-title{width:auto}
.lw-suite .lw-entries .lw-col-keys{width:24%}
.lw-suite .lw-entries .lw-col-type{width:84px}
.lw-suite .lw-entries .lw-col-num{width:58px;text-align:right;font-variant-numeric:tabular-nums}
.lw-suite .lw-entries .lw-col-tokens{width:66px}
.lw-suite .lw-type-constant{color:var(--lw-success)}
.lw-suite .lw-type-vector{color:#9ec5ff}
.lw-suite .lw-placeholder,.lw-suite .lw-hint{color:var(--lw-muted);font-size:calc(11.5px * var(--lumiverse-font-scale,1));margin:4px 0}
.lw-suite .lw-placeholder{padding:12px 2px}

/* Editor pane */
.lw-suite.lw-editor{display:flex;flex-direction:column;min-width:0;padding:10px 12px 12px;flex:0 0 auto;width:100%}
.lw-suite .lw-form{display:flex;flex-direction:column;gap:10px;min-width:0}
.lw-suite .lw-editor-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 10px;min-width:0}
.lw-suite .lw-editor-title{margin:0;font-size:calc(15px * var(--lumiverse-font-scale,1));font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lw-suite .lw-editor-meta{display:flex;flex-wrap:wrap;gap:10px;color:var(--lw-muted);font-size:calc(11px * var(--lumiverse-font-scale,1))}
.lw-suite .lw-dirty{color:var(--lw-warn)}
.lw-suite .lw-section{min-width:0;padding:6px 10px;border:1px solid var(--lw-border);border-radius:8px;background:var(--lw-fill)}
.lw-suite .lw-section>summary{cursor:pointer;padding:3px 0;font-size:calc(11.5px * var(--lumiverse-font-scale,1));font-weight:600;color:var(--lw-muted)}
.lw-suite .lw-section-body{display:flex;flex-direction:column;gap:8px;padding:6px 0 4px}
.lw-suite .lw-field{display:flex;flex-direction:column;gap:3px;min-width:0}
.lw-suite .lw-field-label{font-size:calc(11px * var(--lumiverse-font-scale,1));font-weight:500;color:var(--lw-muted)}
.lw-suite .lw-field[data-dirty=true] .lw-field-label::after,.lw-suite .lw-check[data-dirty=true] span::after{content:" *";color:var(--lw-warn)}
.lw-suite .lw-check{display:flex;align-items:center;gap:6px;min-width:0;font-size:calc(12px * var(--lumiverse-font-scale,1))}
.lw-suite .lw-check span{min-width:0;overflow-wrap:anywhere}
.lw-suite .lw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}
.lw-suite .lw-grid>.lw-field{min-width:0}
.lw-suite .lw-content{min-height:140px;font-family:inherit}
.lw-suite .lw-token-note{white-space:nowrap}
.lw-suite .lw-tokens{font-variant-numeric:tabular-nums}
.lw-suite .lw-editor-foot{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;padding-top:4px}

@media (max-width:720px){
  .lw-suite.lw-workspace[data-lumiverse-lorebook-mode=enhanced]{inset:0;border-radius:0}
  .lw-suite .lw-workspace-body,.lw-suite.lw-inpage{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) minmax(0,1fr)}
  .lw-suite .lw-pane-editor{border-left:0;border-top:1px solid var(--lw-border)}
  .lw-suite.lw-inpage{height:min(88vh,900px)}
}
`
