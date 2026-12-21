import { buildSettingPath } from '../../shared/settings'
import type {
  DockLayoutSettings,
  GroupDockSettings,
  PersonaDockSettings,
  PortraitDockRect,
  PortraitImage,
  PortraitProfile,
  PortraitStudioSettings,
  PortraitTargetKind,
} from './types'

export const PORTRAIT_STUDIO_SETTINGS_KEY = buildSettingPath('portrait_studio', 'settings')

export const MAX_PROFILE_IMAGES = 200
const MAX_KEYWORDS = 40
const MAX_KEYWORD_LENGTH = 120
const MAX_LABEL_LENGTH = 200
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

const DEFAULT_PROFILE: PortraitProfile = { mode: 'default', pinnedImageId: null, images: [], reactive: true }

export function defaultDockLayout(rect: PortraitDockRect, side: DockLayoutSettings['side'], defaultSide: DockLayoutSettings['defaultSide']): DockLayoutSettings {
  return {
    enabled: false,
    open: true,
    rect,
    side,
    defaultSide,
    pinned: false,
    aspectLocked: true,
    defaultAspectLock: true,
    rememberSizePosition: true,
    openAtOriginalSize: false,
    snapToEdge: true,
    dockedDrag: 'switch-side',
    hoverControls: true,
    hoverControlSize: 28,
    opacity: 1,
    frameOpacity: 1,
    minWidth: 140,
    minHeight: 140,
    maxWidth: 720,
    maxHeight: 900,
  }
}

export function defaultPortraitStudioSettings(): PortraitStudioSettings {
  return {
    version: 1,
    enabled: true,
    applyToCharacterDock: true,
    rotation: { intervalSeconds: 30, order: 'sequential', advanceOnMessage: false, pauseOnHover: true, crossfadeMs: 450 },
    reactions: { source: 'both', scope: 'speaker', holdSeconds: 0, useCaptions: true, wholeWords: true },
    personaDock: {
      ...defaultDockLayout({ x: 12, y: 96, width: 260, height: 340 }, 'left', 'left'),
      openFromAvatarClicks: true,
    },
    groupDock: {
      ...defaultDockLayout({ x: 24, y: 420, width: 280, height: 380 }, 'floating', 'left'),
      layout: 'speaker',
    },
    profiles: {},
  }
}

export function defaultPortraitProfile(): PortraitProfile {
  return { ...DEFAULT_PROFILE, images: [] }
}

export function profileKey(kind: PortraitTargetKind, id: string): string {
  return `${kind}:${id}`
}

export function isImageId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback
}

export function normalizeKeywords(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]/) : []
  const out: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string') continue
    const keyword = entry.trim().slice(0, MAX_KEYWORD_LENGTH)
    const folded = keyword.toLowerCase()
    if (!keyword || seen.has(folded)) continue
    seen.add(folded)
    out.push(keyword)
    if (out.length >= MAX_KEYWORDS) break
  }
  return out
}

function normalizeImage(value: unknown): PortraitImage | undefined {
  if (!record(value) || !isImageId(value.imageId)) return undefined
  return {
    imageId: value.imageId,
    label: typeof value.label === 'string' ? value.label.slice(0, MAX_LABEL_LENGTH) : '',
    keywords: normalizeKeywords(value.keywords),
  }
}

export function normalizePortraitProfile(value: unknown): PortraitProfile {
  if (!record(value)) return defaultPortraitProfile()
  const images: PortraitImage[] = []
  const seen = new Set<string>()
  if (Array.isArray(value.images)) {
    for (const entry of value.images) {
      const image = normalizeImage(entry)
      if (!image || seen.has(image.imageId)) continue
      seen.add(image.imageId)
      images.push(image)
      if (images.length >= MAX_PROFILE_IMAGES) break
    }
  }
  return {
    mode: pick(value.mode, ['default', 'pinned', 'rotate'] as const, 'default'),
    pinnedImageId: isImageId(value.pinnedImageId) ? value.pinnedImageId : null,
    images,
    reactive: bool(value.reactive, DEFAULT_PROFILE.reactive),
  }
}

function normalizeRect(value: unknown, fallback: PortraitDockRect): PortraitDockRect {
  const source = record(value) ? value : {}
  return {
    x: num(source.x, fallback.x, -4000, 10000),
    y: num(source.y, fallback.y, -4000, 10000),
    width: num(source.width, fallback.width, 120, 1600),
    height: num(source.height, fallback.height, 120, 1600),
  }
}

export function normalizeDockLayout(value: unknown, fallback: DockLayoutSettings): DockLayoutSettings {
  const source = record(value) ? value : {}
  const minWidth = Math.round(num(source.minWidth, fallback.minWidth, 100, 1000))
  const minHeight = Math.round(num(source.minHeight, fallback.minHeight, 100, 1200))
  return {
    enabled: bool(source.enabled, fallback.enabled),
    open: bool(source.open, fallback.open),
    rect: normalizeRect(source.rect, fallback.rect),
    side: pick(source.side, ['left', 'right', 'floating'] as const, fallback.side),
    defaultSide: pick(source.defaultSide, ['left', 'right'] as const, fallback.defaultSide),
    pinned: bool(source.pinned, fallback.pinned),
    aspectLocked: bool(source.aspectLocked, fallback.aspectLocked),
    defaultAspectLock: bool(source.defaultAspectLock, fallback.defaultAspectLock),
    rememberSizePosition: bool(source.rememberSizePosition, fallback.rememberSizePosition),
    openAtOriginalSize: bool(source.openAtOriginalSize, fallback.openAtOriginalSize),
    snapToEdge: bool(source.snapToEdge, fallback.snapToEdge),
    dockedDrag: pick(source.dockedDrag, ['switch-side', 'keep-side'] as const, fallback.dockedDrag),
    hoverControls: bool(source.hoverControls, fallback.hoverControls),
    hoverControlSize: Math.round(num(source.hoverControlSize, fallback.hoverControlSize, 16, 64)),
    opacity: Math.round(num(source.opacity, fallback.opacity, 0.1, 1) * 100) / 100,
    frameOpacity: Math.round(num(source.frameOpacity, fallback.frameOpacity, 0, 1) * 100) / 100,
    minWidth,
    minHeight,
    maxWidth: Math.round(Math.max(minWidth, num(source.maxWidth, fallback.maxWidth, 200, 1600))),
    maxHeight: Math.round(Math.max(minHeight, num(source.maxHeight, fallback.maxHeight, 200, 1600))),
  }
}

/** Validate persisted settings without retaining references to the input. */
export function normalizePortraitStudioSettings(value: unknown): PortraitStudioSettings {
  const defaults = defaultPortraitStudioSettings()
  if (!record(value)) return defaults
  const rotation = record(value.rotation) ? value.rotation : {}
  const reactions = record(value.reactions) ? value.reactions : {}
  const group = record(value.groupDock) ? value.groupDock : {}
  const persona = record(value.personaDock) ? value.personaDock : {}
  const profiles: Record<string, PortraitProfile> = {}
  if (record(value.profiles)) {
    for (const [key, profile] of Object.entries(value.profiles)) {
      const [kind, id] = key.split(':')
      if ((kind !== 'character' && kind !== 'persona') || !isImageId(id) || key !== `${kind}:${id}`) continue
      profiles[key] = normalizePortraitProfile(profile)
    }
  }
  const personaDock: PersonaDockSettings = {
    ...normalizeDockLayout(persona, defaults.personaDock),
    openFromAvatarClicks: bool(persona.openFromAvatarClicks, defaults.personaDock.openFromAvatarClicks),
  }
  const groupDock: GroupDockSettings = {
    ...normalizeDockLayout(group, defaults.groupDock),
    layout: pick(group.layout, ['speaker', 'members'] as const, defaults.groupDock.layout),
  }
  return {
    version: 1,
    enabled: bool(value.enabled, defaults.enabled),
    applyToCharacterDock: bool(value.applyToCharacterDock, defaults.applyToCharacterDock),
    rotation: {
      intervalSeconds: Math.round(num(rotation.intervalSeconds, defaults.rotation.intervalSeconds, 3, 3600)),
      order: pick(rotation.order, ['sequential', 'shuffle'] as const, defaults.rotation.order),
      advanceOnMessage: bool(rotation.advanceOnMessage, defaults.rotation.advanceOnMessage),
      pauseOnHover: bool(rotation.pauseOnHover, defaults.rotation.pauseOnHover),
      crossfadeMs: Math.round(num(rotation.crossfadeMs, defaults.rotation.crossfadeMs, 0, 3000)),
    },
    reactions: {
      source: pick(reactions.source, ['keywords', 'expressions', 'both'] as const, defaults.reactions.source),
      scope: pick(reactions.scope, ['speaker', 'any'] as const, defaults.reactions.scope),
      holdSeconds: Math.round(num(reactions.holdSeconds, defaults.reactions.holdSeconds, 0, 3600)),
      useCaptions: bool(reactions.useCaptions, defaults.reactions.useCaptions),
      wholeWords: bool(reactions.wholeWords, defaults.reactions.wholeWords),
    },
    personaDock,
    groupDock,
    profiles,
  }
}

export function getProfile(settings: PortraitStudioSettings, key: string): PortraitProfile {
  return settings.profiles[key] ?? defaultPortraitProfile()
}

/** True when a profile does nothing beyond the default avatar, so it need not be stored. */
export function isEmptyProfile(profile: PortraitProfile): boolean {
  return profile.mode === 'default' && profile.images.length === 0 && profile.pinnedImageId === null && profile.reactive === DEFAULT_PROFILE.reactive
}

export function withProfile(settings: PortraitStudioSettings, key: string, profile: PortraitProfile | null): PortraitStudioSettings {
  const profiles = { ...settings.profiles }
  if (!profile || isEmptyProfile(profile)) delete profiles[key]
  else profiles[key] = normalizePortraitProfile(profile)
  return { ...settings, profiles }
}
