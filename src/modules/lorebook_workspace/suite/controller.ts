import type { WorkspaceApi } from './api'
import {
  buildBulkPatch,
  buildDraftPatch,
  classifyMutationError,
  DEFAULT_ENTRY_FILTERS,
  draftFromEntry,
  draftToCreateInput,
  EMPTY_BULK_FORM,
  newEntryDraft,
  patchIsEmpty,
  tokenKey,
  validateDraft,
  withField,
  type BulkForm,
  type DraftField,
  type EntryDraft,
  type EntryFilters,
  type WorkspaceBook,
  type WorkspaceEntry,
} from './model'

/**
 * Framework-free state store for the suite lorebook renderer. Views subscribe and
 * re-render from `getState()`. All host calls go through `WorkspaceApi`.
 */

export type NoticeTone = 'info' | 'success' | 'error'
export interface WorkspaceNotice {
  readonly tone: NoticeTone
  readonly text: string
}

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error'
export type PermissionState = 'unknown' | 'granted' | 'denied'
export type DeleteScope = 'selected' | 'checked'

export interface WorkspaceState {
  readonly bookId: string | null
  readonly books: readonly WorkspaceBook[]
  readonly booksStatus: LoadStatus
  readonly entries: readonly WorkspaceEntry[]
  readonly entriesStatus: LoadStatus
  readonly filters: EntryFilters
  readonly selectedId: string | null
  readonly checkedIds: readonly string[]
  readonly draft: EntryDraft | null
  readonly dirty: readonly DraftField[]
  readonly bulk: BulkForm
  readonly busy: boolean
  readonly armedDelete: DeleteScope | null
  /** Token counts keyed by `tokenKey`. A value of -1 marks a failed count. */
  readonly tokens: Readonly<Record<string, number>>
  readonly notice: WorkspaceNotice | null
  readonly permission: PermissionState
}

export interface WorkspaceControllerOptions {
  readonly api: WorkspaceApi
  readonly ensurePermission: () => Promise<boolean>
  readonly initialBookId?: string | null
}

export interface WorkspaceController {
  getState(): WorkspaceState
  subscribe(listener: () => void): () => void
  start(): Promise<void>
  setBook(bookId: string | null): Promise<void>
  reload(): Promise<void>
  setFilters(patch: Partial<EntryFilters>): void
  select(entryId: string | null): void
  setChecked(entryId: string, checked: boolean): void
  setCheckedMany(entryIds: readonly string[], checked: boolean): void
  clearChecked(): void
  editDraft<Field extends DraftField>(field: Field, value: EntryDraft[Field]): void
  discardDraft(): void
  saveDraft(): Promise<void>
  createEntry(): Promise<void>
  toggleEntryState(entryId: string): Promise<void>
  armDelete(scope: DeleteScope | null): void
  confirmDelete(): Promise<void>
  setBulk(patch: Partial<BulkForm>): void
  applyBulk(): Promise<void>
  dismissNotice(): void
  dispose(): void
}

const TOKEN_CONCURRENCY = 3
const TOKEN_FLUSH_MS = 20

function failureText(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message.trim() : ''
  return message || fallback
}

function rebaseDraft(entry: WorkspaceEntry, draft: EntryDraft | null, dirty: readonly DraftField[]): EntryDraft {
  const fresh = draftFromEntry(entry)
  if (!draft) return fresh
  return dirty.reduce<EntryDraft>((accumulated, field) => withField(accumulated, field, draft[field]), fresh)
}

export function createWorkspaceController(options: WorkspaceControllerOptions): WorkspaceController {
  const { api } = options
  let state: WorkspaceState = {
    bookId: options.initialBookId ?? null,
    books: [],
    booksStatus: 'idle',
    entries: [],
    entriesStatus: 'idle',
    filters: DEFAULT_ENTRY_FILTERS,
    selectedId: null,
    checkedIds: [],
    draft: null,
    dirty: [],
    bulk: EMPTY_BULK_FORM,
    busy: false,
    armedDelete: null,
    tokens: {},
    notice: null,
    permission: 'unknown',
  }

  const listeners = new Set<() => void>()
  let disposed = false
  let started = false
  let entriesGeneration = 0

  const tokenPending = new Set<string>()
  const tokenQueue: Array<{ key: string; text: string }> = []
  let tokenActive = 0
  let pendingTokens: Record<string, number> = {}
  let tokenFlushTimer: ReturnType<typeof setTimeout> | undefined

  const emit = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener()
      } catch (error) {
        console.warn('lorebook_workspace: a view listener failed', error)
      }
    }
  }

  const set = (patch: Partial<WorkspaceState>): void => {
    if (disposed) return
    state = { ...state, ...patch }
    emit()
  }

  const findEntry = (entryId: string | null): WorkspaceEntry | undefined => (
    entryId === null ? undefined : state.entries.find(entry => entry.id === entryId)
  )

  const flushTokens = (): void => {
    tokenFlushTimer = undefined
    const batch = pendingTokens
    pendingTokens = {}
    if (disposed || Object.keys(batch).length === 0) return
    set({ tokens: { ...state.tokens, ...batch } })
  }

  const pumpTokens = (): void => {
    while (!disposed && tokenActive < TOKEN_CONCURRENCY && tokenQueue.length > 0) {
      const job = tokenQueue.shift()
      if (!job) break
      tokenActive += 1
      api.countTokens(job.text)
        .then(
          total => { pendingTokens[job.key] = total },
          () => { pendingTokens[job.key] = -1 },
        )
        .finally(() => {
          tokenActive -= 1
          tokenPending.delete(job.key)
          if (!disposed && Object.keys(pendingTokens).length > 0) {
            tokenFlushTimer ??= setTimeout(flushTokens, TOKEN_FLUSH_MS)
          }
          pumpTokens()
        })
    }
  }

  const scheduleTokens = (entries: readonly WorkspaceEntry[]): void => {
    if (!api.available || disposed) return
    for (const entry of entries) {
      const key = tokenKey(entry)
      if (key in state.tokens || tokenPending.has(key)) continue
      tokenPending.add(key)
      tokenQueue.push({ key, text: typeof entry.content === 'string' ? entry.content : '' })
    }
    pumpTokens()
  }

  /** Replaces one row and rebases the open draft onto it, keeping the user's unsaved edits. */
  const applyEntry = (updated: WorkspaceEntry, cleared: ReadonlySet<DraftField> = new Set()): void => {
    const entries = state.entries.map(entry => (entry.id === updated.id ? updated : entry))
    let draft = state.draft
    let dirty = state.dirty
    if (state.selectedId === updated.id) {
      dirty = state.dirty.filter(field => !cleared.has(field))
      draft = rebaseDraft(updated, state.draft, dirty)
    }
    set({ entries, draft, dirty })
    scheduleTokens([updated])
  }

  const loadBooks = async (): Promise<void> => {
    if (!api.available) {
      set({ booksStatus: 'error', notice: { tone: 'error', text: 'World books are not available in this host.' } })
      return
    }
    set({ booksStatus: 'loading' })
    try {
      const books = await api.listBooks()
      if (disposed) return
      set({ books, booksStatus: 'ready' })
    } catch (error) {
      if (disposed) return
      set({ booksStatus: 'error', notice: { tone: 'error', text: failureText(error, 'Could not load world books.') } })
    }
  }

  const loadEntries = async (): Promise<void> => {
    const generation = ++entriesGeneration
    const bookId = state.bookId
    if (!bookId || state.permission !== 'granted') {
      set({ entries: [], entriesStatus: 'idle', checkedIds: [] })
      return
    }
    set({ entriesStatus: 'loading' })
    try {
      const entries = await api.listEntries(bookId)
      if (disposed || generation !== entriesGeneration || bookId !== state.bookId) return
      const ids = new Set(entries.map(entry => entry.id))
      const selectedFresh = state.selectedId === null
        ? undefined
        : entries.find(entry => entry.id === state.selectedId)
      // A selection made before the list arrived is kept until a successful load proves it missing.
      const selectedGone = state.selectedId !== null && selectedFresh === undefined
      const draft = selectedGone
        ? null
        : selectedFresh ? rebaseDraft(selectedFresh, state.draft, state.dirty) : state.draft
      set({
        entries,
        entriesStatus: 'ready',
        checkedIds: state.checkedIds.filter(id => ids.has(id)),
        selectedId: selectedGone ? null : state.selectedId,
        draft,
        dirty: selectedGone ? [] : state.dirty,
        armedDelete: null,
        notice: selectedGone
          ? { tone: 'info', text: 'The selected entry no longer exists in this book.' }
          : state.notice,
      })
      scheduleTokens(entries)
    } catch (error) {
      if (disposed || generation !== entriesGeneration) return
      set({ entriesStatus: 'error', notice: { tone: 'error', text: failureText(error, 'Could not load entries.') } })
    }
  }

  const ensurePermission = async (): Promise<boolean> => {
    try {
      return await options.ensurePermission()
    } catch {
      return false
    }
  }

  const controller: WorkspaceController = {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    async start() {
      if (started || disposed) return
      started = true
      const granted = await ensurePermission()
      if (disposed) return
      set({ permission: granted ? 'granted' : 'denied' })
      if (!granted) {
        set({ notice: { tone: 'error', text: 'World book access was not granted, so entries cannot be shown.' } })
        return
      }
      await loadBooks()
      await loadEntries()
    },

    async setBook(bookId) {
      if (disposed || bookId === state.bookId) return
      entriesGeneration += 1
      set({
        bookId,
        entries: [],
        entriesStatus: 'idle',
        selectedId: null,
        draft: null,
        dirty: [],
        checkedIds: [],
        armedDelete: null,
        notice: null,
      })
      await loadEntries()
    },

    async reload() {
      if (disposed) return
      if (state.permission !== 'granted') {
        started = false
        await controller.start()
        return
      }
      await loadBooks()
      await loadEntries()
    },

    setFilters(patch) {
      set({ filters: { ...state.filters, ...patch } })
    },

    select(entryId) {
      if (entryId === state.selectedId && state.draft) return
      const entry = findEntry(entryId)
      const discarded = state.dirty.length > 0 && entryId !== state.selectedId
      set({
        selectedId: entryId,
        draft: entry ? draftFromEntry(entry) : null,
        dirty: [],
        armedDelete: null,
        notice: discarded
          ? { tone: 'info', text: 'Unsaved edits to the previous entry were discarded.' }
          : state.notice,
      })
    },

    setChecked(entryId, checked) {
      controller.setCheckedMany([entryId], checked)
    },

    setCheckedMany(entryIds, checked) {
      const next = new Set(state.checkedIds)
      for (const id of entryIds) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      set({ checkedIds: [...next], armedDelete: next.size === 0 && state.armedDelete === 'checked' ? null : state.armedDelete })
    },

    clearChecked() {
      set({ checkedIds: [], armedDelete: state.armedDelete === 'checked' ? null : state.armedDelete })
    },

    editDraft(field, value) {
      if (!state.draft) return
      const draft = withField(state.draft, field, value)
      const dirty = state.dirty.includes(field) ? state.dirty : [...state.dirty, field]
      set({ draft, dirty })
    },

    discardDraft() {
      const entry = findEntry(state.selectedId)
      set({ draft: entry ? draftFromEntry(entry) : null, dirty: [] })
    },

    async saveDraft() {
      const entry = findEntry(state.selectedId)
      const draft = state.draft
      if (!entry || !draft || state.busy) return
      if (state.dirty.length === 0) {
        set({ notice: { tone: 'info', text: 'Nothing to save.' } })
        return
      }
      const dirty = new Set(state.dirty)
      const problem = validateDraft(draft, dirty)
      if (problem) {
        set({ notice: { tone: 'error', text: problem } })
        return
      }
      const patch = buildDraftPatch(draft, dirty)
      set({ busy: true, notice: null })
      try {
        const updated = await api.updateEntry(entry, patch)
        if (disposed) return
        applyEntry(updated, dirty)
        set({ notice: { tone: 'success', text: 'Entry saved.' } })
      } catch (error) {
        if (disposed) return
        const failure = classifyMutationError(error)
        set({ notice: { tone: 'error', text: failure.message } })
        // Any refused write reloads the book, so the table shows what the host actually holds.
        await loadEntries()
      } finally {
        if (!disposed) set({ busy: false })
      }
    },

    async createEntry() {
      const bookId = state.bookId
      if (!bookId || state.busy || state.permission !== 'granted') return
      set({ busy: true, notice: null })
      try {
        const created = await api.createEntry(bookId, draftToCreateInput(newEntryDraft()))
        if (disposed) return
        set({ entries: [...state.entries, created] })
        scheduleTokens([created])
        controller.select(created.id)
        set({ notice: { tone: 'success', text: 'Entry created.' } })
      } catch (error) {
        if (disposed) return
        set({ notice: { tone: 'error', text: classifyMutationError(error).message } })
        await loadEntries()
      } finally {
        if (!disposed) set({ busy: false })
      }
    },

    async toggleEntryState(entryId) {
      const entry = findEntry(entryId)
      if (!entry || state.busy) return
      set({ busy: true, notice: null })
      try {
        const updated = await api.updateEntry(entry, { disabled: !entry.disabled })
        if (disposed) return
        applyEntry(updated)
      } catch (error) {
        if (disposed) return
        const failure = classifyMutationError(error)
        set({ notice: { tone: 'error', text: failure.message } })
        // Any refused write reloads the book, so the table shows what the host actually holds.
        await loadEntries()
      } finally {
        if (!disposed) set({ busy: false })
      }
    },

    armDelete(scope) {
      if (scope === 'selected' && !state.selectedId) return
      if (scope === 'checked' && state.checkedIds.length === 0) return
      set({ armedDelete: scope })
    },

    async confirmDelete() {
      const scope = state.armedDelete
      if (!scope || state.busy) return
      const ids = scope === 'selected'
        ? (state.selectedId ? [state.selectedId] : [])
        : [...state.checkedIds]
      set({ armedDelete: null, notice: null })
      if (ids.length === 0) return
      set({ busy: true })
      const removed = new Set<string>()
      let failed = 0
      let lastFailure = ''
      try {
        for (const id of ids) {
          if (disposed) return
          const entry = findEntry(id)
          // An id missing from the list is already gone, so there is nothing left to delete.
          if (!entry) {
            removed.add(id)
            continue
          }
          try {
            if (await api.deleteEntry(entry)) removed.add(id)
            else failed += 1
          } catch (error) {
            failed += 1
            lastFailure = classifyMutationError(error).message
          }
        }
        if (disposed) return
        const selectedRemoved = state.selectedId !== null && removed.has(state.selectedId)
        set({
          entries: state.entries.filter(entry => !removed.has(entry.id)),
          checkedIds: state.checkedIds.filter(id => !removed.has(id)),
          selectedId: selectedRemoved ? null : state.selectedId,
          draft: selectedRemoved ? null : state.draft,
          dirty: selectedRemoved ? [] : state.dirty,
          notice: failed > 0
            ? { tone: 'error', text: `Deleted ${removed.size} of ${ids.length}. ${lastFailure || 'Some entries could not be deleted.'}` }
            : { tone: 'success', text: `Deleted ${removed.size} ${removed.size === 1 ? 'entry' : 'entries'}.` },
        })
        if (failed > 0) await loadEntries()
      } finally {
        if (!disposed) set({ busy: false })
      }
    },

    setBulk(patch) {
      set({ bulk: { ...state.bulk, ...patch } })
    },

    /**
     * Non-atomic: each selected entry is written on its own with its own revision.
     * Earlier successes stay applied if a later write fails.
     */
    async applyBulk() {
      const bookId = state.bookId
      const ids = [...state.checkedIds]
      const patch = buildBulkPatch(state.bulk)
      if (!bookId || ids.length === 0 || patchIsEmpty(patch) || state.busy) return
      set({ busy: true, notice: null })
      let updated = 0
      let conflicts = 0
      let failed = 0
      try {
        for (const id of ids) {
          if (disposed) return
          const entry = findEntry(id)
          if (!entry) {
            failed += 1
            continue
          }
          try {
            applyEntry(await api.updateEntry(entry, patch))
            updated += 1
          } catch (error) {
            const failure = classifyMutationError(error)
            if (failure.kind === 'failed') failed += 1
            else conflicts += 1
          }
        }
        if (disposed) return
        if (conflicts > 0 || failed > 0) await loadEntries()
        const parts = [`Updated ${updated} of ${ids.length} ${ids.length === 1 ? 'entry' : 'entries'}.`]
        if (conflicts > 0) parts.push(`${conflicts} changed elsewhere and were reloaded; apply again to retry.`)
        if (failed > 0) parts.push(`${failed} could not be updated.`)
        const clean = conflicts === 0 && failed === 0
        set({
          notice: { tone: clean ? 'success' : 'error', text: parts.join(' ') },
          bulk: clean ? EMPTY_BULK_FORM : state.bulk,
        })
      } finally {
        if (!disposed) set({ busy: false })
      }
    },

    dismissNotice() {
      set({ notice: null })
    },

    dispose() {
      if (disposed) return
      disposed = true
      listeners.clear()
      tokenQueue.length = 0
      pendingTokens = {}
      if (tokenFlushTimer !== undefined) clearTimeout(tokenFlushTimer)
      tokenFlushTimer = undefined
    },
  }

  return controller
}
