import { normalizeHostSurfaceCatalog, sortCatalogActions } from './action-catalog'
import { CORE_SETTINGS_ROOT_VIEW, CORE_SUITE_BARE_INPUT_ACTION_IDS } from './core-ids'
import type { QuickToolbarSurface, QuickToolbarSurfaceKind, QuickToolbarSurfaceRef } from './host-adapter'

/** Kinds the Suite can invoke with a bare reference; route and modal need parameters the toolbar does not have. */
export const SUITE_INVOCABLE_KINDS: readonly QuickToolbarSurfaceKind[] = Object.freeze([
  'drawer_tab',
  'settings_tab',
  'command',
  'input_bar_action',
  'ext_command',
])

/**
 * Core chat-docker ids with no public Spindle surface and no DOM proxy. Each one
 * is listed with its reason in NATIVE_UNSUPPORTED. The Suite cannot render them,
 * so a blob that shows one of them shows one fewer action here. chat.settings is
 * not in this list: it has a DOM proxy in suite-native.ts.
 */
export const CORE_NATIVE_UNSUPPORTED_ACTION_IDS: readonly string[] = Object.freeze([
  'chat.convert-to-group',
  'chat.new-group',
  'chat.authors-note',
  'chat.recompile-memories',
])

/**
 * Core keys that a public host surface also serves. The alias is a second key for
 * the same target, as core lists both `chat.new` and `command:action-new-chat`.
 * `settings` takes the productivity settings_tab surface only when the host lists
 * it usably. Otherwise the native proxy for core's own Settings item serves the key.
 */
export const CORE_ACTION_ALIASES: Readonly<Record<string, QuickToolbarSurfaceRef>> = Object.freeze({
  'chat.manage': { kind: 'command', id: 'action-manage-chats' },
  'chat.new': { kind: 'command', id: 'action-new-chat' },
  settings: { kind: 'settings_tab', id: CORE_SETTINGS_ROOT_VIEW },
})

/** Labels core shows for keys whose host surface is labelled differently. */
const CORE_ACTION_LABELS: ReadonlyMap<string, string> = new Map([
  ['chat.new', 'New Chat'],
  ['chat.manage', 'Manage Chats'],
  ['settings', 'Settings'],
])

export interface SuiteToolbarEntry {
  /** The key core stores in its blob for this action. */
  readonly key: string
  readonly label: string
  readonly description?: string
  readonly keywords: readonly string[]
  /** The host surface invoked when the entry is pressed. */
  readonly target: QuickToolbarSurface
}

type RuntimeKind = 'input' | 'drawer'

const RUNTIME_HANDLE: Readonly<Record<RuntimeKind, RegExp>> = Object.freeze({
  // `spindle:<extensionId>:action:<contributionId>:<n>` and `spindle:<extensionId>:tab:<contributionId>:<n>`.
  input: /^spindle:.+?:action:(.+):\d+$/,
  drawer: /^spindle:.+?:tab:(.+):\d+$/,
})

interface CatalogKeyContext {
  /** Core's `ext-action` keys with more than one live registration. Core withholds these. */
  readonly duplicates: ReadonlySet<string>
  /** Reserved contribution id to the owners that register it. A single owner keeps the bare key. */
  readonly reservedOwners: ReadonlyMap<string, ReadonlySet<string>>
}

function runtimeKindOf(surface: QuickToolbarSurface): RuntimeKind | undefined {
  if (surface.kind === 'input_bar_action') return 'input'
  if (surface.kind === 'drawer_tab' && surface.owner) return 'drawer'
  return undefined
}

function contributionIdOf(surface: QuickToolbarSurface, kind: RuntimeKind): string | undefined {
  const contribution = RUNTIME_HANDLE[kind].exec(surface.id)?.[1]
  return contribution && contribution.trim().length > 0 ? contribution : undefined
}

/** Core's `ext-action:` + `JSON.stringify([kind, extensionId, contributionId])`. */
function extensionActionKey(kind: RuntimeKind, owner: string, contribution: string): string {
  return `ext-action:${JSON.stringify([kind, owner, contribution])}`
}

function buildKeyContext(surfaces: readonly QuickToolbarSurface[]): CatalogKeyContext {
  const counts = new Map<string, number>()
  const reservedOwners = new Map<string, Set<string>>()
  for (const surface of surfaces) {
    const kind = runtimeKindOf(surface)
    if (!kind || !surface.owner) continue
    const contribution = contributionIdOf(surface, kind)
    if (!contribution) continue
    const key = extensionActionKey(kind, surface.owner, contribution)
    counts.set(key, (counts.get(key) ?? 0) + 1)
    if (kind === 'input' && CORE_SUITE_BARE_INPUT_ACTION_IDS.includes(contribution)) {
      const owners = reservedOwners.get(contribution) ?? new Set<string>()
      owners.add(surface.owner)
      reservedOwners.set(contribution, owners)
    }
  }
  return {
    duplicates: new Set([...counts].filter(([, count]) => count > 1).map(([key]) => key)),
    reservedOwners,
  }
}

/**
 * The core key for an extension-owned input or drawer surface. Unusable contribution
 * metadata uses core's `ext-runtime:` key. A duplicated tuple has no key, as in core.
 * Core keeps the bare key for the Suite's own reserved input actions. The Suite cannot
 * read its own extension id, so a reserved name keeps its bare key only while a single
 * owner registers it. If another extension reuses the name, both sides get namespaced keys.
 */
function extensionCoreKey(kind: RuntimeKind, surface: QuickToolbarSurface, context: CatalogKeyContext): string | undefined {
  const owner = surface.owner
  if (!owner) return undefined
  const contribution = contributionIdOf(surface, kind)
  if (!contribution) return `ext-runtime:${JSON.stringify([kind, owner, surface.id])}`
  const key = extensionActionKey(kind, owner, contribution)
  if (context.duplicates.has(key)) return undefined
  if (kind === 'input' && CORE_SUITE_BARE_INPUT_ACTION_IDS.includes(contribution)) {
    if (context.reservedOwners.get(contribution)?.size === 1) return contribution
  }
  return key
}

/** The key core stores for this host surface, or undefined when core would not list it. */
export function coreKeyForSurface(surface: QuickToolbarSurface, surfaces: readonly QuickToolbarSurface[]): string | undefined {
  return coreKeyOf(surface, buildKeyContext(surfaces))
}

function coreKeyOf(surface: QuickToolbarSurface, context: CatalogKeyContext): string | undefined {
  switch (surface.kind) {
    case 'settings_tab':
      return `settings:${surface.id}`
    case 'command':
    case 'ext_command':
      // Core keys a command as `command:<id>`; an ext command's id is already `ext-cmd-<ext>-<cmd>`.
      return `command:${surface.id}`
    case 'drawer_tab': {
      if (!surface.owner) return surface.id
      return extensionCoreKey('drawer', surface, context)
    }
    case 'input_bar_action':
      return extensionCoreKey('input', surface, context)
    default:
      return undefined
  }
}

function toEntry(key: string, surface: QuickToolbarSurface): SuiteToolbarEntry {
  return {
    key,
    label: CORE_ACTION_LABELS.get(key) ?? surface.label,
    description: surface.description,
    keywords: [...(surface.keywords ?? [])],
    target: {
      kind: surface.kind,
      id: surface.id,
      label: surface.label,
      description: surface.description,
      keywords: surface.keywords,
      iconName: surface.iconName,
      scope: surface.scope,
      role: surface.role,
      owner: surface.owner,
      invocable: surface.invocable,
    },
  }
}

/**
 * Build the Suite's action list from the host snapshot, keyed by core's own ids so a
 * core blob resolves against it directly. Pure: performs no host calls.
 */
export function buildSuiteToolbarCatalog(surfaces: readonly QuickToolbarSurface[]): SuiteToolbarEntry[] {
  const eligible = surfaces.filter(surface => SUITE_INVOCABLE_KINDS.includes(surface.kind) && surface.invocable !== false)
  const normalized = sortCatalogActions(normalizeHostSurfaceCatalog(eligible))
  const context = buildKeyContext(surfaces)

  const entries: SuiteToolbarEntry[] = []
  const seen = new Set<string>()
  for (const action of normalized) {
    const key = coreKeyOf(action, context)
    if (!key || seen.has(key)) continue
    seen.add(key)
    entries.push(toEntry(key, action))
  }
  for (const [key, ref] of Object.entries(CORE_ACTION_ALIASES)) {
    if (seen.has(key)) continue
    const target = normalized.find(action => action.kind === ref.kind && action.id === ref.id)
    if (!target) continue
    seen.add(key)
    entries.push(toEntry(key, target))
  }
  return entries
}

export function findSuiteToolbarEntry(entries: readonly SuiteToolbarEntry[], key: string): SuiteToolbarEntry | undefined {
  return entries.find(entry => entry.key === key)
}
