import { describe, expect, test } from 'bun:test'

import {
  clampPortraitRect,
  fitPortraitSize,
  getPortraitLayoutReclaim,
  isDefaultPortraitRect,
  modeForDockSide,
  portraitBounds,
  PORTRAIT_DEFAULT_RECT,
  resizePortraitRect,
  resolveDockedPortraitImageRect,
  resolveDockReclaimStyle,
  resolveDockSideForRect,
  resolveFloatingPortraitRect,
  resolvePortraitRatio,
  shouldAutoOpenPortraitForChat,
  snapPortraitRectToEdges,
} from '../../src/modules/portrait_dock/geometry'

const VIEWPORT = { width: 1000, height: 800 }
const BOUNDS = { minWidth: 180, minHeight: 180, maxWidth: 720, maxHeight: 860 }

describe('portrait dock geometry', () => {
  test('ratio falls back to square for unknown or degenerate natural sizes', () => {
    expect(resolvePortraitRatio(null)).toBe(1)
    expect(resolvePortraitRatio({ width: 400, height: 0 })).toBe(1)
    expect(resolvePortraitRatio({ width: 400, height: 800 })).toBe(0.5)
  })

  test('bounds keep raw settings when the viewport is unknown', () => {
    expect(portraitBounds({ minWidth: 180, minHeight: 180, maxWidth: 720, maxHeight: 860 }, { width: 0, height: 0 })).toEqual(BOUNDS)
    expect(portraitBounds({ minWidth: 180, minHeight: 180, maxWidth: 720, maxHeight: 860 }, VIEWPORT)).toEqual({
      minWidth: 180,
      minHeight: 180,
      maxWidth: 720,
      maxHeight: 776,
    })
  })

  test('clamp keeps a rect inside the viewport and inside its size bounds', () => {
    const clamped = clampPortraitRect({ x: 990, y: -40, width: 900, height: 100 }, BOUNDS, VIEWPORT)
    expect(clamped.width).toBe(720)
    expect(clamped.height).toBe(180)
    expect(clamped.x).toBe(1000 - 720)
    expect(clamped.y).toBe(0)
  })

  test('snap flushes a rect to any edge within the threshold and leaves distant rects alone', () => {
    expect(snapPortraitRectToEdges({ x: 5, y: 500, width: 300, height: 290 }, VIEWPORT)).toEqual({ x: 0, y: 510, width: 300, height: 290 })
    expect(snapPortraitRectToEdges({ x: 400, y: 300, width: 300, height: 290 }, VIEWPORT)).toEqual({ x: 400, y: 300, width: 300, height: 290 })
  })

  test('floating resolution clamps first and snaps only when enabled', () => {
    const rect = { x: 990, y: 5, width: 300, height: 300 }
    expect(resolveFloatingPortraitRect(rect, { ...BOUNDS, snapToEdge: false }, VIEWPORT).x).toBe(1000 - 300)
    expect(resolveFloatingPortraitRect(rect, { ...BOUNDS, snapToEdge: true }, VIEWPORT)).toEqual({ x: 700, y: 0, width: 300, height: 300 })
  })

  test('fit sizes follow available, natural and 72 percent modes', () => {
    const natural = { width: 600, height: 900 }
    const available = fitPortraitSize(natural.width / natural.height, BOUNDS, 'available', natural)
    expect(available.height).toBeLessThanOrEqual(BOUNDS.maxHeight)
    expect(available.width / available.height).toBeCloseTo(600 / 900, 1)

    const natural100 = fitPortraitSize(600 / 900, BOUNDS, 'natural', natural)
    const smaller = fitPortraitSize(600 / 900, BOUNDS, 'smaller', natural)
    expect(smaller.width).toBeLessThan(natural100.width)
    expect(smaller.height).toBeLessThan(natural100.height)
  })

  test('a default rect is recognised so first paint fits it, while a user-sized rect keeps its size', () => {
    expect(isDefaultPortraitRect(PORTRAIT_DEFAULT_RECT)).toBe(true)
    const fit = { width: 300, height: 450 }
    const defaulted = resolveDockedPortraitImageRect(fit, PORTRAIT_DEFAULT_RECT, 'right', BOUNDS, VIEWPORT)
    expect(defaulted.width).toBe(300)
    expect(defaulted.height).toBe(450)

    const sized = { x: 0, y: 40, width: 400, height: 500 }
    const kept = resolveDockedPortraitImageRect(fit, sized, 'left', BOUNDS, VIEWPORT)
    expect(kept.width).toBe(400)
    expect(kept.height).toBe(500)
    expect(kept.y).toBe(40)
    expect(kept.x).toBe(12)
  })

  test('reclaim is zero when the chat already leaves room and grows when the gutter is narrow', () => {
    // 360px portrait over a 1000px body with a 600px chat leaves 200px per side.
    expect(getPortraitLayoutReclaim(1000, 1000, 360)).toBe(0)
    expect(getPortraitLayoutReclaim(1000, 600, 360)).toBe(80)
    expect(resolveDockReclaimStyle('left', 80)).toEqual({ order: -1, marginRight: -80 })
    expect(resolveDockReclaimStyle('right', 80)).toEqual({ marginLeft: -80 })
    expect(resolveDockReclaimStyle('floating', 80)).toEqual({})
  })

  test('a docked drag transfers sides when the portrait crosses the viewport midpoint', () => {
    expect(resolveDockSideForRect({ x: 100, width: 300 }, { width: 1000 })).toBe('left')
    expect(resolveDockSideForRect({ x: 600, width: 300 }, { width: 1000 })).toBe('right')
    expect(modeForDockSide('left')).toBe('side-left')
    expect(modeForDockSide('right')).toBe('side-right')
  })

  test('auto-open stays suppressed for the chat the user closed and resumes on a new chat', () => {
    expect(shouldAutoOpenPortraitForChat(null, null, false)).toBe(false)
    expect(shouldAutoOpenPortraitForChat('chat-1', null, false)).toBe(true)
    expect(shouldAutoOpenPortraitForChat('chat-1', 'chat-1', false)).toBe(false)
    expect(shouldAutoOpenPortraitForChat('chat-2', 'chat-1', false)).toBe(true)
    expect(shouldAutoOpenPortraitForChat('chat-1', 'chat-1', true)).toBe(true)
  })

  test('handle resize honours the aspect lock and the bounds', () => {
    const start = { x: 100, y: 100, width: 300, height: 300 }
    const wider = resizePortraitRect(start, 'e', 60, 0, BOUNDS, 1)
    expect(wider.width).toBe(360)
    expect(wider.height).toBe(360)

    const clamped = resizePortraitRect(start, 'se', 1000, 1000, BOUNDS, 0)
    expect(clamped.width).toBe(720)
    expect(clamped.height).toBe(860)
  })
})
