import type { SuiteHostContext } from '../../suite'
import { isImageId } from './settings-model'

const API = '/api/v1'

export interface ActiveChatSnapshot {
  readonly chatId: string | null
  readonly characterId: string | null
  readonly avatarImageId: string | null
}

export interface GalleryEntry {
  readonly id: string
  readonly imageId: string
  readonly caption: string
}

export interface CharacterInfo {
  readonly id: string
  readonly name: string
  readonly originalImageId: string | null
}

export interface PersonaInfo {
  readonly id: string
  readonly name: string
  readonly imageId: string | null
}

export interface ChatInfo {
  readonly id: string
  readonly characterId: string | null
  readonly isGroup: boolean
  readonly memberIds: readonly string[]
}

export interface MessageSnapshot {
  readonly id: string
  readonly isUser: boolean
  readonly content: string
  readonly characterId: string | null
}

export interface UploadFile {
  readonly name: string
  readonly mimeType: string
  readonly bytes: Uint8Array
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

function seg(id: string): string {
  return encodeURIComponent(id)
}

async function requestJson(url: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { credentials: 'include', ...init })
  if (!response.ok) throw new Error(`PORTRAIT_STUDIO_HTTP_${response.status}`)
  return response.json() as Promise<unknown>
}

export function imageUrl(imageId: string, size?: 'sm' | 'lg'): string {
  return `${API}/images/${seg(imageId)}${size ? `?size=${size}` : ''}`
}

export function characterAvatarUrl(characterId: string): string {
  return `${API}/characters/${seg(characterId)}/avatar`
}

/** Full, uncropped persona avatar — the same variant the native dock shows. */
export function personaAvatarUrl(personaId: string, chatId: string | null): string {
  return `${API}/personas/${seg(personaId)}/avatar?${chatId ? `chat_id=${seg(chatId)}&` : ''}variant=original`
}

/** Same precedence the native portrait dock uses for its own image. */
export function nativeCharacterPortraitUrl(characterId: string, character: CharacterInfo | undefined, chatAvatarImageId: string | null): string {
  if (chatAvatarImageId) return imageUrl(chatAvatarImageId)
  if (character?.originalImageId) return imageUrl(character.originalImageId)
  return characterAvatarUrl(characterId)
}

function toBlob(file: UploadFile): Blob {
  const copy = new Uint8Array(file.bytes.byteLength)
  copy.set(file.bytes)
  return new Blob([copy.buffer], { type: file.mimeType || 'application/octet-stream' })
}

export function normalizeActiveChat(value: unknown): ActiveChatSnapshot {
  const source = record(value) ? value : {}
  return {
    chatId: str(source.chatId),
    characterId: str(source.characterId),
    avatarImageId: str(source.avatarImageId),
  }
}

export interface PortraitStudioHost {
  readActiveChat(): ActiveChatSnapshot
  subscribeActiveChat(listener: (value: ActiveChatSnapshot) => void): () => void
  readPersonaId(): string | null
  subscribePersonaId(listener: (value: string | null) => void): () => void
  subscribeMessageCount(listener: () => void): () => void
  on(event: string, listener: (payload: unknown) => void): () => void
  recentMessages(chatId: string, limit: number): Promise<readonly MessageSnapshot[]>
  getChat(chatId: string): Promise<ChatInfo | null>
  getCharacter(characterId: string): Promise<CharacterInfo | null>
  getPersona(personaId: string): Promise<PersonaInfo | null>
  listGallery(characterId: string): Promise<readonly GalleryEntry[]>
  uploadToGallery(characterId: string, file: UploadFile): Promise<GalleryEntry | null>
  uploadImage(file: UploadFile): Promise<string | null>
  pickImages(): Promise<readonly UploadFile[]>
}

function toMessage(value: unknown): MessageSnapshot | null {
  if (!record(value)) return null
  const id = str(value.id)
  if (!id) return null
  const extra = record(value.extra) ? value.extra : {}
  const isUser = value.is_user === true || value.role === 'user'
  return {
    id,
    isUser,
    content: typeof value.content === 'string' ? value.content : '',
    characterId: str(extra.character_id) ?? str(value.character_id),
  }
}

export function createPortraitStudioHost(ctx: SuiteHostContext): PortraitStudioHost {
  const state = ctx.state
  const subscribe = <T>(selector: string, listener: (value: T) => void): (() => void) => {
    try {
      const stop = state?.subscribe<T>(selector, listener)
      return typeof stop === 'function' ? stop : () => undefined
    } catch {
      return () => undefined
    }
  }
  const read = <T>(selector: string): T | undefined => {
    try { return state?.get<T>(selector) } catch { return undefined }
  }

  return {
    readActiveChat() {
      const fromState = read<unknown>('chat.active')
      if (fromState !== undefined) return normalizeActiveChat(fromState)
      try { return normalizeActiveChat(ctx.getActiveChat()) } catch { return normalizeActiveChat(null) }
    },
    subscribeActiveChat(listener) {
      const stopState = subscribe<unknown>('chat.active', value => listener(normalizeActiveChat(value)))
      // Older hosts without state selectors still broadcast chat switches.
      const stopEvent = state ? () => undefined : this.on('CHAT_SWITCHED', () => listener(this.readActiveChat()))
      return () => { stopState(); stopEvent() }
    },
    readPersonaId() {
      return str(read<unknown>('persona.activeId'))
    },
    subscribePersonaId(listener) {
      return subscribe<unknown>('persona.activeId', value => listener(str(value)))
    },
    subscribeMessageCount(listener) {
      return subscribe<unknown>('chat.messageCount', () => listener())
    },
    on(event, listener) {
      try {
        const stop = ctx.events?.on(event, listener)
        return typeof stop === 'function' ? stop : () => undefined
      } catch {
        return () => undefined
      }
    },
    async recentMessages(chatId, limit) {
      // `getRecent` ships on current hosts but is not in the published typings yet.
      const messages = ctx.messages
      const getRecent: unknown = messages ? Reflect.get(messages, 'getRecent') : undefined
      if (typeof getRecent === 'function') {
        try {
          const recent: unknown = getRecent.call(messages, limit)
          if (Array.isArray(recent)) return recent.map(toMessage).filter((entry): entry is MessageSnapshot => entry !== null)
        } catch {
          // Fall back to the authenticated REST tail below.
        }
      }
      const body = await requestJson(`${API}/chats/${seg(chatId)}/messages?tail=true&limit=${limit}`)
      const list = Array.isArray(body) ? body : record(body) && Array.isArray(body.data) ? body.data : []
      return list.map(toMessage).filter((entry): entry is MessageSnapshot => entry !== null)
    },
    async getChat(chatId) {
      const body = await requestJson(`${API}/chats/${seg(chatId)}`)
      if (!record(body)) return null
      const metadata = record(body.metadata) ? body.metadata : {}
      const characterId = str(body.character_id)
      const derived = Array.isArray(body.group_character_ids) ? body.group_character_ids : undefined
      const rawIds = derived ?? (Array.isArray(metadata.character_ids) ? metadata.character_ids : [])
      const memberIds = rawIds.filter(isImageId)
      const isGroup = body.is_group === true || (metadata.group === true && memberIds.length > 0)
      return { id: chatId, characterId, isGroup, memberIds: isGroup ? memberIds : [] }
    },
    async getCharacter(characterId) {
      let body: unknown
      try {
        body = typeof ctx.characters?.get === 'function'
          ? await ctx.characters.get(characterId)
          : await requestJson(`${API}/characters/${seg(characterId)}`)
      } catch {
        body = await requestJson(`${API}/characters/${seg(characterId)}`)
      }
      if (!record(body)) return null
      const extensions = record(body.extensions) ? body.extensions : {}
      return {
        id: characterId,
        name: str(body.name) ?? 'Character',
        originalImageId: str(extensions.original_image_id),
      }
    },
    async getPersona(personaId) {
      const body = await requestJson(`${API}/personas/${seg(personaId)}`)
      if (!record(body)) return null
      return { id: personaId, name: str(body.name) ?? 'Persona', imageId: str(body.image_id) }
    },
    async listGallery(characterId) {
      const body = await requestJson(`${API}/characters/${seg(characterId)}/gallery`)
      const list = Array.isArray(body) ? body : record(body) && Array.isArray(body.data) ? body.data : []
      const out: GalleryEntry[] = []
      for (const item of list) {
        if (!record(item) || !isImageId(item.image_id)) continue
        out.push({ id: str(item.id) ?? item.image_id, imageId: item.image_id, caption: typeof item.caption === 'string' ? item.caption : '' })
      }
      return out
    },
    async uploadToGallery(characterId, file) {
      const form = new FormData()
      form.append('image', toBlob(file), file.name)
      form.append('caption', file.name.replace(/\.[a-z0-9]{2,5}$/i, ''))
      const item = await requestJson(`${API}/characters/${seg(characterId)}/gallery`, { method: 'POST', body: form })
      if (!record(item) || !isImageId(item.image_id)) return null
      return { id: str(item.id) ?? item.image_id, imageId: item.image_id, caption: typeof item.caption === 'string' ? item.caption : '' }
    },
    async uploadImage(file) {
      const form = new FormData()
      form.append('image', toBlob(file), file.name)
      const body = await requestJson(`${API}/images`, { method: 'POST', body: form })
      return record(body) && isImageId(body.id) ? body.id : null
    },
    async pickImages() {
      if (typeof ctx.uploads?.pickFile !== 'function') return []
      const files = await ctx.uploads.pickFile({ accept: ['image/*'], multiple: true, maxSizeBytes: 50 * 1024 * 1024 })
      return files.map(file => ({ name: file.name, mimeType: file.mimeType, bytes: file.bytes }))
    },
  }
}
