import type { WorkspaceController, WorkspaceState } from './controller'
import type { ViewHandle } from './table-view'
import {
  entryTitle,
  formatTokenCount,
  parseKeyList,
  POSITION_OPTIONS,
  ROLE_OPTIONS,
  SELECTIVE_LOGIC_OPTIONS,
  tokenKey,
  type DraftField,
  type EntryDraft,
  type EntryRole,
  type EntryType,
} from './model'
import { clearChildren, el, syncChecked, syncOptions, syncValue, type Child } from './dom'

export interface EditorViewOptions {
  readonly doc: Document
  readonly controller: WorkspaceController
}

type TextControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement

/** Form controls keyed by draft field. The Type select stands for both `constant` and `vectorized`. */
interface FormRefs {
  readonly heading: HTMLElement
  readonly dirtyBadge: HTMLElement
  readonly tokenNote: HTMLElement
  readonly notice: HTMLElement
  readonly save: HTMLButtonElement
  readonly discard: HTMLButtonElement
  readonly remove: HTMLButtonElement
  readonly wrappers: ReadonlyArray<readonly [DraftField, HTMLElement]>
  readonly comment: HTMLInputElement
  readonly key: HTMLTextAreaElement
  readonly keysecondary: HTMLTextAreaElement
  readonly content: HTMLTextAreaElement
  readonly position: HTMLSelectElement
  readonly depth: HTMLInputElement
  readonly role: HTMLSelectElement
  readonly order: HTMLInputElement
  readonly priority: HTMLInputElement
  readonly probability: HTMLInputElement
  readonly type: HTMLSelectElement
  readonly enabled: HTMLInputElement
  readonly selective: HTMLInputElement
  readonly selectiveLogic: HTMLSelectElement
  readonly caseSensitive: HTMLInputElement
  readonly matchWhole: HTMLInputElement
  readonly useRegex: HTMLInputElement
  readonly preventRecursion: HTMLInputElement
  readonly excludeRecursion: HTMLInputElement
}

const TYPE_OPTIONS: ReadonlyArray<{ value: EntryType; label: string }> = [
  { value: 'trigger', label: 'Normal' },
  { value: 'constant', label: 'Constant' },
  { value: 'vector', label: 'Vector' },
]

function readNumber(raw: string): number {
  const trimmed = raw.trim()
  return trimmed === '' ? Number.NaN : Number(trimmed)
}

function numberText(value: number): string {
  return Number.isFinite(value) ? String(value) : ''
}

function typeValue(draft: EntryDraft): EntryType {
  if (draft.constant) return 'constant'
  if (draft.vectorized) return 'vector'
  return 'trigger'
}

function wrap(doc: Document, name: DraftField, label: string, control: TextControl): HTMLElement {
  return el(doc, 'label', { className: 'lw-field', data: { field: name } }, [
    el(doc, 'span', { className: 'lw-field-label', text: label }),
    control,
  ])
}

function check(doc: Document, name: DraftField, label: string, input: HTMLInputElement): HTMLElement {
  return el(doc, 'label', { className: 'lw-check', data: { field: name } }, [input, el(doc, 'span', { text: label })])
}

function section(doc: Document, title: string, children: readonly Child[]): HTMLElement {
  return el(doc, 'details', { className: 'lw-section', attrs: { open: '' } }, [
    el(doc, 'summary', { text: title }),
    el(doc, 'div', { className: 'lw-section-body' }, children),
  ])
}

function buildForm(doc: Document, controller: WorkspaceController): { root: HTMLElement; refs: FormRefs } {
  const c = controller

  const heading = el(doc, 'h3', { className: 'lw-editor-title' })
  const dirtyBadge = el(doc, 'span', { className: 'lw-dirty' })
  const tokenNote = el(doc, 'span', { className: 'lw-token-note' })

  const comment: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'text', 'aria-label': 'Entry title' },
    on: { input: () => c.editDraft('comment', comment.value) },
  })
  const key: HTMLTextAreaElement = el(doc, 'textarea', {
    attrs: { rows: '2', 'aria-label': 'Primary keys' },
    on: { input: () => c.editDraft('key', parseKeyList(key.value)) },
  })
  const keysecondary: HTMLTextAreaElement = el(doc, 'textarea', {
    attrs: { rows: '2', 'aria-label': 'Secondary keys' },
    on: { input: () => c.editDraft('keysecondary', parseKeyList(keysecondary.value)) },
  })
  const content: HTMLTextAreaElement = el(doc, 'textarea', {
    attrs: { rows: '9', 'aria-label': 'Content' },
    className: 'lw-content',
    on: { input: () => c.editDraft('content', content.value) },
  })
  const position: HTMLSelectElement = el(doc, 'select', {
    attrs: { 'aria-label': 'Position' },
    on: { change: () => c.editDraft('position', Number(position.value)) },
  })
  syncOptions(position, POSITION_OPTIONS.map(option => ({ value: String(option.value), label: option.label })))
  const depth: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'number', min: '0', step: '1', 'aria-label': 'Depth' },
    on: { input: () => c.editDraft('depth', readNumber(depth.value)) },
  })
  const role: HTMLSelectElement = el(doc, 'select', {
    attrs: { 'aria-label': 'Role' },
    on: { change: () => c.editDraft('role', role.value as EntryRole) },
  })
  syncOptions(role, ROLE_OPTIONS.map(option => ({ value: option.value, label: option.label })))
  const order: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'number', step: '1', 'aria-label': 'Order' },
    on: { input: () => c.editDraft('order_value', readNumber(order.value)) },
  })
  const priority: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'number', step: '1', 'aria-label': 'Priority' },
    on: { input: () => c.editDraft('priority', readNumber(priority.value)) },
  })
  const probability: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'number', min: '0', max: '100', step: '1', 'aria-label': 'Probability' },
    on: { input: () => c.editDraft('probability', readNumber(probability.value)) },
  })
  const type: HTMLSelectElement = el(doc, 'select', {
    attrs: { 'aria-label': 'Entry type' },
    on: {
      change: () => {
        const next = type.value as EntryType
        c.editDraft('constant', next === 'constant')
        c.editDraft('vectorized', next === 'vector')
      },
    },
  })
  syncOptions(type, TYPE_OPTIONS)

  // The enabled switch is inverted: the draft stores `disabled`.
  const enabled: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Entry enabled' },
    on: { change: () => c.editDraft('disabled', !enabled.checked) },
  })
  const selective: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Selective' },
    on: { change: () => c.editDraft('selective', selective.checked) },
  })
  const selectiveLogic: HTMLSelectElement = el(doc, 'select', {
    attrs: { 'aria-label': 'Selective logic' },
    on: { change: () => c.editDraft('selective_logic', Number(selectiveLogic.value)) },
  })
  syncOptions(selectiveLogic, SELECTIVE_LOGIC_OPTIONS.map(option => ({ value: String(option.value), label: option.label })))
  const caseSensitive: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Case sensitive' },
    on: { change: () => c.editDraft('case_sensitive', caseSensitive.checked) },
  })
  const matchWhole: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Match whole words' },
    on: { change: () => c.editDraft('match_whole_words', matchWhole.checked) },
  })
  const useRegex: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Use regex' },
    on: { change: () => c.editDraft('use_regex', useRegex.checked) },
  })
  const preventRecursion: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Prevent recursion' },
    on: { change: () => c.editDraft('prevent_recursion', preventRecursion.checked) },
  })
  const excludeRecursion: HTMLInputElement = el(doc, 'input', {
    attrs: { type: 'checkbox', 'aria-label': 'Exclude from recursion' },
    on: { change: () => c.editDraft('exclude_recursion', excludeRecursion.checked) },
  })

  const notice = el(doc, 'div', { className: 'lw-notice', attrs: { role: 'status' } })
  const save: HTMLButtonElement = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button lw-primary',
    text: 'Save changes',
    on: { click: () => void c.saveDraft() },
  })
  const discard: HTMLButtonElement = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button',
    text: 'Discard',
    on: { click: () => c.discardDraft() },
  })
  const remove: HTMLButtonElement = el(doc, 'button', {
    attrs: { type: 'button' },
    className: 'lw-button lw-danger',
    text: 'Delete entry',
    on: {
      click: () => {
        if (c.getState().armedDelete === 'selected') void c.confirmDelete()
        else c.armDelete('selected')
      },
    },
  })

  const wrappers: Array<readonly [DraftField, HTMLElement]> = []
  const textField = (name: DraftField, label: string, control: TextControl): HTMLElement => {
    const node = wrap(doc, name, label, control)
    wrappers.push([name, node])
    return node
  }
  const checkField = (name: DraftField, label: string, input: HTMLInputElement): HTMLElement => {
    const node = check(doc, name, label, input)
    wrappers.push([name, node])
    return node
  }
  const row = (nodes: readonly Child[]): HTMLElement => el(doc, 'div', { className: 'lw-grid' }, nodes)

  const typeWrapper = wrap(doc, 'constant', 'Type', type)
  wrappers.push(['constant', typeWrapper])

  const root = el(doc, 'div', { className: 'lw-form' }, [
    el(doc, 'header', { className: 'lw-editor-head' }, [
      heading,
      el(doc, 'span', { className: 'lw-editor-meta' }, [dirtyBadge, tokenNote]),
    ]),
    section(doc, 'Keys and content', [
      textField('comment', 'Title', comment),
      textField('key', 'Primary keys', key),
      textField('keysecondary', 'Secondary keys', keysecondary),
      el(doc, 'p', { className: 'lw-hint', text: 'Keys accept commas or new lines.' }),
      textField('content', 'Content', content),
    ]),
    section(doc, 'Placement', [
      row([
        textField('position', 'Position', position),
        textField('depth', 'Depth', depth),
        textField('role', 'Role', role),
      ]),
      row([
        textField('order_value', 'Order', order),
        textField('priority', 'Priority', priority),
        textField('probability', 'Probability', probability),
      ]),
    ]),
    section(doc, 'Activation', [
      typeWrapper,
      checkField('disabled', 'Enabled', enabled),
      checkField('selective', 'Selective', selective),
      textField('selective_logic', 'Selective logic', selectiveLogic),
      checkField('case_sensitive', 'Case sensitive', caseSensitive),
      checkField('match_whole_words', 'Match whole words', matchWhole),
      checkField('use_regex', 'Use regex', useRegex),
      checkField('prevent_recursion', 'Prevent recursion', preventRecursion),
      checkField('exclude_recursion', 'Exclude from recursion', excludeRecursion),
    ]),
    notice,
    el(doc, 'footer', { className: 'lw-editor-foot' }, [save, discard, remove]),
  ])

  return {
    root,
    refs: {
      heading,
      dirtyBadge,
      tokenNote,
      notice,
      save,
      discard,
      remove,
      wrappers,
      comment,
      key,
      keysecondary,
      content,
      position,
      depth,
      role,
      order,
      priority,
      probability,
      type,
      enabled,
      selective,
      selectiveLogic,
      caseSensitive,
      matchWhole,
      useRegex,
      preventRecursion,
      excludeRecursion,
    },
  }
}

function isDirty(dirty: ReadonlySet<DraftField>, name: DraftField): boolean {
  if (dirty.has(name)) return true
  return name === 'constant' && dirty.has('vectorized')
}

function syncForm(refs: FormRefs, state: WorkspaceState): void {
  const draft = state.draft
  if (!draft) return
  const dirty = new Set(state.dirty)
  const entry = state.entries.find(candidate => candidate.id === state.selectedId)

  syncValue(refs.comment, draft.comment)
  syncValue(refs.key, draft.key.join(', '))
  syncValue(refs.keysecondary, draft.keysecondary.join(', '))
  syncValue(refs.content, draft.content)
  syncValue(refs.position, String(draft.position))
  syncValue(refs.depth, numberText(draft.depth))
  syncValue(refs.role, draft.role)
  syncValue(refs.order, numberText(draft.order_value))
  syncValue(refs.priority, numberText(draft.priority))
  syncValue(refs.probability, numberText(draft.probability))
  syncValue(refs.type, typeValue(draft))
  syncChecked(refs.enabled, !draft.disabled)
  syncChecked(refs.selective, draft.selective)
  syncValue(refs.selectiveLogic, String(draft.selective_logic))
  syncChecked(refs.caseSensitive, draft.case_sensitive)
  syncChecked(refs.matchWhole, draft.match_whole_words)
  syncChecked(refs.useRegex, draft.use_regex)
  syncChecked(refs.preventRecursion, draft.prevent_recursion)
  syncChecked(refs.excludeRecursion, draft.exclude_recursion)

  for (const [name, wrapper] of refs.wrappers) {
    wrapper.dataset.dirty = isDirty(dirty, name) ? 'true' : 'false'
  }

  refs.heading.textContent = draft.comment.trim() || (entry ? entryTitle(entry) : 'Untitled entry')
  refs.dirtyBadge.textContent = dirty.size > 0 ? `${dirty.size} unsaved ${dirty.size === 1 ? 'change' : 'changes'}` : 'All changes saved'
  refs.tokenNote.textContent = entry ? `${formatTokenCount(state.tokens[tokenKey(entry)])} tokens` : ''

  refs.save.disabled = state.busy || dirty.size === 0 || state.permission !== 'granted'
  refs.discard.disabled = state.busy || dirty.size === 0
  refs.remove.disabled = state.busy
  refs.remove.textContent = state.armedDelete === 'selected' ? 'Confirm delete' : 'Delete entry'
  refs.notice.textContent = state.notice?.text ?? ''
  refs.notice.dataset.tone = state.notice?.tone ?? ''
}

/** Editor for the selected entry. The form is built once per selection and then only synced. */
export function mountEditorView(container: HTMLElement, options: EditorViewOptions): ViewHandle {
  const { doc, controller } = options
  const root = el(doc, 'section', {
    className: 'lw-suite lw-editor',
    data: { lumiverseLorebookEditor: 'true', lumiverseLorebookSuite: 'editor' },
  })
  let builtKey: string | null = null
  let refs: FormRefs | null = null

  const placeholder = (state: WorkspaceState): string => {
    if (state.permission === 'denied') return 'World book access is required to edit entries.'
    if (!state.selectedId) return 'Select an entry to edit it, or create a new one.'
    return 'Loading entry...'
  }

  const render = (): void => {
    const state = controller.getState()
    const key = !state.selectedId
      ? 'none'
      : state.draft ? `form:${state.selectedId}` : `pending:${state.selectedId}`
    if (key !== builtKey) {
      builtKey = key
      refs = null
      clearChildren(root)
      if (state.selectedId && state.draft) {
        const built = buildForm(doc, controller)
        refs = built.refs
        root.append(built.root)
      } else {
        root.append(el(doc, 'p', { className: 'lw-placeholder', text: placeholder(state) }))
      }
    }
    if (refs) syncForm(refs, state)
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
