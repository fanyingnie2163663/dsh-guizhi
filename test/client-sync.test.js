import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { BUILTIN_SCENARIOS } from '../lib/scenarios.js'
import { TOOL_SPECS } from '../lib/routes.js'

/**
 * F7 static sync tests. client.js is a plain browser artifact mounted through the
 * host module loader (no build step, has no import of host modules), so it cannot
 * be imported in Node. These tests read the source text and assert the two
 * duplicated contracts stay in sync: the version constant vs package.json, and
 * the six scenario chips vs lib/scenarios.js. S2 (2026-11-28) adds opt-in skill
 * install + pack-aware draft static assertions. S3 (2026-11-28) adds experimental
 * worker dispatch + tool-face diagnostics: the copy must say restrict was merely
 * called (toolFaceApplied) while the real-machine visible tool set stayed 67/67
 * (toolFace.report.visible / leaked), so v1 promises no isolation, no strict N and
 * no token savings. The 2026-11-28 reframe locks the 质量调整效率 wording: efficiency
 * is quality-adjusted (success rate / rework / handoff time), not raw token count.
 */

const ROOT = new URL('../', import.meta.url)

/** Positive promotional claims the v1 copy must not make (negated limitation sentences are allowed). */
const PROMISE_PATTERNS = [
  [/省\s*token/, '省 token'],
  [/节省\s*token/, '节省 token'],
  [/token\s*(收益|节省)/, 'token 收益'],
  [/只带\s*\d+\s*个/, '只带 N 个'],
  [/只(用|装|保留|加载)\s*\d+\s*个\s*工具/, '只用 N 个工具'],
  [/严格\s*(只带|只给|限制到|控制在)\s*[0-9]+/, '严格只带 N'],
  [/严格\s*N\s*个工具/, '严格 N 个工具'],
  [/工具面\s*硬限制/, '工具面硬限制'],
  [/(已隔离工具|工具面已隔离|工具面隔离)/, '隔离工具面'],
  [/受限\s*(worker|子代理)/, '受限 worker/子代理'],
  [/派发受限/, '派发受限'],
  [/(尝试|已经|能够|可以|会)\s*(裁剪|收紧|缩减)\s*(worker\s*)?工具面/, '裁剪工具面'],
  [/工具面限制已生效/, '工具面限制已生效'],
]
/** A sentence is a limitation (allowed) when it carries a negation marker. */
const NEGATION = /(不承诺|不保证|不会|不能|无法|并未|未被|不是|并非|而非|没有|不改变|不删|不要)/
/**
 * Assert that no sentence of text sells a banned promise. The panel copy may
 * state these limitations as negations (不承诺 / 不会 / 不是); positive claims fail.
 */
function assertNoPromiseClaims(text, label) {
  const sentences = text.split(/[。；;\n]/)
  for (const sentence of sentences) {
    if (NEGATION.test(sentence)) continue
    for (const pair of PROMISE_PATTERNS) {
      assert.equal(pair[0].test(sentence), false, label + ' 不得出现承诺措辞「' + pair[1] + '」：' + sentence.trim().slice(0, 100))
    }
  }
}

/** @returns {Promise<string>} client.js source text */
async function readClientSource() {
  return readFile(new URL('client.js', ROOT), 'utf8')
}

test('client.js：PLUGIN_VERSION 与 package.json 的 version 一致', async () => {
  const source = await readClientSource()
  const match = /var PLUGIN_VERSION = '([^']+)'/.exec(source)
  assert.ok(match !== null, 'client.js 必须声明 PLUGIN_VERSION 字面量')
  const manifest = JSON.parse(await readFile(new URL('package.json', ROOT), 'utf8'))
  assert.equal(match[1], manifest.version)
})

test('client.js：SCENARIOS 六个 id/title 与 lib/scenarios.js 内置场景一致', async () => {
  const source = await readClientSource()
  const start = source.indexOf('var SCENARIOS = [')
  assert.ok(start >= 0, 'client.js 必须声明 SCENARIOS 数组')
  const end = source.indexOf('\n  ]', start)
  assert.ok(end > start, 'SCENARIOS 数组必须有结束标记')
  const block = source.slice(start, end)
  const rows = [...block.matchAll(/\{ id: '([^']+)', title: '([^']+)' \}/g)].map((match) => ({
    id: match[1],
    title: match[2],
  }))
  assert.equal(rows.length, 6, '内置场景必须恰好 6 个')
  assert.deepEqual(rows, BUILTIN_SCENARIOS.map((scenario) => ({ id: scenario.id, title: scenario.title })))
})

test('client.js（F7/T13）：装配清单结果区区分新增/更新，不再渲染空路径', async () => {
  const source = await readClientSource()
  assert.ok(
    source.includes('已更新装配清单') && source.includes('已新增装配清单') && source.includes('已生成装配清单'),
    '标题必须区分更新 / 新增 / 未知三态',
  )
  assert.ok(source.includes('本次是更新，不是新增'), '同标题 + 同阶段必须明确是更新同一份，不是新增')
  assert.ok(source.includes("typeof payload.existed === 'boolean'"), '结果卡必须使用服务端 existed 事实')
  assert.equal(source.includes('packItems[packIndex].id === generatedPack.id'), false, '不得再用客户端缓存推断新增/更新')
  assert.ok(source.includes('清单标题'), '工作流操作区必须提供清单标题输入')
  assert.ok(source.includes('body: { stageIds: stageIds, capabilityIds: capabilityIds, title: title }'), '生成请求必须携带用户填写的标题与分项 capabilityIds')
  assert.ok(source.includes('setRecentPackId(generatedPack.id)'), '生成/更新后必须记住最新清单 id 以高亮该行')
  assert.ok(source.includes('在清单页查看（已高亮）'), '结果卡必须提供跳到清单页的入口')
  assert.ok(source.includes('生成于'), '清单行必须显示生成时间，让原地更新可见')
  assert.ok(source.includes('packs/<id>.json'), '必须提示应用成功后才写入 packs/<id>.json')
  assert.equal(source.includes("'路径：'"), false, 'R-PACK 后 /pack 不再返回 path，空路径行必须删除')
  assert.equal(source.includes('工具包已生成'), false, '旧标题必须删除')
})

test('client.js（F7）：usageUnknown 对空工具列表不得判未知（加长度保护）', async () => {
  const source = await readClientSource()
  const start = source.indexOf('function usageUnknown(scan) {')
  assert.ok(start >= 0, 'client.js 必须保留 usageUnknown')
  const end = source.indexOf('\n  }', start)
  const body = source.slice(start, end)
  assert.ok(body.includes('scan.tools.length === 0) return false'), '空 tools 返回 false（有扫描结果、只是没有工具）')
  assert.ok(body.includes('Array.isArray(scan.tools)'), '非数组仍判未知')
})

test('client.js（F7）：custom 截断按码点（Array.from），与 lib/scenarios.js 一致', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('function truncateByCodePoints('), '必须有按码点截断的 helper')
  assert.ok(source.includes('Array.from(text)'), 'helper 必须按码点切分')
  assert.ok(source.includes('truncateByCodePoints(value, CUSTOM_MAX_CHARS)'), 'onChange 必须用 helper 且上限复用 CUSTOM_MAX_CHARS')
})
test('client.js（后台派单）：按钮、dispatch 路由、availability 降级与查看会话', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('让 Agent 后台拆解'))
  assert.ok(source.includes("apiRequest('dispatch'"))
  assert.ok(source.includes("body: { kind: 'map' }"))
  assert.ok(source.includes('dispatchSupported'))
  assert.ok(source.includes('后台执行中'))
  assert.ok(source.includes('查看后台会话'))
  assert.ok(source.includes("panelContext.get('uiWorkspace', false)"))
  assert.ok(source.includes('stow_map_save'))
})

test('client.js（后台派单）：自定义场景可派单，openSession 只在显式点击处', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('填写自定义场景'))
  const openAt = source.indexOf('function onOpenDispatchSession')
  assert.ok(openAt >= 0, '必须存在 onOpenDispatchSession')
  assert.equal(source.slice(0, openAt).includes('openSession'), false, 'openSession 不得出现在渲染/自动路径')
  assert.ok(source.slice(openAt).includes('openSession'), '点击处理里应调用 openSession')
})

test('client.js（UX）：三屏标签为 整理/场景/工作流，扫描技术告警折叠为用户可读摘要', async () => {
  const source = await readClientSource()
  assert.ok(source.includes("{ id: 'clean', title: '整理' }"))
  assert.ok(source.includes("{ id: 'scenarios', title: '场景' }"))
  assert.ok(source.includes("{ id: 'map', title: '工作流' }"))
  assert.ok(source.includes('renderScanWarnings'))
  assert.ok(source.includes('技术详情（'))
  assert.ok(source.includes('不影响使用'))
  assert.ok(source.includes('不会当成 0'))
  assert.equal(source.includes("'地图操作'"), false)
})

test('client.js（一键整理）：按钮、pipeline 路由与结果摘要（到预览即止）', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('一键整理'))
  assert.ok(source.includes("apiRequest('pipeline'"))
  assert.ok(source.includes("kind: 'pipeline'"))
  assert.equal(source.includes('已自动应用'), false, 'pipeline 不再自动应用：不得出现「已自动应用」')
  const start = source.indexOf('function onPipeline() {')
  const end = source.indexOf('function onGaps()', start)
  assert.ok(start >= 0 && end > start, '必须能定位 onPipeline')
  assert.ok(
    source.slice(start, end).includes("message: '一键整理完成（已到预览，未写入文件）'"),
    '状态行文案必须说明已到预览、未写入文件',
  )
})

test('client.js（快捷整理 A2 + P0-1）：主流程支持无条件一键应用，手动分步操作折叠', async () => {
  const source = await readClientSource()
  const quick = clientBlock(source, 'function renderQuickPipeline(hasMap) {', 'function renderMapActions() {', '顶部快速整理')
  assert.ok(quick.includes("result.kind === 'pipeline' && hasPreview"), '一键应用只能由本次 pipeline 成功结果与有效预览共同解锁')
  assert.ok(quick.includes("id: 'gz-quick-pipeline-run'"), '顶部必须有一键整理按钮')
  assert.ok(quick.includes("id: 'gz-quick-pipeline-apply'"), '成功后必须出现一键应用按钮')
  assert.ok(quick.includes("id: 'gz-quick-install-skill'"), '一键应用旁必须出现技能安装勾选框')
  assert.ok(quick.includes('checked: installSkill') && quick.includes('onChange: onInstallSkillChange'), '快捷勾选框必须复用现有 installSkill 状态')
  assert.ok(quick.includes('disabled: busy || !hasPreview'), 'Decision A2：持有有效预览即可点击一键应用')
  assert.equal(quick.includes('!installSkill'), false, 'Decision A2：未勾选安装技能不得阻塞顶部一键应用')
  assert.ok(quick.includes('onClick: onPipeline') && quick.includes('onClick: onApply'), '两个按钮必须复用现有状态链处理器')
  assert.ok(quick.includes('disabled: busy || !hasMap'), '没有工作流时不得发起 pipeline')
  assert.equal(quick.includes('apiRequest('), false, '快捷区不得另造请求或自动应用分支')
  assert.equal(quick.includes('gz-quick-prune'), false, 'Decision B1：顶部快速整理不得再混放一键精简危险入口')

  const pipeline = clientBlock(source, 'function onPipeline() {', 'function onGaps()', 'onPipeline')
  assert.ok(pipeline.includes('setInstallSkill(false)'), '每次一键整理都必须重置技能安装勾选，不能沿用上轮选择')
  const apply = clientBlock(source, 'function onApply() {', 'function onSnapshotChange', 'onApply')
  assert.ok(apply.includes('installSkill: installSkill === true'), '一键应用必须沿用 installSkill 请求参数')
  assert.ok(apply.includes('setInstallSkill(false)'), '应用成功后应回到默认不安装')

  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', '完整工作流操作区')
  assert.equal(actions.includes('onClick: onPipeline'), false, '下方高级操作区不得重复放置一键整理')
  assert.ok(actions.includes('onClick: onApply'), '完整操作区仍保留普通应用入口')
  assert.ok(actions.includes("disabled: busy || preview === null || typeof preview !== 'object' || !Array.isArray(preview.items), onClick: onApply"), '普通应用不得被技能安装勾选禁用')
  assert.ok(actions.includes("h('details', { className: 'gz-details gz-manual-ops', id: 'gz-manual-actions' }"), '手动分步操作必须折叠在 #gz-manual-actions details 内')
  assert.equal(actions.includes("id: 'gz-manual-actions', open: true"), false, '手动分步操作抽屉必须默认折叠')
  assert.ok(actions.includes('高级 / 手动分步操作'), '手动分步操作抽屉标题必须清晰')

  const map = clientBlock(source, 'function renderMap() {', '/** 一条清单摘要', '工作流页')
  const headingAt = map.indexOf("renderSectionHead('工作流'")
  const quickAt = map.indexOf('renderQuickPipeline(stages.length > 0)')
  const progressAt = map.indexOf('renderPipelineProgress()')
  const dispatchAt = map.indexOf('renderDispatchStatus()')
  const resultAt = map.indexOf('renderResult()')
  const bodyAt = map.indexOf('body,')
  const sourcesAt = map.indexOf('renderSources()')
  const actionsAt = map.indexOf('renderMapActions()')
  assert.ok(
    headingAt >= 0 && quickAt > headingAt && progressAt > quickAt && dispatchAt > progressAt && resultAt > dispatchAt && bodyAt > resultAt && sourcesAt > bodyAt && actionsAt > sourcesAt,
    '主路径（快速整理、进度、派单状态、结果）必须位于阶段内容之前，目录源与折叠手动区位于其后',
  )
})

test('client.js（禁用态）：主按钮禁用时降级为中性样式，不再以主色误导可点', async () => {
  const rule = '.gz-btn-primary:disabled{border-color:var(--gz-border-soft);background:var(--gz-hover);color:var(--gz-text-3);opacity:1;filter:none;box-shadow:none;cursor:not-allowed}'
  const source = await readClientSource()
  assert.ok(source.includes(rule), '真实客户端：禁用的一键应用不得保留主按钮蓝底，须降级为中性禁用样式')
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')
  assert.ok(preview.includes(rule), '静态预览必须同步禁用主按钮样式')
})

test('client.js（查缺补漏）：合并后的提案不得统称安装提案', async () => {
  const source = await readClientSource()
  const gaps = clientBlock(source, "if (result.kind === 'gaps') {", "if (result.kind === 'pack') {", '查缺补漏结果卡')
  assert.ok(gaps.includes("'按已保存目录匹配：' + String(gapItems.length) + ' 条提案'"), '结果卡标题必须使用中性提案计数')
  assert.equal(gaps.includes('条安装提案'), false, '保留的 pack 提案不得被误标为安装提案')
})

test('client.js（P0 预览同步）：旧预览按时失效，pipeline 可直接写入同源预览', async () => {
  const source = await readClientSource()
  const invalidate = clientBlock(source, 'function invalidatePreview() {', '/** One-click chain', 'invalidatePreview')
  assert.ok(invalidate.includes('setPreview(null)'), 'invalidatePreview 必须清空 preview')

  const pipeline = clientBlock(source, 'function onPipeline() {', 'function onGaps()', 'onPipeline')
  const busyGuardAt = pipeline.indexOf("if (action.busy !== '') return")
  const invalidateAt = pipeline.indexOf('invalidatePreview()')
  const requestAt = pipeline.indexOf("apiRequest('pipeline'")
  assert.ok(busyGuardAt >= 0 && invalidateAt > busyGuardAt && invalidateAt < requestAt, 'onPipeline 必须在请求开始前作废旧预览')
  const itemsGuardAt = pipeline.indexOf('Array.isArray(payload.preview.items)')
  const previewWriteAt = pipeline.indexOf('setPreview(payload.preview)')
  assert.ok(itemsGuardAt >= 0 && previewWriteAt > itemsGuardAt, '仅当 preview.items 为数组时才写入 pipeline 预览')
  assert.ok(pipeline.includes('setRecentPackId(payload.pack.id)'), 'pipeline 成功后必须记录最新清单 id')
  const failureAt = pipeline.indexOf('}, function (error) {')
  assert.ok(failureAt > previewWriteAt, '必须能定位 pipeline 失败分支')
  assert.equal(pipeline.slice(failureAt).includes('setPreview('), false, '失败分支不得重新写回已作废的旧预览')

  const successHandlers = [
    ['function onGaps() {', 'function onPackTitleChange', 'onGaps'],
    ['function onPack() {', 'function onPreview()', 'onPack'],
    ['function onDeletePack(pack) {', 'function renderMapActions() {', 'onDeletePack'],
    ['function onRollback(', 'function onDraft(', 'onRollback'],
  ]
  for (const [startMarker, endMarker, label] of successHandlers) {
    const handler = clientBlock(source, startMarker, endMarker, label)
    assert.ok(handler.includes('invalidatePreview()'), label + ' 成功后必须作废旧预览')
  }
})

test('client.js（P0 预览同步）：无可用 items 时禁用应用，保留可读错误', async () => {
  const source = await readClientSource()
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap()', 'renderMapActions')
  assert.ok(
    actions.includes("disabled: busy || preview === null || typeof preview !== 'object' || !Array.isArray(preview.items), onClick: onApply"),
    'busy、preview 为 null/非对象或 items 非数组时都必须禁用应用按钮',
  )
  const apply = clientBlock(source, 'function onApply() {', 'function onSnapshotChange', 'onApply')
  assert.ok(apply.includes('请先点「预览变更」，再按预览的条目应用'), 'onApply 必须保留无可用预览时的可读错误')
})

test('client.js（技能安装 opt-in）：工作流操作区有安装复选框，默认不勾选', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('var installSkillHook = useState(false)'), '勾选状态默认必须是 false（opt-in）')
  assert.ok(source.includes('var installSkill = installSkillHook[0]'), '必须有 installSkill 状态')
  assert.ok(source.includes('function onInstallSkillChange(event) {'), '必须有复选框变更处理')
  assert.ok(source.includes("type: 'checkbox'"), '工作流操作区必须有复选框')
  assert.ok(source.includes('checked: installSkill'), '复选框必须绑定 installSkill 状态')
  assert.ok(source.includes('onChange: onInstallSkillChange'), '复选框必须绑定变更处理')
  assert.ok(
    source.includes('应用时安装工作流技能（默认不装，可回滚）'),
    '复选框文案必须写明默认不装、可回滚',
  )
  const actionsStart = source.indexOf('function renderMapActions() {')
  const actionsEnd = source.indexOf('function renderMap()', actionsStart)
  assert.ok(actionsStart >= 0 && actionsEnd > actionsStart, '必须能定位 renderMapActions')
  const block = source.slice(actionsStart, actionsEnd)
  assert.ok(block.includes('installSkill'), '复选框必须渲染在工作流操作区（renderMapActions）')
  assert.ok(block.includes('gz-install-skill'), '复选框必须有稳定 id')
  assert.ok(block.includes('$DSH_HOME/skills/stow-<id>/SKILL.md'), '技术详情必须保留技能安装路径说明')
  assert.ok(block.includes('disable-model-invocation: true'), '技术详情必须保留默认不进模型技能目录说明')
})

test('client.js（技能安装 opt-in）：onApply 把勾选状态作为 installSkill 布尔值传给 /apply', async () => {
  const source = await readClientSource()
  const start = source.indexOf('function onApply() {')
  const end = source.indexOf('function onSnapshotChange', start)
  assert.ok(start >= 0 && end > start, '必须能定位 onApply')
  const block = source.slice(start, end)
  assert.ok(block.includes('body: { ids: ids, installSkill: installSkill === true }'), 'onApply 的 body 必须带 installSkill 布尔值')
  assert.equal(block.includes('body: { ids: ids }'), false, '不得再传不带 installSkill 的旧 body')
})

test('client.js（技能安装 opt-in）：apply 结果卡按本次勾选状态区分空 skills 提示', async () => {
  const source = await readClientSource()
  const start = source.indexOf("result.kind === 'apply'")
  const end = source.indexOf("result.kind === 'rollback'", start)
  assert.ok(start >= 0 && end > start, '必须能定位 apply 结果卡')
  const block = source.slice(start, end)
  assert.ok(block.includes('payload.skills'), 'apply 结果卡必须读取 payload.skills')
  assert.ok(block.includes('已安装工作流技能（$DSH_HOME/skills'), '非空 skills 必须列出技能并注明位置')
  assert.ok(block.includes('可回滚'), '非空 skills 必须注明可回滚')
  assert.ok(block.includes('result.installSkill'), '空 skills 提示必须按本次勾选状态区分（取结果卡快照）')
  assert.ok(
    block.includes('本次只导出装配清单，未安装技能（勾选「应用时安装工作流技能」可安装）'),
    '未勾选时提示默认只导出、如何安装',
  )
  assert.ok(
    block.includes('本次未安装技能（清单为空或技能目录不可用，见警告）'),
    '勾选但为空时提示原因见警告',
  )
  assert.equal(block.includes('DSH 热加载'), false, '真机热加载 not-run，不得在结果卡宣称已热加载')
  const appliedAt = block.indexOf('已应用 ')
  const snapshotAt = block.indexOf('快照编号（已自动填入回滚框）：')
  const skillsAt = block.indexOf('payload.skills')
  assert.ok(appliedAt >= 0 && snapshotAt > appliedAt, '必须先显示已应用条数与 snapshotId')
  assert.ok(skillsAt > snapshotAt, '技能结果必须排在 snapshotId 之后')
  assert.ok(block.includes('skill.name'), '必须逐条按 name 渲染技能名')
})

test('client.js（技能安装 opt-in）：pack 结果卡默认只导出，安装是勾选分支且默认不进模型技能目录', async () => {
  const source = await readClientSource()
  assert.equal(source.includes('已自动应用'), false, '不得出现「已自动应用」')
  assert.equal(source.includes('自动应用'), false, '全文件不得出现「自动应用」字样')
  assert.equal(source.includes('生成工具包'), false, '旧按钮文案「生成工具包」必须删除')
  const start = source.indexOf("result.kind === 'pack'")
  const end = source.indexOf("result.kind === 'preview'", start)
  assert.ok(start >= 0 && end > start, '必须能定位 pack 结果卡')
  const block = source.slice(start, end)
  assert.ok(block.includes('应用时默认只导出 packs/<id>.json'), 'pack 卡必须说明应用时默认只导出')
  assert.ok(block.includes('$DSH_HOME/skills/stow-<id>/SKILL.md'), '必须写明勾选安装时的技能路径')
  assert.ok(block.includes('disable-model-invocation: true'), '必须说明生成技能默认 disable-model-invocation: true')
  assert.ok(block.includes('不进模型技能目录'), '必须说明默认不进模型技能目录')
  assert.ok(block.includes('可回滚'), '必须说明技能安装可回滚')
  assert.equal(block.includes('应用成功后导出'), false, '不得再声称应用成功后必导出并安装')
  assert.equal(block.includes('并安装工作流技能 stow-<id>'), false, '不得再声称应用即安装技能')
  assert.equal(block.includes('DSH 热加载，无需重启'), false, '真机热加载 not-run，不得宣称无需重启')
  assert.ok(
    block.includes('renderWarningDetails(payload.warnings'),
    'pack 结果卡必须渲染 /pack 返回的 warnings（空包会告警）',
  )
})

test('client.js（一键整理到预览）：结果卡展示预览数量/hash/快照 id，提示默认只导出', async () => {
  const source = await readClientSource()
  const start = source.indexOf("result.kind === 'pipeline'")
  const end = source.indexOf("result.kind === 'draft'", start)
  assert.ok(start >= 0 && end > start, '必须能定位 pipeline 结果卡')
  const block = source.slice(start, end)
  assert.equal(block.includes('payload.apply'), false, 'pipeline 响应已无 apply 字段，结果卡不得读取')
  assert.equal(block.includes('自动应用'), false, 'pipeline 结果卡不得再宣称自动应用')
  assert.ok(block.includes('payload.preview'), '必须读取 payload.preview')
  assert.ok(block.includes('itemCount'), '必须展示 preview.itemCount')
  assert.ok(block.includes('hash'), '必须展示 preview.hash')
  assert.ok(block.includes('已建快照'), '必须说明已建快照')
  assert.ok(block.includes('snapshotId'), '必须展示 snapshotId')
  assert.ok(block.includes('应用时默认只导出'), '必须提示应用时默认只导出装配清单')
  assert.ok(block.includes('才会写技能目录'), '必须提示勾选安装技能才会写技能目录')
  assert.ok(block.includes('一键整理完成（已到预览，未写入文件）'), '标题必须说明已到预览、未写入文件')
})

test('client.js（按钮一致性）：工作流按钮与 onPack 动作文案统一为「生成装配清单」', async () => {
  const source = await readClientSource()
  const actionsStart = source.indexOf('function renderMapActions() {')
  const actionsEnd = source.indexOf('function renderMap()', actionsStart)
  assert.ok(actionsStart >= 0 && actionsEnd > actionsStart, '必须能定位 renderMapActions')
  assert.ok(
    source.slice(actionsStart, actionsEnd).includes("onClick: onPack }, '生成装配清单'"),
    '地图操作栏按钮文案必须是「生成装配清单」',
  )
  const packStart = source.indexOf('function onPack() {')
  const packEnd = source.indexOf('function onPreview()', packStart)
  assert.ok(packStart >= 0 && packEnd > packStart, '必须能定位 onPack')
  assert.ok(source.slice(packStart, packEnd).includes("runAction('生成装配清单'"), 'onPack 的忙碌文案必须与按钮一致')
})

test('client.js（一键整理进度）：真实状态驱动宽屏步骤条与窄屏圆环', async () => {
  const source = await readClientSource()
  assert.ok(source.includes("apiRequest('pipeline/status')"), '状态地址必须与服务端 /api/guizhi/pipeline/status 对齐')
  assert.equal(source.includes("apiRequest('pipelineStatus')"), false, '不得再请求不存在的 camelCase 状态地址')
  const start = source.indexOf('function onPipeline() {')
  const end = source.indexOf('function onGaps()', start)
  assert.ok(start >= 0 && end > start, '必须能定位 onPipeline')
  const block = source.slice(start, end)
  const postAt = block.indexOf("var pipelineRequest = apiRequest('pipeline'")
  const firstPollAt = block.indexOf('\n        pollPipelineProgress()')
  assert.ok(postAt >= 0 && firstPollAt > postAt, '发起本次 POST 后必须立即开始第一次轮询')
  assert.ok(block.includes('setTimeout(pollPipelineProgress, 150)'), '上一次请求返回后再安排下一次轮询')
  assert.equal(block.includes('setInterval'), false, '状态轮询不得重叠')
  assert.ok(block.includes("progress.status === 'running'"), '不得把上一轮 done/failed 状态闪到本轮进度上')
  assert.ok(block.includes('stopPipelinePolling()'), 'POST 完成后必须停止轮询')

  const progress = clientBlock(source, 'function renderPipelineProgress() {', '/** Dispatch status line', '响应式进度')
  assert.ok(progress.includes('strokeDashoffset') && progress.includes('gz-ring-value'), '窄屏圆环回退必须保留')
  assert.ok(progress.includes("className: 'gz-progress-track-fill', style: { width: String(percent) + '%' }"), '横向填充只能使用真实 percent')
  for (const [id, label] of [['scan', '检查扫描'], ['gaps', '查缺补漏'], ['pack', '生成清单'], ['preview', '预览变更']]) {
    assert.ok(progress.includes("{ id: '" + id + "', label: '" + label + "' }"), '必须固定显示阶段 ' + id)
  }
  assert.ok(progress.includes("itemState === 'skip' ? '已复用'"), '复用扫描必须显示为已完成语义')
  assert.ok(progress.includes("state === 'done' && (itemState === 'pending' || itemState === 'running')"), 'done 时必须收敛所有阶段')
  assert.ok(progress.includes('一键整理进度 '))
  assert.ok(source.includes('@container gz (max-width:620px)'), '空间不足时必须切换紧凑视图')
  assert.ok(source.includes('.gz-progress-ring,.gz-progress-list{display:none}'), '宽屏应隐藏圆环与旧步骤列表')
  assert.ok(source.includes('.gz-progress-track{display:none}'), '窄屏应隐藏横向轨道')
  assert.ok(source.includes('.gz-progress-ring{display:flex}') && source.includes('.gz-progress-list{display:flex}'), '窄屏应恢复圆环和紧凑步骤列表')
  assert.ok(source.includes('transition:width 240ms var(--gz-ease)'), '真实百分比变化需要可感知的横向过渡')
  assert.ok(source.includes('@media (prefers-reduced-motion:reduce)'), '必须保留减少动画设置')

  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')
  assert.ok(preview.includes('class="gz-progress-track-fill" style="width:100%"'), '静态预览必须展示完成态横向填充')
  for (const id of ['scan', 'gaps', 'pack', 'preview']) {
    assert.ok(preview.includes('data-step="' + id + '"'), '静态预览必须包含阶段 ' + id)
  }
  assert.ok(preview.includes('data-state="skip"') && preview.includes('已复用'), '静态预览必须展示扫描复用态')
})

test('静态预览：技能勾选 A2 统一应用、B1 整理页危险抽屉、AI 安装／删除授权与复位均有可测入口', async () => {
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')
  assert.ok(preview.includes('.gz-quick-skill-optin{flex:1 1 240px;min-width:0}'), '静态预览必须同步快捷勾选布局')
  assert.ok(preview.includes('<input id="gz-quick-install-skill" type="checkbox">'), '顶部勾选默认必须为 false')
  assert.ok(preview.includes('<input id="gz-install-skill" type="checkbox">'), '高级区必须有可联动的同状态复选框')
  assert.ok(preview.includes('id="gz-quick-pipeline-apply" data-demo-action="静态预览不执行真实应用" title="导出本次装配清单（默认不安装技能，可回滚）">一键应用</button>'), 'Decision A2：有预览时顶部一键应用可用，不被技能勾选禁用')
  assert.ok(preview.includes('function setDemoInstallSkill(checked)') && preview.includes('quickApply.disabled=false'), 'Decision A2：两个复选框共用同步函数，且不禁用一键应用')
  assert.equal(preview.includes('quickApply.disabled=!checked'), false, 'Decision A2：不得再由勾选状态禁用一键应用')
  assert.ok(preview.includes("document.getElementById('gz-quick-pipeline-run').addEventListener('click',function(){setDemoInstallSkill(false);"), '重新一键整理必须复位勾选')
  assert.ok(preview.includes('quickApply.addEventListener(\'click\',showDemoApplyResult)') && preview.includes('function showDemoApplyResult(){') && preview.includes('setDemoInstallSkill(false)}'), '示例应用后必须复位勾选')
  assert.ok(preview.includes('id="gz-normal-apply" data-demo-action="静态预览不执行真实应用；默认只导出清单"'), '普通应用保留独立可用入口')
  assert.ok(preview.includes('details class="gz-details gz-manual-ops" id="gz-manual-actions"'), 'P0-1：手动分步操作必须默认折叠（无 open）')
  assert.ok(preview.includes('按已保存目录匹配'), 'P0-1：必须明确区分本地已保存目录匹配')
  assert.ok(preview.includes('id="gz-source-scout"') && preview.includes('让 AI 联网寻找补漏'))
  assert.ok(preview.includes('<input id="gz-source-install-allowed" type="checkbox">'), 'AI 安装授权默认关闭')
  assert.ok(preview.includes('静态示例：只演示查缺补漏派单入口，未联网、未创建后台会话、未安装或保存目录源。'), '查缺补漏反馈不得冒充真实派发')
  assert.ok(preview.includes('静态示例：只演示已授权安装的派单入口，未联网、未创建后台会话、未安装或删除任何内容；授权已复位。'))
  assert.ok(preview.includes('details class="gz-details gz-danger-drawer" id="gz-clean-prune-drawer"'), 'Decision B1：整理页必须包含默认折叠的 AI 精简危险抽屉')
  assert.ok(preview.includes('<input id="gz-quick-prune-allow-delete" type="checkbox">'), 'AI 删除授权默认关闭')
  assert.ok(preview.includes('id="gz-quick-prune" title="先勾选「允许 AI 删除（本次）」" disabled'), '一键精简默认禁用')
  assert.ok(preview.includes('function setDemoPruneDelete(checked)') && preview.includes('quickPrune.disabled=!checked'))
  assert.ok(preview.includes('未创建后台会话、未删除任何内容；授权已复位。'))
  assert.equal(preview.includes('quickApplyConfirmed'), false, '不得引入额外预览确认状态')
})

test('client.js（目录源）：工作流页可填目录源并保存', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('目录源'))
  assert.ok(source.includes("apiRequest('sources'"))
  assert.ok(source.includes('renderSources'))
  assert.ok(source.includes('目录源 URL'))
  assert.ok(source.includes('推荐源'))
  assert.ok(source.includes('保存目录源'))
})

test('client.js（AI 查缺补漏）：可检索多类候选，安装授权仅本次且不自动打开会话', async () => {
  const source = await readClientSource()
  const sources = clientBlock(source, 'function renderSources() {', '/** Opt-in: install', '目录源区域')
  assert.ok(sources.includes("id: 'gz-source-scout'"), '目录源旁必须有 AI 查缺补漏按钮')
  assert.ok(sources.includes('让 AI 联网寻找补漏'))
  assert.ok(sources.includes('区分两种补漏方式'), '补漏区必须明确区分联网 AI 寻找与本地已保存目录匹配')
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', '手动匹配入口')
  assert.ok(actions.includes('按已保存目录匹配'), '本地静态匹配必须使用区分后的名称「按已保存目录匹配」')
  assert.ok(sources.includes('onClick: onDispatchSources'))
  assert.ok(sources.includes('busy || sourceScoutRunning || !sourceScoutSupported'), '派发中、后台 running、宿主不支持时都必须禁用')
  assert.ok(sources.includes('当前宿主不支持后台派单（缺少后台会话服务）'), '宿主不支持时必须给出可读原因')
  assert.ok(sources.includes("id: 'gz-source-install-allowed'"))
  assert.ok(sources.includes('checked: sourceInstallAllowed'))
  assert.ok(sources.includes('允许安装核验通过的候选（本次）'))

  const handler = clientBlock(source, 'function onDispatchSources() {', '/**\n       * S3: dispatch', 'AI 查缺补漏派单')
  assert.ok(handler.includes("runAction('AI 查缺补漏派单'"), '动作名只能确认派单，不能提前宣称搜索或安装完成')
  assert.ok(handler.includes("apiRequest('dispatch', { method: 'POST', body: { kind: 'sources', allowInstall: allowInstall } })"))
  assert.ok(handler.includes('setResult({ kind: \'dispatchSources\', payload: payload, allowInstall: allowInstall })'))
  assert.ok(handler.includes('setSourceInstallAllowed(false)'), '成功派单后必须收回本次安装授权')
  assert.equal(handler.includes("apiRequest('sources'"), false, '研究派单不得保存目录源')
  assert.equal(handler.includes('saveSource'), false)
  assert.equal(handler.includes('openSession'), false, '派单后不得自动打开或切换会话')

  const label = clientBlock(source, 'function dispatchLabel(dispatch) {', 'function onDispatch()', '派单状态文案')
  assert.ok(label.includes("? 'AI 查缺补漏 · '"))
  assert.ok(source.includes("result.kind === 'dispatchSources'") && source.includes('AI 查缺补漏已派单'))
  const status = clientBlock(source, 'function renderDispatchStatus() {', '/** Warning list', '后台状态区')
  assert.ok(status.includes('onClick: function () { onOpenDispatchSession(dispatch.sessionId) }'), '只能在显式点击时打开后台会话')
})

test('client.js（AI 一键精简 B1）：整理页折叠危险抽屉，删除授权默认关闭、仅本次，派单不等于删除完成', async () => {
  const source = await readClientSource()
  const quick = clientBlock(source, 'function renderQuickPipeline(hasMap) {', 'function renderMapActions() {', '顶部快速整理')
  assert.equal(quick.includes('gz-quick-prune-allow-delete'), false, 'Decision B1：快速整理区不得包含 AI 删除授权勾选')
  assert.equal(quick.includes('gz-quick-prune'), false, 'Decision B1：快速整理区不得包含一键精简危险按钮')
  assert.equal(quick.includes('onDispatchPrune'), false, 'Decision B1：快速整理区不得绑定一键精简处理器')

  const clean = clientBlock(source, 'function renderClean() {', '/** owners -> chips', '整理页精简危险抽屉')
  assert.ok(clean.includes("id: 'gz-clean-prune-drawer'"), 'Decision B1：AI 精简危险抽屉必须位于整理页 renderClean 中')
  assert.equal(clean.includes("id: 'gz-clean-prune-drawer', open: true"), false, '危险抽屉必须默认折叠')
  assert.ok(clean.includes("id: 'gz-quick-prune-allow-delete'"))
  assert.ok(clean.includes('checked: allowAiDelete'))
  assert.ok(clean.includes('允许 AI 删除（本次）'))
  assert.ok(clean.includes("id: 'gz-quick-prune'"))
  assert.ok(clean.includes('disabled: pruneControlsDisabled || !allowAiDelete'), '未授权时一键精简必须禁用')
  assert.ok(clean.includes('onClick: onDispatchPrune'))
  assert.ok(clean.includes("dispatch.kind === 'prune' ? renderDispatchStatus() : null"), '精简派单状态必须可在整理页危险抽屉内查看')

  const handler = clientBlock(source, 'function onDispatchPrune() {', '/**\n       * S3: dispatch', 'AI 一键精简派单')
  assert.ok(handler.includes('if (!allowAiDelete)'), '处理器仍须再次检查授权')
  assert.ok(handler.includes("apiRequest('dispatch', { method: 'POST', body: { kind: 'prune', allowDelete: true } })"))
  assert.ok(handler.includes("setResult({ kind: 'dispatchPrune', payload: payload })"))
  assert.ok(handler.includes('setAllowAiDelete(false)'), '成功派单后必须收回本次删除授权')
  assert.equal(handler.includes('openSession'), false, '精简派单不得自动切换会话')
  assert.ok(source.includes("dispatch.kind === 'prune'") && source.includes("? 'AI 一键精简 · '"))
  assert.ok(source.includes('AI 一键精简已派单') && source.includes('不代表已经删除'))
})

test('client.js（推荐源）：预置源只填入输入框，不自动保存、不主动请求', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('SOURCE_PRESETS'), 'client.js 必须声明 SOURCE_PRESETS')
  assert.ok(source.includes('https://dshopen.org/index.json'), 'dshopen 必须在推荐源里')
  assert.ok(
    source.includes('https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json'),
    'jsDelivr 精选索引必须在推荐源里',
  )
  assert.ok(source.includes('第三方'), '推荐源必须标注第三方')
  const start = source.indexOf('function applySourcePreset')
  assert.ok(start >= 0, '必须有 applySourcePreset')
  const end = source.indexOf('function renderSources', start)
  assert.ok(end > start, 'applySourcePreset 必须在 renderSources 之前')
  const block = source.slice(start, end)
  assert.ok(block.includes('setSourceDraft'), '推荐源只能改输入框草稿')
  assert.equal(block.includes('apiRequest'), false, '推荐源不得发请求')
  assert.equal(block.includes('saveSource'), false, '推荐源不得自动保存')
})

test('client.js（精简建议）：展开冗余能力点时先渲染建议块，再列证据', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('function capabilityKey('), '必须有与服务端 advice 对齐的 key helper')
  assert.ok(source.includes('function adviceLookup('), '必须消费 GET state 的 advice 视图')
  assert.ok(source.includes('function renderCapabilityAdvice('), '必须有精简建议渲染器')
  assert.ok(source.includes("className: 'gz-advice'"), '必须有建议块的样式类')
  assert.ok(source.includes('精简建议'), '文案必须出现「精简建议」')
  assert.ok(source.includes('data.advice'), '建议来自 GET state 的 advice 字段')
  assert.ok(source.includes("origin: '来源类型'"), 'origin 证据键必须有中文标签')
  assert.ok(source.includes("overlap: '重叠说明'"), 'overlap 证据键必须有中文标签')
  const mapStart = source.indexOf('function renderMap() {')
  const mapEnd = source.indexOf('function renderBody()', mapStart)
  assert.ok(mapStart >= 0 && mapEnd > mapStart, '必须能定位 renderMap')
  const block = source.slice(mapStart, mapEnd)
  const adviceAt = block.indexOf('renderCapabilityAdvice(advice)')
  const evidenceAt = block.indexOf('gz-evidence-grid')
  assert.ok(adviceAt >= 0, 'renderMap 必须渲染建议块')
  assert.ok(evidenceAt >= 0, 'renderMap 仍必须渲染证据网格')
  assert.ok(adviceAt < evidenceAt, '建议块必须排在证据之前')
})

test('client.js（按 pack 派单）：记住最近一次 pack id，onDraft 有 packId 时按该 pack 生成', async () => {
  const source = await readClientSource()
  assert.ok(source.includes("var lastPackIdHook = useState('')"), '必须有最近一次 pack id 的状态')
  assert.ok(source.includes('var lastPackId = lastPackIdHook[0]'), '必须读取 lastPackId')
  assert.ok(source.includes('setLastPackId'), 'pack 成功后必须记录最近 pack id')
  const packStart = source.indexOf('function onPack() {')
  const packEnd = source.indexOf('function onPreview()', packStart)
  assert.ok(packStart >= 0 && packEnd > packStart, '必须能定位 onPack')
  assert.ok(source.slice(packStart, packEnd).includes('setLastPackId'), 'pack 成功时必须 setLastPackId')
  const draftStart = source.indexOf('function onDraft(explicitPackId) {')
  const draftEnd = source.indexOf('function onCopyDraft()', draftStart)
  assert.ok(draftStart >= 0 && draftEnd > draftStart, '必须能定位 onDraft')
  const block = source.slice(draftStart, draftEnd)
  assert.ok(block.includes("var body = { kind: 'dispatch' }"), '无 pack 时保持旧的 dispatch body')
  assert.ok(block.includes("var targetPackId = typeof explicitPackId === 'string' ? explicitPackId : lastPackId"), '未传显式 packId 时回退到 lastPackId')
  assert.ok(block.includes("if (targetPackId !== '') body.packId = targetPackId"), '有目标 packId 时 onDraft 必须把它传给 /draft')
  assert.ok(block.includes("apiRequest('draft'"), 'onDraft 必须调用 draft 路由')
})

test('client.js（按 pack 派单）：draft 结果卡提示父→子软约束、不改变实际可见工具', async () => {
  const source = await readClientSource()
  const start = source.indexOf("result.kind === 'draft'")
  const end = source.indexOf("result.kind === 'dispatch'", start)
  assert.ok(start >= 0 && end > start, '必须能定位 draft 结果卡')
  const block = source.slice(start, end)
  assert.ok(block.includes('result.packId'), 'draft 卡必须区分按 pack 生成的载荷')
  assert.ok(block.includes('父→子软约束'), '必须提示这是按装配清单生成的父→子软约束')
  assert.ok(block.includes('不改变 worker 实际可见工具'), '必须如实说明不改变 worker 实际可见工具')
  assert.ok(block.includes('不删工具 schema'), '必须说明不删工具 schema')
  assert.equal(block.includes('工具面未被硬限制'), false, '不得再出现「工具面未被硬限制」口径')
  assert.equal(block.includes('不省工具面 token'), false, '不得再用「省 token」作为卖点（否定式也不行）')
})

test('client.js（S2 收尾）：全文无「应用即安装」「自动应用」及未验证的热加载宣称', async () => {
  const source = await readClientSource()
  assert.equal(source.includes('应用即安装'), false, '不得写「应用即安装」')
  assert.equal(source.includes('自动应用'), false, '不得写「自动应用」')
  assert.equal(source.includes('已自动应用'), false, '不得写「已自动应用」')
  assert.equal(source.includes('应用成功后导出'), false, '安装是 opt-in：不得写「应用成功后导出」')
  assert.equal(source.includes('无需重启'), false, '真机热加载 not-run：不得宣称无需重启')
  assert.equal(source.includes('热加载已生效'), false, '不得宣称热加载已生效')
  assert.equal(source.includes('应用时自动'), false, '技能安装必须 opt-in，不得写自动安装')
  const claim = /(^|[^不])限制工具面/.exec(source)
  assert.equal(claim, null, '不得宣称限制工具面（只允许「不限制工具面」这类否定说明）')
  assert.ok(source.includes('应用时默认只导出'), '必须明确应用时默认只导出')
  assert.ok(source.includes('disable-model-invocation: true'), '必须说明生成技能默认 disable-model-invocation: true')
})

test('client.js（S3 worker 派发）：操作区「派发 worker（实验性）」按钮按 lastPackId 派发 pack', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('派发 worker（实验性）'), '工作流操作区必须有「派发 worker（实验性）」按钮')
  assert.equal(source.includes('派发受限子代理'), false, '旧按钮「派发受限子代理」必须删除')
  const actionsStart = source.indexOf('function renderMapActions() {')
  const actionsEnd = source.indexOf('function renderMap()', actionsStart)
  assert.ok(actionsStart >= 0 && actionsEnd > actionsStart, '必须能定位 renderMapActions')
  const actions = source.slice(actionsStart, actionsEnd)
  assert.ok(actions.includes('onDispatchPack'), '按钮必须绑定 onDispatchPack')
  assert.ok(actions.includes("lastPackId === ''"), '无最近 pack id 时必须禁用 / 提示')
  assert.ok(actions.includes('先生成装配清单'), '无 pack 时必须提示先生成装配清单')
  assert.ok(actions.includes('12 个 stow_*'), '操作区文案必须同步 12 个 stow_* 工具')
  const start = source.indexOf('function onDispatchPack(explicitPackId) {')
  const end = source.indexOf('function onOpenDispatchSession', start)
  assert.ok(start >= 0 && end > start, '必须能定位 onDispatchPack')
  const handler = source.slice(start, end)
  assert.ok(handler.includes("apiRequest('dispatch'"), '必须调用 dispatch 路由')
  assert.ok(handler.includes("body: { kind: 'pack', packId: packId }"), 'pack 派发 body 必须带 kind=pack 与 packId')
  assert.ok(handler.includes("var targetPackId = typeof explicitPackId === 'string' ? explicitPackId : lastPackId"), '未传显式 packId 时取最近一次装配清单')
  assert.equal(handler.includes('openSession'), false, '派发处理不得自动打开会话')
})

test('client.js（S3 worker 派发）：结果卡展示工具面诊断 / toolFaceApplied / warnings 与真机 67/67 证据', async () => {
  const source = await readClientSource()
  const start = source.indexOf("result.kind === 'dispatchPack'")
  assert.ok(start >= 0, '必须有 worker 派发的结果卡分支')
  const end = source.indexOf('return null', start)
  assert.ok(end > start, '必须能定位结果卡结束')
  const block = source.slice(start, end)
  assert.ok(block.includes('worker 会话'), '结果卡必须展示 worker 会话 sessionId')
  assert.ok(block.includes('toolFaceApplied'), '结果卡必须展示 toolFaceApplied')
  assert.ok(block.includes('只说明 restrict 被调用'), 'toolFaceApplied 只代表 restrict 被调用')
  assert.ok(block.includes('report.visible'), '必须指出 report.visible 才是实测证据')
  assert.ok(block.includes('工具面诊断'), '必须改用工具面诊断口径')
  assert.equal(block.includes('工具面限制已生效'), false, '不得把 toolFaceApplied 写成「已生效」')
  assert.ok(block.includes('payload.toolFace'), '结果卡必须读取 toolFace.requested 等字段')
  assert.ok(block.includes('renderWarningDetails(payload.warnings'), '结果卡必须展示 warnings')
  assert.ok(block.includes('实验性'), '必须标注实验性')
  assert.ok(block.includes('67/67'), '结果卡必须写入真机实测 67/67 未缩减')
  assert.ok(block.includes('不承诺隔离 worker 工具面'), '必须如实写不承诺隔离 worker 工具面')
  assert.ok(block.includes('run_code'), '必须说明 run_code 可能仍可见')
  assert.ok(block.includes('可能仍可见'), '必须说明清单外工具可能仍可见')
  assert.ok(block.includes('stow_dispatch'), '必须说明与会话内 stow_dispatch 同一实现')
  assert.equal(block.includes('已隔离工具'), false, '不得宣称已隔离工具')
  assert.equal(block.includes('派发受限'), false, '不得再用「派发受限」口径')
})

test('client.js（S3）：toolFace.report.visible 结果卡渲染实际可见工具（前 12 个 + 计数 + 实测证据语义）', async () => {
  const source = await readClientSource()
  const start = source.indexOf("result.kind === 'dispatchPack'")
  const end = source.indexOf('return null', start)
  assert.ok(start >= 0 && end > start, '必须能定位 dispatchPack 结果卡')
  const block = source.slice(start, end)
  assert.ok(block.includes('toolFace.report'), '结果卡必须读取 toolFace.report')
  assert.ok(block.includes('toolFaceReport.visible'), '结果卡必须读取 report.visible')
  assert.ok(block.includes('实际可见工具（restrict 后）'), '必须展示「实际可见工具（restrict 后）」')
  assert.ok(block.includes('slice(0, 12)'), 'visible 列表最多展示前 12 个')
  assert.ok(block.includes('省略'), '超出前 12 个必须有省略提示')
  for (const field of ['allowed', 'skipped', 'leaked']) {
    assert.ok(block.includes('toolFaceReport.' + field), '必须展示 report.' + field + ' 计数')
  }
  assert.ok(block.includes('实测'), '必须说明 report.visible 是实测证据')
  assert.ok(block.includes('不是「严格 N 个工具」的承诺'), '必须说明不是严格 N 的承诺')
  assert.ok(block.includes('run_code'), '必须说明 run_code 可能仍可见')
  assert.ok(block.includes('宿主豁免工具'), '必须说明宿主豁免工具可能仍可见')
  assert.equal(block.includes('严格只带'), false, '不得出现「严格只带」')
  assert.equal(block.includes('已隔离工具'), false, '不得出现「已隔离工具」')
})

test('client.js（S3）：toolFace.report 为 null 时不伪造可见工具列表，按 warnings 说明', async () => {
  const source = await readClientSource()
  const start = source.indexOf("result.kind === 'dispatchPack'")
  const end = source.indexOf('return null', start)
  const block = source.slice(start, end)
  assert.ok(block.includes('toolFace.report !== null'), '必须显式判断 report 是否存在')
  const ifPos = block.indexOf('if (toolFaceReport !== null)')
  const titlePos = block.indexOf('实际可见工具（restrict 后）')
  const nullTextPos = block.indexOf('未取到宿主实测报告')
  assert.ok(ifPos >= 0 && titlePos > ifPos, '可见工具列表必须在 report 存在的分支里渲染')
  assert.ok(nullTextPos > titlePos, 'report 为 null 的分支必须说明未取到，且不在 visible 列表里')
  assert.ok(block.includes('不伪造'), 'report 为空时不得伪造列表')
  assert.ok(block.includes('warnings'), 'report 为空时应引导看 warnings')
})

test('client.js（S3 技能探针）：安装提示写明当前会话未刷新、新会话/重启后才可能可见、未完全验证', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('当前会话的技能列表没有刷新'), '必须写入真机探针结论：当前会话技能列表没有刷新')
  assert.ok(source.includes('skills 总数不变'), '探针必须说明技能数量不变（skills 总数不变）')
  assert.ok(source.includes('新会话 / 重启'), '必须说明需要新会话 / 重启')
  assert.ok(source.includes('未完全验证'), '必须如实标注未完全验证')
  assert.equal(source.includes('热加载已生效'), false, '不得宣称热加载已生效')
  assert.equal(source.includes('无需重启'), false, '不得宣称无需重启')
  const packStart = source.indexOf("result.kind === 'pack'")
  const packEnd = source.indexOf("result.kind === 'preview'", packStart)
  assert.ok(packStart >= 0 && packEnd > packStart, '必须能定位 pack 结果卡')
  assert.ok(source.slice(packStart, packEnd).includes('当前会话的技能列表没有刷新'), 'pack 卡必须带探针结论')
  const applyStart = source.indexOf("result.kind === 'apply'")
  const applyEnd = source.indexOf("result.kind === 'rollback'", applyStart)
  assert.ok(applyStart >= 0 && applyEnd > applyStart, '必须能定位 apply 结果卡')
  assert.ok(source.slice(applyStart, applyEnd).includes('未完全验证'), 'apply 卡技能提示必须带未完全验证')
})

test('client.js（S3）：全文不出现「已隔离工具」「严格只带」「热加载无需重启」等不实措辞', async () => {
  const source = await readClientSource()
  const banned = ['已隔离工具', '严格只带', '热加载无需重启', '无需重启', '热加载已生效', '工具面已隔离', '严格限制到', '派发受限子代理', '派发受限 worker']
  for (const phrase of banned) assert.equal(source.includes(phrase), false, '不得出现「' + phrase + '」')
  assert.ok(source.includes('12 个 stow_*'), '必须同步 12 个 stow_* 工具数量')
  assertNoPromiseClaims(source, 'client.js')
})

test('S3/T9/T11/T13/T16：客户端与 README/DEMO 工具面同步（12 个业务工具 + 第 13 个 stow_probe）', async () => {
  const source = await readClientSource()
  const readme = await readFile(new URL('README.md', ROOT), 'utf8')
  const demo = await readFile(new URL('docs/DEMO.md', ROOT), 'utf8')
  const names = [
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
  for (const name of names) {
    assert.ok(readme.includes('`' + name + '`'), 'README 工具表必须列出 ' + name)
    assert.ok(demo.includes(name), 'DEMO 必须列出 ' + name)
  }
  // T16 最终口径：12 个业务工具（含第 12 个 stow_pack_delete）+ 第 13 个 stow_probe、18 条路由、上轮回归基线 649。
  assert.ok(readme.includes('12 个 `stow_*`'), 'README 必须写 12 个 stow_* 业务工具（T16 最终口径）')
  assert.ok(demo.includes('12 个 stow_*'), 'DEMO 必须写 12 个 stow_* 业务工具（T16 最终口径）')
  assert.ok(source.includes('12 个 stow_*'), 'client 文案必须同步 12 个 stow_* 工具')
  assert.ok(source.includes('stow_dispatch'), 'client 必须说明与 stow_dispatch 同一实现')
  // T16 最终口径：两份文档都要能查到路由数、新工具与分项裁剪契约。
  for (const [label, text] of [['README', readme], ['DEMO', demo]]) {
    assert.ok(text.includes('18 条'), label + ' 必须写 18 条路由')
    assert.ok(text.includes('pack-delete'), label + ' 必须写 POST pack-delete 路由')
    assert.ok(text.includes('capabilityIds'), label + ' 必须写 /pack 的 capabilityIds 分项裁剪')
    assert.ok(text.includes('stow_pack_delete'), label + ' 必须列出 stow_pack_delete（第 12 个业务工具）')
    assert.ok(text.includes('stow_probe'), label + ' 必须区分宿主探针 stow_probe（第 13 个 stow_*）')
    assert.ok(text.includes('649'), label + ' 必须同步上轮回归基线计数 649')
  }
  // stow_brief 只读通道的文档契约（README + DEMO 都要可查到）。
  for (const [label, text] of [['README', readme], ['DEMO', demo]]) {
    assert.ok(text.includes('POST /api/guizhi/brief'), label + ' 必须写 POST /api/guizhi/brief')
    assert.ok(text.includes('stow_brief'), label + ' 必须列出 stow_brief 只读执行简报')
    assert.ok(text.includes('PACK_ID_REQUIRED'), label + ' 必须写关闭档缺 packId 的 400 PACK_ID_REQUIRED')
    assert.ok(text.includes('PACK_REQUIRED'), label + ' 必须写强制档无清单的 400 PACK_REQUIRED')
  }
})

test('S3：README / DEMO 同步磁盘技能补扫（host 优先、按 name 去重）与 toolFace.report.visible 实测字段', async () => {
  const readme = await readFile(new URL('README.md', ROOT), 'utf8')
  const demo = await readFile(new URL('docs/DEMO.md', ROOT), 'utf8')
  for (const [label, text] of [['README', readme], ['DEMO', demo]]) {
    assert.ok(text.includes('toolFace.report'), label + ' 必须写 toolFace.report')
    assert.ok(text.includes('report.visible'), label + ' 必须写 report.visible')
    assert.ok(text.includes('实测'), label + ' 必须说明这是实测字段')
    assert.ok(text.includes('不伪造'), label + ' 必须说明 report=null 不伪造')
  }
  assert.ok(readme.includes('磁盘'), 'README 必须说明技能清单磁盘补扫')
  assert.ok(readme.includes('host 优先'), 'README 必须说明 host 行优先合并')
  assert.ok(readme.includes('按 name 去重'), 'README 必须说明按 name 去重')
  assert.ok(demo.includes('磁盘'), 'DEMO 必须说明技能清单磁盘补扫')
  assert.ok(demo.includes('host 优先'), 'DEMO 必须说明 host 优先')
})

test('README / DEMO：测试计数一致（badge / 开发命令 / 状态），不残留旧计数 465', async () => {
  const readme = await readFile(new URL('README.md', ROOT), 'utf8')
  const demo = await readFile(new URL('docs/DEMO.md', ROOT), 'utf8')
  const digitsOnly = (text) => text.split('').filter((ch) => ch >= '0' && ch <= '9').join('')
  const numberBetween = (text, before, after) => {
    const start = text.indexOf(before)
    if (start < 0) return ''
    const from = start + before.length
    const end = text.indexOf(after, from)
    return end < 0 ? '' : digitsOnly(text.slice(from, end))
  }
  const badge = numberBetween(readme, 'badge/tests-', '%20passing')
  const dev = numberBetween(readme, 'node --test test/*.test.js', '个测试')
  const demoFullStart = demo.indexOf('全量：')
  const demoFull = demoFullStart < 0 ? '' : digitsOnly(demo.slice(demoFullStart + 3, demo.indexOf('通过', demoFullStart)))
  const statusAt = readme.indexOf('测试通过')
  const statusSlash = statusAt < 0 ? -1 : readme.lastIndexOf('/', statusAt)
  let statusFirst = ''
  let statusSecond = ''
  if (statusSlash >= 0) {
    let start = statusSlash - 1
    while (start >= 0 && readme[start] >= '0' && readme[start] <= '9') start -= 1
    let end = statusSlash + 1
    while (end < readme.length && readme[end] >= '0' && readme[end] <= '9') end += 1
    statusFirst = readme.slice(start + 1, statusSlash)
    statusSecond = readme.slice(statusSlash + 1, end)
  }
  assert.ok(badge !== '', 'README badge 必须写测试计数')
  assert.ok(dev !== '', 'README 开发命令必须写测试计数')
  assert.ok(demoFull !== '', 'DEMO 验证命令必须写全量 N/N')
  assert.ok(statusFirst !== '' && statusFirst === statusSecond, 'README 状态段必须写 N/N 测试通过')
  assert.equal(dev, badge, '开发命令计数必须与 badge 一致')
  assert.equal(statusFirst, badge, '状态段计数必须与 badge 一致')
  assert.equal(demoFull.slice(0, demoFull.length / 2), badge, 'DEMO 计数必须与 README 一致')
  assert.notEqual(badge, '465', '不得残留旧计数 465')
})

test('S3：README / DEMO 写明 dispatch kind map/pack + packId、降级矩阵、真机 67/67 诊断与技能探针结论', async () => {
  const readme = await readFile(new URL('README.md', ROOT), 'utf8')
  const demo = await readFile(new URL('docs/DEMO.md', ROOT), 'utf8')
  assert.ok(readme.includes('实验性：worker 派发与工具面诊断'), 'README 必须有「实验性：worker 派发与工具面诊断」小节')
  assert.ok(readme.includes('agent.ctx.tools.restrict'), 'README 必须写机制 agent.ctx.tools.restrict({ allow })')
  assert.ok(readme.includes('toolFaceApplied'), 'README 必须写 toolFaceApplied')
  assert.ok(readme.includes("kind: 'map' | 'pack'"), 'README 必须说明 dispatch 的 kind map/pack')
  assert.ok(readme.includes('packId'), 'README 必须说明 pack 时传 packId')
  assert.ok(readme.includes('503'), 'README 降级矩阵必须含 503')
  assert.ok(readme.includes('502'), 'README 降级矩阵必须含 502')
  assert.ok(readme.includes('不承诺严格 N'), 'README 必须明确 v1 不承诺严格 N')
  assert.ok(readme.includes('67/67'), 'README 必须写入真机 restrict 实测 67/67 未缩减')
  assert.ok(demo.includes('toolFaceApplied'), 'DEMO 必须演示 toolFaceApplied')
  assert.ok(demo.includes('67/67'), 'DEMO 必须写入真机 restrict 实测 67/67 未缩减')
  assert.ok(demo.includes('worker 工具面诊断'), 'DEMO not-run 清单必须含 worker 工具面诊断')
  assert.ok(demo.includes('技能新会话可见性'), 'DEMO not-run 清单必须含技能新会话可见性')
  assert.ok(demo.includes('32→32'), 'DEMO 必须写入真机技能探针结果 32→32')
  for (const [label, text] of [['README', readme], ['DEMO', demo]]) {
    for (const phrase of ['热加载无需重启', '无需重启', '已隔离工具', '严格只带', '热加载已生效']) {
      assert.equal(text.includes(phrase), false, label + ' 不得出现「' + phrase + '」')
    }
    assertNoPromiseClaims(text, label)
    assert.equal(/416/.test(text), false, label + ' 不得残留旧的 416 测试计数')
  }
})


test('产品口径（质量调整效率）：README/DEMO/client/TOOL_SPECS 写清收益口径、真机 67/67 诊断与不承诺项', async () => {
  const source = await readClientSource()
  const readme = await readFile(new URL('README.md', ROOT), 'utf8')
  const demo = await readFile(new URL('docs/DEMO.md', ROOT), 'utf8')
  const byName = new Map(TOOL_SPECS.map((spec) => [spec.name, spec]))
  const dispatchSpec = byName.get('stow_dispatch')
  // 1) 定位：可交接的装配清单 + 软派单载荷，不承诺省 token
  assert.ok(readme.includes('软派单载荷'), 'README 定位必须写软派单载荷')
  assert.ok(readme.includes('交接'), 'README 定位必须提交接')
  assert.equal(readme.includes('能用的工具包'), false, '不得保留「能用的工具包」式过度承诺')
  // 2) 效率口径：质量调整效率
  assert.ok(readme.includes('## 效率口径：质量调整效率'), 'README 必须有「效率口径：质量调整效率」小节')
  assert.ok(readme.includes('(token + 人工时间 + 返工) / 成功率'), '必须给出综合成本定义')
  assert.ok(readme.includes('当前工具可见量不变，不承诺节省'), 'token 项必须如实写工具可见量不变')
  for (const metric of ['成功率', '返工轮数', '工具误用', '人工交接时间', 'token 消耗']) {
    assert.ok(readme.includes(metric), '成功度量必须包含 ' + metric)
  }
  assert.ok(readme.includes('A/B'), '度量必须说明需 A/B 实测')
  assert.ok(readme.includes('不伪造'), '必须说明不伪造数字')
  assert.ok(demo.includes('质量调整效率'), 'DEMO 必须同步质量调整效率口径')
  // 3) 真机工具面诊断证据（三处文档 + 工具描述）
  for (const [label, text] of [['README', readme], ['DEMO', demo], ['client.js', source]]) {
    assert.ok(text.includes('67/67'), label + ' 必须写 restrict 真机实测 67/67 未缩减')
    assert.ok(text.includes('report.visible'), label + ' 必须保留 report.visible 诊断证据')
    assert.ok(text.includes('leaked'), label + ' 必须保留 leaked 诊断证据')
  }
  assert.ok(dispatchSpec !== undefined, 'TOOL_SPECS 必须有 stow_dispatch')
  assert.ok(dispatchSpec.description.includes('工具面诊断'), 'stow_dispatch 描述必须用工具面诊断口径')
  assert.ok(dispatchSpec.description.includes('软约束'), 'stow_dispatch 描述必须写软约束')
  assert.ok(dispatchSpec.description.includes('67/67'), 'stow_dispatch 描述必须写真机实测 67/67')
  assert.ok(dispatchSpec.description.includes('不承诺'), 'stow_dispatch 描述必须写不承诺项')
  // 4) 全文不得再出现承诺性卖点（否定句除外）
  assertNoPromiseClaims(readme, 'README')
  assertNoPromiseClaims(demo, 'DEMO')
  assertNoPromiseClaims(source, 'client.js')
  assertNoPromiseClaims(dispatchSpec.description, 'stow_dispatch 描述')
})

/* ---------------------------------------------------------------------------
 * 2026-11-28：第四屏「清单」与档位（关闭 / 强制）静态同步（设计 §5.4）
 * ------------------------------------------------------------------------- */

/** Slice one client.js block by its start marker and the next marker. */
function clientBlock(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker)
  assert.ok(start >= 0, label + '：client.js 必须包含 ' + startMarker)
  const end = source.indexOf(endMarker, start + startMarker.length)
  assert.ok(end > start, label + '：找不到结束标记 ' + endMarker)
  return source.slice(start, end)
}

test('client.js（第四屏「清单」）：页签顺序、档位控件「关闭/强制」与边界/口径文案', async () => {
  const source = await readClientSource()
  // 1) 同一面板四屏：整理 / 场景 / 工作流 / 清单（PANEL_ORDER 不变，仍是同一槽位）
  const tabsBlock = clientBlock(source, 'var TABS = [', '\n  ]', 'TABS')
  const tabs = [...tabsBlock.matchAll(/\{ id: '([^']+)', title: '([^']+)' \}/g)].map((match) => [match[1], match[2]])
  assert.deepEqual(tabs, [
    ['clean', '整理'],
    ['scenarios', '场景'],
    ['map', '工作流'],
    ['packs', '清单'],
  ], '页签顺序必须是 整理/场景/工作流/清单（第四屏「清单」）')
  assert.ok(source.includes('整理 / 场景 / 工作流 / 清单'), '文件头必须声明四屏结构')
  assert.match(source, /var PANEL_ORDER = 20/, 'PANEL_ORDER 不变（同一面板槽位）')
  // 2) 档位分段控件只做「关闭 / 强制」（设计 §5.3 决策 1）
  const modeBlock = clientBlock(source, 'var DELEGATE_MODES = [', '\n  ]', 'DELEGATE_MODES')
  const modes = [...modeBlock.matchAll(/\{ id: '([^']+)', label: '([^']+)' \}/g)].map((match) => [match[1], match[2]])
  assert.deepEqual(modes, [
    ['off', '关闭'],
    ['force', '强制'],
  ], '派单模式只能是 关闭/强制 两档')
  assert.equal(modes.length, 2, '不得出现「提示」「代劳」等第三档')
  // 3) 清单页：标题、空态、空清单徽标、六项元数据与 10 条上限
  const packsBlock = clientBlock(source, 'function renderPacks() {', '      function renderBody() {', 'renderPacks')
  for (const phrase of [
    '装配清单',
    '派单模式',
    '边界：只对归置的派单入口生效；原生子代理不受影响。',
    '不统计 token 节省：工具可见量不变，归置不承诺节省 token。',
    '还没有装配清单。',
    '去工作流页生成装配清单',
    '关闭：归置的派单入口不强制带清单；强制：草稿与派发必须按清单走',
    '关闭不影响清单生成与展示',
  ]) {
    assert.ok(packsBlock.includes(phrase), '清单页缺少「' + phrase + '」')
  }
  const rowBlock = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  for (const label of ['阶段', '工具', '技能', '体积', '使用', '最近使用', '空清单', "'未知'", '未知不按 0 处理']) {
    assert.ok(rowBlock.includes(label), '清单行缺少「' + label + '」')
  }
  assert.match(source, /var PACK_LIST_LIMIT = 10/, '清单页最多 10 条（设计 §5.4）')
  assert.ok(source.includes('按 createdAt 倒序'), '清单列表必须按 createdAt 倒序')
  // 4) 档位保存：POST /api/guizhi/settings，非乐观更新，失败保留原显示
  const saveBlock = clientBlock(source, '切换派单模式（关闭 / 强制）', '      function onScan() {', 'onDelegateModeChange')
  for (const phrase of [
    "apiRequest('settings'",
    "method: 'POST'",
    'body: { delegate: { mode: mode } }',
    '不做乐观更新',
    '保存中…',
    '已保存',
    '保存失败',
  ]) {
    assert.ok(saveBlock.includes(phrase), '档位保存缺少「' + phrase + '」')
  }
  assert.ok(saveBlock.includes("mode !== 'off' && mode !== 'force'"), '客户端也必须只接受 off/force')
  // 5) 清单页只读：除档位保存外没有写操作（渲染函数内不得直接 apiRequest）
  assert.equal(packsBlock.includes('apiRequest('), false, 'renderPacks 不得直接发写请求（数据只来自 GET state）')
  assert.ok(source.includes('data.settings'), '客户端必须消费 GET state 的 settings')
  assert.ok(source.includes('data.packs'), '客户端必须消费 GET state 的 packs 摘要')
  // 6) 文案守卫覆盖新增文案；不得把「归置内强制」说成全局强制
  assertNoPromiseClaims(packsBlock, '清单页文案')
  assertNoPromiseClaims(modeBlock, '派单模式文案')
  assertNoPromiseClaims(saveBlock, '档位保存文案')
  for (const forbidden of ['全局强制', '所有子代理', '原生子代理也', '强制所有', '强制每个']) {
    assert.equal(source.includes(forbidden), false, '不得出现被禁正向措辞「' + forbidden + '」')
  }
})

test('client.js（清单页数据口径）：未知不按 0、使用次数=应用+草稿+派发、体积只是 JSON 字节', async () => {
  const source = await readClientSource()
  const usageBlock = clientBlock(source, 'function packUsageCount(usage) {', '\n      }', 'packUsageCount')
  for (const field of ['applied', 'drafted', 'dispatched']) {
    assert.ok(usageBlock.includes(field), '使用次数口径必须含 ' + field)
  }
  assert.ok(usageBlock.includes('null'), '取值缺失必须返回 null（未知），不得返回 0')
  assert.ok(source.includes('function packUsageDetail('), '使用次数必须有 tooltip 明细（五项计数）')
  const detailBlock = clientBlock(source, 'function packUsageDetail(usage) {', '\n      }', 'packUsageDetail')
  for (const label of ['生成', '预览', '应用', '草稿', '派发']) {
    assert.ok(detailBlock.includes(label), 'tooltip 明细必须含「' + label + '」')
  }
  const bytesBlock = clientBlock(source, 'function bytesText(value) {', '\n      }', 'bytesText')
  assert.ok(bytesBlock.includes('value < 1024'), '体积按字节阈值渲染')
  assert.ok(bytesBlock.includes("' B'") && bytesBlock.includes("' KB'") && bytesBlock.includes("' MB'"), '体积单位 B/KB/MB')
  assert.ok(bytesBlock.includes('return null'), '非法体积返回 null（未知不按 0）')
  assert.ok(source.includes("packMetaItem('bytes', '体积'"), '清单行必须展示体积')
  assert.ok(source.includes('JSON 体积'), '清单页必须写清这是 JSON 体积（设计 §5.4）')
  assert.ok(detailBlock.includes('使用次数 = 应用 + 草稿 + 派发'), 'tooltip 必须写明使用次数口径（设计 §5.2）')
  // 空清单徽标只在工具与技能都为 0 时出现
  const rowBlock = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  assert.ok(rowBlock.includes('tools === 0 && skills === 0'), '空清单判定必须是工具与技能都为 0')
})

/* ---------------------------------------------------------------------------
 * 2026-11-28 T9：清单行「复制执行简报」与高级折叠区（stow_brief）
 * ------------------------------------------------------------------------- */

test('client.js（stow_brief）：清单行「复制执行简报」按钮、POST brief 与成功/失败提示', async () => {
  const source = await readClientSource()
  assert.ok(source.includes('复制执行简报'), '清单行必须有「复制执行简报」按钮')
  assert.ok(source.includes('正在生成执行简报…'), '生成中必须显示忙碌文案')
  assert.ok(source.includes('按这份清单生成执行简报并复制到剪贴板（只读，不写文件）'), '按钮 title 必须说明只读')
  const handler = clientBlock(source, 'function onCopyBrief(pack) {', '/** The polled dispatch view', 'onCopyBrief')
  assert.ok(handler.includes("apiRequest('brief'"), '必须调用 brief 路由')
  assert.ok(handler.includes("method: 'POST'"), 'brief 必须是 POST')
  assert.ok(handler.includes('body: { packId: packId }'), 'body 必须带 packId')
  assert.ok(handler.includes("'已复制「' + displayTitle + '」执行简报。'"), '成功提示必须包含清单标题')
  assert.ok(handler.includes('复制失败：浏览器未授权剪贴板'), '剪贴板失败提示必须可读')
  assert.ok(handler.includes('生成执行简报失败：'), '接口失败提示必须可读')
  assert.ok(handler.includes('执行简报为空：服务端没有返回 text。'), '空 text 必须可读报错')
  assert.ok(handler.includes('这份清单缺少 id，无法生成执行简报。'), '缺 id 必须可读报错')
  const row = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  assert.ok(row.includes('onCopyBrief(pack)'), '清单行按钮必须绑定 onCopyBrief')
  assert.ok(row.includes('复制执行简报'), '清单行按钮文案必须是「复制执行简报」')
  assert.ok(source.includes('briefCopy.error !== '), '复制状态必须渲染失败提示')
  assertNoPromiseClaims(handler, '复制执行简报 handler')
  assertNoPromiseClaims(row, '清单行「复制执行简报」文案')
})

test('client.js（高级折叠区）：技能安装移入 details「高级（可选）…」，含 disable-model-invocation 说明', async () => {
  const source = await readClientSource()
  const summary = '高级（可选）：把清单编译成工作流技能（默认不会自动让模型加载）'
  assert.ok(source.includes(summary), '必须使用「高级（可选）」details summary 文案')
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', 'renderMapActions')
  assert.ok(actions.includes(summary), '高级区必须在工作流操作区')
  const detailsStart = actions.indexOf("h('details'")
  assert.ok(detailsStart >= 0, '必须使用 details 折叠高级区')
  const detailsBlock = actions.slice(detailsStart)
  for (const phrase of [
    '应用时安装工作流技能',
    'disable-model-invocation: true',
    '不会被模型自动加载',
    '要启用请手改这一行并新会话/重启',
    '写入 $DSH_HOME/skills/stow-<id>/SKILL.md，可回滚',
  ]) {
    assert.ok(detailsBlock.includes(phrase), '高级区缺少「' + phrase + '」')
  }
  assert.ok(actions.indexOf("id: 'gz-install-skill'") > detailsStart, '技能安装复选框必须在 details 高级区内')
  assertNoPromiseClaims(detailsBlock, '高级折叠区文案')
})

test('client.js（12 工具）：操作区技术详情同步 12 个 stow_* 数，且新增文案无承诺措辞', async () => {
  const source = await readClientSource()
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', 'renderMapActions')
  assert.ok(actions.includes('12 个 stow_*'), '操作区技术详情必须同步 12 个 stow_* 工具')
  assert.ok(source.includes('stow_dispatch'), 'client 必须说明与 stow_dispatch 同一实现')
  assertNoPromiseClaims(source, 'client.js')
})

test('client.js + 静态预览（P0-2 去黑话）：主表面通俗中文与诚实边界，工程字段与探针细节折叠进 details', async () => {
  const source = await readClientSource()
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')

  // 1) renderClean：表头去 owners，原始字段口径与 stow_probe 折叠进 details
  const clean = clientBlock(source, 'function renderClean() {', '/** owners -> chips', 'renderClean')
  assert.equal(clean.includes('归属（owners）'), false, '整理页表头不得暴露原始字段名 owners')
  assert.ok(clean.includes("h('th', {}, '归属插件')"), '整理页表头必须使用「归属插件」')
  assert.ok(clean.includes('技术详情（字段与统计口径）'), 'owners 与 used30d = null 必须折叠进技术详情')
  assert.ok(clean.indexOf('used30d = null') > clean.indexOf('技术详情（字段与统计口径）'), 'used30d = null 必须位于技术详情内')
  assert.ok(clean.indexOf('stow_probe') > clean.indexOf('技术详情（排查方式）'), 'stow_probe 排查提示必须位于技术详情内')

  // 2) renderSources：format-1 折叠进 details
  const sources = clientBlock(source, 'function renderSources() {', '/** Opt-in: install', 'renderSources')
  assert.ok(sources.indexOf('format-1 目录') > sources.indexOf('技术详情（目录格式、缓存与信任边界）'), 'format-1 必须折叠进目录源技术详情')

  // 3) renderResult：dispatchPack 表面不暴露 toolFaceApplied / report.visible / leaked / 67/67，统一收进诊断详情
  const dispatchPack = clientBlock(source, "if (result.kind === 'dispatchPack') {", 'return null', 'dispatchPack')
  const diagAt = dispatchPack.indexOf('诊断详情（工具面与实测数据）')
  const surfaceStart = dispatchPack.indexOf('var dispatchChildren = [')
  const surfaceEnd = dispatchPack.indexOf('if (toolFaceReport !== null)')
  assert.ok(diagAt > 0 && surfaceStart >= 0 && surfaceEnd > surfaceStart, '必须能定位 dispatchPack 表面与诊断详情')
  const surfaceBlock = dispatchPack.slice(surfaceStart, surfaceEnd)
  for (const jargon of ['toolFaceApplied', 'report.visible', 'leaked', '67/67', 'stow_dispatch']) {
    assert.equal(surfaceBlock.includes(jargon), false, 'dispatchPack 主表面不得直接暴露工程术语「' + jargon + '」')
    assert.ok(dispatchPack.slice(dispatchPack.indexOf('var diagDetails = ['), diagAt).includes(jargon), '诊断详情必须保留「' + jargon + '」')
  }

  // 4) renderMapActions 与 renderPacks：内部错误码、路径与 token 口径折叠进 details
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', 'renderMapActions')
  assert.ok(actions.indexOf('400 PACK_REQUIRED') > actions.indexOf('技术详情（接口口径与工具面诊断）'), '400 PACK_REQUIRED 必须折叠进技术详情')
  const packs = clientBlock(source, 'function renderPacks() {', 'function renderBody() {', 'renderPacks')
  const packsTechAt = packs.indexOf('技术详情（文件路径与字段口径）')
  assert.ok(packsTechAt > 0, '清单页必须有技术详情折叠区')
  assert.ok(packs.indexOf('packs/<id>.json') > packsTechAt && packs.indexOf('SKILL.md') > packsTechAt, '清单页内部路径文件名必须折叠进技术详情')

  // 5) 静态预览同步去黑话与禁用承诺守卫
  assert.equal(preview.includes('归属（owners）'), false, '静态预览表头不得暴露 owners')
  assert.ok(preview.includes('<th>归属插件</th>'), '静态预览表头必须使用「归属插件」')
  assert.ok(preview.includes('技术详情（字段与统计口径）') && preview.includes('技术详情（接口口径与工具面诊断）') && preview.includes('技术详情（文件路径与字段口径）'), '静态预览必须同步各处技术详情 details')
  for (const banned of ['已隔离工具', '严格只带', '热加载无需重启', '无需重启', '热加载已生效', '工具面已隔离', '派发受限子代理', '派发受限 worker', '自动应用', '应用即安装']) {
    assert.equal(preview.includes(banned), false, '静态预览不得出现禁用承诺「' + banned + '」')
  }
  assertNoPromiseClaims(preview, 'docs/ui-preview.html')
})

/* ---------------------------------------------------------------------------
 * 2026-11-28 T6 修复后：force 档派单入口（B2）、packs.total 文案（B3）、体积口径注（B4）
 * ------------------------------------------------------------------------- */

const FORCE_MAP_HINT = '「强制」档只接受按清单派发；可先切回关闭再拆地图。'

test('client.js（B2 force 档）：map 拆解按钮禁用 + 说明；结果卡显示「当前档位：」；onDispatchPack 缺省 packId 分支', async () => {
  const source = await readClientSource()

  // 1) onDispatch 在强制档先拦截并给出可读说明；off 档仍保留 map 拆解（旧行为）
  const dispatchBlock = clientBlock(source, '      function onDispatch() {', '      function onDispatchPack(explicitPackId) {', 'onDispatch')
  assert.ok(dispatchBlock.includes("if (effectiveDelegateMode === 'force')"), 'onDispatch 必须先判断强制档')
  assert.ok(dispatchBlock.includes(FORCE_MAP_HINT), '强制档点击 map 拆解必须给出可读说明')
  assert.ok(dispatchBlock.includes("body: { kind: 'map' }"), 'off 档必须保留 map 拆解请求（旧行为不变）')
  assert.ok(
    dispatchBlock.indexOf("effectiveDelegateMode === 'force'") < dispatchBlock.indexOf("body: { kind: 'map' }"),
    '强制档守卫必须在发请求之前',
  )

  // 2) 空工作流页的 map 拆解按钮：强制档禁用并带 title/说明
  const mapBlock = clientBlock(source, 'var forceMapDispatch = effectiveDelegateMode', '\n        } else {', 'renderMap-force')
  assert.ok(mapBlock.includes('var dispatchDisabled = action.busy !== \'\' || !dispatchSupported || !hasScenarios || dispatchRunning || forceMapDispatch'), '强制档下 map 拆解按钮必须禁用')
  assert.ok(mapBlock.includes("dispatchHint = '" + FORCE_MAP_HINT + "'"), '禁用时必须渲染说明文案')
  assert.ok(mapBlock.includes("title: forceMapDispatch ? '" + FORCE_MAP_HINT + "' : undefined"), '禁用按钮必须带 title 说明')

  // 3) 结果卡：map 派单与 pack 派单都显示「当前档位：」+ delegateModeText()
  assert.ok(source.includes("'当前档位：' + delegateModeText()"), '派单结果卡必须显示当前档位')
  const modeCardCount = source.split("'当前档位：' + delegateModeText()").length - 1
  assert.ok(modeCardCount >= 2, 'map 派单与 pack 派单结果卡都要显示当前档位，实际 ' + String(modeCardCount))
  const modeTextBlock = clientBlock(source, 'function delegateModeText() {', '\n      }', 'delegateModeText')
  assert.ok(modeTextBlock.includes("return '关闭'") && modeTextBlock.includes("return '强制'") && modeTextBlock.includes("return '未知'"), '档位文案必须是 关闭/强制/未知（未知不猜默认）')

  // 4) onDispatchPack：force 档允许省略 packId（字面量 body { kind: 'pack' }），off 档带显式 packId
  const packBlock = clientBlock(source, '      function onDispatchPack(explicitPackId) {', '/** Open the background Session only', 'onDispatchPack')
  assert.ok(packBlock.includes("var forceMode = effectiveDelegateMode === 'force'"))
  assert.ok(packBlock.includes("if (!forceMode && targetPackId === '')"), 'off 档无 targetPackId 必须先给出可读错误')
  assert.ok(packBlock.includes('先生成装配清单：派发 worker 需要最近一次装配清单 id'), 'off 档缺 id 的错误文案必须保留')
  assert.ok(packBlock.includes("if (forceMode && packId === '')"), 'force 档允许省略 packId（取最近一份由服务端解析）')
  assert.ok(packBlock.includes("body: { kind: 'pack' }"), 'force 缺省路径必须只发 kind=pack')
  assert.ok(packBlock.includes("body: { kind: 'pack', packId: packId }"), 'off/显式路径必须带 packId')
  assert.ok(
    packBlock.indexOf("body: { kind: 'pack' }") < packBlock.indexOf("body: { kind: 'pack', packId: packId }"),
    'force 缺省分支必须在显式 packId 分支之前',
  )

  // 5) 操作区：off 档无 lastPackId 时 worker 按钮禁用；force 档允许省略
  assert.ok(source.includes("disabled: busy || (!forceMode && lastPackId === '')"), 'off 档无清单 id 时 worker 按钮禁用，force 档可点')
  assert.ok(source.includes('「强制」档：不指定装配清单，按最近一份派发 worker（实验性）'), 'force 档按钮 title 必须说明缺省语义')
  assert.ok(source.includes('「派发 worker（实验性）」需要最近一次装配清单'), 'off 档无 id 时必须提示先生成装配清单')

  // 6) 文案守卫：新增 force 档文案不得卖承诺，也不得说成全局强制
  assertNoPromiseClaims(dispatchBlock, '强制档 map 拆解文案')
  assertNoPromiseClaims(mapBlock, '强制档 map 按钮说明')
  assertNoPromiseClaims(packBlock, 'worker 派发文案')
  assertNoPromiseClaims(source, 'client.js')
  for (const forbidden of ['全局强制', '强制所有', '原生子代理也强制', '所有子代理']) {
    assert.equal(source.includes(forbidden), false, '不得出现被禁正向措辞「' + forbidden + '」')
  }
})

test('client.js（B3/B4）：packs.total 三种文案（最近 X / 共 N 份、N 份、缺失→未知）与体积口径注', async () => {
  const source = await readClientSource()

  // 1) packTotal 只接受非负有限数字；缺失/非法 = null（未知，不按 0）
  assert.ok(
    source.includes("var packTotal = packsDoc !== null && typeof packsDoc.total === 'number'"),
    'packTotal 必须读取 GET state 的 packs.total',
  )
  assert.ok(source.includes('Number.isFinite(packsDoc.total)'), '非法数字必须过滤')
  assert.ok(source.includes('packsDoc.total >= 0'), '负数不是合法总数')
  assert.ok(source.includes('? packsDoc.total : null'), '缺失/非法时必须为 null（未知），不得猜 0')

  // 2) 三种文案：截断时「最近 X / 共 N 份」；未截断「N 份」；total 缺失「未知」
  const packsBlock = clientBlock(source, 'function renderPacks() {', '      function renderBody() {', 'renderPacks')
  assert.ok(packsBlock.includes('packTotal === null'), '必须处理 total 缺失')
  assert.ok(packsBlock.includes("metaText = '未知'"), 'total 缺失必须显示「未知」，不按 0')
  assert.ok(packsBlock.includes('packTotal > rows.length'), '截断判定用 total 与已显示条数比较')
  assert.ok(
    packsBlock.includes("'最近 ' + String(rows.length) + ' / 共 ' + String(packTotal) + ' 份'"),
    '截断文案必须是「最近 X / 共 N 份」',
  )
  assert.ok(packsBlock.includes("String(packTotal) + ' 份'"), '未截断文案必须是「N 份」')

  // 3) B4：体积口径注（字节数 ≠ 上下文成本）
  assert.ok(source.includes('体积 = 清单 JSON 的字节数，不是上下文成本。'), '清单页必须有体积口径注（B4）')

  // 4) 文案守卫覆盖新增文案
  assertNoPromiseClaims(packsBlock, '清单页 total 文案')
  assertNoPromiseClaims('体积 = 清单 JSON 的字节数，不是上下文成本。', '体积口径注')
  assertNoPromiseClaims(FORCE_MAP_HINT, '强制档说明')
  for (const forbidden of ['全局强制', '强制所有', '原生子代理也强制']) {
    assert.equal(source.includes(forbidden), false, '不得出现被禁正向措辞「' + forbidden + '」')
  }
})

/* ---------------------------------------------------------------------------
 * T13/T14（2026-11-29）：生成范围分项选择、查看分项、删除二次确认
 * ------------------------------------------------------------------------- */

test('client.js（T13/T14 生成范围）：details「生成范围：已选 X / N 个能力点」、全选/全不选/阶段级控件与 capabilityIds 提交', async () => {
  const source = await readClientSource()
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', 'renderMapActions')
  assert.ok(actions.includes("h('details', { className: 'gz-details', id: 'gz-pack-scope' }"), '生成范围必须是可折叠 details（id=gz-pack-scope）')
  assert.ok(actions.includes("'生成范围：已选 ' + String(scopeSelected) + ' / ' + String(scopeTotal) + ' 个能力点'"), '生成范围 summary 必须显示已选/总数')
  for (const phrase of ['全选', '全不选', '本阶段全选', '本阶段全不选', '默认全选；只把勾选的能力点写进本次装配清单。']) {
    assert.ok(actions.includes(phrase), '生成范围缺少「' + phrase + '」')
  }
  assert.ok(source.includes('var packScopeExcludedHook = useState({})'), '默认全选：排除表初始为空即全部选中')
  assert.ok(source.includes('packScopeExcluded[capability.key] !== true'), '默认全选：只有排除表明确 true 才不选')
  assert.ok(source.includes("setAction({ busy: '', message: '', error: '至少选择一个能力点"), '全不选后必须给出可读错误')
  assert.ok(
    source.includes("return apiRequest('pack', { method: 'POST', body: { stageIds: stageIds, capabilityIds: capabilityIds, title: title } })"),
    '生成请求必须携带 stageIds + capabilityIds + title',
  )
  assert.ok(
    source.includes("if (packScopeExcluded[scopeKey] !== true && scopeKey.indexOf('::') < 0) selectedKeys.push(scopeKey)"),
    '兜底 key（含 ::）不得提交给服务端',
  )
  assert.ok(
    source.includes("'本次分项 ' + String(generatedRows.length) + ' 个 · 阶段 ' + String(generatedStages) + ' 个'"),
    '结果卡必须显示分项数与阶段数',
  )
  assertNoPromiseClaims(actions, '生成范围文案')
})

test('client.js（T13/T14 查看分项）：清单行「查看分项」POST brief，行内展开/收起，pre.gz-pack-brief', async () => {
  const source = await readClientSource()
  const handler = clientBlock(source, 'function onLoadBrief(pack) {', '/** 清单行「删除」', 'onLoadBrief')
  assert.ok(handler.includes("apiRequest('brief'"), '查看分项必须复用 brief 路由')
  assert.ok(handler.includes("method: 'POST'"), 'brief 必须 POST')
  assert.ok(handler.includes('body: { packId: packId }'), 'body 必须带 packId')
  for (const phrase of ['这份清单缺少 id，无法查看分项。', '分项为空：服务端没有返回 text。', '加载分项失败：']) {
    assert.ok(handler.includes(phrase), '查看分项缺少「' + phrase + '」')
  }
  assert.ok(handler.includes('text: text'), '服务端文本必须原样渲染（≤3000 硬上限由服务端保证）')
  assert.equal(handler.includes('chars.length > 3000'), false, '面板不得二次截断（与 lib/brief.js 重复的规则必须删除）')
  assert.ok(source.includes("if (line.indexOf('…（') === 0) { detail.truncated = true; continue }"), '面板必须按服务端截断标记显示「文本已截断」')
  assert.ok(handler.includes("if (packView.packId === packId && packView.text !== '')"), '再次点击必须收起分项（只读、不重复请求）')
  const row = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  assert.ok(row.includes("'查看分项'"), '按钮文案必须是「查看分项」')
  assert.ok(row.includes("'收起分项'"), '展开后按钮必须变成「收起分项」')
  assert.ok(row.includes("'加载分项…'"), '加载中必须有忙碌文案')
  assert.ok(row.includes('renderBriefDetail(packView.text)'), '分项必须渲染为结构化卡片')
  assert.ok(source.includes('function parseBriefDetail(text) {'), '必须把 brief 文本解析成结构化分项')
  assert.ok(source.includes('function renderBriefDetail(text) {'), '必须有结构化分项渲染器')
  for (const className of ['gz-brief', 'gz-brief-stage', 'gz-brief-cap', 'gz-brief-status', 'gz-brief-checks']) {
    assert.ok(source.includes("className: '" + className + "'"), '结构化分项缺少 ' + className)
  }
  assert.ok(source.includes("h('pre', { className: 'gz-pack-brief' }, text)"), '解析失败时必须回退到 pre.gz-pack-brief')
  assert.ok(source.includes('去「清单」页点「查看分项」可查看每个能力点的执行简报（只读，不派发）。'), '结果卡必须提示查看分项入口')
  assertNoPromiseClaims(handler, '查看分项 handler')
  assertNoPromiseClaims(row, '清单行查看分项文案')
})

test('client.js（T13/T14 删除）：二次确认（确认删除/取消）、POST pack-delete、删除范围说明与结果提示', async () => {
  const source = await readClientSource()
  const handler = clientBlock(source, 'function onDeletePack(pack) {', 'function renderMapActions() {', 'onDeletePack')
  assert.ok(handler.includes("apiRequest('pack-delete'"), '必须调用 pack-delete 路由')
  assert.ok(handler.includes("method: 'POST'"), 'pack-delete 必须 POST')
  assert.ok(handler.includes('body: { packId: packId }'), 'body 必须带 packId')
  assert.ok(handler.includes('deleteArm.id !== packId'), '必须先经过二次确认（armed id 匹配）才删除')
  assert.ok(handler.includes("'已删除清单 ' + packId + '（快照 ' + deleteSnapshot + ' 可回滚）'"), '成功提示必须包含快照可回滚')
  assert.ok(handler.includes("'删除清单失败：'"), '失败提示必须可读')
  const row = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  for (const phrase of ["'删除'", "'确认删除'", "'取消'", "'删除中…'", '删除会先建快照，可回滚', '这份清单缺少 id，无法删除。', 'gz-btn-danger']) {
    assert.ok(row.includes(phrase), '删除二次确认缺少「' + phrase + '」')
  }
  assert.ok(row.includes("deleteArm.id === rowPackId && rowPackId !== ''"), '确认/取消按钮只在二次确认后出现')
  assert.ok(
    source.includes('删除先建快照（可回滚状态）：只删清单状态、提案、用量与导出的 packs/<id>.json，保留已安装 SKILL.md；已删的导出 JSON 需重新「应用」生成。'),
    '清单页必须有删除范围说明',
  )
  assertNoPromiseClaims(handler, '删除清单 handler')
  assertNoPromiseClaims(row, '删除二次确认文案')
})

/* ---------------------------------------------------------------------------
 * Batch 2 (2026-12-06)：P1-1 ~ P1-4 客户端与静态预览同步契约
 * ------------------------------------------------------------------------- */

test('client.js + 静态预览（P1-1 清单复用与删除撤销）：行内草稿/派发 + 撤销删除横幅', async () => {
  const source = await readClientSource()
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')

  const row = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  assert.ok(row.includes("'生成派单草稿'") && row.includes('onDraft(rowPackId)'), '清单行必须提供直接生成派单草稿入口')
  assert.ok(row.includes("'按此派发（实验性）'") && row.includes('onDispatchPack(rowPackId)'), '清单行必须提供直接按此派发入口')
  assert.ok(row.includes("rowPackId === '' || (data !== null && data !== undefined && data.dispatchSupported === false)"), '缺少 id 或宿主不支持后台派单时必须禁用按此派发')

  const packs = clientBlock(source, 'function renderPacks() {', '      function renderBody() {', 'renderPacks')
  assert.equal(packs.includes('apiRequest('), false, 'renderPacks 仍不得直接发请求')
  assert.ok(packs.includes("dispatch !== null && dispatch.kind === 'pack' ? renderDispatchStatus() : null"), '清单页必须展示 worker 派单状态')
  assert.ok(packs.includes('showPackResult ? renderResult() : null'), '清单页必须展示草稿/派发/回滚结果卡')
  assert.ok(packs.includes("id: 'gz-pack-undo-banner'") && packs.includes("id: 'gz-pack-undo-delete'"), '删除后必须在清单页提供撤销删除横幅与按钮')
  assert.ok(packs.includes("'撤销删除（恢复状态）'") && packs.includes('onRollback(deletedUndo.snapshotId)'), '撤销删除必须调用 onRollback(snapshotId)')
  assert.ok(packs.includes('撤销可恢复清单状态、提案与用量记录；若此前已导出过清单文件，需在工作流页重新「应用」生成。'), '撤销删除必须如实说明导出 JSON 需重新应用')

  const del = clientBlock(source, 'function onDeletePack(pack) {', 'function renderQuickPipeline(hasMap) {', 'onDeletePack')
  assert.ok(del.includes('setSnapshotId(rawSnapshotId)') && del.includes('setDeletedUndo({ packId: packId, snapshotId: rawSnapshotId'), '删除成功后必须自动回填 snapshotId 并记录撤销态')
  const rollback = clientBlock(source, 'function onRollback(explicitSnapshotId) {', 'function onDraft(explicitPackId) {', 'onRollback')
  assert.ok(rollback.includes('setDeletedUndo(null)'), '回滚成功后必须清除撤销删除横幅')

  assert.ok(preview.includes('data-pack-draft=') && preview.includes('data-pack-dispatch='), '静态预览清单行必须包含草稿与派发入口')
  assert.ok(preview.includes('id="gz-pack-undo-banner"') && preview.includes('id="gz-pack-undo-delete"') && preview.includes('撤销删除（恢复状态）'), '静态预览必须同步撤销删除横幅')
  assertNoPromiseClaims(row, 'P1-1 renderPackRow')
  assertNoPromiseClaims(packs, 'P1-1 renderPacks')
  assertNoPromiseClaims(del, 'P1-1 onDeletePack')
  assertNoPromiseClaims(rollback, 'P1-1 onRollback')
})

test('client.js + 静态预览（P1-2 整理页明细切换）：工具/插件/技能三视图、卡片联动与未知降级', async () => {
  const source = await readClientSource()
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')

  assert.ok(source.includes("var cleanViewHook = useState('tools')"), '整理页明细默认视图必须是 tools')
  const clean = clientBlock(source, 'function renderClean() {', '/** owners -> chips', 'renderClean')
  assert.ok(clean.includes("className: 'gz-card gz-card-btn'") && clean.includes("'aria-pressed': cleanView === card.view ? 'true' : 'false'"), '顶部插件/工具/技能卡片必须可点击切换视图')
  for (const viewId of ['tools', 'plugins', 'skills']) {
    assert.ok(clean.includes("'gz-clean-view-' + viewOption.id") && clean.includes("{ id: '" + viewId + "'"), '分段切换必须包含 ' + viewId)
    assert.ok(preview.includes('id="gz-clean-view-' + viewId + '"') && preview.includes('data-clean-card="' + viewId + '"'), '静态预览必须同步 ' + viewId + ' 视图入口')
  }
  assert.ok(clean.includes('scan.plugins') && clean.includes('scan.skills'), '整理页必须复用 scan.plugins 与 scan.skills')
  assert.ok(clean.includes('未返回插件明细列表，不伪造条目') && clean.includes('未返回技能明细列表，不伪造条目'), '明细缺失时必须诚实降级、不伪造条目')
  assert.ok(clean.includes("h('th', {}, '版本')") && clean.includes("h('th', {}, '来源')"), '插件表必须渲染插件/版本/来源')
  assert.ok(clean.includes("used30d != null") && clean.includes("'未知'"), '用量未知仍必须显示「未知」')
  assert.ok(preview.includes('id="plugin-table"') && preview.includes('id="skill-table"'), '静态预览必须包含插件与技能明细表')
  assertNoPromiseClaims(clean, 'P1-2 renderClean')
})

test('client.js + 静态预览（P1-3 场景直达工作流与一键整理范围一致）：携带 title/stageIds/capabilityIds', async () => {
  const source = await readClientSource()
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')

  const scenarios = clientBlock(source, 'function renderScenarios() {', '/** One unified', 'renderScenarios')
  assert.ok(scenarios.includes("id: 'gz-go-map'") && scenarios.includes("'前往工作流 →'") && scenarios.includes("changeTab('map')"), '场景页必须提供前往工作流引导按钮')

  const pipeline = clientBlock(source, 'function onPipeline() {', 'function onGaps()', 'onPipeline')
  assert.ok(pipeline.includes('var scopeInfo = computeSelectedScope()'), 'onPipeline 必须读取当前生成范围')
  assert.ok(pipeline.includes("scopeInfo.totalCapabilities > 0 && scopeInfo.capabilityIds.length === 0"), '全不选能力点时必须在客户端拦截并给出可读错误')
  assert.ok(pipeline.includes('pipelineBody.title = customTitle'), '非空标题必须传给 /pipeline')
  assert.ok(pipeline.includes('pipelineBody.stageIds = scopeInfo.stageIds') && pipeline.includes('pipelineBody.capabilityIds = scopeInfo.capabilityIds'), '裁剪范围时必须传给 /pipeline')
  assert.ok(pipeline.includes('setLastPackId(payload.pack.id)'), 'pipeline 成功后必须同步更新 lastPackId')

  const quick = clientBlock(source, 'function renderQuickPipeline(hasMap) {', 'function renderMapActions() {', 'renderQuickPipeline')
  assert.ok(quick.includes("id: 'gz-quick-scope-hint'") && quick.includes('hasMap && (hasCustomTitle || scopeInfo.hasExcluded)'), '自定义标题或裁剪范围时顶部必须显示整理范围提示')
  assert.ok(preview.includes('id="gz-go-map"') && preview.includes('前往工作流 →') && preview.includes('id="gz-quick-scope-hint"'), '静态预览必须同步场景跳转与整理范围提示')
  assertNoPromiseClaims(scenarios, 'P1-3 renderScenarios')
  assertNoPromiseClaims(quick, 'P1-3 renderQuickPipeline')
})

test('client.js + 静态预览（P1-4 边界体验）：剪贴板降级文本框、清单搜索/展开全部与覆盖提醒', async () => {
  const source = await readClientSource()
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')

  // 1) 剪贴板失败/不支持兜底
  const copyBrief = clientBlock(source, 'function onCopyBrief(pack) {', '/** The polled dispatch view', 'onCopyBrief')
  assert.ok(copyBrief.includes('setBriefFallback({ packId: packId, text: text'), '剪贴板失败或不支持时必须自动展开降级文本框')
  const row = clientBlock(source, 'function renderPackRow(pack, index) {', '      /**', 'renderPackRow')
  assert.ok(row.includes("className: 'gz-brief-fallback'") && row.includes("className: 'gz-input gz-brief-fallback-text'"), '清单行必须渲染可读只读 textarea')
  assert.ok(row.includes("'全选'") && row.includes('area.select()') && row.includes("'收起'"), '降级文本框必须提供全选与收起按钮')

  // 2) 清单搜索与展开全部（保留 PACK_LIST_LIMIT = 10，renderPacks 不直接请求）
  assert.match(source, /var PACK_LIST_LIMIT = 10/, 'PACK_LIST_LIMIT 仍为 10')
  const expandHandler = clientBlock(source, 'function onExpandAllPacks() {', '/** 清单行的一项元数据', 'onExpandAllPacks')
  assert.ok(expandHandler.includes("apiRequest('packs')"), '展开全部必须通过独立回调请求 GET /api/guizhi/packs')
  const packs = clientBlock(source, 'function renderPacks() {', '      function renderBody() {', 'renderPacks')
  assert.ok(packs.includes("id: 'gz-pack-search'") && packs.includes("id: 'gz-packs-expand-all'") && packs.includes("id: 'gz-packs-collapse'"), '清单页必须有搜索框与展开全部/收起按钮')
  assert.ok(packs.includes("'展开全部（共 ' + String(packTotal) + ' 份）'") && packs.includes("'收起到最近 10 份'"), '展开/收起按钮文案必须准确')

  // 3) 能力点裁剪覆盖提醒与改标题另存
  assert.ok(source.includes('function findPackCollision(') && source.includes('function suggestNonCollidingTitle('), '必须提供碰撞检测与建议新标题 helper')
  const quick = clientBlock(source, 'function renderQuickPipeline(hasMap) {', 'function renderMapActions() {', 'renderQuickPipeline')
  const actions = clientBlock(source, 'function renderMapActions() {', 'function renderMap() {', 'renderMapActions')
  assert.ok(quick.includes("className: 'gz-overwrite-warn'") && quick.includes("'改标题另存'"), '快速整理区碰撞时必须显示覆盖提醒与改标题另存')
  assert.ok(actions.includes("className: 'gz-overwrite-warn'") && actions.includes("id: 'gz-pack-rename-new'"), '手动操作区碰撞时必须显示覆盖提醒与 #gz-pack-rename-new')

  for (const id of ['brief-fallback', 'brief-fallback-text', 'brief-fallback-select', 'brief-fallback-close', 'gz-pack-search', 'gz-packs-expand-all', 'gz-packs-collapse', 'gz-quick-overwrite-warn', 'gz-quick-rename-new', 'gz-manual-overwrite-warn', 'gz-pack-rename-new']) {
    assert.ok(preview.includes('id="' + id + '"'), '静态预览缺少 #' + id)
  }
  assertNoPromiseClaims(copyBrief, 'P1-4 onCopyBrief')
  assertNoPromiseClaims(actions, 'P1-4 renderMapActions')
})

test('client.js + 静态预览（真机验收 §7 #2/#3/#4）：删除区分本无导出文件、技能区分新增/重装、应用条数拆解', async () => {
  const source = await readClientSource()
  const preview = await readFile(new URL('docs/ui-preview.html', ROOT), 'utf8')

  const del = clientBlock(source, 'function onDeletePack(pack) {', 'function renderQuickPipeline(hasMap) {', 'onDeletePack')
  assert.ok(del.includes('本无导出文件，无需清理'), '删除清单无导出文件且无告警时必须明确提示「本无导出文件，无需清理」')
  assert.ok(del.includes('导出的清单文件未能清理（见警告）'), '导出文件清理失败时必须提示见警告')
  assert.equal(del.includes('未删除或状态未知'), false, '不再笼统提示「未删除或状态未知」')
  assert.ok(source.includes('该清单原本没有导出文件'), '撤销横幅必须同步区分本无导出文件')

  const applyResult = clientBlock(source, "result.kind === 'apply'", "result.kind === 'rollback'", 'applyResult')
  assert.ok(applyResult.includes('含当前与既有清单提案'), '应用多条时必须解释包含当前与既有清单提案')
  assert.ok(applyResult.includes('skill.existedBefore') && applyResult.includes("'更新（重装）'") && applyResult.includes("'新增'"), '技能结果必须区分新增与更新（重装）')
  assert.ok(applyResult.includes('技术详情（应用明细'), '技术详情必须展示应用明细拆解')

  assert.ok(preview.includes('本无导出文件，无需清理'), '静态预览必须同步删除区分文案')
  assert.ok(preview.includes('含当前与既有清单提案') && preview.includes('新增') && preview.includes('更新（重装）'), '静态预览必须同步应用条数拆解与技能新增/重装')
  assertNoPromiseClaims(del, '§7#2 onDeletePack')
  assertNoPromiseClaims(applyResult, '§7#3/#4 applyResult')
  assertNoPromiseClaims(preview, 'docs/ui-preview.html')
})
