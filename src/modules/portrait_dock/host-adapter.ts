import type { SuiteHostContext } from '../../suite'
import { asMount } from '../../shared/public-sdk'
import {
  clampPortraitRect,
  portraitBounds,
  resizePortraitRect,
  resolveDockSideForRect,
  resolveFloatingPortraitRect,
  type PortraitDockSide,
  type PortraitResizeHandle,
  type PortraitViewport,
} from './geometry'
import type {
  PortraitActiveState,
  PortraitDockMode,
  PortraitDockRect,
  PortraitDockSettings,
  PortraitPreviewRequest,
  PortraitViewModel,
} from './types'

export const PORTRAIT_SURFACE_ID = 'portrait_dock.workspace'
export const PORTRAIT_MODULE_ID = 'portrait_dock'
export const PORTRAIT_EXTENSION_ID = 'lumiverse_suite'
/** Host intent that core's docked portrait claims with `hostIntentEventName('image-preview')`. */
const IMAGE_PREVIEW_EVENT = 'lumiverse:intent:image-preview'
const RESIZE_HANDLES: readonly PortraitResizeHandle[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']

type JsonRecord = Record<string, unknown>
type Dispose = () => void
type LayoutBox = { readonly x: number; readonly y: number; readonly width: number; readonly height: number }

export interface PortraitDockSurface {
  /** Host-marked wrapper, `display: contents`, mirroring core's host-surface wrapper. */
  readonly wrapper: HTMLElement
  /** The dock root carrying `data-surface-id` and the Suite module markers. */
  readonly root: HTMLElement
  destroy(): void
}

export interface PortraitSideMeasurement {
  readonly bodyWidth: number
  /** Equals `bodyWidth` when the chat is unconstrained, as core does. */
  readonly contentWidth: number
  /** Elements whose resize should trigger a re-anchor. */
  readonly elements: readonly HTMLElement[]
}

export interface PortraitGeometryOptions {
  readonly settings: () => PortraitDockSettings
  readonly aspectRatio: () => number
  /**
   * True for body placements (floating and narrow viewports). Their gestures move freely in
   * x and y and never transfer sides, as core's floating and mobile docks do.
   */
  readonly freeform: () => boolean
  /** Fired once per gesture. `dockSide` is set only for docked moves. */
  readonly onCommit: (rect: PortraitDockRect, dockSide?: PortraitDockSide) => void
}

export interface PortraitDockHostAdapter {
  readActive(): PortraitActiveState
  subscribeActive(listener: (active: PortraitActiveState) => void): Dispose
  resolvePortrait(active: PortraitActiveState): Promise<PortraitViewModel | null>
  readViewport(): PortraitViewport
  /** Core's `(pointer: coarse)` half of its mobile check. */
  readCoarsePointer(): boolean
  subscribeViewport(listener: () => void): Dispose
  createSurface(mode: PortraitDockMode, useBody: boolean): PortraitDockSurface | undefined
  bindGeometry(root: HTMLElement, options: PortraitGeometryOptions): Dispose
  measureSideLayout(root: HTMLElement): PortraitSideMeasurement | undefined
  /** Calls `listener` when any of `elements` resizes, through the public geometry API. */
  watchLayout(elements: readonly HTMLElement[], listener: () => void): Dispose
  subscribePreview(listener: (request: PortraitPreviewRequest) => boolean): Dispose
}

const noop: Dispose = () => undefined

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function positive(value: unknown, fallback: number): number {
  const candidate = finite(value)
  return candidate === undefined || candidate <= 0 ? fallback : candidate
}

function text(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const candidate = value.trim()
  return candidate.length > 0 && candidate.length <= 4096 ? candidate : undefined
}

function valueAt(source: JsonRecord | undefined, keys: readonly string[]): unknown {
  if (!source) return undefined
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(source, key)) return source[key]
  }
  return undefined
}

function textAt(source: JsonRecord | undefined, keys: readonly string[]): string | undefined {
  return text(valueAt(source, keys))
}

function idAt(source: JsonRecord | undefined, keys: readonly string[]): string | null {
  return textAt(source, keys) ?? null
}

function once(action: () => void): Dispose {
  let active = true
  return () => {
    if (!active) return
    active = false
    try { action() } catch { /* teardown stays idempotent */ }
  }
}

function remove(element: Element | undefined): void {
  try { element?.remove() } catch { /* the host may already have retired it */ }
}

function defaultView(): Window | undefined {
  return typeof window === 'undefined' ? undefined : window
}

function normalizeActive(value: unknown): PortraitActiveState {
  const root = isRecord(value) && isRecord(value.active) ? value.active : value
  const record = isRecord(root) ? root : undefined
  const chat = isRecord(record?.chat) ? record.chat : undefined
  const character = isRecord(record?.character) ? record.character : undefined
  return {
    chatId: idAt(record, ['chatId', 'chat_id', 'activeChatId']) ?? idAt(chat, ['id', 'chatId', 'chat_id']),
    characterId: idAt(record, ['characterId', 'character_id', 'activeCharacterId'])
      ?? idAt(character, ['id', 'characterId', 'character_id']),
    avatarImageId: idAt(record, ['avatarImageId', 'avatar_image_id', 'activeChatAvatarId', 'activeAvatarImageId']),
  }
}

function characterRecord(value: unknown): JsonRecord | undefined {
  if (!isRecord(value)) return undefined
  if (isRecord(value.data)) {
    if (isRecord(value.data.character)) return value.data.character
    return value.data
  }
  if (isRecord(value.character)) return value.character
  return value
}

/** Core's precedence: chat avatar override, then its alternate original, then the card original, then the card image. */
function sourceImage(character: JsonRecord, active: PortraitActiveState): { id: string; source: string } | null {
  if (active.avatarImageId) {
    const extensions = isRecord(character.extensions) ? character.extensions : undefined
    const alternates = Array.isArray(extensions?.alternate_avatars)
      ? extensions.alternate_avatars
      : Array.isArray(character.alternate_avatars)
        ? character.alternate_avatars
        : []
    for (const value of alternates) {
      if (!isRecord(value)) continue
      if (textAt(value, ['image_id', 'imageId']) !== active.avatarImageId) continue
      const original = textAt(value, ['original_image_id', 'originalImageId'])
      if (original) return { id: original, source: 'alternate-original' }
    }
    return { id: active.avatarImageId, source: 'avatar-override' }
  }
  const extensions = isRecord(character.extensions) ? character.extensions : undefined
  const original = textAt(character, ['original_image_id', 'originalImageId'])
    ?? textAt(extensions, ['original_image_id', 'originalImageId'])
  if (original) return { id: original, source: 'character-original' }
  const imageId = textAt(character, ['image_id', 'imageId'])
  return imageId ? { id: imageId, source: 'character-image' } : null
}

function imageUrlFor(imageId: string): string {
  return `/api/v1/images/${encodeURIComponent(imageId)}`
}

function characterAvatarUrl(characterId: string): string {
  return `/api/v1/characters/${encodeURIComponent(characterId)}/avatar`
}

function normalizePreview(value: unknown): PortraitPreviewRequest | null {
  if (!isRecord(value)) return null
  const imageUrl = textAt(value, ['imageUrl', 'image_url'])
  if (!imageUrl) return null
  const caption = textAt(value, ['caption', 'alt', 'name'])
  const source = textAt(value, ['source'])
  return {
    imageUrl,
    ...(caption ? { caption } : {}),
    ...(source ? { source } : {}),
  }
}

function layoutBox(value: unknown): LayoutBox | undefined {
  if (!value || typeof value !== 'object') return undefined
  // DOMRect members are prototype accessors, so read them directly.
  const source = value as { x?: unknown; y?: unknown; left?: unknown; top?: unknown; width?: unknown; height?: unknown }
  const width = finite(source.width)
  const height = finite(source.height)
  if (width === undefined || height === undefined) return undefined
  return {
    x: finite(source.x) ?? finite(source.left) ?? 0,
    y: finite(source.y) ?? finite(source.top) ?? 0,
    width: Math.max(0, width),
    height: Math.max(0, height),
  }
}

function toLayoutPx(ctx: SuiteHostContext, rendered: number): number {
  const geometry = ctx.ui?.geometry
  try {
    const converted = finite(geometry?.toLayoutPx(rendered))
    if (converted !== undefined) return converted
  } catch { /* fall through to the scale fallback */ }
  let scale = 1
  try { scale = positive(geometry?.getUiScale(), 1) } catch { scale = 1 }
  return rendered / scale
}

/**
 * Layout box from the host geometry API. Without it (older hosts, test doubles) this is
 * `undefined`, and callers take their existing no-measurement path: the side layout retries
 * and then reveals at the saved rect, and a docked drop keeps its current side.
 */
function layoutRectOf(ctx: SuiteHostContext, element: Element): LayoutBox | undefined {
  try {
    return layoutBox(ctx.ui?.geometry?.layoutElementRect(element))
  } catch {
    return undefined
  }
}

/** Pointer coordinates are rendered px; callers convert them with `toLayoutPx` before doing layout math. */
function pointerOf(event: PointerEvent): { readonly x: number; readonly y: number } | undefined {
  const { clientX, clientY } = event
  const x = finite(clientX)
  const y = finite(clientY)
  return x === undefined || y === undefined ? undefined : { x, y }
}

function readViewport(ctx: SuiteHostContext, view: Window | undefined): PortraitViewport {
  try {
    const size = ctx.ui?.geometry?.layoutViewportSize()
    const width = finite(size?.width)
    const height = finite(size?.height)
    if (width !== undefined && height !== undefined && width > 0 && height > 0) return { width, height }
  } catch { /* fall through */ }
  if (view) return { width: view.innerWidth, height: view.innerHeight }
  return { width: 0, height: 0 }
}

function subscribeSelector(ctx: SuiteHostContext, selector: string, handler: (value: unknown) => void): Dispose {
  try {
    const stop = ctx.state?.subscribe<unknown>(selector, value => handler(value))
    if (typeof stop === 'function') return once(stop)
  } catch { /* optional state surface */ }
  return noop
}

function subscribeEvent(ctx: SuiteHostContext, event: string, handler: (payload: unknown) => void): Dispose {
  try {
    const stop = ctx.events?.on(event, handler)
    if (typeof stop === 'function') return once(stop)
  } catch { /* optional event surface */ }
  return noop
}

function isHandle(value: string | null | undefined): value is PortraitResizeHandle {
  return RESIZE_HANDLES.includes(value as PortraitResizeHandle)
}

/** Duck-typed so the check holds across realms (iframes, JSDOM). */
function eventElement(value: EventTarget | null): Element | undefined {
  const node = value as Partial<Element> | null
  return node && typeof node.closest === 'function' ? (node as Element) : undefined
}

/** Interactive children keep their own click or keyboard behaviour instead of starting a drag. */
function isInteractiveTarget(target: EventTarget | null, surface: Element): boolean {
  let current = eventElement(target)
  if (!current || !surface.contains(current)) return true
  while (current && current !== surface) {
    const tag = current.tagName.toLowerCase()
    if (tag === 'button' || tag === 'a' || tag === 'input' || tag === 'select' || tag === 'textarea') return true
    if (current.hasAttribute('data-portrait-action') || current.getAttribute('role') === 'menuitem') return true
    current = current.parentElement ?? undefined
  }
  return false
}

/** Previews a gesture through the same variables the runtime writes; floating also owns inline position. */
function applyPreview(root: HTMLElement, mode: PortraitDockMode, rect: PortraitDockRect): void {
  root.style.setProperty('--portrait-dock-x', `${rect.x}px`)
  root.style.setProperty('--portrait-dock-y', `${rect.y}px`)
  root.style.setProperty('--portrait-dock-width', `${rect.width}px`)
  root.style.setProperty('--portrait-dock-height', `${rect.height}px`)
  if (mode === 'floating') {
    root.style.left = `${rect.x}px`
    root.style.top = `${rect.y}px`
    root.style.width = `${rect.width}px`
    root.style.height = `${rect.height}px`
  }
}

function mountSurface(wrapper: HTMLElement, mode: PortraitDockMode, release: () => void): PortraitDockSurface | undefined {
  const owner = wrapper.ownerDocument
  if (!owner) {
    release()
    return undefined
  }
  wrapper.setAttribute('data-spindle-host-surface', PORTRAIT_SURFACE_ID)
  wrapper.setAttribute('data-spindle-ext', PORTRAIT_EXTENSION_ID)
  wrapper.setAttribute('data-spindle-ext-id', PORTRAIT_EXTENSION_ID)
  wrapper.style.display = 'contents'
  const root = owner.createElement('section')
  root.setAttribute('data-surface-id', PORTRAIT_SURFACE_ID)
  root.setAttribute('data-spindle-ext', PORTRAIT_EXTENSION_ID)
  root.setAttribute('data-spindle-ext-id', PORTRAIT_EXTENSION_ID)
  root.setAttribute('data-lumiverse-module', PORTRAIT_MODULE_ID)
  root.setAttribute('data-mode', mode)
  wrapper.append(root)
  return {
    wrapper,
    root,
    destroy: once(() => {
      remove(root)
      release()
    }),
  }
}

interface DragState {
  readonly kind: 'move' | PortraitResizeHandle
  readonly pointerId: number | undefined
  readonly startX: number
  readonly startY: number
  readonly startRect: PortraitDockRect
  readonly startLayout: LayoutBox | undefined
  readonly mode: PortraitDockMode
  readonly freeform: boolean
  latest: PortraitDockRect
  deltaX: number
}

export function createPortraitDockHostAdapter(
  ctx: SuiteHostContext,
  view: Window | undefined = defaultView(),
): PortraitDockHostAdapter {
  const readActive = (): PortraitActiveState => {
    let raw: unknown
    try { raw = ctx.state?.get<unknown>('chat.active') } catch { raw = undefined }
    if (raw === undefined) {
      try { raw = ctx.getActiveChat() } catch { raw = undefined }
    }
    return normalizeActive(raw)
  }

  return {
    readActive,

    subscribeActive(listener) {
      const stopState = subscribeSelector(ctx, 'chat.active', value => listener(normalizeActive(value)))
      // Hosts without state selectors still broadcast chat switches.
      const stopEvent = subscribeEvent(ctx, 'CHAT_SWITCHED', () => listener(readActive()))
      return () => {
        stopState()
        stopEvent()
      }
    },

    async resolvePortrait(active) {
      const normalized = normalizeActive(active)
      if (!normalized.chatId || !normalized.characterId) return null
      let raw: unknown
      try {
        raw = await ctx.characters.get(normalized.characterId)
      } catch {
        return null
      }
      const character = characterRecord(raw)
      if (!character) return null
      const selected = sourceImage(character, normalized)
      const name = textAt(character, ['name', 'display_name', 'displayName', 'character_name']) ?? normalized.characterId
      return {
        chatId: normalized.chatId,
        characterId: normalized.characterId,
        name,
        imageUrl: selected ? imageUrlFor(selected.id) : characterAvatarUrl(normalized.characterId),
        source: selected?.source ?? 'character-avatar',
      }
    },

    readViewport: () => readViewport(ctx, view),

    readCoarsePointer() {
      try {
        return view?.matchMedia?.('(pointer: coarse)').matches === true
      } catch {
        return false
      }
    },

    subscribeViewport(listener) {
      if (!view) return noop
      const handler = () => listener()
      view.addEventListener('resize', handler)
      return once(() => view.removeEventListener('resize', handler))
    },

    createSurface(mode, useBody) {
      if (useBody) {
        const dom = ctx.dom
        if (typeof dom?.inject !== 'function' || typeof dom.uninject !== 'function') return undefined
        let injected: Element
        try {
          injected = dom.inject('body', '<div></div>')
        } catch {
          return undefined
        }
        return mountSurface(injected as HTMLElement, mode, () => {
          try { dom.uninject(injected) } catch { remove(injected) }
        })
      }
      let mount: Element
      try {
        mount = ctx.ui.mount(asMount('chat_surface_side'))
      } catch {
        return undefined
      }
      const holder = mount.ownerDocument?.createElement('div')
      if (!holder) return undefined
      mount.append(holder)
      return mountSurface(holder, mode, () => remove(holder))
    },

    bindGeometry(root, options) {
      const surface = root.querySelector<HTMLElement>('.portrait-dock__surface') ?? root
      const doc = root.ownerDocument
      if (!doc) return noop
      let drag: DragState | undefined

      const endListeners = () => {
        doc.removeEventListener('pointermove', onPointerMove)
        doc.removeEventListener('pointerup', onPointerUp)
        doc.removeEventListener('pointercancel', onPointerCancel)
      }

      const finish = (commit: boolean) => {
        const current = drag
        if (!current) return
        drag = undefined
        endListeners()
        root.style.transform = ''
        const settings = options.settings()
        if (!commit) {
          applyPreview(root, settings.mode, settings.rect)
          return
        }
        let dockSide: PortraitDockSide | undefined
        if (current.kind === 'move' && !current.freeform && current.startLayout) {
          dockSide = resolveDockSideForRect(
            { x: current.startLayout.x + current.deltaX, width: current.startLayout.width },
            readViewport(ctx, view),
          )
        }
        options.onCommit(current.latest, dockSide)
      }

      const onPointerMove = (raw: Event) => {
        const current = drag
        if (!current) return
        const event = raw as PointerEvent
        if (current.pointerId !== undefined && event.pointerId !== current.pointerId) return
        const pointer = pointerOf(event)
        if (!pointer) return
        const settings = options.settings()
        const viewport = readViewport(ctx, view)
        const deltaX = toLayoutPx(ctx, pointer.x) - current.startX
        const deltaY = toLayoutPx(ctx, pointer.y) - current.startY
        const start = current.startRect
        const bounds = portraitBounds(settings, viewport)
        let next: PortraitDockRect
        if (current.kind === 'move') {
          if (current.freeform) {
            next = resolveFloatingPortraitRect({ ...start, x: start.x + deltaX, y: start.y + deltaY }, settings, viewport)
          } else {
            // Docked moves preview as a translation; the side flips only on drop.
            next = clampPortraitRect({ ...start, y: start.y + deltaY }, bounds, viewport)
            root.style.transform = `translateX(${deltaX}px)`
          }
        } else {
          const ratio = settings.aspectRatioLocked ? options.aspectRatio() : 0
          const resized = resizePortraitRect(start, current.kind, deltaX, deltaY, bounds, ratio)
          next = current.freeform
            ? resolveFloatingPortraitRect(resized, settings, viewport)
            : clampPortraitRect({ ...start, y: resized.y, width: resized.width, height: resized.height }, bounds, viewport)
        }
        drag = { ...current, latest: next, deltaX }
        applyPreview(root, current.mode, next)
      }

      const onPointerUp = () => finish(true)
      const onPointerCancel = () => finish(false)

      const onPointerDown = (raw: Event) => {
        if (drag) return
        const event = raw as PointerEvent
        if (typeof event.button === 'number' && event.button !== 0) return
        const settings = options.settings()
        if (!settings.open) return
        const target = eventElement(event.target ?? null)
        const handle = target?.closest('[data-resize-handle]') ?? null
        const handleName = handle && surface.contains(handle) ? handle.getAttribute('data-resize-handle') : null
        let kind: DragState['kind'] | undefined
        if (isHandle(handleName)) kind = handleName
        else if (!isInteractiveTarget(event.target ?? null, surface)) kind = 'move'
        if (!kind) return
        const pointer = pointerOf(event)
        if (!pointer) return
        const startRect = { ...settings.rect }
        const freeform = options.freeform()
        drag = {
          kind,
          pointerId: finite(event.pointerId),
          startX: toLayoutPx(ctx, pointer.x),
          startY: toLayoutPx(ctx, pointer.y),
          startRect,
          startLayout: freeform ? undefined : layoutRectOf(ctx, root),
          mode: settings.mode,
          freeform,
          latest: startRect,
          deltaX: 0,
        }
        try { event.preventDefault() } catch { /* optional on host doubles */ }
        doc.addEventListener('pointermove', onPointerMove)
        doc.addEventListener('pointerup', onPointerUp)
        doc.addEventListener('pointercancel', onPointerCancel)
      }

      surface.addEventListener('pointerdown', onPointerDown)
      return once(() => {
        finish(false)
        surface.removeEventListener('pointerdown', onPointerDown)
        endListeners()
      })
    },

    measureSideLayout(root) {
      const body = root.closest<HTMLElement>('[data-lumiverse-surface="chat-body"]')
      if (!body) return undefined
      const column = body.querySelector<HTMLElement>(':scope > [data-lumiverse-surface="chat-column"]')
      const content = column?.querySelector<HTMLElement>(':scope > [data-lumiverse-surface="chat-column-inner"]')
      if (!column || !content) return undefined
      const bodyBox = layoutRectOf(ctx, body)
      if (!bodyBox || !(bodyBox.width > 0)) return undefined
      // ChatView publishes the constrained width inline on the inner column; a
      // missing variable means the chat is unconstrained.
      const declared = Number.parseFloat(content.style.getPropertyValue('--lumiverse-chat-content-width'))
      const contentWidth = Number.isFinite(declared) && declared > 0 ? declared : bodyBox.width
      return { bodyWidth: bodyBox.width, contentWidth, elements: [body, column, content] }
    },

    watchLayout(elements, listener) {
      const geometry = ctx.ui?.geometry
      if (!geometry) return noop
      const controllers: Array<{ destroy(): void }> = []
      const destroyAll = () => {
        for (const controller of controllers.splice(0)) {
          try { controller.destroy() } catch { /* idempotent host cleanup */ }
        }
      }
      try {
        for (const element of elements) {
          controllers.push(geometry.createResizeController(element, () => listener()))
        }
      } catch {
        destroyAll()
        return noop
      }
      return once(destroyAll)
    },

    subscribePreview(listener) {
      if (!view) return noop
      const handler = (event: Event) => {
        const request = normalizePreview((event as CustomEvent<unknown>).detail)
        if (!request) return
        if (listener(request)) event.preventDefault()
      }
      view.addEventListener(IMAGE_PREVIEW_EVENT, handler)
      return once(() => view.removeEventListener(IMAGE_PREVIEW_EVENT, handler))
    },
  }
}
