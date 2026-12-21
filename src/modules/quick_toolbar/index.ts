import type { SuiteModule } from '../../suite'
import { createProductivityHostSurfaceModule } from '../../shared/productivity-host-surface'
import { createQuickToolbarRendererSwitch } from './renderer-switch'
import { createQuickToolbarSuiteModule } from './suite-module'
import { QUICK_TOOLBAR_SETTINGS_KEY, normalizeQuickToolbarSettings } from './settings-model'

/** The core-owned path: mounts the host surface `quick_toolbar.workspace`. Used when the renderer is 'core'. */
export function createQuickToolbarCoreModule(): SuiteModule {
  return createProductivityHostSurfaceModule({
    id: 'quick_toolbar',
    surfaceId: 'quick_toolbar.workspace',
    settingsKey: QUICK_TOOLBAR_SETTINGS_KEY,
    coreSettingsKey: 'quickToolbarSettings',
    normalize: normalizeQuickToolbarSettings,
    enabled: settings => settings.enabled,
    mountPoint: settings => settings.variant === 'v2' ? 'chat_top_dock' : 'chat_surface_side',
    shouldMountSurface: (settings, coreSettings) => {
      const core = coreSettings && typeof coreSettings === 'object'
        ? coreSettings as { quickToolbarPlacement?: unknown }
        : undefined
      if (settings.variant === 'v2' && core?.quickToolbarPlacement === 'chat_top_dock') return false
      return true
    },
  })
}

/**
 * Default quick toolbar module. The Suite renderer owns the toolbar unless the
 * private `quick_toolbar:renderer` setting is 'core'; a Suite runtime failure
 * falls back to the core path with exactly one renderer active.
 */
export function createQuickToolbarModule(_context?: unknown): SuiteModule {
  return createQuickToolbarRendererSwitch({
    core: createQuickToolbarCoreModule(),
    createSuite: onFatal => createQuickToolbarSuiteModule({ onFatal }),
  })
}
