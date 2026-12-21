import type { SurfaceLike, SurfaceListener, SurfaceProps } from '../fallback-surface'
import type { WorkspaceApi } from './api'
import { createWorkspaceController, type WorkspaceController } from './controller'
import { mountEditorView } from './editor-view'
import { mountTableView, type ViewHandle } from './table-view'

/**
 * One suite workspace session: a single controller plus the views mounted from it.
 * The in-page surface mounts a table and an editor from one session. Host
 * workspaces create a session per open and dispose it on close.
 */

export interface SuiteSessionOptions {
  readonly doc: Document
  readonly api: WorkspaceApi
  readonly ensurePermission: () => Promise<boolean>
  readonly bookId: string | null
  readonly onBookChange?: (bookId: string) => void
}

export interface SuiteSession {
  readonly controller: WorkspaceController
  start(): Promise<void>
  setBook(bookId: string | null): void
  select(entryId: string | null): void
  mountTable(target: HTMLElement): SurfaceLike
  mountEditor(target: HTMLElement): SurfaceLike
  dispose(): void
}

const noop = (): void => undefined

function bookIdOf(props: SurfaceProps): string | null | undefined {
  if (props.bookId === null) return null
  return typeof props.bookId === 'string' ? props.bookId : undefined
}

export function createSuiteSession(options: SuiteSessionOptions): SuiteSession {
  const controller = createWorkspaceController({
    api: options.api,
    ensurePermission: options.ensurePermission,
    initialBookId: options.bookId,
  })
  const views = new Set<ViewHandle>()
  let disposed = false

  const track = (handle: ViewHandle): ViewHandle => {
    views.add(handle)
    return {
      destroy() {
        if (!views.delete(handle)) return
        handle.destroy()
      },
    }
  }

  const setBook = (bookId: string | null): void => {
    if (disposed) return
    void controller.setBook(bookId)
  }

  const select = (entryId: string | null): void => {
    if (disposed) return
    controller.select(entryId)
  }

  return {
    controller,

    start() {
      if (disposed) return Promise.resolve()
      return controller.start()
    },

    setBook,
    select,

    mountTable(target) {
      const listeners = new Set<SurfaceListener>()
      const view = track(mountTableView(target, {
        doc: options.doc,
        controller,
        onBookChange: options.onBookChange,
        onSelect: entryId => {
          for (const listener of [...listeners]) listener({ entryId })
        },
      }))
      return {
        update(props: SurfaceProps) {
          const bookId = bookIdOf(props)
          if (bookId !== undefined) setBook(bookId)
          if (typeof props.selectedEntryId === 'string') select(props.selectedEntryId)
        },
        on(event, listener) {
          if (event !== 'select') return noop
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        destroy() {
          listeners.clear()
          view.destroy()
        },
      }
    },

    mountEditor(target) {
      const view = track(mountEditorView(target, { doc: options.doc, controller }))
      return {
        update(props: SurfaceProps) {
          const bookId = bookIdOf(props)
          if (bookId !== undefined) setBook(bookId)
          if (typeof props.entryId === 'string') select(props.entryId)
        },
        on() {
          return noop
        },
        destroy() {
          view.destroy()
        },
      }
    },

    dispose() {
      if (disposed) return
      disposed = true
      for (const view of [...views]) view.destroy()
      views.clear()
      controller.dispose()
    },
  }
}
