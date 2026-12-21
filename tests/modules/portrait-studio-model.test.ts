import { describe, expect, test } from 'bun:test'

import {
  matchExpressionLabel,
  matchSprite,
  nextRotationIndex,
  restingImageId,
  triggersFor,
} from '../../src/modules/portrait_studio/selection'
import {
  defaultPortraitStudioSettings,
  normalizeDockLayout,
  normalizeKeywords,
  normalizePortraitStudioSettings,
  profileKey,
  withProfile,
} from '../../src/modules/portrait_studio/settings-model'
import type { PortraitImage, PortraitProfile } from '../../src/modules/portrait_studio/types'

const image = (imageId: string, label: string, keywords: string[] = []): PortraitImage => ({ imageId, label, keywords })
const options = { useCaptions: true, wholeWords: true }

describe('portrait studio sprite matching', () => {
  const images = [
    image('happy', 'happy.png'),
    image('angry', '', ['furious', 'angry']),
    image('blush', 'Blushing; flustered'),
  ]

  test('captions count as triggers without their file extension', () => {
    expect(triggersFor(images[0]!, true)).toEqual(['happy'])
    expect(triggersFor(images[0]!, false)).toEqual([])
    expect(triggersFor(images[2]!, true)).toEqual(['Blushing', 'flustered'])
  })

  test('the trigger mentioned last wins', () => {
    expect(matchSprite('She was happy, then furious.', images, options)?.imageId).toBe('angry')
    expect(matchSprite('Furious at first, she ended up flustered.', images, options)?.imageId).toBe('blush')
  })

  test('whole-word matching ignores substrings unless disabled', () => {
    expect(matchSprite('unhappyness', images, options)).toBeNull()
    expect(matchSprite('unhappyness', images, { useCaptions: true, wholeWords: false })?.imageId).toBe('happy')
  })

  test('regex triggers are supported', () => {
    const regex = [image('laugh', '', ['/ha(ha)+/i'])]
    expect(matchSprite('Hahaha, really?', regex, options)?.imageId).toBe('laugh')
  })

  test('expression labels match triggers exactly', () => {
    expect(matchExpressionLabel('ANGRY', images, true)).toBe('angry')
    expect(matchExpressionLabel('sad', images, true)).toBeNull()
  })
})

describe('portrait studio rotation', () => {
  const profile = (mode: PortraitProfile['mode'], pinnedImageId: string | null, ids: string[]): PortraitProfile => ({
    mode,
    pinnedImageId,
    images: ids.map(id => image(id, id)),
    reactive: false,
  })

  test('resting image follows the mode', () => {
    expect(restingImageId(profile('default', 'a', ['a', 'b']), 1)).toBeNull()
    expect(restingImageId(profile('pinned', 'b', ['a', 'b']), 0)).toBe('b')
    expect(restingImageId(profile('pinned', null, ['a', 'b']), 0)).toBe('a')
    expect(restingImageId(profile('rotate', null, ['a', 'b', 'c']), 2)).toBe('c')
    expect(restingImageId(profile('rotate', 'p', []), 0)).toBe('p')
  })

  test('sequential wraps and shuffle never repeats the current image', () => {
    expect(nextRotationIndex(2, 3, 'sequential')).toBe(0)
    for (const roll of [0, 0.34, 0.5, 0.99]) expect(nextRotationIndex(1, 3, 'shuffle', () => roll)).not.toBe(1)
  })
})

describe('portrait studio settings model', () => {
  test('keywords split on commas and newlines and dedupe', () => {
    expect(normalizeKeywords('happy, smiling\nhappy,,  ')).toEqual(['happy', 'smiling'])
  })

  test('normalization clamps values and drops invalid profiles', () => {
    const settings = normalizePortraitStudioSettings({
      rotation: { intervalSeconds: 1, crossfadeMs: 99999 },
      profiles: { 'character:abc': { mode: 'rotate', images: [{ imageId: 'x1' }, { imageId: '../bad' }] } },
    })
    expect(settings.rotation.intervalSeconds).toBe(3)
    expect(settings.rotation.crossfadeMs).toBe(3000)
    expect(settings.profiles['character:abc']?.images.map(entry => entry.imageId)).toEqual(['x1'])
  })

  test('empty profiles are removed when saved', () => {
    const key = profileKey('persona', 'p1')
    const withPin = withProfile(defaultPortraitStudioSettings(), key, { mode: 'pinned', pinnedImageId: 'img', images: [], reactive: false })
    expect(withPin.profiles[key]?.pinnedImageId).toBe('img')
    expect(withProfile(withPin, key, null).profiles[key]).toBeUndefined()
  })

  test('dock layouts clamp sizes, keep max above min, and fall back per field', () => {
    const fallback = defaultPortraitStudioSettings().personaDock
    const layout = normalizeDockLayout({
      side: 'top', defaultSide: 'right', pinned: true, hoverControlSize: 500, opacity: 0, frameOpacity: 0.333,
      minWidth: 400, maxWidth: 300, minHeight: 10, maxHeight: 'tall', rect: { x: 5, width: 50 },
    }, fallback)
    expect(layout.side).toBe(fallback.side)
    expect(layout.defaultSide).toBe('right')
    expect(layout.pinned).toBe(true)
    expect(layout.hoverControlSize).toBe(64)
    expect(layout.opacity).toBe(0.1)
    expect(layout.frameOpacity).toBe(0.33)
    expect(fallback.opacity).toBe(1)
    expect(fallback.frameOpacity).toBe(1)
    expect(layout.minWidth).toBe(400)
    expect(layout.maxWidth).toBe(400)
    expect(layout.minHeight).toBe(100)
    expect(layout.maxHeight).toBe(fallback.maxHeight)
    expect(layout.rect).toEqual({ x: 5, y: fallback.rect.y, width: 120, height: fallback.rect.height })
    const settings = normalizePortraitStudioSettings({ groupDock: { layout: 'members', snapToEdge: false } })
    expect(settings.groupDock.layout).toBe('members')
    expect(settings.groupDock.snapToEdge).toBe(false)
    expect(settings.personaDock.openFromAvatarClicks).toBe(true)
  })
})
