import { describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'

import {
  isMobilePortraitViewport,
  portraitBounds,
  resolveBodyPortraitRect,
  resolveDockedPortraitImageRect,
  resolvePortraitFitSize,
} from '../../src/modules/portrait_dock/geometry'
import { createPortraitDockRuntime } from '../../src/modules/portrait_dock/runtime'
import { defaultPortraitDockSettings } from '../../src/modules/portrait_dock/settings-model'
import type { PortraitDockSettings } from '../../src/modules/portrait_dock/types'

/**
 * Regression for the 662x862 bug: the Suite dock filled the viewport because its geometry did not
 * follow core's fit, bounds, and mobile rules. Core's default rect is 360x520 with min 180/180 and
 * max 720/860 (`frontend/src/lib/uiProductivityDefaults.ts`).
 */
const VIEWPORT = { width: 662, height: 862 }
const CORE_DEFAULT_SIZE = { width: 360, height: 520 }

function coreDefaults(overrides: Partial<PortraitDockSettings> = {}): PortraitDockSettings {
  return { ...defaultPortraitDockSettings(), ...overrides }
}

describe('portrait dock suite geometry at 662x862', () => {
  test('core defaults fit to 360x520, well under the viewport', () => {
    const settings = coreDefaults()
    const bounds = portraitBounds(settings, VIEWPORT)
    expect(bounds.maxWidth).toBe(638)
    expect(bounds.maxHeight).toBe(838)

    const fit = resolvePortraitFitSize(settings, bounds, null)
    expect(fit).toEqual(CORE_DEFAULT_SIZE)
    expect(fit.width).toBeLessThan(VIEWPORT.width * 0.6)
    expect(fit.height).toBeLessThan(VIEWPORT.height * 0.65)
  })

  test('an untouched default docks to the right at core size, keeping the saved lane', () => {
    const settings = coreDefaults()
    const bounds = portraitBounds(settings, VIEWPORT)
    const fit = resolvePortraitFitSize(settings, bounds, null)

    // Core's `resolveDockedPortraitImageRect` keeps the saved lane y (0 for the default rect).
    expect(resolveDockedPortraitImageRect(fit, settings.rect, 'right', bounds, VIEWPORT)).toEqual({
      x: 290,
      y: 0,
      width: 360,
      height: 520,
    })
  })

  test('a loaded natural size fits at original size; the floating default anchors to the bottom right', () => {
    const settings = coreDefaults({ openAtOriginalSize: true })
    const bounds = portraitBounds(settings, VIEWPORT)
    const fit = resolvePortraitFitSize(settings, bounds, { width: 240, height: 240 })
    expect(fit).toEqual({ width: 240, height: 240 })

    expect(resolveBodyPortraitRect(settings, fit, VIEWPORT)).toEqual({ x: 410, y: 610, width: 240, height: 240 })
    expect(resolveDockedPortraitImageRect(fit, settings.rect, 'right', bounds, VIEWPORT)).toEqual({
      x: 410,
      y: 0,
      width: 240,
      height: 240,
    })
  })

  test('an explicit saved size is used as-is when it fits the viewport', () => {
    const settings = coreDefaults({ rect: { x: 100, y: 120, width: 300, height: 400 } })
    const bounds = portraitBounds(settings, VIEWPORT)
    const fit = resolvePortraitFitSize(settings, bounds, null)
    expect(fit).toEqual({ width: 300, height: 400 })

    expect(resolveDockedPortraitImageRect(fit, settings.rect, 'right', bounds, VIEWPORT)).toEqual({
      x: 350,
      y: 120,
      width: 300,
      height: 400,
    })
    expect(resolveBodyPortraitRect(settings, fit, VIEWPORT)).toEqual({ x: 100, y: 120, width: 300, height: 400 })
  })

  test('an explicit saved size beyond the viewport is clamped to the bounds', () => {
    const settings = coreDefaults({ rect: { x: 0, y: 0, width: 700, height: 900 } })
    const bounds = portraitBounds(settings, VIEWPORT)
    const fit = resolvePortraitFitSize(settings, bounds, null)
    expect(fit).toEqual({ width: 638, height: 838 })

    const docked = resolveDockedPortraitImageRect(fit, settings.rect, 'right', bounds, VIEWPORT)
    expect(docked.width).toBe(638)
    expect(docked.height).toBe(838)
    expect(docked.x).toBeGreaterThanOrEqual(0)
    expect(docked.x + docked.width).toBeLessThanOrEqual(VIEWPORT.width)
    expect(docked.y + docked.height).toBeLessThanOrEqual(VIEWPORT.height)

    expect(resolveBodyPortraitRect(settings, fit, VIEWPORT)).toEqual({ x: 0, y: 0, width: 638, height: 838 })
  })

  test('coarse pointers and viewports at or below 600px take the body card; unknown widths do not', () => {
    expect(isMobilePortraitViewport(VIEWPORT, true)).toBe(true)
    expect(isMobilePortraitViewport(VIEWPORT, false)).toBe(false)
    expect(isMobilePortraitViewport({ width: 600, height: 862 }, false)).toBe(true)
    expect(isMobilePortraitViewport({ width: 601, height: 862 }, false)).toBe(false)
    expect(isMobilePortraitViewport({ width: 0, height: 0 }, false)).toBe(false)
  })

  test('the runtime renders the saved size as variables and icon controls without a backdrop', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>')
    const document = dom.window.document
    const root = document.createElement('section')
    document.body.append(root)
    const settings = coreDefaults({ open: true, mode: 'side-right', rect: { x: 290, y: 330, width: 360, height: 520 } })
    const runtime = createPortraitDockRuntime({
      root,
      settings,
      onSettingsChange: () => undefined,
      document,
    })
    runtime.update({
      chatId: 'chat-1',
      characterId: 'character-1',
      name: 'Aster',
      imageUrl: 'https://lumiverse.test/images/aster.png',
      source: 'character-card',
    })

    expect(root.style.getPropertyValue('--portrait-dock-width')).toBe('360px')
    expect(root.style.getPropertyValue('--portrait-dock-height')).toBe('520px')
    expect(root.style.getPropertyValue('--portrait-dock-y')).toBe('330px')
    expect(root.style.left).toBe('')

    const controls = [...root.querySelectorAll<HTMLButtonElement>('.portrait-dock__controls > button')]
    expect(controls).toHaveLength(7)
    expect(controls.every(control => control.getAttribute('aria-label'))).toBe(true)
    // Core draws every control as a lucide icon except the "1x" natural-size control, which is text.
    expect(controls.filter(control => control.querySelector('svg'))).toHaveLength(6)
    expect(controls.find(control => control.dataset.portraitAction === 'fit-to-natural')?.textContent).toBe('1x')
    expect(root.querySelector('.portrait-dock__backdrop')).toBeNull()

    runtime.destroy()
    dom.window.close()
  })
})

describe('portrait dock root box', () => {
  test('reclaims display from core\'s display: contents rule for the shared surface marker', async () => {
    const { PORTRAIT_DOCK_CSS } = await import('../../src/modules/portrait_dock/styles')
    expect(PORTRAIT_DOCK_CSS).toContain("[data-lumiverse-module='portrait_dock'][data-placement]:not([hidden]):not([data-open='false']) { display: flex !important; }")
  })
})
