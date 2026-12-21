import { CONNECTIONS_PICKER_RENDERER_KEY } from '../connections_picker/suite-state'
import { HOMEPAGE_LIBRARY_RENDERER_KEY } from '../homepage_library/types'
import { LORE_INDICATOR_RENDERER_KEY } from '../lore_indicator/settings-model'
import { LOREBOOK_WORKSPACE_RENDERER_SETTINGS_KEY } from '../lorebook_workspace/types'
import { PORTRAIT_DOCK_RENDERER_KEY } from '../portrait_dock/settings-model'
import { QUICK_TOOLBAR_RENDERER_SETTINGS_KEY } from '../quick_toolbar/renderer-mode'

/** `suite` draws with the Suite-owned renderer; `core` keeps Lumiverse's built-in surface. */
export type RendererChoice = 'suite' | 'core'

/**
 * Absent or unknown values mean the row's default, matching the owning module's own
 * normalizer. Only the lore indicator defaults to the Suite; every other module stays
 * on core until its Suite renderer reaches parity.
 */
export function normalizeRendererChoice(value: unknown, fallback: RendererChoice = 'core'): RendererChoice {
  return value === 'suite' || value === 'core' ? value : fallback
}

export interface RendererRow {
  /** Stable row id used by the view to address its control. */
  readonly rowId: string
  readonly label: string
  /** Private settings key that the owning module already reads and watches. */
  readonly key: string
  /** What the module renders when the setting is unset. */
  readonly defaultChoice: RendererChoice
}

export const RENDERER_ROWS: readonly RendererRow[] = [
  { rowId: 'lore_indicator', label: 'Lore indicator', key: LORE_INDICATOR_RENDERER_KEY, defaultChoice: 'suite' },
  { rowId: 'quick_toolbar', label: 'Quick toolbar', key: QUICK_TOOLBAR_RENDERER_SETTINGS_KEY, defaultChoice: 'core' },
  { rowId: 'connections_picker', label: 'Connections picker', key: CONNECTIONS_PICKER_RENDERER_KEY, defaultChoice: 'core' },
  { rowId: 'portrait_dock', label: 'Portrait dock', key: PORTRAIT_DOCK_RENDERER_KEY, defaultChoice: 'core' },
  { rowId: 'lorebook_workspace', label: 'Lorebook workspace', key: LOREBOOK_WORKSPACE_RENDERER_SETTINGS_KEY, defaultChoice: 'core' },
  { rowId: 'homepage_library', label: 'Homepage library', key: HOMEPAGE_LIBRARY_RENDERER_KEY, defaultChoice: 'core' },
]

export const RENDERER_CHOICE_LABELS: Readonly<Record<RendererChoice, string>> = {
  suite: 'Suite',
  core: 'Core',
}
