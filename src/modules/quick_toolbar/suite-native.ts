/**
 * Core-native chat actions the Suite can reach by clicking core's own controls.
 * A proxy finds a live control in the page and clicks it. It uses no core
 * internals and writes no store state. When core is not rendering the control,
 * the click does nothing and the module reports it.
 */

export interface NativeProxySpec {
  readonly key: string
  readonly label: string
  readonly description: string
  /** Returns the live core control, or null when core is not rendering it right now. */
  find(doc: Document): HTMLElement | null
  /** Pressed state for controls that expose it (select-messages toggles aria-pressed). */
  pressed(doc: Document): boolean
}

export interface NativeUnsupportedSpec {
  readonly key: string
  readonly reason: string
}

const CHAT_DOCK = '[data-spindle-mount="chat_top_dock"]'
const COMPOSER = '[data-component="InputArea"]'
const SUITE_ROOT = '[data-lumiverse-module="quick_toolbar"]'
const OLDEST_MESSAGE_ACTION_ID = 'chat.scroll-to-top'

/** Core's chat-dock icons carry lucide-<name> classes on their svg; only a direct child counts. */
function hasDirectIcon(element: Element, iconClass: string): boolean {
  return Array.from(element.children).some(child => child.tagName.toLowerCase() === 'svg' && child.classList.contains(iconClass))
}

/**
 * Native chat-dock buttons have localized labels, so they are matched by their
 * direct lucide icon. Core's own toolbar items and the Suite's buttons are excluded.
 */
function findDockButton(doc: Document, iconClass: string): HTMLElement | null {
  for (const button of Array.from(doc.querySelectorAll<HTMLElement>(`${CHAT_DOCK} button`))) {
    if (button.closest(SUITE_ROOT)) continue
    if (button.hasAttribute('data-toolbar-action') || button.hasAttribute('data-quick-toolbar-action')) continue
    if (hasDirectIcon(button, iconClass)) return button
  }
  return null
}

function findComposerButtonByIcon(doc: Document, iconClass: string): HTMLElement | null {
  for (const button of Array.from(doc.querySelectorAll<HTMLElement>(`${COMPOSER} button`))) {
    if (hasDirectIcon(button, iconClass)) return button
  }
  return null
}

function notPressed(): boolean {
  return false
}

function pressedFromAria(find: (doc: Document) => HTMLElement | null): (doc: Document) => boolean {
  return doc => find(doc)?.getAttribute('aria-pressed') === 'true'
}

const selectMessagesFind = (doc: Document) => findDockButton(doc, 'lucide-list-checks')

/**
 * Scroll-to-top has two possible controls. Core shows the native dock button only
 * when its own toolbar does not claim the oldest-message action. Otherwise the
 * core toolbar item is the only control, and it still clicks while the Suite hides it.
 */
function findScrollToTop(doc: Document): HTMLElement | null {
  const native = doc.querySelector<HTMLElement>(`[data-native-dock-action="${OLDEST_MESSAGE_ACTION_ID}"]`)
  if (native && !native.closest(SUITE_ROOT)) return native
  const item = doc.querySelector<HTMLElement>(`[data-toolbar-action="${OLDEST_MESSAGE_ACTION_ID}"]:not([data-native-dock-action])`)
  return item && !item.closest(SUITE_ROOT) ? item : null
}

/**
 * Core's own quick-toolbar button for an action. Core renders it only while the action
 * is in core's visible list, and the button stays in the DOM while the Suite hides the
 * core toolbar, so it still clicks. Suite-owned buttons are excluded. The first key that
 * resolves wins, so the Settings root falls back to the settings:productivity button.
 */
function findToolbarItem(doc: Document, ...keys: readonly string[]): HTMLElement | null {
  for (const key of keys) {
    for (const button of Array.from(doc.querySelectorAll<HTMLElement>(`button[data-toolbar-action="${key}"]`))) {
      if (!button.closest(SUITE_ROOT)) return button
    }
  }
  return null
}

const findSettingsItem = (doc: Document): HTMLElement | null => findToolbarItem(doc, 'settings', 'settings:productivity')

export const NATIVE_PROXIES: readonly NativeProxySpec[] = Object.freeze([
  {
    key: 'chat.select-messages',
    label: 'Select messages',
    description: 'Toggle message selection in the chat dock.',
    find: selectMessagesFind,
    pressed: pressedFromAria(selectMessagesFind),
  },
  {
    key: 'chat.scroll-to-top',
    label: 'Go to oldest message',
    description: 'Jump to the oldest message in this chat.',
    find: findScrollToTop,
    pressed: notPressed,
  },
  {
    key: 'chat.browse-messages',
    label: 'Browse messages',
    description: 'Open the message navigator.',
    find: doc => findDockButton(doc, 'lucide-list'),
    pressed: notPressed,
  },
  {
    key: 'chat.customize-composer',
    label: 'Customize composer',
    description: 'Open the composer layout editor.',
    find: doc => doc.querySelector<HTMLElement>(`${COMPOSER} button[data-composer-pinned="customize"]`),
    pressed: notPressed,
  },
  {
    key: 'chat.prompt-variables',
    label: 'Prompt Variables',
    description: 'Edit prompt variables for the active preset.',
    find: doc => findComposerButtonByIcon(doc, 'lucide-sliders'),
    pressed: notPressed,
  },
  {
    // Core's root Settings item opens the productivity view, the same view as settings:productivity.
    key: 'settings',
    label: 'Settings',
    description: 'Open productivity settings.',
    find: findSettingsItem,
    pressed: pressedFromAria(findSettingsItem),
  },
  {
    key: 'chat.settings',
    label: 'Chat Settings',
    description: 'Open settings for the current chat.',
    find: doc => findToolbarItem(doc, 'chat.settings'),
    pressed: notPressed,
  },
])

const QUICK_MENU_ONLY = 'Only reachable through core\'s composer quick menu, whose rows have no stable hook.'

/** Core-native chat ids with no proxy. Each one is listed with the reason. */
export const NATIVE_UNSUPPORTED: readonly NativeUnsupportedSpec[] = Object.freeze([
  { key: 'chat.authors-note', reason: QUICK_MENU_ONLY },
  { key: 'chat.recompile-memories', reason: QUICK_MENU_ONLY },
  { key: 'chat.convert-to-group', reason: `${QUICK_MENU_ONLY} Applies to single-character chats only.` },
  { key: 'chat.new-group', reason: QUICK_MENU_ONLY },
])

export function findNativeProxy(key: string): NativeProxySpec | undefined {
  return NATIVE_PROXIES.find(proxy => proxy.key === key)
}

/** Clicks the live core control for a proxy. Returns false when core is not rendering it or it is disabled. */
export function invokeNativeProxy(spec: NativeProxySpec, doc: Document): boolean {
  const control = spec.find(doc)
  if (!control || control.hasAttribute('disabled')) return false
  control.click()
  return true
}
