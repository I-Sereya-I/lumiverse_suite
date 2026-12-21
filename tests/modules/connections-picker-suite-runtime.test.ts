import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import {
  renderConnectionsPicker,
  type ConnectionsPickerModelHandlers,
  type ConnectionsPickerModelView,
  type ConnectionsPickerModelsOutcome,
  type ConnectionsPickerOutcome,
  type ConnectionsPickerRuntime,
  type ConnectionsPickerRuntimeActions,
} from '../../src/modules/connections_picker/runtime'
import { normalizeConnectionsPickerSettings } from '../../src/modules/connections_picker/settings-model'
import {
  composeConnectionsPickerViewSettings,
  createConnectionsPickerSuiteState,
  type ConnectionsPickerViewSettings,
} from '../../src/modules/connections_picker/suite-state'
import type { ConnectionPickerProfile, ConnectionsPickerVariant } from '../../src/modules/connections_picker/types'

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>')
  Object.assign(globalThis, { document: dom.window.document, window: dom.window })
})

afterEach(() => dom.window.close())

const PROFILES: ConnectionPickerProfile[] = [
  { id: 'p1', name: 'Work OpenAI', provider: 'openai', model: 'gpt-4o', tagIds: ['t1'] },
  { id: 'p2', name: 'Claude Home', provider: 'anthropic', model: 'claude-3', tagIds: [] },
  { id: 'p3', name: 'Roulette', provider: 'model_roulette', model: '', tagIds: [], isModelRoulette: true },
]

const WITH_FAVORITE_MODELS: ConnectionPickerProfile[] = PROFILES.map(profile => (
  profile.id === 'p1' ? { ...profile, favoriteModels: ['gpt-4o', 'gpt-5'] } : profile
))

function view(variant: ConnectionsPickerVariant = 'A', options: { showSearch?: boolean; favoriteProfileIds?: string[] } = {}): ConnectionsPickerViewSettings {
  const canonical = normalizeConnectionsPickerSettings({
    showSearch: options.showSearch ?? true,
    tags: [{ id: 't1', name: 'Work', color: '#2563eb', order: 0 }],
    visibleTagIds: ['t1'],
  })
  return composeConnectionsPickerViewSettings(
    createConnectionsPickerSuiteState({ variant, favoriteProfileIds: options.favoriteProfileIds ?? [] }),
    canonical,
  )
}

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))

/** What the host combobox was mounted with and every update the picker sent it. */
interface ModelProbe {
  readonly initial: ConnectionsPickerModelView
  readonly handlers: ConnectionsPickerModelHandlers
  readonly setModel: string[]
  readonly views: Array<Partial<ConnectionsPickerModelView>>
  destroyed: number
}

interface HarnessOptions {
  variant?: ConnectionsPickerVariant
  showSearch?: boolean
  activeProfileId?: string | null
  profiles?: ConnectionPickerProfile[]
  favoriteProfileIds?: string[]
  listOutcome?: ConnectionsPickerModelsOutcome
  saveOutcome?: ConnectionsPickerOutcome
  metadataOutcome?: ConnectionsPickerOutcome
  modelSaveDelayMs?: number
}

function harness(options: HarnessOptions = {}) {
  const root = dom.window.document.createElement('section')
  dom.window.document.body.append(root)
  const calls: string[] = []
  const mounts: ModelProbe[] = []
  let activateResult = true
  let listOutcome: ConnectionsPickerModelsOutcome = options.listOutcome ?? { ok: true, models: ['gpt-4o', 'gpt-5'], labels: {} }
  let saveOutcome: ConnectionsPickerOutcome = options.saveOutcome ?? { ok: true }
  let metadataOutcome: ConnectionsPickerOutcome = options.metadataOutcome ?? { ok: true }
  let profiles: ConnectionPickerProfile[] = [...(options.profiles ?? PROFILES)]
  let picker: ConnectionsPickerRuntime | undefined

  const actions: ConnectionsPickerRuntimeActions = {
    async activate(profileId) {
      calls.push(`activate:${profileId}`)
      return activateResult
    },
    toggleFavorite(profileId) {
      calls.push(`favorite:${profileId}`)
    },
    setVariant(next) {
      calls.push(`variant:${next}`)
    },
    mountModels(_target, initial, handlers) {
      calls.push(`models:${initial.value}`)
      const probe: ModelProbe = { initial, handlers, setModel: [], views: [], destroyed: 0 }
      mounts.push(probe)
      return {
        setModel(next) { probe.setModel.push(next) },
        setView(next) { probe.views.push(next) },
        destroy() { probe.destroyed++ },
      }
    },
    async listModels(profileId) {
      calls.push(`list:${profileId}`)
      return listOutcome
    },
    async saveModel(profileId, model) {
      calls.push(`save:${profileId}:${model}`)
      if (saveOutcome.ok) {
        // The host adapter mirrors a saved model into the profile list, as the real index does.
        profiles = profiles.map(profile => (profile.id === profileId ? { ...profile, model } : profile))
        picker?.update({ profiles })
      }
      return saveOutcome
    },
    async setFavoriteModel(profileId, model, favorite) {
      calls.push(`fav-model:${profileId}:${model}:${favorite}`)
      return metadataOutcome
    },
    async setTagAssigned(profileId, tagId, assigned) {
      calls.push(`tag:${profileId}:${tagId}:${assigned}`)
      return metadataOutcome
    },
    openConnectionsManager() {
      calls.push('manage')
    },
    close() {
      calls.push('close')
    },
  }

  picker = renderConnectionsPicker({
    root,
    settings: view(options.variant ?? 'A', { showSearch: options.showSearch, favoriteProfileIds: options.favoriteProfileIds }),
    profiles,
    activeProfileId: options.activeProfileId === undefined ? 'p1' : options.activeProfileId,
    actions,
    modelSaveDelayMs: options.modelSaveDelayMs ?? 0,
  })

  return {
    root,
    calls,
    mounts,
    get picker(): ConnectionsPickerRuntime {
      if (!picker) throw new Error('picker was not rendered')
      return picker
    },
    setActivate(result: boolean) { activateResult = result },
    setListOutcome(next: ConnectionsPickerModelsOutcome) { listOutcome = next },
    setSaveOutcome(next: ConnectionsPickerOutcome) { saveOutcome = next },
    setMetadataOutcome(next: ConnectionsPickerOutcome) { metadataOutcome = next },
  }
}

type Harness = ReturnType<typeof harness>

const items = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('[data-picker-item]'))
const notice = (root: HTMLElement) => root.querySelector<HTMLElement>('.connections-picker__notice')
const press = (root: HTMLElement, key: string) => root.querySelector<HTMLElement>(`[data-picker-key="${key}"]`)

describe('connections picker suite renderer', () => {
  test('renders the suite root with ownership attributes and hides roulette profiles', () => {
    const h = harness()
    expect(h.root.dataset.lumiverseModule).toBe('connections_picker')
    expect(h.root.dataset.spindleExt).toBe('lumiverse_suite')
    expect(h.root.dataset.spindleExtId).toBe('lumiverse_suite')
    expect(h.root.dataset.connectionsPickerVariant).toBe('A')
    expect(h.root.getAttribute('role')).toBe('dialog')
    expect(items(h.root).map(item => item.dataset.pickerKey)).toEqual(['card:p1', 'card:p2'])
    expect(h.root.textContent).not.toContain('Roulette')
  })

  test('clicking a connection activates it through the host action and marks it active', async () => {
    const h = harness()
    press(h.root, 'card:p2')?.click()
    await flush()
    expect(h.calls).toContain('activate:p2')
    expect(h.root.querySelector<HTMLElement>('[data-profile-id="p2"]')?.dataset.active).toBe('true')
    expect(notice(h.root)?.hidden).toBe(true)
  })

  test('a refused switch is reported in the status notice without changing the active connection', async () => {
    const h = harness()
    h.setActivate(false)
    press(h.root, 'card:p2')?.click()
    await flush()
    expect(notice(h.root)?.textContent).toBe('Could not switch to Claude Home.')
    expect(h.root.querySelector<HTMLElement>('[data-profile-id="p1"]')?.dataset.active).toBe('true')
  })

  test('search narrows the list, and Escape clears the query before it closes the panel', () => {
    const h = harness()
    const input = h.root.querySelector<HTMLInputElement>('.connections-picker__search')!
    input.value = 'claude'
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    expect(items(h.root).map(item => item.dataset.pickerKey)).toEqual(['card:p2'])

    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(input.value).toBe('')
    expect(items(h.root)).toHaveLength(2)
    expect(h.calls).not.toContain('close')

    input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(h.calls).toContain('close')
  })

  test('arrow keys move focus between connection items', () => {
    const h = harness()
    const [first, second] = items(h.root)
    first!.focus()
    first!.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(dom.window.document.activeElement).toBe(second)
  })

  test('variant A keeps the model panel hidden and makes no model requests', () => {
    const h = harness({ variant: 'A' })
    expect(h.mounts).toHaveLength(0)
    expect(h.calls.some(call => call.startsWith('list:'))).toBe(false)
  })

  test('update() re-renders with new profiles and a new active connection', () => {
    const h = harness()
    h.picker.update({
      profiles: [...PROFILES, { id: 'p4', name: 'New Gemini', provider: 'google', model: 'gemini', tagIds: [] }],
      activeProfileId: 'p4',
    })
    expect(items(h.root).map(item => item.dataset.pickerKey)).toEqual(['card:p1', 'card:p2', 'card:p4'])
    expect(h.root.querySelector<HTMLElement>('[data-profile-id="p4"]')?.dataset.active).toBe('true')
  })

  test('variant buttons request a layout change, and favourites toggle through the host action', () => {
    const h = harness({ favoriteProfileIds: [] })
    h.root.querySelector<HTMLButtonElement>('[data-variant="C"]')?.click()
    expect(h.calls).toContain('variant:C')
    h.root.querySelector<HTMLButtonElement>('[data-picker-key="card:p1"]')
      ?.closest('.connections-picker__card')
      ?.querySelector<HTMLButtonElement>('.connections-picker__fav')
      ?.click()
    expect(h.calls).toContain('favorite:p1')
  })

  test('destroy removes the root content, releases the model binding and stops key handling', () => {
    const h = harness({ variant: 'B' })
    h.picker.destroy()
    expect(h.root.childElementCount).toBe(0)
    expect(h.mounts[0]!.destroyed).toBe(1)
    h.root.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(h.calls).not.toContain('close')
  })
})

describe('connections picker model panel', () => {
  test('mounts the combobox with the saved model and feeds it the list read for the connection', async () => {
    const h = harness({
      variant: 'B',
      listOutcome: { ok: true, models: ['gpt-4o', 'gpt-5'], labels: { 'gpt-5': 'GPT-5' } },
    })
    await flush()
    expect(h.calls).toContain('models:gpt-4o')
    expect(h.calls).toContain('list:p1')
    expect(h.mounts[0]!.initial).toEqual({ value: 'gpt-4o', models: ['gpt-4o'], labels: {}, loading: true })
    expect(h.mounts[0]!.views.at(-1)).toEqual({ models: ['gpt-4o', 'gpt-5'], labels: { 'gpt-5': 'GPT-5' }, loading: false })
  })

  test('a failed model list read falls back to the saved model and explains why', async () => {
    const h = harness({
      variant: 'B',
      listOutcome: { ok: false, message: 'Could not load models (HTTP 502): upstream unavailable.' },
    })
    await flush()
    expect(h.mounts[0]!.views.at(-1)).toEqual({ models: ['gpt-4o'], labels: {}, loading: false })
    expect(notice(h.root)?.textContent).toBe('Could not load models (HTTP 502): upstream unavailable.')
  })

  test('a typed model is saved and the combobox keeps the new value without a revert', async () => {
    const h = harness({ variant: 'B' })
    await flush()
    h.mounts[0]!.handlers.onChange('gpt-5')
    await flush()
    expect(h.calls).toContain('save:p1:gpt-5')
    expect(h.mounts[0]!.setModel).toEqual([])
    expect(notice(h.root)?.hidden).toBe(true)
  })

  test('a rejected save reverts the combobox to the saved model and shows the reason', async () => {
    const h = harness({
      variant: 'B',
      saveOutcome: { ok: false, message: 'Could not save the model (HTTP 500): boom.' },
    })
    await flush()
    h.mounts[0]!.handlers.onChange('gpt-5')
    await flush()
    expect(h.mounts[0]!.setModel).toEqual(['gpt-4o'])
    expect(notice(h.root)?.textContent).toBe('Could not save the model (HTTP 500): boom.')
  })

  test('destroying the picker saves a typed model before it goes away', async () => {
    const h = harness({ variant: 'B', modelSaveDelayMs: 400 })
    await flush()
    h.mounts[0]!.handlers.onChange('gpt-5')
    h.picker.destroy()
    expect(h.calls).toContain('save:p1:gpt-5')
    expect(h.mounts[0]!.destroyed).toBe(1)
  })

  test('a favourite model chip saves the chosen model straight away', async () => {
    const h = harness({ variant: 'B', profiles: WITH_FAVORITE_MODELS })
    await flush()
    press(h.root, 'model-fav:gpt-5')?.click()
    await flush()
    expect(h.calls).toContain('save:p1:gpt-5')
    expect(h.mounts[0]!.setModel).toEqual(['gpt-5'])
  })

  test('the star adds the saved model to favourites at once, and a failed write removes it again', async () => {
    const h = harness({
      variant: 'B',
      metadataOutcome: { ok: false, message: 'Could not update favorite models (HTTP 409): conflict.' },
    })
    await flush()
    expect(press(h.root, 'model-fav:gpt-4o')).toBeNull()
    press(h.root, 'model-star')?.click()
    expect(press(h.root, 'model-fav:gpt-4o')).not.toBeNull()
    await flush()
    expect(h.calls).toContain('fav-model:p1:gpt-4o:true')
    expect(press(h.root, 'model-fav:gpt-4o')).toBeNull()
    expect(notice(h.root)?.textContent).toBe('Could not update favorite models (HTTP 409): conflict.')
  })

  test('a successful favourite write keeps the chip', async () => {
    const h = harness({ variant: 'B' })
    await flush()
    press(h.root, 'model-star')?.click()
    await flush()
    expect(press(h.root, 'model-fav:gpt-4o')).not.toBeNull()
    expect(notice(h.root)?.hidden).toBe(true)
  })

  test('a tag chip removes the tag from the profile, and a failed write restores it', async () => {
    const h = harness({
      variant: 'B',
      metadataOutcome: { ok: false, message: 'Could not update tags (HTTP 500): boom.' },
    })
    await flush()
    const chip = () => press(h.root, 'tag-assign:t1')
    expect(chip()?.getAttribute('aria-pressed')).toBe('true')
    chip()!.click()
    expect(chip()?.getAttribute('aria-pressed')).toBe('false')
    await flush()
    expect(h.calls).toContain('tag:p1:t1:false')
    expect(chip()?.getAttribute('aria-pressed')).toBe('true')
    expect(notice(h.root)?.textContent).toBe('Could not update tags (HTTP 500): boom.')
  })
})

describe('connections picker layout updates', () => {
  test('an update to the layout variant re-renders the picker in place', () => {
    const h = harness({ variant: 'B' })
    h.picker.update({ settings: view('C') })
    expect(h.root.dataset.connectionsPickerVariant).toBe('C')
  })
})
