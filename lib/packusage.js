/**
 * Pack usage counters: pure reads/updates over the 'packUsage' state document
 * (2026-11-28 design §5.1/§5.2).
 *
 * The document shape is pinned by schemas.packUsage:
 *   { items: [{ id, built, previewed, applied, drafted, dispatched, lastUsedAt }] }
 *
 * - One row per pack id; each Guizhi-side touch increments exactly one field.
 * - Counters are non-negative integers. A row only comes into existence through
 *   an explicit event; nothing here ever records an unobserved measurement as 0.
 * - The panel's 使用次数 = applied + drafted + dispatched (design §5.2); that
 *   total is a view concern and deliberately not a stored field.
 * - This module does no I/O: the routes read/write the document and call these
 *   pure helpers, which keeps the counter rules unit-testable.
 *
 * @module @fanyingnie/dsh-guizhi/packusage
 */

/** The five counted events, in design order. */
export const USAGE_FIELDS = Object.freeze(['built', 'previewed', 'applied', 'drafted', 'dispatched'])

/** Hard cap on stored rows (design §5.1); the route reports evictions as warnings. */
export const USAGE_LIMIT = 100

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * A stored counter, or 0 when absent/invalid. The 0 fallback is display-only:
 * this view is never written back, so a damaged number cannot become a "real" 0.
 * @param {unknown} value
 * @returns {number}
 */
function readCount(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0
}

/**
 * Normalize raw document items into clean usage rows for display.
 *
 * Unusable rows are skipped, duplicate ids keep the first row, invalid counters
 * degrade to 0 and a non-string lastUsedAt becomes null.
 *
 * @param {unknown} items
 * @returns {Array<{ id: string, built: number, previewed: number, applied: number, drafted: number, dispatched: number, lastUsedAt: string | null }>}
 */
export function toView(items) {
  const rows = []
  const seen = new Set()
  for (const raw of Array.isArray(items) ? items : []) {
    if (!isPlainObject(raw) || typeof raw.id !== 'string' || raw.id === '') continue
    if (seen.has(raw.id)) continue
    seen.add(raw.id)
    rows.push({
      id: raw.id,
      built: readCount(raw.built),
      previewed: readCount(raw.previewed),
      applied: readCount(raw.applied),
      drafted: readCount(raw.drafted),
      dispatched: readCount(raw.dispatched),
      lastUsedAt: typeof raw.lastUsedAt === 'string' && raw.lastUsedAt !== '' ? raw.lastUsedAt : null,
    })
  }
  return rows
}

/**
 * Return a new items array with one counter incremented for one pack id.
 *
 * A pack with no row gets one created at the moment of the event (that is how
 * "built" first appears); the other four counters start at 0 because the event
 * itself is known. That is not the "unknown = 0" anti-pattern, which is about
 * never inventing a row from a failed or absent measurement.
 *
 * Pure: the input array and its rows are never mutated.
 *
 * @param {unknown} items current document items (tolerant: corrupt rows dropped)
 * @param {string} id pack id (non-empty string)
 * @param {string} field one of USAGE_FIELDS
 * @param {string} nowIso ISO-8601 timestamp for lastUsedAt
 * @returns {Array<object>} new items
 * @throws {TypeError} on an invalid id/field/nowIso (a programmer error, not user input)
 */
export function increment(items, id, field, nowIso) {
  if (typeof id !== 'string' || id === '') throw new TypeError('increment 需要非空 pack id')
  if (!USAGE_FIELDS.includes(field)) throw new TypeError('increment 的 field 必须是 ' + USAGE_FIELDS.join('/') + ' 之一')
  if (typeof nowIso !== 'string' || Number.isNaN(Date.parse(nowIso))) {
    throw new TypeError('increment 需要合法的 ISO 时间字符串')
  }
  const rows = toView(items)
  const row = rows.find((candidate) => candidate.id === id)
  if (row === undefined) {
    const created = { id }
    for (const name of USAGE_FIELDS) created[name] = 0
    created[field] = 1
    created.lastUsedAt = nowIso
    rows.push(created)
    return rows
  }
  row[field] += 1
  row.lastUsedAt = nowIso
  return rows
}

/**
 * Keep at most `limit` rows, dropping the least valuable first.
 *
 * Eviction order (design §5.1: 按 lastUsedAt 淘汰): rows whose id is not in
 * keepIds (packs that no longer exist) go first, then the oldest lastUsedAt
 * (null counts as oldest); ties keep the original order. Survivors come back
 * newest-first so the persisted document stays in display order.
 *
 * @param {unknown} items current document items
 * @param {unknown} keepIds ids of currently stored packs (array/Set/anything else = no preference)
 * @param {number} [limit] positive integer cap, default USAGE_LIMIT
 * @returns {Array<object>} new items (at most limit rows; never mutates the input)
 */
export function prune(items, keepIds, limit = USAGE_LIMIT) {
  const cap = Number.isInteger(limit) && limit > 0 ? limit : USAGE_LIMIT
  const rows = toView(items)
  if (rows.length <= cap) return rows
  const keep = new Set()
  const candidates = keepIds instanceof Set ? keepIds : Array.isArray(keepIds) ? keepIds : []
  for (const id of candidates) {
    if (typeof id === 'string' && id !== '') keep.add(id)
  }
  const rank = (row) => (keep.size === 0 || keep.has(row.id) ? 1 : 0)
  const time = (row) => {
    const parsed = typeof row.lastUsedAt === 'string' ? Date.parse(row.lastUsedAt) : Number.NaN
    return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed
  }
  const sorted = rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => {
      const byRank = rank(right.row) - rank(left.row)
      if (byRank !== 0) return byRank
      const byTime = time(right.row) - time(left.row)
      if (byTime !== 0) return byTime
      return left.index - right.index
    })
  return sorted.slice(0, cap).map((entry) => entry.row)
}
