import type {
  WorldBookEntryCreateDTO,
  WorldBookEntryUpdateDTO,
} from 'lumiverse-spindle-types'

/**
 * Pure, DOM-free model for the suite-owned lorebook renderer. Everything here is
 * unit-tested directly: host payload parsing, filtering, sorting, draft <-> patch
 * conversion, the bulk patch builder and mutation-error classification.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The entry shape the renderer reads. It is built field by field from `unknown`
 * host payloads by `parseWorkspaceEntry`, so the renderer never trusts a host type.
 * Only the fields the table, editor and bulk bar use are kept.
 */
export interface WorkspaceEntry {
  readonly id: string
  readonly world_book_id: string
  readonly comment: string
  readonly key: readonly string[]
  readonly keysecondary: readonly string[]
  readonly content: string
  readonly position: number
  readonly depth: number
  readonly role: string | null
  readonly order_value: number
  readonly priority: number
  readonly probability: number
  readonly selective: boolean
  readonly selective_logic: number
  readonly constant: boolean
  readonly vectorized: boolean
  readonly disabled: boolean
  readonly case_sensitive: boolean
  readonly match_whole_words: boolean
  readonly use_regex: boolean
  readonly prevent_recursion: boolean
  readonly exclude_recursion: boolean
  readonly created_at: number
  readonly updated_at: number
  /** Optimistic-concurrency revision. Absent when the host does not report one. */
  readonly revision?: number
}

export interface WorkspaceBook {
  readonly id: string
  readonly name: string
}

export type EntryType = 'trigger' | 'constant' | 'vector'
export type StateFilter = 'all' | 'enabled' | 'disabled'
export type TypeFilter = 'all' | EntryType
export type SortKey = 'custom' | 'order' | 'priority' | 'name' | 'created' | 'updated'

export interface EntryFilters {
  readonly query: string
  readonly type: TypeFilter
  readonly state: StateFilter
  readonly sort: SortKey
}

export const DEFAULT_ENTRY_FILTERS: EntryFilters = Object.freeze({
  query: '',
  type: 'all',
  state: 'all',
  sort: 'custom',
})

export interface LabeledOption<Value extends string | number> {
  readonly value: Value
  readonly label: string
}

export const TYPE_FILTER_OPTIONS: ReadonlyArray<LabeledOption<TypeFilter>> = [
  { value: 'all', label: 'All types' },
  { value: 'trigger', label: 'Normal' },
  { value: 'constant', label: 'Constant' },
  { value: 'vector', label: 'Vector' },
]

export const STATE_FILTER_OPTIONS: ReadonlyArray<LabeledOption<StateFilter>> = [
  { value: 'all', label: 'All states' },
  { value: 'enabled', label: 'Enabled' },
  { value: 'disabled', label: 'Disabled' },
]

export const SORT_OPTIONS: ReadonlyArray<LabeledOption<SortKey>> = [
  { value: 'custom', label: 'Custom order' },
  { value: 'order', label: 'Order value' },
  { value: 'priority', label: 'Priority' },
  { value: 'name', label: 'Name' },
  { value: 'created', label: 'Created' },
  { value: 'updated', label: 'Updated' },
]

/** Position values match the host's world-book position enum. */
export const POSITION_OPTIONS: ReadonlyArray<LabeledOption<number>> = [
  { value: 0, label: 'Before main prompt' },
  { value: 1, label: 'After main prompt' },
  { value: 2, label: "Before author's note" },
  { value: 3, label: "After author's note" },
  { value: 4, label: 'At depth' },
  { value: 7, label: 'At marker' },
  { value: 8, label: 'Outlet only' },
]

export const ROLE_OPTIONS: ReadonlyArray<LabeledOption<EntryRole>> = [
  { value: 'system', label: 'System' },
  { value: 'user', label: 'User' },
  { value: 'assistant', label: 'Assistant' },
]

export const SELECTIVE_LOGIC_OPTIONS: ReadonlyArray<LabeledOption<number>> = [
  { value: 0, label: 'Match all keys' },
  { value: 1, label: 'Not any key' },
  { value: 2, label: 'Match any key' },
  { value: 3, label: 'Not all keys' },
]

export type EntryRole = 'system' | 'user' | 'assistant'

const ENTRY_TYPE_LABELS: Readonly<Record<EntryType, string>> = {
  trigger: 'Normal',
  constant: 'Constant',
  vector: 'Vector',
}

export function assertNever(value: never): never {
  throw new Error(`Unhandled lorebook workspace value: ${String(value)}`)
}

export function positionLabel(value: number): string {
  return POSITION_OPTIONS.find(option => option.value === value)?.label ?? `Position ${value}`
}

export function entryType(entry: Pick<WorkspaceEntry, 'constant' | 'vectorized'>): EntryType {
  if (entry.constant) return 'constant'
  if (entry.vectorized) return 'vector'
  return 'trigger'
}

export function entryTypeLabel(type: EntryType): string {
  return ENTRY_TYPE_LABELS[type]
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function keyList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

export function entryTitle(entry: Pick<WorkspaceEntry, 'comment' | 'key' | 'id'>): string {
  const comment = text(entry.comment).trim()
  if (comment) return comment
  const firstKey = keyList(entry.key)[0]
  if (firstKey) return firstKey
  return 'Untitled entry'
}

export function keysText(keys: readonly string[] | undefined | null): string {
  return keyList(keys).join(', ')
}

/** Accepts commas and newlines, trims, drops empties and removes duplicates while keeping order. */
export function parseKeyList(raw: string): string[] {
  const seen = new Set<string>()
  const keys: string[] = []
  for (const piece of raw.split(/[\n,]/)) {
    const key = piece.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    keys.push(key)
  }
  return keys
}

export function searchableText(entry: WorkspaceEntry): string {
  return [
    entryTitle(entry),
    keysText(entry.key),
    keysText(entry.keysecondary),
    text(entry.content),
  ].join('\n').toLowerCase()
}

function compareTitles(left: WorkspaceEntry, right: WorkspaceEntry): number {
  return entryTitle(left).localeCompare(entryTitle(right))
}

function sortEntries(list: WorkspaceEntry[], sort: SortKey): WorkspaceEntry[] {
  switch (sort) {
    case 'custom':
      return list
    case 'order':
      return list.sort((left, right) => left.order_value - right.order_value || compareTitles(left, right))
    case 'priority':
      return list.sort((left, right) => right.priority - left.priority || left.order_value - right.order_value)
    case 'name':
      return list.sort(compareTitles)
    case 'created':
      return list.sort((left, right) => right.created_at - left.created_at)
    case 'updated':
      return list.sort((left, right) => right.updated_at - left.updated_at)
    default:
      return assertNever(sort)
  }
}

/** Filters and sorts a copy of the entries. `custom` keeps the host's own order. */
export function visibleEntries(entries: readonly WorkspaceEntry[], filters: EntryFilters): WorkspaceEntry[] {
  const query = filters.query.trim().toLowerCase()
  const matched = entries.filter(entry => {
    if (filters.type !== 'all' && entryType(entry) !== filters.type) return false
    if (filters.state === 'enabled' && entry.disabled) return false
    if (filters.state === 'disabled' && !entry.disabled) return false
    return query === '' || searchableText(entry).includes(query)
  })
  return sortEntries(matched, filters.sort)
}

/**
 * Reads one entry from a host payload. Returns null when the payload has no string
 * id. Every other field falls back to the same default a new entry would get.
 */
export function parseWorkspaceEntry(value: unknown): WorkspaceEntry | null {
  if (!isRecord(value)) return null
  const id = typeof value.id === 'string' && value.id !== '' ? value.id : null
  if (!id) return null
  return {
    id,
    world_book_id: text(value.world_book_id),
    comment: text(value.comment),
    key: keyList(value.key),
    keysecondary: keyList(value.keysecondary),
    content: text(value.content),
    position: numberOr(value.position, 0),
    depth: numberOr(value.depth, 0),
    role: typeof value.role === 'string' ? value.role : null,
    order_value: numberOr(value.order_value, 0),
    priority: numberOr(value.priority, 0),
    probability: numberOr(value.probability, 100),
    selective: value.selective === true,
    selective_logic: numberOr(value.selective_logic, 0),
    constant: value.constant === true,
    vectorized: value.vectorized === true,
    disabled: value.disabled === true,
    case_sensitive: value.case_sensitive === true,
    match_whole_words: value.match_whole_words === true,
    use_regex: value.use_regex === true,
    prevent_recursion: value.prevent_recursion === true,
    exclude_recursion: value.exclude_recursion === true,
    created_at: numberOr(value.created_at, 0),
    updated_at: numberOr(value.updated_at, 0),
    revision: isRevision(value.revision) ? value.revision : undefined,
  }
}

/** Reads one book from a host payload. Returns null when the payload has no string id. */
export function parseWorkspaceBook(value: unknown): WorkspaceBook | null {
  if (!isRecord(value)) return null
  const id = typeof value.id === 'string' && value.id !== '' ? value.id : null
  if (!id) return null
  const name = typeof value.name === 'string' && value.name.trim() !== '' ? value.name : id
  return { id, name }
}

/** Key for token-count caching. The content length and update time invalidate the cache on edits. */
export function tokenKey(entry: Pick<WorkspaceEntry, 'id' | 'updated_at' | 'content'>): string {
  return `${entry.id}:${entry.updated_at}:${text(entry.content).length}`
}

export function formatTokenCount(value: number | undefined): string {
  if (value === undefined) return '...'
  if (value < 0) return '-'
  return String(value)
}

// ---------------------------------------------------------------------------
// Editor draft
// ---------------------------------------------------------------------------

export interface EntryDraft {
  comment: string
  key: string[]
  keysecondary: string[]
  content: string
  position: number
  depth: number
  role: EntryRole
  order_value: number
  priority: number
  probability: number
  selective: boolean
  selective_logic: number
  constant: boolean
  vectorized: boolean
  disabled: boolean
  case_sensitive: boolean
  match_whole_words: boolean
  use_regex: boolean
  prevent_recursion: boolean
  exclude_recursion: boolean
}

export type DraftField = keyof EntryDraft

export const DRAFT_FIELDS: readonly DraftField[] = [
  'comment',
  'key',
  'keysecondary',
  'content',
  'position',
  'depth',
  'role',
  'order_value',
  'priority',
  'probability',
  'selective',
  'selective_logic',
  'constant',
  'vectorized',
  'disabled',
  'case_sensitive',
  'match_whole_words',
  'use_regex',
  'prevent_recursion',
  'exclude_recursion',
]

export function withField<Field extends DraftField>(
  draft: EntryDraft,
  field: Field,
  value: EntryDraft[Field],
): EntryDraft {
  return { ...draft, [field]: value }
}

function isRole(value: unknown): value is EntryRole {
  return value === 'system' || value === 'user' || value === 'assistant'
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function draftFromEntry(entry: WorkspaceEntry): EntryDraft {
  return {
    comment: text(entry.comment),
    key: keyList(entry.key),
    keysecondary: keyList(entry.keysecondary),
    content: text(entry.content),
    position: numberOr(entry.position, 0),
    depth: numberOr(entry.depth, 0),
    role: isRole(entry.role) ? entry.role : 'system',
    order_value: numberOr(entry.order_value, 0),
    priority: numberOr(entry.priority, 0),
    probability: numberOr(entry.probability, 100),
    selective: entry.selective === true,
    selective_logic: numberOr(entry.selective_logic, 0),
    constant: entry.constant === true,
    vectorized: entry.vectorized === true,
    disabled: entry.disabled === true,
    case_sensitive: entry.case_sensitive === true,
    match_whole_words: entry.match_whole_words === true,
    use_regex: entry.use_regex === true,
    prevent_recursion: entry.prevent_recursion === true,
    exclude_recursion: entry.exclude_recursion === true,
  }
}

/** Defaults for a brand-new entry. Only used for create requests. */
export function newEntryDraft(): EntryDraft {
  return {
    comment: 'New entry',
    key: [],
    keysecondary: [],
    content: '',
    position: 0,
    depth: 4,
    role: 'system',
    order_value: 100,
    priority: 10,
    probability: 100,
    selective: false,
    selective_logic: 0,
    constant: false,
    vectorized: false,
    disabled: false,
    case_sensitive: false,
    match_whole_words: false,
    use_regex: false,
    prevent_recursion: false,
    exclude_recursion: false,
  }
}

export function draftToCreateInput(draft: EntryDraft): WorldBookEntryCreateDTO {
  return {
    comment: draft.comment,
    key: [...draft.key],
    keysecondary: [...draft.keysecondary],
    content: draft.content,
    position: draft.position,
    depth: draft.depth,
    role: draft.role,
    order_value: draft.order_value,
    priority: draft.priority,
    probability: draft.probability,
    selective: draft.selective,
    selective_logic: draft.selective_logic,
    constant: draft.constant,
    vectorized: draft.vectorized,
    disabled: draft.disabled,
    case_sensitive: draft.case_sensitive,
    match_whole_words: draft.match_whole_words,
    use_regex: draft.use_regex,
    prevent_recursion: draft.prevent_recursion,
    exclude_recursion: draft.exclude_recursion,
  }
}

/** Only the fields the user edited are sent. Untouched fields never reach the host. */
export function buildDraftPatch(draft: EntryDraft, dirty: ReadonlySet<DraftField>): WorldBookEntryUpdateDTO {
  const patch: WorldBookEntryUpdateDTO = {}
  if (dirty.has('comment')) patch.comment = draft.comment
  if (dirty.has('key')) patch.key = [...draft.key]
  if (dirty.has('keysecondary')) patch.keysecondary = [...draft.keysecondary]
  if (dirty.has('content')) patch.content = draft.content
  if (dirty.has('position')) patch.position = draft.position
  if (dirty.has('depth')) patch.depth = draft.depth
  if (dirty.has('role')) patch.role = draft.role
  if (dirty.has('order_value')) patch.order_value = draft.order_value
  if (dirty.has('priority')) patch.priority = draft.priority
  if (dirty.has('probability')) patch.probability = draft.probability
  if (dirty.has('selective')) patch.selective = draft.selective
  if (dirty.has('selective_logic')) patch.selective_logic = draft.selective_logic
  if (dirty.has('constant')) patch.constant = draft.constant
  if (dirty.has('vectorized')) patch.vectorized = draft.vectorized
  if (dirty.has('disabled')) patch.disabled = draft.disabled
  if (dirty.has('case_sensitive')) patch.case_sensitive = draft.case_sensitive
  if (dirty.has('match_whole_words')) patch.match_whole_words = draft.match_whole_words
  if (dirty.has('use_regex')) patch.use_regex = draft.use_regex
  if (dirty.has('prevent_recursion')) patch.prevent_recursion = draft.prevent_recursion
  if (dirty.has('exclude_recursion')) patch.exclude_recursion = draft.exclude_recursion
  return patch
}

function isInteger(value: number): boolean {
  return Number.isInteger(value)
}

/** Returns the first problem with the edited fields, or null when they can be saved. */
export function validateDraft(draft: EntryDraft, dirty: ReadonlySet<DraftField>): string | null {
  if (dirty.has('position') && !POSITION_OPTIONS.some(option => option.value === draft.position)) {
    return 'Choose a valid position.'
  }
  if (dirty.has('depth') && (!isInteger(draft.depth) || draft.depth < 0)) {
    return 'Depth must be a whole number of 0 or more.'
  }
  if (dirty.has('order_value') && !isInteger(draft.order_value)) return 'Order must be a whole number.'
  if (dirty.has('priority') && !isInteger(draft.priority)) return 'Priority must be a whole number.'
  if (dirty.has('probability') && (!Number.isFinite(draft.probability) || draft.probability < 0 || draft.probability > 100)) {
    return 'Probability must be between 0 and 100.'
  }
  if (dirty.has('selective_logic') && !SELECTIVE_LOGIC_OPTIONS.some(option => option.value === draft.selective_logic)) {
    return 'Choose a valid selective logic.'
  }
  return null
}

// ---------------------------------------------------------------------------
// Bulk apply
// ---------------------------------------------------------------------------

export type BulkState = 'unchanged' | 'enabled' | 'disabled'
export type BulkType = 'unchanged' | EntryType

/** Text fields hold '' when untouched. `position` uses '' as its "unchanged" option. */
export interface BulkForm {
  readonly state: BulkState
  readonly type: BulkType
  readonly priority: string
  readonly position: string
  readonly depth: string
}

export const EMPTY_BULK_FORM: BulkForm = Object.freeze({
  state: 'unchanged',
  type: 'unchanged',
  priority: '',
  position: '',
  depth: '',
})

function readWholeNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? Math.trunc(value) : null
}

/** Sparse patch: only the fields the user set. An empty result means Apply must stay disabled. */
export function buildBulkPatch(form: BulkForm): WorldBookEntryUpdateDTO {
  const patch: WorldBookEntryUpdateDTO = {}
  const priority = readWholeNumber(form.priority)
  if (priority !== null) patch.priority = priority
  const depth = readWholeNumber(form.depth)
  if (depth !== null) patch.depth = Math.max(0, depth)
  const position = readWholeNumber(form.position)
  if (position !== null) patch.position = position
  if (form.type !== 'unchanged') {
    patch.constant = form.type === 'constant'
    patch.vectorized = form.type === 'vector'
  }
  if (form.state === 'enabled') patch.disabled = false
  if (form.state === 'disabled') patch.disabled = true
  return patch
}

export function patchIsEmpty(patch: WorldBookEntryUpdateDTO): boolean {
  return Object.keys(patch).length === 0
}

// ---------------------------------------------------------------------------
// Mutation errors
// ---------------------------------------------------------------------------

export type MutationFailureKind = 'conflict' | 'precondition' | 'failed'

export interface MutationFailure {
  readonly kind: MutationFailureKind
  readonly message: string
}

/**
 * REST failures carry a `code` property (see `rest.ts`). The Spindle worker surfaces
 * host errors as `Error(message)` only, so the code is also recognised from the
 * message text. A conflict means the entry changed since it was read.
 */
export function classifyMutationError(error: unknown): MutationFailure {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const code = isRecord(error) && typeof error.code === 'string' ? error.code : ''
  if (code === 'WORLD_BOOK_ENTRY_CONFLICT' || /WORLD_BOOK_ENTRY_CONFLICT|changed since revision/i.test(raw)) {
    return { kind: 'conflict', message: 'This entry changed elsewhere. The latest version was reloaded.' }
  }
  if (code === 'WORLD_BOOK_ENTRY_REVISION_INVALID' || /WORLD_BOOK_ENTRY_REVISION_INVALID/i.test(raw)) {
    return { kind: 'precondition', message: 'The entry revision could not be checked. The latest version was reloaded.' }
  }
  return { kind: 'failed', message: raw.trim() || 'The change could not be saved.' }
}

export function isRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}
