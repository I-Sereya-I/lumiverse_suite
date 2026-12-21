import { describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { RENDERER_ROWS } from '../../src/modules/renderer_settings/model'
import {
  RENDERER_SETTINGS_TAB,
  startRendererSettings,
  type RendererSettingsHost,
  type RendererSettingsStore,
} from '../../src/modules/renderer_settings'

const dom = new JSDOM('<!doctype html><html><body></body></html>')
const doc = dom.window.document

const HINT = "Core uses Lumiverse's built-in version as a fallback"
const EXPECTED_KEYS = [
  'lore_indicator:renderer',
  'quick_toolbar:renderer',
  'connections_picker:renderer',
  'portrait_dock:renderer',
  'lorebook_workspace:renderer',
  'homepage_library:renderer',
]

interface FakeRegistration {
  readonly id: string
  readonly title?: string
  readonly root: HTMLElement
  destroyed: boolean
}

function flush(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0))
}

function createFakeHost(initial: Record<string, unknown> = {}, flags: { failSet?: boolean; failRegister?: boolean } = {}) {
  const values = new Map<string, unknown>(Object.entries(initial))
  const listeners = new Map<string, Array<(value: unknown) => void>>()
  const registrations: FakeRegistration[] = []
  const setCalls: Array<[string, unknown]> = []

  const settings: RendererSettingsStore = {
    async get<T>(key: string): Promise<T | undefined> {
      return values.get(key) as T | undefined
    },
    async set<T>(key: string, value: T): Promise<void> {
      setCalls.push([key, value])
      if (flags.failSet) throw new Error('rejected by host')
      values.set(key, value)
      for (const listener of listeners.get(key) ?? []) listener(value)
    },
    watch<T>(key: string, listener: (value: T | undefined) => void): () => void {
      const handler = (value: unknown) => listener(value as T | undefined)
      listeners.set(key, [...(listeners.get(key) ?? []), handler])
      return () => {
        listeners.set(key, (listeners.get(key) ?? []).filter(item => item !== handler))
      }
    },
  }

  const host: RendererSettingsHost = {
    settings,
    ui: {
      registerSettingsTab(options) {
        if (flags.failRegister) throw new Error('registration refused')
        const root = doc.createElement('div')
        doc.body.append(root)
        const registration: FakeRegistration = { id: options.id, title: options.title, root, destroyed: false }
        registrations.push(registration)
        return {
          root,
          destroy() {
            registration.destroyed = true
          },
        }
      },
    },
  }

  /** Simulates the host or another writer changing a stored value. */
  const external = (key: string, value: unknown) => {
    values.set(key, value)
    for (const listener of listeners.get(key) ?? []) listener(value)
  }

  return { host, registrations, setCalls, external, listenerCount: (key: string) => (listeners.get(key) ?? []).length }
}

function pressedChoices(root: HTMLElement, rowId: string): string[] {
  const row = root.querySelector<HTMLElement>(`[data-renderer-row="${rowId}"]`)
  if (!row) throw new Error(`missing row ${rowId}`)
  return [...row.querySelectorAll<HTMLButtonElement>('[data-renderer-choice]')]
    .filter(button => button.getAttribute('aria-pressed') === 'true')
    .map(button => button.dataset.rendererChoice ?? '')
}

function choiceButton(root: HTMLElement, rowId: string, choice: 'suite' | 'core'): HTMLButtonElement {
  const button = root.querySelector<HTMLButtonElement>(`[data-renderer-row="${rowId}"] [data-renderer-choice="${choice}"]`)
  if (!button) throw new Error(`missing ${choice} button for ${rowId}`)
  return button
}

describe('renderer settings tab', () => {
  test('registers one Suite-rendered tab with a Renderers section and one row per module', () => {
    const fake = createFakeHost()
    const lifecycle = startRendererSettings(fake.host)
    try {
      expect(fake.registrations).toHaveLength(1)
      const [registration] = fake.registrations
      expect(registration?.id).toBe('suite-renderers')
      expect(registration?.title).toBe('Suite Renderers')
      expect(RENDERER_SETTINGS_TAB).toEqual({ id: 'suite-renderers', title: 'Suite Renderers' })

      const root = registration?.root as HTMLElement
      expect(root.querySelector('[data-renderer-settings] h2')?.textContent).toBe('Renderers')
      expect(root.querySelector('[data-renderer-settings] .rs-hint')?.textContent).toBe(HINT)

      const rowIds = [...root.querySelectorAll<HTMLElement>('[data-renderer-row]')].map(row => row.dataset.rendererRow)
      expect(rowIds).toEqual(RENDERER_ROWS.map(row => row.rowId))
      const labels = [...root.querySelectorAll('[data-renderer-row] .rs-label')].map(label => label.textContent)
      expect(labels).toEqual(RENDERER_ROWS.map(row => row.label))
      expect(labels).toContain('Homepage library')
    } finally {
      lifecycle.stop()
    }
  })

  test('binds each row to the existing module renderer key', () => {
    expect(RENDERER_ROWS.map(row => row.key)).toEqual(EXPECTED_KEYS)
  })

  test('each unset row shows its own default: lore indicator is Suite and every other row is Core', async () => {
    const fake = createFakeHost()
    const lifecycle = startRendererSettings(fake.host)
    try {
      const root = fake.registrations[0]?.root as HTMLElement
      await flush()
      expect(pressedChoices(root, 'lore_indicator')).toEqual(['suite'])
      for (const rowId of ['quick_toolbar', 'connections_picker', 'portrait_dock', 'lorebook_workspace', 'homepage_library']) {
        expect(pressedChoices(root, rowId)).toEqual(['core'])
      }
    } finally {
      lifecycle.stop()
    }
  })

  test('unknown saved values fall back to the row default and a saved choice is reflected', async () => {
    const fake = createFakeHost({
      'quick_toolbar:renderer': 'banana',
      'lore_indicator:renderer': 'core',
      'homepage_library:renderer': 'suite',
    })
    const lifecycle = startRendererSettings(fake.host)
    try {
      const root = fake.registrations[0]?.root as HTMLElement
      await flush()
      expect(pressedChoices(root, 'quick_toolbar')).toEqual(['core'])
      expect(pressedChoices(root, 'lore_indicator')).toEqual(['core'])
      expect(pressedChoices(root, 'homepage_library')).toEqual(['suite'])
    } finally {
      lifecycle.stop()
    }
  })

  test('a click updates the switch at once and saves the choice under the module key', async () => {
    const fake = createFakeHost()
    const lifecycle = startRendererSettings(fake.host)
    try {
      const root = fake.registrations[0]?.root as HTMLElement
      await flush()
      choiceButton(root, 'lore_indicator', 'core').click()
      expect(pressedChoices(root, 'lore_indicator')).toEqual(['core'])
      await flush()
      expect(fake.setCalls).toEqual([['lore_indicator:renderer', 'core']])
      expect(pressedChoices(root, 'lore_indicator')).toEqual(['core'])
    } finally {
      lifecycle.stop()
    }
  })

  test('an external change to a module setting moves its switch', async () => {
    const fake = createFakeHost()
    const lifecycle = startRendererSettings(fake.host)
    try {
      const root = fake.registrations[0]?.root as HTMLElement
      await flush()
      fake.external('portrait_dock:renderer', 'suite')
      expect(pressedChoices(root, 'portrait_dock')).toEqual(['suite'])
      fake.external('portrait_dock:renderer', undefined)
      expect(pressedChoices(root, 'portrait_dock')).toEqual(['core'])
      expect(fake.setCalls).toEqual([])
    } finally {
      lifecycle.stop()
    }
  })

  test('a rejected save reverts the switch and reports the failure', async () => {
    const fake = createFakeHost({}, { failSet: true })
    const lifecycle = startRendererSettings(fake.host)
    try {
      const root = fake.registrations[0]?.root as HTMLElement
      await flush()
      choiceButton(root, 'quick_toolbar', 'suite').click()
      expect(pressedChoices(root, 'quick_toolbar')).toEqual(['suite'])
      await flush()
      expect(pressedChoices(root, 'quick_toolbar')).toEqual(['core'])
      expect(root.querySelector('[role="status"]')?.textContent).toBe('That renderer could not be saved. Try again.')
    } finally {
      lifecycle.stop()
    }
  })

  test('a late initial read does not overwrite a choice the user already made', async () => {
    const fake = createFakeHost({ 'connections_picker:renderer': 'core' })
    const lifecycle = startRendererSettings(fake.host)
    try {
      const root = fake.registrations[0]?.root as HTMLElement
      choiceButton(root, 'connections_picker', 'suite').click()
      await flush()
      expect(pressedChoices(root, 'connections_picker')).toEqual(['suite'])
      expect(fake.setCalls).toEqual([['connections_picker:renderer', 'suite']])
    } finally {
      lifecycle.stop()
    }
  })

  test('stop destroys the tab, removes the section, and ignores later changes', async () => {
    const fake = createFakeHost()
    const lifecycle = startRendererSettings(fake.host)
    const registration = fake.registrations[0]
    const root = registration?.root as HTMLElement
    await flush()
    lifecycle.stop()
    lifecycle.stop()

    expect(registration?.destroyed).toBe(true)
    expect(root.querySelector('[data-renderer-settings]')).toBeNull()
    expect(fake.listenerCount('lore_indicator:renderer')).toBe(0)
    expect(() => fake.external('lore_indicator:renderer', 'core')).not.toThrow()
    expect(fake.setCalls).toEqual([])
  })

  test('hosts without settings or tab registration get a no-op lifecycle', () => {
    expect(() => startRendererSettings({}).stop()).not.toThrow()
    const fake = createFakeHost({}, { failRegister: true })
    const lifecycle = startRendererSettings(fake.host)
    expect(fake.registrations).toHaveLength(0)
    expect(() => lifecycle.stop()).not.toThrow()
  })
})
