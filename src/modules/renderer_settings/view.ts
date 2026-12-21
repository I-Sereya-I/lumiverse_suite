import { RENDERER_CHOICE_LABELS, type RendererChoice } from './model'

export interface RendererSettingsRowState {
  readonly rowId: string
  readonly label: string
  readonly choice: RendererChoice
}

export interface RendererSettingsState {
  readonly rows: readonly RendererSettingsRowState[]
  /** Shown when a save was rejected by the host; cleared by the next successful update. */
  readonly error?: string
}

export interface RendererSettingsCallbacks {
  onChoose(rowId: string, choice: RendererChoice): void
}

export interface RendererSettingsView {
  update(state: RendererSettingsState): void
  destroy(): void
}

const CHOICES: readonly RendererChoice[] = ['suite', 'core']
let viewSequence = 0
const HINT = "Core uses Lumiverse's built-in version as a fallback"

const VIEW_CSS = `
[data-renderer-settings] {
  color: var(--lumiverse-suite-text, var(--lumiverse-text, #eeeaf5));
  font-family: var(--lumiverse-suite-font-family, var(--lumiverse-font-family, sans-serif));
  font-size: 14px; line-height: 1.5; max-width: 760px; margin-inline: auto;
  padding: clamp(12px, 3vw, 24px); display: grid; gap: 16px;
  --rs-muted: var(--lumiverse-suite-text-muted, var(--lumiverse-text-muted, #b9b2c7));
  --rs-border: var(--lumiverse-suite-border, var(--lumiverse-border, #494052));
  --rs-accent: var(--lumiverse-suite-accent, var(--lumiverse-primary, #9370db));
}
[data-renderer-settings] *, [data-renderer-settings] *::before { box-sizing: border-box; }
[data-renderer-settings] [hidden] { display: none !important; }
[data-renderer-settings] h2 { font: inherit; font-size: 22px; line-height: 1.25; font-weight: 650; letter-spacing: -.025em; margin: 0; }
[data-renderer-settings] p { margin: 0; }
[data-renderer-settings] .rs-hint { color: var(--rs-muted); font-size: 13px; }
[data-renderer-settings] ul { list-style: none; padding: 0; margin: 0; border: 1px solid var(--rs-border); border-radius: var(--lumiverse-suite-radius, 8px); overflow: hidden; }
[data-renderer-settings] li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 12px; background: var(--lumiverse-suite-surface, var(--lumiverse-bg, #1c1826)); }
[data-renderer-settings] li + li { border-top: 1px solid var(--rs-border); }
[data-renderer-settings] .rs-label { font-weight: 600; min-width: 0; overflow-wrap: anywhere; }
[data-renderer-settings] .rs-segmented { display: inline-flex; border: 1px solid var(--rs-border); border-radius: var(--lumiverse-suite-radius, 8px); overflow: hidden; }
[data-renderer-settings] .rs-segment {
  appearance: none; font: inherit; font-weight: 600; color: inherit; cursor: pointer;
  min-height: 34px; min-width: 76px; padding: 6px 14px; border: 0; border-radius: 0;
  background: var(--lumiverse-suite-surface-elevated, var(--lumiverse-bg-elevated, #231e30));
}
[data-renderer-settings] .rs-segment + .rs-segment { border-inline-start: 1px solid var(--rs-border); }
[data-renderer-settings] .rs-segment:not([aria-pressed="true"]):hover { background: var(--lumiverse-suite-surface-hover, var(--lumiverse-bg-hover, #2d283a)); }
[data-renderer-settings] .rs-segment[aria-pressed="true"] { background: var(--rs-accent); color: var(--lumiverse-text-on-primary, #fff); }
[data-renderer-settings] :is(button):focus-visible { outline: 2px solid var(--rs-accent); outline-offset: 2px; }
[data-renderer-settings] .rs-feedback { color: var(--lumiverse-danger, #f6a6ae); font-size: 13px; }
[data-renderer-settings] .rs-feedback:empty { display: none; }
@media (max-width: 420px) {
  [data-renderer-settings] .rs-segmented { width: 100%; }
  [data-renderer-settings] .rs-segment { flex: 1 1 0; }
}
@media (prefers-reduced-motion: reduce) { [data-renderer-settings] .rs-segment { transition: none; } }
`

/**
 * Renders the Suite-owned "Renderers" section into a settings tab root. The view
 * holds no settings state: every choice is reported through `callbacks`, and the
 * owner decides what to persist and when to call `update`.
 */
export function renderRendererSettings(root: HTMLElement, callbacks: RendererSettingsCallbacks): RendererSettingsView {
  const doc = root.ownerDocument
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
    const element = doc.createElement(tag)
    if (className) element.className = className
    if (text !== undefined) element.textContent = text
    return element
  }

  const prefix = `rs-${++viewSequence}`
  const surface = make('section')
  surface.setAttribute('data-renderer-settings', '')
  surface.setAttribute('aria-labelledby', `${prefix}-title`)

  const style = make('style')
  style.textContent = VIEW_CSS
  const title = make('h2', undefined, 'Renderers')
  title.id = `${prefix}-title`
  const hint = make('p', 'rs-hint', HINT)
  const list = make('ul')
  list.setAttribute('aria-label', 'Renderer per module')
  const feedback = make('p', 'rs-feedback')
  feedback.setAttribute('role', 'status')
  surface.append(style, title, hint, list, feedback)
  root.append(surface)

  const rowElements = new Map<string, { readonly item: HTMLLIElement; readonly buttons: Map<RendererChoice, HTMLButtonElement> }>()
  let destroyed = false

  const buildRow = (rowId: string, label: string): { readonly item: HTMLLIElement; readonly buttons: Map<RendererChoice, HTMLButtonElement> } => {
    const item = make('li')
    item.dataset.rendererRow = rowId
    const name = make('span', 'rs-label', label)
    const group = make('div', 'rs-segmented')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', `${label} renderer`)
    const buttons = new Map<RendererChoice, HTMLButtonElement>()
    for (const choice of CHOICES) {
      const button = make('button', 'rs-segment', RENDERER_CHOICE_LABELS[choice])
      button.type = 'button'
      button.dataset.rendererChoice = choice
      button.setAttribute('aria-pressed', 'false')
      button.addEventListener('click', () => {
        if (destroyed) return
        callbacks.onChoose(rowId, choice)
      })
      group.append(button)
      buttons.set(choice, button)
    }
    item.append(name, group)
    list.append(item)
    return { item, buttons }
  }

  return {
    update(state) {
      if (destroyed) return
      for (const row of state.rows) {
        let element = rowElements.get(row.rowId)
        if (!element) {
          element = buildRow(row.rowId, row.label)
          rowElements.set(row.rowId, element)
        }
        for (const [choice, button] of element.buttons) {
          button.setAttribute('aria-pressed', String(choice === row.choice))
        }
      }
      feedback.textContent = state.error ?? ''
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      rowElements.clear()
      surface.remove()
    },
  }
}
