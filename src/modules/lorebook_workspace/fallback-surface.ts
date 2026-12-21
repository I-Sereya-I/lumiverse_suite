/**
 * Wraps one lorebook surface so the suite renderer can be replaced by the core
 * host surface at runtime. A throw during the suite's mount or update swaps to
 * the core surface for this surface, warns once, and replays the latest props.
 * Event listeners registered through `on` survive the swap.
 */

import type { SpindleHostSurfaceJsonValue, SpindleHostSurfaceProps } from 'lumiverse-spindle-types'

export type SurfaceProps = Record<string, unknown>
export type SurfaceListener = (payload: unknown) => void

/** Narrows suite props to the host's JSON-only props. Functions, symbols and undefined are dropped. */
export function toHostSurfaceProps(props: SurfaceProps): SpindleHostSurfaceProps {
  const result: Record<string, SpindleHostSurfaceJsonValue> = {}
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') continue
    result[key] = value as SpindleHostSurfaceJsonValue
  }
  return result
}

/** Shape shared by suite handles and host surface handles. */
export interface SurfaceLike {
  update?: (props: SurfaceProps) => void
  on?: (event: string, listener: SurfaceListener) => (() => void) | void
  destroy?: () => void
}

export interface FallbackSurface {
  /** `suite` while the suite renderer is live, `core` after a fallback or when suite is disabled. */
  readonly renderer: 'suite' | 'core'
  update(props: SurfaceProps): void
  on(event: string, listener: SurfaceListener): () => void
  destroy(): void
}

export interface FallbackSurfaceOptions {
  readonly label: string
  readonly target: HTMLElement
  readonly props: SurfaceProps
  /** Omit to mount the core surface directly (the `core` renderer setting). */
  readonly suite?: (target: HTMLElement, props: SurfaceProps) => SurfaceLike
  /** May return undefined when there is nothing to mount yet. Throws propagate to the caller. */
  readonly core: (target: HTMLElement, props: SurfaceProps) => SurfaceLike | undefined
  /** Called when the suite renderer failed and the core surface takes over. */
  readonly onCoreFallback?: () => void
  readonly warn?: (message: string, error: unknown) => void
}

interface Subscription {
  readonly event: string
  readonly listener: SurfaceListener
  offs: Array<() => void>
}

function defaultWarn(message: string, error: unknown): void {
  console.warn(message, error)
}

export function createFallbackSurface(options: FallbackSurfaceOptions): FallbackSurface {
  const warn = options.warn ?? defaultWarn
  const subscriptions = new Set<Subscription>()
  let props: SurfaceProps = { ...options.props }
  let mode: 'suite' | 'core' = options.suite ? 'suite' : 'core'
  let active: SurfaceLike | undefined
  let destroyed = false

  const attachAll = (handle: SurfaceLike): void => {
    for (const subscription of subscriptions) {
      subscription.offs = []
      const off = handle.on?.(subscription.event, subscription.listener)
      if (typeof off === 'function') subscription.offs.push(off)
    }
  }

  const detach = (): void => {
    for (const subscription of subscriptions) {
      for (const off of subscription.offs.splice(0)) {
        try { off() } catch { /* the handle is already gone */ }
      }
    }
    const handle = active
    active = undefined
    if (handle) {
      try { handle.destroy?.() } catch { /* best effort */ }
    }
  }

  const mountCore = (afterSuiteFailure: boolean): void => {
    mode = 'core'
    if (afterSuiteFailure) options.onCoreFallback?.()
    const handle = options.core(options.target, props)
    if (!handle) return
    active = handle
    attachAll(handle)
  }

  const mountSuite = (): boolean => {
    if (!options.suite) return false
    try {
      const handle = options.suite(options.target, props)
      mode = 'suite'
      active = handle
      attachAll(handle)
      return true
    } catch (error) {
      warn(`lorebook_workspace: the suite renderer could not mount ${options.label}; falling back to the core surface.`, error)
      return false
    }
  }

  if (options.suite) {
    if (!mountSuite()) mountCore(true)
  } else {
    mountCore(false)
  }

  return {
    get renderer() {
      return mode
    },

    update(next) {
      if (destroyed) return
      props = { ...props, ...next }
      if (mode === 'suite' && active) {
        try {
          active.update?.(next)
          return
        } catch (error) {
          warn(`lorebook_workspace: the suite renderer failed to update ${options.label}; falling back to the core surface.`, error)
          detach()
          mountCore(true)
          return
        }
      }
      if (mode === 'core' && active) {
        active.update?.(next)
        return
      }
      if (mode === 'suite') {
        if (!mountSuite()) mountCore(true)
        return
      }
      mountCore(false)
    },

    on(event, listener) {
      const subscription: Subscription = { event, listener, offs: [] }
      subscriptions.add(subscription)
      if (active) {
        const off = active.on?.(event, listener)
        if (typeof off === 'function') subscription.offs.push(off)
      }
      return () => {
        subscriptions.delete(subscription)
        for (const off of subscription.offs.splice(0)) {
          try { off() } catch { /* best effort */ }
        }
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      detach()
      subscriptions.clear()
    },
  }
}
