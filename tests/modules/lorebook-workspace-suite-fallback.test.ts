import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import {
  createFallbackSurface,
  toHostSurfaceProps,
  type SurfaceLike,
  type SurfaceProps,
} from '../../src/modules/lorebook_workspace/fallback-surface'

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://lumiverse.test/' })
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
  })
})

afterEach(() => dom.window.close())

type Listener = (payload: unknown) => void

function recordingHandle(name: string, log: string[]) {
  const listeners = new Map<string, Set<Listener>>()
  const handle: SurfaceLike & { emit(event: string, payload: unknown): void } = {
    update(props: SurfaceProps) {
      log.push(`${name}.update:${String(props.tag ?? '')}`)
    },
    on(event: string, listener: Listener) {
      log.push(`${name}.on:${event}`)
      const set = listeners.get(event) ?? new Set<Listener>()
      set.add(listener)
      listeners.set(event, set)
      return () => {
        set.delete(listener)
      }
    },
    destroy() {
      log.push(`${name}.destroy`)
    },
    emit(event: string, payload: unknown) {
      for (const listener of [...(listeners.get(event) ?? [])]) listener(payload)
    },
  }
  return handle
}

function target(): HTMLElement {
  return document.createElement('div')
}

describe('lorebook workspace fallback surface', () => {
  test('mounts the core surface directly when no suite renderer is supplied', () => {
    const log: string[] = []
    const core = recordingHandle('core', log)
    const surface = createFallbackSurface({
      label: 'test',
      target: target(),
      props: { bookId: 'book-1' },
      core: () => core,
    })
    expect(surface.renderer).toBe('core')
    surface.update({ bookId: 'book-2' })
    expect(log).toContain('core.update:')
  })

  test('falls back to core and warns when the suite renderer throws while mounting', () => {
    const log: string[] = []
    const warnings: string[] = []
    const core = recordingHandle('core', log)
    let coreFallbacks = 0
    const surface = createFallbackSurface({
      label: 'the table',
      target: target(),
      props: { bookId: 'book-1' },
      suite: () => { throw new Error('boom') },
      core: () => core,
      onCoreFallback: () => { coreFallbacks += 1 },
      warn: message => warnings.push(message),
    })
    expect(surface.renderer).toBe('core')
    expect(coreFallbacks).toBe(1)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('the table')
    surface.update({ bookId: 'book-2' })
    expect(log).toContain('core.update:')
  })

  test('falls back to core, replays the latest props and warns when the suite throws during update', () => {
    const log: string[] = []
    const warnings: string[] = []
    const suite = recordingHandle('suite', log)
    suite.update = () => { throw new Error('render failed') }
    const seenProps: SurfaceProps[] = []
    const surface = createFallbackSurface({
      label: 'the workspace',
      target: target(),
      props: { state: { open: false } },
      suite: () => suite,
      core: (_target, props) => {
        seenProps.push(props)
        return recordingHandle('core', log)
      },
      warn: message => warnings.push(message),
    })
    expect(surface.renderer).toBe('suite')
    surface.update({ state: { open: true, bookId: 'book-9' } })
    expect(surface.renderer).toBe('core')
    expect(warnings).toHaveLength(1)
    expect(log).toContain('suite.destroy')
    expect(seenProps.at(-1)).toEqual({ state: { open: true, bookId: 'book-9' } })
  })

  test('keeps event subscriptions working across the swap to core', () => {
    const log: string[] = []
    const suite = recordingHandle('suite', log)
    suite.update = () => { throw new Error('render failed') }
    const core = recordingHandle('core', log)
    const surface = createFallbackSurface({
      label: 'the workspace',
      target: target(),
      props: {},
      suite: () => suite,
      core: () => core,
      warn: () => undefined,
    })
    const received: unknown[] = []
    surface.on('command', payload => received.push(payload))
    surface.update({ state: { open: true } })
    core.emit('command', { command: 'close' })
    expect(received).toEqual([{ command: 'close' }])
    expect(log).toContain('core.on:command')
  })

  test('retries the core mount on the next update when the core surface was not ready', () => {
    const log: string[] = []
    let ready = false
    const mountedWith: SurfaceProps[] = []
    const core = recordingHandle('core', log)
    const surface = createFallbackSurface({
      label: 'the editor',
      target: target(),
      props: { bookId: 'book-1' },
      core: (_target, props) => {
        mountedWith.push(props)
        return ready ? core : undefined
      },
    })
    expect(surface.renderer).toBe('core')
    ready = true
    surface.update({ entryId: 'e1' })
    expect(mountedWith).toHaveLength(2)
    expect(mountedWith.at(-1)).toEqual({ bookId: 'book-1', entryId: 'e1' })
  })

  test('destroy tears down the active handle and ignores later updates', () => {
    const log: string[] = []
    const surface = createFallbackSurface({
      label: 'test',
      target: target(),
      props: {},
      core: () => recordingHandle('core', log),
    })
    surface.destroy()
    surface.update({ bookId: 'later' })
    expect(log).toContain('core.destroy')
    expect(log.filter(entry => entry.startsWith('core.update'))).toHaveLength(0)
  })

  test('drops values the host cannot accept when converting props', () => {
    const converted = toHostSurfaceProps({
      bookId: 'book-1',
      depth: 4,
      nothing: undefined,
      callback: () => undefined,
      state: { open: true },
    })
    expect(converted).toEqual({ bookId: 'book-1', depth: 4, state: { open: true } })
  })
})
