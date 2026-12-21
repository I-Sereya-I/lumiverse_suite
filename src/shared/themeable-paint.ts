/**
 * Keeps the user's theme able to paint Suite controls without touching Suite structure.
 *
 * Core's global reset is unlayered (`button { background: none; border-style: none }`, specificity
 * 0,0,1) and the user's theme paints buttons at 0,1,0, while a Suite skin rule on a button is
 * usually 0,2,0 or higher and would beat the theme. Each skin rule that targets a user-themeable
 * element (a button, form control, [role=button], or a chip/pill/button-like class) has its paint
 * declarations moved into a rule whose selector is `:where(<original>):not(lumiverse-paint)`.
 * That selector has specificity exactly 0,0,1: it ties core's button reset and wins by source
 * order (the Suite sheet is appended later), and it loses to the user's 0,1,0 theme.
 *
 * Structural declarations (padding, font, sizes, layout, ...) stay in the original rule at the
 * original specificity. `!important` declarations never move. Paint rules keep their source order,
 * so a state rule (:hover, [aria-pressed=true], :focus-visible) must come after its base paint rule.
 */

const BLOCK_AT_RULES = new Set(['media', 'supports', 'container', 'layer'])

const PAINT_PROPERTY =
  /^(background(-[a-z-]+)?|box-shadow|color|border(-(top|right|bottom|left))?(-(color|style|width))?|border-radius|border-(top|bottom)-(left|right)-radius)$/

const THEMEABLE_ELEMENT = /(^|[^\w-])(button|input|select|textarea)(?![\w-])/
const THEMEABLE_ROLE = /\[\s*role\s*=\s*["']?button["']?\s*\]/
const CONTROL_STATE = /\[\s*aria-(pressed|checked|selected|expanded)(\s*[=\]])/
const PSEUDO_ELEMENT = /::|:(before|after|first-line|first-letter|placeholder|marker|selection)(?![\w-])/

type Decl = { readonly text: string; readonly property: string; readonly important: boolean }
type Item =
  | { readonly kind: 'rule'; readonly selectors: readonly string[]; readonly decls: readonly Decl[] }
  | { readonly kind: 'block'; readonly prelude: string; readonly items: readonly Item[] }
  | { readonly kind: 'raw'; readonly text: string }

/** True for a declaration the user's theme should be able to paint (background, border, color, box-shadow). */
export function isPaintProperty(property: string): boolean {
  return PAINT_PROPERTY.test(property.trim().toLowerCase())
}

/**
 * True when the subject (rightmost compound) of a selector is a control the user's theme paints:
 * a button, form control, [role=button], a control-state attribute (aria-pressed and friends), or one
 * of the `controls` class names. Pseudo-element subjects are left alone.
 */
export function isThemeableSelector(selector: string, controls: readonly string[] = []): boolean {
  const subject = lastCompound(selector.trim())
  if (PSEUDO_ELEMENT.test(subject)) return false
  if (THEMEABLE_ROLE.test(subject) || CONTROL_STATE.test(subject)) return true
  const bare = stripArguments(subject)
  if (THEMEABLE_ELEMENT.test(bare)) return true
  for (const match of bare.matchAll(/\.((?:\.|[\w-])+)/g)) {
    if (controls.includes(match[1])) return true
  }
  return false
}

/**
 * CSS specificity [ids, classes/attributes/pseudo-classes, types/pseudo-elements] of one complex
 * selector. `:where()` contributes nothing; `:is()`, `:not()` and `:has()` contribute their most
 * specific argument.
 */
export function specificityOf(selector: string): readonly [number, number, number] {
  let ids = 0
  let classes = 0
  let types = 0
  let text = selector.trim()
  const functional = /:(where|is|not|has|matches|-webkit-any|-moz-any)\(/
  for (let match = functional.exec(text); match; match = functional.exec(text)) {
    const open = match.index + match[0].length - 1
    const close = matchingParen(text, open)
    let addition: readonly [number, number, number] = [0, 0, 0]
    if (match[1] !== 'where') {
      for (const part of splitTopLevel(text.slice(open + 1, close), ',')) {
        const candidate = specificityOf(part)
        if (compareSpecificity(candidate, addition) > 0) addition = candidate
      }
    }
    ids += addition[0]
    classes += addition[1]
    types += addition[2]
    text = `${text.slice(0, match.index)} ${text.slice(close + 1)}`
  }
  text = text.replace(/\[[^\]]*\]/g, () => {
    classes++
    return ' '
  })
  text = text.replace(/::[\w-]+/g, () => {
    types++
    return ' '
  })
  text = text.replace(/:[\w-]+/g, () => {
    classes++
    return ' '
  })
  text = text.replace(/#[\w-]+/g, () => {
    ids++
    return ' '
  })
  text = text.replace(/\.(?:\\.|[\w-])+/g, () => {
    classes++
    return ' '
  })
  text.replace(/(^|[\s>+~])([a-zA-Z][\w-]*)/g, (_all, _lead, _name) => {
    types++
    return ' '
  })
  return [ids, classes, types]
}

/** Negative, zero or positive as `a` is less specific, equal to, or more specific than `b`. */
export function compareSpecificity(a: readonly number[], b: readonly number[]): number {
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return a[index] - b[index]
  }
  return 0
}

function matchingParen(text: string, open: number): number {
  let depth = 0
  for (let index = open; index < text.length; index++) {
    if (text[index] === '(') depth++
    else if (text[index] === ')') {
      depth--
      if (depth === 0) return index
    }
  }
  return text.length
}

/**
 * Rewrites a Suite skin sheet so its paint on user-themeable selectors can be overridden by the
 * user's theme. Non-themeable rules, structural declarations and at-rule conditions are unchanged.
 */
export function themeablePaint(css: string, controls: readonly string[] = []): string {
  return serialize(transformItems(parseItems(stripComments(css)), controls))
}

function transformItems(items: readonly Item[], controls: readonly string[]): Item[] {
  const out: Item[] = []
  for (const item of items) {
    if (item.kind === 'block') out.push({ ...item, items: transformItems(item.items, controls) })
    else if (item.kind === 'rule') out.push(...splitRule(item, controls))
    else out.push(item)
  }
  return out
}

function splitRule(rule: Extract<Item, { kind: 'rule' }>, controls: readonly string[]): Item[] {
  const isControl = (selector: string) => isThemeableSelector(selector, controls)
  const themeable = rule.selectors.filter(isControl)
  const paint = rule.decls.filter(isMovablePaint)
  if (themeable.length === 0 || paint.length === 0) return [rule]

  const others = rule.selectors.filter(selector => !isControl(selector))
  const structural = rule.decls.filter(decl => !isMovablePaint(decl))
  const out: Item[] = []
  if (others.length > 0) out.push({ kind: 'rule', selectors: others, decls: rule.decls })
  if (structural.length > 0) out.push({ kind: 'rule', selectors: themeable, decls: structural })
  out.push({ kind: 'rule', selectors: [`:where(${themeable.join(', ')}):not(lumiverse-paint)`], decls: paint })
  return out
}

function isMovablePaint(decl: Decl): boolean {
  return decl.property !== '' && !decl.important && isPaintProperty(decl.property)
}

function serialize(items: readonly Item[]): string {
  return items.map(item => {
    if (item.kind === 'raw') return item.text
    if (item.kind === 'block') return `${item.prelude} {\n${serialize(item.items)}\n}`
    const body = item.decls.map(decl => `  ${decl.text};`).join('\n')
    return `${item.selectors.join(',\n')} {\n${body}\n}`
  }).join('\n')
}

function parseItems(css: string): Item[] {
  const items: Item[] = []
  const length = css.length
  let index = 0
  while (index < length) {
    while (index < length && /\s/.test(css[index])) index++
    if (index >= length) break

    const start = index
    let depth = 0
    let quote: string | null = null
    let terminator: '{' | ';' | null = null
    for (; index < length; index++) {
      const ch = css[index]
      if (quote) {
        if (ch === '\\') index++
        else if (ch === quote) quote = null
        continue
      }
      if (ch === '\\') index++
      else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '(' || ch === '[') depth++
      else if (ch === ')' || ch === ']') depth--
      else if (depth === 0 && (ch === '{' || ch === ';')) {
        terminator = ch
        break
      }
    }
    const prelude = css.slice(start, index).trim()
    if (terminator === null) {
      if (prelude) items.push({ kind: 'raw', text: prelude })
      break
    }
    if (terminator === ';') {
      items.push({ kind: 'raw', text: `${prelude};` })
      index++
      continue
    }

    const close = closingBrace(css, index)
    const body = css.slice(index + 1, close)
    index = close + 1
    if (prelude.startsWith('@')) {
      const name = /^@([\w-]+)/.exec(prelude)?.[1]?.toLowerCase() ?? ''
      if (BLOCK_AT_RULES.has(name)) items.push({ kind: 'block', prelude, items: parseItems(body) })
      else items.push({ kind: 'raw', text: `${prelude} {${body}}` })
    } else {
      items.push({ kind: 'rule', selectors: splitTopLevel(prelude, ','), decls: parseDecls(body) })
    }
  }
  return items
}

/** Index of the `}` that closes the `{` at `open`, or the end of input when unbalanced. */
function closingBrace(css: string, open: number): number {
  let depth = 0
  let quote: string | null = null
  for (let index = open; index < css.length; index++) {
    const ch = css[index]
    if (quote) {
      if (ch === '\\') index++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '\\') index++
    else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return index
    }
  }
  return css.length
}

function parseDecls(body: string): Decl[] {
  return splitTopLevel(body, ';').map(text => {
    const colon = indexOfTopLevel(text, ':')
    if (colon < 0) return { text, property: '', important: false }
    const property = text.slice(0, colon).trim().toLowerCase()
    const value = text.slice(colon + 1)
    return { text: text.trim(), property, important: /!\s*important\s*$/i.test(value) }
  })
}

/** Splits on `separator` outside quotes, escapes, and (), [] or {} groups. */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let start = 0
  for (const index of topLevelIndexes(text, separator)) {
    parts.push(text.slice(start, index))
    start = index + 1
  }
  parts.push(text.slice(start))
  return parts.map(part => part.trim()).filter(Boolean)
}

function indexOfTopLevel(text: string, char: string): number {
  return topLevelIndexes(text, char)[0] ?? -1
}

function topLevelIndexes(text: string, char: string): number[] {
  const found: number[] = []
  let depth = 0
  let quote: string | null = null
  for (let index = 0; index < text.length; index++) {
    const ch = text[index]
    if (quote) {
      if (ch === '\\') index++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '\\') index++
    else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[' || ch === '{') depth++
    else if (ch === ')' || ch === ']' || ch === '}') depth--
    else if (ch === char && depth === 0) found.push(index)
  }
  return found
}

/** Removes /* ... *\/ comments outside strings. */
function stripComments(css: string): string {
  let out = ''
  let quote: string | null = null
  for (let index = 0; index < css.length; index++) {
    const ch = css[index]
    if (quote) {
      out += ch
      if (ch === '\\' && index + 1 < css.length) out += css[++index]
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      out += ch
    } else if (ch === '/' && css[index + 1] === '*') {
      const end = css.indexOf('*/', index + 2)
      index = end < 0 ? css.length : end + 1
      out += ' '
    } else {
      out += ch
    }
  }
  return out
}

/** The rightmost compound selector: the text after the last top-level combinator. */
function lastCompound(selector: string): string {
  let cut = 0
  let depth = 0
  let quote: string | null = null
  for (let index = 0; index < selector.length; index++) {
    const ch = selector[index]
    if (quote) {
      if (ch === '\\') index++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === '\\') index++
    else if (ch === '"' || ch === "'") quote = ch
    else if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth--
    else if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '>' || ch === '+' || ch === '~')) {
      cut = index + 1
    }
  }
  return selector.slice(cut).trim()
}

/** Drops attribute selectors and parenthesised arguments so only the compound's own types and classes remain. */
function stripArguments(compound: string): string {
  let bare = compound.replace(/\[[^\]]*\]/g, '')
  let previous: string
  do {
    previous = bare
    bare = bare.replace(/\([^()]*\)/g, '')
  } while (bare !== previous)
  return bare
}
