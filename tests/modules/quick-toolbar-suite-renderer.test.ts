import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import {
  createSuiteToolbarView,
  type SuiteToolbarHandlers,
  type SuiteToolbarItem,
  type SuiteToolbarModel,
} from '../../src/modules/quick_toolbar/suite-renderer'

let dom: JSDOM
let doc: Document

beforeEach(() => {
  dom = new JSDOM('<!doctype html><html><body></body></html>')
  doc = dom.window.document
})

afterEach(() => dom.window.close())

function item(key: string, label = key, extra: Partial<SuiteToolbarItem> = {}): SuiteToolbarItem {
  return { key, label, pressed: false, hidden: false, ...extra }
}

function model(overrides: Partial<SuiteToolbarModel> = {}): SuiteToolbarModel {
  const items = [item('a', 'Alpha'), item('b', 'Beta', { pressed: true }), item('c', 'Gamma')]
  return {
    variant: 'v2',
    items,
    customizable: items.map(entry => ({ ...entry, hidden: false })),
    labels: true,
    density: 'comfortable',
    rect: { x: 0, y: 0 },
    iconSize: 28,
    labelTextSize: 11,
    fill: false,
    ...overrides,
  }
}

function handlers() {
  const calls: Record<string, unknown[][]> = { invoke: [], visibility: [], move: [], dragEnd: [] }
  const result: SuiteToolbarHandlers = {
    onInvoke: (key) => { calls.invoke.push([key]) },
    onVisibility: (key, visible) => { calls.visibility.push([key, visible]) },
    onMove: (key, direction, visibleIds) => { calls.move.push([key, direction, [...visibleIds]]) },
    onDragEnd: (x, y) => { calls.dragEnd.push([x, y]) },
  }
  return { result, calls }
}

describe('suite toolbar renderer DOM', () => {
  test('marks every root with the Suite owner and module attributes and renders ordered actions', () => {
    const { result } = handlers()
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model())

    const root = view.element
    expect(root.getAttribute('data-spindle-ext')).toBe('lumiverse_suite')
    expect(root.getAttribute('data-spindle-ext-id')).toBe('lumiverse_suite')
    expect(root.getAttribute('data-lumiverse-module')).toBe('quick_toolbar')
    expect(root.getAttribute('data-component')).toBe('QuickToolbar')
    expect(root.getAttribute('data-quick-toolbar-variant')).toBe('v2')

    const actions = [...root.querySelectorAll<HTMLButtonElement>('[data-quick-toolbar-action]')]
    expect(actions.map(button => button.getAttribute('data-quick-toolbar-action'))).toEqual(['a', 'b', 'c'])
    expect(actions[1]?.getAttribute('aria-pressed')).toBe('true')
    expect(actions[0]?.getAttribute('aria-pressed')).toBe('false')
    expect(actions[0]?.getAttribute('aria-label')).toBe('Alpha')
    view.destroy()
  })

  test('a press reports the action key through onInvoke', () => {
    const { result, calls } = handlers()
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model())
    view.element.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="b"]')?.click()
    expect(calls.invoke).toEqual([['b']])
    view.destroy()
  })

  test('hides labels when the model asks for icon-only', () => {
    const { result } = handlers()
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model({ labels: false }))
    const label = view.element.querySelector<HTMLElement>('[data-quick-toolbar-action="a"] .lumiverse-quick-toolbar__label')
    expect(label?.className).toContain('lumiverse-quick-toolbar__label--hidden')
    view.destroy()
  })

  test('customize dialog reports visibility toggles and move requests with the visible id order', () => {
    const { result, calls } = handlers()
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model())

    view.element.querySelector<HTMLButtonElement>('.lumiverse-quick-toolbar__customize-open')?.click()
    const dialog = view.element.querySelector<HTMLElement>('.lumiverse-quick-toolbar__customize')
    expect(dialog?.hidden).toBe(false)
    expect(dialog?.getAttribute('role')).toBe('dialog')

    dialog?.querySelector<HTMLButtonElement>('[data-action-id="c"]')?.click()
    expect(calls.visibility).toEqual([['c', false]])

    dialog?.querySelector<HTMLButtonElement>('[aria-label="Move Beta up"]')?.click()
    expect(calls.move).toEqual([['b', 'up', ['a', 'b', 'c']]])
    view.destroy()
  })

  test('a hidden customize entry reports visible=true when toggled', () => {
    const { result, calls } = handlers()
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model({ customizable: [item('a', 'Alpha'), item('z', 'Zeta', { hidden: true })] }))
    view.element.querySelector<HTMLButtonElement>('.lumiverse-quick-toolbar__customize-open')?.click()
    view.element.querySelector<HTMLButtonElement>('[data-action-id="z"]')?.click()
    expect(calls.visibility).toEqual([['z', true]])
    view.destroy()
  })

  test('overflow moves trailing actions into the +N menu, and a menu press invokes them', () => {
    const { result, calls } = handlers()
    const proto = dom.window.HTMLElement.prototype as unknown as Record<string, unknown>
    Object.defineProperty(proto, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('lumiverse-quick-toolbar__action') ? 100 : 40 },
    })
    Object.defineProperty(proto, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains('lumiverse-quick-toolbar__strip') ? 400 : 0 },
    })
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model({ items: [item('a'), item('b'), item('c'), item('d', 'Delta')] }))

    const hidden = [...view.element.querySelectorAll<HTMLButtonElement>('[data-quick-toolbar-action]')].filter(button => button.hidden)
    expect(hidden.map(button => button.getAttribute('data-quick-toolbar-action'))).toEqual(['d'])
    const overflow = view.element.querySelector<HTMLButtonElement>('.lumiverse-quick-toolbar__overflow')
    expect(overflow?.hidden).toBe(false)
    expect(overflow?.textContent).toBe('+1')

    overflow?.click()
    const menu = view.element.querySelector<HTMLElement>('.lumiverse-quick-toolbar__menu')
    expect(menu?.hidden).toBe(false)
    menu?.querySelector<HTMLButtonElement>('[data-quick-toolbar-action="d"]')?.click()
    expect(calls.invoke).toEqual([['d']])
    expect(menu?.hidden).toBe(true)
    view.destroy()
  })

  test('the V1 floating variant has a grip that reports the final position on drag end', () => {
    const { result, calls } = handlers()
    const view = createSuiteToolbarView(doc.body, result, { toLayoutPx: value => value, layoutElementRect: () => ({ x: 0, y: 0 }) })
    doc.body.append(view.element)
    view.update(model({ variant: 'v1', rect: { x: 30, y: 40 } }))

    expect(view.element.style.left).toBe('30px')
    expect(view.element.style.top).toBe('40px')
    const grip = view.element.querySelector<HTMLButtonElement>('.lumiverse-quick-toolbar__grip')
    expect(grip).not.toBeNull()

    const pointer = (type: string, clientX: number, clientY: number) => Object.assign(new dom.window.Event(type), { pointerId: 1, clientX, clientY })
    grip?.dispatchEvent(pointer('pointerdown', 10, 10))
    grip?.dispatchEvent(pointer('pointermove', 110, 60))
    expect(view.element.style.left).toBe('100px')
    expect(view.element.style.top).toBe('50px')
    grip?.dispatchEvent(pointer('pointerup', 110, 60))
    expect(calls.dragEnd).toEqual([[100, 50]])

    view.update(model({ variant: 'v2' }))
    expect(view.element.querySelector('.lumiverse-quick-toolbar__grip')).toBeNull()
    view.destroy()
  })

  test('the V1 grip converts pointer coordinates through the host geometry API', () => {
    const { result, calls } = handlers()
    // A zoomed layer renders 2 px per layout px, so rendered pointer coordinates halve.
    const view = createSuiteToolbarView(doc.body, result, { toLayoutPx: value => value / 2, layoutElementRect: () => ({ x: 0, y: 0 }) })
    doc.body.append(view.element)
    view.update(model({ variant: 'v1', rect: { x: 30, y: 40 } }))

    const grip = view.element.querySelector<HTMLButtonElement>('.lumiverse-quick-toolbar__grip')
    const pointer = (type: string, clientX: number, clientY: number) => Object.assign(new dom.window.Event(type), { pointerId: 1, clientX, clientY })
    grip?.dispatchEvent(pointer('pointerdown', 20, 20))
    grip?.dispatchEvent(pointer('pointermove', 220, 120))
    expect(view.element.style.left).toBe('100px')
    expect(view.element.style.top).toBe('50px')
    grip?.dispatchEvent(pointer('pointerup', 220, 120))
    expect(calls.dragEnd).toEqual([[100, 50]])
    view.destroy()
  })

  test('destroy removes the root and silences further updates', () => {
    const { result } = handlers()
    const view = createSuiteToolbarView(doc.body, result)
    doc.body.append(view.element)
    view.update(model())
    view.destroy()
    expect(view.element.isConnected).toBe(false)
    view.update(model())
    expect(view.element.querySelectorAll('[data-quick-toolbar-action]')).toHaveLength(3)
  })
})
