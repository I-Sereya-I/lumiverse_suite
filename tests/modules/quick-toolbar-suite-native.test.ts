import { describe, expect, test } from 'bun:test'
import { JSDOM } from 'jsdom'
import { CORE_CHAT_DOCKER_ACTION_IDS } from '../../src/modules/quick_toolbar/core-ids'
import { CORE_ACTION_ALIASES, CORE_NATIVE_UNSUPPORTED_ACTION_IDS } from '../../src/modules/quick_toolbar/suite-catalog'
import {
  findNativeProxy,
  invokeNativeProxy,
  NATIVE_PROXIES,
  NATIVE_UNSUPPORTED,
} from '../../src/modules/quick_toolbar/suite-native'

function fixture(html: string): Document {
  return new JSDOM(`<!doctype html><html><body>${html}</body></html>`).window.document
}

const CHAT_DOCK_NATIVE = `
  <div data-spindle-mount="chat_top_dock">
    <button id="native-select" aria-pressed="false"><svg class="lucide lucide-list-checks"></svg></button>
    <button id="native-browse"><svg class="lucide lucide-list"></svg></button>
  </div>
`

const SUITE_OWNED = `
  <div data-spindle-mount="chat_top_dock">
    <div data-component="QuickToolbar" data-spindle-ext-id="lumiverse_suite" data-lumiverse-module="quick_toolbar">
      <button id="suite-browse" data-quick-toolbar-action="chat.browse-messages"><svg class="lumiverse-quick-toolbar__icon lucide-list"></svg></button>
    </div>
  </div>
`

describe('native proxy registry', () => {
  test('every core-native chat id is either proxied, aliased to a command, or unsupported, exactly once', () => {
    const chatProxies = NATIVE_PROXIES.map(proxy => proxy.key).filter(key => key.startsWith('chat.'))
    const accounted = [...chatProxies, ...NATIVE_UNSUPPORTED.map(entry => entry.key)].sort()
    const aliased = Object.keys(CORE_ACTION_ALIASES).filter(key => key.startsWith('chat.'))
    const expected = CORE_CHAT_DOCKER_ACTION_IDS.filter(id => !aliased.includes(id)).sort()
    expect(accounted).toEqual(expected)
    expect(accounted).toEqual([...CORE_NATIVE_UNSUPPORTED_ACTION_IDS, ...chatProxies].sort())
    expect(new Set(accounted).size).toBe(accounted.length)
  })

  test('unsupported entries carry a reason', () => {
    for (const entry of NATIVE_UNSUPPORTED) expect(entry.reason.length).toBeGreaterThan(0)
  })

  test('the proxied set is the five chat controls with a stable hook, plus core\'s Settings and Chat Settings items', () => {
    expect(NATIVE_PROXIES.map(proxy => proxy.key).sort()).toEqual([
      'chat.browse-messages',
      'chat.customize-composer',
      'chat.prompt-variables',
      'chat.scroll-to-top',
      'chat.select-messages',
      'chat.settings',
      'settings',
    ])
  })
})

describe('native control resolution', () => {
  test('select-messages resolves to the native dock button, skipping Suite-owned buttons', () => {
    const doc = fixture(`${CHAT_DOCK_NATIVE}${SUITE_OWNED}`)
    const proxy = findNativeProxy('chat.select-messages')!
    expect(proxy.find(doc)?.id).toBe('native-select')
  })

  test('select-messages reports pressed from the native aria-pressed', () => {
    const doc = fixture(CHAT_DOCK_NATIVE)
    const proxy = findNativeProxy('chat.select-messages')!
    expect(proxy.pressed(doc)).toBe(false)
    doc.getElementById('native-select')!.setAttribute('aria-pressed', 'true')
    expect(proxy.pressed(doc)).toBe(true)
  })

  test('browse-messages matches the dock list icon and never the Suite-owned item', () => {
    const doc = fixture(`${CHAT_DOCK_NATIVE}${SUITE_OWNED}`)
    expect(findNativeProxy('chat.browse-messages')!.find(doc)?.id).toBe('native-browse')
  })

  test('scroll-to-top prefers the native dock button', () => {
    const doc = fixture(`
      <div data-spindle-mount="chat_top_dock">
        <button id="native-top" data-toolbar-action="chat.scroll-to-top" data-native-dock-action="chat.scroll-to-top"></button>
      </div>
      <div data-component="QuickToolbar"><button id="core-top" data-toolbar-action="chat.scroll-to-top"></button></div>
    `)
    expect(findNativeProxy('chat.scroll-to-top')!.find(doc)?.id).toBe('native-top')
  })

  test('scroll-to-top falls back to core\'s toolbar item, which still resolves while display:none', () => {
    const doc = fixture(`
      <div data-component="QuickToolbar" style="display: none">
        <button id="core-top" data-toolbar-action="chat.scroll-to-top"></button>
      </div>
    `)
    expect(findNativeProxy('chat.scroll-to-top')!.find(doc)?.id).toBe('core-top')
  })

  test('scroll-to-top resolves to null when neither control exists', () => {
    expect(findNativeProxy('chat.scroll-to-top')!.find(fixture('<div></div>'))).toBeNull()
  })

  test('customize-composer matches the composer pin, not other buttons', () => {
    const doc = fixture(`
      <div data-component="InputArea">
        <button id="other">x</button>
        <button id="gear" data-composer-pinned="customize"></button>
      </div>
    `)
    expect(findNativeProxy('chat.customize-composer')!.find(doc)?.id).toBe('gear')
  })

  test('prompt-variables matches the sliders icon and not the customize gear', () => {
    const doc = fixture(`
      <div data-component="InputArea">
        <button id="gear"><svg class="lucide lucide-sliders-horizontal"></svg></button>
        <button id="vars"><svg class="lucide lucide-sliders"></svg></button>
      </div>
    `)
    expect(findNativeProxy('chat.prompt-variables')!.find(doc)?.id).toBe('vars')
  })

  test('controls outside the composer and dock are never matched', () => {
    const doc = fixture(`
      <button id="stray"><svg class="lucide lucide-list-checks"></svg></button>
      <div data-component="InputArea"><button id="stray-vars"><svg class="lucide lucide-sliders"></svg></button></div>
    `)
    expect(findNativeProxy('chat.select-messages')!.find(doc)).toBeNull()
    expect(findNativeProxy('chat.prompt-variables')!.find(doc)?.id).toBe('stray-vars')
  })
})

describe('invoking a native proxy', () => {
  test('clicks the live control and reports success', () => {
    const doc = fixture(CHAT_DOCK_NATIVE)
    let clicks = 0
    doc.getElementById('native-select')!.addEventListener('click', () => { clicks += 1 })
    expect(invokeNativeProxy(findNativeProxy('chat.select-messages')!, doc)).toBe(true)
    expect(clicks).toBe(1)
  })

  test('reports false and clicks nothing when core is not rendering the control', () => {
    const doc = fixture('<div></div>')
    expect(invokeNativeProxy(findNativeProxy('chat.browse-messages')!, doc)).toBe(false)
  })
})

describe('core toolbar Settings controls', () => {
  test('settings clicks core\'s own root Settings item and skips the Suite-owned copy', () => {
    const doc = fixture(`
      <div data-lumiverse-module="quick_toolbar"><button id="suite-settings" data-toolbar-action="settings"></button></div>
      <nav aria-label="Quick access toolbar"><button id="core-settings" data-toolbar-action="settings"></button></nav>
    `)
    expect(findNativeProxy('settings')!.find(doc)?.id).toBe('core-settings')
  })

  test('settings falls back to core\'s settings:productivity item when the root item is absent', () => {
    const doc = fixture('<nav><button id="core-view" data-toolbar-action="settings:productivity"></button></nav>')
    expect(findNativeProxy('settings')!.find(doc)?.id).toBe('core-view')
  })

  test('settings reports pressed from core\'s aria-pressed', () => {
    const doc = fixture('<nav><button id="core-settings" data-toolbar-action="settings" aria-pressed="false"></button></nav>')
    const proxy = findNativeProxy('settings')!
    expect(proxy.pressed(doc)).toBe(false)
    doc.getElementById('core-settings')!.setAttribute('aria-pressed', 'true')
    expect(proxy.pressed(doc)).toBe(true)
  })

  test('settings resolves to null when core is not rendering it', () => {
    expect(findNativeProxy('settings')!.find(fixture('<div></div>'))).toBeNull()
  })

  test('chat settings clicks core\'s Chat Settings item', () => {
    const doc = fixture('<nav><button id="core-chat-settings" data-toolbar-action="chat.settings"></button></nav>')
    let clicks = 0
    doc.getElementById('core-chat-settings')!.addEventListener('click', () => { clicks += 1 })
    expect(invokeNativeProxy(findNativeProxy('chat.settings')!, doc)).toBe(true)
    expect(clicks).toBe(1)
  })

  test('a disabled core Chat Settings item (no active chat) is not clicked, and the proxy reports false', () => {
    const doc = fixture('<nav><button id="core-chat-settings" data-toolbar-action="chat.settings" disabled></button></nav>')
    let clicks = 0
    doc.getElementById('core-chat-settings')!.addEventListener('click', () => { clicks += 1 })
    expect(invokeNativeProxy(findNativeProxy('chat.settings')!, doc)).toBe(false)
    expect(clicks).toBe(0)
  })
})
