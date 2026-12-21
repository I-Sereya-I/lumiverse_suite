import type { PortraitImage, PortraitProfile, RotationOrder } from './types'

export interface KeywordMatchOptions {
  readonly useCaptions: boolean
  readonly wholeWords: boolean
}

export interface SpriteMatch {
  readonly imageId: string
  readonly keyword: string
  /** Index where the winning keyword last appears in the text. */
  readonly position: number
}

const REGEX_KEYWORD = /^\/(.+)\/([a-z]*)$/i
const WORD_CHAR = String.raw`[\p{L}\p{N}_]`

/** Explicit trigger words plus, optionally, the caption split into words/phrases. */
export function triggersFor(image: PortraitImage, useCaptions: boolean): string[] {
  const triggers = [...image.keywords]
  if (useCaptions && image.label.trim()) {
    const caption = image.label.trim().replace(/\.[a-z0-9]{2,5}$/i, '')
    for (const part of caption.split(/[,;|/\n]+/)) {
      const value = part.trim()
      if (value && !triggers.some(existing => existing.toLowerCase() === value.toLowerCase())) triggers.push(value)
    }
  }
  return triggers
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function compileTrigger(trigger: string, wholeWords: boolean): RegExp | undefined {
  const regex = REGEX_KEYWORD.exec(trigger)
  try {
    if (regex) {
      const flags = new Set(`${regex[2] ?? ''}giu`.split('').filter(flag => 'gimsuy'.includes(flag)))
      return new RegExp(regex[1]!, [...flags].join(''))
    }
    const body = escapeRegExp(trigger.trim()).replace(/\s+/g, '\\s+')
    if (!body) return undefined
    return wholeWords
      ? new RegExp(`(?<!${WORD_CHAR})${body}(?!${WORD_CHAR})`, 'giu')
      : new RegExp(body, 'giu')
  } catch {
    return undefined
  }
}

function lastMatch(pattern: RegExp, text: string): { index: number; length: number } | undefined {
  let found: { index: number; length: number } | undefined
  pattern.lastIndex = 0
  for (let guard = 0; guard < 10000; guard += 1) {
    const match = pattern.exec(text)
    if (!match) break
    found = { index: match.index, length: match[0].length }
    if (match[0].length === 0) pattern.lastIndex += 1
  }
  return found
}

/**
 * Pick the sprite whose trigger appears latest in the text: the end of a reply
 * describes the character's current state. Longer triggers win position ties.
 */
export function matchSprite(text: string, images: readonly PortraitImage[], options: KeywordMatchOptions): SpriteMatch | null {
  if (!text) return null
  let best: (SpriteMatch & { length: number }) | null = null
  for (const image of images) {
    for (const trigger of triggersFor(image, options.useCaptions)) {
      const pattern = compileTrigger(trigger, options.wholeWords)
      if (!pattern) continue
      const found = lastMatch(pattern, text)
      if (!found) continue
      const end = found.index + found.length
      const bestEnd = best ? best.position + best.length : -1
      if (!best || end > bestEnd || (end === bestEnd && found.length > best.length)) {
        best = { imageId: image.imageId, keyword: trigger, position: found.index, length: found.length }
      }
    }
  }
  return best ? { imageId: best.imageId, keyword: best.keyword, position: best.position } : null
}

/** Map a Lumiverse expression label (e.g. "joy") to a sprite whose trigger equals it. */
export function matchExpressionLabel(label: string, images: readonly PortraitImage[], useCaptions: boolean): string | null {
  const wanted = label.trim().toLowerCase()
  if (!wanted) return null
  for (const image of images) {
    if (triggersFor(image, useCaptions).some(trigger => trigger.trim().toLowerCase() === wanted)) return image.imageId
  }
  return null
}

export function rotationPool(profile: PortraitProfile): string[] {
  return profile.images.map(image => image.imageId)
}

export function nextRotationIndex(current: number, length: number, order: RotationOrder, random: () => number = Math.random): number {
  if (length <= 1) return 0
  if (order === 'sequential') return ((current % length) + length + 1) % length
  const next = Math.floor(random() * (length - 1))
  return next >= current ? next + 1 : next
}

/** Resting image for a profile, or `null` to show the native avatar. */
export function restingImageId(profile: PortraitProfile, rotationIndex: number): string | null {
  if (profile.mode === 'pinned') return profile.pinnedImageId ?? profile.images[0]?.imageId ?? null
  if (profile.mode === 'rotate') {
    const pool = rotationPool(profile)
    if (pool.length === 0) return profile.pinnedImageId
    return pool[((rotationIndex % pool.length) + pool.length) % pool.length] ?? null
  }
  return null
}
