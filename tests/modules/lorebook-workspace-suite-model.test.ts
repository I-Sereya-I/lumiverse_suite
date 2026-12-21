import { describe, expect, test } from 'bun:test'

import {
  buildBulkPatch,
  buildDraftPatch,
  classifyMutationError,
  draftFromEntry,
  draftToCreateInput,
  DEFAULT_ENTRY_FILTERS,
  entryType,
  entryTitle,
  formatTokenCount,
  newEntryDraft,
  parseKeyList,
  patchIsEmpty,
  validateDraft,
  visibleEntries,
  EMPTY_BULK_FORM,
  type DraftField,
  type WorkspaceEntry,
} from '../../src/modules/lorebook_workspace/suite/model'
import {
  DEFAULT_LOREBOOK_WORKSPACE_RENDERER,
  LOREBOOK_WORKSPACE_RENDERER_SETTINGS_KEY,
  normalizeLorebookWorkspaceRenderer,
} from '../../src/modules/lorebook_workspace/types'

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

describe('lorebook workspace suite model', () => {
  test('classifies entries into normal, constant and vector types', () => {
    expect(entryType(entry({ id: 'a' }))).toBe('trigger')
    expect(entryType(entry({ id: 'b', constant: true }))).toBe('constant')
    expect(entryType(entry({ id: 'c', vectorized: true }))).toBe('vector')
  })

  test('falls back from title to first key to a placeholder', () => {
    expect(entryTitle(entry({ id: 'a', comment: '  Lore  ' }))).toBe('Lore')
    expect(entryTitle(entry({ id: 'b', key: ['dragon'] }))).toBe('dragon')
    expect(entryTitle(entry({ id: 'c' }))).toBe('Untitled entry')
  })

  test('parses key lists by comma or newline and drops duplicates and blanks', () => {
    expect(parseKeyList(' fire, water\n\nfire ,, air ')).toEqual(['fire', 'water', 'air'])
    expect(parseKeyList('   ')).toEqual([])
  })

  test('searches title, keys and content, and combines type and state filters', () => {
    const entries = [
      entry({ id: 'a', comment: 'Castle', key: ['stone'], order_value: 20 }),
      entry({ id: 'b', comment: 'Tavern', content: 'a warm castle inn', constant: true, order_value: 10 }),
      entry({ id: 'c', comment: 'Forest', vectorized: true, disabled: true, order_value: 30 }),
    ]
    expect(visibleEntries(entries, { ...DEFAULT_ENTRY_FILTERS, query: 'CASTLE' }).map(item => item.id))
      .toEqual(['a', 'b'])
    expect(visibleEntries(entries, { ...DEFAULT_ENTRY_FILTERS, type: 'vector' }).map(item => item.id))
      .toEqual(['c'])
    expect(visibleEntries(entries, { ...DEFAULT_ENTRY_FILTERS, state: 'disabled' }).map(item => item.id))
      .toEqual(['c'])
    expect(visibleEntries(entries, { ...DEFAULT_ENTRY_FILTERS, sort: 'order' }).map(item => item.id))
      .toEqual(['b', 'a', 'c'])
    expect(visibleEntries(entries, DEFAULT_ENTRY_FILTERS).map(item => item.id)).toEqual(['a', 'b', 'c'])
  })

  test('sends only the fields the user edited, with the entry revision as a precondition source', () => {
    const original = entry({ id: 'a', comment: 'Old', depth: 2, revision: 7 })
    const draft = { ...draftFromEntry(original), comment: 'New' }
    const patch = buildDraftPatch(draft, new Set<DraftField>(['comment']))
    expect(patch).toEqual({ comment: 'New' })
    expect(patchIsEmpty(buildDraftPatch(draft, new Set<DraftField>()))).toBe(true)
  })

  test('creates entries from the defaults with every creatable field', () => {
    const input = draftToCreateInput(newEntryDraft())
    expect(input.comment).toBe('New entry')
    expect(input.order_value).toBe(100)
    expect(input.depth).toBe(4)
    expect(Object.keys(input)).toContain('selective_logic')
  })

  test('validates only the edited numeric fields', () => {
    const draft = { ...newEntryDraft(), depth: -1 }
    expect(validateDraft(draft, new Set<DraftField>(['depth']))).toBe('Depth must be a whole number of 0 or more.')
    expect(validateDraft(draft, new Set<DraftField>(['comment']))).toBeNull()
    expect(validateDraft({ ...draft, probability: 150 }, new Set<DraftField>(['probability'])))
      .toBe('Probability must be between 0 and 100.')
  })

  test('bulk patch carries only the fields the user set', () => {
    expect(buildBulkPatch(EMPTY_BULK_FORM)).toEqual({})
    expect(buildBulkPatch({ ...EMPTY_BULK_FORM, priority: '5' })).toEqual({ priority: 5 })
    expect(buildBulkPatch({ ...EMPTY_BULK_FORM, depth: '-3' })).toEqual({ depth: 0 })
    expect(buildBulkPatch({ ...EMPTY_BULK_FORM, position: '4', state: 'disabled' }))
      .toEqual({ position: 4, disabled: true })
    expect(buildBulkPatch({ ...EMPTY_BULK_FORM, type: 'vector' })).toEqual({ constant: false, vectorized: true })
    expect(buildBulkPatch({ ...EMPTY_BULK_FORM, state: 'enabled' })).toEqual({ disabled: false })
  })

  test('classifies conflicts and revision preconditions from worker error messages', () => {
    expect(classifyMutationError(new Error('World book entry e1 changed since revision 2; current revision is 3')).kind)
      .toBe('conflict')
    expect(classifyMutationError(new Error('WORLD_BOOK_ENTRY_REVISION_INVALID')).kind).toBe('precondition')
    expect(classifyMutationError(new Error('disk on fire'))).toEqual({ kind: 'failed', message: 'disk on fire' })
    expect(classifyMutationError('nope').kind).toBe('failed')
  })

  test('formats token counts with placeholders for pending and failed counts', () => {
    expect(formatTokenCount(undefined)).toBe('...')
    expect(formatTokenCount(-1)).toBe('-')
    expect(formatTokenCount(42)).toBe('42')
  })

  test('normalizes the renderer setting and defaults to core; only an explicit suite opts in', () => {
    expect(LOREBOOK_WORKSPACE_RENDERER_SETTINGS_KEY).toBe('lorebook_workspace:renderer')
    expect(DEFAULT_LOREBOOK_WORKSPACE_RENDERER).toBe('core')
    expect(normalizeLorebookWorkspaceRenderer(undefined)).toBe('core')
    expect(normalizeLorebookWorkspaceRenderer('garbage')).toBe('core')
    expect(normalizeLorebookWorkspaceRenderer('suite')).toBe('suite')
    expect(normalizeLorebookWorkspaceRenderer('core')).toBe('core')
  })
})
