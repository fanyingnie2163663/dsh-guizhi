/**
 * Background dispatch: prompt construction and state reduction.
 *
 * The panel hands one map-decomposition task to a dedicated background
 * Session through the host sessionController service. This module is pure (no
 * I/O, no host imports): lib/routes.js supplies the persisted record and the
 * Session event log, so every branch here is unit-testable.
 *
 * State source of truth is the Session event log: the prompt is accepted as a
 * user/message carrying the dispatch requestId, and the turn is done when a
 * turn/end event follows that marker.
 *
 * @module @fanyingnie/dsh-guizhi/dispatch
 */
import { BUILTIN_SCENARIOS } from './scenarios.js'

/** Map-decomposition dispatch: the panel button's original v1 behavior. */
export const DISPATCH_KIND_MAP = 'map'

/** Experimental pack-dispatched worker (S3). */
export const DISPATCH_KIND_PACK = 'pack'

/** Panel-only gap scouting: research catalogs/plugins/skills; installs are opt-in. */
export const DISPATCH_KIND_SOURCES = 'sources'

/** Panel-only AI pruning: destructive host actions require an explicit per-run opt-in. */
export const DISPATCH_KIND_PRUNE = 'prune'

/** A dispatch that never reaches turn/end is reported as timed out after this long. */
export const DISPATCH_TIMEOUT_MS = 15 * 60 * 1000

/** Error codes/messages that mean the background Session no longer exists. */
const SESSION_MISSING_CODES = new Set(['session/not-found', 'session/not_found', 'SESSION_NOT_FOUND'])

/**
 * Classify an error as "the Session no longer exists" so callers can rebuild
 * instead of retrying forever against a deleted or archived Session.
 * @param {unknown} error
 * @returns {boolean}
 */
export function isSessionMissingError(error) {
  if (error === null || typeof error !== 'object') return false
  const codes = [error.code, error.rpcError?.code, error.payload?.code, error.cause?.code]
  if (codes.some((code) => typeof code === 'string' && (SESSION_MISSING_CODES.has(code) || /^session\/.*not[-_ ]?found$/i.test(code)))) return true
  const message = typeof error.message === 'string' ? error.message : ''
  return /session[^\n]{0,80}not[-_ ]?found|会话[^\n]{0,40}(不存在|已删除|找不)/i.test(message)
}

/** Built-in scenario id -> title, derived once so the prompt cannot drift. */
const BUILTIN_TITLES = new Map(BUILTIN_SCENARIOS.map((scenario) => [scenario.id, scenario.title]))

/** Render one scenario as title（id）, falling back to the raw id for unknown values. */
function scenarioLabel(id) {
  const title = typeof id === 'string' ? BUILTIN_TITLES.get(id) : undefined
  return title === undefined ? String(id) : title + '（' + String(id) + '）'
}

/** A count for the prompt: numbers render as-is, everything else is 未知. */
function countText(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '未知'
}

/**
 * Build the background agent prompt for a D7 workflow map.
 * @param {{ scan?: unknown, selections?: unknown }} input
 * @returns {string}
 */
export function buildMapPrompt({ scan, selections } = {}) {
  const totals =
    scan !== null && typeof scan === 'object' && scan.totals !== null && typeof scan.totals === 'object' ? scan.totals : {}
  const selected =
    selections !== null && typeof selections === 'object' && Array.isArray(selections.selected) ? selections.selected : []
  const custom =
    selections !== null && typeof selections === 'object' && typeof selections.custom === 'string' ? selections.custom : ''
  const lines = [
    '你是「归置（stow）」插件的后台执行 agent。任务：根据下面的本机能力和场景选择，产出 D7 工作流地图并用 stow_map_save 保存。',
    '',
    '## 本机扫描摘要',
    '- 插件：' + countText(totals.plugins),
    '- 工具：' + countText(totals.tools),
    '- 技能：' + countText(totals.skills),
    '- 近 30 天未用工具：' + countText(totals.unusedTools),
    '',
    '## 已保存的场景选择',
    '- 内置场景：' + (selected.length > 0 ? selected.map(scenarioLabel).join('、') : '无'),
    ...(custom === '' ? [] : ['- 自定义场景：' + custom]),
    '',
    '## 产出要求',
    '- 调用 stow_scan（如需要）确认现状，然后调用 stow_map_save 保存地图。',
    '- 地图形状（D7）：{ scenarios: string[], custom?: string, stages: [{ id, title, capabilities: [{ id, title, status: "have"|"missing"|"redundant", evidence: object, suggestion?: string }] }] }。',
    '- 每个阶段 3-6 个能力点；能力点必须来自真实已装插件/工具/技能（evidence 写 source/plugin/tool/skill 等），不要编造。',
    '- 对 status="redundant" 的能力点，在 capability.suggestion 写一条精简建议：说明保留哪一个插件/技能、可先移出工作流的候选、判断依据（职责重叠 / 近 30 天用量等）；没有可靠依据时如实写「用量未知，建议按使用习惯保留一个」。不要写「无用」「删掉」，不要建议自动卸载，也不要把建议写进 evidence。',
    '- 阶段和能力点用中文命名，id 用稳定的短 slug。',
    '',
    '## 边界',
    '- 只调用 stow_* 工具和本机只读信息；不要修改 profile、插件、工作区或任何业务文件，不要安装任何东西，不要调用其它会写入的工具。',
    '- 完成后用一句话汇报结果（保存成功/失败原因），然后结束。',
  ]
  return lines.join('\n')
}

/** A trimmed non-empty string, or the fallback. @param {unknown} value @param {string} fallback */
function textOr(value, fallback) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

/** Trimmed non-empty string names from a string array. @param {unknown} value @returns {string[]} */
function cleanNames(value) {
  if (!Array.isArray(value)) return []
  const names = []
  const seen = new Set()
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const name = raw.trim()
    if (name === '' || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

/**
 * The allowlist requested for a pack worker: the pack's declared
 * tools, de-duplicated. Empty/non-string names are dropped, and \`run_code\` is
 * deliberately NOT added — the host may still show it, which is why the worker
 * prompt repeats the soft constraint instead of relying on restrict alone.
 * @param {unknown} pack stored pack document
 * @returns {string[]}
 */
export function allowedToolsForPack(pack) {
  const source = pack !== null && typeof pack === 'object' ? pack : {}
  return cleanNames(source.tools)
}

/**
 * Build the structured worker prompt for a pack dispatch (S3).
 *
 * The prompt states the pack stages/capabilities, the exact tool allowlist, the
 * acceptance checklist and the soft-constraint caveat (\`run_code\` and the
 * plugin's own-scope tools may stay visible). It deliberately carries no local
 * paths and no usage counts: those would leak host state into the worker.
 *
 * 2026-11-28 §5.7: the optional `task` is the concrete job for this worker. It
 * is inserted as a "## 具体任务" section right before "## 装配清单"; when it is
 * absent the prompt is byte-for-byte identical to the previous version (old
 * dispatch tests and any recorded prompt must not regress).
 * @param {unknown} pack stored pack document
 * @param {unknown} [task] concrete task text (trimmed; empty/absent adds no section)
 * @returns {string}
 */
export function buildPackWorkerPrompt(pack, task) {
  const source = pack !== null && typeof pack === 'object' ? pack : {}
  const title = textOr(source.title, '未命名装配清单')
  const id = textOr(source.id, '未知 id')
  const rows = Array.isArray(source.rows) ? source.rows : []
  const stageIds = cleanNames(source.stageIds)
  const stages = []
  const seenStages = new Set()
  const capabilityLines = []
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue
    const stageId = textOr(row.stageId, '')
    const stageTitle = textOr(row.stageTitle, stageId === '' ? '未命名阶段' : stageId)
    const stageKey = stageId === '' ? stageTitle : stageId
    if (!seenStages.has(stageKey)) {
      seenStages.add(stageKey)
      stages.push(stageId === '' ? stageTitle : stageTitle + '（' + stageId + '）')
    }
    const capabilityTitle = textOr(row.capabilityTitle, textOr(row.capabilityId, '未命名能力点'))
    const capabilityId = textOr(row.capabilityId, '')
    const status = textOr(row.status, '未知')
    const rowTools = cleanNames(row.tools)
    const rowSkills = cleanNames(row.skills)
    capabilityLines.push(
      '- ' +
        stageTitle +
        ' / ' +
        capabilityTitle +
        '（' +
        (capabilityId === '' ? '无 id' : capabilityId) +
        '，状态 ' +
        status +
        '）' +
        (rowTools.length > 0 ? '；建议工具：' + rowTools.join('、') : '') +
        (rowSkills.length > 0 ? '；建议技能：' + rowSkills.join('、') : ''),
    )
  }
  if (stages.length === 0) {
    for (const stageId of stageIds) {
      if (seenStages.has(stageId)) continue
      seenStages.add(stageId)
      stages.push(stageId)
    }
  }
  const tools = allowedToolsForPack(source)
  const skills = cleanNames(source.skills)
  // §5.7: only a non-empty task adds the section; otherwise the array below is
  // exactly the pre-2026-11-28 one (byte-identical prompt).
  const taskText = typeof task === 'string' ? task.trim() : ''
  const lines = [
    '你是「归置（stow）」派发的 worker。任务：严格按下面这份装配清单的阶段执行，只做清单范围内的工作。',
    '',
    ...(taskText === '' ? [] : ['## 具体任务', taskText, '']),
    '## 装配清单',
    '- 标题：' + title,
    '- id：' + id,
    '- 阶段：' + (stages.length > 0 ? stages.join('、') : '无'),
    '',
    '## 阶段与能力点',
    ...(capabilityLines.length > 0 ? capabilityLines : ['- 本装配清单没有阶段能力点记录。']),
    '',
    '## 只使用以下工具',
    ...(tools.length > 0 ? tools.map((name) => '- ' + name) : ['- 本装配清单没有工具；不要调用清单外的任何工具。']),
    ...(skills.length > 0 ? ['', '## 建议技能', ...skills.map((name) => '- ' + name)] : []),
    '',
    '## 工具可见性与软约束',
    '- 归置不会改变 worker 的工具可见性；清单外工具即使可见也不要使用。',
    '- 若清单外工具仍可见（run_code、归置自身注册的工具或其它宿主豁免工具），不要用它们绕过清单边界。',
    '- 若完成任务所必需的工具不在清单里，停下来说明缺哪个工具，不要自行改用其它工具。',
    '',
    '## 验收清单',
    '- [ ] 按阶段顺序完成阶段内能力点；每个能力点给出结果或说明为何跳过。',
    '- [ ] 只调用「只使用以下工具」里的工具；清单外工具即使可见也未使用。',
    '- [ ] 不修改清单范围外的工作区、插件或配置。',
    '- [ ] 完成后用一句话汇报结果。',
    '',
    '## 边界',
    '- 这是归置派发的后台 worker，只服务当前装配清单；不要重写清单、不要派发新的 agent。',
  ]
  return lines.join('\n')
}

/**
 * Build the panel-only gap-scouting prompt. Empty selections and an absent map
 * are valid. Installation is a separate, one-dispatch opt-in; without it the
 * agent stays strictly read-only. Catalog URLs are leads, not installable packs.
 * @param {{ selections?: unknown, map?: unknown, sources?: unknown, allowInstall?: unknown }} input
 * @returns {string}
 */
export function buildSourceScoutPrompt({ selections, map, sources, allowInstall = false } = {}) {
  const selectionDoc = selections !== null && typeof selections === 'object' ? selections : {}
  const selected = cleanNames(selectionDoc.selected)
  const custom = textOr(selectionDoc.custom, '')
  const mapDoc = map !== null && typeof map === 'object' ? map : {}
  const stages = Array.isArray(mapDoc.stages) ? mapDoc.stages : []
  const stageLines = []
  const missingLines = []
  for (const stage of stages) {
    if (stage === null || typeof stage !== 'object') continue
    const stageTitle = textOr(stage.title, textOr(stage.id, '未命名阶段'))
    const capabilities = Array.isArray(stage.capabilities) ? stage.capabilities : []
    const capabilityTitles = []
    for (const capability of capabilities) {
      if (capability === null || typeof capability !== 'object') continue
      const capabilityTitle = textOr(capability.title, textOr(capability.id, '未命名能力点'))
      capabilityTitles.push(capabilityTitle)
      if (capability.status === 'missing') missingLines.push('- ' + stageTitle + ' / ' + capabilityTitle)
    }
    stageLines.push('- ' + stageTitle + '：' + (capabilityTitles.length > 0 ? capabilityTitles.join('、') : '无能力点'))
  }
  const sourceDoc = sources !== null && typeof sources === 'object' ? sources : {}
  const currentUrl = textOr(sourceDoc.url, '未配置')
  const installAllowed = allowInstall === true
  const lines = [
    '你是「归置（stow）」插件的后台查缺补漏 agent。任务：根据场景与缺失能力点，联网寻找适合当前工作流的目录源、插件或技能' + (installAllowed ? '，并在本次授权边界内安装核验通过的候选。' : '；本次只返回建议。'),
    '',
    '## 已保存的场景与需求',
    '- 内置场景：' + (selected.length > 0 ? selected.map(scenarioLabel).join('、') : '无'),
    '- 自定义需求：' + (custom === '' ? '无' : custom),
    '',
    '## 当前工作流摘要',
    ...(stageLines.length > 0 ? stageLines : ['- 尚未保存工作流地图；请按上述场景与需求研究。']),
    '',
    '## 缺漏摘要',
    ...(missingLines.length > 0 ? missingLines : ['- 地图没有显式标记 missing 的能力点；按场景与需求判断，不要为了凑数安装。']),
    '',
    '## 当前目录源（仅作线索）',
    '- ' + currentUrl,
    '',
    '## 检索与核验要求',
    '- 可从 format-1 目录、插件市场或公开仓库寻找候选；不要把检索范围限制为目录源。优先处理缺漏摘要，目录 URL 本身不是可安装包。',
    '- 使用你自己的联网搜索和网页读取能力，实际访问每个候选及其来源页面，而不是凭搜索摘要或记忆猜测。',
    '- 若候选是 format-1 目录，它必须是可公开访问的 http(s) JSON，根形状为 { format: 1, plugins: [...] }；format 必须是数值 1，plugins 必须是数组。若候选是插件或技能，核验其真实项目页、包名或仓库与可用版本。',
    '- 返回 1–3 个候选；每个候选分别写明类型（目录源／插件／技能）、URL 或安装标识、实际访问结果、能确认的条目或版本信息、与缺漏的匹配理由、来源与供应链风险。',
    '- 名称、数量、版本与可访问性只能报告实际核验到的信息；找不到就明确说找不到，不编造 URL、包名、数量、版本或可访问性。',
    '',
    ...(installAllowed
      ? [
          '## 本次授权：允许安装',
          '- 用户已明确允许本次安装核验通过的候选插件或技能。只安装与缺漏直接匹配且来源已实际核验的候选，不得为凑数安装；每次安装前再次核对确切名称、类型、来源与版本，防止同名仿冒。',
          '- 仅使用宿主现有的插件／技能安装能力；不得运行候选提供的安装脚本或未知命令，不得用通用 shell 绕过权限，不手写 profile，不安装目录 URL。若宿主没有合适的安装能力，明确报告未安装并保留候选建议。',
          '- 安装后通过宿主插件／技能列表或文件只读回读确认实际结果；不得仅凭安装调用未报错就宣称已安装。失败时报告失败原因与是否留下部分文件。',
          '- 不自动保存目录源，不改工作流地图、工作区、业务文件或其它无关配置；除宿主安装能力所需的写入外，不调用其它写入工具。',
        ]
      : [
          '## 只读边界',
          '- 只返回候选建议；不自动保存目录源、不安装插件或技能、不写文件、不改 profile 或其它配置，不调用任何写入工具。',
        ]),
    '',
    '- 不自动打开或切换会话；完成后在当前后台会话中列出候选与核验结果' + (installAllowed ? '、实际安装与回读结果。' : '，等待用户自行复制 URL 并保存。'),
  ]
  return lines.join('\n')
}

/**
 * Build the panel-only pruning prompt. The route admits the destructive branch
 * only after explicit per-run consent; the default remains an analysis-only
 * prompt so a direct helper call cannot silently broaden its own authority.
 * @param {{ selections?: unknown, map?: unknown, scan?: unknown, allowDelete?: unknown }} input
 * @returns {string}
 */
export function buildPrunePrompt({ selections, map, scan, allowDelete = false } = {}) {
  const selectionDoc = selections !== null && typeof selections === 'object' ? selections : {}
  const selected = cleanNames(selectionDoc.selected)
  const custom = textOr(selectionDoc.custom, '')
  const mapDoc = map !== null && typeof map === 'object' ? map : {}
  const stages = Array.isArray(mapDoc.stages) ? mapDoc.stages : []
  const redundantLines = []
  for (const stage of stages) {
    if (stage === null || typeof stage !== 'object') continue
    const stageTitle = textOr(stage.title, textOr(stage.id, '未命名阶段'))
    const capabilities = Array.isArray(stage.capabilities) ? stage.capabilities : []
    for (const capability of capabilities) {
      if (capability === null || typeof capability !== 'object' || capability.status !== 'redundant') continue
      const title = textOr(capability.title, textOr(capability.id, '未命名能力点'))
      const suggestion = textOr(capability.suggestion, '无精简建议')
      redundantLines.push('- ' + stageTitle + ' / ' + title + '：' + suggestion)
    }
  }
  const scanDoc = scan !== null && typeof scan === 'object' ? scan : {}
  const totals = scanDoc.totals !== null && typeof scanDoc.totals === 'object' ? scanDoc.totals : {}
  const deleteAllowed = allowDelete === true
  const lines = [
    '你是「归置（stow）」插件的后台精简 agent。任务：根据真实安装清单、使用证据与工作流冗余，判断哪些插件或技能可以安全剔除' + (deleteAllowed ? '；用户已明确允许你在本次任务中删除经判断不必要的项。' : '；本次只分析，不删除。'),
    '',
    '## 场景与需求',
    '- 内置场景：' + (selected.length > 0 ? selected.map(scenarioLabel).join('、') : '无'),
    '- 自定义需求：' + (custom === '' ? '无' : custom),
    '',
    '## 本机扫描摘要',
    '- 插件：' + countText(totals.plugins),
    '- 工具：' + countText(totals.tools),
    '- 技能：' + countText(totals.skills),
    '- 近 30 天未用工具：' + countText(totals.unusedTools),
    '',
    '## 地图中的冗余与建议',
    ...(redundantLines.length > 0 ? redundantLines : ['- 没有已保存的冗余能力点；仍需按真实扫描判断，不得凑数。']),
    '',
    '## 判断要求',
    '- 先用 stow_scan 或宿主只读能力核对真实插件、技能、工具归属与近 30 天用量，再结合上面的工作流冗余；候选必须说明保留／剔除理由与证据。',
    '- 用量未知不等于 0，0 次也不能单独作为删除理由；依赖不明、职责不清或证据不足时一律保留并说明。',
    '- 保留宿主核心组件、归置自身、当前工作流仍有依赖的项，以及当前会话完成任务所需的项；不得为了精简破坏宿主或中断本次回读。',
    '',
    ...(deleteAllowed
      ? [
          '## 本次授权：允许删除',
          '- 本次勾选授权只覆盖你根据上述证据判断为不必要的插件／技能；仅使用宿主现有的卸载／删除能力，不手改 profile，不用通用 shell 或文件工具绕过权限，不删除工作区、业务文件、装配清单、快照、日志或其它数据。',
          '- 若宿主支持删除前备份或快照，先建立并记录；若没有安全的宿主删除能力、无法确认目标或无法排除依赖，保持不删并报告原因，不尝试绕限制。',
          '- 每次删除前再次核对目标的准确名称、类型与归属；删除后通过宿主列表或文件只读回读确认，不得仅凭调用未报错就宣称已删除。失败时报告原因及是否留下部分状态。',
        ]
      : [
          '## 只读边界',
          '- 未获得删除授权：不卸载或删除插件／技能，不写文件、不改 profile，不调用任何写入工具。',
        ]),
    '',
    '- 不自动打开或切换会话；完成后在当前后台会话列出保留项、候选项、实际删除／跳过／失败结果及回读证据。',
  ]
  return lines.join('\n')
}

/**
 * Persisted dispatch record; state='running' at admission.
 * @param {{ kind: string, sessionId: string, requestId: string, startedAt: number | string | Date }} input
 * @returns {{ kind: string, sessionId: string, requestId: string, startedAt: string, state: 'running' }}
 */
export function createDispatchRecord({ kind, sessionId, requestId, startedAt }) {
  return Object.freeze({
    kind,
    sessionId,
    requestId,
    startedAt: new Date(startedAt).toISOString(),
    state: 'running',
  })
}

/** @param {unknown} record */
function isoOrUndefined(record) {
  return typeof record === 'string' ? record : undefined
}

/**
 * Derive the public dispatch state from the record and one Session read.
 *
 * The read is tri-state so a transient read failure can never be mistaken for
 * a deleted Session (which would duplicate a still-running background agent).
 * @param {object} record persisted dispatch record
 * @param {{ status: 'events', events: Array<object> } | { status: 'missing' } | { status: 'unreadable', error?: string } | null} read
 * @param {number} now epoch milliseconds
 * @returns {{ state: 'running'|'done'|'failed'|'timeout'|'lost'|'unknown', finishedAt?: string, error?: string }}
 */
export function deriveDispatchState(record, read, now) {
  if (record === null || typeof record !== 'object') return { state: 'lost', error: '派单记录缺失' }
  if (record.state === 'failed') {
    return { state: 'failed', error: typeof record.error === 'string' && record.error !== '' ? record.error : '派单投递失败' }
  }
  if (read === null || read === undefined) return { state: 'unknown', error: '后台会话状态不可读' }
  if (read.status === 'unreadable') {
    return { state: 'unknown', error: typeof read.error === 'string' && read.error !== '' ? '读取后台会话失败：' + read.error : '读取后台会话失败' }
  }
  if (read.status === 'missing') return { state: 'lost', error: '后台会话已丢失（可能已被删除）' }
  if (read.status !== 'events' || !Array.isArray(read.events)) return { state: 'unknown', error: '后台会话读取结果异常' }
  const list = read.events
  const marker = list.find(
    (event) =>
      event !== null &&
      typeof event === 'object' &&
      event.type === 'user/message' &&
      event.data !== null &&
      typeof event.data === 'object' &&
      event.data.source !== null &&
      typeof event.data.source === 'object' &&
      event.data.source.rpcId === record.requestId,
  )
  if (marker !== undefined) {
    const done = list.find(
      (event) => event !== null && typeof event === 'object' && event.type === 'turn/end' && typeof event.seq === 'number' && event.seq > marker.seq,
    )
    if (done !== undefined) {
      return { state: 'done', finishedAt: new Date(done.time).toISOString() }
    }
  }
  const startedAt = Date.parse(record.startedAt)
  if (Number.isFinite(startedAt) && now - startedAt > DISPATCH_TIMEOUT_MS) {
    return { state: 'timeout', error: '后台执行超过 15 分钟仍未结束' }
  }
  return { state: 'running' }
}

/**
 * Public payload for GET state (requestId stays internal).
 * @param {object} record
 * @param {{ state: string, finishedAt?: string, error?: string }} derived
 * @returns {object}
 */
export function describeDispatch(record, derived) {
  const view = { kind: record.kind, sessionId: record.sessionId, startedAt: record.startedAt, state: derived.state }
  if (derived.finishedAt !== undefined) view.finishedAt = isoOrUndefined(derived.finishedAt)
  if (typeof derived.error === 'string' && derived.error !== '') view.error = derived.error
  return view
}
