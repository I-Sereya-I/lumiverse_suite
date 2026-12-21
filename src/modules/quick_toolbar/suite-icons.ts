import { LUCIDE_ICON_NODES } from './suite-icon-paths'

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Stroke width core passes to its toolbar icons (QuickToolbar.tsx uses strokeWidth={1.75}). */
export const SUITE_ICON_STROKE_WIDTH = 1.75

/**
 * Suite key to lucide name for built-in actions. Host surfaces for these carry no
 * iconName, so the key is the only signal. The names match the icon core shows
 * for the same action (drawer tabs, commands, chat-docker actions, settings).
 */
export const SUITE_ICON_BY_KEY: Readonly<Record<string, string>> = Object.freeze({
  // Drawer tabs (drawer-tab-registry.tsx).
  profile: 'user',
  presets: 'wand-2',
  loom: 'git-fork',
  weaver: 'feather',
  connections: 'link-2',
  browser: 'package',
  characters: 'users',
  personas: 'drama',
  multiplayer: 'gamepad-2',
  lorebook: 'library',
  cortex: 'brain',
  databank: 'database',
  create: 'pen-tool',
  prompt: 'file-text',
  council: 'users-round',
  summary: 'scroll-text',
  worldinfo: 'globe',
  imagegen: 'image',
  wallpaper: 'wallpaper',
  regex: 'replace',
  branches: 'git-branch',
  theme: 'palette',
  spindle: 'puzzle',
  ooc: 'message-circle',
  feedback: 'message-square-reply',
  // Settings root and its settings:<view> form (useQuickToolbarActions.ts).
  settings: 'settings',
  'settings:productivity': 'settings',
  // Commands, under core's `command:<id>` keys (commands.ts).
  'command:action-regenerate': 'rotate-cw',
  'command:action-continue': 'corner-down-left',
  'command:action-new-chat': 'plus',
  'command:action-character-browser': 'search',
  'command:action-import-character': 'upload',
  'command:action-new-chat-same-character': 'plus',
  'command:action-fork-chat': 'git-branch',
  'command:action-manage-chats': 'folder-open',
  'command:action-copy-last-message': 'clipboard-copy',
  'command:action-delete-last-message': 'trash-2',
  'command:action-toggle-hidden-last': 'eye-off',
  'command:action-dry-run': 'eye',
  'command:action-edit-character': 'edit-3',
  'command:action-duplicate-character': 'copy',
  'command:action-toggle-portrait': 'columns-2',
  'command:action-delete-chat': 'trash-2',
  // Core chat-docker actions (chatDockerActionCatalog.ts).
  'chat.new': 'plus',
  'chat.manage': 'folder-open',
  'chat.prompt-variables': 'sliders',
  'chat.settings': 'settings-2',
  'chat.convert-to-group': 'user-plus',
  'chat.new-group': 'users-round',
  'chat.authors-note': 'sticky-note',
  'chat.recompile-memories': 'brain-circuit',
  'chat.select-messages': 'list-checks',
  'chat.scroll-to-top': 'arrow-up',
  'chat.browse-messages': 'list',
  'chat.customize-composer': 'sliders-horizontal',
})

/**
 * Names that extensions and Suite modules declare in iconName and that are not
 * lucide names themselves. Each one maps to the closest lucide icon core uses.
 */
const ICON_NAME_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  'split-panel': 'columns-2',
  'workspace-maximize': 'maximize-2',
})

export type SuiteIconResolution =
  | { readonly kind: 'lucide'; readonly name: string }
  | { readonly kind: 'dot' }

function hasOwn(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

/** Accepts PascalCase (MessageSquare), camelCase and kebab-case names; anything else (such as a URL) is left unmatched. */
function toKebab(value: string): string {
  return value.trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[\s_]+/g, '-')
    .toLowerCase()
}

function lucideNameFor(candidate: string): string | undefined {
  const name = hasOwn(ICON_NAME_ALIASES, candidate) ? ICON_NAME_ALIASES[candidate] : candidate
  return name && hasOwn(LUCIDE_ICON_NODES, name) ? name : undefined
}

/**
 * Picks the icon for one toolbar action: the declared iconName wins, then the
 * built-in key map, then a generic dot. Never returns a letter and never loads a URL.
 */
export function resolveSuiteIcon(key: string, iconName?: string): SuiteIconResolution {
  const declared = iconName ? lucideNameFor(toKebab(iconName)) : undefined
  if (declared) return { kind: 'lucide', name: declared }
  const mapped = hasOwn(SUITE_ICON_BY_KEY, key) ? lucideNameFor(SUITE_ICON_BY_KEY[key]) : undefined
  if (mapped) return { kind: 'lucide', name: mapped }
  return { kind: 'dot' }
}

/**
 * Icon box for a toolbar variant. V1 is the larger floating bar at a fixed size. V2 uses core's
 * `v2IconSize`, which the caller passes in after validation.
 */
export function suiteIconSize(variant: 'v1' | 'v2', v2IconSize = 28): number {
  return variant === 'v1' ? 16 : v2IconSize
}

/** Builds the inline SVG for a resolution. The element carries no lucide-* class so core's probes never match it. */
export function createSuiteIconElement(doc: Document, resolution: SuiteIconResolution, size: number): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('class', 'lumiverse-quick-toolbar__icon')
  svg.setAttribute('data-lumiverse-module', 'quick_toolbar')
  svg.setAttribute('data-quick-toolbar-icon', resolution.kind === 'lucide' ? resolution.name : 'dot')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', String(SUITE_ICON_STROKE_WIDTH))
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  if (resolution.kind === 'dot') {
    const dot = doc.createElementNS(SVG_NS, 'circle')
    dot.setAttribute('cx', '12')
    dot.setAttribute('cy', '12')
    dot.setAttribute('r', '3')
    dot.setAttribute('fill', 'currentColor')
    dot.setAttribute('stroke', 'none')
    svg.append(dot)
    return svg
  }
  for (const [tag, attrs] of LUCIDE_ICON_NODES[resolution.name]) {
    const node = doc.createElementNS(SVG_NS, tag)
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
    svg.append(node)
  }
  return svg
}
