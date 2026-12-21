import type { WorkspaceController, WorkspaceState } from './controller'
import {
  buildBulkPatch,
  entryTitle,
  entryType,
  entryTypeLabel,
  formatTokenCount,
  keysText,
  patchIsEmpty,
  POSITION_OPTIONS,
  SORT_OPTIONS,
  STATE_FILTER_OPTIONS,
  TYPE_FILTER_OPTIONS,
  tokenKey,
  visibleEntries,
  type EntryType,
  type SortKey,
  type WorkspaceEntry,
} from './model'
import {
  el,
  replaceChildren,
  syncChecked,
  syncOptions,
  syncValue,
} from './dom'

export interface ViewHandle {
  destroy(): void
}

export interface TableViewOptions {
  readonly doc: Document
  readonly controller: WorkspaceController
  readonly onBookChange?: (bookId: string) => void
  readonly onSelect?: (entryId: string) => void
}

const BULK_STATE_OPTIONS = [
  { value: 'unchanged', label: 'State: unchanged' },
  { value: 'enabled', label: 'Set enabled' },
  { value: 'disabled', label: 'Set disabled' },
] as const

const BULK_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'unchanged', label: 'Type: unchanged' },
  { value: 'trigger', label: 'Set normal' },
  { value: 'constant', label: 'Set constant' },
  { value: 'vector', label: 'Set vector' },
]

function statusText(state: WorkspaceState, visibleCount: number): string {
  if (state.permission === 'denied') return 'World book access is required to list entries.'
  if (state.permission === 'unknown') return 'Checking world book access...'
  if (state.booksStatus === 'loading' && state.books.length === 0) return 'Loading world books...'
  if (!state.bookId) return state.books.length === 0 ? 'No world books found.' : 'Choose a world book to list its entries.'
  if (state.entriesStatus === 'loading' && state.entries.length === 0) return 'Loading entries...'
  if (state.entriesStatus === 'error' && state.entries.length === 0) return 'Entries could not be loaded.'
  if (state.entries.length === 0) return 'This book has no entries yet.'
  if (visibleCount === 0) return 'No entries match the current filters.'
  return ''
}

/** Entry table for one book: book picker, search, filters, bulk bar and the rows. */
export function mountTableView(container: HTMLElement, options: TableViewOptions): ViewHandle {
  const { doc, controller } = options

  const bookSelect = el(doc, 'select', {
    attrs: { 'aria-label': 'World book' },
    className: 'lw-select',
    on: {
      change: () => {
        const bookId = bookSelect.value
        if (!bookId) return
        void controller.setBook(bookId)
        options.onBookChange?.(bookId)
      },
    },
  })

  const search = el(doc, 'input', {
    attrs: { type: 'search', placeholder: 'Search title, keys or content', 'aria-label': 'Search entries' },
    className: 'lw-search',
    on: { input: () => controller.setFilters({ query: search.value }) },
  })

  const typeFilter = el(doc, 'select', {
    attrs: { 'aria-label': 'Filter by type' },
    className: 'lw-select',
    on: { change: () => controller.setFilters({ type: typeFilter.value as 'all' | EntryType }) },
  })
  syncOptions(typeFilter, TYPE_FILTER_OPTIONS)

  const stateFilter = el(doc, 'select', {
    attrs: { 'aria-label': 'Filter by state' },
    className: 'lw-select',
    on: { change: () => controller.setFilters({ state: stateFilter.value as 'all' | 'enabled' | 'disabled' }) },
  })
  syncOptions(stateFilter, STATE_FILTER_OPTIONS)

  const sortSelect = el(doc, 'select', {
    attrs: { 'aria-label': 'Sort entries' },
    className: 'lw-select',
    on: { change: () => controller.setFilters({ sort: sortSelect.value as SortKey }) },
  })
  syncOptions(sortSelect, SORT_OPTIONS)

  const newButton = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button lw-primary',
    text: 'New entry',
    on: { click: () => void controller.createEntry() },
  })

  const toolbar = el(doc, 'div', { className: 'lw-toolbar' }, [
    el(doc, 'label', { className: 'lw-field-inline' }, [bookSelect]),
    search,
    typeFilter,
    stateFilter,
    sortSelect,
    newButton,
  ])

  const bulkCount = el(doc, 'span', { className: 'lw-bulk-count' })
  const bulkState = el(doc, 'select', {
    attrs: { 'aria-label': 'Bulk state' },
    className: 'lw-select',
    on: { change: () => controller.setBulk({ state: bulkState.value as 'unchanged' | 'enabled' | 'disabled' }) },
  })
  syncOptions(bulkState, BULK_STATE_OPTIONS)
  const bulkType = el(doc, 'select', {
    attrs: { 'aria-label': 'Bulk type' },
    className: 'lw-select',
    on: { change: () => controller.setBulk({ type: bulkType.value as 'unchanged' | EntryType }) },
  })
  syncOptions(bulkType, BULK_TYPE_OPTIONS)
  const bulkPriority = el(doc, 'input', {
    attrs: { type: 'number', step: '1', placeholder: 'Priority', 'aria-label': 'Bulk priority' },
    className: 'lw-number',
    on: { input: () => controller.setBulk({ priority: bulkPriority.value }) },
  })
  const bulkPosition = el(doc, 'select', {
    attrs: { 'aria-label': 'Bulk position' },
    className: 'lw-select',
    on: { change: () => controller.setBulk({ position: bulkPosition.value }) },
  })
  syncOptions(bulkPosition, [
    { value: '', label: 'Position: unchanged' },
    ...POSITION_OPTIONS.map(option => ({ value: String(option.value), label: option.label })),
  ])
  const bulkDepth = el(doc, 'input', {
    attrs: { type: 'number', min: '0', step: '1', placeholder: 'Depth', 'aria-label': 'Bulk depth' },
    className: 'lw-number',
    on: { input: () => controller.setBulk({ depth: bulkDepth.value }) },
  })
  const bulkApply = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button lw-primary',
    text: 'Apply to selected',
    on: { click: () => void controller.applyBulk() },
  })
  const bulkDelete = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button lw-danger',
    text: 'Delete selected',
    on: {
      click: () => {
        const state = controller.getState()
        if (state.armedDelete === 'checked') void controller.confirmDelete()
        else controller.armDelete('checked')
      },
    },
  })
  const bulkClear = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button',
    text: 'Clear selection',
    on: { click: () => controller.clearChecked() },
  })
  const bulk = el(doc, 'div', { className: 'lw-bulk', data: { lwBulk: 'true' } }, [
    bulkCount,
    bulkState,
    bulkType,
    bulkPriority,
    bulkPosition,
    bulkDepth,
    bulkApply,
    bulkDelete,
    bulkClear,
  ])

  const status = el(doc, 'div', { className: 'lw-status', attrs: { role: 'status' } })
  const notice = el(doc, 'div', { className: 'lw-notice', attrs: { role: 'status' } })

  const selectAll = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Select all visible entries' },
    on: {
      change: () => {
        const visible = visibleEntries(controller.getState().entries, controller.getState().filters)
        controller.setCheckedMany(visible.map(entry => entry.id), selectAll.checked)
      },
    },
  })
  const tbody = el(doc, 'tbody')
  const table = el(doc, 'table', { className: 'lw-entries' }, [
    el(doc, 'thead', {}, [
      el(doc, 'tr', {}, [
        el(doc, 'th', { className: 'lw-col-check' }, [selectAll]),
        el(doc, 'th', { className: 'lw-col-state', text: 'On' }),
        el(doc, 'th', { className: 'lw-col-title', text: 'Name' }),
        el(doc, 'th', { className: 'lw-col-keys', text: 'Keys' }),
        el(doc, 'th', { className: 'lw-col-type', text: 'Type' }),
        el(doc, 'th', { className: 'lw-col-num lw-num', text: 'Pri', title: 'Priority' }),
        el(doc, 'th', { className: 'lw-col-num lw-num', text: 'Depth', title: 'Depth' }),
        el(doc, 'th', { className: 'lw-col-num lw-num', text: 'Order', title: 'Order value' }),
        el(doc, 'th', { className: 'lw-col-num lw-col-tokens lw-num', text: 'Tokens', title: 'Token count' }),
      ]),
    ]),
    tbody,
  ])

  const root = el(doc, 'div', {
    className: 'lw-suite lw-table',
    data: { lumiverseLorebookTable: 'true', lumiverseLorebookSuite: 'table' },
  }, [toolbar, bulk, status, notice, el(doc, 'div', { className: 'lw-tablewrap' }, [table])])

  function renderBooks(state: WorkspaceState): void {
    const options = state.books.map(book => ({ value: book.id, label: book.name || book.id }))
    if (!state.bookId && options.length > 0) {
      options.unshift({ value: '', label: 'Select a world book' })
    }
    syncOptions(bookSelect, options)
    syncValue(bookSelect, state.bookId ?? '')
  }

  function renderBulk(state: WorkspaceState): void {
    const checkedCount = state.checkedIds.length
    bulk.hidden = checkedCount === 0
    bulkCount.textContent = `${checkedCount} selected`
    syncValue(bulkState, state.bulk.state)
    syncValue(bulkType, state.bulk.type)
    syncValue(bulkPriority, state.bulk.priority)
    syncValue(bulkPosition, state.bulk.position)
    syncValue(bulkDepth, state.bulk.depth)
    const hasMutation = !patchIsEmpty(buildBulkPatch(state.bulk))
    bulkApply.disabled = !(state.bookId && checkedCount > 0 && hasMutation && !state.busy)
    bulkDelete.disabled = checkedCount === 0 || state.busy
    bulkDelete.textContent = state.armedDelete === 'checked' ? `Confirm delete ${checkedCount}` : 'Delete selected'
  }

  function renderRows(state: WorkspaceState, rows: WorkspaceEntry[]): void {
    const checked = new Set(state.checkedIds)
    const visibleIds = rows.map(entry => entry.id)
    const allChecked = visibleIds.length > 0 && visibleIds.every(id => checked.has(id))
    const someChecked = visibleIds.some(id => checked.has(id))
    syncChecked(selectAll, allChecked)
    selectAll.indeterminate = !allChecked && someChecked
    selectAll.disabled = rows.length === 0

    const children = rows.map(entry => {
      const title = entryTitle(entry)
      const type: EntryType = entryType(entry)
      const isSelected = state.selectedId === entry.id
      const checkbox = el(doc, 'input', {
        attrs: { type: 'checkbox', 'aria-label': `Select ${title}` },
        on: { change: () => controller.setChecked(entry.id, checkbox.checked) },
      })
      syncChecked(checkbox, checked.has(entry.id))
      const toggle = el(doc, 'button', {
        attrs: {
          type: 'button',
          role: 'switch',
          'aria-checked': String(!entry.disabled),
          'aria-label': `Entry enabled: ${title}`,
        },
        className: `lw-switch${entry.disabled ? '' : ' is-on'}`,
        text: entry.disabled ? 'Off' : 'On',
        on: { click: () => void controller.toggleEntryState(entry.id) },
      })
      const titleButton = el(doc, 'button', {
        attrs: { type: 'button', 'aria-label': `Edit ${title}` },
        className: 'lw-link',
        text: title,
        on: {
          click: () => {
            controller.select(entry.id)
            options.onSelect?.(entry.id)
          },
        },
      })
      const tokens = state.tokens[tokenKey(entry)]
      return el(doc, 'tr', {
        className: `${isSelected ? 'is-selected ' : ''}${entry.disabled ? 'is-disabled' : ''}`.trim(),
        data: { entryId: entry.id },
        attrs: { 'aria-selected': String(isSelected) },
      }, [
        el(doc, 'td', { className: 'lw-col-check' }, [checkbox]),
        el(doc, 'td', { className: 'lw-col-state' }, [toggle]),
        el(doc, 'td', { className: 'lw-col-title' }, [titleButton]),
        el(doc, 'td', { className: 'lw-col-keys', text: keysText(entry.key), title: keysText(entry.key) }),
        el(doc, 'td', { className: `lw-col-type lw-type-${type}`, text: entryTypeLabel(type) }),
        el(doc, 'td', { className: 'lw-col-num lw-num', text: String(entry.priority) }),
        el(doc, 'td', { className: 'lw-col-num lw-num', text: String(entry.depth) }),
        el(doc, 'td', { className: 'lw-col-num lw-num', text: String(entry.order_value) }),
        el(doc, 'td', { className: 'lw-col-num lw-col-tokens lw-num lw-tokens', text: formatTokenCount(tokens) }),
      ])
    })
    replaceChildren(tbody, children)
  }

  function render(): void {
    const state = controller.getState()
    renderBooks(state)
    syncValue(search, state.filters.query)
    syncValue(typeFilter, state.filters.type)
    syncValue(stateFilter, state.filters.state)
    syncValue(sortSelect, state.filters.sort)
    newButton.disabled = !state.bookId || state.busy || state.permission !== 'granted'
    renderBulk(state)
    const rows = visibleEntries(state.entries, state.filters)
    status.textContent = statusText(state, rows.length)
    notice.textContent = state.notice?.text ?? ''
    notice.dataset.tone = state.notice?.tone ?? ''
    renderRows(state, rows)
  }

  const unsubscribe = controller.subscribe(render)
  container.append(root)
  render()

  return {
    destroy() {
      unsubscribe()
      root.remove()
    },
  }
}
