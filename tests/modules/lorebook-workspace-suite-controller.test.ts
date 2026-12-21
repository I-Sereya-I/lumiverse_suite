import { describe, expect, test } from 'bun:test'

import type { WorkspaceApi } from '../../src/modules/lorebook_workspace/suite/api'
import { createWorkspaceController } from '../../src/modules/lorebook_workspace/suite/controller'
import type { WorkspaceEntry } from '../../src/modules/lorebook_workspace/suite/model'

type Update = { readonly id: string; readonly patch: Record<string, unknown>; readonly expectedRevision?: number }

function entry(overrides: Partial<WorkspaceEntry> & { readonly id: string }): WorkspaceEntry {
  return {
    world_book_id: 'book-1',
    key: [],
    keysecondary: [],
    content: '',
    comment: '',
    position: 0,
    depth: 4,
    role: 'system',
    order_value: 100,
    selective: false,
    selective_logic: 0,
    constant: false,
    disabled: false,
    probability: 100,
    case_sensitive: false,
    match_whole_words: false,
    use_regex: false,
    prevent_recursion: false,
    exclude_recursion: false,
    priority: 10,
    vectorized: false,
    created_at: 1,
    updated_at: 1,
    revision: 1,
    ...overrides,
  }
}

/** In-memory host with the same revision check the backend performs. */
function fakeHost(initial: WorkspaceEntry[]) {
  let rows = initial.map(row => ({ ...row }))
  const updates: Update[] = []
  const deletes: string[] = []
  let listCalls = 0
  let permissionRequests = 0
  let failNextUpdate: string | null = null

  const api: WorkspaceApi = {
    available: true,
    async listBooks() {
      return [
        { id: 'book-1', name: 'Book One' },
        { id: 'book-2', name: 'Book Two' },
      ]
    },
    async listEntries() {
      listCalls += 1
      return rows.map(row => ({ ...row }))
    },
    async createEntry(bookId, input) {
      const created = entry({ id: `new-${rows.length + 1}`, world_book_id: bookId, comment: input.comment ?? '' })
      rows = [...rows, created]
      return { ...created }
    },
    async updateEntry(target, patch) {
      updates.push({ id: target.id, patch: { ...patch }, expectedRevision: target.revision })
      if (failNextUpdate) {
        const message = failNextUpdate
        failNextUpdate = null
        throw new Error(message)
      }
      const current = rows.find(row => row.id === target.id)
      if (!current) throw new Error('Entry not found')
      if (target.revision !== undefined && current.revision !== target.revision) {
        throw new Error(`World book entry ${target.id} changed since revision ${target.revision}; current revision is ${current.revision}`)
      }
      const next = { ...current, ...patch, revision: (current.revision ?? 1) + 1, updated_at: current.updated_at + 1 } as WorkspaceEntry
      rows = rows.map(row => (row.id === target.id ? next : row))
      return { ...next }
    },
    async deleteEntry(target) {
      deletes.push(target.id)
      rows = rows.filter(row => row.id !== target.id)
      return true
    },
    async countTokens(text) {
      return text.length
    },
  }

  return {
    api,
    updates,
    deletes,
    listCalls: () => listCalls,
    permissionRequests: () => permissionRequests,
    rows: () => rows,
    setRow(id: string, patch: Partial<WorkspaceEntry>) {
      rows = rows.map(row => (row.id === id ? { ...row, ...patch, revision: (row.revision ?? 1) + 1 } : row))
    },
    removeRow(id: string) {
      rows = rows.filter(row => row.id !== id)
    },
    failNextUpdate(message: string) {
      failNextUpdate = message
    },
    ensurePermission: async () => {
      permissionRequests += 1
      return true
    },
  }
}

describe('lorebook workspace suite controller', () => {
  test('loads books and entries once permission is granted and counts tokens', async () => {
    const host = fakeHost([entry({ id: 'a', comment: 'Alpha', content: 'hello' })])
    const controller = createWorkspaceController({
      api: host.api,
      ensurePermission: host.ensurePermission,
      initialBookId: 'book-1',
    })
    await controller.start()
    await new Promise(resolve => setTimeout(resolve, 40))
    const state = controller.getState()
    expect(state.permission).toBe('granted')
    expect(state.books.map(book => book.id)).toEqual(['book-1', 'book-2'])
    expect(state.entries.map(row => row.id)).toEqual(['a'])
    expect(Object.values(state.tokens)).toEqual([5])
    controller.dispose()
  })

  test('does not list entries when access is denied', async () => {
    const host = fakeHost([entry({ id: 'a' })])
    const controller = createWorkspaceController({
      api: host.api,
      ensurePermission: async () => false,
      initialBookId: 'book-1',
    })
    await controller.start()
    expect(controller.getState().permission).toBe('denied')
    expect(controller.getState().notice?.tone).toBe('error')
    expect(host.listCalls()).toBe(0)
    controller.dispose()
  })

  test('saving sends only the edited fields with the entry revision', async () => {
    const host = fakeHost([entry({ id: 'a', comment: 'Old', depth: 2 })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.select('a')
    controller.editDraft('comment', 'New')
    await controller.saveDraft()
    expect(host.updates).toEqual([{ id: 'a', patch: { comment: 'New' }, expectedRevision: 1 }])
    expect(controller.getState().dirty).toEqual([])
    expect(controller.getState().draft?.comment).toBe('New')
    controller.dispose()
  })

  test('a conflicting save keeps the user edits, reloads, and succeeds on retry', async () => {
    const host = fakeHost([entry({ id: 'a', comment: 'Old', depth: 2 })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.select('a')
    controller.editDraft('comment', 'Mine')
    host.setRow('a', { depth: 9 })
    await controller.saveDraft()
    let state = controller.getState()
    expect(state.notice?.text).toContain('changed elsewhere')
    expect(state.dirty).toEqual(['comment'])
    expect(state.draft?.comment).toBe('Mine')
    expect(state.draft?.depth).toBe(9)
    await controller.saveDraft()
    state = controller.getState()
    expect(state.notice?.tone).toBe('success')
    expect(host.rows().find(row => row.id === 'a')?.comment).toBe('Mine')
    expect(host.rows().find(row => row.id === 'a')?.depth).toBe(9)
    controller.dispose()
  })

  test('bulk apply writes only the edited fields to each selected entry', async () => {
    const host = fakeHost([
      entry({ id: 'a', priority: 1 }),
      entry({ id: 'b', priority: 2 }),
      entry({ id: 'c', priority: 3 }),
    ])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.setCheckedMany(['a', 'b'], true)
    controller.setBulk({ priority: '7', state: 'disabled' })
    await controller.applyBulk()
    expect(host.updates.map(update => ({ id: update.id, patch: update.patch }))).toEqual([
      { id: 'a', patch: { priority: 7, disabled: true } },
      { id: 'b', patch: { priority: 7, disabled: true } },
    ])
    expect(host.rows().find(row => row.id === 'c')?.priority).toBe(3)
    expect(controller.getState().notice?.text).toBe('Updated 2 of 2 entries.')
    expect(controller.getState().bulk).toEqual({ state: 'unchanged', type: 'unchanged', priority: '', position: '', depth: '' })
    controller.dispose()
  })

  test('bulk apply does nothing when no field is set', async () => {
    const host = fakeHost([entry({ id: 'a' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.setCheckedMany(['a'], true)
    await controller.applyBulk()
    expect(host.updates).toHaveLength(0)
    controller.dispose()
  })

  test('bulk apply is not atomic: a failure on one entry leaves the others applied', async () => {
    const host = fakeHost([entry({ id: 'a' }), entry({ id: 'b' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.setCheckedMany(['a', 'b'], true)
    controller.setBulk({ depth: '1' })
    host.failNextUpdate('database is locked')
    await controller.applyBulk()
    expect(host.rows().find(row => row.id === 'a')?.depth).toBe(4)
    expect(host.rows().find(row => row.id === 'b')?.depth).toBe(1)
    expect(controller.getState().notice?.text).toContain('1 could not be updated.')
    controller.dispose()
  })

  test('delete is two-step: arm, then confirm', async () => {
    const host = fakeHost([entry({ id: 'a' }), entry({ id: 'b' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.setCheckedMany(['a'], true)
    controller.armDelete('checked')
    expect(controller.getState().armedDelete).toBe('checked')
    expect(host.deletes).toEqual([])
    await controller.confirmDelete()
    expect(host.deletes).toEqual(['a'])
    expect(controller.getState().entries.map(row => row.id)).toEqual(['b'])
    expect(controller.getState().checkedIds).toEqual([])
    controller.dispose()
  })

  test('toggling the switch sends only the disabled flag', async () => {
    const host = fakeHost([entry({ id: 'a' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    await controller.toggleEntryState('a')
    expect(host.updates).toEqual([{ id: 'a', patch: { disabled: true }, expectedRevision: 1 }])
    expect(controller.getState().entries[0]?.disabled).toBe(true)
    controller.dispose()
  })

  test('switching books clears selection, checks and drafts', async () => {
    const host = fakeHost([entry({ id: 'a' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.select('a')
    controller.setCheckedMany(['a'], true)
    await controller.setBook('book-2')
    const state = controller.getState()
    expect(state.bookId).toBe('book-2')
    expect(state.selectedId).toBeNull()
    expect(state.checkedIds).toEqual([])
    expect(state.draft).toBeNull()
    controller.dispose()
  })

  test('a selection that disappears on reload is cleared with a notice, and the rest is kept', async () => {
    const host = fakeHost([entry({ id: 'a', comment: 'Keep' }), entry({ id: 'b' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.select('b')
    controller.setCheckedMany(['a', 'b'], true)
    host.removeRow('b')
    await controller.reload()
    const state = controller.getState()
    expect(state.selectedId).toBeNull()
    expect(state.draft).toBeNull()
    expect(state.checkedIds).toEqual(['a'])
    expect(state.notice?.text).toBe('The selected entry no longer exists in this book.')
    controller.dispose()
  })

  test('a reload keeps unsaved edits on the selected entry', async () => {
    const host = fakeHost([entry({ id: 'a', comment: 'Old' })])
    const controller = createWorkspaceController({ api: host.api, ensurePermission: host.ensurePermission, initialBookId: 'book-1' })
    await controller.start()
    controller.select('a')
    controller.editDraft('comment', 'Typed')
    host.setRow('a', { depth: 6 })
    await controller.reload()
    const state = controller.getState()
    expect(state.draft?.comment).toBe('Typed')
    expect(state.draft?.depth).toBe(6)
    expect(state.dirty).toEqual(['comment'])
    controller.dispose()
  })
})
