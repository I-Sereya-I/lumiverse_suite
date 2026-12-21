import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { anchorVariantRect, resizeVariantRect, resolveOpenRect } from '../../src/modules/connections_picker/geometry'
import { createConnectionsPickerHostAdapter } from '../../src/modules/connections_picker/host-adapter'
import { attachResizeGrip } from '../../src/modules/connections_picker/resize-grip'
import { CONNECTIONS_PICKER_CSS } from '../../src/modules/connections_picker/styles'
import type { ConnectionsPickerRect } from '../../src/modules/connections_picker/types'

let dom: JSDOM

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>')
  Object.assign(globalThis, { document: dom.window.document, window: dom.window })
})

afterEach(() => dom.window.close())

const VIEWPORT = { width: 1280, height: 800 }
const rect = (x: number, y: number, width: number, height: number): ConnectionsPickerRect => ({ x, y, width, height })

describe('compact anchoring (core placement)', () => {
  test('sits above the anchor, matches its width and centres on it', () => {
    expect(anchorVariantRect(rect(0, 0, 520, 360), VIEWPORT, { left: 600, top: 700, width: 240, height: 40 }))
      .toEqual(rect(540, 340, 360, 360))
  })

  test('drops below the anchor when there is no room above and the anchor height is known', () => {
    expect(anchorVariantRect(rect(0, 0, 520, 360), VIEWPORT, { left: 600, top: 20, width: 240, height: 40 }))
      .toEqual(rect(540, 60, 360, 360))
  })

  test('clamps to the top edge when neither above nor below fits', () => {
    expect(anchorVariantRect(rect(0, 0, 520, 360), { width: 1280, height: 300 }, { left: 600, top: 20, width: 240 }))
      .toEqual(rect(540, 0, 360, 300))
  })

  test('resolveOpenRect anchors the compact variant and fits the others to the viewport', () => {
    const anchor = { left: 600, top: 700, width: 240, height: 40 }
    expect(resolveOpenRect({ variant: 'A', remembered: undefined, viewport: VIEWPORT, anchor })).toEqual(rect(540, 340, 360, 360))
    expect(resolveOpenRect({ variant: 'B', remembered: undefined, viewport: VIEWPORT, anchor })).toEqual(rect(210, 120, 860, 560))
  })
})

describe('resizing', () => {
  test('grows from the bottom-right corner and keeps the origin', () => {
    expect(resizeVariantRect(rect(100, 100, 400, 300), 200, 10, 'A', VIEWPORT)).toEqual(rect(100, 100, 600, 310))
  })

  test('clamps to the variant minimums', () => {
    expect(resizeVariantRect(rect(100, 100, 400, 300), -500, -500, 'A', VIEWPORT)).toEqual(rect(100, 100, 360, 220))
  })

  test('clamps to the space left in the viewport from the origin', () => {
    expect(resizeVariantRect(rect(900, 0, 300, 300), 1000, 0, 'A', VIEWPORT).width).toBe(380)
  })
})

describe('host shapes the adapter depends on', () => {
  const composerRect = { x: 10, y: 20, width: 300, height: 50 }

  function makeContext(options: { withLauncher?: boolean; withToLayoutPx?: boolean } = {}) {
    const doc = dom.window.document
    // The chat_actions mount sits inside the composer when the chat is open; otherwise it is detached.
    const actionsSlot = doc.createElement('span')
    const detachedSlot = doc.createElement('span')
    if (options.withLauncher !== false) {
      const composer = doc.createElement('div')
      composer.dataset.component = 'InputArea'
      const launcher = doc.createElement('button')
      launcher.dataset.lumiverseConnectionsLauncher = 'true'
      composer.append(launcher, actionsSlot)
      doc.body.append(composer)
    }
    const actions: Array<Record<string, unknown>> = []
    const geometry: Record<string, unknown> = {
      layoutViewportSize: () => ({ width: 1000, height: 700 }),
      // Real host returns { x, y, width, height } (frontend-context.ts), not DOMRect's left/top.
      layoutElementRect: () => ({ ...composerRect }),
    }
    if (options.withToLayoutPx !== false) geometry.toLayoutPx = (renderedPx: number) => renderedPx * 2
    const ctx = {
      connections: {
        // The real host returns the array synchronously.
        list: () => [{
          id: 'p1',
          name: 'Work',
          provider: 'openai',
          model: 'gpt-4o',
          apiKey: 'sk-secret-value',
          baseUrl: 'https://example.invalid',
          metadata: { tagIds: ['t1'], favoriteModels: ['gpt-4o'] },
        }],
        setActiveAcknowledged: async () => undefined,
      },
      state: {
        get: () => ({ activeProfileId: 'p1' }),
        subscribe: () => () => undefined,
      },
      ui: {
        geometry,
        mount: (point: string) => (point === 'chat_actions' && options.withLauncher !== false ? actionsSlot : detachedSlot),
        registerInputBarAction: (actionOptions: Record<string, unknown>) => {
          actions.push(actionOptions)
          return { onClick: () => () => undefined, destroy: () => undefined }
        },
      },
      host: { surfaces: { invoke: async () => undefined } },
    }
    return { ctx: ctx as never, actions }
  }

  test('anchorRect reads the composer through the chat_actions mount and returns layout px from x/y', () => {
    const { ctx } = makeContext()
    expect(createConnectionsPickerHostAdapter(ctx).anchorRect()).toEqual({ left: 10, top: 20, width: 300, height: 50 })
  })

  test('anchorRect is undefined while the chat is closed and the mount is detached', () => {
    const { ctx } = makeContext({ withLauncher: false })
    expect(createConnectionsPickerHostAdapter(ctx).anchorRect()).toBeUndefined()
  })

  test('toLayoutPx goes through the host, and is identity when the host has no geometry conversion', () => {
    expect(createConnectionsPickerHostAdapter(makeContext().ctx).toLayoutPx(5)).toBe(10)
    expect(createConnectionsPickerHostAdapter(makeContext({ withToLayoutPx: false }).ctx).toLayoutPx(5)).toBe(5)
  })

  test('list accepts the synchronous host array and drops credentials before the picker sees them', async () => {
    const { ctx } = makeContext()
    const list = await createConnectionsPickerHostAdapter(ctx).list()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 'p1', name: 'Work', provider: 'openai', model: 'gpt-4o', tagIds: ['t1'], favoriteModels: ['gpt-4o'] })
    expect(JSON.stringify(list)).not.toContain('sk-secret-value')
    expect(JSON.stringify(list)).not.toContain('example.invalid')
  })

  test('the quick toolbar action carries iconName and placement to the host', () => {
    const { ctx, actions } = makeContext()
    createConnectionsPickerHostAdapter(ctx).registerQuickToolbarAction(() => undefined)
    expect(actions[0]).toMatchObject({ id: 'lumiverse_suite.connections_picker.open', iconName: 'waypoints', placement: 'quick_toolbar', enabled: true })
  })
})

describe('resize grip', () => {
  test('drags by the pointer delta in layout px and commits the final rect once on release', () => {
    const doc = dom.window.document
    const grip = doc.createElement('div')
    doc.body.append(grip)
    const commits: ConnectionsPickerRect[] = []
    const changes: ConnectionsPickerRect[] = []
    const detach = attachResizeGrip({
      grip,
      readRect: () => rect(0, 0, 400, 360),
      resized: (start, dx, dy) => rect(start.x, start.y, start.width + dx, start.height + dy),
      toLayoutPx: renderedPx => renderedPx,
      onChange: next => changes.push(next),
      onCommit: next => commits.push(next),
    })
    grip.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100, button: 0 }))
    doc.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientX: 150, clientY: 120 }))
    doc.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, clientX: 150, clientY: 120 }))
    doc.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientX: 300, clientY: 300 }))
    expect(changes).toEqual([rect(0, 0, 450, 380)])
    expect(commits).toEqual([rect(0, 0, 450, 380)])
    detach()
  })
})

describe('surface styling', () => {
  test('the picker uses core\'s glass surface: tinted, blurred and at the user opacity', () => {
    expect(CONNECTIONS_PICKER_CSS).toContain('color-mix(in srgb, var(--connections-bg) 82%')
    expect(CONNECTIONS_PICKER_CSS).toContain('backdrop-filter: blur(var(--lcs-glass-strong-blur')
    expect(CONNECTIONS_PICKER_CSS).toContain('opacity: var(--connections-opacity')
    expect(CONNECTIONS_PICKER_CSS).not.toContain('90%), transparent)')
  })

  test('the resize grip is scoped to the host float root, not the picker module', () => {
    expect(CONNECTIONS_PICKER_CSS).toContain('[data-connections-picker-float] > .connections-picker__resize')
  })
})
