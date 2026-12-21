import type { SuiteModule, SuiteModuleContext } from '../../suite'
import { createProductivityHostSurfaceModule } from '../../shared/productivity-host-surface'
import {
  PORTRAIT_DOCK_RENDERER_KEY,
  PORTRAIT_DOCK_SETTINGS_KEY,
  normalizePortraitDockRenderer,
  normalizePortraitDockSettings,
  type PortraitDockRenderer,
} from './settings-model'
import { startPortraitSuiteRenderer, type PortraitSuiteRenderer } from './suite-renderer'

const FALLBACK_WARNING = '[Lumiverse Suite] portrait_dock suite renderer failed; falling back to the core host surface.'

function createCoreEngine(): SuiteModule {
  return createProductivityHostSurfaceModule({
    id: 'portrait_dock',
    surfaceId: 'portrait_dock.workspace',
    settingsKey: PORTRAIT_DOCK_SETTINGS_KEY,
    coreSettingsKey: 'portraitDockSettings',
    normalize: normalizePortraitDockSettings,
    enabled: settings => settings.enabled,
    mountPoint: () => 'chat_surface_side',
  })
}

export interface PortraitDockModuleOptions {
  /** Window used for viewport and preview listeners; defaults to the global window. */
  readonly view?: Window
}

/**
 * Exactly one portrait renderer runs at a time. The Suite renderer is the
 * default; `portrait_dock:renderer = 'core'` selects the core host surface.
 * A Suite renderer that fails to start, or fails later, falls back to core.
 */
export function createPortraitDockModule(options: PortraitDockModuleOptions = {}): SuiteModule {
  const core = createCoreEngine()
  let running = false
  let context: SuiteModuleContext | undefined
  let active: PortraitDockRenderer | undefined
  let suite: PortraitSuiteRenderer | undefined
  let stopRendererWatch: (() => void) | undefined
  let queue: Promise<void> = Promise.resolve()

  /** Serialises engine transitions so a renderer switch never overlaps a start or stop. */
  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const next = queue.then(task, task)
    queue = next.catch(() => undefined)
    return next
  }

  const stopSuite = (): void => {
    const instance = suite
    suite = undefined
    instance?.stop()
  }

  const stopCurrent = async (): Promise<void> => {
    stopSuite()
    await core.stop()
    active = undefined
  }

  const startCore = async (): Promise<void> => {
    if (!context) return
    await core.start(context)
    active = 'core'
  }

  const activate = async (renderer: PortraitDockRenderer): Promise<void> => {
    if (!running || !context) return
    if (renderer === 'core') {
      await startCore()
      return
    }
    try {
      suite = await startPortraitSuiteRenderer({ context, onFailure: handleSuiteFailure, view: options.view })
      active = 'suite'
    } catch (error) {
      suite = undefined
      console.warn(FALLBACK_WARNING, error)
      await startCore()
    }
  }

  const switchTo = async (renderer: PortraitDockRenderer): Promise<void> => {
    if (!running || active === renderer) return
    await stopCurrent()
    await activate(renderer)
  }

  function handleSuiteFailure(error: unknown): void {
    if (!running || active !== 'suite') return
    void enqueue(async () => {
      if (!running || active !== 'suite') return
      stopSuite()
      active = undefined
      console.warn(FALLBACK_WARNING, error)
      await startCore()
    }).catch(fallbackError => {
      console.error('[Lumiverse Suite] portrait_dock core fallback failed.', fallbackError)
    })
  }

  const readRenderer = async (context: SuiteModuleContext): Promise<PortraitDockRenderer> => {
    try {
      return normalizePortraitDockRenderer(await context.settings?.get<unknown>(PORTRAIT_DOCK_RENDERER_KEY))
    } catch {
      return 'core'
    }
  }

  return {
    id: 'portrait_dock',

    async start(moduleContext?: SuiteModuleContext) {
      if (running || !moduleContext) return
      const settingsApi = moduleContext.settings
      if (!settingsApi) throw new Error('SETTINGS_API_UNAVAILABLE')
      context = moduleContext
      running = true
      try {
        const renderer = await readRenderer(moduleContext)
        stopRendererWatch = settingsApi.watch<unknown>(PORTRAIT_DOCK_RENDERER_KEY, value => {
          if (!running) return
          const next = normalizePortraitDockRenderer(value)
          void enqueue(() => switchTo(next)).catch(error => {
            console.error('[Lumiverse Suite] portrait_dock renderer switch failed.', error)
          })
        })
        await enqueue(() => activate(renderer))
      } catch (error) {
        running = false
        stopRendererWatch?.()
        stopRendererWatch = undefined
        await enqueue(stopCurrent)
        context = undefined
        throw error
      }
    },

    async stop() {
      if (!running) return
      running = false
      stopRendererWatch?.()
      stopRendererWatch = undefined
      await enqueue(stopCurrent)
      context = undefined
    },
  }
}
