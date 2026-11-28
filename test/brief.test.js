import test from 'node:test'
import assert from 'node:assert/strict'
import { BRIEF_MAX_CODE_POINTS, BRIEF_NAME_LIMIT, buildPackBrief } from '../lib/brief.js'

/**
 * 2026-11-28 T8: lib/brief.js renders the read-only execution brief for one
 * stored pack. These tests pin the text contract the panel and the session agent
 * rely on: explicit mode wording, stage grouping, de-duplicated suggestion
 * lists, the 20-name marker, the legacy rows-empty fallback and the hard
 * 3000-code-point cap.
 */

const OFF_LINE = '- 当前档位：关闭（默认，归置派单入口不强制带清单）'
const FORCE_LINE = '- 当前档位：强制（只约束归置 /draft 与 /dispatch；原生子代理不受影响）'

/** @returns {object} a representative stored pack (two stages, duplicate names). */
function samplePack() {
  return {
    version: 1,
    id: 'pack-brief-01',
    title: '研发交付简报',
    createdAt: '2026-11-28T08:00:00.000Z',
    stageIds: ['understand', 'deliver'],
    rows: [
      { stageId: 'understand', stageTitle: '理解需求', capabilityId: 'read-code', capabilityTitle: '读代码', status: 'have', tools: ['read', 'read', 'grep'], skills: ['brainstorming'] },
      { stageId: 'deliver', stageTitle: '交付', capabilityId: 'write-doc', capabilityTitle: '写文档', status: 'missing', tools: ['write'], skills: [] },
      { stageId: 'understand', stageTitle: '理解需求', capabilityId: 'search', capabilityTitle: '查资料', status: 'have', tools: [], skills: ['search-skill'] },
    ],
    tools: ['read', 'grep', 'write'],
    skills: ['brainstorming', 'search-skill'],
    items: [],
    requirements: { appliesAt: 'new-session', ownSession: false },
  }
}

/** Extract the single line after one "## heading" (used for suggestion lists). */
function lineAfter(text, heading) {
  const lines = text.split('\n')
  const index = lines.indexOf('## ' + heading)
  assert.ok(index >= 0, '缺少「## ' + heading + '」小节：\n' + text)
  return lines[index + 1]
}

/** Assert the string never contains a lone surrogate (truncation by code point). */
function assertNoLoneSurrogates(text) {
  for (const ch of Array.from(text)) {
    const point = ch.codePointAt(0)
    assert.equal(point < 0xd800 || point > 0xdfff, true, '出现孤立代理项：' + JSON.stringify(ch))
  }
}

test('常量：简报上限 3000 码点、建议名上限 20', () => {
  assert.equal(BRIEF_MAX_CODE_POINTS, 3000)
  assert.equal(BRIEF_NAME_LIMIT, 20)
})

test('基础形状：标题/id/小节顺序与末尾软约束句', () => {
  const text = buildPackBrief(samplePack(), 'off')
  assert.ok(text.startsWith('归置执行简报：研发交付简报'), text)
  assert.ok(text.includes('- id：pack-brief-01'), text)
  let last = -1
  for (const heading of ['## 阶段与能力点', '## 建议工具', '## 建议技能', '## 执行步骤', '## 验收清单', '## 软约束']) {
    const at = text.indexOf(heading)
    assert.ok(at > last, '小节缺失或顺序错误：' + heading + '\n' + text)
    last = at
  }
  assert.ok(text.endsWith('原生子代理与其他插件不受影响。'), '简报必须以边界句结尾')
})

test('档位文案：off / force 各一句精确文案，其它值一律按 off', () => {
  const off = buildPackBrief(samplePack(), 'off')
  assert.ok(off.includes(OFF_LINE), off)
  assert.equal(off.includes('当前档位：强制'), false, 'off 档不得出现强制文案')
  const force = buildPackBrief(samplePack(), 'force')
  assert.ok(force.includes(FORCE_LINE), force)
  assert.equal(force.includes('当前档位：关闭'), false, 'force 档不得出现关闭文案')
  for (const mode of [undefined, null, '', 'OFF', 'Force', 'prompt', 42, true, {}, []]) {
    const text = buildPackBrief(samplePack(), mode)
    assert.ok(text.includes(OFF_LINE), 'mode=' + String(mode) + ' 必须按 off 处理')
    assert.equal(text.includes('当前档位：强制'), false, 'mode=' + String(mode) + ' 不得声称强制')
  }
})

test('能力点：按阶段首次出现分组，行内工具/技能去重，状态与缺省名可读', () => {
  const text = buildPackBrief(samplePack(), 'off')
  const understand = '### 理解需求'
  const deliver = '### 交付'
  assert.ok(text.includes(understand) && text.includes(deliver), text)
  assert.ok(text.indexOf(understand) < text.indexOf('读代码'))
  assert.ok(text.indexOf('读代码') < text.indexOf('查资料'), '同一阶段内必须保持 rows 顺序')
  assert.ok(text.indexOf('查资料') < text.indexOf(deliver), '第二个阶段标题不得插到第一个阶段明细中间')
  assert.ok(text.indexOf(deliver) < text.indexOf('写文档'))
  assert.ok(text.includes('- 读代码（have）：工具 read、grep；技能 brainstorming'), text)
  assert.ok(text.includes('- 写文档（missing）：工具 write；技能 无'), text)
})

test('能力点：不可用行跳过，缺阶段名回退「未命名阶段」', () => {
  const pack = samplePack()
  pack.rows = [null, 'row', 42, [], { capabilityId: 'x', capabilityTitle: '无阶段能力' }, ...samplePack().rows]
  const text = buildPackBrief(pack, 'off')
  assert.ok(text.includes('### 未命名阶段'), text)
  assert.ok(text.includes('无阶段能力（unknown）'), text)
  assert.ok(text.includes('- 读代码（have）'))
})

test('建议工具/技能：去重、去空白与非字符串，保持首次出现顺序', () => {
  const pack = samplePack()
  pack.tools = ['read', 'read', ' write ', '', '   ', 42, null, 'grep', 'read']
  pack.skills = ['b', 'b', ' a ']
  const text = buildPackBrief(pack, 'off')
  assert.equal(lineAfter(text, '建议工具'), 'read、write、grep')
  assert.equal(lineAfter(text, '建议技能'), 'b、a')
})

test('建议列表：超过 20 个只显示前 20 个并标注「…等共 N 个」', () => {
  const pack = samplePack()
  pack.tools = Array.from({ length: 25 }, (_, index) => 'tool-' + String(index + 1))
  pack.skills = Array.from({ length: 21 }, (_, index) => 'skill-' + String(index + 1))
  pack.rows = []
  const text = buildPackBrief(pack, 'off')
  const toolsLine = lineAfter(text, '建议工具')
  assert.ok(toolsLine.startsWith('tool-1、tool-2、'), toolsLine)
  assert.ok(toolsLine.includes('…等共 25 个'), toolsLine)
  assert.equal(toolsLine.includes('tool-21'), false, '第 21 个之后不得再显示')
  const skillsLine = lineAfter(text, '建议技能')
  assert.ok(skillsLine.includes('…等共 21 个'), skillsLine)
  assert.equal(skillsLine.includes('skill-21'), false)
})

test('建议列表：没有工具/技能时明确写「本装配清单没有…」', () => {
  const text = buildPackBrief({ id: 'p', title: 't' }, 'off')
  assert.equal(lineAfter(text, '建议工具'), '（本装配清单没有工具）')
  assert.equal(lineAfter(text, '建议技能'), '（本装配清单没有技能）')
})

test('rows 为空：降级为 stageIds + 工具/技能，并生成阶段级验收项', () => {
  const text = buildPackBrief({ id: 'p-legacy', title: '旧包', stageIds: ['a', 'b'], rows: [], tools: ['read'], skills: ['s'] }, 'off')
  assert.ok(text.includes('本装配清单没有逐能力点明细。阶段：a、b'), text)
  assert.ok(text.includes('请按下方建议工具/技能完成清单范围内的任务'))
  assert.ok(text.includes('- [ ] 阶段 a 已处理'))
  assert.ok(text.includes('- [ ] 阶段 b 已处理'))
  assert.equal(text.includes('### '), false, '没有 rows 时不得出现能力点小标题')
  assert.equal(lineAfter(text, '建议工具'), 'read')
})

test('rows 与 stageIds 都为空：仍然可读并给出兜底验收项', () => {
  const text = buildPackBrief({ id: 'empty', title: '空包' }, 'off')
  assert.ok(text.includes('本装配清单没有逐能力点明细。阶段：（无）'), text)
  assert.ok(text.includes('- [ ] 按上方阶段与能力点完成清单范围内的任务'))
  assert.equal(lineAfter(text, '建议工具'), '（本装配清单没有工具）')
})

test('总长上限：超长按 Unicode 码点截断到 3000 并带可见标记，不劈开代理对', () => {
  const pack = samplePack()
  pack.title = '😀'.repeat(4000)
  const text = buildPackBrief(pack, 'off')
  assert.equal(Array.from(text).length, BRIEF_MAX_CODE_POINTS, '截断后必须正好用满且不超过 3000 码点')
  assert.ok(text.includes('码点截断'), '必须带可见截断标记：' + text.slice(-80))
  assert.ok(text.endsWith('已按码点截断）'), text.slice(-40))
  assertNoLoneSurrogates(text)
  assert.equal(text.includes('\uFFFD'), false, '不得产生替换字符')
  const normal = buildPackBrief(samplePack(), 'off')
  assert.equal(normal.includes('码点截断'), false, '未超长的简报不得带截断标记')
  assert.ok(Array.from(normal).length < BRIEF_MAX_CODE_POINTS)
})

test('总长边界：正好 3000 码点不截断，多 1 个码点即截断并保持 3000', () => {
  const base = buildPackBrief({ id: 'p', title: 'x' }, 'off')
  const baseLength = Array.from(base).length
  const title = 'x' + 'y'.repeat(BRIEF_MAX_CODE_POINTS - baseLength)
  const exact = buildPackBrief({ id: 'p', title }, 'off')
  assert.equal(Array.from(exact).length, BRIEF_MAX_CODE_POINTS, '正好 3000 码点')
  assert.equal(exact.includes('码点截断'), false, '正好 3000 不得截断')
  const over = buildPackBrief({ id: 'p', title: title + 'z' }, 'off')
  assert.equal(Array.from(over).length, BRIEF_MAX_CODE_POINTS, '超 1 个码点截断后仍为 3000')
  assert.ok(over.includes('码点截断'))
})

test('验收清单：按阶段列项，工具/技能按建议列表口径出现', () => {
  const text = buildPackBrief(samplePack(), 'off')
  assert.ok(text.includes('- [ ] 阶段「理解需求」的能力点已全部处理'), text)
  assert.ok(text.includes('- [ ] 阶段「交付」的能力点已全部处理'))
  assert.ok(text.includes('- [ ] 建议工具已按需使用：read、grep、write'))
  assert.ok(text.includes('- [ ] 建议技能已按需加载：brainstorming、search-skill'))
})

test('软约束段：写明不改变可见性、清单外工具不要用、强制档边界', () => {
  const text = buildPackBrief(samplePack(), 'force')
  assert.ok(text.includes('归置不改变工具可见性'), text)
  assert.ok(text.includes('清单外工具即使可见也不要使用'))
  assert.ok(text.includes('只约束归置自己的 /draft 与 /dispatch'))
  assert.ok(text.includes('原生子代理与其他插件不受影响'))
})

test('纯函数：同输入同输出，不修改 pack，不含本机路径/时间信息', () => {
  const pack = samplePack()
  const before = JSON.stringify(pack)
  const first = buildPackBrief(pack, 'force')
  const second = buildPackBrief(pack, 'force')
  assert.equal(first, second, '同一清单必须生成逐字节一致的简报')
  assert.equal(JSON.stringify(pack), before, '不得修改输入的 pack')
  assert.doesNotMatch(first, /[A-Za-z]:[\\/]|\/Users\/|\/home\/|used30d|近 ?30 天/)
  assert.equal(first.includes('2026-11-28T08:00:00.000Z'), false, '不得回显 createdAt')
})

test('非法/缺字段 pack：容错为未命名清单与未知 id，不抛错', () => {
  for (const pack of [undefined, null, 'text', 42, [], true]) {
    const text = buildPackBrief(pack, 'off')
    assert.ok(text.includes('归置执行简报：未命名装配清单'), JSON.stringify(pack))
    assert.ok(text.includes('- id：未知 id'), JSON.stringify(pack))
    assert.ok(text.includes(OFF_LINE), JSON.stringify(pack))
  }
})

test('标题空白折叠：多余空白压成单空格，id 原样保留', () => {
  const text = buildPackBrief({ id: 'pack-x', title: '  研发   简报  ' }, 'off')
  assert.ok(text.startsWith('归置执行简报：研发 简报'), text)
  assert.ok(text.includes('- id：pack-x'))
})
