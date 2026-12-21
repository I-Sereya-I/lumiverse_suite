import { normalizeRendererChoice, RENDERER_ROWS, type RendererChoice } from './model'
import { renderRendererSettings, type RendererSettingsRowState, type RendererSettingsView } from './view'

export const RENDERER_SETTINGS_TAB = Object.freeze({
  id: 'suite-renderers',
  title: 'Suite Renderers',
})

/** Settings-store surface used here; the host's `ctx.settings` satisfies it as-is. */
export interface RendererSettingsStore {
  get<T>(key: string): Promise<T | undefined>
  set<T>(key: string, value: T): Promise<void>
  watch<T>(key: string, listener: (value: T | undefined) => void): () => void
}

/** Settings-tab handle; the host's `SpindleSettingsTabHandle` satisfies it as-is. */
export interface RendererSettingsTab {
  readonly root: HTMLElement
  destroy(): void
}

/** Structural host view. The frontend context passes through without casts. */
export interface RendererSettingsHost {
  readonly settings?: RendererSettingsStore
  readonly ui?: {
    registerSettingsTab?(options: { readonly id: string; readonly title?: string }): RendererSettingsTab
  }
}

export interface RendererSettingsLifecycle {
  stop(): void
}

const NOOP_LIFECYCLE: RendererSettingsLifecycle = Object.freeze({ stop() {} })

function runQuietly(dispose: () => void): void {
  try {
    dispose()
  } catch {
    // Host unsubscribe and tab teardown are idempotent in practice; cleanup must keep going.
  }
}

/**
 * Registers the Suite-owned "Suite Renderers" settings tab. It shows one Suite/Core
 * switch per module and reads and writes each module's own `<module>:renderer`
 * setting, so the module's existing watcher applies the change. The tab is
 * Suite-rendered on purpose: core renders the content of the productivity tab.
 */
export function startRendererSettings(host: RendererSettingsHost): RendererSettingsLifecycle {
  const store = host.settings
  const ui = host.ui
  if (!store || typeof ui?.registerSettingsTab !== 'function') return NOOP_LIFECYCLE

  let stopped = false
  let tab: RendererSettingsTab | undefined
  let view: RendererSettingsView | undefined
  let feedbackError: string | undefined
  const choices = new Map<string, RendererChoice>()
  /** Keys the user changed in this session; a late initial read must not overwrite them. */
  const touched = new Set<string>()
  const unwatchers: Array<() => void> = []

  const rows = (): readonly RendererSettingsRowState[] => RENDERER_ROWS.map(row => ({
    rowId: row.rowId,
    label: row.label,
    choice: choices.get(row.key) ?? row.defaultChoice,
  }))
  const refresh = () => {
    if (stopped) return
    view?.update({ rows: rows(), error: feedbackError })
  }

  const choose = (rowId: string, next: RendererChoice) => {
    if (stopped) return
    const row = RENDERER_ROWS.find(candidate => candidate.rowId === rowId)
    if (!row) return
    const previous = choices.get(row.key) ?? row.defaultChoice
    if (previous === next) return
    touched.add(row.key)
    choices.set(row.key, next)
    feedbackError = undefined
    refresh()
    Promise.resolve()
      .then(() => store.set(row.key, next))
      .catch(() => {
        if (stopped) return
        choices.set(row.key, previous)
        feedbackError = 'That renderer could not be saved. Try again.'
        refresh()
      })
  }

  try {
    tab = ui.registerSettingsTab({ id: RENDERER_SETTINGS_TAB.id, title: RENDERER_SETTINGS_TAB.title })
    if (!tab?.root) {
      runQuietly(() => tab?.destroy())
      tab = undefined
      return NOOP_LIFECYCLE
    }
    view = renderRendererSettings(tab.root, { onChoose: choose })
  } catch {
    tab = undefined
    return NOOP_LIFECYCLE
  }

  for (const row of RENDERER_ROWS) {
    // Subscribe before the initial read so no change between the two is missed.
    try {
      unwatchers.push(store.watch<unknown>(row.key, value => {
        if (stopped) return
        choices.set(row.key, normalizeRendererChoice(value, row.defaultChoice))
        refresh()
      }))
    } catch {
      // A host without watch support still shows the stored value once it is read.
    }
    Promise.resolve()
      .then(() => store.get<unknown>(row.key))
      .then(value => {
        if (stopped || touched.has(row.key)) return
        choices.set(row.key, normalizeRendererChoice(value, row.defaultChoice))
        refresh()
      })
      .catch(() => {
        // An unreadable row keeps the Suite default and stays editable.
      })
  }
  refresh()

  return {
    stop() {
      if (stopped) return
      stopped = true
      for (const off of unwatchers.splice(0)) runQuietly(off)
      view?.destroy()
      view = undefined
      const current = tab
      tab = undefined
      if (current) runQuietly(() => current.destroy())
    },
  }
}
