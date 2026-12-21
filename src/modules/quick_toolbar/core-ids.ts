/**
 * Core Lumiverse quick-toolbar id vocabulary. The Suite reads core's canonical
 * `quickToolbarSettings` blob and must resolve it exactly as core does, so these
 * constants mirror the core frontend (useQuickToolbarActions.ts,
 * chatDockerActionCatalog.ts, extensionActionPreferences.ts). Keep them in step
 * with core when those constants change.
 */

/** Core chat-docker ids (CHAT_DOCKER_ACTION_IDS), in core's order. */
export const CORE_CHAT_DOCKER_ACTION_IDS: readonly string[] = Object.freeze([
  'chat.new',
  'chat.manage',
  'chat.prompt-variables',
  'chat.settings',
  'chat.convert-to-group',
  'chat.new-group',
  'chat.authors-note',
  'chat.recompile-memories',
  'chat.select-messages',
  'chat.scroll-to-top',
  'chat.browse-messages',
  'chat.customize-composer',
])

/** Chat-docker ids core leaves out of its defaults (NON_DEFAULT_DOCKER_IDS). */
const CORE_NON_DEFAULT_DOCKER_IDS: ReadonlySet<string> = new Set([
  'chat.select-messages',
  'chat.scroll-to-top',
  'chat.browse-messages',
  'chat.customize-composer',
])

/** Core's list for a toolbar that was never customised (DESIGN_DEFAULT_IDS). */
export const CORE_DESIGN_DEFAULT_IDS: readonly string[] = Object.freeze(
  CORE_CHAT_DOCKER_ACTION_IDS.filter(id => !CORE_NON_DEFAULT_DOCKER_IDS.has(id)),
)

/** Earlier built-in defaults that core still treats as "never customised". */
const CORE_PREVIOUS_DESIGN_DEFAULT_IDS: readonly string[] = Object.freeze([
  'profile',
  'connections',
  'council',
  'lorebook',
  'presets',
  'settings',
])

const CORE_PREVIOUS_SUITE_DEFAULT_IDS: readonly string[] = Object.freeze([
  'profile',
  'connections',
  'council',
  'lorebook',
  'lumiverse_suite.lorebook.open_half',
  'lumiverse_suite.lorebook.open_enhanced',
  'presets',
  'settings',
])

const CORE_LEGACY_DEFAULT_IDS: readonly string[] = Object.freeze(['characters', 'lorebook', 'connections'])

/**
 * Stored lists that core reads as "never customised" (TOOLBAR_DEFAULT_SENTINELS).
 * An empty stored list is also a sentinel; see `storedIdsOrDefaults`.
 */
export const CORE_DEFAULT_SENTINELS: readonly (readonly string[])[] = Object.freeze([
  CORE_LEGACY_DEFAULT_IDS,
  CORE_PREVIOUS_DESIGN_DEFAULT_IDS,
  CORE_PREVIOUS_SUITE_DEFAULT_IDS,
])

/** Suite input actions whose bare ids predate namespaced keys (SUITE_BARE_INPUT_ACTION_IDS). */
export const CORE_SUITE_BARE_INPUT_ACTION_IDS: readonly string[] = Object.freeze([
  'lumiverse_suite.lorebook.open_half',
  'lumiverse_suite.lorebook.open_enhanced',
  'lumiverse_suite.connections_picker.open',
])

/** The settings view the catalog-root Settings button opens (SETTINGS_ROOT_VIEW). */
export const CORE_SETTINGS_ROOT_VIEW = 'productivity'
