import type { LoreActivationProvenance, LoreActivationSummary } from './models'

/**
 * Extension-side trigger inference for activation rows that did not record their
 * trigger (core's WORLD_INFO_ACTIVATED rows carry only `source`). This module is
 * pure: callers supply the entry facts and the recent chat text. The mirror of
 * core's matcher lives here: whole-word boundary checks (world-info-matcher
 * verifyWordBoundary), selective secondary logic (shouldActivate), and per-message
 * scanning inside each entry's scan depth.
 */

/** Scan depth used when an entry does not set one. Core's global default is not readable from the Suite. */
export const DEFAULT_TRIGGER_SCAN_DEPTH = 10

/** The WorldBookEntryDTO fields inference reads. Entry content is never needed. */
export interface LoreTriggerEntryFacts {
  readonly constant: boolean
  /** Sticky duration in turns. A positive value means the entry is configured as sticky. */
  readonly sticky: number
  readonly key: readonly string[]
  readonly keysecondary: readonly string[]
  readonly selective: boolean
  readonly selective_logic: number
  readonly case_sensitive: boolean
  readonly match_whole_words: boolean
  readonly use_regex: boolean
  readonly scan_depth: number | null
}

export interface LoreTriggerInput {
  readonly entry: LoreTriggerEntryFacts
  /** Chronological chat message contents, oldest first. */
  readonly recentMessages: readonly string[]
}

type RecordValue = Readonly<Record<string, unknown>>

function record(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return null
  return value.map((item) => item as string)
}

/** Read the inference fields from a WorldBookEntryDTO; returns null when the primary keys are unusable. */
export function triggerFactsFromEntry(value: unknown): LoreTriggerEntryFacts | null {
  if (!record(value)) return null
  const key = stringList(value.key)
  if (!key) return null
  const keysecondary = stringList(value.keysecondary) ?? []
  const scanDepth = typeof value.scan_depth === 'number' && Number.isInteger(value.scan_depth) && value.scan_depth >= 0
    ? value.scan_depth
    : null
  return {
    constant: value.constant === true,
    sticky: typeof value.sticky === 'number' && Number.isFinite(value.sticky) ? value.sticky : 0,
    key,
    keysecondary,
    selective: value.selective === true,
    selective_logic: typeof value.selective_logic === 'number' && Number.isInteger(value.selective_logic) ? value.selective_logic : 0,
    case_sensitive: value.case_sensitive === true,
    match_whole_words: value.match_whole_words === true,
    use_regex: value.use_regex === true,
    scan_depth: scanDepth,
  }
}

/** Same ASCII word test as core's isWordChar. */
function isWordCode(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95
}

/** Mirrors core verifyWordBoundary; `end` is the index of the last matched character. */
function verifyWordBoundary(text: string, start: number, end: number): boolean {
  const firstIsWord = isWordCode(text.charCodeAt(start))
  const lastIsWord = isWordCode(text.charCodeAt(end))
  const beforeIsWord = start > 0 && isWordCode(text.charCodeAt(start - 1))
  const afterIsWord = end + 1 < text.length && isWordCode(text.charCodeAt(end + 1))
  if (firstIsWord === beforeIsWord) return false
  if (lastIsWord === afterIsWord) return false
  return true
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Whether one configured key fires on one piece of text, using the entry's matching options. */
export function keyMatchesText(
  key: string,
  text: string,
  options: { readonly caseSensitive: boolean; readonly wholeWords: boolean; readonly regex: boolean },
): boolean {
  const pattern = key.trim()
  if (!pattern) return false
  if (options.regex) {
    try {
      return new RegExp(pattern, options.caseSensitive ? '' : 'i').test(text)
    } catch {
      return false
    }
  }
  const finder = new RegExp(escapeRegExp(pattern), options.caseSensitive ? 'g' : 'gi')
  for (let match = finder.exec(text); match; match = finder.exec(text)) {
    if (!options.wholeWords) return true
    if (verifyWordBoundary(text, match.index, match.index + match[0].length - 1)) return true
  }
  return false
}

/** Messages inside the entry's scan depth; the last `depth` messages of the chronological list. */
export function scanWindow(messages: readonly string[], scanDepth: number | null): readonly string[] {
  const depth = scanDepth ?? DEFAULT_TRIGGER_SCAN_DEPTH
  if (depth <= 0) return []
  return messages.slice(Math.max(0, messages.length - depth))
}

function secondaryPasses(entry: LoreTriggerEntryFacts, matchedCount: number): boolean {
  if (!entry.selective || entry.keysecondary.length === 0) return true
  const total = entry.keysecondary.length
  switch (entry.selective_logic) {
    case 0: return matchedCount === total // AND: every secondary key
    case 1: return matchedCount === 0 // NOT: no secondary key
    case 2: return matchedCount > 0 // OR: any secondary key
    case 3: return matchedCount < total // NOT ALL: not every secondary key
    default: return true
  }
}

/**
 * Infer the trigger of one activated entry from the entry definition and recent chat.
 * Order: constant, then keyword (primary key in scan window and secondary logic
 * satisfied), then sticky (configured sticky duration), then a keyword fallback
 * because a row that was activated without a constant, sticky or vector trigger
 * can only have been keyword-driven.
 */
export function inferLoreTrigger(input: LoreTriggerInput): LoreActivationProvenance {
  const { entry } = input
  if (entry.constant) return { origin: 'constant' }

  const window = scanWindow(input.recentMessages, entry.scan_depth)
  const options = {
    caseSensitive: entry.case_sensitive,
    wholeWords: entry.match_whole_words && !entry.use_regex,
    regex: entry.use_regex,
  }
  const matchedPrimaryKeys = new Set<string>()
  for (const key of entry.key) {
    if (window.some((message) => keyMatchesText(key, message, options))) matchedPrimaryKeys.add(key)
  }
  const matchedSecondaryKeys = new Set<string>()
  for (const key of entry.keysecondary) {
    if (window.some((message) => keyMatchesText(key, message, options))) matchedSecondaryKeys.add(key)
  }
  // Core counts matched secondary key positions, so a key string listed twice counts twice here too.
  const secondaryHits = entry.keysecondary.filter((key) => matchedSecondaryKeys.has(key)).length

  const keywordFired = matchedPrimaryKeys.size > 0 && secondaryPasses(entry, secondaryHits)
  if (keywordFired) {
    return {
      origin: 'keyword',
      activationPass: 0,
      matchedPrimaryKeys: [...matchedPrimaryKeys],
      matchedSecondaryKeys: [...matchedSecondaryKeys],
    }
  }
  if (entry.sticky > 0) return { origin: 'sticky' }
  return { origin: 'keyword', activationPass: 0, matchedPrimaryKeys: [], matchedSecondaryKeys: [] }
}

/** Resolves the entry facts for one activated row, or undefined when the entry cannot be found. */
export type LoreTriggerEntryLookup = (entry: LoreActivationSummary) => Promise<LoreTriggerEntryFacts | undefined>

/**
 * Replace the `unknown` provenance of activated rows with an inferred trigger.
 * Rows that already recorded a trigger are returned untouched and never looked up.
 * A row whose entry cannot be found stays `unknown`: it is neutral, never vector.
 */
export async function resolveUnknownTriggers(
  entries: readonly LoreActivationSummary[],
  lookup: LoreTriggerEntryLookup,
  recentMessages: readonly string[],
): Promise<LoreActivationSummary[]> {
  return Promise.all(entries.map(async (entry) => {
    if (entry.provenance.origin !== 'unknown') return entry
    let facts: LoreTriggerEntryFacts | undefined
    try {
      facts = await lookup(entry)
    } catch {
      facts = undefined
    }
    if (!facts) return entry
    return { ...entry, provenance: inferLoreTrigger({ entry: facts, recentMessages }) }
  }))
}
