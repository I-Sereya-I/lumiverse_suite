/**
 * Module-local REST client for the connection profile endpoints the picker reads and writes.
 *
 * Mirrors core's `frontend/src/api/connections.ts` and `frontend/src/api/client.ts`: the same
 * `/api/v1` base, the same methods, `credentials: 'include'` and JSON bodies.
 *   GET /connections/:id          profile, including `metadata`
 *   PUT /connections/:id          partial update, `{ model }` or `{ metadata }`
 *   GET /connections/:id/models   `{ models, model_labels, provider, error? }`
 *
 * The server replaces `metadata` as a whole on PUT (`updateConnection` in
 * `src/services/connections.service.ts`), so metadata writes always read the current
 * profile, merge the change, and send the complete object back.
 */

export const CONNECTIONS_API_BASE = '/api/v1'
const REQUEST_TIMEOUT_MS = 30_000
const MAX_DETAIL_LENGTH = 160

export type ConnectionsFetch = (input: string, init?: RequestInit) => Promise<Response>

/** A failed request. `status` is 0 when no HTTP response arrived (network failure or timeout). */
export class ConnectionsRestError extends Error {
  readonly status: number
  readonly detail: string | undefined

  constructor(status: number, detail: string | undefined) {
    super(`CONNECTIONS_HTTP_${status}`)
    this.name = 'ConnectionsRestError'
    this.status = status
    this.detail = detail
  }
}

export interface ConnectionModelList {
  readonly models: string[]
  readonly labels: Record<string, string>
  /** Problem the server reports alongside HTTP 200, such as missing credentials. */
  readonly error?: string
}

export interface ConnectionsRest {
  listModels(profileId: string): Promise<ConnectionModelList>
  setModel(profileId: string, model: string): Promise<void>
  /** Reads the current metadata, applies `transform`, and writes the whole object back. Resolves with the saved metadata. */
  updateMetadata(
    profileId: string,
    transform: (metadata: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<Record<string, unknown>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorDetail(payload: unknown): string | undefined {
  if (!isRecord(payload) || typeof payload.error !== 'string') return undefined
  const text = payload.error.trim()
  return text ? text.slice(0, MAX_DETAIL_LENGTH) : undefined
}

async function readPayload(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

async function send(
  fetchImpl: ConnectionsFetch,
  path: string,
  method: 'GET' | 'PUT',
  body?: Record<string, unknown>,
): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetchImpl(`${CONNECTIONS_API_BASE}${path}`, {
      method,
      headers: body
        ? { Accept: 'application/json', 'Content-Type': 'application/json' }
        : { Accept: 'application/json' },
      credentials: 'include',
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    const payload = await readPayload(response)
    if (!response.ok) throw new ConnectionsRestError(response.status, errorDetail(payload))
    return payload
  } catch (error) {
    if (error instanceof ConnectionsRestError) throw error
    throw new ConnectionsRestError(0, undefined)
  } finally {
    clearTimeout(timer)
  }
}

export function createConnectionsRest(options: { readonly fetch?: ConnectionsFetch } = {}): ConnectionsRest {
  // Resolve `globalThis.fetch` at call time so hosts and tests can replace it after import.
  const fetchImpl: ConnectionsFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init))
  const profilePath = (profileId: string): string => `/connections/${encodeURIComponent(profileId)}`
  let metadataWrites: Promise<unknown> = Promise.resolve()

  const writeMetadata = async (
    profileId: string,
    transform: (metadata: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    const profile = await send(fetchImpl, profilePath(profileId), 'GET')
    const current = isRecord(profile) && isRecord(profile.metadata) ? profile.metadata : {}
    const next = transform(current)
    const saved = await send(fetchImpl, profilePath(profileId), 'PUT', { metadata: next })
    return isRecord(saved) && isRecord(saved.metadata) ? saved.metadata : next
  }

  return {
    async listModels(profileId) {
      const payload = await send(fetchImpl, `${profilePath(profileId)}/models`, 'GET')
      const source = isRecord(payload) ? payload : {}
      const models = Array.isArray(source.models)
        ? source.models.filter((model): model is string => typeof model === 'string')
        : []
      const labels: Record<string, string> = {}
      if (isRecord(source.model_labels)) {
        for (const [id, label] of Object.entries(source.model_labels)) {
          if (typeof label === 'string') labels[id] = label
        }
      }
      const error = typeof source.error === 'string' && source.error.trim() ? source.error.trim() : undefined
      return { models, labels, ...(error ? { error } : {}) }
    },

    async setModel(profileId, model) {
      await send(fetchImpl, profilePath(profileId), 'PUT', { model })
    },

    updateMetadata(profileId, transform) {
      // Writes run one at a time, so a second read cannot start before the first write lands and drop its change.
      const run = metadataWrites.then(() => writeMetadata(profileId, transform))
      metadataWrites = run.catch(() => undefined)
      return run
    },
  }
}

/** Short, user-facing description of a failed write or read. Never includes request bodies or keys. */
export function describeConnectionsError(action: string, error: unknown): string {
  if (error instanceof ConnectionsRestError) {
    if (error.status === 0) return `${action}: the server could not be reached.`
    return `${action} (HTTP ${error.status})${error.detail ? `: ${error.detail}` : '.'}`
  }
  return `${action}.`
}
