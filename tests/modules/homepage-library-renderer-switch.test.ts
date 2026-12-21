import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { createHomepageLibraryModule } from '../../src/modules/homepage_library'
import type {
  HomepageSuiteRenderer,
  StartHomepageSuiteRendererOptions,
} from '../../src/modules/homepage_library/suite-renderer'
import {
  HOMEPAGE_LIBRARY_RENDERER_KEY,
  defaultHomepageLibrarySettings,
  type HomepageLibrarySettings,
} from '../../src/modules/homepage_library/types'
import type { SuiteModuleContext } from '../../src/suite'

const CORE_KEY = 'homepageCharacterLibrarySettings'
const MOUNT_POINT = 'landing_characters'
const ROOT_SELECTOR = '[data-lumiverse-module="homepage_library"]'
const READY_SELECTOR = '[data-spindle-mount="landing_characters"] [data-homepage-character-library-ready="true"][data-spindle-ext-id="lumiverse_suite"]'

type Listener = (value: unknown) => void
type SuiteStart = (options: StartHomepageSuiteRendererOptions, index: number) => Promise<HomepageSuiteRenderer>

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))

let warnings: unknown[][] = []
const originalWarn = console.warn

beforeEach(() => {
  warnings = []
  console.warn = (...args: unknown[]) => {
    warnings.push(args)
  }
})

afterEach(() => {
  console.warn = originalWarn
})

/**
 * The Suite renderer is seeded explicitly unless `renderer` is passed. `{ renderer: undefined }`
 * leaves the setting unset so the core default applies.
 */
function createHarness(options: { saved?: HomepageLibrarySettings; renderer?: unknown; suiteStart?: SuiteStart } = {}) {
  const saved = options.saved ?? defaultHomepageLibrarySettings()
  const renderer = 'renderer' in options ? options.renderer : 'suite'
  const dom = new JSDOM(
    `<!doctype html><html><body><section data-spindle-mount="${MOUNT_POINT}"><div data-native-landing="true">native landing</div></section></body></html>`,
    { url: 'https://lumiverse.test/' },
  )
  const anchor = dom.window.document.querySelector<HTMLElement>(`[data-spindle-mount="${MOUNT_POINT}"]`)
  if (!anchor) throw new Error('test anchor missing')

  const values = new Map<string, unknown>([
    [CORE_KEY, saved],
    [HOMEPAGE_LIBRARY_RENDERER_KEY, renderer],
  ])
  const watchers = new Map<string, Set<Listener>>()
  const log = {
    coreMounts: [] as Array<{ id: string; destroyCalls: number }>,
    suiteStarts: [] as StartHomepageSuiteRendererOptions[],
    suiteStops: 0,
    suiteUpdates: [] as HomepageLibrarySettings[],
  }

  const watch = (key: string, listener: Listener) => {
    const listeners = watchers.get(key) ?? new Set<Listener>()
    watchers.set(key, listeners)
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const notify = (key: string, value: unknown) => {
    values.set(key, value)
    for (const listener of [...(watchers.get(key) ?? [])]) listener(value)
  }

  const defaultSuiteStart: SuiteStart = async options => {
    const marker = options.root.ownerDocument.createElement('div')
    marker.dataset.suiteStub = 'true'
    options.root.append(marker)
    return {
      renderer: 'suite',
      update(next) {
        log.suiteUpdates.push(next)
      },
      loadMore() {},
      stop() {
        log.suiteStops += 1
      },
    }
  }

  const startSuiteRenderer = (suiteOptions: StartHomepageSuiteRendererOptions) => {
    log.suiteStarts.push(suiteOptions)
    return (options.suiteStart ?? defaultSuiteStart)(suiteOptions, log.suiteStarts.length - 1)
  }

  const mountHostSurface = (target: HTMLElement, id: string, _props: Record<string, unknown>) => {
    const record = { id, destroyCalls: 0 }
    log.coreMounts.push(record)
    const marker = dom.window.document.createElement('div')
    marker.dataset.coreStub = id
    target.append(marker)
    return {
      destroy() {
        record.destroyCalls += 1
        marker.remove()
      },
    }
  }

  const context = {
    moduleId: 'homepage_library',
    host: {
      ui: { mount: (point: string) => (point === MOUNT_POINT ? anchor : undefined) },
      components: { mountHostSurface },
    },
    settings: {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: unknown) => {
        values.set(key, value)
      },
      remove: async (key: string) => {
        values.delete(key)
      },
      watch: (key: string, listener: Listener) => watch(key, listener),
      core: {
        get: (key: string) => values.get(key),
        watch: (key: string, listener: Listener) => watch(key, listener),
        list: () => [CORE_KEY],
      },
    },
    styles: { add: () => () => undefined },
    bus: {},
  } as unknown as SuiteModuleContext

  return {
    anchor,
    context,
    log,
    notify,
    module: createHomepageLibraryModule({ startSuiteRenderer }),
  }
}

function libraryRoots(anchor: HTMLElement): HTMLElement[] {
  return Array.from(anchor.querySelectorAll<HTMLElement>(ROOT_SELECTOR))
}

describe('homepage library renderer switch', () => {
  test('defaults to the core renderer when no renderer is saved and publishes readiness on the core root', async () => {
    const harness = createHarness({ renderer: undefined })
    await harness.module.start(harness.context)

    expect(harness.log.suiteStarts).toHaveLength(0)
    expect(harness.log.coreMounts.map(mount => mount.id)).toEqual(['homepage_character_library'])
    const ready = harness.anchor.ownerDocument.querySelector<HTMLElement>(READY_SELECTOR)
    expect(ready?.dataset.homepageLibraryRenderer).toBe('core')
    expect(libraryRoots(harness.anchor)).toHaveLength(1)
    await harness.module.stop()
  })

  test('the suite renderer, when selected, starts and publishes readiness on the suite root', async () => {
    const harness = createHarness({ renderer: 'suite' })
    await harness.module.start(harness.context)

    expect(harness.log.suiteStarts).toHaveLength(1)
    expect(harness.log.coreMounts).toHaveLength(0)
    const ready = harness.anchor.ownerDocument.querySelector<HTMLElement>(READY_SELECTOR)
    expect(ready?.dataset.homepageLibraryRenderer).toBe('suite')
    expect(libraryRoots(harness.anchor)).toHaveLength(1)
    await harness.module.stop()
  })

  test('an unknown renderer value falls back to the core renderer', async () => {
    const harness = createHarness({ renderer: 'something-else' })
    await harness.module.start(harness.context)
    expect(harness.log.suiteStarts).toHaveLength(0)
    expect(harness.log.coreMounts.map(mount => mount.id)).toEqual(['homepage_character_library'])
    await harness.module.stop()
  })

  test('the core renderer mounts synchronously and never starts the suite renderer', async () => {
    const harness = createHarness({ renderer: 'core' })
    await harness.module.start(harness.context)

    expect(harness.log.suiteStarts).toHaveLength(0)
    expect(harness.log.coreMounts.map(mount => mount.id)).toEqual(['homepage_character_library'])
    const ready = harness.anchor.ownerDocument.querySelector<HTMLElement>(READY_SELECTOR)
    expect(ready?.dataset.homepageLibraryRenderer).toBe('core')
    await harness.module.stop()
  })

  test('switching to core mounts the core surface in the same call and stops the suite', async () => {
    const harness = createHarness()
    await harness.module.start(harness.context)

    harness.notify(HOMEPAGE_LIBRARY_RENDERER_KEY, 'core')

    expect(harness.log.suiteStops).toBe(1)
    expect(harness.log.coreMounts).toHaveLength(1)
    expect(libraryRoots(harness.anchor)).toHaveLength(1)
    await harness.module.stop()
  })

  test('switching the renderer back and forth keeps exactly one renderer mounted', async () => {
    const harness = createHarness()
    await harness.module.start(harness.context)

    harness.notify(HOMEPAGE_LIBRARY_RENDERER_KEY, 'core')
    expect(libraryRoots(harness.anchor).map(root => root.dataset.homepageLibraryRenderer)).toEqual(['core'])

    harness.notify(HOMEPAGE_LIBRARY_RENDERER_KEY, 'suite')
    await flush()
    expect(harness.log.suiteStarts).toHaveLength(2)
    expect(harness.log.coreMounts[0]?.destroyCalls).toBe(1)
    expect(libraryRoots(harness.anchor).map(root => root.dataset.homepageLibraryRenderer)).toEqual(['suite'])
    await harness.module.stop()
  })

  test('falls back to core with one warning when the suite renderer fails to start', async () => {
    const harness = createHarness({
      suiteStart: async () => {
        throw new Error('suite boom')
      },
    })
    await harness.module.start(harness.context)

    expect(harness.log.coreMounts.map(mount => mount.id)).toEqual(['homepage_character_library'])
    expect(warnings).toHaveLength(1)
    expect(String(warnings[0]?.[0])).toContain('falling back')
    expect(libraryRoots(harness.anchor).map(root => root.dataset.homepageLibraryRenderer)).toEqual(['core'])
    expect(harness.anchor.ownerDocument.querySelector(READY_SELECTOR)).not.toBeNull()
    await harness.module.stop()
  })

  test('falls back to core when the suite renderer fails after start, and stops updating it', async () => {
    const harness = createHarness()
    await harness.module.start(harness.context)

    harness.log.suiteStarts[0]?.onFailure(new Error('late failure'))
    expect(harness.log.suiteStops).toBe(1)
    expect(harness.log.coreMounts).toHaveLength(1)
    expect(warnings).toHaveLength(1)
    expect(libraryRoots(harness.anchor).map(root => root.dataset.homepageLibraryRenderer)).toEqual(['core'])

    harness.notify(CORE_KEY, { ...defaultHomepageLibrarySettings(), panelWidth: 500 })
    expect(harness.log.suiteUpdates).toHaveLength(0)
    await harness.module.stop()
  })

  test('a suite start that finishes after the switch to core is stopped and leaves no duplicate root', async () => {
    let resolveStart: ((renderer: HomepageSuiteRenderer) => void) | undefined
    const harness = createHarness({
      suiteStart: () => new Promise<HomepageSuiteRenderer>(resolve => {
        resolveStart = resolve
      }),
    })
    const started = harness.module.start(harness.context)
    await flush()
    expect(harness.log.suiteStarts).toHaveLength(1)

    harness.notify(HOMEPAGE_LIBRARY_RENDERER_KEY, 'core')
    expect(harness.log.coreMounts).toHaveLength(1)

    resolveStart?.({
      renderer: 'suite',
      update() {},
      loadMore() {},
      stop() {
        harness.log.suiteStops += 1
      },
    })
    await started

    expect(harness.log.suiteStops).toBe(1)
    expect(libraryRoots(harness.anchor).map(root => root.dataset.homepageLibraryRenderer)).toEqual(['core'])
    await harness.module.stop()
  })

  test('passes the canonical settings into the suite renderer and pushes later changes through update', async () => {
    const saved = { ...defaultHomepageLibrarySettings(), thumbnailWidth: 200 }
    const harness = createHarness({ saved })
    await harness.module.start(harness.context)

    expect(harness.log.suiteStarts[0]?.settings.thumbnailWidth).toBe(200)

    harness.notify(CORE_KEY, { ...saved, panelWidth: 500 })
    expect(harness.log.suiteUpdates).toHaveLength(1)
    expect(harness.log.suiteUpdates[0]?.panelWidth).toBe(500)
    await harness.module.stop()
  })

  test('starts no renderer while the library is disabled', async () => {
    const harness = createHarness({ saved: { ...defaultHomepageLibrarySettings(), enabled: false } })
    await harness.module.start(harness.context)

    expect(harness.log.suiteStarts).toHaveLength(0)
    expect(harness.log.coreMounts).toHaveLength(0)
    expect(libraryRoots(harness.anchor)).toHaveLength(0)
    await harness.module.stop()
  })

  test('stop removes the active renderer root and its readiness marker', async () => {
    const harness = createHarness()
    await harness.module.start(harness.context)

    await harness.module.stop()

    expect(harness.log.suiteStops).toBe(1)
    expect(libraryRoots(harness.anchor)).toHaveLength(0)
    expect(harness.anchor.ownerDocument.querySelector(READY_SELECTOR)).toBeNull()
  })
})
