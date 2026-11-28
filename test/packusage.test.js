import test from 'node:test'
import assert from 'node:assert/strict'
import { USAGE_FIELDS, USAGE_LIMIT, increment, prune, toView } from '../lib/packusage.js'

/**
 * 2026-11-28 design §5.1/§5.2: lib/packusage.js is the pure counter layer over
 * the 'packUsage' state document. These tests pin the three rules the panel
 * depends on:
 * - a row only exists after an explicit event (never an invented 0),
 * - a damaged counter degrades to 0 for display but is never written back,
 * - eviction drops packs that no longer exist first, then the oldest lastUsedAt.
 */

const ISO = '2026-11-28T11:13:20.514Z'
const EARLY = '2026-11-27T00:00:00.000Z'
const LATE = '2026-11-28T12:00:00.000Z'

/** One clean usage row for the given id/time. @param {string} id @param {string | null} [lastUsedAt] */
function row(id, lastUsedAt = ISO) {
  return { id, built: 1, previewed: 2, applied: 3, drafted: 4, dispatched: 5, lastUsedAt }
}

/** Assert an input object was not mutated by a pure helper. */
function assertUnchanged(value, before) {
  assert.deepEqual(value, before)
}

test('常量：五个计数事件与设计顺序一致，上限 100 且冻结', () => {
  assert.deepEqual(USAGE_FIELDS, ['built', 'previewed', 'applied', 'drafted', 'dispatched'])
  assert.equal(USAGE_LIMIT, 100)
  assert.ok(Object.isFrozen(USAGE_FIELDS))
})

test('toView：合法行原样清洗保留，输入不被修改', () => {
  const items = [row('pack-a'), { ...row('pack-b'), lastUsedAt: null }]
  const before = JSON.parse(JSON.stringify(items))
  assert.deepEqual(toView(items), [
    row('pack-a'),
    { ...row('pack-b'), lastUsedAt: null },
  ])
  assertUnchanged(items, before)
})

test('toView：非数组输入返回空数组（坏文档不能抛错）', () => {
  for (const value of [null, undefined, 'items', 42, {}, true]) {
    assert.deepEqual(toView(value), [], JSON.stringify(value))
  }
})

test('toView：跳过不可用行、空 id、非字符串 id，重复 id 保留第一条', () => {
  const items = [
    null,
    'pack',
    42,
    [],
    {},
    { id: '' },
    { id: 7 },
    { id: 'pack-a', built: 1 },
    { id: 'pack-a', built: 99 },
    { id: 'pack-b', built: 2 },
  ]
  assert.deepEqual(
    toView(items).map((entry) => [entry.id, entry.built]),
    [
      ['pack-a', 1],
      ['pack-b', 2],
    ],
  )
})

test('toView：非法计数降级为 0（负数 / 小数 / 字符串 / null / NaN）', () => {
  const view = toView([
    { id: 'pack-x', built: -1, previewed: 1.5, applied: '3', drafted: null, dispatched: Number.NaN, lastUsedAt: ISO },
  ])
  assert.deepEqual(view, [
    { id: 'pack-x', built: 0, previewed: 0, applied: 0, drafted: 0, dispatched: 0, lastUsedAt: ISO },
  ])
})

test('toView：lastUsedAt 只接受非空字符串；缺失/空串/数字/对象一律 null', () => {
  assert.equal(toView([{ id: 'a' }])[0].lastUsedAt, null)
  assert.equal(toView([{ id: 'a', lastUsedAt: '' }])[0].lastUsedAt, null)
  assert.equal(toView([{ id: 'a', lastUsedAt: 123 }])[0].lastUsedAt, null)
  assert.equal(toView([{ id: 'a', lastUsedAt: {} }])[0].lastUsedAt, null)
  assert.equal(toView([{ id: 'a', lastUsedAt: null }])[0].lastUsedAt, null)
  assert.equal(toView([{ id: 'a', lastUsedAt: ISO }])[0].lastUsedAt, ISO)
})

test('increment：真实事件才建行——首次事件只新增一条，其余计数从 0 开始', () => {
  const next = increment([], 'pack-a', 'built', ISO)
  assert.deepEqual(next, [
    { id: 'pack-a', built: 1, previewed: 0, applied: 0, drafted: 0, dispatched: 0, lastUsedAt: ISO },
  ])
  assert.equal(next.length, 1, '未知不写 0：没有事件就没有行')
  for (const field of USAGE_FIELDS) {
    const one = increment([], 'pack-' + field, field, ISO)
    assert.equal(one.length, 1, JSON.stringify(field))
    assert.equal(one[0][field], 1, field)
    for (const other of USAGE_FIELDS.filter((name) => name !== field)) assert.equal(one[0][other], 0, field + '→' + other)
  }
})

test('increment：已有行只 +1 目标计数并更新 lastUsedAt，其它计数与行序不变', () => {
  const items = [row('pack-a', EARLY), row('pack-b', EARLY)]
  const before = JSON.parse(JSON.stringify(items))
  const next = increment(items, 'pack-b', 'applied', LATE)
  assert.deepEqual(next, [
    row('pack-a', EARLY),
    { ...row('pack-b', EARLY), applied: 4, lastUsedAt: LATE },
  ])
  assertUnchanged(items, before)
})

test('increment：损坏行被清洗丢弃，有效行保留后继续计数', () => {
  const items = [null, { id: 'good', built: 2, lastUsedAt: EARLY }, { id: '' }]
  const next = increment(items, 'good', 'previewed', LATE)
  assert.deepEqual(next, [
    { id: 'good', built: 2, previewed: 1, applied: 0, drafted: 0, dispatched: 0, lastUsedAt: LATE },
  ])
})

test('increment：非法 id / field / 时间抛 TypeError（程序员错误），且不产生新数组', () => {
  for (const id of ['', 42, null, undefined]) {
    assert.throws(() => increment([], id, 'built', ISO), TypeError, String(id))
  }
  for (const field of ['unknown', 'built ', '', undefined]) {
    assert.throws(() => increment([], 'pack-a', field, ISO), TypeError, String(field))
  }
  for (const now of ['not-a-date', '', 42, null]) {
    assert.throws(() => increment([], 'pack-a', 'built', now), TypeError, String(now))
  }
})

test('prune：不超过上限时只做清洗，不重排、不删除', () => {
  const items = [row('pack-a', EARLY), row('pack-b', LATE)]
  assert.deepEqual(prune(items, [], 10), [row('pack-a', EARLY), row('pack-b', LATE)])
  assert.deepEqual(prune([], ['pack-a'], 10), [])
})

test('prune：先淘汰不存在于 keepIds 的行（即使它更新），再按 lastUsedAt 最旧淘汰', () => {
  const items = [
    row('pack-new', LATE),
    row('pack-keep-old', EARLY),
    row('pack-mid', '2026-11-28T10:00:00.000Z'),
    row('pack-oldest', '2026-11-26T00:00:00.000Z'),
  ]
  const kept = prune(items, ['pack-keep-old'], 2)
  assert.deepEqual(
    kept.map((entry) => entry.id),
    ['pack-keep-old', 'pack-new'],
    'keepIds 优先保留；剩余名额给 lastUsedAt 最新的一条（keepIds 外的旧行先淘汰）',
  )
})

test('prune：没有 keepIds 时纯按 lastUsedAt 倒序保留最新的 limit 条', () => {
  const items = [
    row('pack-a', '2026-11-26T00:00:00.000Z'),
    row('pack-b', LATE),
    row('pack-c', EARLY),
    row('pack-null', null),
  ]
  const kept = prune(items, [], 2)
  assert.deepEqual(kept.map((entry) => entry.id), ['pack-b', 'pack-c'], 'null lastUsedAt 视为最旧')
  assert.equal(kept[0].id, 'pack-b', '幸存者按最新在前返回（持久化文档即显示顺序）')
})

test('prune：非法 lastUsedAt 字符串视为最旧；keepIds 传 Set 也生效', () => {
  const items = [row('pack-bad', 'not-a-date'), row('pack-ok', EARLY)]
  const kept = prune(items, new Set(['pack-ok']), 1)
  assert.deepEqual(kept.map((entry) => entry.id), ['pack-ok'])
})

test('prune：默认上限 100；非法 limit 回退 100；输入不被修改', () => {
  const many = Array.from({ length: 101 }, (_, index) =>
    row('pack-' + String(index).padStart(3, '0'), new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString()),
  )
  const before = JSON.parse(JSON.stringify(many))
  const kept = prune(many)
  assert.equal(kept.length, 100)
  assert.equal(kept[0].id, 'pack-100', '最新一条在最前')
  assert.equal(kept.some((entry) => entry.id === 'pack-000'), false, '最旧一条被淘汰')
  assert.equal(prune(many, [], -5).length, 100, '非法 limit 回退默认上限')
  assertUnchanged(many, before)
})
