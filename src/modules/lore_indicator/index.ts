import type { SuiteModule, SuiteModuleContext } from '../../suite'
import { createProductivityHostSurfaceModule } from '../../shared/productivity-host-surface'
import {
  LORE_INDICATOR_RENDERER_KEY,
  LORE_INDICATOR_SETTINGS_KEY,
  normalizeLoreIndicatorRenderer,
  normalizeLoreIndicatorSettings,
  type LoreIndicatorRenderer,
} from './settings-model'
import { createLoreSuiteRenderer } from './suite-renderer'

type ActiveRenderer = { readonly renderer: LoreIndicatorRenderer; readonly module: SuiteModule }

function createCoreSurfaceModule(): SuiteModule {
  return createProductivityHostSurfaceModule({
    id: 'lore_indicator',
    surfaceId: 'activated_lore.indicator',
    settingsKey: LORE_INDICATOR_SETTINGS_KEY,
    coreSettingsKey: 'loreIndicatorSettings',
    normalize: normalizeLoreIndicatorSettings,
    enabled: settings => settings.enabled,
    mountPoint: () => 'chat_bottom_dock',
    panel: {
      surfaceId: 'activated_lore.panel',
      mountPoint: () => 'chat_bottom_dock',
    },
  })
}

/**
 * Lore indicator module with a renderer switch. The Suite renders by default; the
 * `lore_indicator:renderer` setting can select core's own surface instead. Exactly
 * one renderer is active. A Suite renderer that fails to start, or fails later, is
 * replaced by the core surface with a console warning.
 */
export function createLoreIndicatorModule(_context?: unknown): SuiteModule {
  const core = createCoreSurfaceModule()
  let context: SuiteModuleContext | undefined
  let active: ActiveRenderer | undefined
  let stopRendererWatch: (() => void) | undefined
  let generation = 0

  const startCore = async (ctx: SuiteModuleContext): Promise<ActiveRenderer> => {
    await core.start(ctx)
    return { renderer: 'core', module: core }
  }

  const startSuite = async (ctx: SuiteModuleContext): Promise<ActiveRenderer> => {
    const suite: SuiteModule = createLoreSuiteRenderer({
      onFatal: error => {
        if (active?.module !== suite) return
        console.warn('[lore_indicator] Suite renderer failed; falling back to the core surface.', error)
        void switchTo('core')
      },
    })
    try {
      await suite.start(ctx)
      return { renderer: 'suite', module: suite }
    } catch (error) {
      console.warn('[lore_indicator] Suite renderer failed to start; falling back to the core surface.', error)
      try {
        await suite.stop()
      } catch {
        // A partially started renderer has already released what it acquired.
      }
      return startCore(ctx)
    }
  }

  const switchTo = async (renderer: LoreIndicatorRenderer): Promise<void> => {
    const ctx = context
    if (!ctx) return
    const token = ++generation
    if (active?.renderer === renderer) return
    const previous = active
    active = undefined
    if (previous) {
      try {
        await previous.module.stop()
      } catch (error) {
        console.warn('[lore_indicator] Previous renderer did not stop cleanly.', error)
      }
    }
    if (token !== generation || !context) return
    const next = renderer === 'core' ? await startCore(ctx) : await startSuite(ctx)
    if (token !== generation || !context) {
      await next.module.stop()
      return
    }
    active = next
  }

  return {
    id: 'lore_indicator',
    async start(moduleContext?: SuiteModuleContext) {
      if (context || !moduleContext) return
      context = moduleContext
      const settings = moduleContext.settings
      const saved = await settings?.get<unknown>(LORE_INDICATOR_RENDERER_KEY)
      stopRendererWatch = settings?.watch<unknown>(LORE_INDICATOR_RENDERER_KEY, value => {
        // Ignore values that are not a renderer id, such as unrelated settings rows on hosts that share one listener.
        if (value !== 'suite' && value !== 'core') return
        void switchTo(normalizeLoreIndicatorRenderer(value))
      })
      await switchTo(normalizeLoreIndicatorRenderer(saved))
    },
    async stop() {
      context = undefined
      generation += 1
      stopRendererWatch?.()
      stopRendererWatch = undefined
      const current = active
      active = undefined
      if (current) await current.module.stop()
    },
  }
}
