import { describe, expect, test } from 'bun:test'
import {
  CONNECTIONS_API_BASE,
  ConnectionsRestError,
  createConnectionsRest,
  describeConnectionsError,
  type ConnectionsFetch,
} from '../../src/modules/connections_picker/rest'
import {
  metadataFavoriteModels,
  metadataTagIds,
  withFavoriteModel,
  withTagAssignment,
} from '../../src/modules/connections_picker/profile-model'

interface Recorded {
  readonly url: string
  readonly init: RequestInit | undefined
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Records each request and answers with the next scripted response; the last one repeats. */
function scripted(...responses: Array<Response | Error>): { transport: ConnectionsFetch; calls: Recorded[] } {
  const calls: Recorded[] = []
  const transport: ConnectionsFetch = async (url, init) => {
    calls.push({ url, init })
    const next = responses[Math.min(calls.length - 1, responses.length - 1)]!
    if (next instanceof Error) throw next
    return next
  }
  return { transport, calls }
}

async function failureOf(run: Promise<unknown>): Promise<unknown> {
  return run.then(() => undefined, (error: unknown) => error)
}

describe('connections REST client', () => {
  test('lists models with GET /connections/:id/models and keeps only string ids and labels', async () => {
    const { transport, calls } = scripted(json(200, {
      models: ['gpt-4o', 7, 'gpt-5'],
      model_labels: { 'gpt-5': 'GPT-5', bad: 3 },
      provider: 'openai',
    }))
    const list = await createConnectionsRest({ fetch: transport }).listModels('p1')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(`${CONNECTIONS_API_BASE}/connections/p1/models`)
    expect(calls[0]!.init?.method).toBe('GET')
    expect(calls[0]!.init?.credentials).toBe('include')
    expect(list).toEqual({ models: ['gpt-4o', 'gpt-5'], labels: { 'gpt-5': 'GPT-5' } })
  })

  test('a problem reported with HTTP 200 comes back as the list error', async () => {
    const { transport } = scripted(json(200, { models: [], model_labels: {}, provider: 'openai', error: '  No API key saved.  ' }))
    const list = await createConnectionsRest({ fetch: transport }).listModels('p1')
    expect(list.error).toBe('No API key saved.')
    expect(list.models).toEqual([])
  })

  test('saves a model with PUT /connections/:id and a body of { model } only', async () => {
    const { transport, calls } = scripted(json(200, { id: 'p1', model: 'gpt-5' }))
    await createConnectionsRest({ fetch: transport }).setModel('p1', 'gpt-5')
    expect(calls[0]!.url).toBe('/api/v1/connections/p1')
    expect(calls[0]!.init?.method).toBe('PUT')
    expect(calls[0]!.init?.credentials).toBe('include')
    expect((calls[0]!.init?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ model: 'gpt-5' })
  })

  test('encodes profile ids in the path', async () => {
    const { transport, calls } = scripted(json(200, { models: [], model_labels: {} }))
    await createConnectionsRest({ fetch: transport }).listModels('team/a b')
    expect(calls[0]!.url).toBe('/api/v1/connections/team%2Fa%20b/models')
  })

  test('merges a metadata change into the current metadata and keeps every other key', async () => {
    const stored = { tagIds: ['t1'], favoriteModels: ['gpt-4o'], keep: { nested: true } }
    const calls: Recorded[] = []
    const transport: ConnectionsFetch = async (url, init) => {
      calls.push({ url, init })
      if (init?.method === 'PUT') {
        return json(200, { id: 'p1', metadata: (JSON.parse(String(init.body)) as { metadata: unknown }).metadata })
      }
      return json(200, { id: 'p1', metadata: stored })
    }
    const saved = await createConnectionsRest({ fetch: transport }).updateMetadata('p1', metadata => withFavoriteModel(metadata, 'gpt-5', true))
    expect(calls.map(call => call.init?.method)).toEqual(['GET', 'PUT'])
    const expected = { tagIds: ['t1'], favoriteModels: ['gpt-4o', 'gpt-5'], keep: { nested: true } }
    expect(JSON.parse(String(calls[1]!.init?.body))).toEqual({ metadata: expected })
    expect(saved).toEqual(expected)
  })

  test('concurrent metadata writes run one after another so neither change is lost', async () => {
    let stored: Record<string, unknown> = { favoriteModels: [] }
    const transport: ConnectionsFetch = async (_url, init) => {
      // Yield so that unserialised reads would interleave with the other write.
      await new Promise(resolve => setTimeout(resolve, 5))
      if (init?.method === 'PUT') {
        stored = (JSON.parse(String(init.body)) as { metadata: Record<string, unknown> }).metadata
      }
      return json(200, { id: 'p1', metadata: stored })
    }
    const rest = createConnectionsRest({ fetch: transport })
    await Promise.all([
      rest.updateMetadata('p1', metadata => withFavoriteModel(metadata, 'gpt-4o', true)),
      rest.updateMetadata('p1', metadata => withFavoriteModel(metadata, 'gpt-5', true)),
    ])
    expect(metadataFavoriteModels(stored)).toEqual(['gpt-4o', 'gpt-5'])
  })

  test('a non-2xx response becomes a ConnectionsRestError with the status and the server message', async () => {
    const { transport } = scripted(json(409, { error: 'Connection is locked' }))
    const error = await failureOf(createConnectionsRest({ fetch: transport }).setModel('p1', 'gpt-5'))
    expect(error).toBeInstanceOf(ConnectionsRestError)
    expect((error as ConnectionsRestError).status).toBe(409)
    expect((error as ConnectionsRestError).detail).toBe('Connection is locked')
  })

  test('a non-2xx response without a JSON body still fails with its status', async () => {
    const { transport } = scripted(new Response('<html>Bad gateway</html>', { status: 502 }))
    const error = await failureOf(createConnectionsRest({ fetch: transport }).listModels('p1'))
    expect((error as ConnectionsRestError).status).toBe(502)
    expect((error as ConnectionsRestError).detail).toBeUndefined()
  })

  test('server messages are trimmed to a short detail', async () => {
    const { transport } = scripted(json(400, { error: 'x'.repeat(400) }))
    const error = await failureOf(createConnectionsRest({ fetch: transport }).setModel('p1', 'gpt-5'))
    expect((error as ConnectionsRestError).detail).toHaveLength(160)
  })

  test('a request that never gets a response fails with status 0', async () => {
    const { transport } = scripted(new TypeError('Failed to fetch'))
    const error = await failureOf(createConnectionsRest({ fetch: transport }).setModel('p1', 'gpt-5'))
    expect(error).toBeInstanceOf(ConnectionsRestError)
    expect((error as ConnectionsRestError).status).toBe(0)
  })

  test('the default transport reads globalThis.fetch at call time', async () => {
    const original = globalThis.fetch
    let seen = ''
    globalThis.fetch = (async (url: string) => {
      seen = url
      return json(200, { models: [], model_labels: {} })
    }) as typeof fetch
    try {
      await createConnectionsRest().listModels('p1')
    } finally {
      globalThis.fetch = original
    }
    expect(seen).toBe('/api/v1/connections/p1/models')
  })
})

describe('user-facing error text', () => {
  test('names the failed action, the HTTP status and the server detail, without request content', () => {
    expect(describeConnectionsError('Could not save the model', new ConnectionsRestError(409, 'Connection is locked')))
      .toBe('Could not save the model (HTTP 409): Connection is locked')
    expect(describeConnectionsError('Could not save the model', new ConnectionsRestError(500, undefined)))
      .toBe('Could not save the model (HTTP 500).')
    expect(describeConnectionsError('Could not save the model', new ConnectionsRestError(0, undefined)))
      .toBe('Could not save the model: the server could not be reached.')
    expect(describeConnectionsError('Could not save the model', new Error('boom'))).toBe('Could not save the model.')
  })
})

describe('metadata helpers', () => {
  test('favouriting and tagging keep unknown metadata keys and do not mutate the input', () => {
    const before = { tagIds: ['t1'], favoriteModels: ['gpt-4o'], apiKey: 'k' }
    const after = withFavoriteModel(before, 'gpt-5', true)
    expect(after).toEqual({ tagIds: ['t1'], favoriteModels: ['gpt-4o', 'gpt-5'], apiKey: 'k' })
    expect(before.favoriteModels).toEqual(['gpt-4o'])
    expect(withFavoriteModel(after, 'gpt-5', true).favoriteModels).toEqual(['gpt-4o', 'gpt-5'])
    expect(withFavoriteModel(after, 'gpt-4o', false).favoriteModels).toEqual(['gpt-5'])
    expect(withTagAssignment(before, 't2', true)).toEqual({ tagIds: ['t1', 't2'], favoriteModels: ['gpt-4o'], apiKey: 'k' })
    expect(withTagAssignment(before, 't1', false).tagIds).toEqual([])
    expect(withTagAssignment(before, 't1', true).tagIds).toEqual(['t1'])
  })

  test('reads only non-empty unique string ids from metadata', () => {
    expect(metadataTagIds({ tagIds: ['t1', 7, '', 't1', '  '] })).toEqual(['t1'])
    expect(metadataFavoriteModels({ favoriteModels: 'gpt-4o' })).toEqual([])
    expect(metadataFavoriteModels({})).toEqual([])
  })
})
