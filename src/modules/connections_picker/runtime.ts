import {
  favoriteProfiles,
  filterPickerProfiles,
  navigationForKey,
  nextPickerIndex,
  pickerTabs,
  profilesForTab,
  recentProfiles,
  resolvePickerTab,
  resolveSelectedProfileId,
  selectableProfiles,
  visibleTagsFor,
  type PickerTab,
} from './view-model'
import type { ConnectionsPickerViewSettings } from './suite-state'
import type { ConnectionPickerProfile, ConnectionPickerTag, ConnectionsPickerVariant } from './types'
import { createConnectionsPickerIcon, type ConnectionsPickerIconName } from './icons'

/** What the combobox shows: the saved model, the list the picker read, and whether a read is in flight. */
export interface ConnectionsPickerModelView {
  readonly value: string
  readonly models: readonly string[]
  readonly labels: Readonly<Record<string, string>>
  readonly loading: boolean
}

export interface ConnectionsPickerModelHandlers {
  onChange(model: string): void
  onRefresh(): void
}

export interface ConnectionsPickerModelBinding {
  setModel(model: string): void
  setView(view: Partial<ConnectionsPickerModelView>): void
  destroy(): void
}

/** Result of a write. `message` is shown in the status notice; a failed write is reverted by the runtime. */
export type ConnectionsPickerOutcome =
  | { readonly ok: true; readonly message?: string }
  | { readonly ok: false; readonly message: string }

export type ConnectionsPickerModelsOutcome =
  | { readonly ok: true; readonly models: readonly string[]; readonly labels: Readonly<Record<string, string>>; readonly message?: string }
  | { readonly ok: false; readonly message: string }

export interface ConnectionsPickerRuntimeActions {
  /** Switches the host's active connection. Resolves false when the host refuses. */
  activate(profileId: string): Promise<boolean>
  toggleFavorite(profileId: string): void
  setVariant(variant: ConnectionsPickerVariant): void
  mountModels(target: HTMLElement, view: ConnectionsPickerModelView, handlers: ConnectionsPickerModelHandlers): ConnectionsPickerModelBinding | undefined
  /** Reads the model list for a profile (GET /connections/:id/models). */
  listModels(profileId: string): Promise<ConnectionsPickerModelsOutcome>
  /** Persists the profile's model (PUT /connections/:id with `{ model }`). */
  saveModel(profileId: string, model: string): Promise<ConnectionsPickerOutcome>
  /** Adds or removes a model in the profile's `metadata.favoriteModels`. */
  setFavoriteModel(profileId: string, model: string, favorite: boolean): Promise<ConnectionsPickerOutcome>
  /** Assigns or removes a tag in the profile's `metadata.tagIds`. */
  setTagAssigned(profileId: string, tagId: string, assigned: boolean): Promise<ConnectionsPickerOutcome>
  openConnectionsManager(): void
  close(): void
}

export interface ConnectionsPickerRuntimeOptions {
  readonly root: HTMLElement
  readonly settings: ConnectionsPickerViewSettings
  readonly profiles: readonly ConnectionPickerProfile[]
  readonly activeProfileId: string | null
  readonly actions: ConnectionsPickerRuntimeActions
  /** Quiet period before a typed model is saved. Defaults to 400ms. */
  readonly modelSaveDelayMs?: number
}

export interface ConnectionsPickerRuntimeUpdate {
  readonly settings?: ConnectionsPickerViewSettings
  readonly profiles?: readonly ConnectionPickerProfile[]
  readonly activeProfileId?: string | null
}

export interface ConnectionsPickerRuntime {
  update(next: ConnectionsPickerRuntimeUpdate): void
  focusSearch(): void
  destroy(): void
}

const DEFAULT_MODEL_SAVE_DELAY_MS = 400

interface Shell {
  readonly key: string
  readonly variantButtons: HTMLButtonElement[]
  readonly summary?: HTMLElement
  readonly tabs?: HTMLElement
  readonly search?: HTMLInputElement
  /** Compact variant only: the search box sits behind a toggle, as in core. */
  readonly searchBox?: HTMLElement
  readonly searchToggle?: HTMLButtonElement
  readonly lists: HTMLElement
  readonly models: HTMLElement
  readonly modelHost: HTMLElement
  readonly modelEmpty: HTMLElement
  readonly modelProvider: HTMLElement
  readonly favoriteModels: HTMLElement
  readonly favoriteStar: HTMLButtonElement
  readonly tagAssign: HTMLElement
  readonly notice: HTMLElement
  readonly footerCount?: HTMLElement
}

interface BoundModels {
  readonly profileId: string
  model: string
  readonly binding: ConnectionsPickerModelBinding
}

function element<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function button(doc: Document, className: string, label: string): HTMLButtonElement {
  const node = element(doc, 'button', className, label)
  node.type = 'button'
  return node
}

/** The check mark that flags the active connection. Decorative: the row's aria-current carries the state. */
function createCheckMark(doc: Document, className: string): HTMLElement {
  const mark = element(doc, 'span', className)
  mark.setAttribute('aria-hidden', 'true')
  mark.append(createConnectionsPickerIcon(doc, 'check', 14))
  return mark
}

/** An icon-only control. The label is the accessible name and the tooltip. */
function iconButton(doc: Document, className: string, icon: ConnectionsPickerIconName, label: string, size = 14): HTMLButtonElement {
  const node = button(doc, className, '')
  node.append(createConnectionsPickerIcon(doc, icon, size))
  node.title = label
  node.setAttribute('aria-label', label)
  return node
}

function starIcon(doc: Document, filled: boolean): SVGSVGElement {
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '15')
  svg.setAttribute('height', '15')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('fill', filled ? 'currentColor' : 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', 'M12 3.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.8 6.8 19.5l1-5.8-4.2-4.1 5.8-.8z')
  svg.append(path)
  return svg
}

const slug = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * Model picker used when the host combobox cannot mount. It shows the same list the picker read from
 * GET /connections/:id/models, so a failed host mount never discards the list. Same binding contract as the host.
 */
function mountNativeModelList(
  target: HTMLElement,
  initial: ConnectionsPickerModelView,
  handlers: ConnectionsPickerModelHandlers,
): ConnectionsPickerModelBinding {
  const doc = target.ownerDocument
  let view: ConnectionsPickerModelView = { ...initial }
  const select = element(doc, 'select', 'connections-picker__model-select')
  select.setAttribute('aria-label', 'Model')
  const refresh = button(doc, 'connections-picker__link connections-picker__model-refresh', 'Refresh models')
  const paint = (): void => {
    const ids = [...new Set([view.value, ...view.models].filter(id => id.length > 0))]
    const options = ids.map(id => {
      const option = element(doc, 'option', undefined, view.labels[id] || id)
      option.value = id
      return option
    })
    if (options.length === 0) {
      const placeholder = element(doc, 'option', undefined, view.loading ? 'Loading models...' : 'No models returned')
      placeholder.value = ''
      options.push(placeholder)
    }
    select.replaceChildren(...options)
    select.value = view.value
    select.disabled = view.loading
  }
  const onChange = (): void => handlers.onChange(select.value)
  const onRefresh = (): void => handlers.onRefresh()
  select.addEventListener('change', onChange)
  refresh.addEventListener('click', onRefresh)
  paint()
  target.append(select, refresh)
  return {
    setModel(model) {
      view = { ...view, value: model }
      paint()
    },
    setView(next) {
      view = {
        value: next.value ?? view.value,
        models: next.models ?? view.models,
        labels: next.labels ?? view.labels,
        loading: next.loading ?? view.loading,
      }
      paint()
    },
    destroy() {
      select.removeEventListener('change', onChange)
      refresh.removeEventListener('click', onRefresh)
      select.remove()
      refresh.remove()
    },
  }
}

async function settle(operation: () => Promise<ConnectionsPickerOutcome>, fallback: string): Promise<ConnectionsPickerOutcome> {
  try {
    return await operation()
  } catch {
    return { ok: false, message: fallback }
  }
}

/** Renders the Suite-owned connections picker into `root`. Host and REST work goes only through `actions`. */
export function renderConnectionsPicker(options: ConnectionsPickerRuntimeOptions): ConnectionsPickerRuntime {
  const root = options.root
  const doc = root.ownerDocument
  const modelSaveDelayMs = options.modelSaveDelayMs ?? DEFAULT_MODEL_SAVE_DELAY_MS
  let disposed = false
  let settings = options.settings
  let profiles: ConnectionPickerProfile[] = [...options.profiles]
  let activeId = options.activeProfileId
  let selectedId: string | null = null
  let query = ''
  /** Compact variant: whether the search box is expanded. A non-empty query keeps it open. */
  let searchOpen = false
  let tab: PickerTab = 'all'
  let tagFilter: string | null = null
  let notice = ''
  let shell: Shell | undefined
  let bound: BoundModels | undefined
  let modelLabels: Record<string, string> = {}
  let modelsFor: string | null = null
  let modelsToken = 0
  let pendingModel: { readonly profileId: string; readonly model: string } | null = null
  let saveTimer: ReturnType<typeof setTimeout> | undefined

  const selectable = (): ConnectionPickerProfile[] => selectableProfiles(profiles)
  const selectedProfile = (): ConnectionPickerProfile | undefined => selectable().find(profile => profile.id === selectedId)
  const profileById = (profileId: string): ConnectionPickerProfile | undefined => profiles.find(profile => profile.id === profileId)
  const patchProfile = (profileId: string, patch: Partial<ConnectionPickerProfile>): void => {
    profiles = profiles.map(profile => (profile.id === profileId ? { ...profile, ...patch } : profile))
  }
  const tagsForTabs = (): ConnectionPickerTag[] => visibleTagsFor(settings.tags, settings.visibleTagIds)
  const filteredProfiles = (): ConnectionPickerProfile[] => filterPickerProfiles(profiles, settings.tags, query, tagFilter)
  const currentTabs = (): PickerTab[] => pickerTabs({ showFavorites: settings.showFavorites, showRecents: settings.showRecents, tags: tagsForTabs() })
  const listForTab = (): ConnectionPickerProfile[] => profilesForTab(tab, filteredProfiles(), settings)
  const labelFor = (model: string): string => modelLabels[model] || model

  function setNotice(message: string): void {
    notice = message
    if (!shell) return
    shell.notice.textContent = message
    shell.notice.hidden = message === ''
  }

  /** Shows or hides the compact variant's search box. Other variants always show theirs. */
  function syncSearch(): void {
    if (!shell) return
    const expanded = settings.variant !== 'A' || searchOpen || query !== ''
    if (shell.searchBox) shell.searchBox.hidden = !expanded
    shell.searchToggle?.setAttribute('aria-pressed', String(expanded))
  }

  function toggleSearch(): void {
    if (searchOpen) {
      // Closing drops the query too; clearQuery() would refocus the search box it is closing.
      searchOpen = false
      if (query) {
        query = ''
        if (shell?.search) shell.search.value = ''
        renderLists()
      }
      syncSearch()
      return
    }
    searchOpen = true
    syncSearch()
    focusSearch()
  }

  function focusSearch(): void {
    if (settings.variant === 'A' && !searchOpen) {
      searchOpen = true
      syncSearch()
    }
    shell?.search?.focus()
  }

  function clearQuery(): void {
    query = ''
    if (shell?.search) shell.search.value = ''
    renderLists()
    focusSearch()
  }

  function resolveTab(): void {
    if (settings.variant !== 'A') return
    const filtered = filteredProfiles()
    tab = resolvePickerTab(tab, currentTabs(), {
      favorites: favoriteProfiles(filtered, settings.favoriteProfileIds).length,
      recent: recentProfiles(filtered, settings.recentProfileIds).length,
    })
    tagFilter = tab.startsWith('tag:') ? tab.slice(4) : null
  }

  function focusedKey(): string | null {
    return (doc.activeElement as HTMLElement | null)?.dataset.pickerKey ?? null
  }

  function restoreFocus(key: string | null): void {
    if (!key) return
    const match = Array.from(root.querySelectorAll<HTMLElement>('[data-picker-key]')).find(node => node.dataset.pickerKey === key)
    match?.focus()
  }

  async function choose(profile: ConnectionPickerProfile): Promise<void> {
    selectedId = profile.id
    renderLists()
    renderSummary()
    renderModels()
    const ok = await options.actions.activate(profile.id)
    if (disposed) return
    if (ok) {
      activeId = profile.id
      setNotice('')
    } else {
      setNotice(`Could not switch to ${profile.name}.`)
    }
    renderLists()
    renderSummary()
  }

  function selectTab(next: PickerTab): void {
    tab = next
    tagFilter = next.startsWith('tag:') ? next.slice(4) : null
    if (next.startsWith('tag:')) {
      const list = listForTab()
      if (list.length > 0 && !list.some(profile => profile.id === selectedId)) selectedId = list[0]!.id
    }
    render()
  }

  function selectTag(tagId: string | null): void {
    tagFilter = tagId
    render()
  }

  function favoriteButton(profile: ConnectionPickerProfile, className: string, focusKey: string): HTMLButtonElement {
    const favorite = settings.favoriteProfileIds.includes(profile.id)
    const node = button(doc, className, '')
    node.dataset.pickerKey = `fav:${focusKey}`
    node.append(starIcon(doc, favorite))
    node.setAttribute('aria-label', favorite ? `Remove ${profile.name} from favorites` : `Favorite ${profile.name}`)
    node.setAttribute('aria-pressed', String(favorite))
    node.addEventListener('click', () => options.actions.toggleFavorite(profile.id))
    return node
  }

  function rowFor(profile: ConnectionPickerProfile, section: string): HTMLElement {
    const row = element(doc, 'div', 'connections-picker__row')
    row.dataset.profileId = profile.id
    const main = button(doc, 'connections-picker__profile', '')
    main.dataset.pickerItem = ''
    main.dataset.pickerKey = `${section}:${profile.id}`
    main.setAttribute('aria-pressed', String(selectedId === profile.id))
    const isActive = activeId === profile.id
    if (isActive) main.setAttribute('aria-current', 'true')
    const label = element(doc, 'span', 'connections-picker__profile-label')
    label.append(
      element(doc, 'strong', undefined, profile.name),
      element(doc, 'small', undefined, `${profile.provider} / ${profile.model || 'No model selected'}`),
    )
    main.append(label)
    if (isActive) main.append(element(doc, 'span', 'connections-picker__active-mark', 'Active'))
    main.addEventListener('click', () => { void choose(profile) })
    row.append(main, favoriteButton(profile, 'connections-picker__fav', `${section}:${profile.id}`))
    return row
  }

  function cardFor(profile: ConnectionPickerProfile): HTMLElement {
    const card = element(doc, 'article', 'connections-picker__card')
    card.dataset.profileId = profile.id
    if (activeId === profile.id) card.dataset.active = 'true'
    const main = button(doc, 'connections-picker__card-main', '')
    main.dataset.pickerItem = ''
    main.dataset.pickerKey = `card:${profile.id}`
    main.setAttribute('aria-pressed', String(selectedId === profile.id))
    const text = element(doc, 'span', 'connections-picker__card-text')
    text.append(
      element(doc, 'strong', undefined, profile.name),
      element(doc, 'small', undefined, profile.model || 'No model selected'),
    )
    const thumb = element(doc, 'span', 'connections-picker__card-icon')
    thumb.setAttribute('aria-hidden', 'true')
    thumb.append(createConnectionsPickerIcon(doc, 'link-2', 14))
    main.append(thumb, text)
    if (activeId === profile.id) main.append(createCheckMark(doc, 'connections-picker__card-check'))
    main.addEventListener('click', () => { void choose(profile) })
    card.append(main, favoriteButton(profile, 'connections-picker__fav connections-picker__fav--card', `card:${profile.id}`))
    return card
  }

  function group(title: string, rows: HTMLElement[], emptyText?: string): HTMLElement {
    const section = element(doc, 'section', 'connections-picker__group')
    section.dataset.connectionsPickerGroup = slug(title)
    section.append(element(doc, 'h3', undefined, title))
    if (rows.length === 0 && emptyText) section.append(element(doc, 'div', 'connections-picker__empty', emptyText))
    section.append(...rows)
    return section
  }

  function renderCards(filtered: readonly ConnectionPickerProfile[]): void {
    if (!shell) return
    const list = profilesForTab(tab, filtered, settings)
    const rail = element(doc, 'div', 'connections-picker__cards')
    rail.setAttribute('role', 'group')
    rail.setAttribute('aria-label', 'Connections')
    rail.append(...list.map(cardFor))
    if (list.length === 0) rail.append(element(doc, 'div', 'connections-picker__empty', 'No matching connections.'))
    const wrap = element(doc, 'div', 'connections-picker__rail')
    wrap.append(rail)
    if (list.length > 1) {
      const previous = iconButton(doc, 'connections-picker__rail-arrow connections-picker__rail-arrow--previous', 'chevron-left', 'Show previous connections', 18)
      const next = iconButton(doc, 'connections-picker__rail-arrow connections-picker__rail-arrow--next', 'chevron-right', 'Show next connections', 18)
      const scroll = (direction: 1 | -1) => () => {
        if (typeof rail.scrollBy === 'function') rail.scrollBy({ left: direction * Math.max(160, rail.clientWidth - 180), behavior: 'smooth' })
      }
      previous.addEventListener('click', scroll(-1))
      next.addEventListener('click', scroll(1))
      wrap.append(previous, next)
    }
    shell.lists.append(wrap)
  }

  function renderSplit(filtered: readonly ConnectionPickerProfile[]): void {
    if (!shell) return
    const selected = selectedProfile()
    if (selected) shell.lists.append(group('Active', [rowFor(selected, 'active')]))
    shell.lists.append(group('Saved', filtered.filter(profile => profile.id !== selectedId).map(profile => rowFor(profile, 'saved')), 'No saved connections.'))
    if (settings.showRecents) {
      const recents = recentProfiles(filtered, settings.recentProfileIds)
      if (recents.length > 0) shell.lists.append(group('Recent', recents.map(profile => rowFor(profile, 'recent'))))
    }
  }

  function renderColumns(filtered: readonly ConnectionPickerProfile[]): void {
    if (!shell) return
    const left = element(doc, 'div', 'connections-picker__column')
    if (settings.showFavorites) {
      left.append(group('Favorites', favoriteProfiles(filtered, settings.favoriteProfileIds).map(profile => rowFor(profile, 'favorites')), 'No favorites yet.'))
    }
    if (settings.showRecents) {
      left.append(group('Recent', recentProfiles(filtered, settings.recentProfileIds).map(profile => rowFor(profile, 'recent')), 'No recent connections.'))
    }
    const all = element(doc, 'div', 'connections-picker__column')
    all.append(group('All connections', filtered.map(profile => rowFor(profile, 'all')), 'No matching connections.'))
    shell.lists.append(left, all)
  }

  function renderLists(): void {
    if (!shell) return
    const key = focusedKey()
    const filtered = filteredProfiles()
    shell.lists.replaceChildren()
    if (settings.variant === 'A') renderCards(filtered)
    else if (settings.variant === 'B') renderSplit(filtered)
    else renderColumns(filtered)
    if (shell.footerCount) shell.footerCount.textContent = `${filtered.length} connection${filtered.length === 1 ? '' : 's'}`
    restoreFocus(key)
  }

  function renderTabs(): void {
    if (!shell?.tabs) return
    shell.tabs.replaceChildren()
    if (settings.variant === 'A') {
      for (const id of currentTabs()) {
        const tagId = id.startsWith('tag:') ? id.slice(4) : undefined
        const tag = tagId ? settings.tags.find(candidate => candidate.id === tagId) : undefined
        const label = id === 'favorites' ? 'Favorites' : id === 'recent' ? 'Recent' : id === 'all' ? 'All' : `#${tag?.name ?? tagId ?? ''}`
        const node = button(doc, 'connections-picker__tab', label)
        node.dataset.tab = id
        node.dataset.pickerKey = `tab:${id}`
        node.setAttribute('aria-pressed', String(tab === id))
        if (tag) node.style.setProperty('--tag-color', tag.color)
        node.addEventListener('click', () => selectTab(id))
        shell.tabs.append(node)
      }
    } else if (settings.variant === 'C') {
      const all = button(doc, 'connections-picker__tab', 'All')
      all.dataset.pickerKey = 'chip:all'
      all.setAttribute('aria-pressed', String(tagFilter === null))
      all.addEventListener('click', () => selectTag(null))
      shell.tabs.append(all)
      for (const tag of tagsForTabs()) {
        const node = button(doc, 'connections-picker__tab', tag.name)
        node.dataset.pickerKey = `chip:${tag.id}`
        node.style.setProperty('--tag-color', tag.color)
        node.setAttribute('aria-pressed', String(tagFilter === tag.id))
        node.addEventListener('click', () => selectTag(tag.id))
        shell.tabs.append(node)
      }
    }
  }

  function renderSummary(): void {
    if (!shell?.summary) return
    const selected = selectedProfile()
    shell.summary.replaceChildren()
    if (!selected) {
      shell.summary.append(element(doc, 'span', 'connections-picker__summary-text', 'No connection selected'))
      return
    }
    const thumb = element(doc, 'span', 'connections-picker__summary-icon')
    thumb.setAttribute('aria-hidden', 'true')
    thumb.append(createConnectionsPickerIcon(doc, 'link-2', 15))
    const text = element(doc, 'span', 'connections-picker__summary-text')
    text.append(
      element(doc, 'strong', undefined, selected.name),
      element(doc, 'small', undefined, `${selected.provider} / ${selected.model || 'No model selected'}`),
    )
    shell.summary.append(thumb, text)
    if (activeId === selected.id) shell.summary.append(createCheckMark(doc, 'connections-picker__summary-check'))
  }

  // ---- Model panel -------------------------------------------------------

  function bindingView(profileId: string, view: Partial<ConnectionsPickerModelView>): void {
    if (bound?.profileId === profileId) bound.binding.setView(view)
  }

  function bindingSetModel(profileId: string, model: string): void {
    if (bound?.profileId !== profileId) return
    bound.binding.setModel(model)
    bound.model = model
  }

  function clearSaveTimer(): void {
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
  }

  /** Saves the typed model. A failed save is reverted to the saved model and explained in the notice. */
  async function commitModel(): Promise<void> {
    const pending = pendingModel
    if (!pending) return
    const profile = profileById(pending.profileId)
    if (!profile || pending.model === profile.model) {
      if (pendingModel === pending) pendingModel = null
      return
    }
    const outcome = await settle(
      () => options.actions.saveModel(profile.id, pending.model),
      'Could not save the model.',
    )
    if (disposed) return
    // The user may have typed again while this save was in flight; only clear the edit this save covered.
    if (pendingModel === pending) pendingModel = null
    const editingAgain = pendingModel !== null && pendingModel.profileId === profile.id
    if (outcome.ok) {
      if (bound?.profileId === profile.id) bound.model = pending.model
      setNotice(outcome.message ?? '')
    } else {
      // Revert the combobox to the saved model, unless the user is already typing a newer one.
      if (!editingAgain) bindingSetModel(profile.id, profileById(profile.id)?.model ?? profile.model)
      setNotice(outcome.message)
    }
    render()
  }

  const runCommit = (): void => {
    void commitModel().catch(() => setNotice('Could not save the model.'))
  }

  function flushPendingModel(): void {
    if (!pendingModel) return
    clearSaveTimer()
    runCommit()
  }

  function onModelInput(profileId: string, model: string): void {
    const profile = profileById(profileId)
    clearSaveTimer()
    if (!profile || model === profile.model) {
      pendingModel = null
      return
    }
    pendingModel = { profileId, model }
    saveTimer = setTimeout(() => {
      saveTimer = undefined
      runCommit()
    }, modelSaveDelayMs)
  }

  function chooseModel(profileId: string, model: string): void {
    const profile = profileById(profileId)
    if (!profile || model === profile.model) return
    clearSaveTimer()
    pendingModel = { profileId, model }
    bindingSetModel(profileId, model)
    runCommit()
  }

  function applyModelsOutcome(profileId: string, outcome: ConnectionsPickerModelsOutcome): void {
    if (outcome.ok) {
      modelLabels = { ...outcome.labels }
      bindingView(profileId, { models: [...outcome.models], labels: { ...outcome.labels }, loading: false })
      if (outcome.message) setNotice(outcome.message)
    } else {
      // Core falls back to the saved model when the list cannot be read.
      const current = profileById(profileId)?.model
      modelLabels = {}
      bindingView(profileId, { models: current ? [current] : [], labels: {}, loading: false })
      setNotice(outcome.message)
    }
    renderModelExtras(selectedProfile())
  }

  /** Reads the model list for `profileId`. Stale responses are dropped by token. */
  function startLoad(profileId: string): void {
    modelsFor = profileId
    const token = ++modelsToken
    bindingView(profileId, { loading: true })
    options.actions.listModels(profileId).then(
      outcome => {
        if (disposed || token !== modelsToken) return
        applyModelsOutcome(profileId, outcome)
      },
      () => {
        if (disposed || token !== modelsToken) return
        applyModelsOutcome(profileId, { ok: false, message: 'Could not load models.' })
      },
    )
  }

  function loadModels(profileId: string): void {
    if (modelsFor !== profileId) startLoad(profileId)
  }

  function disposeModels(): void {
    if (!disposed) flushPendingModel()
    const current = bound
    bound = undefined
    modelsFor = null
    modelsToken += 1
    try {
      current?.binding.destroy()
    } catch {
      // Host cleanup is best effort.
    }
  }

  /**
   * Mounts the model list for `selected`. Every layout reaches this through the same path. The host
   * combobox is preferred; when it cannot mount, the native list takes the same view and handlers,
   * so the list read from the connection is always shown.
   */
  function mountModelsFor(selected: ConnectionPickerProfile): void {
    if (!shell) return
    const profileId = selected.id
    disposeModels()
    shell.modelHost.replaceChildren()
    modelLabels = {}
    const view: ConnectionsPickerModelView = { value: selected.model, models: selected.model ? [selected.model] : [], labels: {}, loading: true }
    const handlers: ConnectionsPickerModelHandlers = {
      onChange: model => onModelInput(profileId, model),
      onRefresh: () => startLoad(profileId),
    }
    const binding = options.actions.mountModels(shell.modelHost, view, handlers)
      ?? mountNativeModelList(shell.modelHost, view, handlers)
    bound = { profileId, model: selected.model, binding }
  }

  /** Favourite chips, the favourite toggle for the saved model, and the profile's tag assignments. */
  function renderModelExtras(selected: ConnectionPickerProfile | undefined): void {
    if (!shell) return
    shell.favoriteModels.replaceChildren()
    shell.tagAssign.replaceChildren()
    const favorites = selected?.favoriteModels ?? []
    const current = selected?.model ?? ''
    const isFavorite = Boolean(current) && favorites.includes(current)
    shell.favoriteStar.disabled = !current
    shell.favoriteStar.replaceChildren(starIcon(doc, isFavorite))
    shell.favoriteStar.setAttribute('aria-pressed', String(isFavorite))
    shell.favoriteStar.setAttribute('aria-label', isFavorite ? `Remove ${current} from favorite models` : `Favorite ${current || 'model'}`)
    shell.favoriteStar.title = shell.favoriteStar.getAttribute('aria-label') ?? ''
    if (!selected) return

    if (favorites.length === 0) shell.favoriteModels.append(element(doc, 'span', 'connections-picker__empty', 'No favorite models yet.'))
    for (const model of favorites) {
      const chip = button(doc, 'connections-picker__model-chip', labelFor(model))
      chip.dataset.pickerKey = `model-fav:${model}`
      chip.setAttribute('aria-pressed', String(model === current))
      chip.addEventListener('click', () => chooseModel(selected.id, model))
      shell.favoriteModels.append(chip)
    }

    if (settings.tags.length === 0) shell.tagAssign.append(element(doc, 'span', 'connections-picker__empty', 'No tags defined yet.'))
    const assigned = selected.tagIds ?? []
    for (const tag of settings.tags) {
      const chip = button(doc, 'connections-picker__tag-chip', tag.name)
      chip.dataset.pickerKey = `tag-assign:${tag.id}`
      chip.style.setProperty('--tag-color', tag.color)
      chip.setAttribute('aria-pressed', String(assigned.includes(tag.id)))
      chip.addEventListener('click', () => { void toggleTagAssignment(selected.id, tag.id) })
      shell.tagAssign.append(chip)
    }
  }

  async function toggleModelFavorite(profileId: string, model: string): Promise<void> {
    const profile = profileById(profileId)
    if (!profile || !model) return
    const previous = profile.favoriteModels ?? []
    const favorite = !previous.includes(model)
    patchProfile(profileId, { favoriteModels: favorite ? [...previous, model] : previous.filter(item => item !== model) })
    render()
    const outcome = await settle(
      () => options.actions.setFavoriteModel(profileId, model, favorite),
      'Could not update favorite models.',
    )
    if (disposed) return
    if (!outcome.ok) {
      patchProfile(profileId, { favoriteModels: previous })
      setNotice(outcome.message)
    }
    render()
  }

  async function toggleTagAssignment(profileId: string, tagId: string): Promise<void> {
    const profile = profileById(profileId)
    if (!profile) return
    const previous = profile.tagIds ?? []
    const assigned = !previous.includes(tagId)
    patchProfile(profileId, { tagIds: assigned ? [...previous, tagId] : previous.filter(item => item !== tagId) })
    render()
    const outcome = await settle(
      () => options.actions.setTagAssigned(profileId, tagId, assigned),
      'Could not update tags.',
    )
    if (disposed) return
    if (!outcome.ok) {
      patchProfile(profileId, { tagIds: previous })
      setNotice(outcome.message)
    }
    render()
  }

  function renderModels(): void {
    if (!shell) return
    const modelsVisible = settings.variant !== 'A' || tab.startsWith('tag:')
    shell.models.hidden = !modelsVisible
    const selected = selectedProfile()
    shell.modelProvider.textContent = selected?.provider ?? ''
    shell.modelEmpty.hidden = Boolean(selected) || !modelsVisible
    if (!modelsVisible || !selected) {
      disposeModels()
      shell.modelHost.replaceChildren()
      renderModelExtras(undefined)
      return
    }
    if (!bound || bound.profileId !== selected.id) {
      mountModelsFor(selected)
    } else if (pendingModel?.profileId !== selected.id && bound.model !== selected.model) {
      bound.binding.setModel(selected.model)
      bound.model = selected.model
    }
    renderModelExtras(selected)
    loadModels(selected.id)
  }

  // ---- Shell -------------------------------------------------------------

  function buildShell(): void {
    disposeModels()
    root.replaceChildren()
    const variant = settings.variant

    const header = element(doc, 'header', 'connections-picker__header')
    const variants = element(doc, 'div', 'connections-picker__variants')
    variants.setAttribute('role', 'group')
    variants.setAttribute('aria-label', 'Picker layout')
    const variantButtons: HTMLButtonElement[] = []
    for (const id of ['A', 'B', 'C'] as const) {
      const node = button(doc, 'connections-picker__variant', id)
      node.dataset.variant = id
      node.title = `Layout ${id}`
      node.setAttribute('aria-label', `Layout ${id}`)
      node.addEventListener('click', () => {
        if (settings.variant !== id) options.actions.setVariant(id)
      })
      variants.append(node)
      variantButtons.push(node)
    }

    let summary: HTMLElement | undefined
    if (variant === 'A') {
      summary = element(doc, 'div', 'connections-picker__summary')
      header.append(summary)
    } else {
      header.append(element(doc, 'h2', 'connections-picker__title', 'Connections'))
    }
    header.append(variants)

    let search: HTMLInputElement | undefined
    const searchBox = element(doc, 'label', 'connections-picker__search-box')
    if (settings.showSearch) {
      const input = element(doc, 'input', 'connections-picker__search')
      input.type = 'search'
      input.placeholder = variant === 'A' ? 'Search connections' : 'Search connections, providers, models, tags...'
      input.setAttribute('aria-label', 'Search connections')
      input.autocomplete = 'off'
      input.value = query
      input.addEventListener('input', () => {
        query = input.value
        renderLists()
      })
      searchBox.append(input)
      search = input
    }
    if (variant !== 'A' && search) header.append(searchBox)

    const manage = iconButton(doc, 'connections-picker__icon-button connections-picker__manage', 'settings-2', 'Manage connections')
    manage.addEventListener('click', () => options.actions.openConnectionsManager())
    const close = iconButton(doc, 'connections-picker__icon-button connections-picker__close', 'x', 'Close connections picker', 16)
    close.addEventListener('click', () => options.actions.close())
    header.append(manage, close)
    root.append(header)

    let tabs: HTMLElement | undefined
    let searchToggle: HTMLButtonElement | undefined
    if (variant === 'A') {
      const row = element(doc, 'div', 'connections-picker__tabs-row')
      tabs = element(doc, 'div', 'connections-picker__tabs')
      tabs.setAttribute('role', 'toolbar')
      tabs.setAttribute('aria-label', 'Connection filters')
      row.append(tabs)
      if (search) {
        searchToggle = iconButton(doc, 'connections-picker__icon-button connections-picker__search-toggle', 'search', 'Search connections')
        searchToggle.addEventListener('click', () => toggleSearch())
        row.append(searchToggle, searchBox)
      }
      root.append(row)
    } else if (variant === 'C') {
      tabs = element(doc, 'div', 'connections-picker__tabs')
      tabs.setAttribute('role', 'toolbar')
      tabs.setAttribute('aria-label', 'Connection tags')
      root.append(tabs)
    }

    const body = element(doc, 'div', 'connections-picker__body')
    const lists = element(doc, 'div', 'connections-picker__lists')
    lists.setAttribute('aria-label', 'Connection profiles')
    const models = element(doc, 'section', 'connections-picker__models')
    models.setAttribute('aria-label', 'Models')
    const modelHead = element(doc, 'div', 'connections-picker__models-head')
    const modelProvider = element(doc, 'span', 'connections-picker__models-provider')
    const favoriteStar = button(doc, 'connections-picker__icon-button connections-picker__model-star', '')
    favoriteStar.dataset.pickerKey = 'model-star'
    favoriteStar.addEventListener('click', () => {
      const selected = selectedProfile()
      if (selected?.model) void toggleModelFavorite(selected.id, selected.model)
    })
    modelHead.append(element(doc, 'h3', undefined, 'Model'), modelProvider, favoriteStar)
    const modelHost = element(doc, 'div', 'connections-picker__model-host')
    modelHost.dataset.modelHost = ''
    const modelEmpty = element(doc, 'p', 'connections-picker__empty', 'Choose a connection to browse models.')
    const favoritesBlock = element(doc, 'div', 'connections-picker__model-block')
    favoritesBlock.append(element(doc, 'h4', undefined, 'Favorite models'))
    const favoriteModels = element(doc, 'div', 'connections-picker__chips')
    favoritesBlock.append(favoriteModels)
    const tagsBlock = element(doc, 'div', 'connections-picker__model-block')
    tagsBlock.append(element(doc, 'h4', undefined, 'Tags'))
    const tagAssign = element(doc, 'div', 'connections-picker__chips')
    tagsBlock.append(tagAssign)
    models.append(modelHead, modelHost, modelEmpty, favoritesBlock, tagsBlock)
    body.append(lists, models)
    root.append(body)

    const notice = element(doc, 'p', 'connections-picker__notice')
    notice.setAttribute('role', 'status')
    notice.setAttribute('aria-live', 'polite')
    notice.hidden = true
    root.append(notice)

    let footerCount: HTMLElement | undefined
    if (variant !== 'A') {
      const footer = element(doc, 'footer', 'connections-picker__footer')
      footerCount = element(doc, 'span', 'connections-picker__count')
      const manageLink = button(doc, 'connections-picker__link', 'Manage connections')
      manageLink.addEventListener('click', () => options.actions.openConnectionsManager())
      footer.append(footerCount, manageLink)
      root.append(footer)
    }

    shell = {
      key: `${variant}|${settings.showSearch}`,
      variantButtons,
      summary,
      tabs,
      search,
      searchBox: search ? searchBox : undefined,
      searchToggle,
      lists,
      models,
      modelHost,
      modelEmpty,
      modelProvider,
      favoriteModels,
      favoriteStar,
      tagAssign,
      notice,
      footerCount,
    }
  }

  function render(): void {
    if (disposed) return
    const focused = focusedKey()
    if (settings.variant === 'B') tagFilter = null
    resolveTab()
    if (!shell || shell.key !== `${settings.variant}|${settings.showSearch}`) buildShell()
    syncSearch()
    root.className = `connections-picker connections-picker--${settings.variant.toLowerCase()} connections-picker--${settings.density}`
    root.dataset.lumiverseModule = 'connections_picker'
    root.dataset.spindleExt = 'lumiverse_suite'
    root.dataset.spindleExtId = 'lumiverse_suite'
    root.dataset.connectionsPickerVariant = settings.variant
    root.dataset.density = settings.density
    root.style.setProperty('--connections-opacity', String(settings.opacity))
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-label', 'Connections picker')
    root.tabIndex = -1
    if (shell) {
      for (const node of shell.variantButtons) node.setAttribute('aria-pressed', String(node.dataset.variant === settings.variant))
    }
    selectedId = resolveSelectedProfileId(selectedId, activeId, selectable())
    renderTabs()
    renderLists()
    renderSummary()
    renderModels()
    setNotice(notice)
    restoreFocus(focused)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disposed) return
    const target = event.target as HTMLElement | null
    if (event.key === 'Escape') {
      if (target && shell?.modelHost.contains(target)) return
      event.preventDefault()
      if (query) clearQuery()
      else options.actions.close()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      focusSearch()
      return
    }
    const navigation = navigationForKey(event.key)
    if (navigation && target?.hasAttribute('data-picker-item')) {
      event.preventDefault()
      const items = Array.from(root.querySelectorAll<HTMLElement>('[data-picker-item]'))
      items[nextPickerIndex(items.indexOf(target), items.length, navigation)]?.focus()
      return
    }
    if (event.key === 'Enter' && shell?.search && target === shell.search) {
      const first = settings.variant === 'A' ? listForTab()[0] : filteredProfiles()[0]
      if (first) {
        event.preventDefault()
        void choose(first)
      }
    }
  }

  root.addEventListener('keydown', onKeyDown)
  selectedId = resolveSelectedProfileId(null, activeId, selectable())
  render()

  return {
    update(next) {
      if (disposed) return
      if (next.profiles) profiles = [...next.profiles]
      if (next.activeProfileId !== undefined && next.activeProfileId !== activeId) {
        activeId = next.activeProfileId
        if (activeId && selectable().some(profile => profile.id === activeId)) selectedId = activeId
      }
      if (next.settings) settings = next.settings
      render()
    },
    focusSearch,
    destroy() {
      if (disposed) return
      // A typed model is saved before the picker goes away, so closing never drops it.
      flushPendingModel()
      disposed = true
      disposeModels()
      root.removeEventListener('keydown', onKeyDown)
      root.replaceChildren()
      shell = undefined
    },
  }
}
