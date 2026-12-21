import type { SuiteModule, SuiteModuleContext } from '../../suite'
import type { SuiteSettingsAPI } from '../../shared/settings'
import { createPointerReader, type DockTile } from './dock'
import { openProfileEditor } from './editor'
import { createPortraitDock, type PortraitDock } from './portrait-dock'
import {
  characterAvatarUrl,
  createPortraitStudioHost,
  imageUrl,
  nativeCharacterPortraitUrl,
  personaAvatarUrl,
  type ActiveChatSnapshot,
  type CharacterInfo,
  type ChatInfo,
  type MessageSnapshot,
  type PersonaInfo,
  type PortraitStudioHost,
} from './host'
import { matchExpressionLabel, matchSprite, nextRotationIndex, restingImageId } from './selection'
import {
  PORTRAIT_STUDIO_SETTINGS_KEY,
  defaultPortraitStudioSettings,
  getProfile,
  isImageId,
  normalizePortraitStudioSettings,
  profileKey,
  withProfile,
} from './settings-model'
import { renderPortraitStudioSettings, type SettingsView } from './settings-view'
import { PORTRAIT_STUDIO_CSS } from './styles'
import type { DockLayoutSettings, PortraitStudioSettings, PortraitTargetKind } from './types'

const IMAGE_PREVIEW_INTENT = 'lumiverse:intent:image-preview'
const PERSONA_AVATAR_PATH = /\/api\/v1\/personas\/([A-Za-z0-9_-]{1,128})\/avatar(?:[?#]|$)/
const IMAGE_PATH = /\/api\/v1\/images\/([A-Za-z0-9_-]{1,128})(?:[?#]|$)/
/** Lets the native dock finish its own chat-switch avatar sync before it is overridden. */
const CHAT_SWITCH_SETTLE_MS = 350
const ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="14" height="18" rx="2"/><circle cx="10" cy="10" r="3"/><path d="M5 19c1-3 3-4 5-4s4 1 5 4"/><path d="M20 7v10"/></svg>'

interface Reaction {
  readonly imageId: string
  readonly expires: number | null
}

interface CoreDockSnapshot {
  readonly enabled: boolean
  readonly open: boolean
}

function hashText(text: string): string {
  let hash = 5381
  for (let index = 0; index < text.length; index += 1) hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0
  return `${text.length}:${hash}`
}

function sameJson(left: unknown, right: unknown): boolean {
  try { return JSON.stringify(left) === JSON.stringify(right) } catch { return false }
}

function readCoreDock(settings: SuiteSettingsAPI | undefined): CoreDockSnapshot {
  try {
    const value = settings?.core.get<Record<string, unknown>>('portraitDockSettings')
    return { enabled: value?.enabled === true, open: value?.open === true }
  } catch {
    return { enabled: false, open: false }
  }
}

export function createPortraitStudioModule(): SuiteModule {
  let stopCurrent: (() => void) | undefined

  return {
    id: 'portrait_studio',
    async start(context?: SuiteModuleContext) {
      stopCurrent?.()
      stopCurrent = undefined
      if (!context) return
      const settingsApi = context.settings
      const ctx = context.host
      const host: PortraitStudioHost = createPortraitStudioHost(ctx)
      let alive = true
      // A stop during the settings read must cancel the rest of this start.
      stopCurrent = () => { alive = false }
      const disposers: Array<() => void> = []
      const later = (fn: () => void) => { if (alive) fn() }

      let settings: PortraitStudioSettings = normalizePortraitStudioSettings(
        settingsApi ? await settingsApi.get<unknown>(PORTRAIT_STUDIO_SETTINGS_KEY).catch(() => undefined) : undefined,
      )
      if (!alive) return

      let active: ActiveChatSnapshot = host.readActiveChat()
      let personaId: string | null = host.readPersonaId()
      let chat: ChatInfo | null = null
      let speakerId: string | null = null
      let generating = false
      let lastMessageKey: string | null = null
      let lastMessageId: string | null = null
      let coreDispatched: { chatId: string; url: string } | null = null
      let coreOpen = readCoreDock(settingsApi).open
      const characters = new Map<string, CharacterInfo>()
      const personas = new Map<string, PersonaInfo>()
      const pending = new Set<string>()
      const rotation = new Map<string, number>()
      const reactions = new Map<string, Reaction>()
      let personaDock: PortraitDock | undefined
      /** The persona whose avatar was clicked in chat; falls back to the active persona. */
      let shownPersona: { id: string; url: string } | null = null
      let groupDock: PortraitDock | undefined
      let tickTimer: ReturnType<typeof setInterval> | undefined
      let tickInterval = 0
      let reactionTimer: ReturnType<typeof setTimeout> | undefined
      let settleTimer: ReturnType<typeof setTimeout> | undefined
      let view: SettingsView | undefined
      let tab: { root: HTMLElement; activate(): void; destroy(): void } | undefined
      let lastPointer = { x: 24, y: 24 }

      const characterKey = (id: string) => profileKey('character', id)
      const personaKey = (id: string) => profileKey('persona', id)

      // ---- data loading -------------------------------------------------
      /** Failed lookups wait before retrying, so a missing record cannot spin refresh. */
      const failedAt = new Map<string, number>()
      const LOOKUP_RETRY_MS = 30_000
      const lookup = <T>(cacheKey: string, cache: Map<string, T>, id: string, load: (id: string) => Promise<T | null>): T | undefined => {
        const cached = cache.get(id)
        if (cached || pending.has(cacheKey)) return cached
        const failed = failedAt.get(cacheKey)
        if (failed !== undefined && Date.now() - failed < LOOKUP_RETRY_MS) return undefined
        pending.add(cacheKey)
        load(id)
          .then(info => {
            if (info) { cache.set(id, info); failedAt.delete(cacheKey) } else failedAt.set(cacheKey, Date.now())
          })
          .catch(() => { failedAt.set(cacheKey, Date.now()) })
          .finally(() => { pending.delete(cacheKey); later(refresh) })
        return undefined
      }
      const ensureCharacter = (id: string) => lookup(`c:${id}`, characters, id, host.getCharacter)
      const ensurePersona = (id: string) => lookup(`p:${id}`, personas, id, host.getPersona)

      // ---- image resolution ---------------------------------------------
      const imageFor = (key: string): string | null => {
        const profile = settings.profiles[key]
        if (!profile) return null
        const reaction = reactions.get(key)
        if (reaction && profile.reactive) return imageUrl(reaction.imageId)
        const resting = restingImageId(profile, rotation.get(key) ?? 0)
        return resting ? imageUrl(resting) : null
      }

      const groupVisible = () => settings.enabled && settings.groupDock.enabled && settings.groupDock.open && chat?.isGroup === true
      const personaTarget = (): string | null => shownPersona?.id ?? personaId
      const personaVisible = () => settings.enabled && settings.personaDock.enabled && settings.personaDock.open && personaTarget() !== null && active.chatId !== null
      const coreActive = () => settings.enabled && settings.applyToCharacterDock && active.chatId !== null && active.characterId !== null

      const displayedKeys = (): string[] => {
        const keys = new Set<string>()
        if (coreActive()) keys.add(characterKey(active.characterId!))
        if (personaVisible()) keys.add(personaKey(personaTarget()!))
        if (groupVisible()) for (const id of chat!.memberIds) keys.add(characterKey(id))
        return [...keys]
      }

      // The native dock is host DOM the suite must not scrape, so hover pauses only extension-owned docks.
      const isHovered = (key: string): boolean => {
        const target = personaTarget()
        if (target && key === personaKey(target) && personaDock?.isHovered()) return true
        if (key.startsWith('character:') && groupDock?.isHovered() && chat?.memberIds.includes(key.slice(10))) return true
        return false
      }

      // ---- native character dock ------------------------------------------
      const dispatchCore = (url: string, caption: string) => {
        try {
          globalThis.dispatchEvent(new CustomEvent(IMAGE_PREVIEW_INTENT, {
            detail: { imageUrl: url, caption, source: 'portrait-studio' },
            cancelable: true,
          }))
        } catch {
          // Hosts without the intent bridge keep their native portrait.
        }
      }
      const restoreCore = () => {
        if (!coreDispatched || !coreOpen || active.chatId !== coreDispatched.chatId || !active.characterId) {
          coreDispatched = null
          return
        }
        const character = characters.get(active.characterId)
        dispatchCore(nativeCharacterPortraitUrl(active.characterId, character, active.avatarImageId), character?.name ?? 'Portrait')
        coreDispatched = null
      }
      const applyCore = () => {
        if (settleTimer !== undefined) return
        if (!coreOpen) { coreDispatched = null; return }
        if (!coreActive()) { restoreCore(); return }
        const characterId = active.characterId!
        const url = imageFor(characterKey(characterId))
        if (!url) { restoreCore(); return }
        if (coreDispatched?.chatId === active.chatId && coreDispatched.url === url) return
        const character = ensureCharacter(characterId)
        coreDispatched = { chatId: active.chatId!, url }
        dispatchCore(url, character?.name ?? 'Portrait')
      }

      // ---- extra docks ----------------------------------------------------
      const syncDocks = () => {
        const wantPersona = settings.enabled && settings.personaDock.enabled
        if (wantPersona && !personaDock) {
          personaDock = createPortraitDock({
            ctx,
            id: 'persona',
            label: 'Persona portrait',
            defaultRect: defaultPortraitStudioSettings().personaDock.rect,
            onChange: patch => updateDock('personaDock', patch),
            onClose: () => updateDock('personaDock', { open: false }),
            onEdit: () => openEditor('persona', personaTarget()),
          })
        } else if (!wantPersona && personaDock) {
          personaDock.destroy()
          personaDock = undefined
        }
        const wantGroup = settings.enabled && settings.groupDock.enabled
        if (wantGroup && !groupDock) {
          groupDock = createPortraitDock({
            ctx,
            id: 'group',
            label: 'Group portrait',
            defaultRect: defaultPortraitStudioSettings().groupDock.rect,
            onChange: patch => updateDock('groupDock', patch),
            onClose: () => updateDock('groupDock', { open: false }),
            onEdit: key => {
              const id = key?.startsWith('character:') ? key.slice(10) : speakerId
              if (id) openEditor('character', id)
            },
          })
        } else if (!wantGroup && groupDock) {
          groupDock.destroy()
          groupDock = undefined
        }

        const fade = settings.rotation.crossfadeMs
        if (personaDock) {
          const target = personaTarget()
          const tiles: DockTile[] = []
          if (personaVisible() && target) {
            const key = personaKey(target)
            const url = imageFor(key) ?? (shownPersona?.id === target ? shownPersona.url : personaAvatarUrl(target, active.chatId))
            tiles.push({ key, name: ensurePersona(target)?.name ?? 'Persona', imageUrl: url, active: true })
          }
          personaDock.render({ tiles, layout: 'speaker', visible: tiles.length > 0, crossfadeMs: fade, settings: settings.personaDock, openKey: target ?? '' })
        }
        if (groupDock) {
          const tiles: DockTile[] = []
          if (groupVisible()) {
            const speaker = speakerId && chat!.memberIds.includes(speakerId) ? speakerId : chat!.characterId ?? chat!.memberIds[0]
            for (const id of chat!.memberIds) {
              const info = ensureCharacter(id)
              const key = characterKey(id)
              tiles.push({ key, name: info?.name ?? 'Character', imageUrl: imageFor(key) ?? characterAvatarUrl(id), active: id === speaker })
            }
          }
          groupDock.render({ tiles, layout: settings.groupDock.layout, visible: tiles.length > 0, crossfadeMs: fade, settings: settings.groupDock, openKey: active.chatId ?? '' })
        }
      }

      // ---- settings view ----------------------------------------------------
      const renderView = () => {
        if (!view) return
        const names = new Map<string, string>()
        for (const [id, info] of characters) names.set(characterKey(id), info.name)
        for (const [id, info] of personas) names.set(personaKey(id), info.name)
        view.render(settings, {
          characterName: active.characterId ? (ensureCharacter(active.characterId)?.name ?? 'this character') : null,
          personaName: personaId ? (ensurePersona(personaId)?.name ?? 'this persona') : null,
          inGroupChat: chat?.isGroup === true,
          coreDockAvailable: readCoreDock(settingsApi).enabled,
        }, names)
      }

      // ---- timers -----------------------------------------------------------
      const scheduleReactionExpiry = () => {
        if (reactionTimer !== undefined) clearTimeout(reactionTimer)
        reactionTimer = undefined
        let soonest = Number.POSITIVE_INFINITY
        for (const reaction of reactions.values()) if (reaction.expires !== null) soonest = Math.min(soonest, reaction.expires)
        if (!Number.isFinite(soonest)) return
        reactionTimer = setTimeout(() => {
          reactionTimer = undefined
          const now = Date.now()
          for (const [key, reaction] of reactions) if (reaction.expires !== null && reaction.expires <= now) reactions.delete(key)
          later(refresh)
        }, Math.max(50, soonest - Date.now()))
      }

      const advance = (keys: readonly string[], respectHover: boolean) => {
        let changed = false
        for (const key of keys) {
          const profile = settings.profiles[key]
          if (!profile || profile.mode !== 'rotate' || profile.images.length < 2) continue
          if (reactions.has(key) && profile.reactive) continue
          if (respectHover && settings.rotation.pauseOnHover && isHovered(key)) continue
          rotation.set(key, nextRotationIndex(rotation.get(key) ?? 0, profile.images.length, settings.rotation.order))
          changed = true
        }
        return changed
      }

      const syncTicker = () => {
        const wanted = settings.enabled ? settings.rotation.intervalSeconds * 1000 : 0
        if (wanted === tickInterval) return
        if (tickTimer !== undefined) clearInterval(tickTimer)
        tickTimer = undefined
        tickInterval = wanted
        if (wanted > 0) tickTimer = setInterval(() => later(() => { if (advance(displayedKeys(), true)) refresh() }), wanted)
      }

      function refresh() {
        if (!alive) return
        if (!settings.enabled) restoreCore()
        else applyCore()
        syncDocks()
        syncTicker()
        renderView()
      }

      // ---- persistence ------------------------------------------------------
      async function commit(next: PortraitStudioSettings): Promise<void> {
        const normalized = normalizePortraitStudioSettings(next)
        if (sameJson(normalized, settings)) return
        settings = normalized
        refresh()
        if (!settingsApi) throw new Error('Settings storage is unavailable.')
        await settingsApi.set(PORTRAIT_STUDIO_SETTINGS_KEY, normalized)
      }
      const update = (mutate: (current: PortraitStudioSettings) => PortraitStudioSettings) => {
        commit(mutate(settings)).catch(error => console.warn('[Lumiverse Suite] Portrait Studio settings were not saved:', error))
      }
      function updateDock(dock: 'personaDock' | 'groupDock', patch: Partial<DockLayoutSettings>) {
        update(s => ({ ...s, [dock]: { ...s[dock], ...patch } }))
      }

      // ---- reactions ----------------------------------------------------------
      const holdUntil = () => settings.reactions.holdSeconds > 0 ? Date.now() + settings.reactions.holdSeconds * 1000 : null

      const reactToMessage = (message: MessageSnapshot) => {
        if (settings.reactions.source === 'expressions') return
        const speaker = message.isUser
          ? (personaTarget() ? personaKey(personaTarget()!) : null)
          : characterKey(message.characterId ?? speakerId ?? active.characterId ?? '')
        const targets = settings.reactions.scope === 'any' ? displayedKeys() : speaker ? [speaker] : []
        const options = { useCaptions: settings.reactions.useCaptions, wholeWords: settings.reactions.wholeWords }
        for (const key of targets) {
          const profile = settings.profiles[key]
          if (!profile?.reactive || profile.images.length === 0) continue
          const match = matchSprite(message.content, profile.images, options)
          if (match) reactions.set(key, { imageId: match.imageId, expires: holdUntil() })
          else if (settings.reactions.holdSeconds === 0) reactions.delete(key)
        }
        scheduleReactionExpiry()
      }

      let evaluating = false
      let evaluateAgain = false
      const evaluateLatest = async (initial = false) => {
        if (!settings.enabled || !active.chatId) return
        if (evaluating) { evaluateAgain = true; return }
        evaluating = true
        const chatId = active.chatId
        try {
          const messages = await host.recentMessages(chatId, 4)
          if (!alive || active.chatId !== chatId) return
          const latest = messages.at(-1)
          if (!latest) return
          const key = `${latest.id}:${hashText(latest.content)}`
          if (key === lastMessageKey) return
          const isNew = latest.id !== lastMessageId
          lastMessageKey = key
          lastMessageId = latest.id
          const lastCharacterMessage = [...messages].reverse().find(message => !message.isUser)
          if (lastCharacterMessage?.characterId) speakerId = lastCharacterMessage.characterId
          if (isNew && !initial && settings.rotation.advanceOnMessage) advance(displayedKeys(), false)
          reactToMessage(latest)
          refresh()
        } catch {
          // Message reads are best effort; the next event retries.
        } finally {
          evaluating = false
          if (evaluateAgain && alive) { evaluateAgain = false; void evaluateLatest() }
        }
      }

      const onExpression = (payload: unknown) => {
        if (!settings.enabled || settings.reactions.source === 'keywords') return
        const value = payload as { chatId?: unknown; characterId?: unknown; label?: unknown; imageId?: unknown } | null
        if (!value || value.chatId !== active.chatId || typeof value.characterId !== 'string') return
        const key = characterKey(value.characterId)
        const profile = settings.profiles[key]
        if (!profile?.reactive) return
        const label = typeof value.label === 'string' ? value.label : ''
        const imageId = matchExpressionLabel(label, profile.images, settings.reactions.useCaptions)
          ?? (isImageId(value.imageId) ? value.imageId : null)
        if (!imageId) return
        reactions.set(key, { imageId, expires: holdUntil() })
        scheduleReactionExpiry()
        refresh()
      }

      // ---- chat / persona tracking -------------------------------------------
      let chatToken = 0
      const onActiveChat = (next: ActiveChatSnapshot) => {
        const chatChanged = next.chatId !== active.chatId
        const avatarChanged = next.avatarImageId !== active.avatarImageId || next.characterId !== active.characterId
        active = next
        if (!chatChanged && !avatarChanged) return
        // The native dock re-syncs its own avatar on these changes; re-apply once it settles.
        coreDispatched = null
        if (settleTimer !== undefined) clearTimeout(settleTimer)
        settleTimer = setTimeout(() => { settleTimer = undefined; later(refresh) }, CHAT_SWITCH_SETTLE_MS)
        if (chatChanged) {
          chat = null
          shownPersona = null
          speakerId = null
          lastMessageKey = null
          lastMessageId = null
          reactions.clear()
          scheduleReactionExpiry()
          const token = ++chatToken
          if (next.chatId) {
            host.getChat(next.chatId).then(info => {
              if (!alive || token !== chatToken) return
              chat = info
              refresh()
            }).catch(() => undefined)
            void evaluateLatest(true)
          }
        }
        if (next.characterId) ensureCharacter(next.characterId)
        refresh()
      }

      const onPersona = (next: string | null) => {
        if (next === personaId) return
        personaId = next
        shownPersona = null
        refresh()
      }

      // ---- editors & entry points ---------------------------------------------
      function openEditor(kind: PortraitTargetKind, explicitId?: string | null) {
        const id = explicitId ?? (kind === 'character' ? active.characterId : personaTarget())
        if (!id) return
        const key = profileKey(kind, id)
        const open = async () => {
          let name = kind === 'character' ? characters.get(id)?.name : personas.get(id)?.name
          let ownImageId: string | null = null
          try {
            if (kind === 'character' && !name) name = (await host.getCharacter(id))?.name
            if (kind === 'persona') {
              const info = personas.get(id) ?? await host.getPersona(id)
              if (info) { personas.set(id, info); name = info.name; ownImageId = info.imageId }
            }
          } catch {
            // The editor still works with a generic title.
          }
          if (!alive) return
          openProfileEditor({
            ctx,
            host,
            target: { kind, id, name: name ?? (kind === 'character' ? 'Character' : 'Persona'), ownImageId },
            profile: getProfile(settings, key),
            useCaptions: settings.reactions.useCaptions,
            onSave: async profile => {
              rotation.set(key, 0)
              reactions.delete(key)
              await commit(withProfile(settings, key, profile))
            },
          })
        }
        void open()
      }

      const openMenu = async () => {
        const show = ctx.ui?.showContextMenu
        if (typeof show !== 'function') { openEditor('character'); return }
        const characterName = active.characterId ? characters.get(active.characterId)?.name ?? 'character' : null
        const personaName = personaTarget() ? personas.get(personaTarget()!)?.name ?? 'persona' : null
        const personaShown = settings.personaDock.enabled && settings.personaDock.open
        const groupShown = settings.groupDock.enabled && settings.groupDock.open
        const result = await show.call(ctx.ui, {
          position: lastPointer,
          items: [
            { key: 'character', label: characterName ? `Edit images for ${characterName}` : 'Open a chat to edit character images', disabled: !characterName },
            { key: 'persona', label: personaName ? `Edit images for ${personaName}` : 'No active persona', disabled: !personaName },
            { key: 'd1', label: '', type: 'divider' },
            { key: 'toggle-persona', label: personaShown ? 'Hide persona dock' : 'Show persona dock', active: personaShown },
            { key: 'toggle-group', label: groupShown ? 'Hide group dock' : 'Show group dock', active: groupShown },
            { key: 'd2', label: '', type: 'divider' },
            { key: 'settings', label: 'Portrait Studio settings', disabled: !tab },
          ],
        }).catch(() => ({ selectedKey: null }))
        if (!alive) return
        switch (result.selectedKey) {
          case 'character': openEditor('character'); break
          case 'persona': openEditor('persona'); break
          case 'toggle-persona': update(s => ({ ...s, enabled: true, personaDock: { ...s.personaDock, enabled: true, open: !personaShown } })); break
          case 'toggle-group': update(s => ({ ...s, enabled: true, groupDock: { ...s.groupDock, enabled: true, open: !groupShown } })); break
          case 'settings': try { tab?.activate() } catch { /* settings tab unavailable */ } break
        }
      }

      // ---- wiring ---------------------------------------------------------------
      disposers.push(context.styles.add(PORTRAIT_STUDIO_CSS, { scope: 'global' }))
      const readPointer = createPointerReader(ctx)
      const trackPointer = (event: PointerEvent) => { lastPointer = readPointer(event) }
      globalThis.document?.addEventListener('pointerdown', trackPointer, true)
      disposers.push(() => globalThis.document?.removeEventListener('pointerdown', trackPointer, true))

      // Persona avatar clicks open the persona dock; the native dock keeps the character.
      // Capture on window runs before the native dock's own listener for the same intent.
      const personaFromPreview = (url: string): string | null => {
        const direct = PERSONA_AVATAR_PATH.exec(url)?.[1]
        if (direct) return direct
        const imageId = IMAGE_PATH.exec(url)?.[1]
        if (!imageId) return null
        for (const info of personas.values()) if (info.imageId === imageId) return info.id
        return null
      }
      const onPreviewIntent = (event: Event) => {
        if (!settings.enabled || !settings.personaDock.openFromAvatarClicks) return
        const detail = (event as CustomEvent<unknown>).detail
        if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return
        const { imageUrl: url, source } = detail as { imageUrl?: unknown; source?: unknown }
        if (source === 'portrait-studio' || typeof url !== 'string') return
        const id = personaFromPreview(url)
        if (!id) return
        event.preventDefault()
        event.stopImmediatePropagation()
        shownPersona = { id, url }
        ensurePersona(id)
        if (settings.personaDock.enabled && settings.personaDock.open) refresh()
        else updateDock('personaDock', { enabled: true, open: true })
      }
      globalThis.addEventListener?.(IMAGE_PREVIEW_INTENT, onPreviewIntent, true)
      disposers.push(() => globalThis.removeEventListener?.(IMAGE_PREVIEW_INTENT, onPreviewIntent, true))
      if (personaId) ensurePersona(personaId)

      disposers.push(host.subscribeActiveChat(onActiveChat))
      disposers.push(host.subscribePersonaId(onPersona))
      disposers.push(host.subscribeMessageCount(() => { if (!generating) void evaluateLatest() }))
      disposers.push(host.on('GENERATION_STARTED', () => { generating = true }))
      for (const event of ['GENERATION_ENDED', 'GENERATION_STOPPED'] as const) {
        disposers.push(host.on(event, () => { generating = false; void evaluateLatest() }))
      }
      for (const event of ['MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED'] as const) {
        disposers.push(host.on(event, () => { if (!generating) void evaluateLatest() }))
      }
      disposers.push(host.on('EXPRESSION_CHANGED', onExpression))
      disposers.push(host.on('PERSONA_CHANGED', payload => {
        const id = (payload as { id?: unknown } | null)?.id
        if (typeof id === 'string') { personas.delete(id); failedAt.delete(`p:${id}`); refresh() }
      }))
      disposers.push(host.on('CHARACTER_EDITED', payload => {
        const id = (payload as { id?: unknown } | null)?.id
        if (typeof id === 'string') { characters.delete(id); failedAt.delete(`c:${id}`); refresh() }
      }))
      if (settingsApi) {
        disposers.push(settingsApi.watch<unknown>(PORTRAIT_STUDIO_SETTINGS_KEY, value => {
          if (value === undefined) return
          const next = normalizePortraitStudioSettings(value)
          if (sameJson(next, settings)) return
          settings = next
          refresh()
        }))
        try {
          disposers.push(settingsApi.core.watch<Record<string, unknown> | undefined>('portraitDockSettings', value => {
            const open = value?.open === true
            if (open === coreOpen) { renderView(); return }
            coreOpen = open
            coreDispatched = null
            refresh()
          }))
        } catch {
          // Hosts without canonical core settings never expose the native dock intent either.
        }
      }

      const ui = ctx.ui
      try {
        if (typeof ui?.registerSettingsTab === 'function') {
          const registration = ui.registerSettingsTab({
            id: 'portrait-studio',
            title: 'Portrait Studio',
            shortName: 'Portraits',
            iconSvg: ICON_SVG,
            description: 'Rotating, pinned, and sprite portraits plus persona and group portrait docks.',
            keywords: ['portrait', 'sprite', 'rotate', 'gallery', 'persona', 'group', 'expression', 'avatar'],
          })
          tab = registration
          view = renderPortraitStudioSettings(registration.root, {
            update,
            editCharacter: () => openEditor('character'),
            editPersona: () => openEditor('persona'),
            removeProfile: key => { rotation.delete(key); reactions.delete(key); update(s => withProfile(s, key, null)) },
          })
        }
      } catch (error) {
        console.warn('[Lumiverse Suite] Portrait Studio settings tab is unavailable:', error)
      }
      try {
        if (typeof ui?.registerInputBarAction === 'function') {
          const action = ui.registerInputBarAction({
            id: 'portrait-studio',
            label: 'Portrait Studio',
            subtitle: 'Pin, rotate, and sprite portraits',
            iconSvg: ICON_SVG,
            enabled: true,
          })
          const stopClick = action.onClick(() => { void openMenu() })
          disposers.push(() => { stopClick(); action.destroy() })
        }
      } catch (error) {
        console.warn('[Lumiverse Suite] Portrait Studio quick action is unavailable:', error)
      }

      stopCurrent = () => {
        if (!alive) return
        if (settings.enabled) restoreCore()
        alive = false
        if (tickTimer !== undefined) clearInterval(tickTimer)
        if (reactionTimer !== undefined) clearTimeout(reactionTimer)
        if (settleTimer !== undefined) clearTimeout(settleTimer)
        for (const dispose of disposers.splice(0).reverse()) {
          try { dispose() } catch { /* best-effort teardown */ }
        }
        personaDock?.destroy()
        groupDock?.destroy()
        personaDock = undefined
        groupDock = undefined
        view?.destroy()
        try { tab?.destroy() } catch { /* host cleanup is best effort */ }
      }

      if (active.characterId) ensureCharacter(active.characterId)
      if (active.chatId) {
        const token = ++chatToken
        host.getChat(active.chatId).then(info => {
          if (!alive || token !== chatToken) return
          chat = info
          refresh()
        }).catch(() => undefined)
        void evaluateLatest(true)
      }
      refresh()
    },
    stop() {
      stopCurrent?.()
      stopCurrent = undefined
    },
  }
}
