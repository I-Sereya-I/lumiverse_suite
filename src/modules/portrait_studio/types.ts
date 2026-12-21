/** How a portrait target picks its resting image when no sprite reaction is active. */
export type PortraitBaseMode = 'default' | 'pinned' | 'rotate'
export type RotationOrder = 'sequential' | 'shuffle'
/** Which signals may trigger a sprite: trigger words, Lumiverse expression detection, or both. */
export type ReactionSource = 'keywords' | 'expressions' | 'both'
/** `speaker`: each portrait reacts to its own lines. `any`: every portrait reacts to the latest message. */
export type ReactionScope = 'speaker' | 'any'
export type GroupDockLayout = 'speaker' | 'members'
export type PortraitTargetKind = 'character' | 'persona'

export interface PortraitImage {
  readonly imageId: string
  /** Gallery caption (or file name) at the time the image was added. */
  readonly label: string
  /** Trigger words or phrases; `/regex/` entries are matched as regular expressions. */
  readonly keywords: readonly string[]
}

export interface PortraitProfile {
  readonly mode: PortraitBaseMode
  readonly pinnedImageId: string | null
  /** Rotation pool and sprite set. */
  readonly images: readonly PortraitImage[]
  readonly reactive: boolean
}

export interface PortraitDockRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** `left`/`right` hold the dock against that viewport edge; `floating` leaves it where it is dropped. */
export type DockSide = 'left' | 'right' | 'floating'
/** `switch-side`: a docked portrait dropped past the middle moves to that side, like the native dock. `keep-side`: it returns to its edge. */
export type DockedDrag = 'switch-side' | 'keep-side'

/** Layout preferences shared by the persona and group docks, mirroring the native portrait dock settings. */
export interface DockLayoutSettings {
  readonly enabled: boolean
  readonly open: boolean
  readonly rect: PortraitDockRect
  readonly side: DockSide
  readonly defaultSide: 'left' | 'right'
  /** Locks the dock in place: no moving or resizing. */
  readonly pinned: boolean
  readonly aspectLocked: boolean
  readonly defaultAspectLock: boolean
  /** When off, every open starts from the default size and side. */
  readonly rememberSizePosition: boolean
  /** Size the dock to the image's own pixel size whenever it opens. */
  readonly openAtOriginalSize: boolean
  /** A floating dock dropped near a viewport edge snaps flush to it. */
  readonly snapToEdge: boolean
  readonly dockedDrag: DockedDrag
  readonly hoverControls: boolean
  readonly hoverControlSize: number
  /** 0.1–1: how opaque the portrait image is. */
  readonly opacity: number
  /** 0–1: how visible the border and shadow are; 0 leaves a transparent PNG with no outline. */
  readonly frameOpacity: number
  readonly minWidth: number
  readonly minHeight: number
  readonly maxWidth: number
  readonly maxHeight: number
}

export interface PersonaDockSettings extends DockLayoutSettings {
  /** Clicking a persona avatar in chat opens this dock instead of the character portrait dock. */
  readonly openFromAvatarClicks: boolean
}

export interface GroupDockSettings extends DockLayoutSettings {
  readonly layout: GroupDockLayout
}

export interface RotationSettings {
  readonly intervalSeconds: number
  readonly order: RotationOrder
  readonly advanceOnMessage: boolean
  readonly pauseOnHover: boolean
  readonly crossfadeMs: number
}

export interface ReactionSettings {
  readonly source: ReactionSource
  readonly scope: ReactionScope
  /** Seconds a sprite stays before the resting image returns; `0` keeps it until the next message. */
  readonly holdSeconds: number
  /** Treat each image's gallery caption as an extra trigger word. */
  readonly useCaptions: boolean
  readonly wholeWords: boolean
}

export interface PortraitStudioSettings {
  readonly version: 1
  readonly enabled: boolean
  /** Drive the native character portrait dock with the pinned/rotating/sprite image. */
  readonly applyToCharacterDock: boolean
  readonly rotation: RotationSettings
  readonly reactions: ReactionSettings
  readonly personaDock: PersonaDockSettings
  readonly groupDock: GroupDockSettings
  /** Keyed by `character:<id>` or `persona:<id>`. */
  readonly profiles: Readonly<Record<string, PortraitProfile>>
}
