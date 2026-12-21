import type { SpindleModelComboboxHandle } from 'lumiverse-spindle-types'
import type { SuiteHostContext } from '../../suite'
import type { ConnectionsPickerAnchor, ConnectionsPickerViewport } from './geometry'
import { metadataFavoriteModels, metadataTagIds } from './profile-model'
import type { ConnectionsPickerModelBinding, ConnectionsPickerModelHandlers, ConnectionsPickerModelView } from './runtime'
import type { ConnectionPickerProfile, ConnectionsPickerRect } from './types'

const noop = () => undefined

export const CONNECTIONS_PICKER_QUICK_ACTION = Object.freeze({
  id: 'lumiverse_suite.connections_picker.open',
  label: 'Connections Picker',
  subtitle: 'Choose the active connection and model',
  iconName: 'waypoints',
})

/**
 * Core measures the whole composer surface, not the launcher button, when it places the panel. The host renders
 * the `chat_actions` mount inside that surface, beside core's launcher, so the composer is reached from the mount.
 */
const COMPOSER_SURFACE_SELECTOR = '[data-component="InputArea"]'

export interface ConnectionsPickerFloatPanel {
  readonly root: HTMLElement
  moveTo(x: number, y: number): void
  getPosition(): { x: number; y: number }
  setSize(width: number, height: number): void
  onDragEnd(listener: (position: { x: number; y: number }) => void): () => void
  destroy(): void
}

/**
 * Everything the suite renderer needs from the host, expressed only through the
 * published Spindle frontend types and the shapes the host really returns. Connection
 * credentials never cross this boundary.
 */
export interface ConnectionsPickerHostAdapter {
  list(): Promise<ConnectionPickerProfile[]>
  activeProfileId(): string | null
  onActiveChange(listener: (profileId: string | null) => void): () => void
  onProfilesChange(listener: () => void): () => void
  activate(profileId: string): Promise<boolean>
  mountModels(target: HTMLElement, view: ConnectionsPickerModelView, handlers: ConnectionsPickerModelHandlers): ConnectionsPickerModelBinding | undefined
  openFloat(rect: ConnectionsPickerRect, tooltip: string): ConnectionsPickerFloatPanel | undefined
  viewport(): ConnectionsPickerViewport
  /** The composer surface that holds core's launcher, in layout px. Undefined when the launcher is not on the page. */
  anchorRect(): ConnectionsPickerAnchor | undefined
  /** Layout-px rect of an element. Undefined when the host exposes no geometry API. */
  measure(element: Element): ConnectionsPickerRect | undefined
  /** Converts rendered (pointer) px to layout px. Identity when the host exposes no geometry API. */
  toLayoutPx(renderedPx: number): number
  openConnectionsManager(): void
  registerQuickToolbarAction(onInvoke: () => void): () => void
}

export interface ConnectionsPickerSelectionQueue {
  run(operation: () => Promise<void>): Promise<void>
}

export function createConnectionsPickerSelectionQueue(): ConnectionsPickerSelectionQueue {
  let tail: Promise<void> = Promise.resolve()
  return {
    run(operation) {
      const current = tail.then(operation)
      tail = current.catch(() => undefined)
      return current
    },
  }
}

interface HostProfile {
  readonly id: string
  readonly name: string
  readonly provider: string
  readonly model?: string
  readonly metadata?: Record<string, unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Projects a host profile to the fields the picker displays. Keys, URLs and flags are dropped. */
export function redactedProfile(profile: HostProfile): ConnectionPickerProfile {
  const metadata: Record<string, unknown> = isRecord(profile.metadata) ? profile.metadata : {}
  return {
    id: profile.id,
    name: profile.name,
    provider: profile.provider,
    model: typeof profile.model === 'string' ? profile.model : '',
    tagIds: metadataTagIds(metadata),
    favoriteModels: metadataFavoriteModels(metadata),
    isModelRoulette: profile.provider === 'model_roulette',
  }
}

function activeIdFrom(value: unknown): string | null {
  if (!isRecord(value)) return null
  return typeof value.activeProfileId === 'string' ? value.activeProfileId : null
}

function warn(message: string, error: unknown): void {
  console.warn(`[Lumiverse Suite] connections_picker: ${message}`, error)
}

/** Adapts the published frontend connection, state, component and UI surfaces for the suite renderer. */
export function createConnectionsPickerHostAdapter(
  ctx: SuiteHostContext,
  selectionQueue: ConnectionsPickerSelectionQueue = createConnectionsPickerSelectionQueue(),
): ConnectionsPickerHostAdapter {
  return {
    async list() {
      const connections = ctx.connections
      if (!connections) return []
      try {
        // The host returns the array synchronously; awaiting it keeps the call valid either way.
        return (await connections.list()).map(redactedProfile)
      } catch (error) {
        warn('could not list connection profiles.', error)
        return []
      }
    },

    activeProfileId() {
      try {
        return activeIdFrom(ctx.state?.get<unknown>('connections.active'))
      } catch (error) {
        warn('could not read the active connection.', error)
        return null
      }
    },

    onActiveChange(listener) {
      const state = ctx.state
      if (!state) return noop
      try {
        return state.subscribe<unknown>('connections.active', value => listener(activeIdFrom(value)))
      } catch (error) {
        warn('could not follow the active connection.', error)
        return noop
      }
    },

    onProfilesChange(listener) {
      const state = ctx.state
      if (!state) return noop
      try {
        return state.subscribe<unknown>('connections.profiles', () => listener())
      } catch (error) {
        warn('could not follow connection profiles.', error)
        return noop
      }
    },

    async activate(profileId) {
      const connections = ctx.connections
      if (!connections) return false
      try {
        await selectionQueue.run(async () => {
          await connections.setActiveAcknowledged(profileId)
        })
        return true
      } catch (error) {
        warn('could not switch the active connection.', error)
        return false
      }
    },

    mountModels(target, view, handlers) {
      const components = ctx.components
      if (!components || typeof components.mountModelCombobox !== 'function') return undefined
      let handle: SpindleModelComboboxHandle
      try {
        // Manual mode: the picker supplies the list it read from GET /connections/:id/models
        // and persists selections itself, the same way core's model grid does.
        handle = components.mountModelCombobox(target, {
          value: view.value,
          models: [...view.models],
          modelLabels: { ...view.labels },
          loading: view.loading,
          appearance: 'compact',
          placeholder: 'No model selected',
          emptyMessage: 'No models returned',
          loadingMessage: 'Loading models...',
          onChange: value => handlers.onChange(value),
          onRefresh: () => handlers.onRefresh(),
        })
      } catch (error) {
        warn('could not mount the model picker.', error)
        return undefined
      }
      return {
        setModel(next) {
          try {
            handle.update({ value: next })
          } catch (error) {
            warn('could not update the model picker.', error)
          }
        },
        setView(next) {
          try {
            handle.update({
              ...(next.value !== undefined ? { value: next.value } : {}),
              ...(next.models !== undefined ? { models: [...next.models] } : {}),
              ...(next.labels !== undefined ? { modelLabels: { ...next.labels } } : {}),
              ...(next.loading !== undefined ? { loading: next.loading } : {}),
            })
          } catch (error) {
            warn('could not update the model picker.', error)
          }
        },
        destroy() {
          try {
            handle.destroy()
          } catch (error) {
            warn('could not release the model picker.', error)
          }
        },
      }
    },

    openFloat(rect, tooltip) {
      const ui = ctx.ui
      if (!ui || typeof ui.createFloatWidget !== 'function') return undefined
      const handle = ui.createFloatWidget({
        width: rect.width,
        height: rect.height,
        initialPosition: { x: rect.x, y: rect.y },
        chromeless: true,
        snapToEdge: false,
        tooltip,
      })
      return {
        root: handle.root,
        moveTo: (x, y) => handle.moveTo(x, y),
        getPosition: () => handle.getPosition(),
        setSize: (width, height) => handle.setSize(width, height),
        onDragEnd: listener => handle.onDragEnd(listener),
        destroy: () => handle.destroy(),
      }
    },

    viewport() {
      const geometry = ctx.ui?.geometry
      if (geometry) {
        const size = geometry.layoutViewportSize()
        return { width: size.width, height: size.height }
      }
      return { width: globalThis.innerWidth || 1280, height: globalThis.innerHeight || 800 }
    },

    anchorRect() {
      const ui = ctx.ui
      const geometry = ui?.geometry
      if (!ui || !geometry || typeof ui.mount !== 'function') return undefined
      try {
        // Scoped to the Suite's own chat_actions root: no document-wide query for core's DOM.
        // While the chat is closed the root is detached, closest() finds nothing, and the panel uses its remembered or centred rect.
        const composer = ui.mount('chat_actions').closest<HTMLElement>(COMPOSER_SURFACE_SELECTOR)
        if (!composer) return undefined
        // The host returns { x, y, width, height } (frontend-context.ts), not DOMRect's left/top.
        const rect = geometry.layoutElementRect(composer)
        return rect.width > 0 ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height } : undefined
      } catch (error) {
        warn('could not measure the composer.', error)
        return undefined
      }
    },

    measure(element) {
      const geometry = ctx.ui?.geometry
      if (!geometry) return undefined
      try {
        const rect = geometry.layoutElementRect(element)
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      } catch (error) {
        warn('could not measure the picker.', error)
        return undefined
      }
    },

    toLayoutPx(renderedPx) {
      const geometry = ctx.ui?.geometry
      return typeof geometry?.toLayoutPx === 'function' ? geometry.toLayoutPx(renderedPx) : renderedPx
    },

    openConnectionsManager() {
      const surfaces = ctx.host.surfaces
      if (!surfaces) return
      void Promise.resolve()
        .then(() => surfaces.invoke({ kind: 'drawer_tab', id: 'connections' }))
        .catch(error => warn('could not open Manage connections.', error))
    },

    registerQuickToolbarAction(onInvoke) {
      const ui = ctx.ui
      if (!ui || typeof ui.registerInputBarAction !== 'function') return noop
      // The host reads `iconName` and `placement` at runtime (placement-helper.ts) even though the
      // published options type omits them. Passing a variable keeps the object literal out of excess-property checks.
      const options = {
        id: CONNECTIONS_PICKER_QUICK_ACTION.id,
        label: CONNECTIONS_PICKER_QUICK_ACTION.label,
        subtitle: CONNECTIONS_PICKER_QUICK_ACTION.subtitle,
        iconName: CONNECTIONS_PICKER_QUICK_ACTION.iconName,
        placement: 'quick_toolbar',
        enabled: true,
      }
      const handle = ui.registerInputBarAction(options)
      const stop = handle.onClick(onInvoke)
      return () => {
        try {
          stop()
          handle.destroy()
        } catch (error) {
          warn('could not remove the quick toolbar action.', error)
        }
      }
    },
  }
}
