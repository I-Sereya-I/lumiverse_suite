import { buildSettingPath } from '../../shared/settings'

/** Every warning this module logs starts with this prefix, so the console shows which renderer emitted it. */
export const QUICK_TOOLBAR_LOG_PREFIX = '[lumiverse_suite quick_toolbar]'

/** Private per-module setting that selects which renderer owns the quick toolbar. */
export const QUICK_TOOLBAR_RENDERER_SETTINGS_KEY = buildSettingPath('quick_toolbar', 'renderer')

export type QuickToolbarRendererMode = 'suite' | 'core'

export const DEFAULT_QUICK_TOOLBAR_RENDERER: QuickToolbarRendererMode = 'core'

/** Core is the default until the Suite renderer reaches parity; only an explicit `suite` opts in. */
export function normalizeQuickToolbarRenderer(value: unknown): QuickToolbarRendererMode {
  return value === 'suite' ? 'suite' : DEFAULT_QUICK_TOOLBAR_RENDERER
}
