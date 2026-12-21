import {
  NEUTRAL_ACTIVATION_MARKER,
  activationMarker,
  activationOriginLabel,
  abbreviateBookName,
  bookMarker,
  formatCompactNumber,
  provenanceLabel,
  recordedLocatorLabel,
  searchLoreEntries,
} from './utils'
import type {
  LoreActivationStats,
  LoreActivationOrigin,
  LoreActivationSummary,
  LoreIndicatorGroupBy,
  LoreIndicatorMetadata,
} from './models'
import type { LoreIndicatorSettings } from './settings-model'
import { bookIconSvg, createTriggerIcon } from './icons'

const NEUTRAL_APPEARANCE = { color: '#9CA3AF', icon: NEUTRAL_ACTIVATION_MARKER } as const

function appearanceFor(settings: LoreIndicatorSettings, origin: LoreActivationOrigin): { color: string; icon: string } {
  return origin === 'unknown' ? NEUTRAL_APPEARANCE : settings.typeAppearance[origin]
}

const TRIGGER_TYPES = ['constant', 'sticky', 'keyword', 'vector'] as const satisfies readonly LoreActivationOrigin[]

export type LorePanelMode = 'compact' | 'expanded' | 'palette'

export interface LorePanelOptions {
  readonly document: Document
  readonly mode?: LorePanelMode
  readonly entries: readonly LoreActivationSummary[]
  readonly stats: LoreActivationStats
  readonly settings: LoreIndicatorSettings
  readonly groupBy?: LoreIndicatorGroupBy
  readonly previewCount?: number
  readonly activateOnClick?: boolean
  readonly selectedId?: string
  readonly onSelect?: (entry: LoreActivationSummary) => void
  readonly onOpen?: (entry: LoreActivationSummary) => void
  readonly onHide?: () => void
  readonly onConfigure?: () => void
  readonly onSettingsChange?: (patch: Partial<LoreIndicatorSettings>) => void
}

export interface LorePanelController {
  readonly element: HTMLElement
  update(options: Partial<Omit<LorePanelOptions, 'document'>>): void
  destroy(): void
}

interface PanelState {
  mode: LorePanelMode
  entries: readonly LoreActivationSummary[]
  stats: LoreActivationStats
  settings: LoreIndicatorSettings
  groupBy: LoreIndicatorGroupBy
  previewCount: number
  activateOnClick: boolean
  selectedId: string | undefined
  query: string
  filter: 'all' | 'constant' | 'sticky' | 'keyword' | 'vector'
}

const METADATA_LABELS: Record<LoreIndicatorMetadata, string> = {
  book: 'Book',
  type: 'Type',
  tokens: 'Tokens',
  trigger: 'Trigger',
  position: 'Position',
  depth: 'Depth',
  priority: 'Priority',
  recursion: 'Recursion',
}

const FILTERS: PanelState['filter'][] = ['all', 'constant', 'sticky', 'keyword', 'vector']

function cloneState(options: LorePanelOptions): PanelState {
  return {
    mode: options.mode ?? 'expanded',
    entries: options.entries,
    stats: options.stats,
    settings: options.settings,
    groupBy: options.groupBy ?? options.settings.v4.groupBy,
    previewCount: options.previewCount ?? options.settings.v4.previewCount,
    activateOnClick: options.activateOnClick ?? false,
    selectedId: options.selectedId ?? options.entries[0]?.id,
    query: '',
    filter: 'all',
  }
}

function isVisibleMetadata(settings: LoreIndicatorSettings, metadata: LoreIndicatorMetadata): boolean {
  return settings.visibleMetadata.includes(metadata)
}

function text(document: Document, value: string): Text {
  return document.createTextNode(value)
}

function button(document: Document, label: string, className: string): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = className
  element.setAttribute('aria-label', label)
  return element
}

function appendMetric(document: Document, parent: HTMLElement, label: string, value: string): void {
  const metric = document.createElement('span')
  metric.className = 'lumiverse-lore-indicator__metric'
  metric.dataset.metric = label
  metric.append(text(document, `${label}: `))
  const valueElement = document.createElement('strong')
  valueElement.textContent = value
  metric.append(valueElement)
  parent.append(metric)
}

function createHeader(document: Document, state: PanelState, root: HTMLElement): void {
  const header = document.createElement('header')
  header.className = 'lumiverse-lore-indicator__header'
  const title = document.createElement('strong')
  title.className = 'lumiverse-lore-indicator__title'
  title.textContent = 'Activated Lore'
  header.append(title)

  const metrics = document.createElement('div')
  metrics.className = 'lumiverse-lore-indicator__metrics'
  appendMetric(document, metrics, 'Entries', String(state.entries.length))
  appendMetric(document, metrics, 'Tokens', formatCompactNumber(state.stats.estimatedTokens))
  appendMetric(document, metrics, 'Passes', String(state.stats.recursionPassesUsed))
  header.append(metrics)
  root.append(header)
}

/** Core's compact header: "Lore N", per-trigger counts, and the pass count. */
function createCompactHeader(document: Document, state: PanelState, root: HTMLElement): void {
  const header = document.createElement('header')
  header.className = 'lumiverse-lore-indicator__header lumiverse-lore-indicator__header--compact'
  const title = document.createElement('strong')
  title.className = 'lumiverse-lore-indicator__title'
  title.textContent = `Lore ${state.entries.length}`
  header.append(title)
  for (const origin of TRIGGER_TYPES) {
    const count = state.entries.filter((entry) => entry.provenance.origin === origin).length
    const metric = document.createElement('span')
    metric.className = 'lumiverse-lore-indicator__metric'
    metric.dataset.activation = origin
    metric.textContent = `${activationOriginLabel(origin)} ${count}`
    header.append(metric)
  }
  const passes = document.createElement('span')
  passes.className = 'lumiverse-lore-indicator__metric'
  passes.dataset.metric = 'passes'
  passes.textContent = `${state.stats.recursionPassesUsed} passes`
  header.append(passes)
  root.append(header)
}

function createBookHeading(document: Document, bookName: string): HTMLElement {
  const heading = document.createElement('div')
  heading.className = 'lumiverse-lore-indicator__book-heading'
  heading.title = bookName
  heading.innerHTML = bookIconSvg()
  const name = document.createElement('strong')
  name.textContent = abbreviateBookName(bookName)
  heading.append(name)
  return heading
}

/** Core's compact row: marker, entry name, a book chip per the book display mode, and tokens. */
function createCompactRow(
  document: Document,
  state: PanelState,
  entry: LoreActivationSummary,
  showBookChip: boolean,
  onActivate: (entry: LoreActivationSummary) => void,
): HTMLButtonElement {
  const label = entry.label || entry.id
  const bookName = entry.bookName || entry.bookId || ''
  const bookDisplay = state.settings.v2.bookDisplay
  const origin = entry.provenance.origin
  const appearance = appearanceFor(state.settings, origin)
  const row = button(document, `${label}, ${bookName || 'Unknown lorebook'}, ${provenanceLabel(entry.provenance)}`, 'lumiverse-lore-indicator__entry lumiverse-lore-indicator__entry--compact')
  const detail = entry.provenance.origin === 'vector' && entry.score !== undefined
    ? ` / score ${entry.score.toFixed(2)}`
    : entry.provenance.origin === 'keyword' && entry.provenance.matchedPrimaryKeys.length > 0
      ? ` / trigger "${entry.provenance.matchedPrimaryKeys.join(', ')}"`
      : ''
  row.title = `${label} / ${bookName || 'Unknown lorebook'} / ${provenanceLabel(entry.provenance)}${detail}`
  row.dataset.activation = origin
  row.dataset.entryId = entry.id
  row.dataset.bookDisplay = bookDisplay
  row.dataset.appearanceIcon = appearance.icon
  row.style.setProperty('--li-type-color', appearance.color)
  row.style.setProperty('--lumiverse-lore-entry-color', appearance.color)

  const marker = document.createElement('span')
  marker.className = 'lumiverse-lore-indicator__marker'
  marker.dataset.activation = origin
  marker.dataset.display = state.settings.v2.markerMode === 'icons' ? 'icons' : 'letters'
  marker.dataset.icon = appearance.icon
  marker.setAttribute('aria-hidden', 'true')
  if (state.settings.v2.markerMode === 'icons') marker.append(createTriggerIcon(document, origin, appearance.color))
  else marker.textContent = activationMarker(origin)
  row.append(marker)

  const name = document.createElement('strong')
  name.className = 'lumiverse-lore-indicator__entry-name'
  name.textContent = label
  row.append(name)

  if (bookDisplay === 'first-only') {
    const chip = document.createElement('span')
    chip.className = 'lumiverse-lore-indicator__book'
    chip.dataset.empty = String(!showBookChip)
    chip.textContent = showBookChip ? abbreviateBookName(bookName) : ''
    row.append(chip)
  }
  if (bookDisplay === 'markers') {
    const chip = document.createElement('span')
    chip.className = 'lumiverse-lore-indicator__book'
    chip.title = bookName
    chip.textContent = bookMarker(bookName)
    row.append(chip)
  }
  if (isVisibleMetadata(state.settings, 'tokens') && entry.metadata?.estimatedTokens !== undefined) {
    const tokens = document.createElement('strong')
    tokens.className = 'lumiverse-lore-indicator__tokens'
    tokens.textContent = formatCompactNumber(entry.metadata.estimatedTokens)
    row.append(tokens)
  }

  row.addEventListener('click', () => onActivate(entry))
  return row
}

function createCompactBody(
  document: Document,
  state: PanelState,
  entries: readonly LoreActivationSummary[],
  onActivate: (entry: LoreActivationSummary) => void,
): HTMLElement {
  const list = document.createElement('div')
  list.className = 'lumiverse-lore-indicator__list lumiverse-lore-indicator__list--compact'
  if (state.settings.v2.bookDisplay === 'grouped') {
    for (const [bookName, group] of groupEntries(entries, 'lorebook')) {
      list.append(createBookHeading(document, bookName))
      for (const entry of group) list.append(createCompactRow(document, state, entry, true, onActivate))
    }
  } else {
    let previousBook: string | undefined
    for (const entry of entries) {
      const book = entry.bookName || entry.bookId || ''
      const firstOfBook = book !== previousBook
      previousBook = book
      list.append(createCompactRow(document, state, entry, firstOfBook, onActivate))
    }
  }
  if (entries.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'lumiverse-lore-indicator__empty'
    empty.textContent = 'No activated lore entries.'
    list.append(empty)
  }
  return list
}

function createBudget(document: Document, state: PanelState): HTMLElement | undefined {
  const budget = state.stats.maxTokenBudget
  if (!budget || budget <= 0) return
  const wrapper = document.createElement('div')
  wrapper.className = 'lumiverse-lore-indicator__budget'
  wrapper.setAttribute('role', 'progressbar')
  wrapper.setAttribute('aria-label', 'Lore token budget')
  wrapper.setAttribute('aria-valuemin', '0')
  wrapper.setAttribute('aria-valuemax', String(budget))
  wrapper.setAttribute('aria-valuenow', String(Math.min(budget, state.stats.estimatedTokens)))
  const label = document.createElement('span')
  label.textContent = `${formatCompactNumber(state.stats.estimatedTokens)} / ${formatCompactNumber(budget)}`
  const track = document.createElement('span')
  track.className = 'lumiverse-lore-indicator__budget-track'
  const fill = document.createElement('span')
  fill.className = 'lumiverse-lore-indicator__budget-fill'
  fill.style.width = `${Math.min(100, Math.max(0, (state.stats.estimatedTokens / budget) * 100))}%`
  track.append(fill)
  wrapper.append(label, track)
  return wrapper
}

function createFilterBar(
  document: Document,
  state: PanelState,
  root: HTMLElement,
  rerender: () => void,
): void {
  const filters = document.createElement('div')
  filters.className = 'lumiverse-lore-indicator__filters'
  filters.setAttribute('role', 'group')
  filters.setAttribute('aria-label', 'Filter by activation type')
  for (const filter of FILTERS) {
    const control = button(document, `Filter by ${filter} activation`, 'lumiverse-lore-indicator__filter')
    control.textContent = filter[0].toUpperCase() + filter.slice(1)
    control.setAttribute('aria-pressed', String(state.filter === filter))
    control.dataset.active = state.filter === filter ? 'true' : 'false'
    control.dataset.activation = filter
    control.addEventListener('click', () => {
      state.filter = filter
      rerender()
    })
    filters.append(control)
  }
  root.append(filters)
}

function createSearch(document: Document, state: PanelState, root: HTMLElement, rerender: () => void): void {
  const label = document.createElement('label')
  label.className = 'lumiverse-lore-indicator__search'
  label.textContent = 'Search activated lore'
  const input = document.createElement('input')
  input.type = 'search'
  input.value = state.query
  input.placeholder = 'Search entries, books, types'
  input.setAttribute('aria-label', 'Search activated lore')
  input.addEventListener('input', () => {
    state.query = input.value
    rerender()
  })
  label.append(input)
  root.append(label)
}

function groupEntries(entries: readonly LoreActivationSummary[], groupBy: LoreIndicatorGroupBy): Array<[string, LoreActivationSummary[]]> {
  const groups = new Map<string, LoreActivationSummary[]>()
  for (const entry of entries) {
    const key = groupBy === 'type'
      ? entry.provenance.origin
      : groupBy === 'none'
        ? 'Activated entries'
        : entry.bookName || entry.bookId || 'Unknown lorebook'
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  return [...groups.entries()]
}

function createEntryButton(
  document: Document,
  state: PanelState,
  entry: LoreActivationSummary,
  onSelect: (entry: LoreActivationSummary) => void,
  onOpen: (entry: LoreActivationSummary) => void,
): HTMLButtonElement {
  const label = entry.label || entry.id
  const bookDisplay = state.settings.v2.bookDisplay
  const book = bookDisplay === 'markers' ? bookMarker(entry.bookName) : abbreviateBookName(entry.bookName)
  const showBook = isVisibleMetadata(state.settings, 'book') && !(bookDisplay === 'first-only' && !entry.firstTriggeredForBook)
  const appearance = appearanceFor(state.settings, entry.provenance.origin)
  const control = button(document, `${label}, ${book}, ${provenanceLabel(entry.provenance)}`, 'lumiverse-lore-indicator__entry')
  control.dataset.activation = entry.provenance.origin
  control.dataset.entryId = entry.id
  control.dataset.appearanceIcon = appearance.icon
  control.style.setProperty('--li-type-color', appearance.color)
  control.style.setProperty('--lumiverse-lore-entry-color', appearance.color)
  control.style.setProperty('--lumiverse-lore-entry-icon', appearance.icon)
  control.setAttribute('aria-current', state.selectedId === entry.id ? 'true' : 'false')

  const marker = document.createElement('span')
  marker.className = 'lumiverse-lore-indicator__marker'
  marker.setAttribute('aria-hidden', 'true')
  marker.dataset.markerMode = state.settings.v2.markerMode
  marker.dataset.icon = appearance.icon
  if (state.settings.v2.markerMode === 'icons') marker.append(createTriggerIcon(document, entry.provenance.origin, appearance.color))
  else marker.textContent = activationMarker(entry.provenance.origin)
  control.append(marker)

  const identity = document.createElement('span')
  identity.className = 'lumiverse-lore-indicator__entry-identity'
  const name = document.createElement('strong')
  name.textContent = label
  identity.append(name)
  if (showBook) {
    const bookLabel = document.createElement('span')
    bookLabel.className = 'lumiverse-lore-indicator__book'
    bookLabel.textContent = book
    identity.append(bookLabel)
  }
  control.append(identity)

  if (isVisibleMetadata(state.settings, 'type')) {
    const type = document.createElement('span')
    type.className = 'lumiverse-lore-indicator__type'
    type.textContent = provenanceLabel(entry.provenance)
    control.append(type)
  }
  if (isVisibleMetadata(state.settings, 'tokens') && entry.metadata?.estimatedTokens !== undefined) {
    const tokens = document.createElement('strong')
    tokens.className = 'lumiverse-lore-indicator__tokens'
    tokens.textContent = formatCompactNumber(entry.metadata.estimatedTokens)
    control.append(tokens)
  }

  control.addEventListener('click', () => {
    if (state.activateOnClick) onOpen(entry)
    else onSelect(entry)
  })
  control.addEventListener('dblclick', () => onOpen(entry))
  return control
}

function createDetail(document: Document, state: PanelState, selected: LoreActivationSummary | undefined, onOpen: (entry: LoreActivationSummary) => void): HTMLElement | undefined {
  if (!selected) return undefined
  const detail = document.createElement('aside')
  detail.className = 'lumiverse-lore-indicator__detail'
  detail.setAttribute('aria-label', 'Activation detail')
  const heading = document.createElement('h3')
  heading.textContent = selected.label || selected.id
  detail.append(heading)
  const list = document.createElement('dl')
  const rows: Array<[string, string | undefined]> = [
    ['Activation', provenanceLabel(selected.provenance)],
    ...(isVisibleMetadata(state.settings, 'book') ? [['Source lorebook', selected.bookName || selected.bookId || 'Unknown'] as [string, string]] : []),
    ['Trace order', `#${selected.activationOrder + 1}${selected.firstTriggeredForBook ? ' · first for book' : ''}`],
    ...(isVisibleMetadata(state.settings, 'trigger') ? [['Recorded evidence', recordedLocatorLabel(selected.provenance) ?? 'Unavailable'] as [string, string]] : []),
  ]
  if (isVisibleMetadata(state.settings, 'position')) rows.push(['Position', selected.metadata?.position?.toString()])
  if (isVisibleMetadata(state.settings, 'depth')) rows.push(['Depth', selected.metadata?.depth?.toString()])
  if (isVisibleMetadata(state.settings, 'priority')) rows.push(['Priority', selected.metadata?.priority?.toString()])
  if (isVisibleMetadata(state.settings, 'recursion')) rows.push(['Recursion', selected.metadata?.preventRecursion ? 'Prevented' : 'Allowed'])
  for (const [label, value] of rows) {
    if (!value) continue
    const term = document.createElement('dt')
    term.textContent = label
    const description = document.createElement('dd')
    description.textContent = value
    list.append(term, description)
  }
  detail.append(list)
  const open = button(document, 'Open lorebook entry', 'lumiverse-lore-indicator__open')
  open.textContent = 'Open entry'
  open.addEventListener('click', () => onOpen(selected))
  detail.append(open)
  return detail
}

function renderPanel(
  root: HTMLElement,
  state: PanelState,
  options: LorePanelOptions,
  rerender: () => void,
): void {
  root.replaceChildren()
  root.className = `lumiverse-lore-indicator__panel lumiverse-lore-indicator__panel--${state.mode}`
  root.dataset.panelMode = state.mode
  root.dataset.bookDisplay = state.settings.v2.bookDisplay
  root.dataset.markerMode = state.settings.v2.markerMode
  root.dataset.iconSize = String(state.settings.iconSize)
  root.dataset.textSize = String(state.settings.textSize)
  root.style.setProperty('--lumiverse-lore-icon-size', `${state.settings.iconSize}px`)
  root.style.setProperty('--lumiverse-lore-text-size', `${state.settings.textSize}px`)
  root.setAttribute('data-lumiverse-module', 'lore_indicator')

  const filtered = searchLoreEntries(state.entries, state.query).filter((entry) => (
    state.filter === 'all' || entry.provenance.origin === state.filter
  ))
  if (state.mode === 'compact') {
    createCompactHeader(options.document, state, root)
    root.append(createCompactBody(options.document, state, filtered, entry => {
      if (state.activateOnClick) {
        options.onOpen?.(entry)
        return
      }
      state.selectedId = entry.id
      options.onSelect?.(entry)
      rerender()
    }))
    return
  }
  createHeader(options.document, state, root)
  const budget = createBudget(options.document, state)
  if (budget) root.append(budget)
  if (state.mode === 'palette') {
    createSearch(options.document, state, root, rerender)
    createFilterBar(options.document, state, root, rerender)
  }

  const list = options.document.createElement('div')
  list.className = 'lumiverse-lore-indicator__list'
  const groups = groupEntries(filtered, state.groupBy)
  for (const [groupName, groupEntriesForBook] of groups) {
    const section = options.document.createElement('section')
    section.className = 'lumiverse-lore-indicator__group'
    section.dataset.group = groupName
    const heading = options.document.createElement('h4')
    const headingLabel = state.groupBy === 'type'
      ? activationOriginLabel(groupName as LoreActivationOrigin)
      : groupName
    heading.textContent = `${isVisibleMetadata(state.settings, 'book') ? headingLabel : 'Activated entries'} (${groupEntriesForBook.length})`
    section.append(heading)
    const shown = state.mode === 'expanded' && groupEntriesForBook.length > state.previewCount
      ? groupEntriesForBook.slice(0, Math.max(1, state.previewCount))
      : groupEntriesForBook
    for (const entry of shown) section.append(createEntryButton(options.document, state, entry, selected => {
      state.selectedId = selected.id
      options.onSelect?.(selected)
      rerender()
    }, entryToOpen => options.onOpen?.(entryToOpen)))
    if (shown.length < groupEntriesForBook.length) {
      const more = button(options.document, `Show ${groupEntriesForBook.length - shown.length} more entries`, 'lumiverse-lore-indicator__more')
      more.textContent = `+${groupEntriesForBook.length - shown.length} more`
      more.addEventListener('click', () => {
        state.previewCount = groupEntriesForBook.length
        rerender()
      })
      section.append(more)
    }
    list.append(section)
  }
  if (filtered.length === 0) {
    const empty = options.document.createElement('p')
    empty.className = 'lumiverse-lore-indicator__empty'
    empty.textContent = state.query ? 'No activated lore matches this search.' : 'No activated lore entries.'
    list.append(empty)
  }
  root.append(list)

  if (state.mode === 'palette') {
    const selected = filtered.find((entry) => entry.id === state.selectedId) ?? filtered[0]
    const detail = createDetail(options.document, state, selected, entry => options.onOpen?.(entry))
    if (detail) root.append(detail)
    if (state.settings.v5.showShortcutHints) {
      const footer = options.document.createElement('footer')
      footer.className = 'lumiverse-lore-indicator__footer'
      footer.textContent = `Enter: open entry · Escape: close · ${options.settings.v5.keybind || 'No shortcut'}`
      root.append(footer)
    }
  }
}

export function createLorePanel(options: LorePanelOptions): LorePanelController {
  const root = options.document.createElement('div')
  const state = cloneState(options)
  let destroyed = false
  const rerender = () => {
    if (!destroyed) renderPanel(root, state, options, rerender)
  }
  rerender()
  return {
    element: root,
    update(next) {
      if (destroyed) return
      Object.assign(state, next)
      rerender()
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      root.remove()
    },
  }
}

export const renderLorePanel = createLorePanel
