/**
 * Guizhi host routes + stow_* tool shells (Task 7).
 *
 * Two entry points share one implementation:
 * - createRoutes({deps}) builds eighteen payload handlers
 *   (GET /api/guizhi/state + GET /api/guizhi/packs + GET /api/guizhi/pipeline/status + fifteen POST endpoints). Each handler receives the
 *   parsed body (or query object) and resolves to { status, json }; it never
 *   throws, so the HTTP adapter in lib/index.js only has to serialize results.
 * - registerTools({deps}) returns the twelve stow_* tools as {name, handler}
 *   thin shells over those same handlers. lib/index.js wraps them with
 *   defineTool (D11: only that file imports @deepseek-ai/dsh-tools).
 *
 * Route paths are root-absolute (the host mounts them on its origin); the
 * browser half mirrors them document-relative (api/guizhi/...) so a sub-path
 * deployment still reaches them (docs/host-notes.md §6).
 *
 * deps (all injected): host (withAttribution adapter), store (data root JSON),
 * home ($DSH_HOME/guizhi for apply/rollback), now (optional clock),
 * catalog (loader fn | preloaded {entries,stale,error} | options {url,cacheDir,
 * ttlMs}; absent => <home>/sources.json), fetchImpl (catalog fetch).
 *
 * Error semantics (Task 6 handoff): ApplyError.code maps to 400/404/500 through
 * APPLY_ERROR_STATUS; request-shape errors are 400; real I/O failures are 500
 * with a readable message. No handler writes anything before its validation
 * passes. apply owns the snapshot-before-change boundary for installs; the
 * one-click pipeline takes its own 'before-pipeline' snapshot before the first
 * state write, stops at preview (never applies) and hands its snapshotId back.
 *
 * S2 opt-in: the apply route forwards deps.skillsHome ONLY for
 * body.installSkill === true (default false). Without it apply keeps the old
 * pack-only behavior; with it, a broken skills root or a failed skill write
 * degrades to a readable warning and never rolls back the exported packs.
 *
 * stow_draft accepts an optional packId: with it the draft is built from that
 * stored pack (parent→child dispatch payload, soft constraint) instead of the
 * full scan result.
 *
 * S3 (experimental): dispatch kind='pack' builds the worker prompt from one
 * stored pack and asks the host to restrict the worker Agent's tool surface to
 * the pack's tools (agent/created + agent.ctx.tools.restrict). A host without
 * that capability degrades to a soft-constraint dispatch with a warning; a host
 * that does not adopt the pre-generated Session id drops the planned allowlist.
 * run_code and own-scope tools are NOT guaranteed to be hidden.
 *
 * 2026-11-28 delegate mode (settings): POST /api/guizhi/settings persists
 * { delegate: { mode: 'off'|'force' } }. The panel/HTTP is the only writer; the
 * agent reads the effective mode through stow_status only. 'force' changes the
 * defaults and admission of Guizhi's own draft/dispatch entry points (omitted
 * packId => newest pack, kind must be 'pack'); it never touches the host's
 * native sub-agents or other plugins.
 *
 * @module @fanyingnie/dsh-guizhi/routes
 */
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { buildAdvice } from './advice.js'
import { ApplyError, apply, preview, rollback } from './apply.js'
import { buildPackBrief } from './brief.js'
import { loadCatalog, matchGaps } from './catalog.js'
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
} from './dispatch.js'
import { describeError } from './host.js'
import { buildPack, isPackEmpty, removeExportedPack } from './packs.js'
import { increment, prune, toView } from './packusage.js'
import { normalizeScenarios, truncateCustom } from './scenarios.js'
import { skillNameForPack } from './skillpack.js'
import { scanFacts } from './scan.js'
import { schemas } from './schemas.js'
import { summarizeUsage } from './usage.js'

/** Route paths shared by the mount code, the panel and the tests. */
export const ROUTE_PATHS = Object.freeze({
  state: '/api/guizhi/state',
  settings: '/api/guizhi/settings',
  scan: '/api/guizhi/scan',
  scenarios: '/api/guizhi/scenarios',
  map: '/api/guizhi/map',
  pack: '/api/guizhi/pack',
  packs: '/api/guizhi/packs',
  packDelete: '/api/guizhi/pack-delete',
  gaps: '/api/guizhi/gaps',
  preview: '/api/guizhi/preview',
  apply: '/api/guizhi/apply',
  rollback: '/api/guizhi/rollback',
  draft: '/api/guizhi/draft',
  brief: '/api/guizhi/brief',
  dispatch: '/api/guizhi/dispatch',
  pipeline: '/api/guizhi/pipeline',
  pipelineStatus: '/api/guizhi/pipeline/status',
  sources: '/api/guizhi/sources',
})

/**
 * ApplyError.code -> HTTP status (Task 6 handoff table); unknown codes are 500.
 *
 * F7: ROLLBACK_FAILED is reserved for a missing snapshot / invalid id (404);
 * a snapshot that exists but cannot be restored is ROLLBACK_RESTORE_FAILED and
 * stays 500. F2: PACK_NOT_FOUND / PACKS_INVALID are request-shape errors (400).
 */
const APPLY_ERROR_STATUS = Object.freeze({
  INVALID_INPUT: 400,
  IDS_INVALID: 400,
  IDS_EMPTY: 400,
  UNKNOWN_PROPOSAL: 400,
  NO_PROPOSALS: 400,
  PROPOSALS_INVALID: 400,
  PACK_NOT_FOUND: 400,
  PACK_INVALID: 400,
  PACKS_INVALID: 400,
  SNAPSHOT_INVALID: 400,
  SKILL_TARGET_UNSAFE: 400,
  LEDGER_CORRUPT: 400,
  LEDGER_UNSAFE_PATH: 400,
  ROLLBACK_FAILED: 404,
})

/** Rolling usage window (must match lib/usage.js DEFAULT_WINDOW_DAYS). */
const USAGE_WINDOW_DAYS = 30

/** F2: how many generated packs store('packs') keeps before dropping the oldest. */
const PACKS_LIMIT = 50

/** 2026-11-28 design §5.4: the pack view lists the 10 newest packs. */
const PACKS_SUMMARY_LIMIT = 10

/** 2026-11-28 design §5.1: packUsage keeps at most 100 rows (oldest lastUsedAt out). */
const PACK_USAGE_LIMIT = 100

/** 2026-11-28 design §5.7: stow_dispatch.task keeps at most 2000 Unicode code points. */
const DISPATCH_TASK_MAX_CODE_POINTS = 2000

/** The twelve tools the panel buttons and the session agent share (D7; S3 adds stow_dispatch; 2026-11-28 adds stow_brief; T13 adds stow_pack_delete). */
export const TOOL_SPECS = Object.freeze([
  Object.freeze({
    name: 'stow_scan',
    kind: 'route',
    path: ROUTE_PATHS.scan,
    concurrencySafe: true,
    description: '扫描本机 DSH 的插件、工具、技能与近 30 天用量，写入 scan 状态并返回扫描结果 JSON。只读采集；用量未知时 used30d 是 null（不是 0）。',
    parameters: {},
  }),
  Object.freeze({
    name: 'stow_status',
    kind: 'status',
    concurrencySafe: true,
    description: '返回归置状态的汇总：插件数/工具数/技能数、近 30 天未用数、用量是否未知、最近扫描时间、是否已有地图与提案数。',
    parameters: {},
  }),
  Object.freeze({
    name: 'stow_map_save',
    kind: 'route',
    path: ROUTE_PATHS.map,
    concurrencySafe: false,
    description: '保存工作流地图（D7 map 文档：scenarios + stages[capabilities]；冗余能力点可带 suggestion 精简建议），先按 schemas.map 校验，通过后写入 map 状态。',
    parameters: { map: { type: 'json', required: true, description: 'D7 地图文档（任意 JSON；形状见 lib/map.js，保存前按 schemas.map 校验；capability.suggestion 可选）' } },
  }),
  Object.freeze({
    name: 'stow_pack_build',
    kind: 'route',
    path: ROUTE_PATHS.pack,
    concurrencySafe: false,
    description:
      '按已保存的地图与阶段选择派生装配清单提案（kind=pack，写入 packs 与 proposals 状态，不写 packs/ 文件），返回 {pack,proposal}；工具/技能只从所选阶段的 tools/skills 派生，派生结果为空时该包没有可应用内容（pipeline 的 pack 步骤会 warn 并说明补法），应用时才会在快照保护下导出能力包文件。可选 capabilityIds 对所选阶段做分项裁剪：只保留命中的能力点，未选中的阶段从 stageIds 中丢弃；未知 id 或过滤后没有任何分项返回 400。',
    parameters: {
      stageIds: { type: 'array', required: true, description: '要合并的阶段 id 列表（来自已保存地图的 stages[].id）' },
      title: { type: 'string', required: true, description: '能力包标题（同一标题+阶段选择得到确定性 id）' },
      capabilityIds: {
        type: 'array',
        description: '可选：只保留这些能力点 id（来自所选阶段的 capabilities[].id）；省略表示全部；必须是非空字符串数组，未知 id 或过滤后没有分项返回 400',
      },
    },
  }),
  Object.freeze({
    name: 'stow_gaps',
    kind: 'route',
    path: ROUTE_PATHS.gaps,
    concurrencySafe: false,
    description:
      '用已保存的地图与公共目录源查缺补漏：新 catalog 安装提案替换旧 catalog 提案，保留 pack 等非 catalog 提案并按 id 去重后写回 proposals 状态；目录不可达时返回空结果 + 明确 error（fail-open，不假装没有缺口）。',
    parameters: {},
  }),
  Object.freeze({
    name: 'stow_preview',
    kind: 'route',
    path: ROUTE_PATHS.preview,
    concurrencySafe: true,
    description: '预览将要应用的提案（只读）：返回逐条 {id,kind,title,effect} 与稳定 hash。ids 省略表示全部提案。',
    parameters: { ids: { type: 'array', description: '要预览的提案 id 列表；省略表示全部' } },
  }),
  Object.freeze({
    name: 'stow_apply',
    kind: 'route',
    path: ROUTE_PATHS.apply,
    concurrencySafe: false,
    description:
      '应用选中的提案：先建快照再导出装配清单文件。默认只导出装配清单；installSkill=true 时才把非空清单安装为工作流技能到 $DSH_HOME/skills（可回滚）。install/skill 提案仍只返回 warning。返回 {applied,warnings,snapshotId,skills}；失败可能带 snapshotId 供回滚。',
    parameters: {
      ids: { type: 'array', required: true, description: '要应用的提案 id 列表（不默认应用全部）' },
      installSkill: {
        type: 'boolean',
        description: '是否安装工作流技能到 $DSH_HOME/skills（默认 false，只导出装配清单；true 时安装并写入回滚台账）',
      },
    },
  }),
  Object.freeze({
    name: 'stow_rollback',
    kind: 'route',
    path: ROUTE_PATHS.rollback,
    concurrencySafe: false,
    description:
      '按快照回滚一次 apply：删除该次记录的能力包文件、恢复/删除那次 apply 安装的工作流技能（若有）并恢复状态快照，幂等；返回 {restored:true}。',
    parameters: { snapshotId: { type: 'string', required: true, description: 'apply 返回的 snapshotId（或 store 快照列表里的 id）' } },
  }),
  Object.freeze({
    name: 'stow_draft',
    kind: 'route',
    path: ROUTE_PATHS.draft,
    concurrencySafe: true,
    description:
      '生成一段可粘贴给对话的派单草稿（「这个活只需要 A/B/C」）：默认基于最近扫描结果；传 packId 时改为按该装配清单生成父→子派单载荷（阶段/能力点、建议工具/技能、执行步骤、验收清单，软约束）。「强制」档（只约束归置自己的草稿入口）下必须解析到一份清单：packId 可省略、默认取最近生成的一份，解析不到返回 400 PACK_REQUIRED，不再生成扫描草稿。只返回文本，面板不会代发、也不会塞进输入框。',
    parameters: {
      kind: { type: 'string', required: true, description: "草稿类型，v1 仅支持 'dispatch'" },
      packId: {
        type: 'string',
        description: '可选装配清单 id（store(packs) 里的 pack.id）；省略时：off 档生成扫描草稿；force 档取最近生成的一份清单，解析不到返回 400 PACK_REQUIRED；给了就按该清单生成派单载荷，不再读全量扫描结果',
      },
    },
  }),
  Object.freeze({
    name: 'stow_dispatch',
    kind: 'route',
    path: ROUTE_PATHS.dispatch,
    concurrencySafe: false,
    description:
      '派发一个后台执行会话（单飞：已有 running 记录时返回冲突）。kind="map"：按已保存场景拆解工作流地图（v1 行为）。kind="pack"（S3 实验性）：按装配清单派发 worker——把清单工具名作为 allowlist，在 agent/created 后调用 agent.ctx.tools.restrict({ allow })，并回传工具面诊断 toolFace.report（visible / allowed / skipped / leaked）。真机实测（DSH 0.2.2-rc.5）：restrict 调用成功，但 worker 实际可见工具仍为 67/67（未缩减，leaked 记录清单外仍可见的工具），run_code、归置自身注册的工具与宿主豁免工具可能仍在 visible 中。因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降；worker prompt 的「只用清单工具」是软约束，宿主不支持工具面准备或未采用预生成会话 id 时降级为纯软约束并返回 warning（响应含 toolFaceApplied，只表示 restrict 被调用）。请以 toolFace.report.visible 为准而非 toolFaceApplied。「强制」档（只约束归置自己的派发入口）下只接受 kind="pack"（kind="map" 返回 400 FORCE_REQUIRES_PACK），kind="pack" 的 packId 可省略、默认取最近生成的一份，解析不到返回 400 PACK_REQUIRED；kind="pack" 时可用可选 task 传入本次具体任务文本；原生子代理与其他插件不受影响。',
    parameters: {
      kind: {
        type: 'string',
        required: true,
        description: "派单类型：'map'（地图拆解）或 'pack'（按装配清单的 worker 派发 + 工具面诊断）",
      },
      packId: {
        type: 'string',
        description: '可选装配清单 id（store(packs) 里的 pack.id）；kind="pack" 时：关闭档（默认）必填（缺失 400 PACK_ID_INVALID），强制档可省略并取最近生成的一份（解析不到 400 PACK_REQUIRED）；kind="map" 时忽略',
      },
      task: {
        type: 'string',
        description: '给 worker 的具体任务文本（仅 kind="pack"；最长 2000 Unicode 码点，超出按码点截断并在 warnings 里提示；kind="map" 携带返回 400 TASK_ONLY_FOR_PACK）',
      },
    },
  }),
  Object.freeze({
    name: 'stow_brief',
    kind: 'route',
    path: ROUTE_PATHS.brief,
    concurrencySafe: true,
    description:
      '获取一份装配清单的执行简报（只读：不写状态、不派发、不改变工具可见性）。文本含标题/id、当前派单档位、阶段与能力点、建议工具/技能（各最多 20 个，超出写「…等共 N 个」）、执行步骤、验收清单与末尾软约束说明，总长不超过 3000 Unicode 码点（超出按码点截断并标记）。off 档（默认）必须显式传 packId，缺失返回 400 PACK_ID_REQUIRED；force 档可省略 packId，自动取最近生成的一份，解析不到返回 400 PACK_REQUIRED。',
    parameters: {
      packId: {
        type: 'string',
        description: '可选装配清单 id（store(packs) 里的 pack.id）；off 档必填（缺失 400 PACK_ID_REQUIRED）；force 档可省略，默认取最近生成的一份（解析不到 400 PACK_REQUIRED）',
      },
    },
  }),
  Object.freeze({
    name: 'stow_pack_delete',
    kind: 'route',
    path: ROUTE_PATHS.packDelete,
    concurrencySafe: false,
    description:
      '删除一份装配清单（破坏性：会删状态与导出文件）。流程：先建快照，再从 store(packs) 移除该清单、从 proposals 移除同 id 提案、从 packUsage 移除同 id 用量记录，最后删除已导出的 <home>/packs/<packId>.json；已安装的技能不删除（保留，需要时用快照回滚）。packId 缺失/非法返回 400 PACK_ID_INVALID，packs 不可读/形状不符返回 400 PACKS_INVALID，提案不可读/形状不符返回 400 PROPOSALS_INVALID（提案文件缺失按「没有提案」处理，允许删除），均不写任何状态；未知清单返回 400 PACK_NOT_FOUND；快照之后写状态失败返回 500 + snapshotId（可回滚）；用量或导出文件删除失败只追加 warning，状态删除仍生效。',
    parameters: {
      packId: { type: 'string', required: true, description: '要删除的装配清单 id（store(packs) 里的 pack.id）' },
    },
  }),
])

/** @param {unknown} value */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A 200 response. @param {unknown} json */
function ok(json) {
  return { status: 200, json }
}

/** @param {string} message @param {Record<string, unknown>} [details] */
function badRequest(message, details) {
  const error = new Error(message)
  error.status = 400
  if (isPlainObject(details)) Object.assign(error, details)
  return error
}

/** @param {string} message @param {string} code */
function internalError(message, code) {
  const error = new Error(message)
  error.status = 500
  error.code = code
  return error
}

/** A 409 response: one background dispatch is already running. @param {string} message */
function conflict(message) {
  const error = new Error(message)
  error.status = 409
  return error
}

/** A 503 response: the host lacks the services a background dispatch needs. @param {string} message */
function unavailable(message) {
  const error = new Error(message)
  error.status = 503
  return error
}

/** A 502 response: the host failed to create the Session or admit the prompt. @param {string} message */
function dispatchFailed(message) {
  const error = new Error(message)
  error.status = 502
  return error
}

/** Normalize the request payload: absent body = {}, a non-object body is 400. */
function requireBody(payload) {
  if (payload === undefined || payload === null) return {}
  if (!isPlainObject(payload)) throw badRequest('请求体必须是 JSON 对象')
  return payload
}

/** Resolve deps.now (Date | number | string | function) to a Date. */
function resolveNow(deps) {
  const value = typeof deps.now === 'function' ? deps.now() : deps.now
  if (value instanceof Date && Number.isFinite(value.getTime())) return value
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value)
  if (typeof value === 'string' && value !== '') {
    const time = Date.parse(value)
    if (!Number.isNaN(time)) return new Date(time)
  }
  return new Date()
}

/**
 * Session-read warning marker (fix round 1, S1 narrowing): the host adapter
 * emits these when sessionQuery / session log reads degrade (sessionEvents
 * warns with a sessionQuery or 会话 prefix). Only these warnings make the usage
 * summary untrustworthy; an unrelated host warning must not discard known
 * counts.
 */
const SESSION_READ_WARNING = /sessionQuery|会话/

/** @param {string} message @returns {boolean} whether it signals a session read failure */
function isSessionReadWarning(message) {
  return typeof message === 'string' && SESSION_READ_WARNING.test(message)
}

/**
 * De-duplicate warnings while keeping first-seen order (a host warning batch may
 * repeat the same message; the persisted scan document must not).
 * @param {string[]} messages
 * @returns {string[]}
 */
function uniqueWarnings(messages) {
  const seen = new Set()
  const unique = []
  for (const message of messages) {
    if (typeof message !== 'string' || message === '' || seen.has(message)) continue
    seen.add(message)
    unique.push(message)
  }
  return unique
}

/** Read the adapter warnings snapshot without ever throwing. */
function hostWarnings(host) {
  try {
    const snapshot = host?.warnings
    return Array.isArray(snapshot) ? snapshot.filter((message) => typeof message === 'string' && message !== '') : []
  } catch {
    return []
  }
}

/** Warnings that appeared between two snapshots (seam S1: session read failed). */
function addedWarnings(before, after) {
  const counts = new Map()
  for (const message of before) counts.set(message, (counts.get(message) ?? 0) + 1)
  const added = []
  for (const message of after) {
    const remaining = counts.get(message) ?? 0
    if (remaining > 0) counts.set(message, remaining - 1)
    else added.push(message)
  }
  return added
}

/** Read one state document without ever throwing; failures become { value:null, error }. */
async function readStateDocument(deps, name, warnings) {
  let result
  try {
    const store = deps.store
    if (!isPlainObject(store) || typeof store.read !== 'function') throw new Error('store 不可用（缺少 read）')
    result = await store.read(name)
  } catch (error) {
    const message = '读取状态「' + name + '」失败：' + describeError(error)
    if (Array.isArray(warnings)) warnings.push(message)
    return { value: null, error: message }
  }
  if (!isPlainObject(result)) {
    const message = '读取状态「' + name + '」返回结构异常（应为 {value,error}）'
    if (Array.isArray(warnings)) warnings.push(message)
    return { value: null, error: message }
  }
  const error = typeof result.error === 'string' && result.error !== '' ? result.error : null
  if (error !== null && Array.isArray(warnings)) warnings.push(error)
  return { value: result.value ?? null, error }
}

/** Write one state document, turning an I/O failure into a 500. */
async function writeStateDocument(deps, name, value) {
  try {
    const store = deps.store
    if (!isPlainObject(store) || typeof store.write !== 'function') throw new Error('store 不可用（缺少 write）')
    await store.write(name, value)
  } catch (error) {
    throw internalError('写入状态「' + name + '」失败：' + describeError(error), 'STATE_WRITE_FAILED')
  }
}

/** Map a thrown error to the HTTP envelope; handler bodies are wrapped in this. */
function failure(error) {
  if (error instanceof ApplyError) {
    const code = typeof error.code === 'string' ? error.code : ''
    const status = Object.hasOwn(APPLY_ERROR_STATUS, code) ? APPLY_ERROR_STATUS[code] : 500
    const json = { error: error.message }
    if (code !== '') json.code = code
    if (typeof error.snapshotId === 'string' && error.snapshotId !== '') json.snapshotId = error.snapshotId
    return { status, json }
  }
  const status = typeof error?.status === 'number' ? error.status : 500
  const json = { error: describeError(error) }
  if (typeof error?.code === 'string' && error.code !== '') json.code = error.code
  if (Array.isArray(error?.errors)) json.errors = error.errors
  // S1-B: a pipeline failure after its snapshot points at the rollback anchor.
  if (typeof error?.snapshotId === 'string' && error.snapshotId !== '') json.snapshotId = error.snapshotId
  return { status, json }
}

/** Wrap one handler so it always resolves to { status, json }. @param {(payload: unknown) => Promise<object>} run */
function guarded(run) {
  return async (payload) => {
    try {
      return await run(payload)
    } catch (error) {
      return failure(error)
    }
  }
}

/** Parse one <home>/sources.json document (tolerant: catalog.url / catalogUrl / url). */
function parseSourcesDocument(value) {
  if (!isPlainObject(value)) return { url: '', cacheDir: '' }
  const catalog = isPlainObject(value.catalog) ? value.catalog : null
  const url =
    typeof value.catalogUrl === 'string'
      ? value.catalogUrl
      : typeof value.url === 'string'
        ? value.url
        : catalog !== null && typeof catalog.url === 'string'
          ? catalog.url
          : ''
  const cacheDir =
    catalog !== null && typeof catalog.cacheDir === 'string' ? catalog.cacheDir : typeof value.cacheDir === 'string' ? value.cacheDir : ''
  return { url, cacheDir }
}

/** Normalize a loadCatalog/fake result into { entries, stale, error }. */
function normalizeCatalogResult(result, prefix) {
  const entries =
    isPlainObject(result) && Array.isArray(result.entries) ? result.entries.filter((entry) => isPlainObject(entry)) : []
  const stale = isPlainObject(result) && result.stale === true
  let error = isPlainObject(result) && typeof result.error === 'string' && result.error !== '' ? result.error : null
  if (typeof prefix === 'string' && prefix !== '') error = error === null ? prefix : prefix + '；' + error
  return { entries, stale, error }
}

/** Resolve + run the catalog adapter; fail-open (Review Focus #3: no fake "no gaps"). */
async function loadCatalogForDeps(deps) {
  const injected = deps.catalog
  const now = resolveNow(deps)
  if (typeof injected === 'function') {
    try {
      return normalizeCatalogResult(await injected({ now }), '')
    } catch (error) {
      return { entries: [], stale: false, error: '目录加载失败：' + describeError(error) }
    }
  }
  if (isPlainObject(injected) && Array.isArray(injected.entries)) return normalizeCatalogResult(injected, '')
  const config = isPlainObject(injected) ? injected : {}
  let configWarning = ''
  let url = typeof config.url === 'string' ? config.url : ''
  let cacheDir = typeof config.cacheDir === 'string' ? config.cacheDir : ''
  if (url === '') {
    const sourcesRead = await readStateDocument(deps, 'sources', null)
    if (sourcesRead.error !== null) {
      configWarning = '读取目录源配置失败：' + sourcesRead.error
    } else {
      const parsed = parseSourcesDocument(sourcesRead.value)
      url = parsed.url
      if (cacheDir === '') cacheDir = parsed.cacheDir
    }
  }
  if (url === '' && configWarning === '') {
    return { entries: [], stale: false, error: '还没有配置目录源：在工作流页「目录源」填入目录 JSON 地址并保存' }
  }
  if (cacheDir === '' && typeof deps.home === 'string' && deps.home !== '') cacheDir = join(deps.home, 'catalog')
  const fetchImpl = deps.fetchImpl ?? (typeof config.fetchImpl === 'function' ? config.fetchImpl : undefined)
  let result
  try {
    result = await loadCatalog({
      url,
      cacheDir,
      now,
      ...(fetchImpl === undefined ? {} : { fetchImpl }),
      ...(Number.isFinite(config.ttlMs) ? { ttlMs: config.ttlMs } : {}),
    })
  } catch (error) {
    return { entries: [], stale: false, error: '目录加载失败：' + describeError(error) }
  }
  return normalizeCatalogResult(result, configWarning)
}

/** Build the paste-ready dispatch draft (bridge 1, D14); never claims auto-send. */
function buildDraftText(scan) {
  const tools = isPlainObject(scan) && Array.isArray(scan.tools) ? scan.tools.filter((tool) => isPlainObject(tool) && typeof tool.name === 'string' && tool.name !== '') : []
  const skills = isPlainObject(scan) && Array.isArray(scan.skills) ? scan.skills.filter((skill) => isPlainObject(skill) && typeof skill.name === 'string' && skill.name !== '') : []
  const toolNames = tools.slice(0, 20).map((tool) => tool.name)
  const skillNames = skills.slice(0, 10).map((skill) => skill.name)
  const lines = []
  if (toolNames.length > 0) {
    lines.push('这个活只需要：' + toolNames.join(' / ') + (tools.length > toolNames.length ? ' 等 ' + tools.length + ' 个工具' : ''))
  } else {
    lines.push('这个活只需要：先用归置面板扫描本机能力，再按扫描结果列出该带哪几个工具（当前还没有扫描结果）。')
  }
  if (skillNames.length > 0) {
    lines.push('可带技能（skills）：' + skillNames.join(' / ') + (skills.length > skillNames.length ? ' 等' : ''))
  }
  lines.push('')
  lines.push('说明：这是归置面板生成的派单草稿，只是给会话里的 agent 一个软约束；面板不会把它塞进输入框、不会代发，也不会改变工具可见性。请复制后自行粘贴/发送。')
  return lines.join('\n')
}

/** Collapse whitespace and keep non-empty string names, de-duplicated in order. */
function draftNames(value) {
  if (!Array.isArray(value)) return []
  const names = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') continue
    const name = item.replace(/\s+/g, ' ').trim()
    if (name === '' || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

/** Read one single-line string field from an open pack row. */
function draftRowText(row, key) {
  if (!isPlainObject(row) || typeof row[key] !== 'string') return ''
  return row[key].replace(/\s+/g, ' ').trim()
}

/** Group pack rows by stage (first-seen order); unusable rows are skipped. */
function groupDraftRows(rows) {
  const groups = []
  const byKey = new Map()
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isPlainObject(row)) continue
    const stageId = draftRowText(row, 'stageId')
    const stageTitle = draftRowText(row, 'stageTitle')
    const key = stageId || stageTitle
    if (key === '') continue
    let group = byKey.get(key)
    if (group === undefined) {
      group = { title: stageTitle || stageId, rows: [] }
      byKey.set(key, group)
      groups.push(group)
    }
    group.rows.push(row)
  }
  return groups
}

/**
 * Build the pack-aware parent→child dispatch draft (D14, soft constraint).
 *
 * Structured and self-contained: title, stage/capability rows, suggested
 * tools/skills, execution steps, acceptance checklist and the explicit
 * "soft constraint" sentence. Deterministic: no local path, usage figure or
 * timestamp, and it never claims the tool surface is hard-limited.
 * @param {object} pack stored, schema-validated pack
 * @returns {string}
 */
function buildPackDraftText(pack) {
  const title = typeof pack.title === 'string' && pack.title.trim() !== '' ? pack.title.trim() : pack.id
  const tools = draftNames(pack.tools)
  const skills = draftNames(pack.skills)
  const stageIds = draftNames(pack.stageIds)
  const groups = groupDraftRows(pack.rows)
  const lines = []
  lines.push('归置装配清单派单：' + title)
  lines.push('')
  lines.push('阶段与能力点：')
  if (groups.length === 0) {
    lines.push('（本装配清单没有逐能力点明细）阶段：' + (stageIds.length > 0 ? stageIds.join('、') : '（无）'))
  } else {
    for (const group of groups) {
      lines.push('## ' + group.title)
      for (const row of group.rows) {
        const capability = draftRowText(row, 'capabilityTitle') || draftRowText(row, 'capabilityId') || '未命名能力点'
        const status = draftRowText(row, 'status') || 'unknown'
        const rowTools = draftNames(row.tools)
        const rowSkills = draftNames(row.skills)
        lines.push(
          '- ' + capability + '（' + status + '）：工具 ' + (rowTools.length > 0 ? rowTools.join('、') : '无') +
            '；技能 ' + (rowSkills.length > 0 ? rowSkills.join('、') : '无'),
        )
      }
    }
  }
  lines.push('')
  lines.push('建议工具：' + (tools.length > 0 ? tools.join('、') : '（本装配清单没有工具）'))
  lines.push('建议技能：' + (skills.length > 0 ? skills.join('、') : '（本装配清单没有技能）'))
  lines.push('')
  lines.push('执行步骤：')
  lines.push('1. 按「阶段与能力点」顺序执行；状态为 missing 的能力点先补齐再继续。')
  lines.push('2. 优先使用「建议工具」里的工具完成对应能力点。')
  lines.push('3. 需要方法论时加载「建议技能」里的技能。')
  lines.push('4. 完成后逐项勾选「验收清单」。')
  lines.push('')
  lines.push('验收清单：')
  if (groups.length > 0) {
    for (const group of groups) lines.push('- [ ] 阶段「' + group.title + '」的能力点已全部处理')
  } else {
    for (const id of stageIds) lines.push('- [ ] 阶段 ' + id + ' 已处理')
  }
  lines.push('- [ ] 建议工具已按需使用' + (tools.length > 0 ? '：' + tools.join('、') : '（本清单没有工具）'))
  lines.push('- [ ] 建议技能已按需加载' + (skills.length > 0 ? '：' + skills.join('、') : '（本清单没有技能）'))
  lines.push('')
  lines.push('只使用上述工具/技能；这是软约束，归置不改变工具可见性。')
  lines.push('说明：这是归置面板根据装配清单生成的派单草稿，只是给会话里的 agent 一个软约束；面板不会把它塞进输入框、不会代发，请复制后自行粘贴/发送。')
  return lines.join('\n')
}

/**
 * Resolve the effective delegate mode from the 'settings' document (2026-11-28
 * design §5.1/§5.3). A missing file is the default 'off'; corrupt JSON or a
 * shape mismatch degrades to 'off' with a readable warning instead of throwing.
 * The mode is read on every call, so a panel save applies immediately with no
 * restart and no tool-description change.
 * @param {object} deps @param {string[]} [warnings] optional warning sink
 * @returns {Promise<'off'|'force'>}
 */
async function readDelegateMode(deps, warnings) {
  const read = await readStateDocument(deps, 'settings', warnings)
  if (read.value === null) return 'off'
  const check = schemas.settings.validate(read.value)
  if (!check.ok) {
    if (Array.isArray(warnings)) warnings.push('派单档位配置格式不符，已按「关闭」处理：' + check.errors.join('；'))
    return 'off'
  }
  return read.value.delegate.mode
}

/**
 * Read the packUsage items tolerantly (design §5.2): a missing document is an
 * empty list, a corrupt/shape-invalid one is ignored with a warning. A damaged
 * telemetry file must never fail a route.
 * @param {object} deps
 * @returns {Promise<{ items: object[], warning: string | null }>}
 */
async function readUsageItems(deps) {
  const read = await readStateDocument(deps, 'packUsage', null)
  if (read.error !== null) return { items: [], warning: '读取装配清单用量记录失败：' + read.error }
  if (read.value === null) return { items: [], warning: null }
  const check = schemas.packUsage.validate(read.value)
  if (!check.ok) return { items: [], warning: '装配清单用量记录格式不符，已按空记录继续：' + check.errors.join('；') }
  return { items: read.value.items, warning: null }
}

/**
 * Best-effort usage counter bump (design §5.1/§5.2): read-modify-write through
 * the store's atomic write, capped at PACK_USAGE_LIMIT rows. Any failure only
 * appends a warning — counting never changes the route's status or main result.
 * A row is only created by an explicit event; nothing here writes a 0 for a
 * measurement Guizhi did not observe.
 * @param {object} deps
 * @param {string} id pack id
 * @param {string} field one of lib/packusage.js USAGE_FIELDS
 * @param {string[]} warnings mutable warning sink
 * @param {string[]} [keepIds] ids of currently stored packs (prune prefers dropping others)
 * @returns {Promise<void>}
 */
async function bumpPackUsage(deps, id, field, warnings, keepIds) {
  const sink = Array.isArray(warnings) ? warnings : []
  try {
    const usage = await readUsageItems(deps)
    if (usage.warning !== null) sink.push(usage.warning)
    const next = increment(usage.items, id, field, resolveNow(deps).toISOString())
    const pruned = prune(next, keepIds, PACK_USAGE_LIMIT)
    if (pruned.length < next.length) {
      sink.push('装配清单用量记录超过上限 ' + PACK_USAGE_LIMIT + ' 条，已淘汰最旧的 ' + (next.length - pruned.length) + ' 条')
    }
    const document = { items: pruned }
    const check = schemas.packUsage.validate(document)
    if (!check.ok) throw new Error('用量记录未通过 schema 校验：' + check.errors.join('；'))
    await writeStateDocument(deps, 'packUsage', document)
  } catch (error) {
    sink.push('装配清单用量计数失败（不影响主流程）：' + describeError(error))
  }
}

/**
 * One read-only summary row for a stored pack (design §5.5: the state view
 * never returns the full pack). bytes is the JSON size of the stored pack — a
 * size indicator, never a context-cost estimate (design §8).
 * @param {object} pack a schemas.pack-valid pack
 * @param {Map<string, object>} usageById packUsage rows by id
 * @returns {object}
 */
function summarizePack(pack, usageById) {
  const usage = usageById.get(pack.id)
  return {
    id: pack.id,
    title: pack.title,
    stageIds: pack.stageIds.slice(),
    stages: pack.stageIds.length,
    tools: pack.tools.length,
    skills: pack.skills.length,
    bytes: Buffer.byteLength(JSON.stringify(pack), 'utf8'),
    createdAt: pack.createdAt,
    usage:
      usage === undefined
        ? null
        : {
            built: usage.built,
            previewed: usage.previewed,
            applied: usage.applied,
            drafted: usage.drafted,
            dispatched: usage.dispatched,
            lastUsedAt: usage.lastUsedAt,
          },
  }
}

/** Sort pack summary rows newest first (ISO-8601 createdAt strings compare directly). */
function comparePacksNewestFirst(left, right) {
  if (left.createdAt === right.createdAt) return 0
  return left.createdAt < right.createdAt ? 1 : -1
}

/**
 * Build the read-only pack summary view used by GET state and, in force mode,
 * stow_status: at most PACKS_SUMMARY_LIMIT newest packs and their usage rows.
 *
 * total is the number of packs in the packs document BEFORE the list is
 * truncated, so the panel can distinguish「最近 10 份 / 共 N 份」without ever
 * receiving a full pack (§5.5). A missing/corrupt packs document degrades to an
 * empty view (total 0) with a warning.
 * @param {object} deps @param {string[]} [warnings] @param {number | null} [limit]
 * @returns {Promise<{ items: object[], total: number, latestPack: object | null }>}
 */
async function readPackSummaryView(deps, warnings, limit = PACKS_SUMMARY_LIMIT) {
  const packsRead = await readStateDocument(deps, 'packs', warnings)
  if (packsRead.value === null) return { items: [], total: 0, latestPack: null }
  const check = schemas.packs.validate(packsRead.value)
  if (!check.ok) {
    if (Array.isArray(warnings)) warnings.push('装配清单状态格式不符，无法生成清单摘要：' + check.errors.join('；'))
    return { items: [], total: 0, latestPack: null }
  }
  const usageRead = await readStateDocument(deps, 'packUsage', warnings)
  let usageItems = []
  if (usageRead.value !== null) {
    const usageCheck = schemas.packUsage.validate(usageRead.value)
    if (usageCheck.ok) usageItems = usageRead.value.items
    else if (Array.isArray(warnings)) warnings.push('装配清单用量记录格式不符，已忽略：' + usageCheck.errors.join('；'))
  }
  const usageById = new Map(toView(usageItems).map((row) => [row.id, row]))
  const summaries = packsRead.value.packs.map((pack) => summarizePack(pack, usageById)).sort(comparePacksNewestFirst)
  const items = limit === null ? summaries : summaries.slice(0, limit)
  return { items, total: summaries.length, latestPack: summaries[0] ?? null }
}

/**
 * GET packs: read-only full summary list (never returns full packs).
 * Unlike GET state (which caps items at PACKS_SUMMARY_LIMIT), this returns all
 * stored pack summaries newest-first so the panel can expand the full list on
 * demand without changing the state payload size.
 * @param {object} deps
 * @returns {Promise<{ status: number, json: object }>}
 */
async function runPacks(deps) {
  const warnings = []
  const view = await readPackSummaryView(deps, warnings, null)
  const response = { items: view.items, total: view.total }
  if (warnings.length > 0) response.warnings = warnings
  return ok(response)
}

/**
 * Resolve the newest stored pack for a force-mode default (design §5.3:
 * "最近一份" = packs 状态里 createdAt 最新的一项). Null when no pack exists yet;
 * unreadable/corrupt storage stays a 400 PACKS_INVALID instead of being treated
 * as "no pack" (the user must be told the difference).
 * @param {object} deps
 * @returns {Promise<object | null>}
 */
async function readLatestPack(deps) {
  const packsRead = await readStateDocument(deps, 'packs', null)
  if (packsRead.error !== null) throw badRequest('装配清单状态不可用：' + packsRead.error, { code: 'PACKS_INVALID' })
  if (packsRead.value === null) return null
  const check = schemas.packs.validate(packsRead.value)
  if (!check.ok) throw badRequest('装配清单存储格式不符：' + check.errors.join('；'), { code: 'PACKS_INVALID' })
  let latest = null
  for (const pack of packsRead.value.packs) {
    if (latest === null || pack.createdAt > latest.createdAt) latest = pack
  }
  return latest
}

/** Status summary behind stow_status (state aggregate, never throws). */
async function readStatus(deps) {
  const scanRead = await readStateDocument(deps, 'scan', null)
  const mapRead = await readStateDocument(deps, 'map', null)
  const proposalsRead = await readStateDocument(deps, 'proposals', null)
  const selectionsRead = await readStateDocument(deps, 'selections', null)
  const scan = isPlainObject(scanRead.value) ? scanRead.value : null
  const totals = scan !== null && isPlainObject(scan.totals) ? scan.totals : null
  const tools = scan !== null && Array.isArray(scan.tools) ? scan.tools : []
  const warnings = []
  for (const read of [scanRead, mapRead, proposalsRead, selectionsRead]) {
    if (read.error !== null) warnings.push(read.error)
  }
  const delegateMode = await readDelegateMode(deps, warnings)
  const status = {
    plugins: typeof totals?.plugins === 'number' ? totals.plugins : null,
    tools: typeof totals?.tools === 'number' ? totals.tools : null,
    skills: typeof totals?.skills === 'number' ? totals.skills : null,
    unusedTools: typeof totals?.unusedTools === 'number' ? totals.unusedTools : null,
    // 2026-11-28 external review F9: empty tools means "nothing to show", not
    // "measurement unknown" — align with client.js usageUnknown.
    usageUnknown: scan === null ? true : tools.length === 0 ? false : tools.every((tool) => isPlainObject(tool) && tool.used30d === null),
    lastScanAt: scan !== null && typeof scan.generatedAt === 'string' ? scan.generatedAt : null,
    hasMap: mapRead.value !== null,
    proposals: isPlainObject(proposalsRead.value) && Array.isArray(proposalsRead.value.items) ? proposalsRead.value.items.length : 0,
    selections: isPlainObject(selectionsRead.value) ? selectionsRead.value : null,
    warnings,
  }
  // 2026-11-28 design §5.3: 'force' adds three fields; 'off' keeps the old
  // shape exactly (a client written against v0.2 must not need to change).
  if (delegateMode === 'force') {
    const packView = await readPackSummaryView(deps, warnings)
    status.delegateMode = 'force'
    status.latestPack = packView.latestPack
    status.nextAction =
      packView.latestPack === null
        ? '「强制」档只约束归置自己的草稿与派发入口：当前还没有装配清单，先用 stow_pack_build 生成清单，再用 stow_brief 查看执行简报或按清单派发；原生子代理与其他插件不受影响。'
        : '「强制」档只约束归置自己的草稿与派发入口：按装配清单 ' + packView.latestPack.id + ' 派发（stow_dispatch kind="pack" 可省略 packId，默认取最近一份）；可用 stow_brief 查看执行简报（packId 可省略，默认取最近一份）；原生子代理与其他插件不受影响。'
  }
  return status
}

/**
 * Terminal dispatch states that deriveDispatchState can derive from a running
 * record and reconcile into dispatch.json. Note: 'failed' is only persisted
 * directly by runDispatch on admission failure (deriveDispatchState never
 * derives 'failed' from a running record, and runState handles record.state ===
 * 'failed' directly before reaching reconcileDispatchRecord).
 */
const DISPATCH_TERMINAL_STATES = new Set(['done', 'timeout', 'lost'])

/**
 * Reconcile the persisted dispatch record with the state derived from the
 * background Session events.
 *
 * The admission write always stores `running`, while the panel only learns the
 * outcome through GET state. Without this writeback `<数据根>/dispatch.json`
 * stays at `running` after the Session has ended (真机遗留问题：文件级记录与 GET
 * 派生状态不一致). Only an admitted `running` record is advanced; an unreadable
 * Session never rewrites the file, and a failed write is a warning — it must not
 * turn a successful state read into an error. The next GET state retries.
 *
 * @param {object} deps
 * @param {object} record persisted dispatch record
 * @param {{ state: string, finishedAt?: string, error?: string }} derived
 * @param {string[]} warnings
 */
async function reconcileDispatchRecord(deps, record, derived, warnings) {
  if (record.state !== 'running' || !DISPATCH_TERMINAL_STATES.has(derived.state)) return
  const next = { ...record, state: derived.state }
  if (typeof derived.finishedAt === 'string' && derived.finishedAt !== '') next.finishedAt = derived.finishedAt
  if (typeof derived.error === 'string' && derived.error !== '') next.error = derived.error
  try {
    await writeStateDocument(deps, 'dispatch', next)
  } catch (error) {
    warnings.push('派单终态回写失败（下次 GET 状态会重试）：' + describeError(error))
  }
}

/**
 * GET state: the persisted documents, the derived advice view, dispatch state
 * and read warnings. `advice` is a view (never persisted) built from map + scan.
 */
async function runState(deps) {
  const warnings = []
  const state = {}
  for (const name of ['scan', 'map', 'proposals', 'selections', 'sources']) {
    state[name] = (await readStateDocument(deps, name, warnings)).value
  }
  const delegateMode = await readDelegateMode(deps, warnings)
  const packView = await readPackSummaryView(deps, warnings)
  const support = dispatchSupportOf(deps)
  const dispatchRead = await readStateDocument(deps, 'dispatch', warnings)
  let dispatch = null
  if (isPlainObject(dispatchRead.value)) {
    const record = dispatchRead.value
    if (!support.available) {
      dispatch = {
        kind: record.kind,
        sessionId: record.sessionId,
        startedAt: record.startedAt,
        state: 'unknown',
        error: '宿主不支持后台派单状态读取',
      }
    } else if (record.state === 'failed') {
      dispatch = describeDispatch(record, deriveDispatchState(record, null, resolveNow(deps).getTime()))
    } else {
      try {
        const read =
          typeof deps.host.readDispatchEvents === 'function'
            ? await deps.host.readDispatchEvents(record.sessionId)
            : { status: 'unreadable', error: '宿主适配器不支持会话读取' }
        const derived = deriveDispatchState(record, read, resolveNow(deps).getTime())
        dispatch = describeDispatch(record, derived)
        await reconcileDispatchRecord(deps, record, derived, warnings)
      } catch (error) {
        dispatch = {
          kind: record.kind,
          sessionId: record.sessionId,
          startedAt: record.startedAt,
          state: 'unknown',
          error: describeError(error),
        }
      }
    }
  }
  const advice = buildAdvice({ map: state.map, scan: state.scan })
  return ok({
    scan: state.scan,
    map: state.map,
    proposals: state.proposals,
    selections: state.selections,
    settings: { delegate: { mode: delegateMode } },
    // total is the pre-truncation pack count; items stays ≤ PACKS_SUMMARY_LIMIT
    // and the full pack document is never returned (§5.5).
    packs: { items: packView.items, total: packView.total },
    latestPack: packView.latestPack,
    sources: state.sources,
    advice,
    dispatch,
    dispatchSupported: support.available,
    warnings,
  })
}

/**
 * POST scan: S2 host wiring, S3 awaited usage, S1 before/after warning compare.
 *
 * S1 narrowing (fix round 1): only warnings that signal a session read failure
 * (isSessionReadWarning) degrade usage to unknown; unrelated host warnings are
 * passed through without discarding known counts. scan.warnings is
 * de-duplicated (first-seen order) before persisting.
 */
async function runScan(deps) {
  const now = resolveNow(deps)
  const host = deps.host
  const before = hostWarnings(host)
  const extraWarnings = []
  let usage
  try {
    // F5: push the rolling 30-day window down to the session reader so it can
    // skip reading whole session logs outside the window (event-time filtering
    // in lib/usage.js still runs as the exact check).
    const sinceISO = new Date(now.getTime() - USAGE_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString()
    const events = isPlainObject(host) && typeof host.sessionEvents === 'function' ? host.sessionEvents(sinceISO) : null
    usage = await summarizeUsage({ events, now })
  } catch (error) {
    usage = { byTool: new Map(), unknown: true }
    extraWarnings.push('用量统计失败：' + describeError(error))
  }
  const added = addedWarnings(before, hostWarnings(host))
  const sessionFailures = added.filter(isSessionReadWarning)
  if (usage.unknown !== true && sessionFailures.length > 0) {
    usage = { byTool: new Map(), unknown: true }
    for (const message of sessionFailures) {
      extraWarnings.push('会话用量未知（读取会话期间出现告警，不把部分结果当已知）：' + message)
    }
  }
  if (usage.unknown === true) extraWarnings.push('用量统计不可用：used30d 记为 null（未知，不是 0）')
  const scan = await scanFacts({ host, usage, now })
  scan.warnings = uniqueWarnings([...scan.warnings, ...extraWarnings])
  const check = schemas.scan.validate(scan)
  if (!check.ok) throw internalError('扫描结果未通过 schema 校验：' + check.errors.join('；'), 'SCAN_INVALID')
  await writeStateDocument(deps, 'scan', scan)
  return ok(scan)
}

/** POST scenarios: normalize (total function) then persist. */
async function runScenarios(deps, payload) {
  const body = requireBody(payload)
  if (body.selected !== undefined && !Array.isArray(body.selected)) throw badRequest('selected 必须是字符串数组')
  if (body.custom !== undefined && typeof body.custom !== 'string') throw badRequest('custom 必须是字符串')
  const normalized = normalizeScenarios(body)
  await writeStateDocument(deps, 'selections', normalized)
  return ok(normalized)
}

/** POST map (stow_map_save): validate through the authoritative schemas.map, then write. */
async function runMapSave(deps, payload) {
  const body = requireBody(payload)
  if (body.map === undefined) throw badRequest('map 字段必填（D7 地图文档）')
  // F7: one 200-code-point rule for custom text on both scenario and map paths.
  const map =
    isPlainObject(body.map) && typeof body.map.custom === 'string'
      ? { ...body.map, custom: truncateCustom(body.map.custom) }
      : body.map
  const check = schemas.map.validate(map)
  if (!check.ok) throw badRequest('地图校验失败：' + check.errors.join('；'), { errors: check.errors })
  await writeStateDocument(deps, 'map', map)
  return ok({ ok: true })
}

/**
 * Read the stored map, refusing a missing/corrupt document with a 400.
 *
 * D7 appended semantics (fix round 1, controller-ruled): pack/gaps with no
 * saved map answer 400 code=NO_MAP and write nothing, so an empty result can
 * never overwrite existing proposals or export an empty pack.
 */
async function requireStoredMap(deps) {
  const mapRead = await readStateDocument(deps, 'map', null)
  if (mapRead.error !== null) throw badRequest('地图状态不可用：' + mapRead.error, { code: 'MAP_INVALID' })
  if (mapRead.value === null) throw badRequest('还没有工作流（请先用 stow_map_save 保存工作流，再一键整理）', { code: 'NO_MAP' })
  const check = schemas.map.validate(mapRead.value)
  if (!check.ok) throw badRequest('地图数据格式不符：' + check.errors.join('；'), { errors: check.errors, code: 'MAP_INVALID' })
  return mapRead.value
}

/**
 * One-line human description of a pack proposal (R-PACK): names the pack and
 * its tool/skill counts so the preview row reads without opening the JSON, then
 * says what apply will do with the workflow skill (S2). The skill name comes
 * from lib/skillpack.js so the preview and the installer cannot drift apart.
 * @param {object} pack
 * @returns {string}
 */
function describePackProposal(pack) {
  const base = '导出装配清单 ' + pack.title + '（' + pack.tools.length + ' 个工具 / ' + pack.skills.length + ' 个技能）'
  if (isPackEmpty(pack)) return base + '；清单为空，应用时跳过技能安装'
  try {
    return base + '；应用时可选择安装工作流技能 ' + skillNameForPack(pack) + '（默认不安装）'
  } catch {
    // A hand-edited pack id may be unusable as a skill name: never throw while
    // merely building a proposal row; the opt-in install path will refuse.
    return base + '；清单 id 无法作为技能名，应用时跳过技能安装'
  }
}

/**
 * Build the next proposals document for one upsert (R-PACK), without writing it.
 *
 * The document keeps the D7 shape { items, generatedAt }. A proposal with the
 * same id is replaced in place, so regenerating the same pack is idempotent
 * (one 生成装配清单 click can never append a twin); every other item is
 * preserved. generatedAt moves to the injected clock because the document is
 * about to be rewritten. An unreadable or shape-invalid proposals document is
 * refused with 400 instead of being clobbered.
 *
 * @param {object} deps
 * @param {{ id: string, kind: string, title: string, effect: string, evidence: object }} proposal
 * @returns {Promise<object>} the validated next document
 */
async function prepareProposalUpsert(deps, proposal) {
  const read = await readStateDocument(deps, 'proposals', null)
  if (read.error !== null) {
    throw badRequest('提案状态不可用，无法写入能力包提案：' + read.error, { code: 'PROPOSALS_INVALID' })
  }
  let items = []
  if (read.value !== null) {
    const existing = schemas.proposals.validate(read.value)
    if (!existing.ok) {
      throw badRequest('提案数据格式不符，无法写入能力包提案（不覆盖原有提案）：' + existing.errors.join('；'), {
        code: 'PROPOSALS_INVALID',
        errors: existing.errors,
      })
    }
    items = read.value.items.slice()
  }
  const index = items.findIndex((item) => item.id === proposal.id)
  if (index >= 0) items[index] = proposal
  else items.push(proposal)
  const next = { items, generatedAt: resolveNow(deps).toISOString() }
  const check = schemas.proposals.validate(next)
  if (!check.ok) {
    throw internalError('能力包提案写入前未通过 schema 校验：' + check.errors.join('；'), 'PROPOSALS_INVALID')
  }
  return next
}

/** Upsert one proposal into the proposals state document (write half). */
async function upsertProposal(deps, proposal) {
  await writeStateDocument(deps, 'proposals', await prepareProposalUpsert(deps, proposal))
}

/**
 * Build the next 'packs' document for one upsert (F2/R-8A), without writing it.
 *
 * The document is { packs: Pack[] }: a pack with the same id is replaced in
 * place, every other stored pack is preserved, and the list stays at
 * PACKS_LIMIT rows by dropping the oldest rows (with a warning the caller
 * returns to the panel). An unreadable or shape-invalid document is refused
 * with 400 instead of being clobbered.
 *
 * @param {object} deps @param {object} pack a schemas.pack-valid pack
 * @returns {Promise<{ document: { packs: object[] }, warnings: string[], existed: boolean }>}
 */
async function preparePackUpsert(deps, pack) {
  const read = await readStateDocument(deps, 'packs', null)
  if (read.error !== null) {
    throw badRequest('能力包存储不可用，无法保存能力包：' + read.error, { code: 'PACKS_INVALID' })
  }
  let packs = []
  if (read.value !== null) {
    const existing = schemas.packs.validate(read.value)
    if (!existing.ok) {
      throw badRequest('能力包存储格式不符，无法保存能力包（不覆盖原有存储）：' + existing.errors.join('；'), {
        code: 'PACKS_INVALID',
        errors: existing.errors,
      })
    }
    packs = read.value.packs.slice()
  }
  const warnings = []
  const index = packs.findIndex((row) => row.id === pack.id)
  if (index >= 0) packs[index] = pack
  else packs.push(pack)
  while (packs.length > PACKS_LIMIT) {
    const dropped = packs.shift()
    warnings.push(
      '能力包存储已达上限 ' + PACKS_LIMIT + ' 条，已丢弃最旧的能力包：' +
        String(isPlainObject(dropped) ? dropped.title ?? dropped.id : ''),
    )
  }
  const document = { packs }
  const check = schemas.packs.validate(document)
  if (!check.ok) {
    throw internalError('能力包存储写入前未通过 schema 校验：' + check.errors.join('；'), 'PACKS_INVALID')
  }
  return { document, warnings, existed: index >= 0 }
}

/**
 * POST pack (stow_pack_build, R-PACK + R-8A): build the pack from the stored
 * map, store it in the 'packs' state document and persist it as one kind='pack'
 * proposal — never export a file. The panel chain becomes /pack (proposal) →
 * /preview → /apply (snapshot + ledger + backup + exportPack) → /rollback
 * (restore/delete + state restore), so the only packs/ write stays inside the
 * snapshot boundary (design §10) and /pack never bypasses the preview.
 * R-8A: apply later exports exactly this stored pack, so a map edit between
 * /pack and /apply cannot make preview and disk disagree. Both state documents
 * are validated before the first write, so a corrupt file is never overwritten
 * and a proposal never points at a pack that was not stored.
 * T13: body.capabilityIds is forwarded to buildPack for optional capability
 * trimming (the pack id still derives from title + effective stageIds).
 *
 * The response carries `existed`: false when this build inserted a new id, true
 * when it replaced the stored pack with the same deterministic id. The panel
 * reports 新增 / 更新 from this server fact instead of inferring it from a
 * polled list (which is stale and capped at ten rows).
 */
async function runPack(deps, payload) {
  const body = requireBody(payload)
  const map = await requireStoredMap(deps)
  let pack
  try {
    pack = buildPack({ map, stageIds: body.stageIds, title: body.title, capabilityIds: body.capabilityIds })
  } catch (error) {
    throw badRequest(
      '生成装配清单失败：' + describeError(error),
      Array.isArray(error?.errors) ? { errors: error.errors } : undefined,
    )
  }
  const proposal = {
    id: pack.id,
    kind: 'pack',
    title: pack.title,
    effect: describePackProposal(pack),
    evidence: { source: 'map', refs: pack.stageIds.slice() },
  }
  const proposals = await prepareProposalUpsert(deps, proposal)
  const packed = await preparePackUpsert(deps, pack)
  await writeStateDocument(deps, 'packs', packed.document)
  await writeStateDocument(deps, 'proposals', proposals)
  // 2026-11-28 design §5.2: best-effort built++ once the pack is stored; a
  // counter write failure only adds a warning and never changes this result.
  const warnings = packed.warnings.slice()
  await bumpPackUsage(deps, pack.id, 'built', warnings, packed.document.packs.map((row) => row.id))
  const response = { pack, proposal, existed: packed.existed === true }
  if (warnings.length > 0) response.warnings = warnings
  return ok(response)
}

/**
 * POST pack-delete (stow_pack_delete, T13): delete one stored pack plus its
 * proposal, usage row and exported JSON file. Destructive, so it snapshots
 * first ('delete-pack') and refuses to touch anything if packs or proposals are
 * unreadable/shape-invalid BEFORE that snapshot (no half-deleted state, no
 * dangling proposal). The step order is fixed: validate -> snapshot -> write
 * packs -> write proposals -> write packUsage -> remove the exported file.
 * packUsage and the exported file are best-effort (warning only); installed
 * workflow skills are deliberately kept (rollback is the way to undo an apply).
 * @param {object} deps @param {unknown} payload
 * @returns {Promise<{ status: number, json: object }>}
 */
async function runPackDelete(deps, payload) {
  const body = requireBody(payload)
  if (typeof body.packId !== 'string' || body.packId.trim() === '') {
    throw badRequest('packId 必须是非空字符串（要删除的装配清单 id）', { code: 'PACK_ID_INVALID' })
  }
  const packId = body.packId
  const warnings = []

  // 1) packs: it must be readable, valid and contain the target.
  const packsRead = await readStateDocument(deps, 'packs', null)
  if (packsRead.error !== null) throw badRequest('装配清单状态不可用，无法删除：' + packsRead.error, { code: 'PACKS_INVALID' })
  if (packsRead.value === null) throw badRequest('还没有装配清单，无法删除 ' + JSON.stringify(packId), { code: 'PACK_NOT_FOUND' })
  const packsCheck = schemas.packs.validate(packsRead.value)
  if (!packsCheck.ok) {
    throw badRequest('装配清单存储格式不符，无法删除（不覆盖原有存储）：' + packsCheck.errors.join('；'), {
      code: 'PACKS_INVALID',
      errors: packsCheck.errors,
    })
  }
  const target = packsRead.value.packs.find((pack) => pack.id === packId)
  if (target === undefined) throw badRequest('没有找到装配清单 ' + JSON.stringify(packId) + '（可能已删除，请刷新后重试）', { code: 'PACK_NOT_FOUND' })

  // 2) proposals: validated before the snapshot so a dangling proposal can
  // never be left behind by this route.
  const proposalsRead = await readStateDocument(deps, 'proposals', null)
  if (proposalsRead.error !== null) {
    throw badRequest('提案状态不可用，无法删除（避免留下悬挂提案）：' + proposalsRead.error, { code: 'PROPOSALS_INVALID' })
  }
  let proposalsRemoved = false
  let nextProposals = null
  if (proposalsRead.value !== null) {
    const proposalsCheck = schemas.proposals.validate(proposalsRead.value)
    if (!proposalsCheck.ok) {
      throw badRequest('提案数据格式不符，无法删除（不覆盖原有提案）：' + proposalsCheck.errors.join('；'), {
        code: 'PROPOSALS_INVALID',
        errors: proposalsCheck.errors,
      })
    }
    const keptItems = proposalsRead.value.items.filter((item) => item.id !== packId)
    if (keptItems.length !== proposalsRead.value.items.length) {
      proposalsRemoved = true
      nextProposals = { items: keptItems, generatedAt: resolveNow(deps).toISOString() }
    }
  }

  // 3) packUsage: tolerant. An unreadable/invalid document only skips the
  // usage cleanup with a warning; it never blocks the deletion.
  let nextUsage = null
  let usageChanged = false
  const usageRead = await readStateDocument(deps, 'packUsage', null)
  if (usageRead.error !== null) {
    warnings.push('读取装配清单用量记录失败，跳过用量清理：' + usageRead.error)
  } else if (usageRead.value !== null) {
    const usageCheck = schemas.packUsage.validate(usageRead.value)
    if (!usageCheck.ok) {
      warnings.push('装配清单用量记录格式不符，跳过用量清理：' + usageCheck.errors.join('；'))
    } else {
      const keptUsage = usageRead.value.items.filter((item) => item.id !== packId)
      if (keptUsage.length !== usageRead.value.items.length) {
        usageChanged = true
        nextUsage = { items: keptUsage }
      }
    }
  }

  // 4) Snapshot before the first state write; a failure means nothing changed.
  let snapshotId = ''
  try {
    const snapshot = await deps.store.snapshot('delete-pack')
    snapshotId = isPlainObject(snapshot) && typeof snapshot.id === 'string' ? snapshot.id : ''
  } catch (error) {
    throw internalError('创建删除快照失败，未做任何改动：' + describeError(error), 'SNAPSHOT_FAILED')
  }
  if (snapshotId === '') throw internalError('删除快照 id 不可用，未做任何改动', 'SNAPSHOT_INVALID')

  // 5) State writes. packUsage is best-effort; the packs/proposals writes are
  // the deletion itself and a failure there surfaces as 500 with a snapshot.
  const nextPacks = { packs: packsRead.value.packs.filter((pack) => pack.id !== packId) }
  try {
    await writeStateDocument(deps, 'packs', nextPacks)
    if (nextProposals !== null) await writeStateDocument(deps, 'proposals', nextProposals)
  } catch (error) {
    // Same contract as apply: a failure after the snapshot must carry the
    // snapshot id so the caller can roll the half-deleted state back.
    if (error !== null && typeof error === 'object') error.snapshotId = snapshotId
    throw error
  }
  let usageRemoved = false
  if (usageChanged && nextUsage !== null) {
    try {
      await writeStateDocument(deps, 'packUsage', nextUsage)
      usageRemoved = true
    } catch (error) {
      warnings.push('删除装配清单用量记录失败（不影响删除）：' + describeError(error))
    }
  }

  // 6) Exported JSON file: best-effort, the state deletion already happened.
  let exportedFileDeleted = false
  if (typeof deps.home !== 'string' || deps.home.trim() === '') {
    warnings.push('缺少数据根 home，未删除已导出的装配清单 JSON 文件（状态已删除）')
  } else {
    try {
      const removed = await removeExportedPack({ home: deps.home, packId })
      exportedFileDeleted = removed.removed === true
    } catch (error) {
      warnings.push('删除已导出的装配清单 JSON 文件失败（不影响状态删除）：' + describeError(error))
    }
  }

  const response = { deleted: true, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted }
  if (warnings.length > 0) response.warnings = warnings
  return ok(response)
}

/**
 * Read the existing proposals document for the gaps merge.
 *
 * A merge must never clobber proposals it could not read or parse, so an
 * unreadable or shape-invalid document is a 400 PROPOSALS_INVALID instead of
 * being silently replaced by the catalog result.
 * @param {object} deps
 * @returns {Promise<object[]>} existing items ([] when the document is missing)
 */
async function readProposalsForMerge(deps) {
  const read = await readStateDocument(deps, 'proposals', null)
  if (read.error !== null) throw badRequest('现有提案状态不可用，无法合并缺口提案：' + read.error, { code: 'PROPOSALS_INVALID' })
  if (read.value === null) return []
  const check = schemas.proposals.validate(read.value)
  if (!check.ok) {
    throw badRequest('现有提案数据格式不符，无法合并缺口提案（不覆盖原有提案）：' + check.errors.join('；'), {
      code: 'PROPOSALS_INVALID',
      errors: check.errors,
    })
  }
  return read.value.items
}

/**
 * Merge freshly generated catalog gap proposals into the stored proposals.
 *
 * The catalog owns catalog-sourced items: every stored item whose
 * evidence.source === 'catalog' is dropped and replaced by this run's result.
 * Everything else (e.g. a kind='pack' proposal built from the map) is kept.
 * De-duplication is by id with the freshly generated entry winning, so a stale
 * stored row can never shadow the new catalog result. New entries come first;
 * preserved entries keep their relative order.
 * @param {object[]} generated @param {object[]} existing
 * @returns {object[]}
 */
function mergeGapItems(generated, existing) {
  const items = Array.isArray(generated) ? generated.slice() : []
  const seen = new Set(items.map((item) => item.id))
  for (const item of existing) {
    if (!isPlainObject(item) || item.evidence?.source === 'catalog') continue
    if (seen.has(item.id)) continue
    seen.add(item.id)
    items.push(item)
  }
  return items
}

/**
 * POST gaps (stow_gaps): loadCatalog fail-open + matchGaps, then merge.
 *
 * Requires a saved map (D7 appended semantics): 400 NO_MAP, no proposals write.
 * S1-B merge semantics: non-catalog proposals already in the document (a pack
 * built from the map) survive; catalog proposals are replaced by the new run and
 * de-duplicated by id (new entry wins). The merged document is validated before
 * the single write, so a silently dropped pack proposal cannot happen.
 */
async function runGaps(deps) {
  const map = await requireStoredMap(deps)
  const scanRead = await readStateDocument(deps, 'scan', null)
  const warnings = []
  if (scanRead.error !== null) warnings.push('扫描结果不可用：无法排除已安装插件（' + scanRead.error + '）')
  else if (scanRead.value === null) warnings.push('还没有扫描结果：无法排除已安装插件（请先扫描）')
  const catalog = await loadCatalogForDeps(deps)
  const generated = matchGaps({ scan: scanRead.value, map, catalog })
  const items = mergeGapItems(generated, await readProposalsForMerge(deps))
  const proposals = { items, generatedAt: resolveNow(deps).toISOString() }
  const check = schemas.proposals.validate(proposals)
  if (!check.ok) throw internalError('缺口分析结果未通过 schema 校验：' + check.errors.join('；'), 'PROPOSALS_INVALID')
  await writeStateDocument(deps, 'proposals', proposals)
  return ok({ items: proposals.items, error: catalog.error, stale: catalog.stale, generatedAt: proposals.generatedAt, warnings })
}

/** POST preview (stow_preview): pure, apply/preview share one selection resolver. */
async function runPreview(deps, payload) {
  const body = requireBody(payload)
  const proposalsRead = await readStateDocument(deps, 'proposals', null)
  if (proposalsRead.error !== null) {
    throw badRequest('提案状态不可用：' + proposalsRead.error, { code: 'PROPOSALS_INVALID' })
  }
  const scanRead = await readStateDocument(deps, 'scan', null)
  const mapRead = await readStateDocument(deps, 'map', null)
  const result = await preview({
    scan: scanRead.value,
    map: mapRead.value,
    proposals: proposalsRead.value,
    store: deps.store,
    ids: body.ids,
  })
  // 2026-11-28 design §5.2: every pack proposal this preview covered gets
  // previewed++ (best effort; a counter failure only adds a warning).
  const warnings = []
  const previewedPacks = new Set()
  for (const item of Array.isArray(result.items) ? result.items : []) {
    if (isPlainObject(item) && item.kind === 'pack' && typeof item.id === 'string' && item.id !== '') previewedPacks.add(item.id)
  }
  for (const id of previewedPacks) await bumpPackUsage(deps, id, 'previewed', warnings)
  if (warnings.length > 0) result.warnings = warnings
  return ok(result)
}

/**
 * Boolean installSkill opt-in: absent means false; any non-boolean body value is
 * a 400 so a typo ("true" as a string) can never silently change the default.
 * @param {object} body @returns {boolean}
 */
function requireInstallSkill(body) {
  if (body.installSkill === undefined) return false
  if (typeof body.installSkill !== 'boolean') {
    throw badRequest('installSkill 必须是布尔值（true 才安装工作流技能，默认 false 只导出装配清单）', { code: 'INSTALL_SKILL_INVALID' })
  }
  return body.installSkill
}

/**
 * Ask the host to invalidate its skills catalog after this plugin wrote or
 * deleted <$DSH_HOME>/skills/<stow-…>/SKILL.md directly with node:fs (真机缺陷 A:
 * DSH only invalidates on its own fs observations, so stow_scan and a new
 * session's available skills would keep the stale catalog).
 *
 * Never fails the route: an adapter without the method returns null so callers
 * omit the field (older host build), while a throwing or negative call returns
 * false and appends one readable warning when a sink is provided.
 * @param {object} deps @param {string[]} [warnings] mutable warning sink
 * @returns {boolean | null} refreshed flag, or null when the host has no adapter method
 */
function refreshSkillsCatalogAfterWrite(deps, warnings) {
  const host = deps !== null && typeof deps === 'object' ? deps.host : undefined
  if (host === null || typeof host !== 'object' || typeof host.refreshSkillsCatalog !== 'function') return null
  const sink = Array.isArray(warnings) ? warnings : null
  try {
    if (host.refreshSkillsCatalog() === true) return true
    if (sink !== null) sink.push('宿主未能刷新技能缓存（skills.invalidateCache 不可用）；stow_scan 与新会话可能仍显示旧技能列表')
    return false
  } catch (error) {
    if (sink !== null) sink.push('技能缓存刷新失败：' + describeError(error) + '；stow_scan 与新会话可能仍显示旧技能列表')
    return false
  }
}

/** POST apply (stow_apply): apply owns snapshot-before-change; errors carry codes. */
async function runApply(deps, payload) {
  const body = requireBody(payload)
  const installSkill = requireInstallSkill(body)
  const request = { ids: body.ids, store: deps.store, home: deps.home }
  // S2 is opt-in: deps.skillsHome alone must never install anything; only an
  // explicit installSkill=true forwards it to apply (default false).
  if (installSkill) request.skillsHome = deps.skillsHome
  const result = await apply(request)
  // 2026-11-28 design §5.2: applied++ for every pack proposal this call
  // exported (best effort; a counter failure only adds a warning).
  const warnings = Array.isArray(result?.warnings) ? result.warnings : []
  const appliedPacks = new Set()
  for (const id of Array.isArray(result?.applied) ? result.applied : []) {
    if (typeof id === 'string' && id !== '') appliedPacks.add(id)
  }
  for (const id of appliedPacks) await bumpPackUsage(deps, id, 'applied', warnings)
  // A: only a call that really installed a SKILL.md needs the cache refresh; a
  // pack-only apply keeps the old response shape (no skillsRefreshed field).
  const installedSkills = Array.isArray(result?.skills) ? result.skills : []
  if (installedSkills.length > 0) {
    const refreshed = refreshSkillsCatalogAfterWrite(deps, warnings)
    if (refreshed !== null) result.skillsRefreshed = refreshed
  }
  return ok(result)
}

/** POST rollback (stow_rollback): idempotent restore of one apply snapshot. */
async function runRollback(deps, payload) {
  const body = requireBody(payload)
  const result = await rollback({ snapshotId: body.snapshotId, store: deps.store, home: deps.home, skillsHome: deps.skillsHome })
  // A: a rollback may delete (or restore) an installed skill through node:fs, so
  // the host catalog must be invalidated again. Null (older adapter) omits the
  // field; every real host adapter after this fix reports the boolean.
  const refreshed = refreshSkillsCatalogAfterWrite(deps)
  if (refreshed !== null && isPlainObject(result)) result.skillsRefreshed = refreshed
  return ok(result)
}

/**
 * Resolve one stored pack for a pack-aware draft or dispatch. A packId that is
 * not a non-empty string is a request-shape error, a missing/unreadable packs
 * document or an unknown id is 400 with a stable code, so the panel can tell
 * the user what to do instead of silently falling back to the scan draft.
 * @param {object} deps @param {unknown} packId @param {string} [purpose] human label for the error text
 * @returns {Promise<object>}
 */
async function readDraftPack(deps, packId, purpose = '生成派单草稿') {
  if (typeof packId !== 'string' || packId.trim() === '') {
    throw badRequest('packId 必须是非空字符串（装配清单 id）', { code: 'PACK_ID_INVALID' })
  }
  const packsRead = await readStateDocument(deps, 'packs', null)
  if (packsRead.error !== null) {
    throw badRequest('装配清单状态不可用：' + packsRead.error, { code: 'PACKS_INVALID' })
  }
  if (packsRead.value === null) {
    throw badRequest('还没有装配清单，无法按 packId ' + purpose + '（请先生成装配清单）', { code: 'PACK_NOT_FOUND' })
  }
  const check = schemas.packs.validate(packsRead.value)
  if (!check.ok) throw badRequest('装配清单存储格式不符：' + check.errors.join('；'), { code: 'PACKS_INVALID' })
  const pack = packsRead.value.packs.find((candidate) => candidate.id === packId)
  if (pack === undefined) {
    throw badRequest('没有找到装配清单 ' + JSON.stringify(packId) + '（请重新生成后再试）', { code: 'PACK_NOT_FOUND' })
  }
  return pack
}

/**
 * POST draft (stow_draft): scan-based or pack-aware dispatch text; never auto-sends.
 *
 * 2026-11-28 design §5.3: in the 'force' delegate mode the draft must resolve to
 * one stored pack. packId may be omitted (newest pack); with no pack at all the
 * answer is 400 PACK_REQUIRED and the scan draft is no longer generated. In
 * 'off' the old behavior is unchanged.
 */
async function runDraft(deps, payload) {
  const body = requireBody(payload)
  if (body.kind !== 'dispatch') {
    throw badRequest('draft 需要 kind="dispatch"（v1 只支持派单草稿）' + (body.kind === undefined ? '' : '，收到 ' + JSON.stringify(body.kind)))
  }
  const warnings = []
  const delegateMode = await readDelegateMode(deps, warnings)
  // Pack-aware dispatch (soft constraint): with a pack the parent→child payload
  // comes from the stored pack only — the full scan is deliberately not read.
  let packId = body.packId
  if (packId === undefined) {
    if (delegateMode !== 'force') {
      const scanRead = await readStateDocument(deps, 'scan', null)
      const response = { text: buildDraftText(scanRead.value) }
      if (warnings.length > 0) response.warnings = warnings
      return ok(response)
    }
    const latest = await readLatestPack(deps)
    if (latest === null) {
      throw badRequest('「强制」档需要装配清单，但还没有可用的装配清单（请先用 stow_pack_build 生成）', { code: 'PACK_REQUIRED' })
    }
    packId = latest.id
  }
  const pack = await readDraftPack(deps, packId)
  // 2026-11-28 design §5.2: a pack-aware draft gets drafted++ (best effort).
  await bumpPackUsage(deps, pack.id, 'drafted', warnings)
  const response = { text: buildPackDraftText(pack) }
  if (warnings.length > 0) response.warnings = warnings
  return ok(response)
}

/**
 * POST brief (stow_brief, 2026-11-28): read-only execution brief for one stored
 * pack. Never writes state and never returns the full pack; the text is built by
 * lib/brief.js (pure, deterministic, at most 3000 code points).
 *
 * Mode rules mirror the stow_draft force boundary: off (default) requires an
 * explicit packId — 400 PACK_ID_REQUIRED tells the caller to pass one or switch
 * to force; force may omit packId and defaults to the newest pack, and having no
 * pack at all is 400 PACK_REQUIRED.
 * @param {object} deps @param {unknown} payload
 * @returns {Promise<{ status: number, json: object }>}
 */
async function runBrief(deps, payload) {
  const body = requireBody(payload)
  const warnings = []
  const delegateMode = await readDelegateMode(deps, warnings)
  let pack
  if (body.packId !== undefined) {
    pack = await readDraftPack(deps, body.packId, '获取执行简报')
  } else if (delegateMode === 'force') {
    pack = await readLatestPack(deps)
    if (pack === null) {
      throw badRequest('「强制」档需要装配清单，但还没有可用的装配清单（请先用 stow_pack_build 生成）', { code: 'PACK_REQUIRED' })
    }
  } else {
    throw badRequest('「关闭」档（默认）需要显式传 packId 才能获取执行简报；也可以先切换到「强制」档，省略 packId 时自动取最近生成的一份', {
      code: 'PACK_ID_REQUIRED',
    })
  }
  const response = { packId: pack.id, title: pack.title, mode: delegateMode, text: buildPackBrief(pack, delegateMode) }
  if (warnings.length > 0) response.warnings = warnings
  return ok(response)
}

/** Read host.dispatchSupport(); an adapter without it cannot dispatch. @param {object} deps */
function dispatchSupportOf(deps) {
  return typeof deps.host?.dispatchSupport === 'function' ? deps.host.dispatchSupport() : { available: false, reason: '宿主适配器不支持后台派单' }
}

/**
 * One in-process dispatch admission per deps object. The admission marker is
 * set synchronously before the first await, so two concurrent POSTs cannot both
 * pass the persisted-running check (TOCTOU) and duplicate the background agent.
 * @param {object} deps
 * @returns {(() => void) | null} release function, or null when already admitting
 */
const dispatchAdmissions = new WeakMap()
function acquireDispatch(deps) {
  if (deps === null || typeof deps !== 'object') return () => {}
  if (dispatchAdmissions.get(deps) === true) return null
  dispatchAdmissions.set(deps, true)
  return () => {
    dispatchAdmissions.delete(deps)
  }
}

/** Ordered one-click steps; the progress ring uses this count. */
const PIPELINE_STEP_IDS = Object.freeze(['scan', 'gaps', 'pack', 'preview'])

/** Tag of the one snapshot the pipeline takes before its first state write. */
const PIPELINE_SNAPSHOT_TAG = 'before-pipeline'

/** Same id boundary apply/rollback enforce: a snapshot id becomes a path segment. */
const SNAPSHOT_ID = /^[0-9A-Za-z][0-9A-Za-z-]{0,63}$/

/**
 * Warning appended when the derived pack has nothing to apply (S1-B).
 *
 * The pack is still stored and previewed (read-only) so the panel can show the
 * real shape, but the pack step reports warn and this message says how to get
 * content instead of pretending the run produced something.
 */
const EMPTY_PACK_WARNING =
  '地图里没有可派生的工具或技能，装配清单为空，未生成可应用内容；请补阶段 tools/skills 或让能力点 evidence 带 tools/skills'

/** Per-deps in-memory progress for the one-click pipeline (last run only). */
const pipelineProgress = new WeakMap()

/** @returns {object} the idle progress document */
function idlePipelineProgress() {
  return { status: 'idle', percent: 0, step: null, steps: [], startedAt: null, finishedAt: null, error: null }
}

function readPipelineProgress(deps) {
  return pipelineProgress.get(deps) ?? idlePipelineProgress()
}

function writePipelineProgress(deps, patch) {
  const next = { ...readPipelineProgress(deps), ...patch }
  pipelineProgress.set(deps, next)
  return next
}

function markPipelineStep(deps, steps) {
  const last = steps[steps.length - 1] ?? null
  const percent = Math.min(99, Math.round((steps.length / PIPELINE_STEP_IDS.length) * 100))
  writePipelineProgress(deps, { status: 'running', percent, step: last, steps })
}

/** Begin one step: it becomes the reported current work item with its start percentage. */
function beginPipelineStep(deps, steps, id, label) {
  const index = steps.length
  steps.push({ id, label, status: 'running', detail: '' })
  writePipelineProgress(deps, {
    status: 'running',
    percent: Math.round((index / PIPELINE_STEP_IDS.length) * 100),
    step: steps[index],
    steps,
  })
  return index
}

/** Finish one step: replace its status/detail and advance the percentage. */
function finishPipelineStep(deps, steps, index, patch) {
  steps[index] = { ...steps[index], ...patch }
  writePipelineProgress(deps, {
    status: 'running',
    percent: Math.round(((index + 1) / PIPELINE_STEP_IDS.length) * 100),
    step: steps[steps.length - 1],
    steps,
  })
}

/**
 * Take the one pipeline snapshot before the first state write (S1-B).
 *
 * A missing store.snapshot, a throwing snapshot or an unusable id is a 500 and
 * no state has been written yet: a snapshot failure must never be mistaken for
 * a successful run. The id is validated because rollback later uses it as a
 * path segment (the same boundary apply/rollback enforce).
 * @param {object} deps
 * @returns {Promise<string>}
 */
async function snapshotBeforePipeline(deps) {
  const store = deps.store
  if (!isPlainObject(store) || typeof store.snapshot !== 'function') {
    throw internalError('无法创建 pipeline 快照：store 不支持 snapshot，未写入任何状态', 'SNAPSHOT_FAILED')
  }
  let snapshot
  try {
    snapshot = await store.snapshot(PIPELINE_SNAPSHOT_TAG)
  } catch (error) {
    throw internalError('创建 pipeline 快照失败，未写入任何状态：' + describeError(error), 'SNAPSHOT_FAILED')
  }
  const id = isPlainObject(snapshot) ? snapshot.id : undefined
  if (typeof id !== 'string' || !SNAPSHOT_ID.test(id)) {
    throw internalError('pipeline 快照 id 不可用，未写入任何状态：' + JSON.stringify(id), 'SNAPSHOT_INVALID')
  }
  return id
}

/**
 * POST pipeline: the one-click 整理 chain, read-only after its snapshot.
 *
 * 1) snapshot('before-pipeline') — before the first state write, so anything a
 *    later step stores is rollback-able (the response, and a failure's JSON,
 *    carry the snapshotId). A snapshot failure is a 500 with no state written.
 * 2) reuse a schema-valid stored scan (or scan only when unavailable) → gaps
 *    (merged proposals, fail-open warning) → pack (all saved stages; an empty
 *    pack is a warn) → preview. The chain stops at preview:
 *    applying stays an explicit /apply call and no packs/ file is exported.
 * 3) A failure after the snapshot rethrows with error.snapshotId attached; the
 *    route wrapper writes the failed progress (runPipeline owns no state write
 *    for that marker).
 * @param {object} deps
 * @param {unknown} [payload] optional { title?, stageIds?, capabilityIds? }
 * @returns {Promise<{ status: number, json: object }>}
 */
async function runPipeline(deps, payload) {
  const body = requireBody(payload)
  // Read the saved map before the snapshot: with no map this call writes
  // nothing, so snapshotting first would only leave an orphan snapshot.
  const map = await requireStoredMap(deps)
  const allStageIds = Array.isArray(map.stages) ? map.stages.map((stage) => stage.id) : []
  const stageIds = body.stageIds !== undefined ? body.stageIds : allStageIds
  if (body.title !== undefined && typeof body.title !== 'string') {
    throw badRequest('生成装配清单失败：buildPack 需要字符串 title')
  }
  const title = typeof body.title === 'string' && body.title.trim() !== '' ? body.title.trim() : '归置装配清单'
  const packInput = { stageIds, title }
  if (body.capabilityIds !== undefined) packInput.capabilityIds = body.capabilityIds
  // Validate pack arguments against the stored map before snapshotting or
  // running scan/gaps so invalid scope/title fails with 400 and zero writes.
  try {
    buildPack({ map, ...packInput })
  } catch (error) {
    throw badRequest(
      '生成装配清单失败：' + describeError(error),
      Array.isArray(error?.errors) ? { errors: error.errors } : undefined,
    )
  }
  // A manual scan is already a persisted user-confirmed inventory. Reuse it
  // when it still matches the authoritative schema; only a missing, unreadable
  // or invalid scan justifies another potentially expensive host/log scan.
  const storedScan = await readStateDocument(deps, 'scan', null)
  const reusableScan = storedScan.error === null && schemas.scan.validate(storedScan.value).ok ? storedScan.value : null
  const snapshotId = await snapshotBeforePipeline(deps)
  const steps = []
  writePipelineProgress(deps, { ...idlePipelineProgress(), status: 'running', percent: 0, startedAt: resolveNow(deps).toISOString() })
  try {
    const scanIndex = beginPipelineStep(deps, steps, 'scan', '检查扫描结果')
    let scan
    let scanStatus
    let scanDetail
    if (reusableScan !== null) {
      scan = reusableScan
      scanStatus = 'skip'
      scanDetail = '复用已有扫描（' + String(scan.generatedAt) + '）；需更新请先点「重新扫描」'
    } else {
      scan = (await runScan(deps)).json
      scanStatus = 'ok'
      scanDetail = '没有可用的已有扫描，已重新扫描'
    }
    const totals = scan !== null && typeof scan === 'object' && scan.totals !== null && typeof scan.totals === 'object' ? scan.totals : {}
    finishPipelineStep(deps, steps, scanIndex, {
      status: scanStatus,
      detail: scanDetail + '；插件 ' + String(totals.plugins ?? '未知') + ' / 工具 ' + String(totals.tools ?? '未知') + ' / 技能 ' + String(totals.skills ?? '未知'),
    })
    const gapsIndex = beginPipelineStep(deps, steps, 'gaps', '查缺补漏')
    let gaps
    try {
      gaps = (await runGaps(deps)).json
      finishPipelineStep(deps, steps, gapsIndex, { status: gaps.error ? 'warn' : 'ok', detail: String(Array.isArray(gaps.items) ? gaps.items.length : 0) + ' 条提案' + (gaps.error ? '（目录不可达，fail-open）' : '') })
    } catch (error) {
      gaps = { items: [], error: describeError(error), stale: false, warnings: [] }
      finishPipelineStep(deps, steps, gapsIndex, { status: 'warn', detail: '跳过：' + describeError(error) })
    }
    const packIndex = beginPipelineStep(deps, steps, 'pack', '生成装配清单')
    const packResult = (await runPack(deps, packInput)).json
    const pack = packResult.pack
    // S1-B: an empty derived pack has nothing to apply — warn instead of ok.
    const packEmpty = pack.tools.length === 0 && pack.skills.length === 0
    finishPipelineStep(deps, steps, packIndex, {
      status: packEmpty ? 'warn' : 'ok',
      detail: pack.id + '（阶段 ' + String(pack.stageIds.length) + '）' + (packEmpty ? '：装配清单为空' : ''),
    })
    const previewIndex = beginPipelineStep(deps, steps, 'preview', '预览变更')
    const preview = (await runPreview(deps, {})).json
    finishPipelineStep(deps, steps, previewIndex, { status: 'ok', detail: String(Array.isArray(preview.items) ? preview.items.length : 0) + ' 条' })
    const warnings = [
      ...(Array.isArray(gaps.warnings) ? gaps.warnings : []),
      ...(Array.isArray(packResult.warnings) ? packResult.warnings : []),
      ...(packEmpty ? [EMPTY_PACK_WARNING] : []),
    ]
    const response = {
      steps,
      scan: { generatedAt: scan.generatedAt ?? null, totals },
      gaps: { items: Array.isArray(gaps.items) ? gaps.items : [], error: gaps.error ?? null, stale: gaps.stale === true, warnings: Array.isArray(gaps.warnings) ? gaps.warnings : [] },
      pack,
      preview: {
        hash: preview.hash ?? '',
        itemCount: Array.isArray(preview.items) ? preview.items.length : 0,
        items: Array.isArray(preview.items) ? preview.items : [],
      },
      warnings,
      snapshotId,
    }
    writePipelineProgress(deps, { status: 'done', percent: 100, step: steps[steps.length - 1] ?? null, steps, finishedAt: resolveNow(deps).toISOString(), error: null })
    return ok(response)
  } catch (error) {
    // The route wrapper writes the failed progress; the id lets the caller roll
    // back whatever this run stored before it failed.
    if (error !== null && typeof error === 'object') error.snapshotId = snapshotId
    throw error
  }
}

/** GET pipeline status: the in-memory progress of the last one-click run. */
async function runPipelineStatus(deps) {
  return ok(readPipelineProgress(deps))
}

/**
 * POST sources: persist the user-supplied format-1 catalog index URL.
 *
 * The panel ("目录源") is the only writer; an empty string clears the source.
 * Only http(s) URLs are accepted — the catalog loader never reads local files
 * and never executes catalog content.
 * @param {object} deps @param {unknown} payload
 * @returns {Promise<{ status: number, json: object }>}
 */
async function runSources(deps, payload) {
  const body = requireBody(payload)
  if (typeof body.url !== 'string') throw badRequest('目录源需要 url 字段（字符串；清空传空字符串）', { code: 'SOURCE_URL_INVALID' })
  const url = body.url.trim()
  if (url.length > 500) throw badRequest('目录源 URL 过长（最多 500 字符）', { code: 'SOURCE_URL_INVALID' })
  if (url !== '') {
    let parsed = null
    try {
      parsed = new URL(url)
    } catch (error) {
      parsed = null
    }
    if (parsed === null || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
      throw badRequest('目录源必须是 http(s) 链接，例如 https://example.com/catalog.json', { code: 'SOURCE_URL_INVALID' })
    }
  }
  const savedAt = resolveNow(deps).toISOString()
  await writeStateDocument(deps, 'sources', { url, savedAt })
  return ok({ url, savedAt, configured: url !== '' })
}

/** How long one pack dispatch waits for the worker's post-restrict tool-face report. */
const TOOL_FACE_REPORT_POLL_MS = 1000
/** Poll interval while waiting for that report (agent/created may be async). */
const TOOL_FACE_REPORT_POLL_INTERVAL_MS = 20

/**
 * Normalize the host's recorded worker tool-face report for the dispatch
 * response: the actual visible tool names after restrict plus the allow/skip
 * accounting and an optional degradation reason. Null for anything unusable.
 * @param {unknown} value
 * @returns {{ sessionId: string, applied: boolean, allowed: string[], skipped: string[], leaked: string[], visible: string[], reason?: string } | null}
 */
function normalizeToolFaceReport(value) {
  if (!isPlainObject(value)) return null
  const sessionId = typeof value.sessionId === 'string' ? value.sessionId : ''
  if (sessionId === '') return null
  const names = (list) => (Array.isArray(list) ? list.filter((name) => typeof name === 'string' && name !== '') : [])
  const report = {
    sessionId,
    applied: value.applied === true,
    allowed: names(value.allowed),
    skipped: names(value.skipped),
    leaked: names(value.leaked),
    visible: names(value.visible),
  }
  if (typeof value.reason === 'string' && value.reason !== '') report.reason = value.reason
  return report
}

/**
 * Wait (bounded) for the host to hand over the worker's actual tool-face report.
 * The agent/created hook runs asynchronously relative to create(), so one read
 * can legitimately race; a missing report is a diagnostic, never a throw.
 * @param {{ takeWorkerToolFaceReport: (sessionId: string) => unknown }} host
 * @param {string} sessionId
 * @returns {Promise<object | null>}
 */
async function pollWorkerToolFaceReport(host, sessionId) {
  const deadline = Date.now() + TOOL_FACE_REPORT_POLL_MS
  for (;;) {
    const report = normalizeToolFaceReport(host.takeWorkerToolFaceReport(sessionId))
    if (report !== null) return report
    if (Date.now() >= deadline) return null
    await new Promise((resolve) => setTimeout(resolve, TOOL_FACE_REPORT_POLL_INTERVAL_MS))
  }
}

/**
 * POST dispatch: admit one background task.
 *
 * kind='map' keeps the v1 map-decomposition flow (single-flight, Session reuse).
 * kind='pack' (S3, experimental) dispatches a constrained worker for one stored
 * pack: the pack's tools become the tool-face allowlist, recorded before the
 * dedicated Session is created so the agent/created hook can restrict that
 * Agent. A host that ignores the pre-generated id or lacks the restriction
 * capability still dispatches a soft-constraint worker and says why in
 * response.warnings; run_code/own-scope tools are not guaranteed to be hidden.
 *
 * Single-flight: a persisted record still running returns 409. A failed
 * admission is persisted as state=failed so the next click can retry instead of
 * hanging.
 *
 * Cross-kind isolation (真机缺陷 C): Session reuse is same-kind only — a map
 * dispatch never reuses a previous pack worker Session (that Session carries the
 * worker's restricted tool face). A pack dispatch always creates a fresh
 * Session, because its allowlist is keyed by the new Session id.
 *
 * Empty pack (真机缺陷 B): with no tools there is no allowlist to apply, so the
 * dispatch degrades to a soft-constraint worker with toolFaceApplied=false and a
 * readable warning instead of claiming a tool face it never applied.
 *
 * S3 evidence (真机验收): toolFaceApplied only proves the restriction was
 * prepared and attached to the planned Session id. response.toolFace.report is
 * the actual evidence — after the Agent is created the host reports the tool
 * names visible after restrict (polled briefly because agent/created is async).
 * A host that cannot report leaves report=null plus a readable warning; the
 * dispatch itself is never blocked by a missing report.
 * @param {object} deps @param {unknown} payload
 * @returns {Promise<{ status: number, json: object }>}
 */
async function runDispatch(deps, payload) {
  const body = requireBody(payload)
  const isPack = body.kind === DISPATCH_KIND_PACK
  const isSources = body.kind === DISPATCH_KIND_SOURCES
  const isPrune = body.kind === DISPATCH_KIND_PRUNE
  if (!isPack && !isSources && !isPrune && body.kind !== DISPATCH_KIND_MAP) {
    throw badRequest('kind 必填且只能是 "map"、"pack"、"sources" 或 "prune"' + (body.kind === undefined ? '' : '，收到 ' + JSON.stringify(body.kind)))
  }
  // Force still rejects map decomposition. Panel-only gap scouting and pruning
  // are separate admission paths; their install/delete powers are opt-in.
  const settingsWarnings = []
  const delegateMode = await readDelegateMode(deps, settingsWarnings)
  if (delegateMode === 'force' && !isPack && !isSources && !isPrune) {
    throw badRequest('「强制」档下只接受 kind="pack"（按装配清单派发）；要拆解地图请先关闭档位', { code: 'FORCE_REQUIRES_PACK' })
  }
  // 2026-11-28 design §5.7: task is only meaningful for a pack worker. Validate
  // the request shape before admission; an over-long task is truncated by
  // Unicode code points and reported as a warning, never silently shortened.
  if (!isPack && body.task !== undefined) {
    throw badRequest('task 只适用于 kind="pack"（按装配清单派发）；其它 kind 不承载任务文本', { code: 'TASK_ONLY_FOR_PACK' })
  }
  if (!isSources && body.allowInstall !== undefined) {
    throw badRequest('allowInstall 只适用于 kind="sources"（AI 查缺补漏）', { code: 'ALLOW_INSTALL_ONLY_FOR_SOURCES' })
  }
  if (isSources && body.allowInstall !== undefined && typeof body.allowInstall !== 'boolean') {
    throw badRequest('allowInstall 必须是布尔值；只有显式 true 才允许后台 AI 使用宿主现有安装能力', { code: 'ALLOW_INSTALL_INVALID' })
  }
  if (!isPrune && body.allowDelete !== undefined) {
    throw badRequest('allowDelete 只适用于 kind="prune"（AI 一键精简）', { code: 'ALLOW_DELETE_ONLY_FOR_PRUNE' })
  }
  if (isPrune && body.allowDelete !== undefined && typeof body.allowDelete !== 'boolean') {
    throw badRequest('allowDelete 必须是布尔值；只有显式 true 才允许后台 AI 删除', { code: 'ALLOW_DELETE_INVALID' })
  }
  if (isPrune && body.allowDelete !== true) {
    throw badRequest('一键精简需要用户显式勾选「允许 AI 删除（本次）」', { code: 'DELETE_CONSENT_REQUIRED' })
  }
  const allowInstall = isSources && body.allowInstall === true
  let taskText = ''
  let taskTruncated = false
  if (isPack && body.task !== undefined) {
    if (typeof body.task !== 'string') {
      throw badRequest('task 必须是字符串（trim 后为空视为未给任务文本）', { code: 'TASK_INVALID' })
    }
    const points = Array.from(body.task.trim())
    taskTruncated = points.length > DISPATCH_TASK_MAX_CODE_POINTS
    taskText = (taskTruncated ? points.slice(0, DISPATCH_TASK_MAX_CODE_POINTS) : points).join('')
  }
  const releaseAdmission = acquireDispatch(deps)
  if (releaseAdmission === null) throw conflict('后台派单正在提交，请稍后重试')
  try {
    /** S3 pack-dispatch diagnostics surfaced to the caller (soft-constraint fallback). */
    const warnings = settingsWarnings.slice()
    if (taskTruncated) {
      warnings.push('task 超过 ' + DISPATCH_TASK_MAX_CODE_POINTS + ' 个 Unicode 码点上限，已按码点截断（未静默丢弃）')
    }
    // 1) Kind-specific input. A pack dispatch reads only the stored pack (never
    // the scan); a map dispatch still requires a saved scenario selection.
    let promptText = ''
    let allowedTools = []
    let selections = null
    let dispatchedPackId = ''
    if (isPack) {
      // 2026-11-28 design §5.3: 'force' lets packId be omitted (newest pack);
      // 'off' keeps the old required-packId behavior.
      let pack
      if (body.packId !== undefined) {
        pack = await readDraftPack(deps, body.packId, '派发 worker')
      } else if (delegateMode === 'force') {
        pack = await readLatestPack(deps)
        if (pack === null) {
          throw badRequest('「强制」档需要装配清单，但还没有可用的装配清单（请先用 stow_pack_build 生成）', { code: 'PACK_REQUIRED' })
        }
      } else {
        pack = await readDraftPack(deps, body.packId, '派发 worker')
      }
      dispatchedPackId = pack.id
      promptText = buildPackWorkerPrompt(pack, taskText)
      allowedTools = allowedToolsForPack(pack)
      // B: an empty allowlist leaves nothing to prepare; say so instead of
      // letting the response claim toolFaceApplied=true for an empty list.
      if (allowedTools.length === 0) warnings.push('装配清单没有工具，无法准备工具面诊断；本次为软派单')
    } else if (isSources) {
      // Sources research needs no non-empty scenario or map. It only reads the
      // saved context and never writes the sources document itself.
      const selectionsRead = await readStateDocument(deps, 'selections', null)
      const mapRead = await readStateDocument(deps, 'map', null)
      const sourcesRead = await readStateDocument(deps, 'sources', null)
      promptText = buildSourceScoutPrompt({ selections: selectionsRead.value, map: mapRead.value, sources: sourcesRead.value, allowInstall })
    } else if (isPrune) {
      // Pruning starts from persisted facts only; the background agent must
      // re-scan before choosing any target. This route itself never deletes.
      const selectionsRead = await readStateDocument(deps, 'selections', null)
      const mapRead = await readStateDocument(deps, 'map', null)
      const scanRead = await readStateDocument(deps, 'scan', null)
      promptText = buildPrunePrompt({ selections: selectionsRead.value, map: mapRead.value, scan: scanRead.value, allowDelete: true })
    } else {
      const selectionsRead = await readStateDocument(deps, 'selections', null)
      selections = isPlainObject(selectionsRead.value) ? selectionsRead.value : null
      const selected =
        selections !== null && Array.isArray(selections.selected)
          ? selections.selected.filter((id) => typeof id === 'string' && id !== '')
          : []
      const custom = selections !== null && typeof selections.custom === 'string' ? selections.custom.trim() : ''
      if (selected.length === 0 && custom === '') throw badRequest('先在「场景」页选择场景或填写自定义场景，并保存后再派单拆解地图')
      const scanRead = await readStateDocument(deps, 'scan', null)
      promptText = buildMapPrompt({ scan: scanRead.value, selections })
    }
    const support = dispatchSupportOf(deps)
    if (!support.available) throw unavailable(support.reason === undefined ? '当前宿主不支持后台派单' : support.reason)
    const nowMs = resolveNow(deps).getTime()
    const requestId = randomUUID()
    const previousRead = await readStateDocument(deps, 'dispatch', null)
    const previous = isPlainObject(previousRead.value) ? previousRead.value : null
    let previousReadResult = null
    if (
      previous !== null &&
      typeof previous.sessionId === 'string' &&
      previous.sessionId !== '' &&
      typeof deps.host.readDispatchEvents === 'function'
    ) {
      previousReadResult = await deps.host.readDispatchEvents(previous.sessionId)
    }
    if (previousReadResult !== null && previousReadResult !== undefined && previousReadResult.status === 'unreadable') {
      throw conflict('上一单状态暂时读不到，请稍后重试，避免重复派单')
    }
    const previousState = previous === null ? null : deriveDispatchState(previous, previousReadResult, nowMs)
    if (previousState !== null && previousState.state === 'running') throw conflict('已有一个后台拆解在执行中，请等它结束或稍后重试')
    // Pack workers, gap scouting and pruning always need a fresh Session. Only
    // map decomposition may reuse its own previous Session.
    const reuseSession =
      !isPack &&
      !isSources &&
      !isPrune &&
      previous !== null &&
      previous.kind === DISPATCH_KIND_MAP &&
      typeof previous.sessionId === 'string' &&
      previous.sessionId !== '' &&
      previousReadResult !== null &&
      previousReadResult !== undefined &&
      previousReadResult.status === 'events'
    let record = null
    let sessionId = ''
    let plannedSessionId = ''
    let sessionCreated = false
    let toolFacePrepared = false
    let toolFaceApplied = false
    let toolFaceReport = null
    try {
      if (reuseSession) {
        sessionId = previous.sessionId
      } else if (isPack) {
        plannedSessionId = 'session-' + randomUUID()
        // B: an empty allowlist leaves nothing to prepare — skip it entirely so
        // the response cannot claim one (the soft-dispatch warning was queued above).
        if (allowedTools.length > 0) {
          if (typeof deps.host.prepareWorkerToolFace === 'function') {
            try {
              toolFacePrepared = deps.host.prepareWorkerToolFace(plannedSessionId, allowedTools) === true
            } catch (error) {
              warnings.push('工具面诊断准备失败：' + describeError(error) + '；本次仅软约束')
              toolFacePrepared = false
            }
            if (!toolFacePrepared) warnings.push('当前宿主不支持工具面诊断，本次按软约束派发 worker')
          } else {
            warnings.push('当前宿主适配器不支持工具面诊断，本次按软约束派发 worker')
          }
        }
        if (typeof deps.host.createDispatchSession !== 'function') throw new Error('当前宿主不支持创建后台会话')
        sessionId = await deps.host.createDispatchSession({ sessionId: plannedSessionId })
        sessionCreated = true
        if (toolFacePrepared && sessionId === plannedSessionId) {
          toolFaceApplied = true
          // agent/created may fire after create(); wait a bounded moment for the
          // host's report of the tools actually visible after restrict.
          if (typeof deps.host.takeWorkerToolFaceReport === 'function') {
            try {
              toolFaceReport = await pollWorkerToolFaceReport(deps.host, sessionId)
            } catch (error) {
              warnings.push('读取 worker 实际工具面报告失败：' + describeError(error) + '；无法确认实际可见工具')
              toolFaceReport = null
            }
            if (toolFaceReport === null) {
              warnings.push('工具面诊断已准备，但未在 1 秒内取到 worker 实际工具面报告；无法确认 worker 实际可见工具')
            }
          } else {
            warnings.push('宿主适配器不提供 worker 实际工具面报告；toolFace.report 为空，无法确认实际可见工具')
          }
        } else if (toolFacePrepared) {
          if (typeof deps.host.forgetWorkerToolFace === 'function') deps.host.forgetWorkerToolFace(plannedSessionId)
          warnings.push('宿主未采用预生成会话 id，restrict 未调用；本次仅软约束')
        }
      } else {
        if (typeof deps.host.createDispatchSession !== 'function') throw new Error('当前宿主不支持创建后台会话')
        sessionId = await deps.host.createDispatchSession()
      }
      record = createDispatchRecord({ kind: isPack ? DISPATCH_KIND_PACK : isSources ? DISPATCH_KIND_SOURCES : isPrune ? DISPATCH_KIND_PRUNE : DISPATCH_KIND_MAP, sessionId, requestId, startedAt: nowMs })
      if (typeof deps.host.promptDispatchSession !== 'function') throw new Error('当前宿主不支持投递后台任务')
      try {
        await deps.host.promptDispatchSession({ sessionId, requestId, text: promptText })
      } catch (error) {
        if (!reuseSession || error === null || typeof error !== 'object' || error.code !== 'DISPATCH_SESSION_MISSING') throw error
        if (typeof deps.host.createDispatchSession !== 'function') throw error
        sessionId = await deps.host.createDispatchSession()
        record = createDispatchRecord({ kind: DISPATCH_KIND_MAP, sessionId, requestId, startedAt: nowMs })
        await deps.host.promptDispatchSession({ sessionId, requestId, text: promptText })
      }
    } catch (error) {
      // A planned allowlist whose Session never came up would leak into a later
      // Agent with the same id; drop it here.
      if (plannedSessionId !== '' && !sessionCreated && typeof deps.host.forgetWorkerToolFace === 'function') {
        try {
          deps.host.forgetWorkerToolFace(plannedSessionId)
        } catch {
          // The original failure is the useful one.
        }
      }
      const failedKind = isPack ? DISPATCH_KIND_PACK : isSources ? DISPATCH_KIND_SOURCES : isPrune ? DISPATCH_KIND_PRUNE : DISPATCH_KIND_MAP
      const failed =
        record !== null
          ? { ...record, state: 'failed', error: describeError(error) }
          : {
              kind: failedKind,
              sessionId: '',
              requestId,
              startedAt: new Date(nowMs).toISOString(),
              state: 'failed',
              error: describeError(error),
            }
      try {
        await writeStateDocument(deps, 'dispatch', failed)
      } catch {
        // The original failure is the useful one.
      }
      if (error !== null && typeof error === 'object' && isSessionMissingError(error)) {
        throw dispatchFailed('后台会话已失效，已写入失败记录，请重试')
      }
      throw dispatchFailed(describeError(error))
    }
    await writeStateDocument(deps, 'dispatch', record)
    // 2026-11-28 design §5.2: dispatched++ only for a pack dispatch that was
    // actually admitted (the 409/502 paths above throw before this point).
    if (isPack && dispatchedPackId !== '') await bumpPackUsage(deps, dispatchedPackId, 'dispatched', warnings)
    const response = { ok: true, dispatch: describeDispatch(record, { state: 'running' }) }
    if (isPack) {
      response.toolFaceApplied = toolFaceApplied
      response.toolFace = { applied: toolFaceApplied, prepared: toolFacePrepared, requested: allowedTools, report: toolFaceReport }
      response.warnings = warnings.slice()
    } else if (warnings.length > 0) {
      response.warnings = warnings.slice()
    }
    return ok(response)
  } finally {
    releaseAdmission()
  }
}

/**
 * POST settings (2026-11-28 design §5.1): persist the human-chosen delegate
 * mode. The panel/HTTP is the only writer — there is deliberately no agent tool
 * for it (the agent reads the effective mode from stow_status). Body:
 * { delegate: { mode: 'off'|'force' } }; anything else is 400 SETTINGS_INVALID
 * and nothing is written (validation runs before the write).
 */
async function runSettings(deps, payload) {
  const body = requireBody(payload)
  const check = schemas.settings.validate(body)
  if (!check.ok) {
    throw badRequest('派单档位配置不合法：' + check.errors.join('；'), { errors: check.errors, code: 'SETTINGS_INVALID' })
  }
  const settings = { delegate: { mode: body.delegate.mode } }
  await writeStateDocument(deps, 'settings', settings)
  return ok(settings)
}

/** Build the eighteen panel route handlers: {method, path, handler(payload) => {status,json}}. */
export function createRoutes({ deps } = {}) {
  const resolved = isPlainObject(deps) ? deps : {}
  return [
    { method: 'GET', path: ROUTE_PATHS.state, handler: guarded(() => runState(resolved)) },
    { method: 'GET', path: ROUTE_PATHS.packs, handler: guarded(() => runPacks(resolved)) },
    { method: 'POST', path: ROUTE_PATHS.settings, handler: guarded((payload) => runSettings(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.scan, handler: guarded(() => runScan(resolved)) },
    { method: 'POST', path: ROUTE_PATHS.scenarios, handler: guarded((payload) => runScenarios(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.map, handler: guarded((payload) => runMapSave(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.pack, handler: guarded((payload) => runPack(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.packDelete, handler: guarded((payload) => runPackDelete(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.gaps, handler: guarded(() => runGaps(resolved)) },
    { method: 'POST', path: ROUTE_PATHS.preview, handler: guarded((payload) => runPreview(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.apply, handler: guarded((payload) => runApply(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.rollback, handler: guarded((payload) => runRollback(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.draft, handler: guarded((payload) => runDraft(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.brief, handler: guarded((payload) => runBrief(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.dispatch, handler: guarded((payload) => runDispatch(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.sources, handler: guarded((payload) => runSources(resolved, payload)) },
    { method: 'POST', path: ROUTE_PATHS.pipeline, handler: guarded(async (payload) => {
      try {
        return await runPipeline(resolved, payload)
      } catch (error) {
        writePipelineProgress(resolved, { status: 'failed', percent: 100, finishedAt: resolveNow(resolved).toISOString(), error: describeError(error) })
        throw error
      }
    }) },
    { method: 'GET', path: ROUTE_PATHS.pipelineStatus, handler: guarded(() => runPipelineStatus(resolved)) },
  ]
}

/** Thin tool shell: business JSON on success, Error with .status/.payload on failure. */
function toolHandlerFor(spec, route, deps) {
  if (spec.kind === 'status') return async () => readStatus(deps)
  return async (input) => {
    const response = await route.handler(input === undefined ? {} : input)
    if (response.status >= 400) {
      const message = isPlainObject(response.json) && typeof response.json.error === 'string' ? response.json.error : '工具调用失败'
      const error = new Error(message)
      error.name = 'GuizhiToolError'
      error.status = response.status
      error.payload = response.json
      throw error
    }
    return response.json
  }
}

/** Build the twelve contract stow_* tools; every handler is a thin createRoutes shell. */
export function registerTools({ deps } = {}) {
  const resolved = isPlainObject(deps) ? deps : {}
  const byPath = new Map(createRoutes({ deps: resolved }).map((route) => [route.path, route]))
  return TOOL_SPECS.map((spec) => ({
    name: spec.name,
    handler: toolHandlerFor(spec, spec.path === undefined ? undefined : byPath.get(spec.path), resolved),
  }))
}
