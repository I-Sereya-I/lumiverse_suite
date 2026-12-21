/**
 * Same-origin REST helpers for the Suite homepage library. This is the only module in the
 * homepage library that calls `fetch`. Requests carry the session cookie (`credentials:
 * 'include'`) like every other same-origin call in the app, and each one has a timeout.
 */
import type { HomepageSummaryParams } from './suite-model'

export const HOMEPAGE_API_BASE = '/api/v1'
const DEFAULT_TIMEOUT_MS = 30_000

export interface HomepageCharacterSummary {
  id: string
  name: string
  description?: string
  preview_description: string
  creator: string
  folder?: string
  tags: string[]
  image_id: string | null
  library_scope?: string
  created_at?: number
  updated_at?: number
  has_alternate_greetings: boolean
}

export interface HomepagePage<T> {
  data: T[]
  total: number
  limit: number
  offset: number
}

export interface HomepageTagCount {
  tag: string
  count: number
}

export interface HomepagePreview {
  character: HomepageCharacterSummary
  lorebooks: { id: string; name: string }[]
  last_chat: {
    id: string
    name: string
    updated_at: number
    last_message_preview: string
  } | null
  open_chat_id: string | null
}

export interface HomepageCreatedChat {
  id: string
}

export interface HomepageLibraryApi {
  listSummaries(params: HomepageSummaryParams, signal?: AbortSignal): Promise<HomepagePage<HomepageCharacterSummary>>
  listTags(signal?: AbortSignal): Promise<HomepageTagCount[]>
  getPreview(characterId: string, signal?: AbortSignal): Promise<HomepagePreview>
  createChat(characterId: string, name: string, signal?: AbortSignal): Promise<HomepageCreatedChat>
}

/** A failed request. `status` is 0 for transport failures and timeouts. */
export class HomepageApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'HomepageApiError'
    this.status = status
  }
}

export function isHomepageAbortError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'AbortError'
}

export interface HomepageApiOptions {
  /** Injectable for tests; defaults to the global fetch. */
  readonly fetch?: typeof fetch
  readonly base?: string
  readonly timeoutMs?: number
  /** Clock for the timestamped chat name; injectable for tests. */
  readonly now?: () => Date
}

/** Serialize summary params the same way the core client does: undefined and null are skipped. */
export function buildHomepageQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

/** Name for chats created from the library, matching core's timestamped default. */
export function homepageChatName(now: Date = new Date()): string {
  return now.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
}

export function createHomepageLibraryApi(options: HomepageApiOptions = {}): HomepageLibraryApi {
  const base = options.base ?? HOMEPAGE_API_BASE
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const now = options.now ?? (() => new Date())
  const doFetch: typeof fetch = options.fetch ?? fetch

  async function request<T>(path: string, init: RequestInit, signal?: AbortSignal): Promise<T> {
    const controller = new AbortController()
    let timedOut = false
    const onCallerAbort = () => controller.abort(signal?.reason)
    if (signal) {
      if (signal.aborted) controller.abort(signal.reason)
      else signal.addEventListener('abort', onCallerAbort, { once: true })
    }
    const timer = timeoutMs > 0
      ? setTimeout(() => {
          timedOut = true
          controller.abort()
        }, timeoutMs)
      : undefined

    try {
      const response = await doFetch(`${base}${path}`, {
        ...init,
        credentials: 'include',
        headers: { Accept: 'application/json', ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        signal: controller.signal,
      })
      if (!response.ok) throw await httpError(response)
      if (response.status === 204) return undefined as T
      return await response.json() as T
    } catch (error) {
      if (timedOut) throw new HomepageApiError(0, `Request timed out after ${Math.round(timeoutMs / 1000)}s`)
      throw error
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      signal?.removeEventListener('abort', onCallerAbort)
    }
  }

  return {
    listSummaries(params, signal) {
      return request<HomepagePage<HomepageCharacterSummary>>(
        `/characters/summary${buildHomepageQuery(params as Record<string, unknown>)}`,
        { method: 'GET' },
        signal,
      )
    },

    listTags(signal) {
      return request<HomepageTagCount[]>('/characters/tags', { method: 'GET' }, signal)
    },

    getPreview(characterId, signal) {
      return request<HomepagePreview>(
        `/characters/${encodeURIComponent(characterId)}/homepage-preview`,
        { method: 'GET' },
        signal,
      )
    },

    createChat(characterId, name, signal) {
      return request<HomepageCreatedChat>('/chats', {
        method: 'POST',
        body: JSON.stringify({ character_id: characterId, name: name.trim() || homepageChatName(now()) }),
      }, signal)
    },
  }
}

async function httpError(response: Response): Promise<HomepageApiError> {
  let detail: string | null = null
  try {
    const body = await response.json() as { error?: unknown }
    if (typeof body?.error === 'string' && body.error.trim()) detail = body.error.trim()
  } catch {
    detail = null
  }
  return new HomepageApiError(response.status, detail ?? `${response.status} ${response.statusText}`.trim())
}
