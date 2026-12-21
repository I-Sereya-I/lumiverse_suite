import type { SurfaceLike, SurfaceListener, SurfaceProps } from '../fallback-surface'
import type { SuiteSession } from './session'
import { mountWorkspaceView, type WorkspaceMode } from './workspace-view'
import type { ViewHandle } from './table-view'

/**
 * Suite renderer for the half and full-screen host workspaces. It implements the
 * same surface contract the core host surface does: `update(props)` opens and closes
 * the workspace, and the close command is emitted as
 * `{ command: 'close', ownerToken, generation, invocationId }`, which the index
 * matches against the current invocation.
 */

export interface SuiteHostWorkspaceOptions {
  readonly target: HTMLElement
  readonly mode: WorkspaceMode
  readonly createSession: (bookId: string | null) => SuiteSession
  readonly onOpenFull?: (bookId: string | null, entryId: string | null) => void
  readonly onBookChange?: (bookId: string) => void
  /** Shows or hides the surrounding container, for example the full-screen overlay. */
  readonly setVisible?: (visible: boolean) => void
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface OpenInvocation {
  readonly ownerToken: unknown
  readonly generation: unknown
  readonly invocationId: unknown
}

export function createSuiteHostWorkspace(options: SuiteHostWorkspaceOptions): SurfaceLike & { destroy(): void } {
  const commandListeners = new Set<SurfaceListener>()
  let session: SuiteSession | undefined
  let sessionBook: string | null = null
  let view: ViewHandle | undefined
  let openInvocation: OpenInvocation | undefined
  let destroyed = false

  const teardown = (): void => {
    try { view?.destroy() } catch { /* the host node may already be gone */ }
    view = undefined
    try { session?.dispose() } catch { /* best effort */ }
    session = undefined
    sessionBook = null
  }

  const closeView = (): void => {
    openInvocation = undefined
    teardown()
    options.setVisible?.(false)
  }

  const openView = (bookId: string | null, entryId: string | null, invocation: OpenInvocation): void => {
    if (!session) {
      const created = options.createSession(bookId)
      const doc = options.target.ownerDocument
      if (!doc) throw new Error('lorebook_workspace: the host workspace has no owner document')
      session = created
      sessionBook = bookId
      view = mountWorkspaceView(options.target, {
        doc,
        mode: options.mode,
        controller: created.controller,
        onClose: () => requestClose(),
        onOpenFull: options.onOpenFull,
        onBookChange: id => {
          sessionBook = id
          options.onBookChange?.(id)
        },
      })
      void created.start()
    } else if (bookId !== sessionBook) {
      sessionBook = bookId
      session.setBook(bookId)
    }
    if (entryId) session.select(entryId)
    openInvocation = invocation
    options.setVisible?.(true)
  }

  const requestClose = (): void => {
    const invocation = openInvocation
    if (invocation) {
      for (const listener of [...commandListeners]) {
        listener({
          command: 'close',
          ownerToken: invocation.ownerToken,
          generation: invocation.generation,
          invocationId: invocation.invocationId,
        })
      }
    }
    closeView()
  }

  return {
    update(props: SurfaceProps) {
      if (destroyed) return
      const state = isRecord(props.state) ? props.state : undefined
      if (!state) return
      if (state.open !== true) {
        closeView()
        return
      }
      const bookId = typeof state.bookId === 'string' ? state.bookId : null
      const entryId = typeof state.entryId === 'string' ? state.entryId : null
      openView(bookId, entryId, {
        ownerToken: props.ownerToken,
        generation: props.generation,
        invocationId: state.invocationId,
      })
    },

    on(event, listener) {
      if (event !== 'command') return () => undefined
      commandListeners.add(listener)
      return () => {
        commandListeners.delete(listener)
      }
    },

    destroy() {
      if (destroyed) return
      destroyed = true
      commandListeners.clear()
      closeView()
    },
  }
}
