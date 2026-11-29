import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DISPATCH_KIND_MAP,
  DISPATCH_KIND_PACK,
  DISPATCH_KIND_PRUNE,
  DISPATCH_KIND_SOURCES,
  allowedToolsForPack,
  buildMapPrompt,
  buildPackWorkerPrompt,
  buildPrunePrompt,
  buildSourceScoutPrompt,
  createDispatchRecord,
  deriveDispatchState,
  describeDispatch,
  isSessionMissingError,
} from '../lib/dispatch.js'

const SCAN = { totals: { plugins: 31, tools: 66, skills: 32, unusedTools: 4 }, tools: [{ name: 'read' }], warnings: [] }
const SELECTIONS = { selected: ['dev', 'office'], custom: '' }
const record = createDispatchRecord({ kind: 'map', sessionId: 's1', requestId: 'r1', startedAt: 1000 })

test('buildMapPrompt 携带扫描摘要、场景与 tool 约定', () => {
  const text = buildMapPrompt({ scan: SCAN, selections: SELECTIONS })
  assert.match(text, /stow_map_save/)
  assert.match(text, /31/)
  assert.match(text, /66/)
  assert.match(text, /dev/)
  assert.match(text, /office/)
  assert.match(text, /只读/)
  assert.match(text, /suggestion/)
  assert.match(text, /精简建议/)
  assert.match(text, /redundant/)
})

test('deriveDispatchState: 标记前无 user/message 视为 running', () => {
  const read = { status: 'events', events: [{ seq: 1, time: 1500, type: 'turn/end', data: {} }] }
  assert.equal(deriveDispatchState(record, read, 2000).state, 'running')
})

test('deriveDispatchState: 标记后的 turn/end 判 done', () => {
  const read = {
    status: 'events',
    events: [
      { seq: 1, time: 1500, type: 'user/message', data: { source: { rpcId: 'r1' } } },
      { seq: 2, time: 1600, type: 'turn/start', data: {} },
      { seq: 3, time: 2000, type: 'turn/end', data: {} },
    ],
  }
  const derived = deriveDispatchState(record, read, 2500)
  assert.equal(derived.state, 'done')
  assert.equal(derived.finishedAt, new Date(2000).toISOString())
})

test('deriveDispatchState: 超时 / 失败 / 会话缺失 / 读取失败三态', () => {
  assert.equal(deriveDispatchState(record, { status: 'events', events: [] }, 1000 + 15 * 60 * 1000 + 1).state, 'timeout')
  assert.equal(deriveDispatchState({ ...record, state: 'failed', error: 'boom' }, null, 2000).state, 'failed')
  assert.equal(deriveDispatchState(record, { status: 'missing' }, 2000).state, 'lost')
  const unreadable = deriveDispatchState(record, { status: 'unreadable', error: 'io' }, 2000)
  assert.equal(unreadable.state, 'unknown')
  assert.match(unreadable.error, /io/)
  assert.equal(deriveDispatchState(record, null, 2000).state, 'unknown')
})

test('isSessionMissingError 只把明确的 not-found 判成会话缺失', () => {
  assert.equal(isSessionMissingError({ code: 'session/not-found' }), true)
  assert.equal(isSessionMissingError(new Error('session "x" not found')), true)
  assert.equal(isSessionMissingError(new Error('agent busy')), false)
  assert.equal(isSessionMissingError(null), false)
})

test('describeDispatch 不泄漏 requestId，保留可展示字段', () => {
  const out = describeDispatch(record, { state: 'running' })
  assert.equal(out.state, 'running')
  assert.equal(out.sessionId, 's1')
  assert.equal('requestId' in out, false)
})

/* ------------------------------------------------- S3：pack worker */

/** A stored pack with two stages, duplicate tool names and one skill. */
const PACK = {
  version: 1,
  id: 'pack-abcd1234',
  title: '研发包',
  stageIds: ['understand', 'deliver'],
  rows: [
    { stageId: 'understand', stageTitle: '理解需求', capabilityId: 'read-code', capabilityTitle: '读代码', status: 'have', tools: ['read'], skills: ['brainstorming'] },
    { stageId: 'deliver', stageTitle: '交付', capabilityId: 'ship', capabilityTitle: '交付结果', status: 'missing', tools: [], skills: [] },
  ],
  tools: ['read', 'write', 'read'],
  skills: ['brainstorming'],
  items: [],
  requirements: { appliesAt: 'manual', ownSession: false },
}

test('DISPATCH_KIND_* 常量：map/pack 保持原值，sources/prune 是面板独立类型', () => {
  assert.equal(DISPATCH_KIND_MAP, 'map')
  assert.equal(DISPATCH_KIND_PACK, 'pack')
  assert.equal(DISPATCH_KIND_SOURCES, 'sources')
  assert.equal(DISPATCH_KIND_PRUNE, 'prune')
})

test('buildSourceScoutPrompt：携带场景、缺漏与当前目录，默认要求联网实访和只读边界', () => {
  const text = buildSourceScoutPrompt({
    selections: { selected: ['dev'], custom: '  给研发团队做内部工具  ' },
    map: { stages: [{ id: 'understand', title: '理解需求', capabilities: [{ id: 'read-code', title: '读代码' }, { id: 'web-search', title: '联网搜索', status: 'missing' }] }] },
    sources: { url: '  https://example.com/catalog.json  ' },
  })
  for (const phrase of [
    '研发（dev）',
    '给研发团队做内部工具',
    '理解需求：读代码、联网搜索',
    '理解需求 / 联网搜索',
    'https://example.com/catalog.json',
    '目录源、插件或技能',
    '插件市场或公开仓库',
    '实际访问每个候选',
    '{ format: 1, plugins: [...] }',
    'format 必须是数值 1',
    'plugins 必须是数组',
    '返回 1–3 个候选',
    '实际访问结果',
    '能确认的条目或版本信息',
    '匹配理由',
    '来源与供应链风险',
    '找不到就明确说找不到',
    '不自动保存目录源',
    '不安装插件或技能',
    '不写文件',
    '不改 profile',
    '不调用任何写入工具',
  ]) assert.ok(text.includes(phrase), 'sources prompt 缺少「' + phrase + '」：\n' + text)
})

test('buildSourceScoutPrompt：空场景和空地图也可研究，明确标记缺失上下文', () => {
  const text = buildSourceScoutPrompt()
  assert.ok(text.includes('内置场景：无'))
  assert.ok(text.includes('自定义需求：无'))
  assert.ok(text.includes('尚未保存工作流地图'))
  assert.ok(text.includes('## 当前目录源（仅作线索）\n- 未配置'))
  assert.ok(text.includes('只返回候选建议'))
})

test('buildSourceScoutPrompt：allowInstall=true 才开放本次安装，仍要求宿主能力和回读', () => {
  const text = buildSourceScoutPrompt({ allowInstall: true })
  for (const phrase of ['## 本次授权：允许安装', '宿主现有的插件／技能安装能力', '不得运行候选提供的安装脚本', '不手写 profile', '只读回读确认实际结果', '不自动保存目录源']) {
    assert.ok(text.includes(phrase), '授权安装 prompt 缺少「' + phrase + '」')
  }
  assert.equal(text.includes('## 只读边界'), false)
  assert.equal(text.includes('不安装插件或技能'), false)
})

test('buildPrunePrompt：默认只读，携带冗余建议、真实扫描和保守判断边界', () => {
  const text = buildPrunePrompt({
    selections: { selected: ['dev'], custom: '内部工具' },
    scan: SCAN,
    map: { stages: [{ title: '交付', capabilities: [{ title: '笔记', status: 'redundant', suggestion: '保留现有笔记技能' }] }] },
  })
  for (const phrase of ['研发（dev）', '内部工具', '插件：31', '交付 / 笔记：保留现有笔记技能', '用量未知不等于 0', '依赖不明', '归置自身', '未获得删除授权', '不调用任何写入工具']) {
    assert.ok(text.includes(phrase), '只读精简 prompt 缺少「' + phrase + '」')
  }
  assert.equal(text.includes('## 本次授权：允许删除'), false)
})

test('buildPrunePrompt：allowDelete=true 才允许本次删除，禁止绕过并需回读', () => {
  const text = buildPrunePrompt({ allowDelete: true })
  for (const phrase of ['## 本次授权：允许删除', '宿主现有的卸载／删除能力', '不手改 profile', '不用通用 shell', '没有安全的宿主删除能力', '只读回读确认', '实际删除／跳过／失败结果']) {
    assert.ok(text.includes(phrase), '授权精简 prompt 缺少「' + phrase + '」')
  }
})

test('allowedToolsForPack：去重、排除空串/非字符串，不自动加入 run_code', () => {
  assert.deepEqual(allowedToolsForPack(PACK), ['read', 'write'])
  assert.equal(allowedToolsForPack(PACK).includes('run_code'), false, '不得自动加入 run_code')
  assert.deepEqual(allowedToolsForPack({ tools: ['read', 'read', '', '  ', 42, null, { name: 'x' }] }), ['read'])
  assert.deepEqual(allowedToolsForPack({ tools: [] }), [])
  assert.deepEqual(allowedToolsForPack(null), [])
  assert.deepEqual(allowedToolsForPack({}), [])
})

test('buildPackWorkerPrompt：中性 worker、只使用清单工具、软约束与验收清单', () => {
  const text = buildPackWorkerPrompt(PACK)
  for (const phrase of [
    '归置',
    '派发的 worker',
    '研发包',
    'pack-abcd1234',
    '理解需求',
    'read-code',
    '读代码',
    '交付结果',
    '只使用以下工具',
    'read',
    'write',
    '清单外工具仍可见',
    '不要使用',
    'run_code',
    '验收清单',
    '软约束',
  ]) {
    assert.ok(text.includes(phrase), 'prompt 缺少「' + phrase + '」：\n' + text)
  }
  // 不得包含本机路径或用量信息
  assert.doesNotMatch(text, /[A-Za-z]:[\\/]|\/Users\/|\/home\/|used30d|近 ?30 天|本机路径/)
  assert.doesNotMatch(text, /这个活只需要/)
  // 不得再出现承诺性口径（硬限制 / 裁剪 / 省 token / 受限 worker）
  assert.doesNotMatch(text, /受限 worker|工具面限制|裁剪|硬限制|省 ?token/)
})

test('buildPackWorkerPrompt：空清单仍给出结构化 worker prompt 并写明没有工具', () => {
  const text = buildPackWorkerPrompt({ id: 'pack-empty', title: '空包', stageIds: [], rows: [], tools: [], skills: [] })
  assert.match(text, /空包/)
  assert.match(text, /本装配清单没有工具/)
  assert.match(text, /只使用以下工具/)
  assert.match(text, /软约束/)
  const unknown = buildPackWorkerPrompt(undefined)
  assert.match(unknown, /派发的 worker/)
  assert.doesNotMatch(unknown, /受限 worker/)
})

/* ---------------------------------------------------------------------------
 * 2026-11-28 design §5.7：可选 task 文本
 * ------------------------------------------------------------------------- */

const TASK = '实现清单页第四屏：渲染档位控件与清单摘要，并补齐静态断言测试。'

test('buildPackWorkerPrompt(pack, task)：未给 task 时与旧输出逐字节一致', () => {
  const base = buildPackWorkerPrompt(PACK)
  for (const task of [undefined, null, '', '   ', '\n\t ', 42, {}, ['x'], true]) {
    assert.equal(buildPackWorkerPrompt(PACK, task), base, 'task=' + JSON.stringify(task) + ' 必须与旧 prompt 逐字节一致')
  }
  assert.equal(base.includes('## 具体任务'), false, '未给 task 的 prompt 不得出现「## 具体任务」段')
})

test('buildPackWorkerPrompt(pack, task)：给了 task 就插入「## 具体任务」，且在「## 装配清单」之前', () => {
  const text = buildPackWorkerPrompt(PACK, TASK)
  assert.ok(text.includes('## 具体任务'), text)
  assert.ok(text.includes(TASK), '任务原文必须带进 worker prompt')
  assert.ok(text.includes('## 装配清单'), text)
  assert.ok(text.indexOf('## 具体任务') < text.indexOf('## 装配清单'), '具体任务段必须在装配清单段之前')
  // 除插入的任务段之外，其余字节与旧 prompt 完全一致（不回归旧内容）
  assert.equal(text.replace('## 具体任务\n' + TASK + '\n\n', ''), buildPackWorkerPrompt(PACK))
})

test('buildPackWorkerPrompt(pack, task)：task 先 trim，多行任务原文保留', () => {
  const multiline = '第一行：读代码\n第二行：补测试\n第三行：跑全量'
  const text = buildPackWorkerPrompt(PACK, '  \n' + multiline + '  \n')
  assert.ok(text.includes(multiline), '多行任务必须原样保留（含换行）')
  assert.ok(text.indexOf(multiline) < text.indexOf('## 装配清单'))
  assert.equal(text.includes('## 具体任务\n\n'), false, 'trim 后不得留下空行开头的任务段')
})

test('buildPackWorkerPrompt(pack, task)：空清单也给任务段；纯函数不做长度截断（截断是路由职责）', () => {
  const empty = { id: 'pack-empty', title: '空包', stageIds: [], rows: [], tools: [], skills: [] }
  const text = buildPackWorkerPrompt(empty, TASK)
  assert.ok(text.includes('## 具体任务'))
  assert.ok(text.includes(TASK))
  assert.ok(text.includes('本装配清单没有工具'))
  const long = 'x'.repeat(5000)
  assert.ok(buildPackWorkerPrompt(PACK, long).includes(long), '§5.7 的 2000 码点截断在路由层，纯函数不截断')
})
