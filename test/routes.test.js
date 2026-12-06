import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ROUTE_PATHS, TOOL_SPECS, createRoutes, registerTools } from '../lib/routes.js'
import { createHttpHandler } from '../lib/http.js'
import { buildPackWorkerPrompt } from '../lib/dispatch.js'
import { withAttribution } from '../lib/attribution.js'
import { createHostAdapter } from '../lib/host.js'
import { buildPack } from '../lib/packs.js'
import { schemas } from '../lib/schemas.js'
import { buildPackSkill } from '../lib/skillpack.js'

/**
 * Route-layer tests (Task 7). They exercise lib/routes.js with fake dependencies
 * only: a fake HostAdapter (counters + injectable warnings), an in-memory store
 * and an injected catalog loader. No DSH host, no real profile, no network and
 * no lib/index.js import (D11: the @deepseek-ai/dsh-tools edge is not loaded by
 * tests).
 */

/** Fixed clock: every scan/usage window in this suite is deterministic. */
const NOW = new Date('2026-11-26T08:00:00.000Z')
const NOW_ISO = NOW.toISOString()
const MS_PER_DAY = 24 * 60 * 60 * 1000

/** Temp data roots removed after the suite. */
const cleanup = []
after(async () => {
  for (const dir of cleanup) await rm(dir, { recursive: true, force: true })
})

/** @param {unknown} value */
function cloneJson(value) {
  if (value === undefined) return undefined
  return JSON.parse(JSON.stringify(value))
}

/** ISO timestamp daysBefore(days) days before the fixed clock. */
function daysBefore(days) {
  return new Date(NOW.getTime() - days * MS_PER_DAY).toISOString()
}

/** A D7-valid scan document used as stored state. */
function sampleScan() {
  return {
    plugins: [{ name: 'dsh-ops', version: '0.5.6', source: 'npm' }],
    tools: [
      { name: 'read', description: 'Read a UTF-8 text file', owners: ['@deepseek-ai/dsh-tool-fs'], used30d: 4, lastUsedAt: NOW_ISO },
      { name: 'grep', description: 'Search file contents', owners: [], used30d: 0, lastUsedAt: null },
    ],
    skills: [{ name: 'brainstorming', source: 'user' }],
    totals: { plugins: 1, tools: 2, skills: 1, unusedTools: 1 },
    warnings: [],
    generatedAt: NOW_ISO,
  }
}

/** A D7-valid map with one have + one missing capability. */
function sampleMap() {
  return {
    scenarios: ['dev'],
    stages: [
      {
        id: 'understand',
        title: '理解需求',
        capabilities: [
          { id: 'read-code', title: '读代码', status: 'have', evidence: { source: 'scan', tools: ['read'] } },
          { id: 'web-search', title: '联网搜索', status: 'missing', evidence: { source: 'catalog' } },
        ],
        tools: ['read'],
        skills: ['brainstorming'],
      },
      { id: 'deliver', title: '交付', capabilities: [] },
    ],
  }
}

/** A D7-valid proposals document (one pack item, one install item). */
function sampleProposals() {
  return {
    items: [
      { id: 'pack-dev', kind: 'pack', title: '研发包', effect: '合并两个阶段', evidence: { source: 'map', refs: ['understand'] } },
      { id: 'install-web', kind: 'install', title: '安装联网插件', effect: '补齐联网能力', evidence: { source: 'catalog', refs: ['dsh-websearch'] } },
    ],
    generatedAt: NOW_ISO,
  }
}

/**
 * In-memory store with the five-method shape createStore provides.
 *
 * `errors` injects read failures, `writeErrors` injects write failures (the
 * attempt is still recorded in `calls`), and `calls` records the order of
 * snapshot/write calls so a test can pin the snapshot-before-write boundary.
 */
function createFakeStore(initial = {}) {
  const docs = new Map()
  for (const [name, value] of Object.entries(initial)) docs.set(name, cloneJson(value))
  const writes = []
  const errors = {}
  const writeErrors = {}
  const snapshots = []
  const calls = []
  let sequence = 0
  const store = {
    docs,
    writes,
    errors,
    writeErrors,
    snapshots,
    calls,
    async read(name) {
      if (typeof errors[name] === 'string') return { value: null, error: errors[name] }
      if (!docs.has(name)) return { value: null, error: null }
      return { value: cloneJson(docs.get(name)), error: null }
    },
    async write(name, value) {
      calls.push({ type: 'write', name })
      if (typeof writeErrors[name] === 'string') throw new Error(writeErrors[name])
      writes.push({ name, value: cloneJson(value) })
      docs.set(name, cloneJson(value))
    },
    async snapshot(tag = 'manual') {
      calls.push({ type: 'snapshot', tag })
      sequence += 1
      const snapshot = { id: 'snap-' + String(sequence).padStart(3, '0'), tag, createdAt: NOW_ISO, files: [] }
      snapshots.push(snapshot)
      return cloneJson(snapshot)
    },
    async restore(id) {
      throw new Error('快照不存在或元数据已损坏：' + String(id))
    },
    async listSnapshots() {
      return cloneJson(snapshots)
    },
  }
  return store
}

/**
 * Fake HostAdapter matching the createHostAdapter contract: async list methods
 * with call counters and a warnings snapshot that a test can grow mid-stream.
 * @param {{ tools?: unknown[], plugins?: unknown[], skills?: unknown[], events?: unknown[], failTools?: string, onSessionEvent?: (index: number) => void }} [options]
 */
function createFakeHost(options = {}) {
  const warnings = []
  const counts = { listTools: 0, listPlugins: 0, listSkills: 0, sessionEvents: 0 }
  /** F5：sessionEvents 收到的 sinceISO 参数（未传时记 null）。 */
  const sessionEventSince = []
  const tools =
    options.tools ??
    [
      { name: 'read', description: 'Read a UTF-8 text file', owner: '@deepseek-ai/dsh-tool-fs' },
      { name: 'grep', description: 'Search file contents', owner: '@deepseek-ai/dsh-tool-fs' },
      { name: 'stow_scan', description: 'Scan this host', owner: '@fanyingnie/dsh-guizhi' },
    ]
  const plugins = options.plugins ?? [{ name: '@fanyingnie/dsh-guizhi', version: '0.3.1', source: 'patch' }]
  const skills = options.skills ?? [{ name: 'brainstorming', source: 'user' }]
  const events =
    options.events ??
    [
      { tool: 'read', at: daysBefore(1), sessionId: 'session-1' },
      { tool: 'read', at: daysBefore(2), sessionId: 'session-2' },
      { tool: 'grep', at: daysBefore(5), sessionId: 'session-1' },
    ]
  const dispatchCalls = []
  const dispatchEvents = options.dispatchEvents ?? []
  const dispatchSupport = options.dispatchSupport ?? { available: true }
  const dispatchSessionId = options.dispatchSessionId ?? 'background-session'
  const dispatchState = { sessionsCreated: 0, prompts: 0 }
  /** S3 tool-face spy: planned allowlists, forgotten ids, create() arguments and report reads. */
  const toolFace = { prepared: [], forgotten: [], createdArgs: [], reportRequests: [] }
  /** A: skills 缓存失效 spy——插件用 node:fs 直写 $DSH_HOME/skills 后必须让宿主缓存失效。 */
  const skillsRefreshCalls = []
  const host = {
    counts,
    dispatchCalls,
    dispatchState,
    toolFace,
    skillsRefreshCalls,
    sessionEventSince,
    get warnings() {
      return warnings.slice()
    },
    pushWarning(message) {
      warnings.push(String(message))
    },
    async listTools() {
      counts.listTools += 1
      if (typeof options.failTools === 'string') throw new Error(options.failTools)
      return cloneJson(tools)
    },
    async listPlugins() {
      counts.listPlugins += 1
      return cloneJson(plugins)
    },
    async listSkills() {
      counts.listSkills += 1
      return cloneJson(skills)
    },
    dispatchSupport: () => cloneJson(dispatchSupport),
    async createDispatchSession(request) {
      toolFace.createdArgs.push(cloneJson(request))
      dispatchState.sessionsCreated += 1
      if (typeof options.createDispatchError === 'string') throw new Error(options.createDispatchError)
      // S3: a host that honours the pre-generated id proves the tool face was
      // attached to the Session that will actually run the worker.
      if (
        options.adoptPlannedSessionId === true &&
        request !== null &&
        typeof request === 'object' &&
        typeof request.sessionId === 'string' &&
        request.sessionId !== ''
      ) {
        return request.sessionId
      }
      return dispatchSessionId
    },
    async promptDispatchSession(request) {
      dispatchState.prompts += 1
      dispatchCalls.push(cloneJson(request))
      if (typeof options.promptDispatchError === 'string') throw new Error(options.promptDispatchError)
      if (options.promptDispatchMissingOnce === true && dispatchState.prompts === 1) {
        throw Object.assign(new Error('session missing'), { code: 'DISPATCH_SESSION_MISSING' })
      }
    },
    async readDispatchEvents() {
      if (options.dispatchReadStatus === 'missing') return { status: 'missing' }
      if (options.dispatchReadStatus === 'unreadable' || typeof options.dispatchReadError === 'string') {
        return { status: 'unreadable', error: options.dispatchReadError ?? 'read failed' }
      }
      return { status: 'events', events: cloneJson(dispatchEvents) }
    },
    sessionEvents(sinceISO) {
      counts.sessionEvents += 1
      sessionEventSince.push(sinceISO === undefined ? null : sinceISO)
      const rows = Array.isArray(events) ? events.slice() : []
      const onEvent = typeof options.onSessionEvent === 'function' ? options.onSessionEvent : null
      return (async function* iterate() {
        for (let index = 0; index < rows.length; index += 1) {
          yield rows[index]
          if (onEvent !== null) onEvent(index + 1)
        }
      })()
    },
  }
  if (options.omitSkillsRefresh !== true) {
    host.refreshSkillsCatalog = () => {
      skillsRefreshCalls.push(true)
      if (typeof options.refreshSkillsError === 'string') throw new Error(options.refreshSkillsError)
      return options.refreshSkillsRejected !== true
    }
  }
  if (options.omitToolFace === true) return host
  host.prepareWorkerToolFace = (sessionId, allowedTools) => {
    toolFace.prepared.push({ sessionId, allowedTools: cloneJson(allowedTools) })
    return options.toolFaceUnavailable !== true
  }
  host.forgetWorkerToolFace = (sessionId) => {
    toolFace.forgotten.push(sessionId)
  }
  if (options.omitToolFaceReport !== true) {
    host.takeWorkerToolFaceReport = (sessionId) => {
      toolFace.reportRequests.push(sessionId)
      if (options.toolFaceReportMissing === true) return null
      return {
        sessionId,
        applied: true,
        allowed: cloneJson(options.toolFaceReportAllowed ?? ['read']),
        skipped: [],
        leaked: [],
        visible: cloneJson(options.toolFaceReportVisible ?? ['read', 'run_code']),
      }
    }
  }
  return host
}

/** deps with a fresh fake store/fake host and a deterministic clock. */
function makeDeps(options = {}) {
  return {
    host: options.host ?? createFakeHost(options.hostOptions ?? {}),
    store: options.store ?? createFakeStore(options.docs ?? {}),
    ...(options.home !== undefined ? { home: options.home } : {}),
    ...(options.skillsHome !== undefined ? { skillsHome: options.skillsHome } : {}),
    now: () => new Date(NOW),
    ...(options.catalog ? { catalog: options.catalog } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  }
}

/** @param {{ path: string, handler: Function }[]} routes */
function routeOf(routes, path) {
  const route = routes.find((candidate) => candidate.path === path)
  assert.ok(route !== undefined, '缺少路由 ' + path)
  return route
}

/** Call one route handler through a fresh createRoutes wiring. */
async function call(deps, path, payload) {
  return routeOf(createRoutes({ deps }), path).handler(payload)
}

/** Assert a response is a failure carrying a readable error. */
function assertFailure(response, status, pattern) {
  assert.equal(response.status, status, '状态码应为 ' + status + '，实际 ' + response.status + '：' + JSON.stringify(response.json))
  assert.equal(typeof response.json?.error, 'string', '失败必须带可读 error')
  assert.ok(response.json.error.length > 0)
  if (pattern !== undefined) assert.match(response.json.error, pattern)
  return response
}

// ---------------------------------------------------------------------------
// Route table
// ---------------------------------------------------------------------------

test('路由表：18 条 root-absolute /api/guizhi 路由，方法与 ROUTE_PATHS 一一对应', () => {
  const routes = createRoutes({ deps: makeDeps() })
  assert.equal(routes.length, 18)
  for (const route of routes) {
    assert.ok(route.method === 'GET' || route.method === 'POST', 'method 只能是 GET/POST')
    assert.equal(typeof route.path, 'string')
    assert.ok(route.path.startsWith('/api/guizhi/'), '路由必须 root-absolute：' + route.path)
    assert.equal(typeof route.handler, 'function')
  }
  assert.deepEqual(routes.map((route) => route.path).sort(), Object.values(ROUTE_PATHS).sort())
  assert.equal(routeOf(routes, ROUTE_PATHS.state).method, 'GET')
  assert.equal(routeOf(routes, ROUTE_PATHS.packs).method, 'GET')
  assert.equal(routeOf(routes, ROUTE_PATHS.pipelineStatus).method, 'GET')
  for (const key of ['settings', 'scan', 'scenarios', 'map', 'pack', 'gaps', 'preview', 'apply', 'rollback', 'draft', 'brief', 'packDelete', 'dispatch', 'pipeline', 'sources']) {
    assert.equal(routeOf(routes, ROUTE_PATHS[key]).method, 'POST', key + ' 必须是 POST')
  }
})

// ---------------------------------------------------------------------------
// GET state
// ---------------------------------------------------------------------------

test('GET state：返回 scan/map/proposals/selections 与 warnings；缺失文档为 null', async () => {
  const store = createFakeStore({
    scan: sampleScan(),
    map: sampleMap(),
    proposals: sampleProposals(),
    selections: { selected: ['dev'], custom: '一句话' },
  })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200)
  assert.deepEqual(Object.keys(response.json).sort(), [
    'advice',
    'dispatch',
    'dispatchSupported',
    'latestPack',
    'map',
    'packs',
    'proposals',
    'scan',
    'selections',
    'settings',
    'sources',
    'warnings',
  ])
  assert.deepEqual(response.json.settings, { delegate: { mode: 'off' } }, '缺省档位是 off（设计 §5.1 读取容错）')
  assert.deepEqual(response.json.packs, { items: [], total: 0 }, '没有清单时摘要为空（total 是截断前总数）')
  assert.equal(response.json.latestPack, null)
  assert.deepEqual(response.json.scan, sampleScan())
  assert.deepEqual(response.json.map, sampleMap())
  assert.deepEqual(response.json.proposals, sampleProposals())
  assert.deepEqual(response.json.selections, { selected: ['dev'], custom: '一句话' })
  assert.deepEqual(response.json.warnings, [])
  assert.deepEqual(response.json.advice, { items: [] }, '没有冗余能力点时 advice 为空')
})

test('GET state：advice 是独立视图（地图 suggestion 优先，冗余能力点自动精简建议）', async () => {
  const map = sampleMap()
  map.stages[1].capabilities = [
    { id: 'web-design', title: '网页视觉', status: 'redundant', evidence: { source: 'skill', skills: ['web-artifact-designer', 'frontend-design'] }, suggestion: '保留 frontend-design。' },
    { id: 'notes', title: '笔记', status: 'redundant', evidence: { source: 'skill', skills: ['note-skill-a', 'note-skill-b'] } },
    { id: 'read-code', title: '读代码', status: 'have', evidence: { source: 'scan', tools: ['read'] } },
  ]
  const store = createFakeStore({ scan: sampleScan(), map })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200)
  assert.deepEqual(response.json.map, map, 'advice 是视图，不得写回地图')
  const items = response.json.advice.items
  assert.equal(items.length, 2, '只有冗余能力点缺省时才自动生成；have 不生成')
  const byId = new Map(items.map((item) => [item.capabilityId, item]))
  assert.equal(byId.get('web-design').source, 'map')
  assert.equal(byId.get('web-design').text, '保留 frontend-design。')
  assert.equal(byId.get('notes').source, 'derived')
  assert.equal(byId.get('notes').title, '精简建议')
  assert.match(byId.get('notes').text, /note-skill-a、note-skill-b/)
  assert.match(byId.get('notes').hint, /不会自动/)
  assert.deepEqual(store.writes, [], 'GET state 不写任何状态')
})

test('GET state：缺失的状态文档返回 null（首次使用不是错误）', async () => {
  const response = await call(makeDeps(), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.scan, null)
  assert.equal(response.json.map, null)
  assert.equal(response.json.proposals, null)
  assert.equal(response.json.selections, null)
})

test('GET state：坏文档的 error 透传进 warnings，handler 不抛错', async () => {
  const store = createFakeStore()
  store.errors.scan = '状态 "scan" 的 JSON 已损坏：Unexpected token'
  const response = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.scan, null)
  assert.equal(response.json.warnings.length, 1)
  assert.match(response.json.warnings[0], /scan/)
  assert.match(response.json.warnings[0], /损坏/)
})

test('GET state：store.read 自己抛错也不冒泡，每个文档一条 warning', async () => {
  const store = createFakeStore()
  store.read = async () => {
    throw new Error('disk boom')
  }
  const response = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.scan, null)
  assert.equal(response.json.map, null)
  assert.equal(response.json.proposals, null)
  assert.equal(response.json.selections, null)
  assert.equal(response.json.warnings.length, 8, 'scan/map/proposals/selections/sources + settings/packs/dispatch 各一条')
  for (const message of response.json.warnings) assert.match(message, /disk boom/)
})

// ---------------------------------------------------------------------------
// POST scan
// ---------------------------------------------------------------------------

test('POST scan：只调用一次 scanFacts（fake host 计数）并把合法 scan 写入 store', async () => {
  const host = createFakeHost()
  const store = createFakeStore()
  const response = await call(makeDeps({ host, store }), ROUTE_PATHS.scan, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(host.counts.listTools, 1, 'scan 路由必须只调用一次 scanFacts')
  assert.equal(host.counts.listPlugins, 1)
  assert.equal(host.counts.listSkills, 1)
  assert.equal(host.counts.sessionEvents, 1)
  assert.deepEqual(host.sessionEventSince, [daysBefore(30)], 'F5：scan 必须把 30 天窗口下推给 sessionEvents')
  assert.deepEqual(schemas.scan.validate(response.json), { ok: true, errors: [] })
  const written = store.writes.filter((write) => write.name === 'scan')
  assert.equal(written.length, 1, '扫描结果必须写一次 store(scan)')
  assert.deepEqual(written[0].value, response.json)
})

test('POST scan：用量来自注入的会话事件，generatedAt 使用注入的 now', async () => {
  const response = await call(makeDeps(), ROUTE_PATHS.scan, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.generatedAt, NOW_ISO)
  const read = response.json.tools.find((tool) => tool.name === 'read')
  const grep = response.json.tools.find((tool) => tool.name === 'grep')
  assert.equal(read.used30d, 2)
  assert.equal(read.lastUsedAt, daysBefore(1))
  assert.equal(grep.used30d, 1)
  assert.equal(response.json.totals.unusedTools, 1, '只有 stow_scan 是已知 0 次')
})

test('POST scan（S1）：summarizeUsage 期间新增 warning → 用量强制 unknown，used30d 全 null 且原因进 warnings', async () => {
  const host = createFakeHost({
    onSessionEvent(index) {
      if (index === 1) host.pushWarning('sessionQuery.readSession(session-9) 失败：boom')
    },
  })
  const store = createFakeStore()
  const response = await call(makeDeps({ host, store }), ROUTE_PATHS.scan, {})
  assert.equal(response.status, 200)
  assert.ok(response.json.tools.length > 0)
  for (const tool of response.json.tools) assert.equal(tool.used30d, null, '部分缺失不能当成已知 0：' + tool.name)
  assert.equal(response.json.totals.unusedTools, 0, '未知用量不能计入近30天未用')
  assert.ok(response.json.warnings.some((message) => message.includes('会话用量未知')), JSON.stringify(response.json.warnings))
  assert.ok(response.json.warnings.some((message) => message.includes('session-9')), '原因必须并入 scan.warnings')
  assert.equal(store.writes.filter((write) => write.name === 'scan').length, 1)
})

test('POST scan（S1 收窄）：非会话类新增 warning 不把用量改成 unknown', async () => {
  const host = createFakeHost({
    onSessionEvent(index) {
      if (index === 1) host.pushWarning('attribution 扫描较慢：仅提示，与用量读取无关')
    },
  })
  const response = await call(makeDeps({ host }), ROUTE_PATHS.scan, {})
  assert.equal(response.status, 200)
  const read = response.json.tools.find((tool) => tool.name === 'read')
  assert.equal(read.used30d, 2, '非会话类 warning 不应否定已知用量')
  assert.ok(!response.json.warnings.some((message) => message.includes('会话用量未知')), '非会话类 warning 不触发 S1 降级')
  assert.ok(response.json.warnings.some((message) => message.includes('attribution')), '告警仍要透传')
})

test('POST scan：scan.warnings 去重且保序（宿主同一 warning 重复出现只保留一次）', async () => {
  const repeated = 'sessionQuery.readSession(session-9) 失败：boom'
  const host = createFakeHost({
    onSessionEvent(index) {
      if (index === 1) host.pushWarning(repeated)
    },
  })
  host.pushWarning(repeated)
  const response = await call(makeDeps({ host }), ROUTE_PATHS.scan, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.warnings.filter((message) => message === repeated).length, 1, '重复 warning 只保留一条')
  assert.equal(new Set(response.json.warnings).size, response.json.warnings.length, 'scan.warnings 整体去重')
  assert.ok(response.json.warnings.some((message) => message.includes('会话用量未知')), '会话类 warning 仍触发 S1')
})

test('POST scan：usage 源头整体不可用时 used30d 为 null 而不是 0（D12）', async () => {
  const host = createFakeHost()
  host.sessionEvents = () => null
  const response = await call(makeDeps({ host }), ROUTE_PATHS.scan, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.tools.length > 0, true)
  for (const tool of response.json.tools) assert.equal(tool.used30d, null)
  assert.equal(response.json.totals.unusedTools, 0)
})

// ---------------------------------------------------------------------------
// POST scenarios
// ---------------------------------------------------------------------------

test('POST scenarios：归一化（去重/未知 id/custom 200 字截断）后写 store 并返回保存值', async () => {
  const store = createFakeStore()
  const response = await call(makeDeps({ store }), ROUTE_PATHS.scenarios, {
    selected: ['dev', 'dev', 'nope', 'content', 7],
    custom: 'x'.repeat(300),
  })
  assert.equal(response.status, 200)
  assert.deepEqual(response.json.selected, ['dev', 'content'])
  assert.equal(typeof response.json.custom, 'string')
  assert.equal(Array.from(response.json.custom).length, 200)
  const written = store.writes.filter((write) => write.name === 'selections')
  assert.equal(written.length, 1)
  assert.deepEqual(written[0].value, response.json)
})

test('POST scenarios：空对象保存空选择；已保存选择可被 state 读回', async () => {
  const store = createFakeStore()
  const deps = makeDeps({ store })
  const saved = await call(deps, ROUTE_PATHS.scenarios, {})
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.json, { selected: [], custom: '' })
  const state = await call(deps, ROUTE_PATHS.state, {})
  assert.deepEqual(state.json.selections, { selected: [], custom: '' })
})

test('POST scenarios：非对象 body（数组/字符串/数字）返回 400 且不写 store', async () => {
  for (const payload of [[], 'dev', 42]) {
    const store = createFakeStore()
    const response = await call(makeDeps({ store }), ROUTE_PATHS.scenarios, payload)
    assertFailure(response, 400, /请求体/)
    assert.deepEqual(store.writes, [])
  }
})

test('POST scenarios：字段类型非法返回 400', async () => {
  const selectedBad = await call(makeDeps(), ROUTE_PATHS.scenarios, { selected: 'dev' })
  assertFailure(selectedBad, 400, /selected/)
  const customBad = await call(makeDeps(), ROUTE_PATHS.scenarios, { custom: 42 })
  assertFailure(customBad, 400, /custom/)
})

// ---------------------------------------------------------------------------
// POST map
// ---------------------------------------------------------------------------

test('POST map：合法地图通过 schemas.map 校验后写 store 并返回 {ok:true}', async () => {
  const store = createFakeStore()
  const response = await call(makeDeps({ store }), ROUTE_PATHS.map, { map: sampleMap() })
  assert.equal(response.status, 200)
  assert.deepEqual(response.json, { ok: true })
  const written = store.writes.filter((write) => write.name === 'map')
  assert.equal(written.length, 1)
  assert.deepEqual(written[0].value, sampleMap())
})

test('POST map：非法地图返回 400（带 errors）且不落盘', async () => {
  const store = createFakeStore()
  const response = await call(makeDeps({ store }), ROUTE_PATHS.map, { map: { stages: 'nope' } })
  assertFailure(response, 400, /地图校验失败/)
  assert.ok(Array.isArray(response.json.errors) && response.json.errors.length > 0)
  assert.deepEqual(store.writes, [])
})

test('POST map：缺少 map 字段返回 400', async () => {
  const response = await call(makeDeps(), ROUTE_PATHS.map, {})
  assertFailure(response, 400, /map/)
})

test('POST map（F7）：custom 复用 scenarios 的 200 码点截断，再校验/落盘且不改输入', async () => {
  const store = createFakeStore()
  const map = sampleMap()
  map.custom = '😀'.repeat(205)
  const response = await call(makeDeps({ store }), ROUTE_PATHS.map, { map })
  assert.equal(response.status, 200)
  const written = store.writes.filter((write) => write.name === 'map')
  assert.equal(written.length, 1)
  assert.equal(Array.from(written[0].value.custom).length, 200, '必须按码点截断到 200，不能劈开代理对')
  assert.equal(written[0].value.custom, '😀'.repeat(200))
  assert.equal(Array.from(map.custom).length, 205, '不得修改调用方传入的 map')
})

// ---------------------------------------------------------------------------
// POST pack (R-PACK): buildPack + proposals upsert, never exports a file
// ---------------------------------------------------------------------------

/** R-PACK: /pack 只写提案；packs/ 目录必须不存在（apply 才是落盘点）。 */
async function assertNoPacksExport(home) {
  await assert.rejects(stat(join(home, 'packs')), { code: 'ENOENT' }, '/pack 不得写 packs/ 文件')
}

test('POST pack：没有地图时返回 400 NO_MAP，不写提案也不导出文件', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore()
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assertFailure(response, 400, /工作流/)
  assert.equal(response.json.code, 'NO_MAP')
  assert.deepEqual(store.writes, [], '无地图不得写 proposals')
  await assertNoPacksExport(home)
})

test('POST pack：stageIds 引用未知阶段返回 400，不写提案也不导出文件', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap() })
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.pack, { stageIds: ['nope'], title: '研发包' })
  assertFailure(response, 400, /不存在/)
  assert.deepEqual(store.writes, [], 'buildPack 失败不得写 proposals')
  await assertNoPacksExport(home)
})

test('POST pack：生成 kind=pack 提案写入 proposals，不写 packs 文件，返回 {pack,proposal,existed}', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), proposals: sampleProposals() })
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(Object.keys(response.json).sort(), ['existed', 'pack', 'proposal'], 'R-PACK：/pack 返回 {pack,proposal,existed}，不再返回 path')
  const { pack, proposal } = response.json
  assert.deepEqual(schemas.pack.validate(pack), { ok: true, errors: [] })
  assert.equal(pack.version, 1)
  assert.deepEqual(pack.stageIds, ['understand'])
  assert.deepEqual(pack.tools, ['read'])
  assert.deepEqual(proposal, {
    id: pack.id,
    kind: 'pack',
    title: '研发包',
    effect: '导出装配清单 研发包（1 个工具 / 1 个技能）；应用时可选择安装工作流技能 stow-' + pack.id + '（默认不安装）',
    evidence: { source: 'map', refs: ['understand'] },
  })
  const writes = store.writes.filter((write) => write.name === 'proposals')
  assert.equal(writes.length, 1, '生成提案必须写一次 proposals')
  const written = writes[0].value
  assert.deepEqual(schemas.proposals.validate(written), { ok: true, errors: [] })
  assert.deepEqual(written.items.map((item) => item.id), ['pack-dev', 'install-web', pack.id], '既有提案保留、新提案追加')
  assert.deepEqual(written.items[2], proposal)
  assert.equal(written.generatedAt, NOW_ISO, 'generatedAt 使用注入时钟')
  const packWrites = store.writes.filter((write) => write.name === 'packs')
  assert.equal(packWrites.length, 1, 'F2/R-8A：/pack 必须把生成时的 pack 写入 store(packs)')
  assert.deepEqual(schemas.packs.validate(packWrites[0].value), { ok: true, errors: [] })
  assert.deepEqual(packWrites[0].value, { packs: [pack] })
  assert.deepEqual(
    store.writes.map((write) => write.name).slice(-3),
    ['packs', 'proposals', 'packUsage'],
    '先存 pack 再写提案，最后记录 built 计数（设计 §5.2）',
  )
  await assertNoPacksExport(home)
})

test('POST pack：同参数重复调用幂等——同 id 提案原地替换、不重复追加', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), proposals: sampleProposals() })
  const deps = makeDeps({ store, home })
  const first = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  const second = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(second.json.pack.id, first.json.pack.id, 'pack id 必须确定性，重复调用命中同一条提案')
  const writes = store.writes.filter((write) => write.name === 'proposals')
  assert.equal(writes.length, 2)
  const finalDoc = writes[1].value
  assert.deepEqual(finalDoc.items.map((item) => item.id), ['pack-dev', 'install-web', first.json.pack.id], '同 id 原地替换，不追加第二条')
  assert.deepEqual(second.json.proposal, first.json.proposal)
  assert.equal(finalDoc.items.filter((item) => item.kind === 'pack' && item.id === first.json.pack.id).length, 1)
  await assertNoPacksExport(home)
})

test('POST pack：既有 proposals 文档损坏/不可读时 400 PROPOSALS_INVALID，不覆盖原文档', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const brokenShape = createFakeStore({ map: sampleMap(), proposals: { items: 'nope', generatedAt: NOW_ISO } })
  const shapeResponse = await call(makeDeps({ store: brokenShape, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assertFailure(shapeResponse, 400, /提案/)
  assert.equal(shapeResponse.json.code, 'PROPOSALS_INVALID')
  assert.deepEqual(brokenShape.writes, [], '坏文档不得被覆盖')
  const unreadable = createFakeStore({ map: sampleMap() })
  unreadable.errors.proposals = '状态 "proposals" 的 JSON 已损坏：Unexpected token'
  const readResponse = await call(makeDeps({ store: unreadable, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assertFailure(readResponse, 400, /提案/)
  assert.equal(readResponse.json.code, 'PROPOSALS_INVALID')
  assert.deepEqual(unreadable.writes, [])
  await assertNoPacksExport(home)
})

test('registerTools：stow_pack_build 与 /pack 路由同行为（写提案、不写 packs 文件）', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap() })
  const tools = registerTools({ deps: makeDeps({ store, home }) })
  const result = await tools.find((tool) => tool.name === 'stow_pack_build').handler({ stageIds: ['understand'], title: '研发包' })
  assert.equal(result.pack.id, result.proposal.id)
  assert.equal(result.proposal.kind, 'pack')
  assert.deepEqual(result.proposal.evidence, { source: 'map', refs: ['understand'] })
  const writes = store.writes.filter((write) => write.name === 'proposals')
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].value.items, [result.proposal])
  const packWrites = store.writes.filter((write) => write.name === 'packs')
  assert.equal(packWrites.length, 1, 'stow_pack_build 与 /pack 同行为：也存 pack')
  assert.equal(packWrites[0].value.packs[0].id, result.pack.id)
  await assertNoPacksExport(home)
})

test('POST pack（F2）：同 id 重复生成在 store(packs) 里原地替换、不追加', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap() })
  const deps = makeDeps({ store, home })
  const first = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  const second = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(first.json.pack.id, second.json.pack.id)
  const stored = (await store.read('packs')).value
  assert.deepEqual(stored.packs.map((pack) => pack.id), [second.json.pack.id], '同 id 原地替换，不重复追加')
  assert.deepEqual(stored.packs[0], second.json.pack)
  await assert.rejects(stat(join(home, 'packs')), { code: 'ENOENT' })
})

test('POST pack（F2）：store(packs) 上限 50 条，超出丢弃最旧并返回 warning', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const map = sampleMap()
  const seeded = Array.from({ length: 50 }, (_, index) => buildPack({ map, stageIds: ['understand'], title: '旧包 ' + index }))
  const store = createFakeStore({ map, packs: { packs: seeded } })
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.pack, { stageIds: ['deliver'], title: '新包' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.ok(Array.isArray(response.json.warnings) && response.json.warnings.length === 1, JSON.stringify(response.json.warnings))
  assert.match(response.json.warnings[0], /上限|丢弃/)
  const stored = (await store.read('packs')).value
  assert.equal(stored.packs.length, 50, '上限 50 条')
  assert.equal(stored.packs.some((pack) => pack.id === seeded[0].id), false, '丢弃最旧')
  assert.equal(stored.packs[stored.packs.length - 1].id, response.json.pack.id, '新包追加在尾部')
})

test('POST pack（F2）：packs 状态损坏/不可读时 400 PACKS_INVALID，不覆盖也不写提案', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const broken = createFakeStore({ map: sampleMap(), packs: { packs: 'nope' } })
  const shapeResponse = await call(makeDeps({ store: broken, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assertFailure(shapeResponse, 400, /能力包/)
  assert.equal(shapeResponse.json.code, 'PACKS_INVALID')
  assert.deepEqual(broken.writes, [], '坏文档不得被覆盖')
  const unreadable = createFakeStore({ map: sampleMap() })
  unreadable.errors.packs = '状态 "packs" 的 JSON 已损坏：Unexpected token'
  const readResponse = await call(makeDeps({ store: unreadable, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assertFailure(readResponse, 400, /能力包/)
  assert.equal(readResponse.json.code, 'PACKS_INVALID')
  assert.deepEqual(unreadable.writes, [])
  await assert.rejects(stat(join(home, 'packs')), { code: 'ENOENT' })
})

// ---------------------------------------------------------------------------
// POST gaps
// ---------------------------------------------------------------------------

test('POST gaps：目录可用时生成缺口提案，落盘 proposals（schema 合法）并返回 {items,error}', async () => {
  const store = createFakeStore({ scan: sampleScan(), map: sampleMap() })
  const catalog = async () => ({ entries: [{ name: 'dsh-websearch', title: '联网搜索', description: 'web_search 工具' }], stale: false, error: null })
  const response = await call(makeDeps({ store, catalog }), ROUTE_PATHS.gaps, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.ok(Array.isArray(response.json.items) && response.json.items.length > 0)
  assert.equal(response.json.error, null)
  assert.equal(response.json.items[0].kind, 'install')
  assert.match(response.json.items[0].id, /^gap-/)
  const written = store.writes.filter((write) => write.name === 'proposals')
  assert.equal(written.length, 1)
  assert.deepEqual(schemas.proposals.validate(written[0].value), { ok: true, errors: [] })
  assert.deepEqual(written[0].value.items, response.json.items)
  assert.equal(typeof written[0].value.generatedAt, 'string')
})

test('POST gaps：目录加载失败 fail-open（items [] + error 字符串），仍写 proposals 且不抛', async () => {
  const store = createFakeStore({ scan: sampleScan(), map: sampleMap() })
  const catalog = async () => ({ entries: [], stale: false, error: '目录加载失败：源不可达' })
  const response = await call(makeDeps({ store, catalog }), ROUTE_PATHS.gaps, {})
  assert.equal(response.status, 200)
  assert.deepEqual(response.json.items, [])
  assert.match(response.json.error, /源不可达/)
  const written = store.writes.filter((write) => write.name === 'proposals')
  assert.equal(written.length, 1)
  assert.deepEqual(written[0].value.items, [])
})

test('POST gaps：合并时保留非 catalog 提案（pack），catalog 提案整体替换且按 id 去重', async () => {
  const store = createFakeStore({ scan: sampleScan(), map: sampleMap(), proposals: sampleProposals() })
  const catalog = async () => ({ entries: [{ name: 'dsh-websearch', title: '联网搜索', description: 'web_search 工具' }], stale: false, error: null })
  const response = await call(makeDeps({ store, catalog }), ROUTE_PATHS.gaps, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const items = response.json.items
  assert.ok(items.some((item) => item.id === 'pack-dev' && item.kind === 'pack'), '非 catalog 提案（pack）必须保留：' + JSON.stringify(items))
  const generated = items.filter((item) => item.evidence.source === 'catalog')
  assert.equal(generated.length, 1, '新 catalog 提案必须写入')
  assert.equal(items.some((item) => item.id === 'install-web'), false, '旧 catalog 提案被本轮结果整体替换')
  const written = store.writes.filter((write) => write.name === 'proposals')
  assert.equal(written.length, 1)
  assert.deepEqual(written[0].value.items, items)
  assert.deepEqual(schemas.proposals.validate(written[0].value), { ok: true, errors: [] })

  // 按 id 去重：同 id 时新生成的 catalog 条目优先，旧条目不得覆盖它
  const generatedId = generated[0].id
  const colliding = createFakeStore({
    scan: sampleScan(),
    map: sampleMap(),
    proposals: {
      items: [{ id: generatedId, kind: 'pack', title: '同名旧提案', effect: '旧', evidence: { source: 'map', refs: [] } }],
      generatedAt: NOW_ISO,
    },
  })
  const second = await call(makeDeps({ store: colliding, catalog }), ROUTE_PATHS.gaps, {})
  assert.equal(second.status, 200, JSON.stringify(second.json))
  const secondIds = second.json.items.map((item) => item.id)
  assert.equal(secondIds.filter((id) => id === generatedId).length, 1, '同 id 只保留一条')
  assert.equal(second.json.items.find((item) => item.id === generatedId).evidence.source, 'catalog', '新条目优先')
})

test('POST gaps：目录不可达时仍保留既有 pack 提案（fail-open 且不丢非 catalog 条目）', async () => {
  const store = createFakeStore({ scan: sampleScan(), map: sampleMap(), proposals: sampleProposals() })
  const catalog = async () => ({ entries: [], stale: true, error: '目录不可达' })
  const response = await call(makeDeps({ store, catalog }), ROUTE_PATHS.gaps, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.error, '目录不可达')
  assert.deepEqual(response.json.items.map((item) => item.id), ['pack-dev'], 'pack 提案保留，旧 catalog 提案被本轮空结果替换')
})

test('POST gaps：现有 proposals 文档损坏时 400 PROPOSALS_INVALID，不覆盖原文档（合并不丢提案）', async () => {
  const store = createFakeStore({ scan: sampleScan(), map: sampleMap(), proposals: { items: 'nope', generatedAt: NOW_ISO } })
  const response = await call(makeDeps({ store, catalog: async () => ({ entries: [], stale: false, error: null }) }), ROUTE_PATHS.gaps, {})
  assertFailure(response, 400, /提案/)
  assert.equal(response.json.code, 'PROPOSALS_INVALID')
  assert.deepEqual(store.writes, [], '坏文档不得被覆盖')
})

test('POST gaps：没有地图返回 400 NO_MAP 且不写 proposals（D7 追加语义）', async () => {
  const store = createFakeStore({ scan: sampleScan() })
  const response = await call(
    makeDeps({ store, catalog: async () => ({ entries: [], stale: false, error: null }) }),
    ROUTE_PATHS.gaps,
    {},
  )
  assertFailure(response, 400, /工作流/)
  assert.equal(response.json.code, 'NO_MAP')
  assert.deepEqual(store.writes, [])
})

// ---------------------------------------------------------------------------
// POST preview / apply / rollback
// ---------------------------------------------------------------------------

test('POST preview：未给 ids 时预览全部提案并返回稳定 hash', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.preview, {})
  assert.equal(response.status, 200)
  assert.deepEqual(response.json.items.map((item) => item.id), ['pack-dev', 'install-web'])
  assert.match(response.json.hash, /^[0-9a-f]{64}$/)
  const again = await call(makeDeps({ store }), ROUTE_PATHS.preview, {})
  assert.equal(again.json.hash, response.json.hash)
})

test('POST preview：未知提案 id 返回 400（code UNKNOWN_PROPOSAL）', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.preview, { ids: ['nope'] })
  assertFailure(response, 400, /未知的提案 id/)
  assert.equal(response.json.code, 'UNKNOWN_PROPOSAL')
})

test('POST preview：ids 类型非法返回 400（code IDS_INVALID）', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.preview, { ids: 'pack-dev' })
  assertFailure(response, 400, /ids/)
  assert.equal(response.json.code, 'IDS_INVALID')
})

test('POST preview：没有提案数据返回 400（NO_PROPOSALS）', async () => {
  const response = await call(makeDeps(), ROUTE_PATHS.preview, {})
  assertFailure(response, 400, /提案/)
  assert.equal(response.json.code, 'NO_PROPOSALS')
})

test('POST apply：缺少 ids / 空 ids / 未知 id 都是 400', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-apply-'))
  cleanup.push(home)
  const deps = makeDeps({ store, home })
  assertFailure(await call(deps, ROUTE_PATHS.apply, {}), 400, /ids/)
  assertFailure(await call(deps, ROUTE_PATHS.apply, { ids: [] }), 400, /没有选中/)
  const unknown = await call(deps, ROUTE_PATHS.apply, { ids: ['nope'] })
  assertFailure(unknown, 400, /未知的提案 id/)
  assert.equal(unknown.json.code, 'UNKNOWN_PROPOSAL')
})

test('POST apply：状态读取 I/O 失败映射为 500（STATE_READ_FAILED）', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  store.read = async () => {
    throw new Error('disk boom')
  }
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-apply-'))
  cleanup.push(home)
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.apply, { ids: ['install-web'] })
  assertFailure(response, 500, /disk boom/)
  assert.equal(response.json.code, 'STATE_READ_FAILED')
})

test('POST apply（F2）：提案 id 在 store(packs) 缺失 → 400 PACK_NOT_FOUND，不建快照', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-apply-'))
  cleanup.push(home)
  const store = createFakeStore({ proposals: sampleProposals() })
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.apply, { ids: ['pack-dev'] })
  assertFailure(response, 400, /能力包/)
  assert.equal(response.json.code, 'PACK_NOT_FOUND')
  assert.deepEqual(store.writes, [])
  assert.deepEqual(store.snapshots, [])
})

test('POST rollback：非法 snapshotId 映射为 404（ROLLBACK_FAILED）', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-rollback-'))
  cleanup.push(home)
  for (const snapshotId of ['', '../etc', 'bad id!', 42]) {
    const response = await call(makeDeps({ home }), ROUTE_PATHS.rollback, { snapshotId })
    assertFailure(response, 404, /快照/)
    assert.equal(response.json.code, 'ROLLBACK_FAILED')
  }
})

test('POST rollback：快照不存在映射为 404（ROLLBACK_FAILED），不抛给 HTTP 层', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-rollback-'))
  cleanup.push(home)
  const store = createFakeStore()
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.rollback, { snapshotId: 'snapshot-missing' })
  assertFailure(response, 404, /快照/)
  assert.equal(response.json.code, 'ROLLBACK_FAILED')
})

test('POST rollback（F7）：快照存在但 store.restore I/O 失败 → 500（ROLLBACK_RESTORE_FAILED），不再误报 404', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-rollback-'))
  cleanup.push(home)
  await mkdir(join(home, 'snapshots', 'snap-001'), { recursive: true })
  await writeFile(
    join(home, 'snapshots', 'snap-001', 'meta.json'),
    JSON.stringify({ id: 'snap-001', tag: 'before-apply', createdAt: NOW_ISO, files: [] }),
  )
  const store = createFakeStore()
  store.restore = async () => {
    throw new Error('disk boom on restore')
  }
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.rollback, { snapshotId: 'snap-001' })
  assertFailure(response, 500, /回滚失败|disk boom/)
  assert.equal(response.json.code, 'ROLLBACK_RESTORE_FAILED')
})

// ---------------------------------------------------------------------------
// POST draft
// ---------------------------------------------------------------------------

test('POST draft：dispatch 基于最近扫描生成非空派单草稿，并说明不会代发/塞输入框', async () => {
  const store = createFakeStore({ scan: sampleScan() })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch' })
  assert.equal(response.status, 200)
  assert.equal(typeof response.json.text, 'string')
  assert.ok(response.json.text.length > 10)
  assert.match(response.json.text, /这个活只需要/)
  assert.match(response.json.text, /read/)
  for (const phrase of ['不会把它塞进输入框', '不会代发']) {
    assert.ok(response.json.text.includes(phrase), 'D14 文案缺失：' + phrase + '\n' + response.json.text)
  }
})

test('POST draft：没有扫描结果也返回可粘贴的非空文本', async () => {
  const response = await call(makeDeps(), ROUTE_PATHS.draft, { kind: 'dispatch' })
  assert.equal(response.status, 200)
  assert.ok(response.json.text.length > 10)
  assert.match(response.json.text, /扫描/)
})

test('POST draft：未知 kind 与非法 body 返回 400', async () => {
  assertFailure(await call(makeDeps(), ROUTE_PATHS.draft, { kind: 'chat' }), 400, /dispatch/)
  assertFailure(await call(makeDeps(), ROUTE_PATHS.draft, {}), 400, /dispatch/)
  assertFailure(await call(makeDeps(), ROUTE_PATHS.draft, []), 400, /请求体/)
})

// ---------------------------------------------------------------------------
// registerTools
// ---------------------------------------------------------------------------

const EXPECTED_TOOL_NAMES = [
  'stow_scan',
  'stow_status',
  'stow_map_save',
  'stow_pack_build',
  'stow_gaps',
  'stow_preview',
  'stow_apply',
  'stow_rollback',
  'stow_draft',
  'stow_dispatch',
  'stow_brief',
  'stow_pack_delete',
]

test('registerTools：返回 12 个 stow_* 工具，名字逐字一致且 handler 是函数', () => {
  const tools = registerTools({ deps: makeDeps() })
  assert.equal(tools.length, 12)
  assert.deepEqual(tools.map((tool) => tool.name).sort(), EXPECTED_TOOL_NAMES.slice().sort())
  for (const tool of tools) assert.equal(typeof tool.handler, 'function', tool.name)
})

test('registerTools：stow_status 汇总工具/插件/技能数与未知用量标记、最近扫描时间', async () => {
  const store = createFakeStore({ scan: sampleScan(), map: sampleMap(), proposals: sampleProposals() })
  const tools = registerTools({ deps: makeDeps({ store }) })
  const status = await tools.find((tool) => tool.name === 'stow_status').handler({})
  assert.equal(status.plugins, 1)
  assert.equal(status.tools, 2)
  assert.equal(status.skills, 1)
  assert.equal(status.unusedTools, 1)
  assert.equal(status.usageUnknown, false)
  assert.equal(status.lastScanAt, NOW_ISO)
  assert.equal(status.hasMap, true)
  assert.equal(status.proposals, 2)
  assert.deepEqual(status.warnings, [])
})

test('registerTools：stow_status 在用量未知时标记 usageUnknown=true', async () => {
  const scan = sampleScan()
  for (const tool of scan.tools) {
    tool.used30d = null
    tool.lastUsedAt = null
  }
  scan.totals.unusedTools = 0
  const tools = registerTools({ deps: makeDeps({ store: createFakeStore({ scan }) }) })
  const status = await tools.find((tool) => tool.name === 'stow_status').handler({})
  assert.equal(status.usageUnknown, true)
})

test('registerTools：stow_scan 复用同一扫描逻辑，返回 scan 并写 store', async () => {
  const host = createFakeHost()
  const store = createFakeStore()
  const tools = registerTools({ deps: makeDeps({ host, store }) })
  const scan = await tools.find((tool) => tool.name === 'stow_scan').handler({})
  assert.deepEqual(schemas.scan.validate(scan), { ok: true, errors: [] })
  assert.equal(scan.generatedAt, NOW_ISO)
  assert.equal(host.counts.listTools, 1)
  assert.equal(store.writes.filter((write) => write.name === 'scan').length, 1)
})

test('registerTools：stow_map_save / stow_gaps / stow_preview 与路由同一批函数', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  const deps = makeDeps({ store, catalog: async () => ({ entries: [], stale: false, error: null }) })
  const tools = registerTools({ deps })
  const byName = new Map(tools.map((tool) => [tool.name, tool]))
  const saved = await byName.get('stow_map_save').handler({ map: sampleMap() })
  assert.deepEqual(saved, { ok: true })
  assert.equal(store.writes.filter((write) => write.name === 'map').length, 1)
  const preview = await byName.get('stow_preview').handler({})
  assert.equal(preview.items.length, 2)
  const gaps = await byName.get('stow_gaps').handler({})
  assert.ok(Array.isArray(gaps.items))
  assert.equal(store.writes.filter((write) => write.name === 'proposals').length, 1)
})

test('registerTools：工具失败时抛出带 status 的错误（stow_apply 缺 ids → 400）', async () => {
  const store = createFakeStore({ proposals: sampleProposals() })
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-tool-'))
  cleanup.push(home)
  const tools = registerTools({ deps: makeDeps({ store, home }) })
  const stowApply = tools.find((tool) => tool.name === 'stow_apply')
  await assert.rejects(stowApply.handler({}), (error) => {
    assert.equal(error.status, 400)
    assert.match(error.message, /ids/)
    assert.equal(error.payload.code, 'IDS_INVALID')
    return true
  })
})

// ---------------------------------------------------------------------------
// Failure isolation
// ---------------------------------------------------------------------------

test('写盘 I/O 失败时 handler 返回 500 + 可读 error，不把异常漏给 HTTP 层', async () => {
  const store = createFakeStore()
  store.write = async () => {
    throw new Error('disk full')
  }
  const response = await call(makeDeps({ store }), ROUTE_PATHS.scenarios, { selected: ['dev'] })
  assertFailure(response, 500, /disk full/)
  assert.equal(response.json.code, 'STATE_WRITE_FAILED')
})

// ---------------------------------------------------------------------------
// Host defineTool DSL static regression (fix round 1, R-7A Critical 3)
// ---------------------------------------------------------------------------

/** Value-schema types the host defineTool DSL accepts (dsh-tools 0.2.2-rc.5). */
const HOST_DSL_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'null', 'array', 'object', 'json'])

/** @param {unknown} value */
function isSchemaObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Walk one author value schema the same way the host compiler does and collect
 * violations of the enforced DSL subset (dsh-tools schema.js, rc.5):
 * - a property-level required must be exactly true (false is refused);
 * - type object must declare an explicit boolean additionalProperties;
 * - type must be one of the host types (or oneOf the alternative form);
 * - required may only appear at property level.
 * @param {unknown} value @param {string} path @param {string[]} violations @param {{ property?: boolean }} [context]
 */
function collectDslViolations(value, path, violations, context = {}) {
  if (!isSchemaObject(value)) {
    violations.push(path + ': 必须是值 schema 对象')
    return
  }
  if (Object.hasOwn(value, 'required') && context.property !== true) {
    violations.push(path + '.required: 只能出现在参数属性级')
  }
  if (context.property === true && Object.hasOwn(value, 'required') && value.required !== true) {
    violations.push(path + '.required: 宿主 DSL 只允许 true，可选参数必须省略 required')
  }
  if (Object.hasOwn(value, 'type')) {
    if (!HOST_DSL_TYPES.has(value.type)) {
      violations.push(path + '.type: 宿主 DSL 不支持 ' + JSON.stringify(value.type))
    }
    if (value.type === 'object' && typeof value.additionalProperties !== 'boolean') {
      violations.push(path + '.additionalProperties: type=object 必须显式 true/false')
    }
  } else if (!Object.hasOwn(value, 'oneOf')) {
    violations.push(path + ': 必须声明 type 或 oneOf')
  }
  if (Object.hasOwn(value, 'oneOf')) {
    if (!Array.isArray(value.oneOf) || value.oneOf.length < 2) {
      violations.push(path + '.oneOf: 必须是至少两个分支的数组')
    } else {
      value.oneOf.forEach((branch, index) => collectDslViolations(branch, path + '.oneOf[' + index + ']', violations))
    }
  }
  if (isSchemaObject(value.properties)) {
    for (const [key, property] of Object.entries(value.properties)) {
      collectDslViolations(property, path + '.properties.' + key, violations, { property: true })
    }
  }
  if (Object.hasOwn(value, 'items')) {
    collectDslViolations(value.items, path + '.items', violations)
  }
}

test('TOOL_SPECS 参数符合宿主 defineTool DSL：required 仅 true、object 显式 additionalProperties、type 白名单', () => {
  assert.ok(Array.isArray(TOOL_SPECS), 'TOOL_SPECS 必须导出为数组供接线与回归测试使用')
  assert.equal(TOOL_SPECS.length, 12)
  const violations = []
  for (const spec of TOOL_SPECS) {
    const parameters = spec.parameters
    if (!isSchemaObject(parameters)) {
      violations.push(spec.name + '.parameters: 必须是对象')
      continue
    }
    for (const [name, schema] of Object.entries(parameters)) {
      collectDslViolations(schema, spec.name + '.parameters.' + name, violations, { property: true })
    }
  }
  assert.deepEqual(violations, [], '宿主 DSL 违规：' + violations.join('；'))
})

test('TOOL_SPECS 回归：stow_preview.ids 省略 required（可选）、stow_map_save.map 用 json 类型', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const previewIds = byName.get('stow_preview').parameters.ids
  assert.equal(Object.hasOwn(previewIds, 'required'), false, '可选参数必须省略 required（宿主 DSL 拒绝 required:false）')
  assert.equal(previewIds.type, 'array')
  const mapParam = byName.get('stow_map_save').parameters.map
  assert.equal(mapParam.type, 'json', 'map 是任意 JSON 文档，用宿主 DSL 的 json 类型；结构由 schemas.map 兜底')
  assert.equal(mapParam.required, true)
  assert.equal(typeof mapParam.description, 'string')
  assert.ok(mapParam.description.length > 0)
})

test('TOOL_SPECS 仍能经 registerTools 注册出 12 个工具（DSL 修复不改变工具面）', () => {
  const tools = registerTools({ deps: makeDeps() })
  assert.deepEqual(tools.map((tool) => tool.name).sort(), EXPECTED_TOOL_NAMES.slice().sort())
})

// ---------------------------------------------------------------------------
// POST dispatch
// ---------------------------------------------------------------------------

test('POST dispatch：kind 缺失或场景为空 → 400，且不建会话、不投递', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: [], custom: '' } })
  const deps = makeDeps({ store })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, {}), 400, /kind/)
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }), 400, /场景/)
  assert.equal(deps.host.dispatchCalls.length, 0)
})

test('POST dispatch：宿主不支持时 → 503 + 可读原因', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store, hostOptions: { dispatchSupport: { available: false, reason: '宿主缺少 sessionController' } } })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }), 503, /sessionController/)
})

test('POST dispatch：成功创建专用会话并投递 stow_map_save prompt，写入 running 记录', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assert.equal(response.status, 200)
  assert.equal(response.json.ok, true)
  assert.equal(response.json.dispatch.state, 'running')
  assert.equal(response.json.dispatch.sessionId, 'background-session')
  assert.equal(deps.host.dispatchCalls.length, 1)
  assert.equal(deps.host.dispatchCalls[0].sessionId, 'background-session')
  assert.match(deps.host.dispatchCalls[0].text, /stow_map_save/)
  assert.match(deps.host.dispatchCalls[0].text, /研发/)
  const written = store.writes.find((write) => write.name === 'dispatch')
  assert.equal(written.value.state, 'running')
  assert.equal(written.value.sessionId, 'background-session')
})

test('POST dispatch：已有 running 记录 → 409，且不重复投递', async () => {
  const store = createFakeStore({
    scan: sampleScan(),
    selections: { selected: ['dev'], custom: '' },
    dispatch: { kind: 'map', sessionId: 's-prev', requestId: 'r-prev', startedAt: NOW_ISO, state: 'running' },
  })
  const deps = makeDeps({ store })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }), 409, /执行中/)
  assert.equal(deps.host.dispatchCalls.length, 0)
})

test('POST dispatch：投递失败 → 502 且记录 failed 供重试', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store, hostOptions: { promptDispatchError: 'agent busy' } })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }), 502, /agent busy/)
  const written = store.writes.filter((write) => write.name === 'dispatch')
  assert.equal(written.length, 1)
  assert.equal(written[0].value.state, 'failed')
  assert.match(written[0].value.error, /agent busy/)
})

test('GET state：dispatch 状态由会话事件推导（running → done），读会话失败降级 unknown 且仍 200', async () => {
  const record = { kind: 'map', sessionId: 's1', requestId: 'r1', startedAt: NOW_ISO, state: 'running' }
  const runningStore = createFakeStore({ dispatch: record })
  const running = await call(makeDeps({ store: runningStore }), ROUTE_PATHS.state, {})
  assert.equal(running.status, 200)
  assert.equal(running.json.dispatch.state, 'running')
  const doneEvents = [
    { seq: 1, time: NOW.getTime() + 1000, type: 'user/message', data: { source: { rpcId: 'r1' } } },
    { seq: 2, time: NOW.getTime() + 2000, type: 'turn/end', data: {} },
  ]
  const done = await call(makeDeps({ store: createFakeStore({ dispatch: record }), hostOptions: { dispatchEvents: doneEvents } }), ROUTE_PATHS.state, {})
  assert.equal(done.json.dispatch.state, 'done')
  const unreadable = await call(makeDeps({ store: createFakeStore({ dispatch: record }), hostOptions: { dispatchReadError: 'boom' } }), ROUTE_PATHS.state, {})
  assert.equal(unreadable.status, 200)
  assert.equal(unreadable.json.dispatch.state, 'unknown')
  assert.match(unreadable.json.dispatch.error, /boom/)
})

test('GET state：派单终态回写 dispatch 记录，文件不再停留在 running', async () => {
  const record = { kind: 'sources', sessionId: 's1', requestId: 'r1', startedAt: NOW_ISO, state: 'running' }
  const doneEvents = [
    { seq: 1, time: NOW.getTime() + 1000, type: 'user/message', data: { source: { rpcId: 'r1' } } },
    { seq: 2, time: NOW.getTime() + 2000, type: 'turn/end', data: {} },
  ]
  const store = createFakeStore({ dispatch: record })
  const first = await call(makeDeps({ store, hostOptions: { dispatchEvents: doneEvents } }), ROUTE_PATHS.state, {})
  assert.equal(first.status, 200)
  assert.equal(first.json.dispatch.state, 'done')
  const writes = store.writes.filter((write) => write.name === 'dispatch')
  assert.equal(writes.length, 1, '派生终态必须回写一次 dispatch 记录')
  assert.equal(writes[0].value.state, 'done', '文件记录必须离开准入态的 running')
  assert.equal(writes[0].value.finishedAt, new Date(NOW.getTime() + 2000).toISOString(), '回写必须保留派生 finishedAt')
  // 文件已是终态后不再重复回写（避免每次轮询都写一次状态文档）
  const second = await call(makeDeps({ store, hostOptions: { dispatchEvents: doneEvents } }), ROUTE_PATHS.state, {})
  assert.equal(second.json.dispatch.state, 'done')
  assert.equal(store.writes.filter((write) => write.name === 'dispatch').length, 1, '终态已一致时不得重复写')
})

test('GET state：dispatch 终态回写失败只追加 warning，状态读取仍 200', async () => {
  const record = { kind: 'sources', sessionId: 's1', requestId: 'r1', startedAt: NOW_ISO, state: 'running' }
  const doneEvents = [
    { seq: 1, time: NOW.getTime() + 1000, type: 'user/message', data: { source: { rpcId: 'r1' } } },
    { seq: 2, time: NOW.getTime() + 2000, type: 'turn/end', data: {} },
  ]
  const store = createFakeStore({ dispatch: record })
  store.writeErrors.dispatch = 'disk full'
  const response = await call(makeDeps({ store, hostOptions: { dispatchEvents: doneEvents } }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200, '回写失败不得把只读状态请求变成 5xx')
  assert.equal(response.json.dispatch.state, 'done')
  assert.ok(response.json.warnings.some((warning) => /回写失败/.test(warning)), '回写失败必须以可读 warning 暴露')
})

test('GET state（P2-1）：sources/map/prune/pack 终态（done/timeout/lost）均回写 dispatch.json；unknown/failed 不覆盖', async () => {
  // 1) sources: timeout 与 lost 终态均回写 dispatch.json
  const timedOutRecord = { kind: 'sources', sessionId: 's-timeout', requestId: 'r-timeout', startedAt: daysBefore(1), state: 'running' }
  const timeoutStore = createFakeStore({ dispatch: timedOutRecord })
  const timeoutRes = await call(makeDeps({ store: timeoutStore, hostOptions: { dispatchEvents: [] } }), ROUTE_PATHS.state, {})
  assert.equal(timeoutRes.status, 200)
  assert.equal(timeoutRes.json.dispatch.state, 'timeout')
  assert.equal(timeoutStore.docs.get('dispatch').state, 'timeout')
  assert.match(timeoutStore.docs.get('dispatch').error, /15 分钟/)

  const lostRecord = { kind: 'sources', sessionId: 's-lost', requestId: 'r-lost', startedAt: NOW_ISO, state: 'running' }
  const lostStore = createFakeStore({ dispatch: lostRecord })
  const lostRes = await call(makeDeps({ store: lostStore, hostOptions: { dispatchReadStatus: 'missing' } }), ROUTE_PATHS.state, {})
  assert.equal(lostRes.status, 200)
  assert.equal(lostRes.json.dispatch.state, 'lost')
  assert.equal(lostStore.docs.get('dispatch').state, 'lost')
  assert.match(lostStore.docs.get('dispatch').error, /丢失/)

  // 2) map / prune / pack 终态均回写
  const doneEvents = [
    { seq: 1, time: NOW.getTime() + 1000, type: 'user/message', data: { source: { rpcId: 'r-k' } } },
    { seq: 2, time: NOW.getTime() + 2000, type: 'turn/end', data: {} },
  ]
  for (const kind of ['map', 'prune', 'pack']) {
    const store = createFakeStore({ dispatch: { kind, sessionId: 's-' + kind, requestId: 'r-k', startedAt: NOW_ISO, state: 'running' } })
    const res = await call(makeDeps({ store, hostOptions: { dispatchEvents: doneEvents } }), ROUTE_PATHS.state, {})
    assert.equal(res.status, 200)
    assert.equal(res.json.dispatch.state, 'done')
    assert.equal(store.docs.get('dispatch').state, 'done', kind + ' 终态必须回写 dispatch.json')
    assert.equal(store.docs.get('dispatch').kind, kind)
  }

  // 3) unknown (unreadable) 不得覆盖 running；已 failed 记录也不重复写
  const unreadableStore = createFakeStore({ dispatch: { kind: 'sources', sessionId: 's-u', requestId: 'r-u', startedAt: NOW_ISO, state: 'running' } })
  const unreadableRes = await call(makeDeps({ store: unreadableStore, hostOptions: { dispatchReadStatus: 'unreadable' } }), ROUTE_PATHS.state, {})
  assert.equal(unreadableRes.status, 200)
  assert.equal(unreadableRes.json.dispatch.state, 'unknown')
  assert.equal(unreadableStore.writes.length, 0, '会话暂时不可读不得把 running 写成终态')
  assert.equal(unreadableStore.docs.get('dispatch').state, 'running')

  const failedStore = createFakeStore({ dispatch: { kind: 'sources', sessionId: 's-f', requestId: 'r-f', startedAt: NOW_ISO, state: 'failed', error: 'bad' } })
  const failedRes = await call(makeDeps({ store: failedStore }), ROUTE_PATHS.state, {})
  assert.equal(failedRes.status, 200)
  assert.equal(failedRes.json.dispatch.state, 'failed')
  assert.equal(failedStore.writes.length, 0, 'failed 记录已终态，不重复写回')
})

test('POST dispatch：并发两次只允许一次准入（single-flight）', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store })
  const [a, b] = await Promise.all([
    call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }),
    call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }),
  ])
  assert.deepEqual([a.status, b.status].sort(), [200, 409])
  assert.equal(deps.host.dispatchState.sessionsCreated, 1)
  assert.equal(deps.host.dispatchState.prompts, 1)
})

test('POST dispatch：上一单 running 但会话读取失败 → 409，不建新会话', async () => {
  const store = createFakeStore({
    scan: sampleScan(),
    selections: { selected: ['dev'], custom: '' },
    dispatch: { kind: 'map', sessionId: 's-prev', requestId: 'r-prev', startedAt: NOW_ISO, state: 'running' },
  })
  const deps = makeDeps({ store, hostOptions: { dispatchReadStatus: 'unreadable', dispatchReadError: 'io boom' } })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }), 409, /读不到/)
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
})

test('POST dispatch：failed 记录 + 会话已删 → 重建会话并重新投递', async () => {
  const store = createFakeStore({
    scan: sampleScan(),
    selections: { selected: ['dev'], custom: '' },
    dispatch: { kind: 'map', sessionId: 's-dead', requestId: 'r-dead', startedAt: NOW_ISO, state: 'failed', error: 'model unavailable' },
  })
  const deps = makeDeps({ store, hostOptions: { dispatchReadStatus: 'missing' } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assert.equal(response.status, 200)
  assert.equal(deps.host.dispatchState.sessionsCreated, 1)
  assert.equal(deps.host.dispatchState.prompts, 1)
  assert.equal(store.docs.get('dispatch').state, 'running')
  assert.equal(store.docs.get('dispatch').sessionId, 'background-session')
})

test('POST dispatch：复用会话投递时报会话缺失 → 重建一次并成功', async () => {
  const store = createFakeStore({
    scan: sampleScan(),
    selections: { selected: ['dev'], custom: '' },
    dispatch: { kind: 'map', sessionId: 's-live', requestId: 'r-old', startedAt: NOW_ISO, state: 'failed', error: 'boom' },
  })
  const deps = makeDeps({ store, hostOptions: { promptDispatchMissingOnce: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assert.equal(response.status, 200)
  assert.equal(deps.host.dispatchState.sessionsCreated, 1)
  assert.equal(deps.host.dispatchState.prompts, 2)
})

test('POST dispatch：创建会话失败 → 502 且写入无 sessionId 的 failed 记录', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store, hostOptions: { createDispatchError: 'no workspace' } })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' }), 502, /no workspace/)
  const written = store.docs.get('dispatch')
  assert.equal(written.state, 'failed')
  assert.equal(written.sessionId, '')
})

test('POST dispatch：只有自定义场景也可以派单', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: [], custom: '我自己的写作流' } })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assert.equal(response.status, 200)
  assert.match(deps.host.dispatchCalls[0].text, /我自己的写作流/)
})

test('POST dispatch：sources 在空场景/空地图也可派发独立会话，且只写 dispatch 记录', async () => {
  const sources = { url: '' }
  const store = createFakeStore({
    sources,
    dispatch: { kind: 'map', sessionId: 'old-map', requestId: 'r-old', startedAt: NOW_ISO, state: 'failed', error: 'old' },
  })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.dispatch.kind, 'sources')
  assert.equal(response.json.dispatch.state, 'running')
  assert.equal(response.json.dispatch.sessionId, 'background-session')
  assert.equal(deps.host.dispatchState.sessionsCreated, 1, 'sources 不得复用 map/pack 会话')
  assert.equal(deps.host.toolFace.prepared.length, 0, 'sources 不准备工具面')
  assert.equal(Object.hasOwn(response.json, 'toolFace'), false)
  assert.deepEqual(store.writes.map((write) => write.name), ['dispatch'], '不得写 sources 或 packUsage')
  assert.deepEqual(store.docs.get('sources'), sources)
  assert.equal(store.docs.has('packUsage'), false, 'sources 不增加 packUsage')
  const promptText = deps.host.dispatchCalls[0].text
  assert.match(promptText, /尚未保存工作流地图/)
  assert.match(promptText, /format: 1, plugins: \[\.\.\.\]/)
  assert.match(promptText, /实际访问每个候选/)
  assert.match(promptText, /不自动保存目录源/)
  assert.match(promptText, /不调用任何写入工具/)
})

test('POST dispatch：sources prompt 从状态读取场景、工作流摘要和当前目录 URL', async () => {
  const store = createFakeStore({
    selections: { selected: ['dev'], custom: '内部研发工具' },
    map: sampleMap(),
    sources: { url: 'https://example.com/existing.json' },
  })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const promptText = deps.host.dispatchCalls[0].text
  for (const phrase of ['研发（dev）', '内部研发工具', '理解需求：读代码、联网搜索', '交付：无能力点', 'https://example.com/existing.json', '来源与供应链风险']) {
    assert.ok(promptText.includes(phrase), 'sources prompt 缺少「' + phrase + '」')
  }
})

test('POST dispatch：sources 投递失败仍记录 kind=sources，且不改目录配置', async () => {
  const store = createFakeStore({ sources: { url: 'https://example.com/keep.json' } })
  const deps = makeDeps({ store, hostOptions: { promptDispatchError: 'network denied' } })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources' }), 502, /network denied/)
  const written = store.docs.get('dispatch')
  assert.equal(written.kind, 'sources')
  assert.equal(written.state, 'failed')
  assert.equal(store.docs.get('sources').url, 'https://example.com/keep.json')
  assert.deepEqual(store.writes.map((write) => write.name), ['dispatch'])
})

test('POST dispatch：sources allowInstall=true 只开放本次 prompt 安装授权，路由仍不写配置或用量', async () => {
  const store = createFakeStore({
    selections: { selected: ['dev'], custom: '研发提效' },
    map: { stages: [{ id: 'delivery', title: '交付', capabilities: [{ id: 'search', title: '联网搜索', status: 'missing', evidence: {} }] }] },
    sources: { url: 'https://example.com/keep.json' },
  })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources', allowInstall: true })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const promptText = deps.host.dispatchCalls[0].text
  assert.match(promptText, /本次授权：允许安装/)
  assert.match(promptText, /宿主现有的插件／技能安装能力/)
  assert.match(promptText, /交付 \/ 联网搜索/)
  assert.match(promptText, /只读回读确认实际结果/)
  assert.match(promptText, /不自动保存目录源/)
  assert.deepEqual(store.writes.map((write) => write.name), ['dispatch'])
  assert.equal(store.docs.get('sources').url, 'https://example.com/keep.json')
  assert.equal(store.docs.has('packUsage'), false)
  assert.equal(deps.host.toolFace.prepared.length, 0)
})

test('POST dispatch：allowInstall 仅限 sources 且必须为布尔值，非法授权不建会话', async () => {
  const store = createFakeStore({})
  const deps = makeDeps({ store })
  const invalid = await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources', allowInstall: 'yes' })
  assertFailure(invalid, 400, /allowInstall/)
  assert.equal(invalid.json.code, 'ALLOW_INSTALL_INVALID')
  const wrongKind = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map', allowInstall: false })
  assertFailure(wrongKind, 400, /只适用于 kind="sources"/)
  assert.equal(wrongKind.json.code, 'ALLOW_INSTALL_ONLY_FOR_SOURCES')
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
  assert.equal(deps.host.dispatchCalls.length, 0)
  assert.deepEqual(store.writes, [])
})

test('POST dispatch：prune 必须显式 allowDelete=true，缺失、false 和非布尔都拒绝', async () => {
  const store = createFakeStore({})
  const deps = makeDeps({ store })
  for (const body of [{ kind: 'prune' }, { kind: 'prune', allowDelete: false }]) {
    const response = await call(deps, ROUTE_PATHS.dispatch, body)
    assertFailure(response, 400, /显式勾选/)
    assert.equal(response.json.code, 'DELETE_CONSENT_REQUIRED')
  }
  const invalid = await call(deps, ROUTE_PATHS.dispatch, { kind: 'prune', allowDelete: 'yes' })
  assertFailure(invalid, 400, /布尔值/)
  assert.equal(invalid.json.code, 'ALLOW_DELETE_INVALID')
  const wrongKind = await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources', allowDelete: true })
  assert.equal(wrongKind.json.code, 'ALLOW_DELETE_ONLY_FOR_PRUNE')
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
  assert.equal(deps.host.dispatchCalls.length, 0)
  assert.deepEqual(store.writes, [])
})

test('POST dispatch：prune 携带冗余与扫描上下文，强制档也创建独立会话且只写 dispatch', async () => {
  const store = createFakeStore({
    settings: { delegate: { mode: 'force' } },
    selections: { selected: ['dev'], custom: '精简研发环境' },
    scan: sampleScan(),
    map: { stages: [{ id: 'delivery', title: '交付', capabilities: [{ id: 'notes', title: '笔记', status: 'redundant', evidence: {}, suggestion: '保留一个即可' }] }] },
    dispatch: { kind: 'pack', sessionId: 'old-pack', requestId: 'r-old', startedAt: NOW_ISO, state: 'failed', error: 'old' },
  })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'prune', allowDelete: true })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.dispatch.kind, 'prune')
  assert.equal(response.json.dispatch.sessionId, 'background-session')
  assert.equal(deps.host.dispatchState.sessionsCreated, 1, 'prune 不得复用 map/pack 会话')
  assert.equal(deps.host.toolFace.prepared.length, 0)
  const promptText = deps.host.dispatchCalls[0].text
  for (const phrase of ['精简研发环境', '交付 / 笔记：保留一个即可', '本次授权：允许删除', '用量未知不等于 0', '宿主现有的卸载／删除能力', '只读回读确认']) {
    assert.ok(promptText.includes(phrase), 'prune prompt 缺少「' + phrase + '」')
  }
  assert.deepEqual(store.writes.map((write) => write.name), ['dispatch'])
  assert.equal(store.docs.has('packUsage'), false)
})

test('POST dispatch：prune 投递失败保留 kind=prune，且路由本身不删除其它状态', async () => {
  const originalMap = sampleMap()
  const store = createFakeStore({ map: originalMap, sources: { url: 'https://example.com/keep.json' } })
  const deps = makeDeps({ store, hostOptions: { promptDispatchError: 'delete session unavailable' } })
  assertFailure(await call(deps, ROUTE_PATHS.dispatch, { kind: 'prune', allowDelete: true }), 502, /delete session unavailable/)
  assert.equal(store.docs.get('dispatch').kind, 'prune')
  assert.equal(store.docs.get('dispatch').state, 'failed')
  assert.deepEqual(store.docs.get('map'), originalMap)
  assert.equal(store.docs.get('sources').url, 'https://example.com/keep.json')
  assert.deepEqual(store.writes.map((write) => write.name), ['dispatch'])
})

test('GET state：不支持派单的宿主也返回 200 + dispatchSupported=false', async () => {
  const store = createFakeStore({ dispatch: { kind: 'map', sessionId: 's1', requestId: 'r1', startedAt: NOW_ISO, state: 'running' } })
  const response = await call(
    makeDeps({ store, hostOptions: { dispatchSupport: { available: false, reason: 'no sessionController' } } }),
    ROUTE_PATHS.state,
    {},
  )
  assert.equal(response.status, 200)
  assert.equal(response.json.dispatchSupported, false)
  assert.equal(response.json.dispatch.state, 'unknown')
})

// ---------------------------------------------------------------------------
// POST pipeline (one-click 整理)
// ---------------------------------------------------------------------------

test('POST pipeline：无工作流时 400 NO_MAP，不写提案/能力包', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pipeline-'))
  cleanup.push(home)
  const store = createFakeStore({ scan: sampleScan() })
  const response = await call(makeDeps({ store, home, catalog: async () => ({ entries: [], stale: false, error: null }) }), ROUTE_PATHS.pipeline, {})
  assertFailure(response, 400, /工作流|NO_MAP/)
  assert.equal(response.json.code, 'NO_MAP')
  assert.deepEqual(store.writes.filter((write) => write.name === 'proposals'), [])
  assert.deepEqual(store.snapshots, [], '无地图时在快照前就失败，不留孤立快照')
  await assert.rejects(stat(join(home, 'packs')), { code: 'ENOENT' })
})

test('POST pipeline：先快照再写，复用已有扫描→查缺补漏→能力包→预览即止（不自动 apply、不导出文件）', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pipeline-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), scan: sampleScan() })
  const deps = makeDeps({ store, home, catalog: async () => ({ entries: [], stale: false, error: null }) })
  const response = await call(deps, ROUTE_PATHS.pipeline, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(
    Object.keys(response.json).sort(),
    ['gaps', 'pack', 'preview', 'scan', 'snapshotId', 'steps', 'warnings'],
    '响应契约：无 apply 字段，带 snapshotId',
  )
  assert.deepEqual(response.json.steps.map((step) => step.id), ['scan', 'gaps', 'pack', 'preview'])
  const scanStep = response.json.steps.find((step) => step.id === 'scan')
  assert.equal(scanStep.status, 'skip', '已有有效扫描必须跳过重复采集')
  assert.match(scanStep.detail, /复用已有扫描/)
  assert.equal(response.json.scan.generatedAt, NOW_ISO)
  assert.deepEqual(deps.host.counts, { listTools: 0, listPlugins: 0, listSkills: 0, sessionEvents: 0 }, '复用扫描不得再访问宿主清单和会话日志')
  const gapsStep = response.json.steps.find((step) => step.id === 'gaps')
  assert.equal(gapsStep.detail, '0 条提案', 'gaps.items 含保留的 pack 等非安装提案，步骤详情不得统称安装提案')
  assert.deepEqual(store.calls[0], { type: 'snapshot', tag: 'before-pipeline' }, '快照必须在任何状态写之前')
  assert.equal(store.snapshots.length, 1)
  assert.equal(response.json.snapshotId, store.snapshots[0].id)
  assert.ok(response.json.pack.id, '能力包 id 必须存在')
  assert.ok(Array.isArray(response.json.preview.items), 'pipeline 必须返回完整预览条目，供面板直接应用')
  assert.equal(response.json.preview.itemCount, response.json.preview.items.length)
  assert.equal(response.json.preview.itemCount, 1)
  assert.deepEqual(Object.keys(response.json.preview.items[0]).sort(), ['effect', 'id', 'kind', 'title'])
  const previewResponse = await call(deps, ROUTE_PATHS.preview, {})
  assert.equal(previewResponse.status, 200, JSON.stringify(previewResponse.json))
  assert.deepEqual(response.json.preview.items, previewResponse.json.items, 'pipeline 条目必须与 /preview 同源同形状')
  assert.equal(response.json.preview.hash, previewResponse.json.hash)
  assert.equal(Object.hasOwn(response.json, 'apply'), false, 'pipeline 不再自动 apply')
  assert.equal(store.writes.some((write) => write.name === 'scan'), false, '复用扫描不得重复写 scan')
  assert.equal(store.writes.some((write) => write.name === 'packs'), true)
  await assertNoPacksExport(home)
  const stored = (await store.read('proposals')).value
  assert.equal(stored.items.some((item) => item.kind === 'pack'), true)
})

test('POST pipeline：没有或已有扫描无效时才重新扫描并写入', async () => {
  for (const storedScan of [null, { generatedAt: NOW_ISO }]) {
    const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pipeline-rescan-'))
    cleanup.push(home)
    const initial = { map: sampleMap() }
    if (storedScan !== null) initial.scan = storedScan
    const store = createFakeStore(initial)
    const host = createFakeHost()
    const deps = makeDeps({ store, host, home, catalog: async () => ({ entries: [], stale: false, error: null }) })
    const response = await call(deps, ROUTE_PATHS.pipeline, {})
    assert.equal(response.status, 200, JSON.stringify(response.json))
    const scanStep = response.json.steps.find((step) => step.id === 'scan')
    assert.equal(scanStep.status, 'ok')
    assert.match(scanStep.detail, /没有可用的已有扫描，已重新扫描/)
    assert.deepEqual(host.counts, { listTools: 1, listPlugins: 1, listSkills: 1, sessionEvents: 1 })
    assert.equal(store.writes.filter((write) => write.name === 'scan').length, 1, '重新扫描必须持久化新结果')
    await assertNoPacksExport(home)
  }
})

test('POST pipeline：地图无工具/技能可派生时 pack 步骤 warn 并追加可读告警（预览仍只读）', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pipeline-'))
  cleanup.push(home)
  const map = {
    scenarios: ['dev'],
    stages: [
      {
        id: 'understand',
        title: '理解需求',
        capabilities: [{ id: 'read-code', title: '读代码', status: 'have', evidence: { source: 'scan' } }],
      },
    ],
  }
  const store = createFakeStore({ map, scan: sampleScan() })
  const response = await call(
    makeDeps({ store, home, catalog: async () => ({ entries: [], stale: false, error: null }) }),
    ROUTE_PATHS.pipeline,
    {},
  )
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const packStep = response.json.steps.find((step) => step.id === 'pack')
  assert.equal(packStep.status, 'warn', '空包不能报 ok')
  assert.deepEqual(response.json.pack.tools, [])
  assert.deepEqual(response.json.pack.skills, [])
  assert.ok(
    response.json.warnings.some((message) => /没有可派生的工具或技能/.test(message) && /装配清单为空/.test(message)),
    JSON.stringify(response.json.warnings),
  )
  assert.equal(response.json.preview.itemCount, 1, '空包仍只进入预览')
  await assertNoPacksExport(home)
})

test('POST pipeline：快照失败返回 500 且不写任何状态', async () => {
  const store = createFakeStore({ map: sampleMap(), scan: sampleScan() })
  store.snapshot = async () => {
    throw new Error('磁盘空间不足')
  }
  const response = await call(makeDeps({ store }), ROUTE_PATHS.pipeline, {})
  assertFailure(response, 500, /快照/)
  assert.equal(response.json.code, 'SNAPSHOT_FAILED')
  assert.deepEqual(store.writes, [], '快照失败不得写状态')
})

test('POST pipeline：快照之后任一步失败 → 500 带 snapshotId，进度标记 failed', async () => {
  const store = createFakeStore({ map: sampleMap(), scan: sampleScan() })
  store.writeErrors.packs = '磁盘已满'
  const deps = makeDeps({ store, catalog: async () => ({ entries: [], stale: false, error: null }) })
  const response = await call(deps, ROUTE_PATHS.pipeline, {})
  assertFailure(response, 500, /packs|磁盘已满/)
  assert.equal(response.json.snapshotId, store.snapshots[0].id, '失败响应必须带可回滚的 snapshotId')
  assert.equal(store.snapshots[0].tag, 'before-pipeline')
  assert.deepEqual(store.writes.map((write) => write.name), ['proposals'], '复用扫描后，失败前的 proposals 写仍发生在快照之后')
  const progress = await call(deps, ROUTE_PATHS.pipelineStatus, {})
  assert.equal(progress.json.status, 'failed')
  assert.match(progress.json.error, /磁盘已满/)
})

test('POST pipeline（P1-3）：支持可选 title/stageIds/capabilityIds；空请求保持向后兼容默认', async () => {
  const map = capabilityMap()
  // 1) 省略请求体或 {}：保持默认 title='归置装配清单'、全阶段、不裁剪能力点
  for (const payload of [undefined, {}]) {
    const store = createFakeStore({ map, scan: sampleScan() })
    const res = await call(makeDeps({ store, catalog: async () => ({ entries: [], stale: false, error: null }) }), ROUTE_PATHS.pipeline, payload)
    assert.equal(res.status, 200, JSON.stringify(res.json))
    assert.equal(res.json.pack.title, '归置装配清单')
    assert.deepEqual(res.json.pack.stageIds, ['understand', 'deliver'])
    assert.deepEqual(res.json.pack.rows.map((row) => row.capabilityId), ['read-code', 'analyze', 'write-doc', 'review'])
    assert.deepEqual(res.json.pack.tools, ['stage-tool-u', 'read', 'grep', 'stage-tool-d', 'write'])
  }

  // 2) 自定义 title + 子集 stageIds + capabilityIds 分项裁剪
  const scopedStore = createFakeStore({ map, scan: sampleScan() })
  const scoped = await call(
    makeDeps({ store: scopedStore, catalog: async () => ({ entries: [], stale: false, error: null }) }),
    ROUTE_PATHS.pipeline,
    { title: '代码复核专属包', stageIds: ['understand', 'deliver'], capabilityIds: ['read-code'] },
  )
  assert.equal(scoped.status, 200, JSON.stringify(scoped.json))
  assert.equal(scoped.json.pack.title, '代码复核专属包')
  assert.deepEqual(scoped.json.pack.stageIds, ['understand'], '全部能力点未选中的 deliver 阶段必须丢弃')
  assert.deepEqual(scoped.json.pack.rows.map((row) => row.capabilityId), ['read-code'])
  assert.deepEqual(scoped.json.pack.tools, ['read', 'grep'], '部分选中的阶段不合并 stage.tools')
  assert.deepEqual(scoped.json.pack.skills, ['brainstorming'])
  assert.equal(scoped.json.preview.items[0].id, scoped.json.pack.id)
  assert.equal(scoped.json.preview.items[0].title, '代码复核专属包')
  const packStep = scoped.json.steps.find((step) => step.id === 'pack')
  assert.match(packStep.detail, /阶段 1/, '步骤详情反映裁剪后实际阶段数')

  // 3) 非法范围参数在快照/写状态前返回 400，且不留孤立快照
  for (const badBody of [
    { title: 123 },
    { stageIds: ['ghost'] },
    { stageIds: 'understand' },
    { capabilityIds: [] },
    { capabilityIds: ['nope'] },
  ]) {
    const store = createFakeStore({ map, scan: sampleScan() })
    const res = await call(makeDeps({ store }), ROUTE_PATHS.pipeline, badBody)
    assertFailure(res, 400, /生成装配清单失败/)
    assert.deepEqual(store.snapshots, [], '范围校验失败不得建孤立快照：' + JSON.stringify(badBody))
    assert.deepEqual(store.writes, [], '范围校验失败不得写任何状态：' + JSON.stringify(badBody))
  }
})

test('POST pipeline：目录不可达时 fail-open（gaps error + warn），不自动应用', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pipeline-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), scan: sampleScan() })
  const catalog = async () => ({ entries: [], stale: true, error: '目录不可达' })
  const response = await call(makeDeps({ store, home, catalog }), ROUTE_PATHS.pipeline, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.gaps.error, '目录不可达')
  assert.equal(response.json.steps.find((step) => step.id === 'gaps').status, 'warn')
  assert.equal(Object.hasOwn(response.json, 'apply'), false)
  await assertNoPacksExport(home)
})

test('GET pipeline/status：从未运行时返回 idle', async () => {
  const response = await call(makeDeps({ home: join(tmpdir(), 'guizhi-progress-unused') }), ROUTE_PATHS.pipelineStatus, {})
  assert.equal(response.status, 200)
  assert.equal(response.json.status, 'idle')
  assert.equal(response.json.percent, 0)
})

test('GET pipeline/status：运行中报告当前步骤与百分比，完成后 100% + steps', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-progress-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), scan: sampleScan() })
  let releaseCatalog = null
  const catalog = () => new Promise((resolve) => { releaseCatalog = resolve })
  const deps = makeDeps({ store, home, catalog })
  const pending = call(deps, ROUTE_PATHS.pipeline, {})
  let running = null
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const status = await call(deps, ROUTE_PATHS.pipelineStatus, {})
    if (status.json.status === 'running' && status.json.step !== null && status.json.step.id === 'gaps') { running = status.json; break }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  assert.ok(running !== null, '应在 gaps 步骤观察到 running 进度')
  assert.ok(running.percent > 0 && running.percent < 100, '运行中百分比应在 0-100 之间：' + running.percent)
  assert.equal(running.step.label, '查缺补漏')
  releaseCatalog({ entries: [], stale: false, error: null })
  const response = await pending
  assert.equal(response.status, 200)
  const finished = await call(deps, ROUTE_PATHS.pipelineStatus, {})
  assert.equal(finished.json.status, 'done')
  assert.equal(finished.json.percent, 100)
  assert.equal(finished.json.steps.length, 4)
  assert.equal(finished.json.steps[0].id, 'scan')
  assert.equal(finished.json.steps[finished.json.steps.length - 1].id, 'preview', '一键整理到预览即止')
})

// ---------------------------------------------------------------------------
// POST sources + GET state.sources
// ---------------------------------------------------------------------------

test('POST sources：保存 http(s) 目录源，GET state 能读回；空字符串清空', async () => {
  const store = createFakeStore({})
  const deps = makeDeps({ store })
  const saved = await call(deps, ROUTE_PATHS.sources, { url: '  https://example.com/catalog.json  ' })
  assert.equal(saved.status, 200)
  assert.equal(saved.json.url, 'https://example.com/catalog.json')
  assert.equal(saved.json.configured, true)
  assert.deepEqual(store.writes.map((write) => write.name), ['sources'])
  const state = await call(deps, ROUTE_PATHS.state, {})
  assert.equal(state.json.sources.url, 'https://example.com/catalog.json')
  const cleared = await call(deps, ROUTE_PATHS.sources, { url: '' })
  assert.equal(cleared.status, 200)
  assert.equal(cleared.json.configured, false)
  assert.equal((await store.read('sources')).value.url, '')
})

test('POST sources：非 http(s) / 非字符串 / 超长 URL 都是 400（不写状态）', async () => {
  const store = createFakeStore({})
  const deps = makeDeps({ store })
  for (const url of ['ftp://example.com/catalog.json', 'file:///etc/passwd', 'https://example.com/' + 'a'.repeat(500), 42]) {
    const response = await call(deps, ROUTE_PATHS.sources, { url })
    assertFailure(response, 400, /目录源/)
    assert.equal(response.json.code, 'SOURCE_URL_INVALID')
  }
  assert.deepEqual(store.writes, [])
})

test('POST gaps：未配置目录源时 fail-open，返回可操作的目录源提示（不假装没有缺口）', async () => {
  const store = createFakeStore({ map: sampleMap(), scan: sampleScan() })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.gaps, {})
  assert.equal(response.status, 200)
  assert.deepEqual(response.json.items, [])
  assert.match(response.json.error, /目录源/)
  assert.match(response.json.error, /工作流/)
})

/* ------------------------------------------------- S2 技能安装路由（SKILL.md） */

/** 一份真实 pack + 与之对应的 proposals / packs 文档（/apply 按 pack id 查存储包）。 */
function samplePackState() {
  const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '研发包' })
  const proposal = {
    id: pack.id,
    kind: 'pack',
    title: '研发包',
    effect: '导出装配清单 研发包（1 个工具 / 1 个技能）；应用时可选择安装工作流技能 stow-' + pack.id + '（默认不安装）',
    evidence: { source: 'map', refs: ['understand'] },
  }
  return { pack, proposal, proposals: { items: [proposal], generatedAt: NOW_ISO }, packs: { packs: [pack] } }
}

/**
 * 预置一份可回滚的 apply 结果：fake store 的快照 id 固定为 snap-001，而 meta.json
 * 由真实 store 写、fake store 不写，所以这里手工补上，再让 restore 成功。
 */
async function seedAppliedSkill({ oldBytes } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-skill-'))
  cleanup.push(home)
  const skillsHome = join(home, 'dsh', 'skills')
  const state = samplePackState()
  const expected = buildPackSkill(state.pack)
  const target = join(skillsHome, expected.name, 'SKILL.md')
  if (oldBytes !== undefined) {
    await mkdir(join(skillsHome, expected.name), { recursive: true })
    await writeFile(target, oldBytes)
  }
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  const deps = makeDeps({ store, home, skillsHome })
  const applied = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
  assert.equal(applied.status, 200, JSON.stringify(applied.json))
  await mkdir(join(home, 'snapshots', 'snap-001'), { recursive: true })
  await writeFile(
    join(home, 'snapshots', 'snap-001', 'meta.json'),
    JSON.stringify({ id: 'snap-001', tag: 'before-apply', createdAt: NOW_ISO, files: [] }),
  )
  store.restore = async () => ({ restored: true })
  return { home, skillsHome, store, deps, state, expected, target, applied }
}

test('POST pack（S2）：非空清单 effect 附安装工作流技能 stow-<id>', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), proposals: sampleProposals() })
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const { pack, proposal } = response.json
  assert.equal(proposal.effect, '导出装配清单 研发包（1 个工具 / 1 个技能）；应用时可选择安装工作流技能 stow-' + pack.id + '（默认不安装）')
})

test('POST pack（S2）：空清单 effect 写明应用时跳过技能安装', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-pack-'))
  cleanup.push(home)
  const map = { scenarios: ['dev'], stages: [{ id: 'idle', title: '空闲', capabilities: [] }] }
  const store = createFakeStore({ map })
  const response = await call(makeDeps({ store, home }), ROUTE_PATHS.pack, { stageIds: ['idle'], title: '空包' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(response.json.pack.tools, [])
  assert.deepEqual(response.json.pack.skills, [])
  assert.equal(response.json.proposal.effect, '导出装配清单 空包（0 个工具 / 0 个技能）；清单为空，应用时跳过技能安装')
})

test('POST apply/rollback（S2）：skillsHome 透传——响应含 skills，rollback 删除新建技能', async () => {
  const { deps, expected, target, applied, skillsHome } = await seedAppliedSkill()
  assert.deepEqual(applied.json.skills, [{ name: expected.name, path: target, existedBefore: false }])
  assert.equal(await readFile(target, 'utf8'), expected.markdown)
  const rollbackResponse = await call(deps, ROUTE_PATHS.rollback, { snapshotId: applied.json.snapshotId })
  assert.equal(rollbackResponse.status, 200, JSON.stringify(rollbackResponse.json))
  assert.deepEqual(rollbackResponse.json, { restored: true, skillsRefreshed: true })
  await assert.rejects(stat(target), { code: 'ENOENT' })
  await assert.rejects(stat(join(skillsHome, expected.name)), { code: 'ENOENT' })
})

test('POST apply/rollback（S2）：旧 SKILL.md 先备份，rollback 恢复旧字节', async () => {
  const oldBytes = Buffer.from('# 旧技能\n旧内容\n', 'utf8')
  const { deps, expected, target, applied } = await seedAppliedSkill({ oldBytes })
  assert.equal(await readFile(target, 'utf8'), expected.markdown, 'apply 覆盖旧技能')
  const rollbackResponse = await call(deps, ROUTE_PATHS.rollback, { snapshotId: applied.json.snapshotId })
  assert.equal(rollbackResponse.status, 200, JSON.stringify(rollbackResponse.json))
  assert.deepEqual(await readFile(target), oldBytes, 'rollback 恢复旧技能字节')
})

test('POST rollback（S2）：技能记账损坏映射为 400 LEDGER_CORRUPT，不删技能文件', async () => {
  const { home, deps, target, applied } = await seedAppliedSkill()
  await writeFile(join(home, 'snapshots', applied.json.snapshotId, 'skills-created.json'), '{ broken')
  const response = await call(deps, ROUTE_PATHS.rollback, { snapshotId: applied.json.snapshotId })
  assertFailure(response, 400, /记账|技能/)
  assert.equal(response.json.code, 'LEDGER_CORRUPT')
  assert.equal((await stat(target)).isFile(), true)
})

test('POST apply（S2）：installSkill=true 时非法 skillsHome 映射为 400 INVALID_INPUT，不建快照', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-skill-'))
  cleanup.push(home)
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  for (const skillsHome of ['', 42]) {
    const deps = makeDeps({ store, home, skillsHome })
    const response = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
    assertFailure(response, 400, /skillsHome/)
    assert.equal(response.json.code, 'INVALID_INPUT')
  }
  assert.deepEqual(store.snapshots, [])
})

/* ------------------------------------------------- S2 加固：installSkill 显式 opt-in */

test('POST apply：默认不安装技能——即使 deps 提供 skillsHome，也要 installSkill=true 才透传', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-optin-'))
  cleanup.push(home)
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  const deps = makeDeps({ store, home, skillsHome: join(home, 'skills') })
  const expected = buildPackSkill(state.pack)
  const skillPath = join(home, 'skills', expected.name, 'SKILL.md')
  const defaultApply = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id] })
  assert.equal(defaultApply.status, 200, JSON.stringify(defaultApply.json))
  assert.deepEqual(defaultApply.json.skills, [])
  await assert.rejects(stat(skillPath), { code: 'ENOENT' })
  // 显式 installSkill:false 与缺省一致
  const explicitOff = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: false })
  assert.equal(explicitOff.status, 200, JSON.stringify(explicitOff.json))
  assert.deepEqual(explicitOff.json.skills, [])
  await assert.rejects(stat(skillPath), { code: 'ENOENT' })
  // opt-in 才安装
  const optIn = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
  assert.equal(optIn.status, 200, JSON.stringify(optIn.json))
  assert.deepEqual(optIn.json.skills, [{ name: expected.name, path: skillPath, existedBefore: false }])
  assert.equal(await readFile(skillPath, 'utf8'), expected.markdown)
})

test('POST apply：installSkill 非布尔值是 400 INSTALL_SKILL_INVALID，不建快照', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-flag-'))
  cleanup.push(home)
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  for (const installSkill of ['true', 1, null, {}, []]) {
    const response = await call(makeDeps({ store, home }), ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill })
    assertFailure(response, 400, /installSkill/)
    assert.equal(response.json.code, 'INSTALL_SKILL_INVALID', JSON.stringify(installSkill))
  }
  assert.deepEqual(store.snapshots, [])
})

test('POST apply：installSkill=true 但 skillsHome 不可用时 200 + warning，装配清单仍导出', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-root-'))
  cleanup.push(home)
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  const asFile = join(home, 'skills-is-file')
  await writeFile(asFile, 'not a directory')
  const deps = makeDeps({ store, home, skillsHome: asFile })
  const response = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(response.json.skills, [])
  assert.match(response.json.warnings.join('\n'), /技能安装已跳过/)
  assert.equal((await stat(join(home, 'packs', state.pack.id + '.json'))).isFile(), true)
})

/* ------------------------------------------------- A：skills 缓存失效接线 */

test('POST apply（A）：installSkill=true 安装技能后刷新 skills 缓存；默认 false 不刷新', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-refresh-'))
  cleanup.push(home)
  const skillsHome = join(home, 'skills')
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  const host = createFakeHost()
  const deps = makeDeps({ store, home, skillsHome, host })
  const defaultApply = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id] })
  assert.equal(defaultApply.status, 200, JSON.stringify(defaultApply.json))
  assert.equal(host.skillsRefreshCalls.length, 0, '默认只导出清单，没有写技能就不该刷新缓存')
  assert.equal(Object.hasOwn(defaultApply.json, 'skillsRefreshed'), false, '未装技能时响应不带 skillsRefreshed')
  const optIn = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
  assert.equal(optIn.status, 200, JSON.stringify(optIn.json))
  assert.equal(optIn.json.skills.length, 1)
  assert.equal(host.skillsRefreshCalls.length, 1, '写入 SKILL.md 后必须让宿主 skills 缓存失效一次')
  assert.equal(optIn.json.skillsRefreshed, true)
})

test('POST rollback（A）：回滚后刷新 skills 缓存（技能可能被删除），响应带 skillsRefreshed', async () => {
  const { deps, applied } = await seedAppliedSkill()
  assert.equal(deps.host.skillsRefreshCalls.length, 1, 'apply 安装技能已刷新一次')
  const rollbackResponse = await call(deps, ROUTE_PATHS.rollback, { snapshotId: applied.json.snapshotId })
  assert.equal(rollbackResponse.status, 200, JSON.stringify(rollbackResponse.json))
  assert.equal(deps.host.skillsRefreshCalls.length, 2, 'rollback 删除技能后必须再刷新一次')
  assert.equal(rollbackResponse.json.restored, true)
  assert.equal(rollbackResponse.json.skillsRefreshed, true)
})

test('POST apply（A）：skills 缓存刷新抛错不阻断 apply，返回 false + 可读 warning', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-refresh-fail-'))
  cleanup.push(home)
  const skillsHome = join(home, 'skills')
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  const host = createFakeHost({ refreshSkillsError: 'skills service closed' })
  const deps = makeDeps({ store, home, skillsHome, host })
  const response = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.skills.length, 1, '技能已写到磁盘，不能因缓存刷新失败回滚')
  assert.equal(response.json.skillsRefreshed, false)
  assert.match(response.json.warnings.join('\n'), /技能缓存刷新失败/)
  assert.match(response.json.warnings.join('\n'), /skills service closed/)
})

test('POST apply（A 接线）：真实 host 适配器 + withAttribution 把 skills.invalidateCache 接到 apply 路由', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-refresh-wire-'))
  cleanup.push(home)
  const skillsHome = join(home, 'skills')
  const state = samplePackState()
  const store = createFakeStore({ proposals: state.proposals, packs: state.packs })
  const invalidations = []
  const ctx = {
    get(name) {
      if (name === 'skills') {
        return {
          list: async () => [],
          invalidateCache: () => {
            invalidations.push(true)
          },
        }
      }
      return undefined
    },
  }
  const adapter = createHostAdapter(ctx, { env: {}, argv: [], execPath: '' })
  const host = withAttribution(adapter, { profilePath: '/nonexistent-guizhi-profile' })
  const deps = makeDeps({ store, home, skillsHome, host })
  const response = await call(deps, ROUTE_PATHS.apply, { ids: [state.proposal.id], installSkill: true })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.skills.length, 1)
  assert.deepEqual(invalidations, [true], '真实接线必须让宿主 skills 缓存失效')
  assert.equal(response.json.skillsRefreshed, true)
})

/* ------------------------------------------------- pack 感知派单草稿 */

test('POST draft：packId 命中时按装配清单生成结构化父→子派单载荷，不读 scan', async () => {
  const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '研发包' })
  const store = createFakeStore({ packs: { packs: [pack] }, scan: sampleScan() })
  const readNames = []
  const originalRead = store.read.bind(store)
  store.read = async (name) => {
    readNames.push(name)
    return originalRead(name)
  }
  const response = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const text = response.json.text
  assert.equal(typeof text, 'string')
  for (const phrase of [
    '研发包',
    '阶段与能力点',
    '理解需求',
    '读代码',
    'read',
    'brainstorming',
    '执行步骤',
    '验收清单',
    '只使用上述工具/技能；这是软约束，归置不改变工具可见性。',
  ]) {
    assert.ok(text.includes(phrase), '草稿缺少「' + phrase + '」：\n' + text)
  }
  assert.doesNotMatch(text, /这个活只需要/, '给 packId 时不得退回 scan 草稿')
  assert.equal(readNames.includes('scan'), false, '给 packId 时不得读取 scan 全量工具')
})

test('POST draft：packId 命中空清单时仍返回结构化草稿并写明没有工具/技能', async () => {
  const map = { scenarios: ['dev'], stages: [{ id: 'idle', title: '空闲', capabilities: [] }] }
  const pack = buildPack({ map, stageIds: ['idle'], title: '空包' })
  const store = createFakeStore({ packs: { packs: [pack] } })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.match(response.json.text, /空包/)
  assert.match(response.json.text, /本装配清单没有工具/)
  assert.match(response.json.text, /本装配清单没有技能/)
  assert.match(response.json.text, /只使用上述工具\/技能；这是软约束，归置不改变工具可见性。/)
})

test('POST draft：packId 不存在是 400 PACK_NOT_FOUND；非字符串是 400 PACK_ID_INVALID', async () => {
  const store = createFakeStore({ packs: { packs: [] } })
  const missing = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch', packId: 'pack-missing' })
  assertFailure(missing, 400, /装配清单|pack/)
  assert.equal(missing.json.code, 'PACK_NOT_FOUND')
  for (const packId of [42, null, '', '  ', {}]) {
    const response = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch', packId })
    assertFailure(response, 400, /packId/)
    assert.equal(response.json.code, 'PACK_ID_INVALID', JSON.stringify(packId))
  }
  // 还没有任何装配清单状态时同样 400 PACK_NOT_FOUND
  const empty = await call(makeDeps(), ROUTE_PATHS.draft, { kind: 'dispatch', packId: 'pack-missing' })
  assertFailure(empty, 400, /装配清单|pack/)
  assert.equal(empty.json.code, 'PACK_NOT_FOUND')
})

test('TOOL_SPECS 回归（S2 加固）：stow_apply.installSkill 可选 boolean、stow_draft.packId 可选 string、描述与 opt-in 一致', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const installSkill = byName.get('stow_apply').parameters.installSkill
  assert.equal(installSkill.type, 'boolean')
  assert.equal(Object.hasOwn(installSkill, 'required'), false, '可选参数必须省略 required')
  assert.match(byName.get('stow_apply').description, /默认只导出装配清单/)
  assert.match(byName.get('stow_apply').description, /installSkill=true/)
  assert.match(byName.get('stow_apply').description, /skills/)
  assert.match(byName.get('stow_rollback').description, /技能/)
  const packId = byName.get('stow_draft').parameters.packId
  assert.equal(packId.type, 'string')
  assert.equal(Object.hasOwn(packId, 'required'), false, '可选参数必须省略 required')
  assert.match(byName.get('stow_draft').description, /packId/)
})

/* ------------------------------------------------- S3：pack worker 派发 */

/** 一份真实 pack + 对应的 packs 存储文档（pack dispatch 用）。 */
function packDispatchFixture() {
  const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '研发包' })
  return { pack, store: createFakeStore({ packs: { packs: [pack] } }) }
}

test('POST dispatch：kind="pack" 用预生成 session id 创建 worker 并记录 toolFaceApplied', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.dispatch.kind, 'pack')
  assert.equal(response.json.dispatch.state, 'running')
  assert.equal(response.json.toolFaceApplied, true)
  assert.equal(response.json.toolFace.prepared, true)
  assert.deepEqual(response.json.toolFace.requested, ['read'])
  assert.deepEqual(response.json.warnings, [])
  // 先 plan、再 create({sessionId})、再用同一 id 投递
  assert.equal(deps.host.toolFace.prepared.length, 1)
  const planned = deps.host.toolFace.prepared[0]
  assert.match(planned.sessionId, /^session-/)
  assert.deepEqual(planned.allowedTools, ['read'], 'pack tools 生成 allowlist')
  assert.deepEqual(deps.host.toolFace.createdArgs, [{ sessionId: planned.sessionId }])
  assert.equal(deps.host.dispatchCalls.length, 1)
  assert.equal(deps.host.dispatchCalls[0].sessionId, planned.sessionId)
  const promptText = deps.host.dispatchCalls[0].text
  assert.ok(promptText.includes('只使用以下工具'), promptText)
  assert.ok(promptText.includes('研发包'), promptText)
  assert.ok(promptText.includes('软约束'), promptText)
  assert.ok(promptText.includes('若清单外工具仍可见'), promptText)
  assert.ok(promptText.includes('归置不会改变 worker 的工具可见性'), promptText)
  assert.ok(promptText.includes('验收清单'), promptText)
  assert.doesNotMatch(promptText, /受限 worker|工具面限制|裁剪|硬限制/, 'worker prompt 不得再出现承诺性口径')
  assert.equal(promptText.includes('本机路径'), false)
  // 持久化 dispatch 记录 kind=pack
  const written = store.docs.get('dispatch')
  assert.equal(written.kind, 'pack')
  assert.equal(written.sessionId, planned.sessionId)
  assert.equal(written.state, 'running')
  // S3 证据：响应携带 restrict 后实际可见工具（toolFace.report），且只请求一次
  assert.deepEqual(deps.host.toolFace.reportRequests, [planned.sessionId], '按实际 session id 取报告')
  assert.deepEqual(response.json.toolFace.report, {
    sessionId: planned.sessionId,
    applied: true,
    allowed: ['read'],
    skipped: [],
    leaked: [],
    visible: ['read', 'run_code'],
  })
})

test('POST dispatch：toolFace.report.visible 来自宿主实际报告，requested 仍是清单请求值', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({
    store,
    hostOptions: {
      adoptPlannedSessionId: true,
      toolFaceReportAllowed: ['read'],
      toolFaceReportVisible: ['read', 'run_code', 'stow_scan'],
    },
  })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(response.json.toolFace.requested, ['read'], 'requested 是装配清单请求值')
  assert.deepEqual(response.json.toolFace.report.visible, ['read', 'run_code', 'stow_scan'], 'report.visible 是实际可见工具')
  assert.deepEqual(response.json.warnings, [])
})

test('POST dispatch：宿主取不到实际工具面报告 → report=null + warning，仍不阻断派发', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true, toolFaceReportMissing: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.toolFaceApplied, true, 'toolFaceApplied 语义不变：prepared + id 匹配')
  assert.equal(response.json.toolFace.report, null)
  assert.match(response.json.warnings.join('\n'), /实际工具面报告|实际可见工具/)
  assert.equal(deps.host.dispatchCalls.length, 1, '报告缺失不阻断派发')
})

test('POST dispatch：宿主适配器没有报告方法 → report=null + warning，仍不阻断派发', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true, omitToolFaceReport: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.toolFaceApplied, true)
  assert.equal(response.json.toolFace.report, null)
  assert.match(response.json.warnings.join('\n'), /不提供.*报告|实际工具面/)
  assert.equal(deps.host.dispatchCalls.length, 1)
})

test('POST dispatch：kind="pack" 缺 packId / 非字符串 → 400 PACK_ID_INVALID，不建会话', async () => {
  const { store } = packDispatchFixture()
  for (const payload of [{ kind: 'pack' }, { kind: 'pack', packId: 42 }, { kind: 'pack', packId: '' }, { kind: 'pack', packId: '  ' }, { kind: 'pack', packId: null }]) {
    const deps = makeDeps({ store })
    const response = await call(deps, ROUTE_PATHS.dispatch, payload)
    assertFailure(response, 400, /packId/)
    assert.equal(response.json.code, 'PACK_ID_INVALID', JSON.stringify(payload))
    assert.equal(deps.host.dispatchState.sessionsCreated, 0)
    assert.equal(deps.host.dispatchCalls.length, 0)
  }
})

test('POST dispatch：kind="pack" 装配清单不存在 → 400 PACK_NOT_FOUND；状态损坏 → 400 PACKS_INVALID', async () => {
  const missing = await call(makeDeps({ store: createFakeStore({ packs: { packs: [] } }) }), ROUTE_PATHS.dispatch, { kind: 'pack', packId: 'pack-missing' })
  assertFailure(missing, 400, /装配清单|pack/)
  assert.equal(missing.json.code, 'PACK_NOT_FOUND')
  const empty = await call(makeDeps(), ROUTE_PATHS.dispatch, { kind: 'pack', packId: 'pack-missing' })
  assertFailure(empty, 400, /装配清单|pack/)
  assert.equal(empty.json.code, 'PACK_NOT_FOUND')
  const brokenStore = createFakeStore()
  brokenStore.errors.packs = 'packs.json 损坏'
  const broken = await call(makeDeps({ store: brokenStore }), ROUTE_PATHS.dispatch, { kind: 'pack', packId: 'pack-x' })
  assertFailure(broken, 400, /装配清单/)
  assert.equal(broken.json.code, 'PACKS_INVALID')
})

test('POST dispatch：宿主未采用预生成会话 id → forget planned + warning，仅软约束但仍 200', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: false } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.toolFaceApplied, false)
  assert.equal(response.json.toolFace.prepared, true)
  const planned = deps.host.toolFace.prepared[0].sessionId
  assert.deepEqual(deps.host.toolFace.forgotten, [planned], '未采用的 pending id 必须清理')
  assert.match(response.json.warnings.join('\n'), /未采用预生成会话 id/)
  assert.equal(deps.host.dispatchCalls[0].sessionId, 'background-session')
  assert.equal(store.docs.get('dispatch').kind, 'pack', '软派单仍持久化记录')
})

test('POST dispatch：宿主适配器没有工具面方法 → 软派单 + warning（不阻断）', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { omitToolFace: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.toolFaceApplied, false)
  assert.equal(response.json.toolFace.prepared, false)
  assert.match(response.json.warnings.join('\n'), /软约束|不支持工具面/)
  assert.equal(deps.host.dispatchCalls.length, 1)
})

test('POST dispatch：工具面支持不可用（prepare=false）→ 软派单 + warning', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true, toolFaceUnavailable: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.toolFaceApplied, false)
  assert.equal(response.json.toolFace.prepared, false)
  assert.match(response.json.warnings.join('\n'), /软约束|不支持工具面/)
  assert.equal(deps.host.dispatchCalls.length, 1)
})

test('POST dispatch：pack 创建会话失败 → 502 failed 记录 + forget planned', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { createDispatchError: 'no workspace' } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assertFailure(response, 502, /no workspace/)
  const written = store.docs.get('dispatch')
  assert.equal(written.state, 'failed')
  assert.equal(written.kind, 'pack')
  assert.equal(written.sessionId, '')
  const planned = deps.host.toolFace.prepared[0].sessionId
  assert.deepEqual(deps.host.toolFace.forgotten, [planned], '创建失败也必须清理 pending 工具面')
})

test('POST dispatch：kind="map" 行为不回归（不调用工具面方法、响应无 toolFace 字段）', async () => {
  const deps = makeDeps({
    store: createFakeStore({ selections: { selected: ['dev'], custom: '' }, scan: sampleScan() }),
  })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.dispatch.kind, 'map')
  assert.equal(response.json.toolFaceApplied, undefined)
  assert.equal(response.json.toolFace, undefined)
  assert.deepEqual(deps.host.toolFace.prepared, [])
  assert.deepEqual(deps.host.toolFace.forgotten, [])
  assert.deepEqual(deps.host.toolFace.reportRequests, [])
  assert.equal(deps.host.dispatchCalls.length, 1)
})

test('POST dispatch（B）：空装配清单只做软派单，不调用工具面准备、不再声称 applied', async () => {
  const map = { scenarios: ['dev'], stages: [{ id: 'idle', title: '空闲', capabilities: [] }] }
  const pack = buildPack({ map, stageIds: ['idle'], title: '空包' })
  assert.deepEqual(pack.tools, [])
  const store = createFakeStore({ packs: { packs: [pack] } })
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.dispatch.kind, 'pack')
  assert.equal(response.json.toolFaceApplied, false, '空 allowlist 不能声称工具面已应用')
  assert.deepEqual(response.json.toolFace, { applied: false, prepared: false, requested: [], report: null })
  assert.match(response.json.warnings.join('\n'), /没有工具/)
  assert.match(response.json.warnings.join('\n'), /软派单/)
  assert.deepEqual(deps.host.toolFace.prepared, [], '空 pack 不调用 prepareWorkerToolFace')
  assert.deepEqual(deps.host.toolFace.forgotten, [])
  assert.deepEqual(deps.host.toolFace.reportRequests, [], '空 pack 没有可报告的工具面，不轮询报告')
  assert.equal(deps.host.dispatchState.sessionsCreated, 1, '仍创建会话做软派单')
  assert.equal(deps.host.dispatchCalls.length, 1)
  assert.equal(store.docs.get('dispatch').kind, 'pack')
})

test('POST dispatch（C）：上一单 pack 已完成时，map 派单不复用 pack worker 会话', async () => {
  const { pack, store } = packDispatchFixture()
  const dispatchEvents = []
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true, dispatchEvents } })
  const packResponse = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(packResponse.status, 200, JSON.stringify(packResponse.json))
  const packRecord = store.docs.get('dispatch')
  assert.equal(packRecord.kind, 'pack')
  // 让 pack 那一单在会话日志里完成：下一次 map 派单不能撞上单飞 409。
  const packedAt = Date.parse(packRecord.startedAt)
  dispatchEvents.push(
    { type: 'user/message', seq: 1, time: packedAt, data: { source: { rpcId: packRecord.requestId } } },
    { type: 'turn/end', seq: 2, time: packedAt },
  )
  store.docs.set('selections', { selected: ['dev'], custom: '' })
  store.docs.set('scan', sampleScan())
  const mapResponse = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assert.equal(mapResponse.status, 200, JSON.stringify(mapResponse.json))
  assert.equal(mapResponse.json.dispatch.kind, 'map')
  assert.equal(deps.host.dispatchState.sessionsCreated, 2, '跨 kind 必须新建 map 会话')
  assert.notEqual(deps.host.dispatchCalls[1].sessionId, packRecord.sessionId, '不得把地图拆解任务投进 pack worker 会话')
  const mapRecord = store.docs.get('dispatch')
  assert.equal(mapRecord.kind, 'map')
  assert.notEqual(mapRecord.sessionId, packRecord.sessionId)
  assert.notEqual(mapRecord.requestId, packRecord.requestId)
})

test('POST dispatch：kind 未知值 → 400 且提示 map/pack', async () => {
  const deps = makeDeps({ store: createFakeStore({}) })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'chat' })
  assertFailure(response, 400, /map/)
  assert.match(response.json.error, /pack/)
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
})

test('TOOL_SPECS：stow_dispatch 支持 kind map/pack 与可选 packId，描述标注实验性/软约束', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const spec = byName.get('stow_dispatch')
  assert.ok(spec !== undefined, 'TOOL_SPECS 必须暴露 stow_dispatch')
  assert.equal(spec.path, ROUTE_PATHS.dispatch)
  assert.equal(spec.parameters.kind.required, true)
  assert.equal(spec.parameters.kind.type, 'string')
  assert.equal(JSON.stringify(spec.parameters.kind).includes('sources'), false, 'sources 仅是面板 HTTP 分支，不得暴露进 stow_dispatch schema')
  assert.equal(JSON.stringify(spec.parameters.kind).includes('prune'), false, 'prune 仅是面板授权 HTTP 分支，不得暴露进 stow_dispatch schema')
  assert.equal(Object.hasOwn(spec.parameters, 'allowInstall'), false)
  assert.equal(Object.hasOwn(spec.parameters, 'allowDelete'), false)
  assert.equal(spec.parameters.packId.type, 'string')
  assert.equal(Object.hasOwn(spec.parameters.packId, 'required'), false, '可选参数必须省略 required')
  assert.match(spec.description, /pack/)
  assert.match(spec.description, /实验性/)
  assert.match(spec.description, /run_code/)
  assert.match(spec.description, /软约束|warning/)
  assert.match(spec.description, /toolFace\.report/)
  assert.match(spec.description, /visible/)
})

test('registerTools：stow_dispatch 走同一派单路由（pack 软派单可调用）', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  const tools = registerTools({ deps })
  const shell = tools.find((tool) => tool.name === 'stow_dispatch')
  const result = await shell.handler({ kind: 'pack', packId: pack.id })
  assert.equal(result.dispatch.kind, 'pack')
  assert.equal(result.toolFaceApplied, true)
  assert.equal(deps.host.dispatchCalls.length, 1)
})

test('POST dispatch：kind="pack" 宿主缺少后台派单服务 → 503，且不准备工具面', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({
    store,
    hostOptions: { dispatchSupport: { available: false, reason: '宿主缺少 sessionController' } },
  })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assertFailure(response, 503, /sessionController/)
  assert.deepEqual(deps.host.toolFace.prepared, [])
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
  assert.equal(deps.host.dispatchCalls.length, 0)
})

/* ---------------------------------------------------------------------------
 * 2026-11-28：settings / packs 摘要 / packUsage 计数（设计 §5.1/§5.2/§5.5）
 * ------------------------------------------------------------------------- */

/** A settings document for the given mode. @param {'off'|'force'} mode */
function settingsDoc(mode) {
  return { delegate: { mode } }
}

/** Two stored packs with deterministic createdAt (newer = createdAt 07:30). */
function forcePackFixture() {
  const older = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '旧清单' })
  const newer = buildPack({ map: sampleMap(), stageIds: ['deliver'], title: '新清单' })
  older.createdAt = '2026-11-26T07:00:00.000Z'
  newer.createdAt = '2026-11-26T07:30:00.000Z'
  return { older, newer, packs: { packs: [older, newer] } }
}

/** Read the stored packUsage row for one pack id. @param {object} store @param {string} id */
function usageRowOf(store, id) {
  const doc = store.docs.get('packUsage')
  return doc === undefined ? undefined : doc.items.find((row) => row.id === id)
}

test('GET state（新文档）：settings 缺省 off，packs 摘要为空，latestPack=null', async () => {
  const response = await call(makeDeps(), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200)
  assert.deepEqual(response.json.settings, { delegate: { mode: 'off' } })
  assert.deepEqual(response.json.packs, { items: [], total: 0 })
  assert.equal(response.json.latestPack, null)
  assert.deepEqual(response.json.warnings, [])
})

test('GET state：settings 文件坏 / 形状非法 → 一律 off + warning，不抛错', async () => {
  const broken = createFakeStore()
  broken.errors.settings = '状态 "settings" 的 JSON 已损坏：Unexpected'
  const brokenResponse = await call(makeDeps({ store: broken }), ROUTE_PATHS.state, {})
  assert.equal(brokenResponse.status, 200)
  assert.deepEqual(brokenResponse.json.settings, { delegate: { mode: 'off' } })
  assert.match(brokenResponse.json.warnings.join('\n'), /settings/)

  for (const settings of [{}, { delegate: {} }, { delegate: { mode: 'prompt' } }, { delegate: { mode: 'off' }, extra: true }, { delegate: 'off' }]) {
    const store = createFakeStore({ settings })
    const response = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
    assert.equal(response.status, 200, JSON.stringify(settings))
    assert.deepEqual(response.json.settings, { delegate: { mode: 'off' } }, JSON.stringify(settings))
    assert.match(response.json.warnings.join('\n'), /派单档位配置格式不符/, JSON.stringify(settings))
  }
})

test('GET state：packs 文档坏 / packUsage 坏只产生 warning，摘要降级为空/usage=null', async () => {
  const badPacks = createFakeStore({ packs: { packs: [{ id: 1 }] } })
  const badPacksResponse = await call(makeDeps({ store: badPacks }), ROUTE_PATHS.state, {})
  assert.equal(badPacksResponse.status, 200)
  assert.deepEqual(badPacksResponse.json.packs, { items: [], total: 0 }, '坏 packs 文档降级为空视图且 total=0')
  assert.equal(badPacksResponse.json.latestPack, null)
  assert.match(badPacksResponse.json.warnings.join('\n'), /装配清单状态格式不符/)

  const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '研发包' })
  const badUsage = createFakeStore({ packs: { packs: [pack] }, packUsage: { items: [{ id: 'x' }] } })
  const badUsageResponse = await call(makeDeps({ store: badUsage }), ROUTE_PATHS.state, {})
  assert.equal(badUsageResponse.status, 200)
  assert.equal(badUsageResponse.json.packs.items.length, 1)
  assert.equal(badUsageResponse.json.packs.total, 1, 'total 与 pack 文档一致（用量记录坏不影响总数）')
  assert.equal(badUsageResponse.json.packs.items[0].usage, null, '坏用量记录不得编造计数')
  assert.match(badUsageResponse.json.warnings.join('\n'), /用量记录格式不符/)
})

test('GET state：packs 摘要视图——bytes=JSON 字节、10 条上限、total=截断前总数、createdAt 倒序、latestPack 最新、usage null/对象两态', async () => {
  const packs = Array.from({ length: 12 }, (_, index) => {
    const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '清单-' + String(index) })
    return { ...pack, createdAt: new Date(Date.UTC(2026, 10, 26, 7, index)).toISOString() }
  })
  const usageRow = { id: packs[5].id, built: 1, previewed: 2, applied: 3, drafted: 4, dispatched: 5, lastUsedAt: '2026-11-26T07:05:00.000Z' }
  const store = createFakeStore({ packs: { packs }, packUsage: { items: [usageRow] } })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const items = response.json.packs.items
  assert.equal(response.json.packs.total, 12, 'total 是截断前的清单总数（12 份）')
  assert.equal(items.length, 10, '摘要最多 10 条（设计 §5.4）')
  assert.deepEqual(items.map((item) => item.id), packs.slice().reverse().slice(0, 10).map((pack) => pack.id), 'createdAt 倒序')
  assert.equal(response.json.latestPack.id, packs[11].id, 'latestPack 是最新生成的一份')
  assert.deepEqual(response.json.warnings, [])
  for (const item of items) {
    const source = packs.find((pack) => pack.id === item.id)
    assert.deepEqual(Object.keys(item).sort(), ['bytes', 'createdAt', 'id', 'skills', 'stageIds', 'stages', 'title', 'tools', 'usage'])
    assert.equal(item.bytes, Buffer.byteLength(JSON.stringify(source), 'utf8'), 'bytes 是存储 pack 的 JSON 字节数')
    assert.equal(item.createdAt, source.createdAt)
    assert.equal(item.stages, source.stageIds.length)
    assert.deepEqual(item.stageIds, source.stageIds)
    assert.equal(item.tools, source.tools.length)
    assert.equal(item.skills, source.skills.length)
  }
  const withUsage = items.find((item) => item.id === packs[5].id)
  const { id: _usageId, ...usageView } = usageRow
  assert.deepEqual(withUsage.usage, usageView, '有记录时 usage 是对象（五项 + lastUsedAt，不含 id）')
  assert.equal(items.filter((item) => item.usage === null).length, 9, '没有记录时 usage=null，不是 0')
})

test('registerTools：没有 stow_settings（档位只能由人从面板/HTTP 改，agent 只读 stow_status）', () => {
  const names = registerTools({ deps: makeDeps() }).map((tool) => tool.name)
  assert.equal(names.includes('stow_settings'), false, '不提供 agent 写档位工具（设计 §5.1）')
  assert.deepEqual(names.slice().sort(), EXPECTED_TOOL_NAMES.slice().sort())
})

/* --------------------------------------------------- POST settings */

test('POST settings：off / force 都 200，写入归一化 settings，返回同值', async () => {
  for (const mode of ['off', 'force']) {
    const store = createFakeStore()
    const response = await call(makeDeps({ store }), ROUTE_PATHS.settings, { delegate: { mode } })
    assert.equal(response.status, 200, JSON.stringify(response.json))
    assert.deepEqual(response.json, { delegate: { mode } })
    const writes = store.writes.filter((write) => write.name === 'settings')
    assert.equal(writes.length, 1)
    assert.deepEqual(writes[0].value, { delegate: { mode } })
    assert.deepEqual(store.docs.get('settings'), { delegate: { mode } })
  }
})

test('POST settings：非法 mode / 缺字段 / 多余键都 400 SETTINGS_INVALID，且不写任何文档', async () => {
  const store = createFakeStore()
  const deps = makeDeps({ store })
  const cases = [
    {},
    { delegate: {} },
    { delegate: { mode: 'prompt' } },
    { delegate: { mode: 'OFF' } },
    { delegate: { mode: 42 } },
    { delegate: 'off' },
    { delegate: { mode: 'off' }, extra: true },
    { delegate: { mode: 'off', prompt: 'never' } },
  ]
  for (const body of cases) {
    const response = await call(deps, ROUTE_PATHS.settings, body)
    assertFailure(response, 400, /派单档位配置不合法/)
    assert.equal(response.json.code, 'SETTINGS_INVALID', JSON.stringify(body))
    assert.ok(Array.isArray(response.json.errors) && response.json.errors.length > 0, JSON.stringify(body))
  }
  assert.deepEqual(store.writes, [], '非法 body 不得写 settings')
  const nonObject = await call(deps, ROUTE_PATHS.settings, [])
  assertFailure(nonObject, 400, /请求体/)
})

test('POST settings：写失败 → 500 STATE_WRITE_FAILED，不假成功', async () => {
  const store = createFakeStore()
  store.writeErrors.settings = 'disk boom'
  const response = await call(makeDeps({ store }), ROUTE_PATHS.settings, settingsDoc('force'))
  assertFailure(response, 500, /settings|写入状态/)
  assert.equal(response.json.code, 'STATE_WRITE_FAILED')
  assert.equal(store.docs.has('settings'), false)
})

test('POST settings：沿用 loopback 围栏——非 loopback 403 不写，loopback 允许', async () => {
  const store = createFakeStore()
  const deps = makeDeps({ store })
  const route = routeOf(createRoutes({ deps }), ROUTE_PATHS.settings)
  const invoke = async (remoteAddress) => {
    const request = new EventEmitter()
    request.method = 'POST'
    request.url = ROUTE_PATHS.settings
    request.headers = { 'content-type': 'application/json' }
    request.socket = { remoteAddress }
    const response = {
      writableEnded: false,
      statusCode: 0,
      headers: null,
      body: '',
      writeHead(statusCode, headers) {
        this.statusCode = statusCode
        this.headers = headers
      },
      end(text) {
        this.writableEnded = true
        this.body = String(text ?? '')
      },
    }
    process.nextTick(() => {
      request.emit('data', Buffer.from(JSON.stringify(settingsDoc('force'))))
      request.emit('end')
    })
    await createHttpHandler({ get: () => undefined }, route)(request, response)
    return { status: response.statusCode, json: response.body === '' ? null : JSON.parse(response.body) }
  }
  const remote = await invoke('10.0.0.7')
  assert.equal(remote.status, 403, '非 loopback 必须被围栏拒绝')
  assert.match(remote.json.error, /loopback-only/)
  assert.equal(store.writes.filter((write) => write.name === 'settings').length, 0, '被拒绝的请求不得写 settings')
  const local = await invoke('127.0.0.1')
  assert.equal(local.status, 200, JSON.stringify(local.json))
  assert.deepEqual(local.json, { delegate: { mode: 'force' } })
  assert.deepEqual(store.docs.get('settings'), { delegate: { mode: 'force' } })
})

/* --------------------------------------------------- packUsage 五个计数点 */

test('packUsage 五个计数点：pack→built、preview→previewed、apply→applied、draft→drafted、dispatch→dispatched', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-usage-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), proposals: sampleProposals() })
  const deps = makeDeps({ store, home, hostOptions: { adoptPlannedSessionId: true } })

  const packed = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(packed.status, 200, JSON.stringify(packed.json))
  const pack = packed.json.pack
  assert.deepEqual(usageRowOf(store, pack.id), {
    id: pack.id,
    built: 1,
    previewed: 0,
    applied: 0,
    drafted: 0,
    dispatched: 0,
    lastUsedAt: NOW_ISO,
  }, 'built++ 只来自一次真实 /pack')

  const previewed = await call(deps, ROUTE_PATHS.preview, { ids: [pack.id] })
  assert.equal(previewed.status, 200, JSON.stringify(previewed.json))
  assert.equal(usageRowOf(store, pack.id).previewed, 1)
  assert.equal(usageRowOf(store, pack.id).built, 1, 'preview 不得改动其它计数')

  const applied = await call(deps, ROUTE_PATHS.apply, { ids: [pack.id] })
  assert.equal(applied.status, 200, JSON.stringify(applied.json))
  assert.equal(usageRowOf(store, pack.id).applied, 1)

  const drafted = await call(deps, ROUTE_PATHS.draft, { kind: 'dispatch', packId: pack.id })
  assert.equal(drafted.status, 200, JSON.stringify(drafted.json))
  assert.equal(usageRowOf(store, pack.id).drafted, 1)

  const dispatched = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(dispatched.status, 200, JSON.stringify(dispatched.json))
  assert.equal(usageRowOf(store, pack.id).dispatched, 1)

  assert.deepEqual(usageRowOf(store, pack.id), {
    id: pack.id,
    built: 1,
    previewed: 1,
    applied: 1,
    drafted: 1,
    dispatched: 1,
    lastUsedAt: NOW_ISO,
  })
  assert.deepEqual(schemas.packUsage.validate(store.docs.get('packUsage')), { ok: true, errors: [] })
})

test('packUsage：失败/无关事件不计数（pack 派发 409/502、install 提案 preview/apply）', async () => {
  const { pack, store } = packDispatchFixture()
  store.docs.set('dispatch', { kind: 'pack', sessionId: 's-prev', requestId: 'r-prev', startedAt: NOW_ISO, state: 'running' })
  const conflict = await call(makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } }), ROUTE_PATHS.dispatch, {
    kind: 'pack',
    packId: pack.id,
  })
  assertFailure(conflict, 409, /执行中/)
  assert.equal(usageRowOf(store, pack.id), undefined, '409 不得记 dispatched')

  const failedFixture = packDispatchFixture()
  const failed = await call(
    makeDeps({ store: failedFixture.store, hostOptions: { adoptPlannedSessionId: true, promptDispatchError: 'agent busy' } }),
    ROUTE_PATHS.dispatch,
    { kind: 'pack', packId: failedFixture.pack.id },
  )
  assertFailure(failed, 502, /agent busy/)
  assert.equal(usageRowOf(failedFixture.store, failedFixture.pack.id), undefined, '502 不得记 dispatched')

  const installOnly = {
    items: [{ id: 'install-web', kind: 'install', title: '安装联网插件', effect: '补齐联网能力', evidence: { source: 'catalog', refs: ['dsh-websearch'] } }],
    generatedAt: NOW_ISO,
  }
  const installStore = createFakeStore({ proposals: installOnly })
  const previewed = await call(makeDeps({ store: installStore }), ROUTE_PATHS.preview, { ids: ['install-web'] })
  assert.equal(previewed.status, 200, JSON.stringify(previewed.json))
  assert.equal(installStore.docs.has('packUsage'), false, 'install 提案 preview 不得计数')
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-usage-'))
  cleanup.push(home)
  const applied = await call(makeDeps({ store: installStore, home }), ROUTE_PATHS.apply, { ids: ['install-web'] })
  assert.equal(applied.status, 200, JSON.stringify(applied.json))
  assert.equal(installStore.docs.has('packUsage'), false, 'install 提案 apply 不得计数')
})

test('packUsage：POST pipeline 一次写 built + previewed（一键整理也计数）', async () => {
  const store = createFakeStore({ map: sampleMap() })
  const deps = makeDeps({ store, catalog: async () => ({ entries: [], stale: false, error: null }) })
  const response = await call(deps, ROUTE_PATHS.pipeline, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const row = usageRowOf(store, response.json.pack.id)
  assert.deepEqual(row, {
    id: response.json.pack.id,
    built: 1,
    previewed: 1,
    applied: 0,
    drafted: 0,
    dispatched: 0,
    lastUsedAt: NOW_ISO,
  })
})

test('packUsage：计数写失败只追加 warning，五个入口仍 200 且主结果不变', async () => {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-usage-'))
  cleanup.push(home)
  const store = createFakeStore({ map: sampleMap(), proposals: sampleProposals() })
  store.writeErrors.packUsage = 'disk boom'
  const deps = makeDeps({ store, home, hostOptions: { adoptPlannedSessionId: true } })

  const packed = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(packed.status, 200, JSON.stringify(packed.json))
  assert.match(packed.json.warnings.join('\n'), /用量计数失败/)
  assert.deepEqual(packed.json.pack.tools, ['read'], '主结果不受计数失败影响')
  const pack = packed.json.pack

  const previewed = await call(deps, ROUTE_PATHS.preview, { ids: [pack.id] })
  assert.equal(previewed.status, 200, JSON.stringify(previewed.json))
  assert.match(previewed.json.warnings.join('\n'), /用量计数失败/)

  const drafted = await call(deps, ROUTE_PATHS.draft, { kind: 'dispatch', packId: pack.id })
  assert.equal(drafted.status, 200, JSON.stringify(drafted.json))
  assert.match(drafted.json.warnings.join('\n'), /用量计数失败/)

  const applied = await call(deps, ROUTE_PATHS.apply, { ids: [pack.id] })
  assert.equal(applied.status, 200, JSON.stringify(applied.json))
  assert.match(applied.json.warnings.join('\n'), /用量计数失败/)

  const dispatched = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id })
  assert.equal(dispatched.status, 200, JSON.stringify(dispatched.json))
  assert.match(dispatched.json.warnings.join('\n'), /用量计数失败/)
  assert.equal(store.docs.has('packUsage'), false, '写失败不得留下半成品文档')
})

test('packUsage：超过 100 条时按上限淘汰最旧并返回 warning，文档保持 100 条', async () => {
  const items = Array.from({ length: 100 }, (_, index) => ({
    id: 'pack-old-' + String(index),
    built: 1,
    previewed: 0,
    applied: 0,
    drafted: 0,
    dispatched: 0,
    lastUsedAt: new Date(NOW.getTime() - (1000 + index) * 1000).toISOString(),
  }))
  const store = createFakeStore({ map: sampleMap(), packUsage: { items } })
  const packed = await call(makeDeps({ store }), ROUTE_PATHS.pack, { stageIds: ['understand'], title: '研发包' })
  assert.equal(packed.status, 200, JSON.stringify(packed.json))
  assert.match(packed.json.warnings.join('\n'), /超过上限 100 条/)
  const doc = store.docs.get('packUsage')
  assert.equal(doc.items.length, 100)
  assert.ok(doc.items.some((row) => row.id === packed.json.pack.id), '新事件对应的行必须保留')
})

/* --------------------------------------------------- stow_status 两档形状 */

test('registerTools（档位 off）：stow_status 保持旧形状，不带 delegateMode/latestPack/nextAction', async () => {
  const tools = registerTools({ deps: makeDeps() })
  const status = await tools.find((tool) => tool.name === 'stow_status').handler({})
  assert.deepEqual(Object.keys(status).sort(), [
    'hasMap',
    'lastScanAt',
    'plugins',
    'proposals',
    'selections',
    'skills',
    'tools',
    'unusedTools',
    'usageUnknown',
    'warnings',
  ])
  assert.equal('delegateMode' in status, false)
  assert.equal('latestPack' in status, false)
  assert.equal('nextAction' in status, false)
})

test('registerTools（档位 force）：stow_status 增加 delegateMode/latestPack/nextAction，指向最近一份清单', async () => {
  const { newer, packs } = forcePackFixture()
  const store = createFakeStore({ settings: settingsDoc('force'), packs })
  const status = await registerTools({ deps: makeDeps({ store }) }).find((tool) => tool.name === 'stow_status').handler({})
  assert.equal(status.delegateMode, 'force')
  assert.equal(status.latestPack.id, newer.id, 'latestPack 是 createdAt 最新的一份')
  assert.equal(typeof status.nextAction, 'string')
  assert.match(status.nextAction, /原生子代理/)
  assert.match(status.nextAction, /不受影响/)
  assert.match(status.nextAction, new RegExp(newer.id))
  assert.match(status.nextAction, /可省略 packId|默认取最近一份/)
  assert.match(status.nextAction, /stow_brief/, 'force nextAction 必须指向 stow_brief 查看执行简报')
})

test('registerTools（档位 force）：还没有清单时 nextAction 指导先生成，并说明只约束归置入口', async () => {
  const store = createFakeStore({ settings: settingsDoc('force') })
  const status = await registerTools({ deps: makeDeps({ store }) }).find((tool) => tool.name === 'stow_status').handler({})
  assert.equal(status.delegateMode, 'force')
  assert.equal(status.latestPack, null)
  assert.match(status.nextAction, /还没有装配清单/)
  assert.match(status.nextAction, /stow_pack_build/)
  assert.match(status.nextAction, /stow_brief/, '无清单分支的 nextAction 也必须提到 stow_brief')
  assert.match(status.nextAction, /原生子代理/)
  assert.match(status.nextAction, /不受影响/)
})

test('registerTools（档位 force）：packs 文档损坏时 status 仍 200（不抛错），latestPack=null + warning', async () => {
  const store = createFakeStore({ settings: settingsDoc('force'), packs: { packs: [{ id: 1 }] } })
  const status = await registerTools({ deps: makeDeps({ store }) }).find((tool) => tool.name === 'stow_status').handler({})
  assert.equal(status.delegateMode, 'force')
  assert.equal(status.latestPack, null)
  assert.match(status.warnings.join('\n'), /装配清单状态格式不符/)
})

/* --------------------------------------------------- 强制档：draft / dispatch */

test('POST draft（force）：没有清单 → 400 PACK_REQUIRED，即使有 scan 也不回落到扫描草稿', async () => {
  const store = createFakeStore({ settings: settingsDoc('force'), scan: sampleScan() })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch' })
  assertFailure(response, 400, /装配清单/)
  assert.equal(response.json.code, 'PACK_REQUIRED')
  assert.deepEqual(store.writes, [], 'PACK_REQUIRED 不得写任何文档')
})

test('POST draft（force）：packId 缺省取最近一份并记 drafted；显式旧 packId 仍按显式；未知 packId 仍 PACK_NOT_FOUND', async () => {
  const { older, newer, packs } = forcePackFixture()
  const store = createFakeStore({ settings: settingsDoc('force'), packs })
  const deps = makeDeps({ store })
  const latest = await call(deps, ROUTE_PATHS.draft, { kind: 'dispatch' })
  assert.equal(latest.status, 200, JSON.stringify(latest.json))
  assert.ok(latest.json.text.startsWith('归置装配清单派单：' + newer.title), latest.json.text)
  assert.ok(latest.json.text.includes('阶段：deliver'), latest.json.text)
  assert.equal(latest.json.text.includes(older.title), false, '缺省取最近一份，不是旧清单')
  assert.equal(usageRowOf(store, newer.id).drafted, 1, 'force 缺省路径也记 drafted')

  const explicit = await call(deps, ROUTE_PATHS.draft, { kind: 'dispatch', packId: older.id })
  assert.equal(explicit.status, 200, JSON.stringify(explicit.json))
  assert.ok(explicit.json.text.startsWith('归置装配清单派单：' + older.title))

  const unknown = await call(deps, ROUTE_PATHS.draft, { kind: 'dispatch', packId: 'pack-nope' })
  assertFailure(unknown, 400, /装配清单/)
  assert.equal(unknown.json.code, 'PACK_NOT_FOUND')
})

test('POST draft（force）：packs 文档损坏 → 400 PACKS_INVALID，不静默当成无清单', async () => {
  const store = createFakeStore({ settings: settingsDoc('force'), packs: { packs: [{ id: 1 }] } })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.draft, { kind: 'dispatch' })
  assertFailure(response, 400, /装配清单/)
  assert.equal(response.json.code, 'PACKS_INVALID')
})

test('POST dispatch（force）：kind=map 仍 FORCE_REQUIRES_PACK，独立只读 sources 允许派发', async () => {
  const { packs } = forcePackFixture()
  const store = createFakeStore({ settings: settingsDoc('force'), packs, selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map' })
  assertFailure(response, 400, /强制/)
  assert.equal(response.json.code, 'FORCE_REQUIRES_PACK')
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
  assert.equal(deps.host.dispatchCalls.length, 0)
  const sources = await call(deps, ROUTE_PATHS.dispatch, { kind: 'sources' })
  assert.equal(sources.status, 200, JSON.stringify(sources.json))
  assert.equal(sources.json.dispatch.kind, 'sources')
  assert.equal(deps.host.dispatchState.sessionsCreated, 1)
  assert.equal(deps.host.toolFace.prepared.length, 0)
  assert.equal(store.docs.has('packUsage'), false)
})

test('POST dispatch（force）：packId 缺省取最近一份并记 dispatched；无清单 → PACK_REQUIRED；显式未知 → PACK_NOT_FOUND', async () => {
  const { newer, packs } = forcePackFixture()
  const store = createFakeStore({ settings: settingsDoc('force'), packs })
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  const latest = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack' })
  assert.equal(latest.status, 200, JSON.stringify(latest.json))
  assert.equal(latest.json.dispatch.kind, 'pack')
  assert.ok(deps.host.dispatchCalls[0].text.includes(newer.title), 'worker prompt 使用最近一份清单')
  assert.equal(usageRowOf(store, newer.id).dispatched, 1)
  assert.equal(store.docs.get('dispatch').kind, 'pack')

  const unknown = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: 'pack-nope' })
  assertFailure(unknown, 400, /装配清单/)
  assert.equal(unknown.json.code, 'PACK_NOT_FOUND')

  const empty = await call(makeDeps({ store: createFakeStore({ settings: settingsDoc('force') }) }), ROUTE_PATHS.dispatch, { kind: 'pack' })
  assertFailure(empty, 400, /装配清单/)
  assert.equal(empty.json.code, 'PACK_REQUIRED')
})

/* --------------------------------------------------- dispatch.task（§5.7） */

test('POST dispatch：kind="map" 携带 task → 400 TASK_ONLY_FOR_PACK，且不建会话', async () => {
  const store = createFakeStore({ scan: sampleScan(), selections: { selected: ['dev'], custom: '' } })
  const deps = makeDeps({ store })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'map', task: '做点什么' })
  assertFailure(response, 400, /只适用于 kind="pack"|task/)
  assert.equal(response.json.code, 'TASK_ONLY_FOR_PACK')
  assert.equal(deps.host.dispatchState.sessionsCreated, 0)
  assert.equal(deps.host.dispatchCalls.length, 0)
})

test('POST dispatch：task 非字符串 → 400 TASK_INVALID；trim 空视为未给且 prompt 与旧输出逐字节一致', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  for (const task of [42, null, true, {}, ['x']]) {
    const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id, task })
    assertFailure(response, 400, /task/)
    assert.equal(response.json.code, 'TASK_INVALID', JSON.stringify(task))
  }
  assert.equal(deps.host.dispatchCalls.length, 0, '非法 task 不得投递')

  const blank = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id, task: '   \n\t ' })
  assert.equal(blank.status, 200, JSON.stringify(blank.json))
  assert.equal(deps.host.dispatchCalls[0].text, buildPackWorkerPrompt(pack), 'trim 空的 task 必须与旧 prompt 逐字节一致')
  assert.equal(deps.host.dispatchCalls[0].text.includes('## 具体任务'), false)
})

test('POST dispatch：给 task 时 worker prompt 含「## 具体任务」且在「## 装配清单」之前', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  const task = '实现第四屏清单页，并补齐静态文案断言。'
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id, task })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const promptText = deps.host.dispatchCalls[0].text
  assert.ok(promptText.includes('## 具体任务'), promptText)
  assert.ok(promptText.includes(task))
  assert.ok(promptText.indexOf('## 具体任务') < promptText.indexOf('## 装配清单'))
  assert.equal(promptText.replace('## 具体任务\n' + task + '\n\n', ''), buildPackWorkerPrompt(pack), '除任务段外与旧 prompt 逐字节一致')
  assert.deepEqual(response.json.warnings, [], '正常 task 不产生 warning')
})

test('POST dispatch：task 超过 2000 Unicode 码点 → 按码点截断 + warning（不静默）', async () => {
  const { pack, store } = packDispatchFixture()
  const deps = makeDeps({ store, hostOptions: { adoptPlannedSessionId: true } })
  const response = await call(deps, ROUTE_PATHS.dispatch, { kind: 'pack', packId: pack.id, task: '😀'.repeat(2100) })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  const expected = '😀'.repeat(2000)
  const promptText = deps.host.dispatchCalls[0].text
  assert.ok(promptText.includes(expected), '前 2000 个码点必须保留')
  assert.equal(promptText.includes(expected + '😀'), false, '第 2001 个码点不得进入 prompt')
  assert.match(response.json.warnings.join('\n'), /2000/)
  assert.match(response.json.warnings.join('\n'), /截断/)
})

test('TOOL_SPECS：stow_dispatch.task 是可选 string，描述写 2000 码点 / 仅 pack / 强制档边界', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const task = byName.get('stow_dispatch').parameters.task
  assert.ok(task !== undefined, 'stow_dispatch 必须暴露 task 参数（§5.7）')
  assert.equal(task.type, 'string')
  assert.equal(Object.hasOwn(task, 'required'), false, '可选参数必须省略 required')
  assert.match(task.description, /2000/)
  assert.match(task.description, /kind="pack"/)
  assert.match(task.description, /TASK_ONLY_FOR_PACK/)
  const spec = byName.get('stow_dispatch')
  assert.match(spec.description, /FORCE_REQUIRES_PACK/)
  assert.match(spec.description, /PACK_REQUIRED/)
  assert.match(spec.description, /原生子代理与其他插件不受影响/)
})

/* ---------------------------------------------------------------------------
 * 2026-11-28 T5 修复后：state.packs.total / stow_draft.packId 描述（B1/B3）
 * ------------------------------------------------------------------------- */

test('GET state：packs.total 是截断前总数——12 份 → total 12 / items 10；无清单/坏文档 total=0', async () => {
  const packs = Array.from({ length: 12 }, (_, index) => {
    const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '总数清单-' + String(index) })
    return { ...pack, createdAt: new Date(Date.UTC(2026, 10, 26, 8, index)).toISOString() }
  })
  const response = await call(makeDeps({ store: createFakeStore({ packs: { packs } }) }), ROUTE_PATHS.state, {})
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.packs.total, 12, 'total 是截断前的清单总数')
  assert.equal(response.json.packs.items.length, 10, 'items 最多 10 条（设计 §5.4）')
  assert.ok(response.json.packs.items.length <= 10)
  assert.equal(response.json.packs.total > response.json.packs.items.length, true, '截断时 total 必须大于 items.length')
  const titles = response.json.packs.items.map((item) => item.title)
  assert.equal(titles[0], '总数清单-11', 'items 第一条是最新一份')
  assert.equal(titles[titles.length - 1], '总数清单-2', 'items 只保留最近 10 条（丢掉最旧的两份）')
  for (const store of [createFakeStore(), createFakeStore({ packs: { packs: [{ id: 1 }] } })]) {
    const degraded = await call(makeDeps({ store }), ROUTE_PATHS.state, {})
    assert.equal(degraded.status, 200)
    assert.deepEqual(degraded.json.packs, { items: [], total: 0 }, '无清单/坏文档降级 total=0')
  }
})

test('GET packs（P1-4）：返回全部 >10 份清单摘要（仅摘要，不写状态），同时 GET state 保持最多 10 条', async () => {
  const packs = Array.from({ length: 12 }, (_, index) => {
    const pack = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '全量摘要-' + String(index) })
    return { ...pack, createdAt: new Date(Date.UTC(2026, 10, 26, 8, index)).toISOString() }
  })
  const packUsage = {
    items: [{ id: packs[11].id, built: 2, previewed: 1, applied: 0, drafted: 0, dispatched: 0, lastUsedAt: NOW_ISO }],
  }
  const store = createFakeStore({ packs: { packs }, packUsage })
  const deps = makeDeps({ store })

  const stateRes = await call(deps, ROUTE_PATHS.state, {})
  assert.equal(stateRes.status, 200)
  assert.equal(stateRes.json.packs.total, 12)
  assert.equal(stateRes.json.packs.items.length, 10, 'GET state 仍保持 10 条截断')

  const packsRes = await call(deps, ROUTE_PATHS.packs, {})
  assert.equal(packsRes.status, 200, JSON.stringify(packsRes.json))
  assert.equal(packsRes.json.total, 12)
  assert.equal(packsRes.json.items.length, 12, 'GET packs 返回全量 12 条摘要')
  assert.equal(packsRes.json.items[0].title, '全量摘要-11', '最新一份排第一')
  assert.equal(packsRes.json.items[11].title, '全量摘要-0', '最旧一份排最后')
  assert.equal(packsRes.json.items[0].usage.built, 2)
  for (const item of packsRes.json.items) {
    assert.equal(Object.hasOwn(item, 'rows'), false, 'GET packs 只返回摘要，不得返回完整 pack rows')
    assert.equal(Object.hasOwn(item, 'items'), false, 'GET packs 只返回摘要，不得返回完整 pack items')
  }
  assert.deepEqual(store.writes, [], 'GET packs 只读，不得写任何状态')

  // 空库与损坏文档容错降级
  const emptyRes = await call(makeDeps({ store: createFakeStore() }), ROUTE_PATHS.packs, {})
  assert.equal(emptyRes.status, 200)
  assert.deepEqual(emptyRes.json, { items: [], total: 0 })

  const corruptRes = await call(makeDeps({ store: createFakeStore({ packs: { packs: [{ id: 1 }] } }) }), ROUTE_PATHS.packs, {})
  assert.equal(corruptRes.status, 200)
  assert.equal(corruptRes.json.total, 0)
  assert.deepEqual(corruptRes.json.items, [])
  assert.ok(Array.isArray(corruptRes.json.warnings) && corruptRes.json.warnings.length > 0)
})

test('TOOL_SPECS（B1）：stow_draft.packId 描述写清 off=扫描草稿 / force=最近一份 / 400 PACK_REQUIRED，且无旧错误措辞', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const packId = byName.get('stow_draft').parameters.packId
  assert.equal(packId.type, 'string')
  assert.equal(Object.hasOwn(packId, 'required'), false, '可选参数必须省略 required')
  assert.ok(packId.description.includes('off 档生成扫描草稿'), '必须写明 off 档省略 packId 生成扫描草稿：' + packId.description)
  assert.ok(packId.description.includes('force 档取最近生成的一份清单'), '必须写明 force 档取最近生成的一份：' + packId.description)
  assert.ok(packId.description.includes('400 PACK_REQUIRED'), '必须写明解析不到返回 400 PACK_REQUIRED')
  assert.equal(
    packId.description.includes('省略时按最近生成的一份清单生成派单载荷'),
    false,
    '不得再出现旧的错误措辞（off 档实际是扫描草稿，只有 force 档取最近一份）',
  )
})

test('registerTools（F9）：扫描成功但零工具时 usageUnknown=false（与 client 对齐）', async () => {
  const scan = sampleScan()
  scan.tools = []
  scan.totals.tools = 0
  const tools = registerTools({ deps: makeDeps({ store: createFakeStore({ scan }) }) })
  const status = await tools.find((tool) => tool.name === 'stow_status').handler()
  assert.equal(status.tools, 0)
  assert.equal(status.usageUnknown, false, '没有工具可显示，不算用量未知')
})

/* ---------------------------------------------------------------------------
 * 2026-11-28 T8：stow_brief（只读执行简报，第 11 个业务工具）
 * ------------------------------------------------------------------------- */

test('TOOL_SPECS（stow_brief）：只读简报工具，packId 可选 string，描述写 3000 码点/off 必填/force 缺省', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const spec = byName.get('stow_brief')
  assert.ok(spec !== undefined, 'TOOL_SPECS 必须暴露 stow_brief')
  assert.equal(spec.kind, 'route')
  assert.equal(spec.path, ROUTE_PATHS.brief)
  assert.deepEqual(Object.keys(spec.parameters), ['packId'])
  const packId = spec.parameters.packId
  assert.equal(packId.type, 'string')
  assert.equal(Object.hasOwn(packId, 'required'), false, '可选参数必须省略 required')
  for (const phrase of ['只读', '3000', '20', 'PACK_ID_REQUIRED', 'PACK_REQUIRED']) {
    assert.ok(spec.description.includes(phrase), 'stow_brief 描述缺少「' + phrase + '」：' + spec.description)
  }
})

test('POST brief（off）：显式 packId → 200 {packId,title,mode,text}，只读不写状态、不拍快照', async () => {
  const { pack, store } = packDispatchFixture()
  const response = await call(makeDeps({ store }), ROUTE_PATHS.brief, { packId: pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(Object.keys(response.json).sort(), ['mode', 'packId', 'text', 'title'])
  assert.equal(response.json.packId, pack.id)
  assert.equal(response.json.title, pack.title)
  assert.equal(response.json.mode, 'off')
  assert.ok(response.json.text.startsWith('归置执行简报：' + pack.title), response.json.text)
  assert.ok(response.json.text.includes('- id：' + pack.id))
  assert.ok(response.json.text.includes('当前档位：关闭（默认，归置派单入口不强制带清单）'))
  assert.ok(response.json.text.includes('## 阶段与能力点'))
  assert.deepEqual(store.writes, [], 'brief 只读：不得写任何状态')
  assert.deepEqual(store.snapshots, [], 'brief 不得创建快照')
})

test('POST brief（off）：缺 packId → 400 PACK_ID_REQUIRED（提示 packId/可切强制），不写状态', async () => {
  const { store } = packDispatchFixture()
  const response = await call(makeDeps({ store }), ROUTE_PATHS.brief, {})
  assertFailure(response, 400, /packId/)
  assert.equal(response.json.code, 'PACK_ID_REQUIRED')
  assert.match(response.json.error, /强制/)
  assert.deepEqual(store.writes, [])
})

test('POST brief：未知 packId → 400 PACK_NOT_FOUND；非字符串 → PACK_ID_INVALID；packs 坏 → PACKS_INVALID', async () => {
  const { store } = packDispatchFixture()
  const unknown = await call(makeDeps({ store }), ROUTE_PATHS.brief, { packId: 'pack-nope' })
  assertFailure(unknown, 400, /装配清单/)
  assert.equal(unknown.json.code, 'PACK_NOT_FOUND')
  for (const bad of [42, null, '', '   ', true]) {
    const response = await call(makeDeps({ store }), ROUTE_PATHS.brief, { packId: bad })
    assertFailure(response, 400, /packId/)
    assert.equal(response.json.code, 'PACK_ID_INVALID', JSON.stringify(bad))
  }
  const corrupt = createFakeStore({ packs: { packs: [{ id: 1 }] } })
  const broken = await call(makeDeps({ store: corrupt }), ROUTE_PATHS.brief, { packId: 'pack-x' })
  assertFailure(broken, 400, /装配清单/)
  assert.equal(broken.json.code, 'PACKS_INVALID')
  const missing = await call(makeDeps({ store: createFakeStore() }), ROUTE_PATHS.brief, { packId: 'pack-missing' })
  assertFailure(missing, 400, /装配清单/)
  assert.equal(missing.json.code, 'PACK_NOT_FOUND')
})

test('POST brief（force）：缺省 packId 取最近一份，mode=force 用强制文案；显式 packId 仍按显式', async () => {
  const { older, newer, packs } = forcePackFixture()
  const store = createFakeStore({ settings: settingsDoc('force'), packs })
  const deps = makeDeps({ store })
  const latest = await call(deps, ROUTE_PATHS.brief, {})
  assert.equal(latest.status, 200, JSON.stringify(latest.json))
  assert.equal(latest.json.packId, newer.id, 'force 缺省取 createdAt 最新的一份')
  assert.equal(latest.json.title, newer.title)
  assert.equal(latest.json.mode, 'force')
  assert.ok(latest.json.text.startsWith('归置执行简报：' + newer.title), latest.json.text)
  assert.ok(latest.json.text.includes('当前档位：强制（只约束归置 /draft 与 /dispatch；原生子代理不受影响）'))
  assert.equal(latest.json.text.includes('当前档位：关闭'), false)
  const explicit = await call(deps, ROUTE_PATHS.brief, { packId: older.id })
  assert.equal(explicit.status, 200, JSON.stringify(explicit.json))
  assert.equal(explicit.json.packId, older.id, 'force 档显式 packId 优先于最近一份')
  assert.equal(explicit.json.mode, 'force')
  assert.deepEqual(store.writes, [], 'brief 只读：不得写状态')
})

test('POST brief（force）：还没有清单 → 400 PACK_REQUIRED；settings 坏 → 按 off + warning 处理', async () => {
  const empty = createFakeStore({ settings: settingsDoc('force') })
  const required = await call(makeDeps({ store: empty }), ROUTE_PATHS.brief, {})
  assertFailure(required, 400, /装配清单/)
  assert.equal(required.json.code, 'PACK_REQUIRED')
  assert.deepEqual(empty.writes, [])

  const fixture = packDispatchFixture()
  const store = createFakeStore({ packs: fixture.store.docs.get('packs'), settings: { delegate: { mode: 'prompt' } } })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.brief, { packId: fixture.pack.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.mode, 'off', '坏 settings 不得把简报变成 force 声称')
  assert.ok(response.json.text.includes('当前档位：关闭（默认，归置派单入口不强制带清单）'))
  assert.match(response.json.warnings.join('\n'), /派单档位配置格式不符/)
})

test('registerTools：stow_brief 与 /brief 同一实现（off 缺 packId 抛 400 PACK_ID_REQUIRED）', async () => {
  const { pack, store } = packDispatchFixture()
  const tools = registerTools({ deps: makeDeps({ store }) })
  const shell = tools.find((tool) => tool.name === 'stow_brief')
  assert.ok(shell !== undefined, 'registerTools 必须注册 stow_brief')
  const result = await shell.handler({ packId: pack.id })
  assert.equal(result.packId, pack.id)
  assert.equal(result.mode, 'off')
  assert.ok(result.text.startsWith('归置执行简报：'), result.text)
  await assert.rejects(shell.handler({}), (error) => {
    assert.equal(error.status, 400)
    assert.equal(error.payload.code, 'PACK_ID_REQUIRED')
    return true
  })
  assert.deepEqual(store.writes, [], 'brief 工具只读')
})

/* ---------------------------------------------------------------------------
 * T13（2026-11-29）：/pack 分项裁剪 capabilityIds + /pack-delete 删除清单
 * ------------------------------------------------------------------------- */

/** A D7 map with two stages, two capabilities each (T13 capability filtering). */
function capabilityMap() {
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

/**
 * Two stored packs (A/B) with matching proposals + usage rows, both exported as
 * home/packs/<id>.json, plus an installed skill file for A (must survive delete).
 */
async function packDeleteFixture() {
  const home = await mkdtemp(join(tmpdir(), 'guizhi-routes-delete-'))
  cleanup.push(home)
  const packA = buildPack({ map: sampleMap(), stageIds: ['understand'], title: '待删清单' })
  const packB = buildPack({ map: sampleMap(), stageIds: ['deliver'], title: '保留清单' })
  const proposal = (pack, refs) => ({ id: pack.id, kind: 'pack', title: pack.title, effect: '导出装配清单 ' + pack.title, evidence: { source: 'map', refs } })
  const usageRow = (id) => ({ id, built: 1, previewed: 0, applied: 0, drafted: 0, dispatched: 0, lastUsedAt: NOW_ISO })
  const store = createFakeStore({
    packs: { packs: [packA, packB] },
    proposals: { items: [proposal(packA, ['understand']), proposal(packB, ['deliver'])], generatedAt: NOW_ISO },
    packUsage: { items: [usageRow(packA.id), usageRow(packB.id)] },
  })
  const exportedA = join(home, 'packs', packA.id + '.json')
  const exportedB = join(home, 'packs', packB.id + '.json')
  await mkdir(join(home, 'packs'), { recursive: true })
  await writeFile(exportedA, JSON.stringify(packA), 'utf8')
  await writeFile(exportedB, JSON.stringify(packB), 'utf8')
  const skillPath = join(home, 'skills', 'stow-' + packA.id, 'SKILL.md')
  await mkdir(join(home, 'skills', 'stow-' + packA.id), { recursive: true })
  await writeFile(skillPath, '# 已安装技能\n', 'utf8')
  return { home, store, deps: makeDeps({ store, home }), packA, packB, exportedA, exportedB, skillPath }
}

test('TOOL_SPECS（T13）：stow_pack_build.capabilityIds 可选数组；stow_pack_delete 参数/并发标记/描述', () => {
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const capabilityIds = byName.get('stow_pack_build').parameters.capabilityIds
  assert.equal(capabilityIds.type, 'array')
  assert.equal(Object.hasOwn(capabilityIds, 'required'), false, '可选参数必须省略 required')
  assert.match(capabilityIds.description, /省略表示全部/)
  assert.match(byName.get('stow_pack_build').description, /capabilityIds/)
  const spec = byName.get('stow_pack_delete')
  assert.ok(spec !== undefined, 'TOOL_SPECS 必须暴露 stow_pack_delete')
  assert.equal(spec.kind, 'route')
  assert.equal(spec.path, ROUTE_PATHS.packDelete)
  assert.equal(spec.concurrencySafe, false, '删除是破坏性写操作，不得标记并发安全')
  assert.deepEqual(Object.keys(spec.parameters), ['packId'])
  assert.equal(spec.parameters.packId.type, 'string')
  assert.equal(spec.parameters.packId.required, true)
  for (const phrase of ['快照', '不删除', 'PACK_ID_INVALID', 'PACK_NOT_FOUND']) {
    assert.ok(spec.description.includes(phrase), 'stow_pack_delete 描述缺少「' + phrase + '」：' + spec.description)
  }
})

test('POST pack（T13）：capabilityIds 分项裁剪生效——rows/tools/stageIds 都按选中能力点收敛', async () => {
  const map = capabilityMap()
  assert.deepEqual(schemas.map.validate(map), { ok: true, errors: [] })
  const store = createFakeStore({ map })
  const response = await call(makeDeps({ store }), ROUTE_PATHS.pack, {
    stageIds: ['understand', 'deliver'],
    title: '分项包',
    capabilityIds: ['read-code', 'review'],
  })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(response.json.pack.rows.map((row) => row.capabilityId), ['read-code', 'review'], 'rows 只含选中能力点')
  assert.deepEqual(response.json.pack.stageIds, ['understand', 'deliver'])
  assert.deepEqual(response.json.pack.tools, ['read', 'grep'], '部分选择的阶段不并入 stage.tools')
  assert.deepEqual(response.json.pack.skills, ['brainstorming', 'review-skill'])
  assert.deepEqual(response.json.proposal.evidence.refs, ['understand', 'deliver'])
  assert.deepEqual(schemas.pack.validate(response.json.pack), { ok: true, errors: [] })
  assert.deepEqual(store.docs.get('packs').packs[0], response.json.pack, '落盘的 pack 就是裁剪后的包')
  assert.deepEqual(store.docs.get('proposals').items.map((item) => item.id), [response.json.pack.id])
})

test('POST pack（T13）：capabilityIds 全量列举与省略一致；零能力点阶段保留、有能力点却全不选的阶段丢弃', async () => {
  const map = capabilityMap()
  const legacy = await call(makeDeps({ store: createFakeStore({ map }) }), ROUTE_PATHS.pack, {
    stageIds: ['understand', 'deliver'],
    title: '对照包',
  })
  const explicitAll = await call(makeDeps({ store: createFakeStore({ map }) }), ROUTE_PATHS.pack, {
    stageIds: ['understand', 'deliver'],
    title: '对照包',
    capabilityIds: ['read-code', 'analyze', 'write-doc', 'review'],
  })
  assert.equal(legacy.status, 200, JSON.stringify(legacy.json))
  assert.equal(explicitAll.status, 200, JSON.stringify(explicitAll.json))
  const strip = (pack) => {
    const { createdAt, ...rest } = pack
    return rest
  }
  assert.deepEqual(strip(explicitAll.json.pack), strip(legacy.json.pack), '全选等价于省略 capabilityIds')

  // sampleMap：understand 有 2 个能力点、deliver 没有能力点 → 零能力点阶段没有可勾选的
  // 分项，保留（与省略 capabilityIds 的旧行为一致），只是它的能力点不产生 rows。
  const zeroCap = await call(makeDeps({ store: createFakeStore({ map: sampleMap() }) }), ROUTE_PATHS.pack, {
    stageIds: ['understand', 'deliver'],
    title: '零能力点阶段',
    capabilityIds: ['read-code'],
  })
  assert.equal(zeroCap.status, 200, JSON.stringify(zeroCap.json))
  assert.deepEqual(zeroCap.json.pack.stageIds, ['understand', 'deliver'], '零能力点阶段保留（没有可勾选分项，等价旧行为）')
  assert.deepEqual(zeroCap.json.pack.rows.map((row) => row.capabilityId), ['read-code'])

  // capabilityMap：deliver 有 2 个能力点但都没选 → 整个阶段从 stageIds 丢弃。
  const dropped = await call(makeDeps({ store: createFakeStore({ map: capabilityMap() }) }), ROUTE_PATHS.pack, {
    stageIds: ['understand', 'deliver'],
    title: '丢阶段',
    capabilityIds: ['read-code'],
  })
  assert.equal(dropped.status, 200, JSON.stringify(dropped.json))
  assert.deepEqual(dropped.json.pack.stageIds, ['understand'], '有能力点却全不选的阶段从 stageIds 丢弃')
  assert.deepEqual(dropped.json.pack.rows.map((row) => row.capabilityId), ['read-code'])
})

test('POST pack（T13）：非法 capabilityIds → 400，且不写 packs / proposals / 用量', async () => {
  const map = capabilityMap()
  const store = createFakeStore({ map })
  const deps = makeDeps({ store })
  const cases = [
    [{ stageIds: ['understand'], title: 't', capabilityIds: ['nope'] }, /不存在于所选阶段中/],
    [{ stageIds: ['understand'], title: 't', capabilityIds: ['review'] }, /不存在于所选阶段中/],
    [{ stageIds: ['understand'], title: 't', capabilityIds: [] }, /空数组/],
    [{ stageIds: ['understand'], title: 't', capabilityIds: 'read-code' }, /字符串数组/],
    [{ stageIds: ['understand'], title: 't', capabilityIds: [42] }, /非空字符串/],
    [{ stageIds: ['understand'], title: 't', capabilityIds: ['   '] }, /非空字符串/],
  ]
  for (const [body, pattern] of cases) {
    const response = await call(deps, ROUTE_PATHS.pack, body)
    assertFailure(response, 400, pattern)
  }
  assert.deepEqual(store.writes, [], '非法 capabilityIds 不得写任何状态')
})

test('POST pack：响应 existed 反映是否覆盖同一确定性 id（面板据此显示新增/更新）', async () => {
  const store = createFakeStore({ map: sampleMap() })
  const deps = makeDeps({ store })
  const first = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '同标题同阶段' })
  assert.equal(first.status, 200, JSON.stringify(first.json))
  assert.equal(first.json.existed, false, '首次生成必须是新增')
  const second = await call(deps, ROUTE_PATHS.pack, { stageIds: ['understand'], title: '同标题同阶段' })
  assert.equal(second.status, 200, JSON.stringify(second.json))
  assert.equal(second.json.pack.id, first.json.pack.id, '同标题 + 同阶段复用同一确定性 id')
  assert.equal(second.json.existed, true, '同 id 再次生成必须是更新')
  assert.equal(store.docs.get('packs').packs.length, 1, '更新不得新增第二份')
})

test('POST pack-delete：先快照再删 packs/提案/用量/导出 JSON；保留已安装技能，返回六字段', async () => {
  const { store, deps, packA, packB, exportedA, exportedB, skillPath } = await packDeleteFixture()
  const response = await call(deps, ROUTE_PATHS.packDelete, { packId: packA.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.deepEqual(Object.keys(response.json).sort(), ['deleted', 'exportedFileDeleted', 'packId', 'proposalsRemoved', 'snapshotId', 'usageRemoved'])
  assert.deepEqual(response.json, {
    deleted: true,
    packId: packA.id,
    snapshotId: 'snap-001',
    proposalsRemoved: true,
    usageRemoved: true,
    exportedFileDeleted: true,
  })
  assert.equal(store.snapshots.length, 1, '删除前必须且只能建一次快照')
  const snapTag = store.snapshots[0].tag ?? (store.calls.find((entry) => entry.kind === 'snapshot') ?? {}).tag
  assert.equal(snapTag, 'delete-pack', '快照 tag 必须是 delete-pack')
  assert.deepEqual(store.docs.get('packs').packs.map((pack) => pack.id), [packB.id])
  assert.deepEqual(store.docs.get('proposals').items.map((item) => item.id), [packB.id])
  assert.deepEqual(store.docs.get('packUsage').items.map((row) => row.id), [packB.id])
  assert.deepEqual(store.writes.map((write) => write.name), ['packs', 'proposals', 'packUsage'], '固定写序：packs → proposals → packUsage')
  await assert.rejects(stat(exportedA), { code: 'ENOENT' })
  assert.equal((await stat(exportedB)).isFile(), true, '其他已导出包不受影响')
  assert.equal(await readFile(skillPath, 'utf8'), '# 已安装技能\n', '已安装技能不删除（回滚是撤销方式）')
  const again = await call(deps, ROUTE_PATHS.packDelete, { packId: packA.id })
  assertFailure(again, 400, /没有找到装配清单/)
  assert.equal(again.json.code, 'PACK_NOT_FOUND')
  assert.equal(store.snapshots.length, 1, '失败分支不得再建快照')
})

test('POST pack-delete：packId 缺失/非字符串/空白 → 400 PACK_ID_INVALID，不写状态不建快照', async () => {
  const { store, deps } = await packDeleteFixture()
  for (const body of [{}, { packId: 42 }, { packId: '' }, { packId: '   ' }, { packId: null }]) {
    const response = await call(deps, ROUTE_PATHS.packDelete, body)
    assertFailure(response, 400, /packId/)
    assert.equal(response.json.code, 'PACK_ID_INVALID', JSON.stringify(body))
  }
  assert.deepEqual(store.writes, [])
  assert.deepEqual(store.snapshots, [])
})

test('POST pack-delete：未知 packId → PACK_NOT_FOUND；packs 缺失/坏、proposals 坏都在快照前拒绝', async () => {
  const { store, deps } = await packDeleteFixture()
  const unknown = await call(deps, ROUTE_PATHS.packDelete, { packId: 'pack-nope' })
  assertFailure(unknown, 400, /没有找到装配清单/)
  assert.equal(unknown.json.code, 'PACK_NOT_FOUND')
  assert.deepEqual(store.writes, [])
  assert.deepEqual(store.snapshots, [])

  const missing = createFakeStore()
  const missingResponse = await call(makeDeps({ store: missing }), ROUTE_PATHS.packDelete, { packId: 'pack-x' })
  assertFailure(missingResponse, 400, /还没有装配清单/)
  assert.equal(missingResponse.json.code, 'PACK_NOT_FOUND')
  assert.deepEqual(missing.writes, [])

  const badPacks = createFakeStore({ packs: { packs: [{ id: 1 }] } })
  const badPacksResponse = await call(makeDeps({ store: badPacks }), ROUTE_PATHS.packDelete, { packId: 'pack-x' })
  assertFailure(badPacksResponse, 400, /装配清单存储格式不符/)
  assert.equal(badPacksResponse.json.code, 'PACKS_INVALID')
  assert.deepEqual(badPacks.writes, [])
  assert.deepEqual(badPacks.snapshots, [])

  const fixture = await packDeleteFixture()
  fixture.store.docs.set('proposals', { items: [{ id: 1 }] })
  const badProposals = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assertFailure(badProposals, 400, /提案数据格式不符/)
  assert.equal(badProposals.json.code, 'PROPOSALS_INVALID')
  assert.deepEqual(fixture.store.writes, [], 'proposals 坏必须在快照/写入前拒绝')
  assert.deepEqual(fixture.store.snapshots, [], 'proposals 坏不得建快照')
})

test('POST pack-delete：packUsage 坏 → 200 + warning，usageRemoved=false，状态删除仍生效', async () => {
  const fixture = await packDeleteFixture()
  fixture.store.docs.set('packUsage', { items: [{ id: 'x' }] })
  const response = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.deleted, true)
  assert.equal(response.json.usageRemoved, false)
  assert.equal(response.json.proposalsRemoved, true)
  assert.match(response.json.warnings.join('\n'), /用量记录格式不符/)
  assert.deepEqual(fixture.store.docs.get('packs').packs.map((pack) => pack.id), [fixture.packB.id], '状态删除仍生效')
  assert.deepEqual(fixture.store.docs.get('packUsage'), { items: [{ id: 'x' }] }, '坏用量文档不被覆盖')
})

test('POST pack-delete：缺少 home → 200 + warning，exportedFileDeleted=false（状态删除仍生效）', async () => {
  const fixture = await packDeleteFixture()
  const deps = makeDeps({ store: fixture.store })
  assert.equal('home' in deps, false)
  const response = await call(deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.deleted, true)
  assert.equal(response.json.exportedFileDeleted, false)
  assert.match(response.json.warnings.join('\n'), /缺少数据根 home/)
  assert.equal((await stat(fixture.exportedA)).isFile(), true, '没有 home 时导出文件保持原样')
})

test('POST pack-delete：导出文件不存在 → 200 exportedFileDeleted=false；proposals 缺失 → proposalsRemoved=false', async () => {
  const fixture = await packDeleteFixture()
  await rm(fixture.exportedA, { force: true })
  fixture.store.docs.delete('proposals')
  const response = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.exportedFileDeleted, false)
  assert.equal(response.json.proposalsRemoved, false)
  assert.equal(response.json.usageRemoved, true)
  assert.deepEqual(fixture.store.writes.map((write) => write.name), ['packs', 'packUsage'], '没有提案变更时不写 proposals')
})

test('POST pack-delete：packUsage 写失败 → 200 + warning，状态删除仍生效', async () => {
  const fixture = await packDeleteFixture()
  fixture.store.writeErrors.packUsage = 'disk boom'
  const response = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.deleted, true)
  assert.equal(response.json.usageRemoved, false)
  assert.match(response.json.warnings.join('\n'), /删除装配清单用量记录失败/)
  assert.deepEqual(fixture.store.docs.get('packs').packs.map((pack) => pack.id), [fixture.packB.id], '状态删除仍生效')
  assert.ok(
    fixture.store.docs.get('packUsage').items.some((row) => row.id === fixture.packA.id),
    '用量写失败不得覆盖原用量文档',
  )
})

test('POST pack-delete：导出文件删除抛错 → 200 + warning，状态删除仍生效', async () => {
  const fixture = await packDeleteFixture()
  await rm(fixture.exportedA, { force: true })
  await mkdir(fixture.exportedA)
  const response = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assert.equal(response.status, 200, JSON.stringify(response.json))
  assert.equal(response.json.exportedFileDeleted, false)
  assert.match(response.json.warnings.join('\n'), /删除已导出的装配清单 JSON 文件失败/)
  assert.deepEqual(fixture.store.docs.get('packs').packs.map((pack) => pack.id), [fixture.packB.id], '状态删除仍生效')
})

test('POST pack-delete：快照失败 → 500 SNAPSHOT_FAILED 且零写入', async () => {
  const fixture = await packDeleteFixture()
  fixture.store.snapshot = async () => {
    throw new Error('disk boom')
  }
  const response = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assertFailure(response, 500, /创建删除快照失败/)
  assert.equal(response.json.code, 'SNAPSHOT_FAILED')
  assert.deepEqual(fixture.store.writes, [], '快照失败不得写任何状态')
})

test('POST pack-delete：快照之后 proposals 写失败 → 500 + snapshotId（半删状态可回滚）', async () => {
  const fixture = await packDeleteFixture()
  fixture.store.writeErrors.proposals = 'disk boom'
  const response = await call(fixture.deps, ROUTE_PATHS.packDelete, { packId: fixture.packA.id })
  assertFailure(response, 500, /写入状态「proposals」失败/)
  assert.equal(response.json.code, 'STATE_WRITE_FAILED')
  assert.equal(response.json.snapshotId, 'snap-001', '快照之后失败必须回传 snapshotId，便于回滚')
  assert.deepEqual(fixture.store.writes.map((write) => write.name), ['packs'], '写序：packs 成功、proposals 失败')
})

test('registerTools：stow_pack_delete 与 /pack-delete 同一实现（缺 packId 抛 400 PACK_ID_INVALID）', async () => {
  const fixture = await packDeleteFixture()
  const shell = registerTools({ deps: fixture.deps }).find((tool) => tool.name === 'stow_pack_delete')
  assert.ok(shell !== undefined, 'registerTools 必须注册 stow_pack_delete')
  const result = await shell.handler({ packId: fixture.packA.id })
  assert.equal(result.deleted, true)
  assert.equal(result.packId, fixture.packA.id)
  assert.equal(result.snapshotId, 'snap-001')
  await assert.rejects(shell.handler({}), (error) => {
    assert.equal(error.status, 400)
    assert.equal(error.payload.code, 'PACK_ID_INVALID')
    return true
  })
})

