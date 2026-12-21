import type { WorkspaceController } from './controller'
import { el } from './dom'
import { mountEditorView } from './editor-view'
import { mountTableView, type ViewHandle } from './table-view'

export type WorkspaceMode = 'half' | 'enhanced'

export interface WorkspaceViewOptions {
  readonly doc: Document
  readonly mode: WorkspaceMode
  readonly controller: WorkspaceController
  readonly onClose: () => void
  /** Half mode only: hands the current book and entry to the full-screen workspace. */
  readonly onOpenFull?: (bookId: string | null, entryId: string | null) => void
  readonly onBookChange?: (bookId: string) => void
}

/** Host-workspace shell: a header with close and full-screen actions over the table and editor. */
export function mountWorkspaceView(container: HTMLElement, options: WorkspaceViewOptions): ViewHandle {
  const { doc, controller } = options
  const title = el(doc, 'strong', { className: 'lw-workspace-title', text: 'Lorebook' })
  const actions: HTMLElement[] = []
  if (options.mode === 'half' && options.onOpenFull) {
    actions.push(el(doc, 'button', {
      attrs: { type: 'button', 'aria-label': 'Open full-screen lorebook workspace' },
      className: 'lw-button',
      text: 'Full screen',
      on: {
        click: () => {
          const state = controller.getState()
          options.onOpenFull?.(state.bookId, state.selectedId)
        },
      },
    }))
  }
  actions.push(el(doc, 'button', {
    attrs: { type: 'button', 'aria-label': 'Close lorebook workspace' },
    className: 'lw-button lw-icon',
    text: 'Close',
    on: { click: () => options.onClose() },
  }))

  const tableBox = el(doc, 'div', { className: 'lw-pane lw-pane-table', data: { lumiverseLorebookTable: 'true' } })
  const editorBox = el(doc, 'div', { className: 'lw-pane lw-pane-editor', data: { lumiverseLorebookEditor: 'true' } })
  const root = el(doc, 'section', {
    className: 'lw-suite lw-workspace',
    attrs: { role: 'region', 'aria-label': 'Lorebook workspace' },
    data: {
      lumiverseLorebookWorkspace: 'true',
      lumiverseLorebookSuite: 'workspace',
      lumiverseLorebookMode: options.mode,
    },
  }, [
    el(doc, 'header', { className: 'lw-workspace-head' }, [title, el(doc, 'div', { className: 'lw-workspace-actions' }, actions)]),
    el(doc, 'div', { className: 'lw-workspace-body' }, [tableBox, editorBox]),
  ])

  container.append(root)
  const table = mountTableView(tableBox, { doc, controller, onBookChange: options.onBookChange })
  const editor = mountEditorView(editorBox, { doc, controller })

  return {
    destroy() {
      editor.destroy()
      table.destroy()
      root.remove()
    },
  }
}
