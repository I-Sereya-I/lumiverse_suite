import type { SuiteHostContext } from '../../suite'
import { imageUrl, type PortraitStudioHost } from './host'
import { MAX_PROFILE_IMAGES, normalizeKeywords } from './settings-model'
import type { PortraitBaseMode, PortraitImage, PortraitProfile, PortraitTargetKind } from './types'

export interface EditorTarget {
  readonly kind: PortraitTargetKind
  readonly id: string
  readonly name: string
  /** Persona avatar image id, offered as a tile because personas have no gallery. */
  readonly ownImageId?: string | null
}

export interface ProfileEditorOptions {
  readonly ctx: SuiteHostContext
  readonly host: PortraitStudioHost
  readonly target: EditorTarget
  readonly profile: PortraitProfile
  readonly useCaptions: boolean
  readonly onSave: (profile: PortraitProfile) => Promise<void>
}

interface DraftTile {
  readonly imageId: string
  label: string
  keywords: string
  inSet: boolean
}

const MODES: ReadonlyArray<readonly [PortraitBaseMode, string, string]> = [
  ['default', 'Default avatar', 'Show the normal avatar.'],
  ['pinned', 'Pinned image', 'Always show the image you pin below.'],
  ['rotate', 'Rotate', 'Cycle through the images marked “Use” on the timer set in Portrait Studio settings.'],
]

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  if (text !== undefined) element.textContent = text
  return element
}

function actionButton(text: string, onClick: () => void, primary = false): HTMLButtonElement {
  const element = el('button', 'lps-button', text)
  element.type = 'button'
  if (primary) element.dataset.primary = 'true'
  element.addEventListener('click', onClick)
  return element
}

/** Opens the per-character / per-persona image editor. Returns false when modals are unavailable. */
export function openProfileEditor(options: ProfileEditorOptions): boolean {
  const showModal = options.ctx.ui?.showModal
  if (typeof showModal !== 'function') return false
  const { target, host } = options
  let modal: ReturnType<typeof showModal>
  try {
    modal = showModal.call(options.ctx.ui, { title: `Portrait images — ${target.name}`, width: 820, maxHeight: 780 })
  } catch {
    return false
  }

  let mode: PortraitBaseMode = options.profile.mode
  let pinned: string | null = options.profile.pinnedImageId
  let reactive = options.profile.reactive
  let busy = false
  let closed = false
  const tiles: DraftTile[] = []
  const byId = new Map<string, DraftTile>()
  const addTile = (imageId: string, label: string, keywords: readonly string[], inSet: boolean): DraftTile => {
    const existing = byId.get(imageId)
    if (existing) {
      if (!existing.label && label) existing.label = label
      if (inSet) existing.inSet = true
      return existing
    }
    const tile: DraftTile = { imageId, label, keywords: keywords.join(', '), inSet }
    tiles.push(tile)
    byId.set(imageId, tile)
    return tile
  }
  for (const image of options.profile.images) addTile(image.imageId, image.label, image.keywords, true)
  if (target.ownImageId) addTile(target.ownImageId, 'Persona avatar', [], false)
  if (pinned && !byId.has(pinned)) addTile(pinned, 'Pinned image', [], false)

  const root = el('div')
  root.dataset.portraitStudioEditor = 'true'
  const intro = el('p', 'lps-muted', target.kind === 'character'
    ? 'Pick images from this character’s gallery. Uploads are added to the gallery too.'
    : 'Upload images for this persona. Personas have no gallery, so uploads are kept in Lumiverse’s image library.')
  const segment = el('div', 'lps-segment')
  segment.setAttribute('role', 'group')
  segment.setAttribute('aria-label', 'Portrait mode')
  const modeHelp = el('p', 'lps-muted')
  const modeButtons = MODES.map(([value, label]) => {
    const element = el('button', undefined, label)
    element.type = 'button'
    element.addEventListener('click', () => { mode = value; refresh() })
    segment.append(element)
    return [value, element] as const
  })
  const reactiveLabel = el('label')
  const reactiveBox = el('input')
  reactiveBox.type = 'checkbox'
  reactiveBox.addEventListener('change', () => { reactive = reactiveBox.checked })
  reactiveLabel.append(reactiveBox, document.createTextNode(' Sprites react to messages'))
  const reactiveHelp = el('p', 'lps-muted', options.useCaptions
    ? 'When a message contains a trigger word, the matching image is shown. Gallery captions count as trigger words, so an image captioned “happy” reacts to “happy”. Expression labels from Lumiverse expression detection work as triggers too.'
    : 'When a message contains a trigger word, the matching image is shown. Expression labels from Lumiverse expression detection work as triggers too.')

  const toolbar = el('div', 'lps-row')
  const status = el('p', 'lps-status')
  status.setAttribute('role', 'status')
  const grid = el('div', 'lps-tiles')
  const setStatus = (message: string, tone?: 'error') => {
    status.textContent = message
    if (tone) status.dataset.tone = tone
    else delete status.dataset.tone
  }

  const upload = async () => {
    if (busy) return
    busy = true
    refresh()
    try {
      const files = await host.pickImages()
      if (closed || files.length === 0) return
      let added = 0
      for (const file of files) {
        setStatus(`Uploading ${file.name}…`)
        if (target.kind === 'character') {
          const item = await host.uploadToGallery(target.id, file)
          if (item) { addTile(item.imageId, item.caption || file.name, [], true); added += 1 }
        } else {
          const id = await host.uploadImage(file)
          if (id) { addTile(id, file.name.replace(/\.[a-z0-9]{2,5}$/i, ''), [], true); added += 1 }
        }
        if (closed) return
      }
      setStatus(`${added} image${added === 1 ? '' : 's'} added.`)
    } catch (error) {
      setStatus(`Upload failed: ${error instanceof Error ? error.message : 'unknown error'}`, 'error')
    } finally {
      busy = false
      if (!closed) refresh()
    }
  }
  const uploadButton = actionButton('Upload images…', () => { void upload() })
  toolbar.append(
    actionButton('Use all', () => { for (const tile of tiles) tile.inSet = true; refresh() }),
    actionButton('Use none', () => { for (const tile of tiles) tile.inSet = false; refresh() }),
    uploadButton,
  )

  const renderTiles = () => {
    grid.replaceChildren()
    if (tiles.length === 0) {
      grid.append(el('p', 'lps-muted', target.kind === 'character'
        ? 'This character’s gallery is empty. Upload images to start.'
        : 'No images yet. Upload images to start.'))
      return
    }
    for (const tile of tiles) {
      const card = el('div', 'lps-tile')
      card.dataset.selected = String(tile.inSet)
      const thumb = el('button', 'lps-tile__thumb')
      thumb.type = 'button'
      thumb.setAttribute('aria-pressed', String(tile.inSet))
      thumb.setAttribute('aria-label', `${tile.inSet ? 'Stop using' : 'Use'} ${tile.label || 'image'}`)
      const img = el('img')
      img.loading = 'lazy'
      img.alt = ''
      img.src = imageUrl(tile.imageId, 'sm')
      thumb.append(img)
      if (pinned === tile.imageId) thumb.append(el('span', 'lps-tile__badge', 'Pinned'))
      else if (tile.inSet) thumb.append(el('span', 'lps-tile__badge', 'In use'))
      thumb.addEventListener('click', () => { tile.inSet = !tile.inSet; renderTiles() })
      const label = el('div', 'lps-tile__label', tile.label || 'Untitled image')
      label.title = tile.label
      const body = el('div', 'lps-tile__body')
      const pinLabel = el('label')
      const pin = el('input')
      pin.type = 'radio'
      pin.name = `lps-pin-${target.kind}-${target.id}`
      pin.checked = pinned === tile.imageId
      pin.addEventListener('change', () => {
        if (!pin.checked) return
        pinned = tile.imageId
        if (mode === 'default') mode = 'pinned'
        refresh()
      })
      pinLabel.append(pin, document.createTextNode(' Pin as static portrait'))
      const keywords = el('input', 'lps-input')
      keywords.type = 'text'
      keywords.value = tile.keywords
      keywords.placeholder = 'Trigger words: happy, smiling'
      keywords.setAttribute('aria-label', `Trigger words for ${tile.label || 'image'}`)
      keywords.addEventListener('input', () => {
        tile.keywords = keywords.value
        if (keywords.value.trim() && !tile.inSet) { tile.inSet = true; card.dataset.selected = 'true'; thumb.setAttribute('aria-pressed', 'true') }
      })
      body.append(pinLabel, keywords)
      card.append(thumb, label, body)
      grid.append(card)
    }
  }

  const save = async () => {
    if (busy) return
    const images: PortraitImage[] = tiles
      .filter(tile => tile.inSet)
      .slice(0, MAX_PROFILE_IMAGES)
      .map(tile => ({ imageId: tile.imageId, label: tile.label, keywords: normalizeKeywords(tile.keywords) }))
    if (mode === 'pinned' && !pinned) { setStatus('Pick an image to pin, or choose another mode.', 'error'); return }
    if (mode === 'rotate' && images.length < 2) { setStatus('Mark at least two images with “Use” to rotate.', 'error'); return }
    busy = true
    refresh()
    try {
      await options.onSave({ mode, pinnedImageId: pinned, images, reactive })
      closed = true
      modal.dismiss()
    } catch (error) {
      setStatus(`Could not save: ${error instanceof Error ? error.message : 'unknown error'}`, 'error')
    } finally {
      busy = false
      if (!closed) refresh()
    }
  }
  const clearPin = actionButton('Clear pin', () => { pinned = null; if (mode === 'pinned') mode = 'default'; refresh() })
  const saveButton = actionButton('Save', () => { void save() }, true)
  const footer = el('div', 'lps-editor-footer')
  footer.append(clearPin, actionButton('Cancel', () => modal.dismiss()), saveButton)

  function refresh() {
    for (const [value, element] of modeButtons) element.setAttribute('aria-pressed', String(mode === value))
    modeHelp.textContent = MODES.find(([value]) => value === mode)?.[2] ?? ''
    reactiveBox.checked = reactive
    uploadButton.disabled = busy
    saveButton.disabled = busy
    clearPin.disabled = busy || pinned === null
    renderTiles()
  }

  root.append(intro, segment, modeHelp, reactiveLabel, reactiveHelp, toolbar, status, grid, footer)
  modal.root.append(root)
  modal.onDismiss(() => { closed = true })
  refresh()

  if (target.kind === 'character') {
    setStatus('Loading gallery…')
    host.listGallery(target.id).then(items => {
      if (closed) return
      for (const item of items) addTile(item.imageId, item.caption, [], false)
      setStatus(items.length ? `${items.length} gallery image${items.length === 1 ? '' : 's'}.` : '')
      refresh()
    }).catch(() => {
      if (!closed) setStatus('The gallery could not be loaded. You can still upload images.', 'error')
    })
  }
  return true
}
