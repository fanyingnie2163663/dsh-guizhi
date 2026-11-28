import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { schemas } from '../lib/schemas.js'
import { buildPack, exportPack, isPackEmpty, isSafePackId, removeExportedPack, validatePack } from '../lib/packs.js'

/** 测试用临时数据根，套件结束后统一删除。 */
const cleanup = []
after(async () => {
  for (const dir of cleanup) await rm(dir, { recursive: true, force: true })
})

/** 一个新的临时数据根（对应 D16 的 $DSH_HOME/guizhi），packs/ 尚不存在。 */
async function makeHome() {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-packs-'))
  cleanup.push(home)
  return home
}

/**
 * 一个合法 D7 map stage（R-4A：封闭的 stage 形状新增可选 tools/skills）。
 * overrides 用来挂合并来源或非法值；fixture 由 schemas.map.validate 把关。
 */
function stage(overrides = {}) {
  return { id: 'understand', title: '理解需求', capabilities: [], ...overrides }
}

/** 两阶段合法 D7 map：工具/技能有重名，用来验证去重与首现顺序。 */
function makeMap() {
  return {
    scenarios: ['dev'],
    stages: [
      stage({ id: 'understand', tools: ['read', 'grep'], skills: ['brainstorming'] }),
      stage({ id: 'deliver', title: '交付', tools: ['read', 'edit'], skills: ['writing', 'brainstorming'] }),
    ],
  }
}

/** 与契约一致的确定性 id：'pack-' + sha256({title, stageIds}) 前 8 位小写 hex。 */
function expectedId(title, stageIds) {
  return 'pack-' + createHash('sha256').update(JSON.stringify({ title, stageIds })).digest('hex').slice(0, 8)
}

/** packs 目录里的原子写临时残留；目录不存在视为没有。 */
async function tempLeftovers(dir) {
  let names
  try {
    names = await readdir(dir)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  return names.filter((name) => name.endsWith('.tmp'))
}

test('buildPack fixture：合法的 D7 map 通过 schemas.map.validate', () => {
  assert.deepEqual(schemas.map.validate(makeMap()), { ok: true, errors: [] })
})

test('buildPack：合法 D7 map（带 capabilities/evidence 与 tools/skills）能构建包', () => {
  const map = {
    scenarios: ['dev'],
    stages: [
      {
        id: 'understand',
        title: '理解需求',
        capabilities: [
          { id: 'read-code', title: '读代码', status: 'have', evidence: { source: 'scan', tools: ['read'] } },
          { id: 'search-web', title: '查资料', status: 'missing', evidence: { source: 'catalog' } },
        ],
        tools: ['read'],
        skills: ['brainstorming'],
      },
      {
        id: 'deliver',
        title: '交付',
        capabilities: [],
        tools: ['read', 'edit'],
        skills: ['writing'],
      },
    ],
  }
  assert.deepEqual(schemas.map.validate(map), { ok: true, errors: [] })
  const pack = buildPack({ map, stageIds: ['understand', 'deliver'], title: '研发助手包' })
  assert.deepEqual(pack.tools, ['read', 'edit'])
  assert.deepEqual(pack.skills, ['brainstorming', 'writing'])
  assert.deepEqual(pack.rows.map((row) => row.capabilityId), ['read-code', 'search-web'], 'rows 逐能力点成行')
  assert.deepEqual(validatePack(pack), { ok: true, errors: [] })
})

test('buildPack：非法 map 被拒绝，errors 带 schema 原始错误（不再接受未校验 stage 形状）', () => {
  const unknownField = makeMap()
  unknownField.stages[0].order = 1
  assert.throws(
    () => buildPack({ map: unknownField, stageIds: ['understand'], title: 't' }),
    (error) => {
      assert.equal(error.name, 'PackBuildError')
      assert.match(error.message, /地图校验失败/)
      assert.deepEqual(error.errors, schemas.map.validate(unknownField).errors)
      assert.ok(error.errors.some((message) => message.includes('未知字段')))
      return true
    },
  )

  const duplicateId = makeMap()
  duplicateId.stages[1].id = duplicateId.stages[0].id
  assert.throws(
    () => buildPack({ map: duplicateId, stageIds: ['understand'], title: 't' }),
    (error) => {
      assert.equal(error.name, 'PackBuildError')
      assert.ok(error.errors.some((message) => message.includes('重复')), JSON.stringify(error.errors))
      return true
    },
  )

  const badTools = makeMap()
  badTools.stages[0].tools = ['read', 7]
  assert.throws(() => buildPack({ map: badTools, stageIds: ['understand'], title: 't' }), /地图校验失败/)
})

test('buildPack：按 stageIds 顺序合并两阶段的 tools/skills，去重且保持首次出现顺序', () => {
  const pack = buildPack({ map: makeMap(), stageIds: ['understand', 'deliver'], title: '研发助手包' })
  assert.deepEqual(pack.tools, ['read', 'grep', 'edit'])
  assert.deepEqual(pack.skills, ['brainstorming', 'writing'])
  assert.deepEqual(pack.stageIds, ['understand', 'deliver'])
  assert.equal(pack.title, '研发助手包')
  assert.equal(pack.version, 1)
  assert.deepEqual(pack.rows, [], '没有 capability 的阶段不产生 rows')
  assert.deepEqual(pack.items, [])
})

test('buildPack：stageIds 决定合并顺序，与 map.stages 的排列无关', () => {
  const pack = buildPack({ map: makeMap(), stageIds: ['deliver', 'understand'], title: 't' })
  assert.deepEqual(pack.tools, ['read', 'edit', 'grep'])
  assert.deepEqual(pack.skills, ['writing', 'brainstorming'])
  assert.deepEqual(pack.stageIds, ['deliver', 'understand'])
})

test('buildPack：requirements 默认值正确；空 stageIds 也不虚构内容', () => {
  const pack = buildPack({ map: makeMap(), stageIds: [], title: 't' })
  assert.deepEqual(pack.requirements, { appliesAt: 'new-session', ownSession: false })
  assert.deepEqual(pack.tools, [])
  assert.deepEqual(pack.skills, [])
  assert.deepEqual(pack.rows, [], '未选中任何阶段时不产生 rows')
  assert.deepEqual(pack.items, [])
})

test('buildPack：id = pack- + sha256({title, stageIds}) 前 8 位小写 hex，同输入稳定', () => {
  const map = makeMap()
  const one = buildPack({ map, stageIds: ['understand', 'deliver'], title: '研发助手包' })
  const two = buildPack({ map, stageIds: ['understand', 'deliver'], title: '研发助手包' })
  assert.equal(one.id, expectedId('研发助手包', ['understand', 'deliver']))
  assert.match(one.id, /^pack-[0-9a-f]{8}$/)
  assert.equal(two.id, one.id)
  assert.equal(typeof one.createdAt, 'string')
  assert.equal(Number.isNaN(Date.parse(one.createdAt)), false)
})

test('buildPack：title 或 stageIds 不同则 id 不同（便于对账/回滚）', () => {
  const map = makeMap()
  const base = buildPack({ map, stageIds: ['understand', 'deliver'], title: '研发助手包' })
  const otherTitle = buildPack({ map, stageIds: ['understand', 'deliver'], title: '内容助手包' })
  const otherOrder = buildPack({ map, stageIds: ['deliver', 'understand'], title: '研发助手包' })
  assert.notEqual(otherTitle.id, base.id)
  assert.notEqual(otherOrder.id, base.id)
})

test('buildPack：stageIds 引用不存在的阶段时抛错，错误信息可读', () => {
  assert.throws(
    () => buildPack({ map: makeMap(), stageIds: ['understand', 'ghost'], title: 't' }),
    (error) => {
      assert.match(error.message, /ghost/)
      assert.match(error.message, /不存在/)
      return true
    },
  )
})

test('buildPack：非法输入抛可读错误，不静默补默认值', () => {
  const cases = [
    { map: null, stageIds: [], title: 't' },
    { map: {}, stageIds: [], title: 't' },
    { map: { stages: 'x' }, stageIds: [], title: 't' },
    { map: makeMap(), stageIds: 'understand', title: 't' },
    { map: makeMap(), stageIds: [42], title: 't' },
    { map: makeMap(), stageIds: [], title: 42 },
    { map: { stages: [stage({ id: 'bad', tools: 'read' })] }, stageIds: ['bad'], title: 't' },
    { map: { stages: [stage({ id: 'bad', skills: [null] })] }, stageIds: ['bad'], title: 't' },
  ]
  for (const input of cases) {
    assert.throws(() => buildPack(input), /buildPack/, JSON.stringify(input))
  }
})

test('buildPack：不改写入参', () => {
  const map = makeMap()
  const stageIds = ['understand', 'deliver']
  const mapBefore = JSON.stringify(map)
  const idsBefore = JSON.stringify(stageIds)
  const pack = buildPack({ map, stageIds, title: 't' })
  assert.equal(JSON.stringify(map), mapBefore)
  assert.equal(JSON.stringify(stageIds), idsBefore)
  assert.notStrictEqual(pack.stageIds, stageIds)
})

test('buildPack：产物通过 validatePack', () => {
  const pack = buildPack({ map: makeMap(), stageIds: ['understand'], title: 't' })
  assert.deepEqual(validatePack(pack), { ok: true, errors: [] })
})

test('buildPack：stage 未显式声明时，从 capability evidence 派生 tools/skills', () => {
  const map = {
    scenarios: ['dev'],
    stages: [
      {
        id: 'understand',
        title: '理解需求',
        capabilities: [
          {
            id: 'read-code',
            title: '读代码',
            status: 'have',
            evidence: { source: 'scan', tools: ['read', 'grep'], tool: 'glob', skills: ['brainstorming'], skill: 'writing-plans' },
          },
          { id: 'search', title: '查资料', status: 'missing', evidence: { source: 'catalog', tools: ['web_search'], skill: 'research' } },
        ],
      },
      {
        id: 'deliver',
        title: '交付',
        capabilities: [
          {
            id: 'ship',
            title: '交付能力',
            status: 'have',
            evidence: { source: 'scan', tool: 'edit', skills: ['writing-plans', 'commit'], skill: 'tdd' },
          },
        ],
      },
    ],
  }
  const pack = buildPack({ map, stageIds: ['understand', 'deliver'], title: '证据包' })
  assert.deepEqual(pack.tools, ['read', 'grep', 'glob', 'web_search', 'edit'], 'evidence.tools 数组元素 + evidence.tool 字符串，首现保序')
  assert.deepEqual(pack.skills, ['brainstorming', 'writing-plans', 'research', 'commit', 'tdd'], 'evidence.skills 数组元素 + evidence.skill 字符串')
  assert.deepEqual(validatePack(pack), { ok: true, errors: [] })
})

test('buildPack：stage 显式列表优先，再并入本阶段 evidence 派生名并全局去重', () => {
  const map = {
    scenarios: [],
    stages: [
      {
        id: 'a',
        title: 'A',
        capabilities: [
          {
            id: 'c1',
            title: 'C1',
            status: 'have',
            evidence: { tools: ['grep', 'edit'], tool: 'read', skills: ['writing'], skill: 'brainstorming' },
          },
          { id: 'c2', title: 'C2', status: 'missing', evidence: { tools: ['web_search'], skills: ['writing'] } },
        ],
        tools: ['read', 'grep'],
        skills: ['brainstorming'],
      },
      {
        id: 'b',
        title: 'B',
        capabilities: [{ id: 'c3', title: 'C3', status: 'have', evidence: { tools: ['edit', 'browser'], skills: ['tdd'] } }],
        tools: ['edit'],
      },
    ],
  }
  const pack = buildPack({ map, stageIds: ['a', 'b'], title: 't' })
  // 阶段显式 read,grep → 该阶段能力点派生 edit → 下一能力点 web_search → 阶段 b 显式/派生均重复后新增 browser
  assert.deepEqual(pack.tools, ['read', 'grep', 'edit', 'web_search', 'browser'])
  assert.deepEqual(pack.skills, ['brainstorming', 'writing', 'tdd'])
})

test('buildPack：畸形 evidence 被忽略（非数组字段、非字符串字段与元素），不抛错', () => {
  const map = {
    scenarios: [],
    stages: [
      {
        id: 's',
        title: 'S',
        capabilities: [
          { id: 'c1', title: 'C1', status: 'have', evidence: { source: 'scan', tools: 'read', tool: 7, skills: {}, skill: null } },
          {
            id: 'c2',
            title: 'C2',
            status: 'have',
            evidence: { source: 'scan', tools: ['ok', 42, null, '', ['nested']], tool: 'single', skills: ['s1', false], skill: 's2' },
          },
          { id: 'c3', title: 'C3', status: 'have', evidence: { source: 'catalog' } },
          { id: 'c4', title: 'C4', status: 'have', evidence: { tools: [undefined] } },
        ],
      },
    ],
  }
  const pack = buildPack({ map, stageIds: ['s'], title: 't' })
  assert.deepEqual(pack.tools, ['ok', '', 'single'], '只接受字符串元素与字符串字段')
  assert.deepEqual(pack.skills, ['s1', 's2'])
  assert.deepEqual(
    pack.rows.map((row) => ({ id: row.capabilityId, tools: row.tools, skills: row.skills })),
    [
      { id: 'c1', tools: [], skills: [] },
      { id: 'c2', tools: ['ok', '', 'single'], skills: ['s1', 's2'] },
      { id: 'c3', tools: [], skills: [] },
      { id: 'c4', tools: [], skills: [] },
    ],
    'rows 内同样忽略畸形值',
  )
})

test('buildPack：rows 每个选中阶段每个 capability 一行，顺序为 stageIds 顺序 × 能力点顺序', () => {
  const map = {
    scenarios: [],
    stages: [
      {
        id: 'understand',
        title: '理解需求',
        capabilities: [
          {
            id: 'read-code',
            title: '读代码',
            status: 'have',
            evidence: { tools: ['read', 'read'], tool: 'grep', skills: ['brainstorming'], skill: 'writing' },
          },
          { id: 'search', title: '查资料', status: 'missing', evidence: { source: 'catalog' } },
        ],
      },
      {
        id: 'deliver',
        title: '交付',
        capabilities: [{ id: 'ship', title: '交付能力', status: 'redundant', evidence: { tool: 'edit' } }],
      },
      { id: 'idle', title: '空闲', capabilities: [] },
    ],
  }
  const pack = buildPack({ map, stageIds: ['understand', 'idle', 'deliver'], title: 't' })
  assert.deepEqual(pack.rows, [
    {
      stageId: 'understand',
      stageTitle: '理解需求',
      capabilityId: 'read-code',
      capabilityTitle: '读代码',
      status: 'have',
      tools: ['read', 'grep'],
      skills: ['brainstorming', 'writing'],
    },
    {
      stageId: 'understand',
      stageTitle: '理解需求',
      capabilityId: 'search',
      capabilityTitle: '查资料',
      status: 'missing',
      tools: [],
      skills: [],
    },
    {
      stageId: 'deliver',
      stageTitle: '交付',
      capabilityId: 'ship',
      capabilityTitle: '交付能力',
      status: 'redundant',
      tools: ['edit'],
      skills: [],
    },
  ])
  assert.equal(
    pack.rows.some((row) => row.stageId === 'idle'),
    false,
    '没有能力点的阶段不产生 rows',
  )
  assert.deepEqual(validatePack(pack), { ok: true, errors: [] }, 'rows 形状必须被 D7 pack schema 接受')
})

test('buildPack：证据为空的地图仍生成合法空包——tools/skills 为空、rows 逐能力点成行', () => {
  const map = {
    scenarios: [],
    stages: [
      {
        id: 's',
        title: 'S',
        capabilities: [
          { id: 'c1', title: 'C1', status: 'missing', evidence: { source: 'catalog' } },
          { id: 'c2', title: 'C2', status: 'have', evidence: { source: 'scan', tools: [], skills: [] } },
        ],
      },
    ],
  }
  const pack = buildPack({ map, stageIds: ['s'], title: '空包' })
  assert.deepEqual(validatePack(pack), { ok: true, errors: [] })
  assert.deepEqual(pack.tools, [])
  assert.deepEqual(pack.skills, [])
  assert.deepEqual(pack.items, [], 'items 仍恒空')
  assert.deepEqual(pack.rows.map((row) => row.capabilityId), ['c1', 'c2'])
  assert.deepEqual(pack.rows.map((row) => row.tools), [[], []])
  assert.deepEqual(pack.rows.map((row) => row.skills), [[], []])
})

test('isPackEmpty：tools 与 skills 都为空才为 true；非 pack 输入按空处理不抛错', () => {
  const map = {
    scenarios: [],
    stages: [
      {
        id: 's',
        title: 'S',
        capabilities: [{ id: 'c1', title: 'C1', status: 'missing', evidence: { source: 'catalog' } }],
      },
    ],
  }
  const empty = buildPack({ map, stageIds: ['s'], title: 't' })
  assert.equal(isPackEmpty(empty), true)
  assert.equal(isPackEmpty({ ...empty, tools: ['read'] }), false, '有工具则非空')
  assert.equal(isPackEmpty({ ...empty, skills: ['brainstorming'] }), false, '有技能则非空')
  for (const value of [null, undefined, {}, { tools: 'read', skills: [] }, []]) {
    assert.equal(isPackEmpty(value), true, '防御性：非 pack 形状按空处理，不抛错')
  }
})

test('validatePack：直接复用 schemas.pack.validate（同一函数，不另写形状判断）', () => {
  assert.equal(validatePack, schemas.pack.validate)
  for (const value of [null, undefined, 'pack', 42, []]) {
    const result = validatePack(value)
    assert.equal(result.ok, false, '非对象输入应判失败而不是抛错')
    assert.ok(result.errors.length > 0)
  }
})

test('exportPack：写到 <home>/packs/<id>.json，读回 JSON 等于原对象且单文件 < 1MB', async () => {
  const home = await makeHome()
  const pack = buildPack({ map: makeMap(), stageIds: ['understand', 'deliver'], title: '研发助手包' })
  const result = await exportPack({ home, pack })
  assert.deepEqual(result, { path: join(home, 'packs', pack.id + '.json') })
  const parsed = JSON.parse(await readFile(result.path, 'utf8'))
  assert.deepEqual(parsed, pack)
  assert.deepEqual(validatePack(parsed), { ok: true, errors: [] })
  const info = await stat(result.path)
  assert.ok(info.size > 0)
  assert.ok(info.size < 1024 * 1024, '单文件必须 < 1MB：' + info.size)
  assert.deepEqual(await tempLeftovers(join(home, 'packs')), [])
})

test('exportPack：导出目录不存在时创建（home 本身也可以不存在）', async () => {
  const root = await makeHome()
  const home = join(root, 'guizhi')
  const pack = buildPack({ map: makeMap(), stageIds: ['understand'], title: 't' })
  const { path } = await exportPack({ home, pack })
  assert.equal(path, join(home, 'packs', pack.id + '.json'))
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), pack)
})

test('exportPack：同 id 二次导出原子覆盖，无 .tmp 残留', async () => {
  const home = await makeHome()
  const map = makeMap()
  const first = buildPack({ map, stageIds: ['understand'], title: 't' })
  const second = buildPack({ map, stageIds: ['understand'], title: 't' })
  assert.equal(second.id, first.id)
  await exportPack({ home, pack: first })
  const { path } = await exportPack({ home, pack: second })
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), second)
  assert.deepEqual(await tempLeftovers(join(home, 'packs')), [])
})

test('exportPack：不合法 pack 被拒绝，且不落盘', async () => {
  const home = await makeHome()
  const pack = buildPack({ map: makeMap(), stageIds: ['understand'], title: 't' })
  const withoutRows = { ...pack }
  delete withoutRows.rows
  const invalid = [
    null,
    { ...pack, version: 2 },
    { ...pack, requirements: { appliesAt: 'new-session', ownSession: true } },
    withoutRows,
    { ...pack, extra: true },
  ]
  for (const candidate of invalid) {
    await assert.rejects(exportPack({ home, pack: candidate }), /能力包校验失败/, JSON.stringify(candidate))
  }
  const entries = await readdir(join(home, 'packs')).catch(() => [])
  assert.deepEqual(entries, [])
})

test('exportPack：home 非法时拒绝', async () => {
  const pack = buildPack({ map: makeMap(), stageIds: ['understand'], title: 't' })
  for (const home of ['', '   ', null, undefined, 42]) {
    await assert.rejects(exportPack({ home, pack }), /home/, String(home))
  }
})

test('exportPack：超过单文件 1MB 上限的包被拒绝，不留残文件', async () => {
  const home = await makeHome()
  const tools = Array.from({ length: 40000 }, (_, index) => 'tool-' + index + '-' + 'x'.repeat(20))
  const pack = buildPack({ map: { scenarios: [], stages: [stage({ id: 'big', tools })] }, stageIds: ['big'], title: 't' })
  assert.equal(validatePack(pack).ok, true, '夹具包本身必须合法')
  await assert.rejects(exportPack({ home, pack }), /1MB|上限/)
  const entries = await readdir(join(home, 'packs')).catch(() => [])
  assert.deepEqual(entries, [])
})

test('exportPack：id 不能作为路径逃出 packs 目录（拒绝路径穿越）', async () => {
  const home = await makeHome()
  const pack = { ...buildPack({ map: makeMap(), stageIds: [], title: 't' }), id: '../escape' }
  assert.equal(validatePack(pack).ok, true, 'schemas.pack 对 id 只要求字符串，文件名边界由 exportPack 把守')
  await assert.rejects(exportPack({ home, pack }), /id/)
})
test('isSafePackId：id 必须能作为 packs/ 下的单文件名（非空、非 . / ..、不含 / 与反斜杠与 NUL）', () => {
  for (const id of ['pack-abcd1234', 'a', 'x.y', '-', '..a', 'a b', 'A_B']) {
    assert.equal(isSafePackId(id), true, JSON.stringify(id))
  }
  for (const id of ['', '.', '..', 'a/b', 'a' + String.fromCharCode(92) + 'b', 'a' + String.fromCharCode(0) + 'b', '/', 42, null, undefined, {}, []]) {
    assert.equal(isSafePackId(id), false, JSON.stringify(id))
  }
})

test('exportPack 与 apply 复用同一 id 边界：. 与 .. 也被拒绝（不落盘）', async () => {
  const home = await makeHome()
  for (const id of ['.', '..', '']) {
    const pack = { ...buildPack({ map: makeMap(), stageIds: [], title: 't' }), id }
    assert.equal(validatePack(pack).ok, true, id + '：schemas.pack 只要求字符串 id')
    await assert.rejects(exportPack({ home, pack }), /id/, id)
  }
  const entries = await readdir(join(home, 'packs')).catch(() => [])
  assert.deepEqual(entries, [])
})

/* ---------------------------------------------------------------------------
 * T13（2026-11-29）：buildPack 可选 capabilityIds 分项裁剪 + removeExportedPack
 * ------------------------------------------------------------------------- */

/** A D7 map whose two stages each expose two capability ids (T13 filtering). */
function mapWithCapabilities() {
  return {
    scenarios: ['dev'],
    stages: [
      {
        id: 'understand',
        title: '理解需求',
        capabilities: [
          { id: 'read-code', title: '读代码', status: 'have', evidence: { source: 'scan', tools: ['read', 'grep'], skills: ['brainstorming'] } },
          { id: 'analyze', title: '分析', status: 'have', evidence: { source: 'skill', skills: ['analysis-skill'] } },
        ],
        tools: ['stage-tool-u'],
        skills: ['stage-skill-u'],
      },
      {
        id: 'deliver',
        title: '交付',
        capabilities: [
          { id: 'write-doc', title: '写文档', status: 'missing', evidence: { source: 'scan', tools: ['write'] } },
          { id: 'review', title: '复核', status: 'have', evidence: { source: 'skill', skills: ['review-skill'] } },
        ],
        tools: ['stage-tool-d'],
        skills: ['stage-skill-d'],
      },
    ],
  }
}

test('buildPack（T13）：capabilityIds 子集只保留选中能力点；部分选择的阶段不并入 stage 级 tools/skills', () => {
  const map = mapWithCapabilities()
  assert.deepEqual(schemas.map.validate(map), { ok: true, errors: [] })
  const pack = buildPack({ map, stageIds: ['understand', 'deliver'], title: '分项包', capabilityIds: ['read-code', 'review'] })
  assert.deepEqual(validatePack(pack), { ok: true, errors: [] })
  assert.deepEqual(pack.rows.map((row) => row.capabilityId), ['read-code', 'review'], 'rows 只含选中能力点，保持阶段/能力点顺序')
  // 行内 just that capability's evidence names, de-duplicated.
  assert.deepEqual(pack.rows[0].tools, ['read', 'grep'])
  assert.deepEqual(pack.rows[0].skills, ['brainstorming'])
  assert.deepEqual(pack.rows[1].skills, ['review-skill'])
  // Both stages are partially selected (1 of 2), so their stage-level declarations stay out.
  assert.deepEqual(pack.tools, ['read', 'grep'], '部分选择的阶段不并入 stage.tools')
  assert.deepEqual(pack.skills, ['brainstorming', 'review-skill'], '部分选择的阶段不并入 stage.skills')
  assert.equal(pack.tools.includes('stage-tool-u'), false)
  assert.equal(pack.tools.includes('stage-tool-d'), false)
  assert.deepEqual(pack.stageIds, ['understand', 'deliver'], '每个阶段都还有选中的能力点，阶段都保留')
})

test('buildPack（T13）：未选中的阶段从有效 stageIds 丢弃，id 由有效 stageIds 决定', () => {
  const pack = buildPack({ map: mapWithCapabilities(), stageIds: ['understand', 'deliver'], title: '只理解', capabilityIds: ['analyze'] })
  assert.deepEqual(pack.stageIds, ['understand'], '没有选中能力点的阶段必须丢弃')
  assert.deepEqual(pack.rows.map((row) => row.capabilityId), ['analyze'])
  assert.deepEqual(pack.tools, [], 'analyze 没有 evidence 工具，且阶段只是部分选择')
  assert.deepEqual(pack.skills, ['analysis-skill'])
  assert.equal(pack.id, expectedId('只理解', ['understand']), 'id 用过滤后的有效 stageIds')
})

test('buildPack（T13）：整阶段全选才保留 stage 级 tools/skills', () => {
  const pack = buildPack({
    map: mapWithCapabilities(),
    stageIds: ['understand', 'deliver'],
    title: '整阶段',
    capabilityIds: ['read-code', 'analyze'],
  })
  assert.deepEqual(pack.stageIds, ['understand'], '整阶段 understand 保留，deliver 丢弃')
  assert.deepEqual(pack.tools, ['stage-tool-u', 'read', 'grep'], '整阶段全选：stage.tools 在前，能力点 evidence 在后')
  assert.deepEqual(pack.skills, ['stage-skill-u', 'brainstorming', 'analysis-skill'])
  assert.deepEqual(pack.rows.map((row) => row.capabilityId), ['read-code', 'analyze'])
})

test('buildPack（T13）：capabilityIds 全量列举与省略 capabilityIds 的行为一致（旧行为不变）', () => {
  const map = mapWithCapabilities()
  const legacy = buildPack({ map, stageIds: ['understand', 'deliver'], title: 't' })
  const explicitAll = buildPack({
    map,
    stageIds: ['understand', 'deliver'],
    title: 't',
    capabilityIds: ['read-code', 'analyze', 'write-doc', 'review'],
  })
  const strip = (pack) => ({ ...pack, createdAt: '' })
  assert.deepEqual(strip(explicitAll), strip(legacy), '全选等价于省略：rows/tools/skills/stageIds/id 全部一致')
  assert.deepEqual(legacy.rows.map((row) => row.capabilityId), ['read-code', 'analyze', 'write-doc', 'review'])
  assert.deepEqual(legacy.tools, ['stage-tool-u', 'read', 'grep', 'stage-tool-d', 'write'])
})

test('buildPack（T13 修复）：零能力点阶段在全选 capabilityIds 下与省略一致（保留阶段级工具 / 技能与 id）', () => {
  const map = {
    scenarios: ['dev'],
    stages: [
      stage({
        id: 'understand',
        title: '理解',
        tools: ['read'],
        skills: ['brainstorming'],
        capabilities: [{ id: 'read-code', title: '读代码', status: 'have', evidence: { source: 'scan', tools: ['read', 'grep'] } }],
      }),
      stage({ id: 'deliver', title: '交付', tools: ['edit', 'write'], skills: ['writing'] }),
    ],
  }
  assert.deepEqual(schemas.map.validate(map), { ok: true, errors: [] })
  const legacy = buildPack({ map, stageIds: ['understand', 'deliver'], title: '零能力点' })
  const explicitAll = buildPack({ map, stageIds: ['understand', 'deliver'], title: '零能力点', capabilityIds: ['read-code'] })
  const strip = (pack) => ({ ...pack, createdAt: '' })
  assert.deepEqual(strip(explicitAll), strip(legacy), '全选等价于省略：零能力点阶段不能被丢')
  assert.deepEqual(explicitAll.stageIds, ['understand', 'deliver'], '零能力点阶段保留在 stageIds')
  assert.deepEqual(explicitAll.tools, ['read', 'grep', 'edit', 'write'], '阶段级工具与能力点 evidence 都保留')
  assert.deepEqual(explicitAll.skills, ['brainstorming', 'writing'])
  assert.deepEqual(explicitAll.rows.map((row) => row.capabilityId), ['read-code'])
})

test('buildPack（T13）：capabilityIds 引用未知能力点 / 未选阶段的能力点 → PackBuildError 带可用 id', () => {
  for (const capabilityIds of [['nope'], ['review']]) {
    assert.throws(
      () => buildPack({ map: mapWithCapabilities(), stageIds: ['understand'], title: 't', capabilityIds }),
      (error) => {
        assert.equal(error.name, 'PackBuildError')
        assert.match(error.message, /不存在于所选阶段中/)
        assert.match(error.message, /read-code/, '错误信息必须列出所选阶段可用的能力点 id')
        return true
      },
      JSON.stringify(capabilityIds),
    )
  }
})

test('buildPack（T13）：capabilityIds 为空数组 / 非数组 / 非法项都拒绝（不静默退化）', () => {
  const map = mapWithCapabilities()
  assert.throws(() => buildPack({ map, stageIds: ['understand'], title: 't', capabilityIds: [] }), /空数组/)
  assert.throws(() => buildPack({ map, stageIds: ['understand'], title: 't', capabilityIds: 'read-code' }), /字符串数组/)
  for (const bad of [[42], [''], ['   '], [null], [{}]]) {
    assert.throws(
      () => buildPack({ map, stageIds: ['understand'], title: 't', capabilityIds: bad }),
      /非空字符串/,
      JSON.stringify(bad),
    )
  }
})

test('buildPack（T13）：重复 capabilityIds 不产生重复 rows', () => {
  const pack = buildPack({
    map: mapWithCapabilities(),
    stageIds: ['understand'],
    title: 't',
    capabilityIds: ['read-code', 'read-code', 'analyze'],
  })
  assert.deepEqual(pack.rows.map((row) => row.capabilityId), ['read-code', 'analyze'])
})

test('removeExportedPack：已导出的 packs/<packId>.json 被删除，返回 removed:true 与绝对路径', async () => {
  const home = await makeHome()
  const pack = buildPack({ map: makeMap(), stageIds: ['understand'], title: '删除包' })
  const exported = await exportPack({ home, pack })
  assert.equal(exported.path, join(home, 'packs', pack.id + '.json'))
  assert.equal((await stat(exported.path)).isFile(), true)
  const removed = await removeExportedPack({ home, packId: pack.id })
  assert.deepEqual(removed, { removed: true, path: exported.path })
  await assert.rejects(stat(exported.path), { code: 'ENOENT' })
  const again = await removeExportedPack({ home, packId: pack.id })
  assert.deepEqual(again, { removed: false, path: exported.path }, '文件已不存在时视为正常 no-op')
})

test('removeExportedPack：文件 / packs 目录不存在时 removed:false 且不抛错', async () => {
  const home = await makeHome()
  const pack = buildPack({ map: makeMap(), stageIds: [], title: 't' })
  const removed = await removeExportedPack({ home, packId: pack.id })
  assert.equal(removed.removed, false)
  assert.equal(removed.path, join(home, 'packs', pack.id + '.json'))
})

test('removeExportedPack：home 非法 / packId 不安全都拒绝', async () => {
  for (const home of ['', '   ', null, undefined, 42]) {
    await assert.rejects(removeExportedPack({ home, packId: 'pack-abcd1234' }), /home/, String(home))
  }
  const home = await makeHome()
  for (const packId of ['../escape', 'a/b', '.', '..', '']) {
    await assert.rejects(removeExportedPack({ home, packId }), /id|文件名/, JSON.stringify(packId))
  }
  assert.deepEqual(await tempLeftovers(join(home, 'packs')), [])
})

test('removeExportedPack：只删目标 JSON，其他包文件与已安装技能文件保留', async () => {
  const home = await makeHome()
  const packA = buildPack({ map: makeMap(), stageIds: ['understand'], title: '包A' })
  const packB = buildPack({ map: makeMap(), stageIds: ['deliver'], title: '包B' })
  const exportedA = await exportPack({ home, pack: packA })
  const exportedB = await exportPack({ home, pack: packB })
  const packIdA = Array.isArray(packA.id) ? '' : packA.id
  const skillPath = join(home, 'skills', 'stow-' + packIdA, 'SKILL.md')
  await mkdir(join(home, 'skills', 'stow-' + packIdA), { recursive: true })
  await writeFile(skillPath, '# kept\n', 'utf8')
  const removed = await removeExportedPack({ home, packId: packIdA })
  assert.equal(removed.removed, true)
  await assert.rejects(stat(exportedA.path), { code: 'ENOENT' })
  assert.equal((await stat(exportedB.path)).isFile(), true, '其他已导出包不受影响')
  assert.equal(await readFile(skillPath, 'utf8'), '# kept\n', '已安装技能文件不删除（回滚是撤销方式）')
})
