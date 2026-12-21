/**
 * Small DOM helpers for the suite renderer. Everything is built with
 * createElement and textContent; no HTML string is ever parsed.
 */

export type Child = Node | string | null | undefined | false

export type ElementListener = (event: Event) => void

export interface ElementOptions {
  readonly className?: string
  readonly attrs?: Readonly<Record<string, string>>
  readonly data?: Readonly<Record<string, string>>
  readonly text?: string
  readonly title?: string
  readonly on?: Readonly<Record<string, ElementListener | undefined>>
}

export function el<Tag extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: Tag,
  options: ElementOptions = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[Tag] {
  const node = doc.createElement(tag)
  if (options.className) node.className = options.className
  for (const [name, value] of Object.entries(options.attrs ?? {})) node.setAttribute(name, value)
  for (const [name, value] of Object.entries(options.data ?? {})) node.dataset[name] = value
  if (options.text !== undefined) node.textContent = options.text
  if (options.title) node.title = options.title
  for (const [type, listener] of Object.entries(options.on ?? {})) {
    if (listener) node.addEventListener(type, listener)
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue
    node.append(child)
  }
  return node
}

export function clearChildren(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild)
}

export function replaceChildren(node: Element, children: readonly Node[]): void {
  clearChildren(node)
  for (const child of children) node.appendChild(child)
}

type FormControl = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement

/** Writes a value unless the user is typing in that control, so the caret is never reset. */
export function syncValue(control: FormControl, value: string): void {
  if (control.ownerDocument.activeElement === control) return
  if (control.value !== value) control.value = value
}

export function syncChecked(input: HTMLInputElement, checked: boolean): void {
  if (input.checked !== checked) input.checked = checked
}

/** Rebuilds an option list only when its contents change, keeping the open dropdown stable. */
export function syncOptions(
  select: HTMLSelectElement,
  options: ReadonlyArray<{ readonly value: string; readonly label: string }>,
): void {
  const signature = options.map(option => `${option.value}\u0000${option.label}`).join('\u0001')
  if (select.dataset.optionsSignature === signature) return
  select.dataset.optionsSignature = signature
  const doc = select.ownerDocument
  const children = options.map(option => {
    const node = doc.createElement('option')
    node.value = option.value
    node.textContent = option.label
    return node
  })
  replaceChildren(select, children)
}
