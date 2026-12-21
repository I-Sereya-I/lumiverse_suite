import type { SuiteHostContext, SuiteModule, SuiteModuleContext } from '../../suite'
import { readExtensionInstallationId } from '../../shared/public-sdk'
import { normalizeLoreActivationPayload } from './activation-adapter'
import { createLoreHostAdapter, type LoreHostAdapter, type LoreOverlayRegistration } from './host-adapter'
import { clearLoreIndicatorNodes } from './mounts'
import type { LoreActivationStats, LoreActivationSummary } from './models'
import { LORE_INDICATOR_SETTINGS_KEY, normalizeLoreIndicatorSettings, type LoreIndicatorSettings } from './settings-model'
import { LORE_INDICATOR_CSS } from './styles'
import { readHostActivatedRows } from './host-shapes'
import { resolveUnknownTriggers } from './trigger-inference'
import { createLoreTriggerLookup, loadRecentChatMessages } from './trigger-source'
import { createLoreVariant, type LoreVariantController } from './variants'

const CORE_SETTINGS_KEY = 'loreIndicatorSettings'
const MOUNT_POINT = 'chat_bottom_dock'
/** Events after which cached lorebook data may be stale. */
const LOOKUP_INVALIDATING_EVENTS = ['GENERATION_STARTED', 'WORLD_BOOK_CHANGED', 'WORLD_BOOK_ENTRY_CHANGED'] as const
const EMPTY_STATS: LoreActivationStats = {
  estimatedTokens: 0,
  recursionPassesUsed: 0,
  totalActivated: 0,
  keywordActivated: 0,
  vectorActivated: 0,
}

export interface LoreSuiteRendererOptions {
  /** Called once when the renderer cannot continue; the owner switches to the core surface. */
  readonly onFatal: (error: unknown) => void
}

function activeChatId(host: SuiteHostContext): string | null {
  try {
    return host.getActiveChat().chatId ?? null
  } catch {
    return null
  }
}

function runQuietly(stop: (() => void) | undefined): void {
  try {
    stop?.()
  } catch {
    // Host handles are idempotent in practice; a failed unsubscribe must not block teardown.
  }
}

/**
 * The Suite-owned lore indicator. It renders the indicator and panel itself in the
 * chat bottom dock, infers triggers for rows core did not tag, and reads only the
 * host worldBooks and messages APIs.
 */
export function createLoreSuiteRenderer(options: LoreSuiteRendererOptions): SuiteModule {
  let running = false
  let settingsStore: SuiteModuleContext['settings']
  let hostContext: SuiteHostContext | undefined
  let styles: SuiteModuleContext['styles'] | undefined
  let host: LoreHostAdapter | undefined
  let mount: HTMLElement | undefined
  let extensionUuid: string | undefined
  let settings: LoreIndicatorSettings = normalizeLoreIndicatorSettings(undefined)
  let privateSettings: unknown
  let coreSettings: unknown
  let controller: LoreVariantController | undefined
  let controllerVariant: LoreIndicatorSettings['variant'] | undefined
  let overlay: LoreOverlayRegistration | undefined
  let entries: LoreActivationSummary[] = []
  let stats: LoreActivationStats = EMPTY_STATS
  let lookup: ReturnType<typeof createLoreTriggerLookup> | undefined
  let sequence = 0
  let teardown: Array<() => void> = []
  let stopStyles: (() => void) | undefined

  const destroyController = () => {
    const current = controller
    const currentOverlay = overlay
    controller = undefined
    controllerVariant = undefined
    overlay = undefined
    try {
      current?.destroy()
    } catch {
      // The variant removes its own nodes; clearLoreIndicatorNodes sweeps any remainder on stop.
    }
    try {
      currentOverlay?.destroy()
    } catch {
      // The palette may already have destroyed the overlay it was given.
    }
  }

  const persistSettings = (next: LoreIndicatorSettings) => {
    settings = normalizeLoreIndicatorSettings(next)
    void settingsStore?.set(LORE_INDICATOR_SETTINGS_KEY, settings).catch(() => undefined)
  }

  const createController = (): LoreVariantController => {
    if (!host || !mount) throw new Error('LORE_INDICATOR_RENDERER_NOT_MOUNTED')
    // Popovers and the palette live in the app overlay so the dock's clipping cannot hide them.
    overlay = host.createOverlay()
    return createLoreVariant({
      document: mount.ownerDocument,
      mount,
      extensionUuid,
      entries,
      stats,
      settings,
      geometry: host.geometry,
      overlay,
      onOpenEntry: () => host?.openLorebook(),
      onSettingsChange: persistSettings,
    })
  }

  const render = () => {
    if (!running || !mount) return
    if (!settings.enabled) {
      destroyController()
      return
    }
    if (!controller || controllerVariant !== settings.variant) {
      destroyController()
      controller = createController()
      controllerVariant = settings.variant
      return
    }
    controller.update({ entries, stats, settings })
  }

  const applySettingsSources = () => {
    settings = normalizeLoreIndicatorSettings(coreSettings !== undefined ? coreSettings : privateSettings)
  }

  const stop = () => {
    if (!running) return
    running = false
    sequence += 1
    const disposers = teardown
    teardown = []
    for (const dispose of disposers.reverse()) runQuietly(dispose)
    destroyController()
    runQuietly(stopStyles)
    stopStyles = undefined
    if (mount) clearLoreIndicatorNodes(mount, extensionUuid)
    lookup?.invalidate()
    lookup = undefined
    host = undefined
    mount = undefined
    hostContext = undefined
    styles = undefined
    settingsStore = undefined
    entries = []
    stats = EMPTY_STATS
  }

  /** Shared by live WORLD_INFO_ACTIVATED payloads and the startup seed; a newer activation supersedes an older one still resolving. */
  const applyActivation = (payload: unknown) => {
    if (!running || !hostContext || !lookup) return
    const current = ++sequence
    const activeLookup = lookup
    const activeHost = hostContext
    void (async () => {
      const normalized = normalizeLoreActivationPayload(payload)
      if (!normalized) return
      const messages = await loadRecentChatMessages(activeHost.messages, activeChatId(activeHost))
      const resolved = await resolveUnknownTriggers(normalized.entries, activeLookup.lookup, messages)
      if (!running || current !== sequence || lookup !== activeLookup) return
      entries = resolved
      stats = normalized.stats
      render()
    })().catch(error => {
      if (running) options.onFatal(error)
    })
  }

  /**
   * The core store keeps the active chat's activated lore across a Suite restart
   * (it is only cleared on chat switch), but nothing re-emits it. Seed from the
   * `worldInfo.activated` selector so the indicator is not "0 lore" on a populated chat.
   * A missing or failing state API leaves the indicator empty until the next activation.
   */
  const seedFromHostState = (activeHost: SuiteHostContext) => {
    const rows = readHostActivatedRows(activeHost.state)
    if (rows && rows.length > 0) applyActivation({ entries: rows })
  }

  const resetForChat = () => {
    if (!running) return
    sequence += 1
    entries = []
    stats = EMPTY_STATS
    lookup?.invalidate()
    render()
  }

  return {
    id: 'lore_indicator',
    async start(moduleContext?: SuiteModuleContext) {
      if (running || !moduleContext) return
      running = true
      hostContext = moduleContext.host
      styles = moduleContext.styles
      settingsStore = moduleContext.settings
      try {
        extensionUuid = readExtensionInstallationId(moduleContext.host)
        coreSettings = settingsStore?.core.get<unknown>(CORE_SETTINGS_KEY)
        if (coreSettings === undefined && settingsStore) {
          privateSettings = await settingsStore.get<unknown>(LORE_INDICATOR_SETTINGS_KEY)
        }
        applySettingsSources()

        host = createLoreHostAdapter(moduleContext.host)
        mount = host.mount(MOUNT_POINT)
        stopStyles = styles.add(LORE_INDICATOR_CSS, { scope: 'global' })
        lookup = createLoreTriggerLookup(moduleContext.host.worldBooks)

        if (settingsStore) {
          teardown.push(settingsStore.core.watch<unknown>(CORE_SETTINGS_KEY, value => {
            if (!running) return
            coreSettings = value
            applySettingsSources()
            render()
          }))
          teardown.push(settingsStore.watch<unknown>(LORE_INDICATOR_SETTINGS_KEY, value => {
            if (!running) return
            privateSettings = value
            applySettingsSources()
            render()
          }))
        }
        teardown.push(host.subscribeActivation(applyActivation))
        for (const name of LOOKUP_INVALIDATING_EVENTS) {
          teardown.push(moduleContext.host.events.on(name, () => lookup?.invalidate()))
        }
        teardown.push(moduleContext.host.events.on('CHAT_CHANGED', resetForChat))
        seedFromHostState(moduleContext.host)
        render()
      } catch (error) {
        stop()
        throw error
      }
    },
    stop,
  }
}
