import type { SuiteModule, SuiteModuleContext } from '../../suite'
import {
  DEFAULT_QUICK_TOOLBAR_RENDERER,
  normalizeQuickToolbarRenderer,
  QUICK_TOOLBAR_LOG_PREFIX,
  QUICK_TOOLBAR_RENDERER_SETTINGS_KEY,
  type QuickToolbarRendererMode,
} from './renderer-mode'

export interface QuickToolbarRendererSwitchOptions {
  /** The core host-surface path. It is started only when the renderer is 'core' or the Suite has fallen back. */
  readonly core: SuiteModule
  /** Builds the Suite renderer; it reports runtime failures through `onFatal`. */
  readonly createSuite: (onFatal: (error: unknown) => void) => SuiteModule
  readonly warn?: (message: string, error: unknown) => void
}

type ActiveRenderer = 'none' | 'core' | 'suite'

/**
 * Keeps exactly one quick-toolbar renderer alive. Transitions run through a
 * serial queue, so the outgoing renderer always stops before the incoming one
 * starts. A Suite failure, at start or later, falls back to core and sticks
 * until the renderer setting changes or the module restarts.
 */
export function createQuickToolbarRendererSwitch(options: QuickToolbarRendererSwitchOptions): SuiteModule {
  const warn = options.warn ?? ((message: string, error: unknown) => console.warn(`${QUICK_TOOLBAR_LOG_PREFIX} ${message}`, error))

  let running = false
  let context: SuiteModuleContext | undefined
  let mode: QuickToolbarRendererMode = DEFAULT_QUICK_TOOLBAR_RENDERER
  let fallback = false
  let active: ActiveRenderer = 'none'
  let queue: Promise<void> = Promise.resolve()
  let stopWatch: (() => void) | undefined

  const suite = options.createSuite(error => {
    enqueue(async () => {
      if (active !== 'suite') {
        warn('Quick toolbar Suite renderer failed while it was not the active renderer.', error)
        return
      }
      warn('Quick toolbar Suite renderer failed; falling back to the core toolbar.', error)
      fallback = true
      await stopActive()
      await startRenderer('core')
    }).catch(transitionError => warn('Quick toolbar core fallback failed.', transitionError))
  })

  /** Serial transitions. The returned promise rejects with the task's error; the queue itself never rejects. */
  const enqueue = (task: () => Promise<void>): Promise<void> => {
    const next = queue.then(() => (running ? task() : undefined))
    queue = next.then(() => undefined, () => undefined)
    return next
  }

  const stopActive = async () => {
    const current = active
    active = 'none'
    try {
      if (current === 'suite') await suite.stop()
      else if (current === 'core') await options.core.stop()
    } catch (error) {
      warn('Quick toolbar renderer did not stop cleanly.', error)
    }
  }

  const startRenderer = async (target: 'core' | 'suite') => {
    if (!context) return
    if (target === 'suite') {
      try {
        await suite.start(context)
        active = 'suite'
        return
      } catch (error) {
        warn('Quick toolbar Suite renderer failed to start; falling back to the core toolbar.', error)
        fallback = true
        try {
          await suite.stop()
        } catch {
          // The Suite already reported its own failure; cleanup is best effort.
        }
      }
    }
    await options.core.start(context)
    active = 'core'
  }

  const reconcile = async () => {
    const target: 'core' | 'suite' = fallback ? 'core' : mode === 'core' ? 'core' : 'suite'
    if (active === target) return
    await stopActive()
    await startRenderer(target)
  }

  return {
    id: 'quick_toolbar',
    async start(moduleContext?: SuiteModuleContext) {
      if (running) return
      context = moduleContext
      running = true
      try {
        const saved = await moduleContext?.settings?.get<unknown>(QUICK_TOOLBAR_RENDERER_SETTINGS_KEY)
        mode = normalizeQuickToolbarRenderer(saved)
      } catch (error) {
        warn('Quick toolbar renderer setting could not be read; using the core toolbar.', error)
        mode = DEFAULT_QUICK_TOOLBAR_RENDERER
      }
      try {
        stopWatch = moduleContext?.settings?.watch<unknown>(QUICK_TOOLBAR_RENDERER_SETTINGS_KEY, value => {
          const next = normalizeQuickToolbarRenderer(value)
          if (next === mode) return
          mode = next
          // An explicit choice clears a sticky fallback so the user can retry the Suite.
          fallback = false
          enqueue(reconcile).catch(error => warn('Quick toolbar renderer switch failed.', error))
        })
      } catch (error) {
        warn('Quick toolbar renderer setting cannot be watched; changes apply after a reload.', error)
        stopWatch = undefined
      }
      try {
        await enqueue(reconcile)
      } catch (error) {
        // The chosen renderer could not start and there is nothing left to fall back to.
        running = false
        stopWatch?.()
        stopWatch = undefined
        await stopActive()
        context = undefined
        throw error
      }
    },
    async stop() {
      if (!running) return
      running = false
      stopWatch?.()
      stopWatch = undefined
      await queue.catch(() => undefined)
      await stopActive()
      fallback = false
      context = undefined
    },
  }
}
