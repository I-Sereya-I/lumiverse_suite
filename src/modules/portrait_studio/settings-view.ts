import { defaultPortraitStudioSettings } from './settings-model'
import type { DockLayoutSettings, PortraitStudioSettings } from './types'

export interface SettingsViewContext {
  readonly characterName: string | null
  readonly personaName: string | null
  readonly inGroupChat: boolean
  readonly coreDockAvailable: boolean
}

export interface SettingsViewCallbacks {
  update(mutate: (settings: PortraitStudioSettings) => PortraitStudioSettings): void
  editCharacter(): void
  editPersona(): void
  removeProfile(key: string): void
}

export interface SettingsView {
  render(settings: PortraitStudioSettings, context: SettingsViewContext, profileNames: ReadonlyMap<string, string>): void
  destroy(): void
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function checkbox(label: string, onChange: (checked: boolean) => void): { row: HTMLLabelElement; input: HTMLInputElement } {
  const row = el('label')
  const input = el('input')
  input.type = 'checkbox'
  input.addEventListener('change', () => onChange(input.checked))
  row.append(input, document.createTextNode(` ${label}`))
  return { row, input }
}

function field(label: string, control: HTMLElement, hint?: string): HTMLLabelElement {
  const wrap = el('label', 'lps-field')
  wrap.append(el('span', undefined, label), control)
  if (hint) wrap.append(el('small', 'lps-muted', hint))
  return wrap
}

function numberInput(min: number, max: number, step: number, onCommit: (value: number) => void): HTMLInputElement {
  const input = el('input', 'lps-input')
  input.type = 'number'
  input.min = String(min)
  input.max = String(max)
  input.step = String(step)
  input.addEventListener('change', () => {
    const value = Number(input.value)
    if (Number.isFinite(value)) onCommit(Math.min(max, Math.max(min, value)))
  })
  return input
}

function select<T extends string>(options: ReadonlyArray<readonly [T, string]>, onChange: (value: T) => void): HTMLSelectElement {
  const element = el('select', 'lps-select')
  for (const [value, label] of options) {
    const option = el('option', undefined, label)
    option.value = value
    element.append(option)
  }
  element.addEventListener('change', () => onChange(element.value as T))
  return element
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const element = el('button', 'lps-button', text)
  element.type = 'button'
  element.addEventListener('click', onClick)
  return element
}

function segment<T extends string>(label: string, options: ReadonlyArray<readonly [T, string]>, onPick: (value: T) => void) {
  const group = el('div', 'lps-segment')
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', label)
  const buttons = options.map(([value, text]) => {
    const element = el('button', undefined, text)
    element.type = 'button'
    element.addEventListener('click', () => onPick(value))
    group.append(element)
    return [value, element] as const
  })
  const wrap = el('div', 'lps-field')
  wrap.append(el('span', undefined, label), group)
  return {
    field: wrap,
    set(value: T, disabled: boolean) {
      for (const [option, element] of buttons) {
        element.setAttribute('aria-pressed', String(option === value))
        element.disabled = disabled
      }
    },
  }
}

/** A percent range slider; the label updates while dragging, the setting is written on release. */
function percentSlider(label: string, min: number, onCommit: (fraction: number) => void) {
  const input = el('input', 'lps-range')
  input.type = 'range'
  input.min = String(min)
  input.max = '100'
  input.step = '5'
  input.setAttribute('aria-label', label)
  const readout = el('span', 'lps-muted')
  const show = () => { readout.textContent = `${input.value}%` }
  input.addEventListener('input', show)
  input.addEventListener('change', () => onCommit(Number(input.value) / 100))
  const wrap = el('label', 'lps-field')
  const head = el('span', undefined, label)
  head.append(' ', readout)
  wrap.append(head, input)
  return {
    field: wrap,
    input,
    set(fraction: number) {
      input.value = String(Math.round(fraction * 100))
      show()
    },
  }
}

type DockKey = 'personaDock' | 'groupDock'

interface DockCustomizer {
  readonly card: HTMLElement
  render(settings: DockLayoutSettings, moduleEnabled: boolean): void
}

/** Mirrors the native Portrait Dock settings card for one of the extra docks. */
function dockCustomizer(
  title: string,
  description: string,
  dock: DockKey,
  update: SettingsViewCallbacks['update'],
  extras: readonly HTMLElement[],
): DockCustomizer {
  const patch = (next: Partial<DockLayoutSettings>) => update(s => ({ ...s, [dock]: { ...s[dock], ...next } }))
  const patchRect = (next: Partial<DockLayoutSettings['rect']>) => update(s => ({ ...s, [dock]: { ...s[dock], rect: { ...s[dock].rect, ...next } } }))
  const card = el('section', 'lps-card')
  card.dataset.dockSettings = dock

  const enabled = checkbox(`Enable ${title.toLowerCase()}`, checked => patch(checked ? { enabled: true, open: true } : { enabled: false }))
  const show = button('Show dock', () => update(s => ({ ...s, [dock]: { ...s[dock], open: !s[dock].open } })))
  const actions = el('div', 'lps-row')
  actions.append(show)

  const original = checkbox('Open at original size', checked => patch({ openAtOriginalSize: checked }))
  const remember = checkbox('Remember size and position', checked => patch({ rememberSizePosition: checked }))
  const snap = checkbox('Snap to edge', checked => patch({ snapToEdge: checked }))
  const hover = checkbox('Hover controls', checked => patch({ hoverControls: checked }))
  const pinned = checkbox('Pin portrait (no moving or resizing)', checked => patch({ pinned: checked }))
  const aspect = checkbox('Lock aspect ratio', checked => patch({ aspectLocked: checked }))
  const defaultAspect = checkbox('Lock aspect ratio by default', checked => patch({ defaultAspectLock: checked }))
  const toggles = el('div', 'lps-grid')
  toggles.append(original.row, remember.row, snap.row, hover.row, pinned.row, aspect.row, defaultAspect.row)

  const defaultSide = segment('Default dock side', [['left', 'Left'], ['right', 'Right']] as const, value => patch({ defaultSide: value }))
  const side = segment('Current dock side', [['left', 'Left'], ['right', 'Right'], ['floating', 'Floating']] as const, value => patch({ side: value }))
  const dockedDrag = segment('Dragging a docked portrait', [['switch-side', 'Switches sides'], ['keep-side', 'Stays on its side']] as const, value => patch({ dockedDrag: value }))
  const sides = el('div', 'lps-grid')
  sides.append(defaultSide.field, side.field, dockedDrag.field)

  const controlSize = numberInput(16, 64, 1, value => patch({ hoverControlSize: Math.round(value) }))
  const minWidth = numberInput(100, 1000, 10, value => patch({ minWidth: Math.round(value) }))
  const maxWidth = numberInput(200, 1600, 10, value => patch({ maxWidth: Math.round(value) }))
  const minHeight = numberInput(100, 1200, 10, value => patch({ minHeight: Math.round(value) }))
  const maxHeight = numberInput(200, 1600, 10, value => patch({ maxHeight: Math.round(value) }))
  const width = numberInput(120, 1600, 1, value => patchRect({ width: Math.round(value) }))
  const height = numberInput(120, 1600, 1, value => patchRect({ height: Math.round(value) }))
  const x = numberInput(0, 10000, 1, value => patchRect({ x: Math.round(value) }))
  const y = numberInput(0, 10000, 1, value => patchRect({ y: Math.round(value) }))
  const opacity = percentSlider('Portrait opacity', 10, value => patch({ opacity: value }))
  const frameOpacity = percentSlider('Frame opacity', 0, value => patch({ frameOpacity: value }))
  const looks = el('div', 'lps-grid')
  looks.append(opacity.field, frameOpacity.field)
  const numbers = el('div', 'lps-grid')
  numbers.append(
    field('Hover control size (px)', controlSize),
    field('Minimum width', minWidth),
    field('Maximum width', maxWidth),
    field('Minimum height', minHeight),
    field('Maximum height', maxHeight),
    field('Remembered width', width),
    field('Remembered height', height),
    field('Current X', x),
    field('Current Y', y),
  )

  const resetLayout = button('Reset current layout', () => update(s => {
    const defaults = defaultPortraitStudioSettings()[dock]
    return { ...s, [dock]: { ...s[dock], rect: defaults.rect, side: s[dock].defaultSide, pinned: false, aspectLocked: s[dock].defaultAspectLock } }
  }))
  const resetAll = button(`Reset all ${title.toLowerCase()} settings`, () => update(s => {
    const defaults = defaultPortraitStudioSettings()[dock]
    return { ...s, [dock]: { ...defaults, enabled: s[dock].enabled, open: s[dock].open } }
  }))
  const resets = el('div', 'lps-row')
  resets.append(resetLayout, resetAll)

  card.append(el('h3', undefined, title), el('p', 'lps-muted', description), enabled.row, ...extras, actions, toggles, sides, looks, numbers, resets)

  return {
    card,
    render(settings, moduleEnabled) {
      enabled.input.checked = settings.enabled
      enabled.input.disabled = !moduleEnabled
      const off = !moduleEnabled || !settings.enabled
      show.textContent = settings.open ? 'Hide dock' : 'Show dock'
      original.input.checked = settings.openAtOriginalSize
      remember.input.checked = settings.rememberSizePosition
      snap.input.checked = settings.snapToEdge
      hover.input.checked = settings.hoverControls
      pinned.input.checked = settings.pinned
      aspect.input.checked = settings.aspectLocked
      defaultAspect.input.checked = settings.defaultAspectLock
      defaultSide.set(settings.defaultSide, off)
      side.set(settings.side, off)
      dockedDrag.set(settings.dockedDrag, off)
      opacity.set(settings.opacity)
      frameOpacity.set(settings.frameOpacity)
      controlSize.value = String(settings.hoverControlSize)
      minWidth.value = String(settings.minWidth)
      maxWidth.value = String(settings.maxWidth)
      minHeight.value = String(settings.minHeight)
      maxHeight.value = String(settings.maxHeight)
      width.value = String(Math.round(settings.rect.width))
      height.value = String(Math.round(settings.rect.height))
      x.value = String(Math.round(settings.rect.x))
      y.value = String(Math.round(settings.rect.y))
      for (const control of [show, original.input, remember.input, snap.input, hover.input, pinned.input, aspect.input, defaultAspect.input, opacity.input, frameOpacity.input, controlSize, minWidth, maxWidth, minHeight, maxHeight, width, height, x, y, resetLayout, resetAll]) {
        control.disabled = off
      }
    },
  }
}

export function renderPortraitStudioSettings(root: HTMLElement, callbacks: SettingsViewCallbacks): SettingsView {
  const { update } = callbacks
  const container = el('div')
  container.dataset.portraitStudioSettings = 'true'

  const header = el('header')
  header.append(
    el('h2', undefined, 'Portrait Studio'),
    el('p', 'lps-muted', 'Give portraits some variety: pin a favourite image, rotate through gallery images on a timer, swap to sprites when messages mention trigger words, and open portrait docks for your persona and for group chats.'),
  )
  const enabled = checkbox('Enable Portrait Studio', checked => update(s => ({ ...s, enabled: checked })))

  // Character dock
  const characterCard = el('section', 'lps-card')
  const applyCore = checkbox('Show pinned, rotating, and sprite images in the character portrait dock', checked => update(s => ({ ...s, applyToCharacterDock: checked })))
  const coreHint = el('p', 'lps-muted')
  const editCharacter = button('Edit character images', callbacks.editCharacter)
  const characterRow = el('div', 'lps-row')
  characterRow.append(editCharacter)
  characterCard.append(el('h3', undefined, 'Character portrait'), applyCore.row, coreHint, characterRow)

  // Rotation
  const rotationCard = el('section', 'lps-card')
  const interval = numberInput(3, 3600, 1, value => update(s => ({ ...s, rotation: { ...s.rotation, intervalSeconds: Math.round(value) } })))
  const order = select([['sequential', 'In order'], ['shuffle', 'Shuffle']] as const, value => update(s => ({ ...s, rotation: { ...s.rotation, order: value } })))
  const fade = numberInput(0, 3000, 50, value => update(s => ({ ...s, rotation: { ...s.rotation, crossfadeMs: Math.round(value) } })))
  const rotationGrid = el('div', 'lps-grid')
  rotationGrid.append(
    field('Change image every (seconds)', interval),
    field('Order', order),
    field('Crossfade (ms)', fade, 'Applies to the persona and group docks.'),
  )
  const advance = checkbox('Also switch to the next image on every new message', checked => update(s => ({ ...s, rotation: { ...s.rotation, advanceOnMessage: checked } })))
  const pause = checkbox('Pause rotation while the pointer is over a portrait', checked => update(s => ({ ...s, rotation: { ...s.rotation, pauseOnHover: checked } })))
  rotationCard.append(el('h3', undefined, 'Rotation timer'), rotationGrid, advance.row, pause.row)

  // Reactions
  const reactionCard = el('section', 'lps-card')
  const source = select([
    ['both', 'Trigger words and expression detection'],
    ['keywords', 'Trigger words only'],
    ['expressions', 'Lumiverse expression detection only'],
  ] as const, value => update(s => ({ ...s, reactions: { ...s.reactions, source: value } })))
  const scope = select([
    ['speaker', 'Each portrait reacts to its own messages'],
    ['any', 'Every portrait reacts to the latest message'],
  ] as const, value => update(s => ({ ...s, reactions: { ...s.reactions, scope: value } })))
  const hold = numberInput(0, 3600, 1, value => update(s => ({ ...s, reactions: { ...s.reactions, holdSeconds: Math.round(value) } })))
  const reactionGrid = el('div', 'lps-grid')
  reactionGrid.append(
    field('Sprites react to', source),
    field('Who reacts', scope),
    field('Keep a sprite for (seconds)', hold, '0 keeps it until the next message.'),
  )
  const captions = checkbox('Use gallery captions as trigger words', checked => update(s => ({ ...s, reactions: { ...s.reactions, useCaptions: checked } })))
  const whole = checkbox('Match whole words only', checked => update(s => ({ ...s, reactions: { ...s.reactions, wholeWords: checked } })))
  reactionCard.append(
    el('h3', undefined, 'Sprite reactions'),
    el('p', 'lps-muted', 'Give an image trigger words in its editor, or caption it in the gallery (“angry”, “blushing”). When the latest message mentions one, that image appears. If several match, the one mentioned last wins. Write /pattern/ for a regular expression.'),
    reactionGrid,
    captions.row,
    whole.row,
  )

  // Extra docks
  const personaClicks = checkbox('Clicking your avatar in chat opens this dock (the character portrait dock keeps the character)', checked => update(s => ({ ...s, personaDock: { ...s.personaDock, openFromAvatarClicks: checked } })))
  const editPersona = button('Edit persona images', callbacks.editPersona)
  const personaRow = el('div', 'lps-row')
  personaRow.append(editPersona)
  const personaCard = dockCustomizer(
    'Persona portrait dock',
    'Works like the character portrait dock, for your persona. Click a character avatar for the character dock and your own avatar for this one; both can stay open together. Hover it for pin, aspect lock, dock or float, sizing, edit, and close, or right-click it for more.',
    'personaDock',
    update,
    [personaClicks.row, personaRow],
  )
  const groupLayout = select([
    ['speaker', 'Current speaker only'],
    ['members', 'Current speaker plus every member'],
  ] as const, value => update(s => ({ ...s, groupDock: { ...s.groupDock, layout: value } })))
  const groupCard = dockCustomizer(
    'Group portrait dock',
    'A portrait dock for group chats with several characters. It follows whoever is speaking and can list every member underneath; click a member to edit their images. Members use their own character images, including rotation and sprites.',
    'groupDock',
    update,
    [field('Group dock shows', groupLayout)],
  )

  // Saved profiles
  const profilesCard = el('section', 'lps-card')
  const profileList = el('div', 'lps-grid')
  profilesCard.append(el('h3', undefined, 'Saved portrait setups'), profileList)

  container.append(header, enabled.row, characterCard, rotationCard, reactionCard, personaCard.card, groupCard.card, profilesCard)
  root.append(container)

  return {
    render(settings, context, profileNames) {
      enabled.input.checked = settings.enabled
      applyCore.input.checked = settings.applyToCharacterDock
      coreHint.textContent = context.coreDockAvailable
        ? 'Works while the character portrait dock is open. To change only the docked image, use the Lumiverse Suite portrait dock (UI Productivity settings).'
        : 'Turn on the Lumiverse Suite portrait dock in UI Productivity settings to see images there.'
      editCharacter.disabled = !context.characterName
      editCharacter.textContent = context.characterName ? `Edit images for ${context.characterName}` : 'Open a chat to edit character images'
      interval.value = String(settings.rotation.intervalSeconds)
      order.value = settings.rotation.order
      fade.value = String(settings.rotation.crossfadeMs)
      advance.input.checked = settings.rotation.advanceOnMessage
      pause.input.checked = settings.rotation.pauseOnHover
      source.value = settings.reactions.source
      scope.value = settings.reactions.scope
      hold.value = String(settings.reactions.holdSeconds)
      captions.input.checked = settings.reactions.useCaptions
      whole.input.checked = settings.reactions.wholeWords
      for (const control of [applyCore.input, interval, order, fade, advance.input, pause.input, source, scope, hold, captions.input, whole.input]) {
        control.disabled = !settings.enabled
      }
      personaCard.render(settings.personaDock, settings.enabled)
      groupCard.render(settings.groupDock, settings.enabled)
      personaClicks.input.checked = settings.personaDock.openFromAvatarClicks
      personaClicks.input.disabled = !settings.enabled
      editPersona.disabled = !context.personaName
      editPersona.textContent = context.personaName ? `Edit images for ${context.personaName}` : 'Select a persona to edit its images'
      groupLayout.value = settings.groupDock.layout
      groupLayout.disabled = !settings.enabled || !settings.groupDock.enabled

      profileList.replaceChildren()
      const keys = Object.keys(settings.profiles)
      if (keys.length === 0) {
        profileList.append(el('p', 'lps-muted', 'Nothing saved yet. Every portrait shows its normal avatar.'))
        return
      }
      for (const key of keys) {
        const profile = settings.profiles[key]!
        const row = el('div', 'lps-row')
        const kind = key.startsWith('persona:') ? 'Persona' : 'Character'
        const name = profileNames.get(key) ?? key.slice(key.indexOf(':') + 1)
        const modeText = profile.mode === 'rotate' ? `rotating ${profile.images.length}` : profile.mode === 'pinned' ? 'pinned' : 'default avatar'
        const sprites = profile.reactive && profile.images.some(image => image.keywords.length > 0 || image.label) ? ', sprites on' : ''
        row.append(el('span', undefined, `${kind}: ${name} (${modeText}${sprites})`), button('Reset', () => callbacks.removeProfile(key)))
        profileList.append(row)
      }
    },
    destroy() {
      container.remove()
    },
  }
}
