import { afterEach, describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import { defaultPortraitStudioSettings } from '../../src/modules/portrait_studio/settings-model'
import { renderPortraitStudioSettings } from '../../src/modules/portrait_studio/settings-view'
import type { PortraitStudioSettings } from '../../src/modules/portrait_studio/types'

const cleanups: Array<() => void> = []
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup() })

function mount() {
  const dom = new JSDOM('<!doctype html><body></body>')
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { value: dom.window.document, configurable: true, writable: true })
  cleanups.push(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
  let settings = defaultPortraitStudioSettings()
  const root = dom.window.document.body
  const context = { characterName: 'Ava', personaName: 'Me', inGroupChat: true, coreDockAvailable: true }
  const view = renderPortraitStudioSettings(root, {
    update: (mutate: (s: PortraitStudioSettings) => PortraitStudioSettings) => {
      settings = mutate(settings)
      view.render(settings, context, new Map())
    },
    editCharacter: () => undefined,
    editPersona: () => undefined,
    removeProfile: () => undefined,
  })
  view.render(settings, context, new Map())
  return { root, current: () => settings }
}

function card(root: HTMLElement, dock: string): HTMLElement {
  return root.querySelector<HTMLElement>(`[data-dock-settings='${dock}']`)!
}

function checkboxNamed(scope: HTMLElement, label: string): HTMLInputElement {
  const row = [...scope.querySelectorAll('label')].find(element => element.textContent?.trim() === label)!
  return row.querySelector('input')!
}

describe('portrait studio dock customizers', () => {
  test('persona and group docks each get a native-style settings card', () => {
    const { root } = mount()
    for (const dock of ['personaDock', 'groupDock']) {
      const section = card(root, dock)
      expect(section).not.toBeNull()
      for (const label of ['Open at original size', 'Remember size and position', 'Snap to edge', 'Hover controls', 'Lock aspect ratio', 'Lock aspect ratio by default']) {
        expect(checkboxNamed(section, label)).toBeDefined()
      }
      expect(section.querySelector("[aria-label='Current dock side']")).not.toBeNull()
      // Layout controls stay disabled until the dock is enabled.
      expect(checkboxNamed(section, 'Snap to edge').disabled).toBe(true)
    }
  })

  test('controls write to their own dock only', () => {
    const { root, current } = mount()
    const group = card(root, 'groupDock')
    const enable = checkboxNamed(group, 'Enable group portrait dock')
    enable.checked = true
    enable.dispatchEvent(new enable.ownerDocument.defaultView!.Event('change'))
    expect(current().groupDock.enabled).toBe(true)
    expect(current().personaDock.enabled).toBe(false)

    const right = [...group.querySelectorAll<HTMLButtonElement>("[aria-label='Current dock side'] button")].find(element => element.textContent === 'Right')!
    right.click()
    expect(current().groupDock.side).toBe('right')
    expect(right.getAttribute('aria-pressed')).toBe('true')
    expect(current().personaDock.side).toBe('left')

    const snap = checkboxNamed(group, 'Snap to edge')
    expect(snap.disabled).toBe(false)
    snap.checked = false
    snap.dispatchEvent(new snap.ownerDocument.defaultView!.Event('change'))
    expect(current().groupDock.snapToEdge).toBe(false)

    const frame = group.querySelector<HTMLInputElement>("input[type='range'][aria-label='Frame opacity']")!
    expect(frame.value).toBe('100')
    frame.value = '0'
    frame.dispatchEvent(new frame.ownerDocument.defaultView!.Event('change'))
    expect(current().groupDock.frameOpacity).toBe(0)
    expect(current().personaDock.frameOpacity).toBe(1)
    expect(frame.closest('label')!.textContent).toContain('0%')

    const resetAll = [...group.querySelectorAll('button')].find(element => element.textContent === 'Reset all group portrait dock settings')!
    resetAll.click()
    expect(current().groupDock.snapToEdge).toBe(true)
    expect(current().groupDock.side).toBe('floating')
    expect(current().groupDock.enabled).toBe(true)
  })
})
