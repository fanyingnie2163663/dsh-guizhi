/**
 * Packs: build, validate and export capability packs (contract D7).
 *
 * A pack is the portable declaration of one workflow assembly:
 *   { version: 1, id, title, createdAt, stageIds: string[],
 *     rows: object[], tools: string[], skills: string[], items: [],
 *     requirements: { appliesAt: 'new-session', ownSession: false } }
 *
 * rows holds one row per capability of the selected stages:
 *   { stageId, stageTitle, capabilityId, capabilityTitle, status,
 *     tools: string[], skills: string[] }
 * Its inner shape stays open in the D7 schema (pack.rows is
 * arrayOf(openObject)), so this module introduces no new schema field.
 *
 * T13 (2026-11-29): buildPack accepts an optional capabilityIds selection.
 * When provided it must be a non-empty array of non-empty strings; only the
 * matching capabilities of the selected stages survive, a stage whose
 * capabilities are all deselected drops out of rows and of the effective
 * stageIds (a stage that declares no capabilities is never dropped: it has
 * nothing to select, so its stage-level tools/skills and id entry stay, which
 * makes an all-selected selection identical to omitting capabilityIds), every
 * requested id must match a capability of the selected stages (unknown ids are
 * reported with the available list), and a selection that keeps no row is an
 * error. Stage-level tools/skills are merged only for a fully selected stage;
 * a partially selected stage contributes evidence names of its selected
 * capabilities only. pack.id keeps the same rule (title + effective stageIds),
 * so an omitted capabilityIds stays byte-compatible with the old behavior.
 *
 * tools / skills are the ordered, de-duplicated union of two sources, per
 * selected stage: first the stage's own declared lists (stage.tools /
 * stage.skills, R-4A), then, for each capability in map order, the names
 * derived from its evidence — tools: evidence.tools (string entries only)
 * then evidence.tool (string); skills: evidence.skills (string entries only)
 * then evidence.skill (string). Global de-duplication keeps first-seen order,
 * and malformed evidence (non-array fields, non-string entries) is ignored
 * rather than rejected, because the evidence shape is data-source specific.
 *
 * items stays empty on purpose in v1: it is host/declaration-owned and this
 * module never invents it.
 *
 * Division of labour:
 * - buildPack is pure: no disk, no host service, no model call. It first
 *   validates its input map through schemas.map.validate (R-4A: a closed
 *   stage may carry optional tools/skills string lists), then validates its
 *   own result through validatePack before returning, so an illegal map or
 *   pack cannot reach the store or the HTTP routes unnoticed.
 * - validatePack *is* schemas.pack.validate, the authoritative D7 checker;
 *   this module does not copy or tighten its shape rules (D9).
 * - exportPack / removeExportedPack are the only functions here that touch the
 *   disk. exportPack validates first, writes <home>/packs/<id>.json atomically
 *   (temp file + rename) and returns the absolute path; removeExportedPack
 *   deletes exactly that file (a missing file reports removed:false). home is
 *   passed in by the caller (data root $DSH_HOME/guizhi, D16); nothing in this
 *   module reads the environment.
 *
 * @module @fanyingnie/dsh-guizhi/packs
 */
import { createHash } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { schemas } from './schemas.js'

/** Sub-directory of the data root that holds exported packs. */
const PACKS_DIR = 'packs'

/** Single-file cap from the global constraints: 1 MB (exclusive). */
const MAX_PACK_FILE_BYTES = 1024 * 1024

/** Fixed requirements default (D7): effective in a new session, no own session. */
const DEFAULT_REQUIREMENTS = Object.freeze({ appliesAt: 'new-session', ownSession: false })

/** Distinguishes the temp files of concurrent writers in this process. */
let tempSequence = 0

/**
 * Validate one pack document against the D7 contract.
 *
 * This is the exact schemas.pack.validate function reference — importing the
 * authoritative checker instead of copying its shape rules (D9). It returns
 * { ok, errors }, is total (never throws) and rejects unknown fields.
 * @type {(value: unknown) => { ok: boolean, errors: string[] }}
 */
export const validatePack = schemas.pack.validate

/**
 * Build the Error exportPack throws for an illegal pack. .errors carries the
 * schema's readable field paths so routes can answer 400 with details.
 * @param {string[]} errors
 * @returns {Error & { errors: string[] }}
 */
function packValidationError(errors) {
  const error = new Error('能力包校验失败：' + errors.join('；'))
  error.name = 'PackValidationError'
  error.errors = errors
  return error
}

/**
 * Build the Error buildPack throws for unusable input (illegal map, missing
 * stage, bad arguments). The message is meant to be shown to the user as-is;
 * when the schema rejected the map, .errors carries its original messages.
 * @param {string} message
 * @param {string[]} [errors]
 * @returns {Error & { errors?: string[] }}
 */
function packBuildError(message, errors) {
  const error = new Error(message)
  error.name = 'PackBuildError'
  if (Array.isArray(errors)) error.errors = errors
  return error
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Describe an unknown error without a stack. @param {unknown} error @returns {string} */
function describeError(error) {
  if (error instanceof Error && error.message !== '') return error.message
  const text = String(error)
  return text === '' ? 'unknown error' : text
}

/**
 * Append names that were not seen before, preserving first-seen order.
 * @param {string[]} target
 * @param {Set<string>} seen
 * @param {Iterable<string>} names
 * @returns {void}
 */
function mergeNames(target, seen, names) {
  for (const name of names) {
    if (seen.has(name)) continue
    seen.add(name)
    target.push(name)
  }
}

/**
 * Read a possibly-malformed name list from open evidence: keep only the string
 * entries of an array, and ignore everything else (non-array, nested arrays,
 * numbers, null, ...). D7 leaves the evidence keys to the data source, so a
 * hand-written or older map may carry anything here.
 * @param {unknown} value
 * @returns {string[]}
 */
function stringNames(value) {
  if (!Array.isArray(value)) return []
  const names = []
  for (const item of value) if (typeof item === 'string') names.push(item)
  return names
}

/**
 * Read one optional single name field from open evidence.
 * @param {unknown} value
 * @returns {string[]} [] unless value is a string
 */
function singleName(value) {
  return typeof value === 'string' ? [value] : []
}

/**
 * Derive one capability's tool/skill names from its evidence.
 *
 * The field order is fixed: tools (array) -> tool (string), then skills
 * (array) -> skill (string). Names are de-duplicated inside the capability and
 * keep their first-seen order; a malformed evidence object yields two empty
 * lists instead of throwing.
 * @param {unknown} evidence
 * @returns {{ tools: string[], skills: string[] }}
 */
function evidenceNames(evidence) {
  const tools = []
  const skills = []
  if (!isPlainObject(evidence)) return { tools, skills }
  mergeNames(tools, new Set(), [...stringNames(evidence.tools), ...singleName(evidence.tool)])
  mergeNames(skills, new Set(), [...stringNames(evidence.skills), ...singleName(evidence.skill)])
  return { tools, skills }
}

/**
 * Assemble a D7 pack from a workflow map plus an ordered stage selection.
 *
 * The input map is validated with schemas.map.validate first; an illegal map
 * (unknown stage field, duplicate stage id, non-string tools entry, ...) throws
 * a PackBuildError whose .errors are the schema's original messages. Stages
 * are then looked up in the validated map.stages by id, in stageIds order, and
 * their declared plus evidence-derived tool/skill names are merged: per stage
 * the explicit lists come first, then each capability's evidence names in
 * capability order and field order (tools before tool, skills before skill),
 * globally de-duplicated with first-seen order preserved.
 *
 * rows receives one entry per capability of every selected stage; a row's
 * tools/skills are the same evidence derivation scoped to that capability and
 * de-duplicated within the row ([] is valid when the evidence carries no
 * names). A stageIds entry that names no stage is an error, never a silent
 * skip. items stays [] in v1; requirements are the fixed D7 default.
 *
 * T13 capabilityIds (optional): a non-empty array of non-empty capability ids.
 * Only capabilities of the already-selected stages whose id is in the array
 * survive; a stage whose capabilities are all deselected is dropped from both
 * rows and the effective stageIds, while a stage that declares no capabilities
 * has no capability to select and is kept (its stage-level tools/skills and id
 * entry stay, so an all-selected selection stays equivalent to omitting
 * capabilityIds); an id that matches no capability of the selected stages
 * throws a PackBuildError listing the available ids; a filter that keeps no
 * row is also an error. Stage-level tools/skills are merged only for a stage
 * whose every capability is selected — a partially selected stage contributes
 * just its selected capabilities' evidence names. Omitting capabilityIds keeps
 * the old full selection and output unchanged.
 *
 * The id is deterministic:
 * 'pack-' + sha256(JSON.stringify({ title, stageIds })).slice(0, 8), where
 * stageIds are the effective (post-filter) stage ids, so the same title +
 * effective stage selection always yields the same file name (preview and
 * rollback can reconcile by id), while createdAt still records the build.
 *
 * @param {{ map?: unknown, stageIds?: unknown, title?: unknown, capabilityIds?: unknown }} [input]
 * @returns {object}
 * @throws {Error & { errors?: string[] }} name is 'PackBuildError' for an
 *   illegal map (with .errors) or unusable stageIds/title/capabilityIds;
 *   'PackValidationError' in the defensive final check
 */
export function buildPack(input) {
  const source = isPlainObject(input) ? input : {}
  const { map, stageIds, title, capabilityIds } = source
  // The map is the single source of stage data: validate it with the
  // authoritative schema first (never merge from an unvalidated shape).
  const mapCheck = schemas.map.validate(map)
  if (!mapCheck.ok) {
    throw packBuildError('buildPack：地图校验失败：' + mapCheck.errors.join('；'), mapCheck.errors)
  }
  if (!Array.isArray(stageIds)) throw packBuildError('buildPack 需要字符串数组 stageIds')
  if (typeof title !== 'string') throw packBuildError('buildPack 需要字符串 title')

  /** The pack owns its copy, so mutating the caller's array cannot drift it. */
  const selected = []
  for (const [index, id] of stageIds.entries()) {
    if (typeof id !== 'string') throw packBuildError('buildPack：stageIds[' + index + '] 必须是字符串')
    selected.push(id)
  }

  // T13: optional capability-level trimming. Absent keeps the full selection
  // (the pre-T13 behavior); when present it must be a non-empty string array so
  // a typo cannot silently build an unexpected or empty pack.
  let requestedCapabilityIds = null
  if (capabilityIds !== undefined) {
    if (!Array.isArray(capabilityIds)) {
      throw packBuildError('buildPack：capabilityIds 必须是字符串数组（省略表示全部能力点）')
    }
    if (capabilityIds.length === 0) {
      throw packBuildError('buildPack：capabilityIds 不能是空数组（省略表示全部能力点）')
    }
    requestedCapabilityIds = new Set()
    for (const [index, id] of capabilityIds.entries()) {
      if (typeof id !== 'string' || id.trim() === '') {
        throw packBuildError('buildPack：capabilityIds[' + index + '] 必须是非空字符串')
      }
      requestedCapabilityIds.add(id)
    }
  }

  // schemas.map rejects duplicate stage ids, so a plain lookup map is enough.
  const stagesById = new Map(map.stages.map((stage) => [stage.id, stage]))

  const chosen = []
  for (const id of selected) {
    const stage = stagesById.get(id)
    if (stage === undefined) {
      const available = [...stagesById.keys()]
      throw packBuildError(
        'buildPack：stageIds 引用的阶段 ' + JSON.stringify(id) + ' 不存在于地图中' +
          '（可用阶段：' + (available.length > 0 ? available.join(', ') : '无') + '）',
      )
    }
    chosen.push(stage)
  }

  const tools = []
  const skills = []
  const seenTools = new Set()
  const seenSkills = new Set()
  const rows = []
  /** Stage ids that survive the capability filter, in selected order; pack.id and pack.stageIds use these (T13). */
  const effectiveStageIds = []
  /** Capability ids actually found among the selected stages (unknown ids are reported below). */
  const foundCapabilityIds = new Set()
  for (const stage of chosen) {
    const selectedCapabilities =
      requestedCapabilityIds === null ? stage.capabilities : stage.capabilities.filter((capability) => requestedCapabilityIds.has(capability.id))
    // T13: a stage with capabilities but none selected drops out of the pack.
    // A stage that declares no capabilities has nothing to select and is kept
    // (its stage-level tools/skills and stage id entry stay), so an all-selected
    // capabilityIds selection is identical to omitting the parameter.
    if (requestedCapabilityIds !== null && stage.capabilities.length > 0 && selectedCapabilities.length === 0) continue
    // R-4A: on a validated stage these are string[] when present. The stage's
    // explicit declaration comes before names derived from its capabilities.
    // T13: they only belong to the pack when the whole stage is selected; a
    // partially selected stage contributes evidence names of the selected
    // capabilities only.
    if (requestedCapabilityIds === null || selectedCapabilities.length === stage.capabilities.length) {
      mergeNames(tools, seenTools, stage.tools ?? [])
      mergeNames(skills, seenSkills, stage.skills ?? [])
    }
    for (const capability of selectedCapabilities) {
      if (requestedCapabilityIds !== null) foundCapabilityIds.add(capability.id)
      const derived = evidenceNames(capability.evidence)
      mergeNames(tools, seenTools, derived.tools)
      mergeNames(skills, seenSkills, derived.skills)
      rows.push({
        stageId: stage.id,
        stageTitle: stage.title,
        capabilityId: capability.id,
        capabilityTitle: capability.title,
        status: capability.status,
        tools: derived.tools,
        skills: derived.skills,
      })
    }
    effectiveStageIds.push(stage.id)
  }
  if (requestedCapabilityIds !== null) {
    const missing = [...requestedCapabilityIds].filter((id) => !foundCapabilityIds.has(id))
    if (missing.length > 0) {
      const available = chosen.flatMap((stage) => stage.capabilities.map((capability) => capability.id))
      throw packBuildError(
        'buildPack：capabilityIds 引用的能力点 ' + JSON.stringify(missing[0]) + ' 不存在于所选阶段中' +
          '（可用能力点：' + (available.length > 0 ? available.join(', ') : '无') + '）',
      )
    }
  }

  const pack = {
    version: 1,
    id: 'pack-' + createHash('sha256').update(JSON.stringify({ title, stageIds: effectiveStageIds })).digest('hex').slice(0, 8),
    title,
    createdAt: new Date().toISOString(),
    stageIds: effectiveStageIds,
    rows,
    tools,
    skills,
    items: [],
    requirements: { appliesAt: DEFAULT_REQUIREMENTS.appliesAt, ownSession: DEFAULT_REQUIREMENTS.ownSession },
  }
  const result = validatePack(pack)
  if (!result.ok) throw packValidationError(result.errors)
  return pack
}

/**
 * Whether a pack declares no tool and no skill names.
 *
 * The /pack flow can use this to flag a selection whose stages and
 * capabilities carry no evidence: such a pack is structurally valid but brings
 * nothing to install. Non-pack input degrades to true instead of throwing, in
 * line with this module's total, fail-open helpers.
 * @param {unknown} pack
 * @returns {boolean}
 */
export function isPackEmpty(pack) {
  const source = isPlainObject(pack) ? pack : {}
  const tools = Array.isArray(source.tools) ? source.tools : []
  const skills = Array.isArray(source.skills) ? source.skills : []
  return tools.length === 0 && skills.length === 0
}

/**
 * Whether a pack id can be used as one file name under <home>/packs.
 *
 * schemas.pack only requires a string id, so the filesystem boundary is a rule
 * of this module: an empty id, "." / "..", or an id containing a path
 * separator/backslash/NUL could otherwise leave the packs directory. Exported
 * so apply() validates a stored pack id with the exact same rule before it
 * builds a target path (one rule, no drift).
 * @param {unknown} id
 * @returns {boolean}
 */
export function isSafePackId(id) {
  return (
    typeof id === 'string' &&
    id !== '' &&
    id !== '.' &&
    id !== '..' &&
    !id.includes('/') &&
    !id.includes('\\') &&
    !id.includes('\0')
  )
}

/**
 * Resolve the pack id to a file name confined to the packs directory.
 * Validation goes through isSafePackId so exportPack and apply() share it.
 * @param {string} id
 * @returns {string}
 */
function packFileName(id) {
  if (!isSafePackId(id)) throw new TypeError('能力包 id 不能作为合法文件名：' + JSON.stringify(id))
  return id + '.json'
}

/**
 * Write bytes atomically: private temp file beside the target, then rename.
 * A failed write removes its own temp file so no partial pack is left behind.
 * @param {string} file
 * @param {string} data
 * @returns {Promise<void>}
 */
async function writeAtomic(file, data) {
  await mkdir(dirname(file), { recursive: true })
  tempSequence += 1
  const temp = file + '.' + process.pid + '.' + tempSequence + '.tmp'
  try {
    await writeFile(temp, data)
    await rename(temp, file)
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {})
    throw error
  }
}

/**
 * Validate a pack and export it to <home>/packs/<id>.json.
 *
 * Validation always comes first: an illegal pack is refused before the target
 * directory is even created. The file is written as pretty JSON with a
 * trailing newline, temp file + rename, and is subject to the same 1 MB
 * single-file cap as the rest of the Guizhi data root. The home directory
 * (and its packs/ sub-directory) is created when missing.
 *
 * @param {{ home?: unknown, pack?: unknown }} [input]
 * @returns {Promise<{ path: string }>} Absolute path of the written file.
 * @throws {TypeError} invalid home, unsafe pack id or unserializable pack
 * @throws {Error & { errors: string[] }} name is 'PackValidationError' for an illegal pack
 */
export async function exportPack(input) {
  const source = isPlainObject(input) ? input : {}
  const { home, pack } = source
  const result = validatePack(pack)
  if (!result.ok) throw packValidationError(result.errors)
  if (typeof home !== 'string' || home.trim() === '') {
    throw new TypeError('exportPack 需要非空 home（数据根 $DSH_HOME/guizhi 由调用方传入）')
  }
  const file = join(resolve(home), PACKS_DIR, packFileName(pack.id))
  let text
  try {
    text = JSON.stringify(pack, null, 2)
  } catch (error) {
    throw new TypeError('无法序列化能力包 ' + JSON.stringify(pack.id) + '：' + describeError(error))
  }
  text += '\n'
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes >= MAX_PACK_FILE_BYTES) {
    throw new Error('能力包 ' + JSON.stringify(pack.id) + ' 超过单文件 1MB 上限：' + bytes + ' 字节')
  }
  await writeAtomic(file, text)
  return { path: file }
}

/**
 * Remove the exported <home>/packs/<packId>.json file of one pack (T13).
 *
 * The route deletes the pack from state first and then best-effort deletes its
 * exported copy, so a missing file is a normal "already gone" result, not an
 * error. Validation is the same boundary exportPack uses: home must be a
 * non-empty string (data root $DSH_HOME/guizhi, D16) and packId must pass
 * isSafePackId, so a hostile id can never leave the packs directory. Nothing
 * else is touched: an installed workflow skill of the pack is kept on purpose
 * (rollback remains the way to undo an apply).
 *
 * @param {{ home?: unknown, packId?: unknown }} [input]
 * @returns {Promise<{ removed: boolean, path: string }>} removed:false when
 *   the file did not exist; path is the absolute target either way
 * @throws {TypeError} invalid home or unsafe packId
 * @throws {Error} any other filesystem failure is rethrown
 */
export async function removeExportedPack(input) {
  const source = isPlainObject(input) ? input : {}
  const { home, packId } = source
  if (typeof home !== 'string' || home.trim() === '') {
    throw new TypeError('removeExportedPack 需要非空 home（数据根 $DSH_HOME/guizhi 由调用方传入）')
  }
  const file = join(resolve(home), PACKS_DIR, packFileName(packId))
  try {
    await rm(file)
    return { removed: true, path: file }
  } catch (error) {
    if (error?.code === 'ENOENT') return { removed: false, path: file }
    throw error
  }
}
