import { describe, expect, test } from 'bun:test'
import type { SuiteModule, SuiteModuleContext } from '../../src/suite'
import { createQuickToolbarRendererSwitch } from '../../src/modules/quick_toolbar/renderer-switch'
import { QUICK_TOOLBAR_RENDERER_SETTINGS_KEY } from '../../src/modules/quick_toolbar/renderer-mode'

function flush() {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function fakeModule(name: string, options: { startError?: Error } = {}) {
  const calls: string[] = []
  let running = false
  const module: SuiteModule & { readonly running: boolean; readonly calls: string[] } = {
    id: 'quick_toolbar',
    get running() { return running },
    get calls() { return calls },
    async start() {
      calls.push(`${name}:start`)
      if (options.startError) throw options.startError
      running = true
    },
    async stop() {
      calls.push(`${name}:stop`)
      running = false
    },
  }
  return module
}

function harness(initialRenderer: unknown) {
  const values = new Map<string, unknown>([[QUICK_TOOLBAR_RENDERER_SETTINGS_KEY, initialRenderer]])
  const watchers = new Map<string, (value: unknown) => void>()
  const context = {
    moduleId: 'quick_toolbar',
    settings: {
      get: async (key: string) => values.get(key),
      set: async (key: string, value: unknown) => { values.set(key, value); watchers.get(key)?.(value) },
      remove: async () => undefined,
      watch: (key: string, listener: (value: unknown) => void) => {
        watchers.set(key, listener)
        return () => { watchers.delete(key) }
      },
      core: { get: () => undefined, watch: () => () => undefined, list: () => [] },
    },
  } as unknown as SuiteModuleContext
  const setRenderer = (value: unknown) => {
    values.set(QUICK_TOOLBAR_RENDERER_SETTINGS_KEY, value)
    watchers.get(QUICK_TOOLBAR_RENDERER_SETTINGS_KEY)?.(value)
  }
  return { context, setRenderer }
}

describe('quick toolbar renderer switch', () => {
  test('the core renderer is the default and the Suite path does not start', async () => {
    const core = fakeModule('core')
    const suite = fakeModule('suite')
    const switcher = createQuickToolbarRendererSwitch({ core, createSuite: () => suite, warn: () => undefined })
    const h = harness(undefined)
    await switcher.start(h.context)
    expect(core.calls).toEqual(['core:start'])
    expect(suite.calls).toEqual([])
    await switcher.stop()
    expect(core.running).toBe(false)
  })

  test('an explicit core renderer starts only the core path', async () => {
    const core = fakeModule('core')
    const suite = fakeModule('suite')
    const switcher = createQuickToolbarRendererSwitch({ core, createSuite: () => suite, warn: () => undefined })
    await switcher.start(harness('core').context)
    expect(core.calls).toEqual(['core:start'])
    expect(suite.calls).toEqual([])
    await switcher.stop()
  })

  test('a Suite start failure warns, falls back to core, and stays on core until the setting changes', async () => {
    const warnings: string[] = []
    const core = fakeModule('core')
    const suite = fakeModule('suite', { startError: new Error('SUITE_BROKEN') })
    const switcher = createQuickToolbarRendererSwitch({ core, createSuite: () => suite, warn: message => { warnings.push(message) } })
    const h = harness('suite')
    await switcher.start(h.context)
    expect(warnings).toHaveLength(1)
    expect(core.running).toBe(true)
    expect(suite.running).toBe(false)
    await switcher.stop()
    expect(core.running).toBe(false)
  })

  test('a runtime Suite failure stops the Suite, starts core once, and never runs both', async () => {
    let onFatal: ((error: unknown) => void) | undefined
    const core = fakeModule('core')
    const suite = fakeModule('suite')
    const switcher = createQuickToolbarRendererSwitch({
      core,
      createSuite: report => { onFatal = report; return suite },
      warn: () => undefined,
    })
    await switcher.start(harness('suite').context)
    expect(suite.running).toBe(true)

    onFatal!(new Error('RENDER_FAILED'))
    await flush()
    expect(suite.running).toBe(false)
    expect(core.running).toBe(true)
    expect(suite.running && core.running).toBe(false)
    expect(core.calls).toEqual(['core:start'])

    await switcher.stop()
    expect(core.running).toBe(false)
  })

  test('switching the renderer setting swaps exactly one renderer each time and an explicit choice clears the fallback', async () => {
    const core = fakeModule('core')
    const suite = fakeModule('suite')
    const switcher = createQuickToolbarRendererSwitch({ core, createSuite: () => suite, warn: () => undefined })
    const h = harness('suite')
    await switcher.start(h.context)
    expect(suite.running).toBe(true)

    h.setRenderer('core')
    await flush()
    expect(suite.running).toBe(false)
    expect(core.running).toBe(true)

    h.setRenderer('suite')
    await flush()
    expect(core.running).toBe(false)
    expect(suite.running).toBe(true)
    expect(suite.running && core.running).toBe(false)
    await switcher.stop()
    expect(suite.running).toBe(false)
    expect(core.running).toBe(false)
  })

  test('a core start failure with the core renderer is propagated, since there is nothing to fall back to', async () => {
    const core = fakeModule('core', { startError: new Error('CORE_BROKEN') })
    const suite = fakeModule('suite')
    const switcher = createQuickToolbarRendererSwitch({ core, createSuite: () => suite, warn: () => undefined })
    await expect(switcher.start(harness('core').context)).rejects.toThrow('CORE_BROKEN')
    expect(suite.calls).toEqual([])
  })

  test('stop is idempotent and does not re-enter a renderer', async () => {
    const core = fakeModule('core')
    const suite = fakeModule('suite')
    const switcher = createQuickToolbarRendererSwitch({ core, createSuite: () => suite, warn: () => undefined })
    await switcher.start(harness('suite').context)
    await switcher.stop()
    await switcher.stop()
    expect(suite.calls).toEqual(['suite:start', 'suite:stop'])
    expect(core.calls).toEqual([])
  })
})
