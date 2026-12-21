/**
 * How many leading items fit in `available` pixels. When not everything fits,
 * `reserve` pixels are kept for the "+N" overflow control. An unmeasured
 * container (zero or non-finite width) returns every item.
 */
export function countFittingWidths(widths: readonly number[], available: number, reserve: number): number {
  const sane = widths.map(width => (Number.isFinite(width) && width > 0 ? width : 0))
  if (!(Number.isFinite(available) && available > 0)) return sane.length
  const total = sane.reduce((sum, width) => sum + width, 0)
  if (total <= available) return sane.length
  const budget = Number.isFinite(reserve) && reserve > 0 ? reserve : 0
  let used = 0
  let count = 0
  for (const width of sane) {
    if (used + width + budget > available) break
    used += width
    count += 1
  }
  return count
}

export function splitForOverflow<T>(items: readonly T[], fit: number): { visible: T[]; overflow: T[] } {
  if (!Number.isFinite(fit) || fit >= items.length) return { visible: [...items], overflow: [] }
  const keep = Math.max(0, Math.floor(fit))
  return { visible: items.slice(0, keep), overflow: items.slice(keep) }
}
