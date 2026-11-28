/**
 * Execution brief text for one stored pack (`stow_brief`, 2026-11-28).
 *
 * A brief is the readable "how to run this pack" card for the session agent:
 * title/id, the effective delegate mode, stage -> capability rows with their
 * suggested tools/skills, the de-duplicated suggestion lists (max 20 each),
 * execution steps, an acceptance checklist and the closing soft-constraint note.
 *
 * Pure by construction: no I/O, no clock, no host services. The route resolves
 * the pack + the effective delegate mode and only formats here, so the same
 * pack always produces the same text.
 *
 * Contract notes:
 * - Off mode must be explicit; anything other than 'force' renders as off, so a
 *   corrupt settings value can never turn the brief into a force claim.
 * - The total text is capped at 3000 Unicode code points. Over-long output is
 *   truncated BY CODE POINT (never splitting a surrogate pair) and the marker
 *   itself is part of the budget, so the limit is a hard guarantee.
 * - A pack with no rows degrades to stageIds + tools/skills instead of failing.
 *
 * @module @fanyingnie/dsh-guizhi/brief
 */

/** Hard cap on the brief text, in Unicode code points (2026-11-28 spec). */
export const BRIEF_MAX_CODE_POINTS = 3000

/** How many names each suggestion list shows before "…等共 N 个" (spec: 20). */
export const BRIEF_NAME_LIMIT = 20

/** The two delegate-mode sentences the brief must state (design §5.3 boundary). */
const MODE_TEXT = Object.freeze({
  off: '关闭（默认，归置派单入口不强制带清单）',
  force: '强制（只约束归置 /draft 与 /dispatch；原生子代理不受影响）',
})

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read a trimmed single-line string field, or `fallback`. */
function textOr(value, fallback) {
  if (typeof value !== 'string') return fallback
  const text = value.replace(/\s+/g, ' ').trim()
  return text === '' ? fallback : text
}

/** Collapse whitespace and keep non-empty unique string names, in first-seen order. */
function cleanNames(value) {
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

/**
 * Render one suggestion list: at most BRIEF_NAME_LIMIT names, or a marker that
 * preserves the real total ("…等共 N 个") so the reader is never misled.
 */
function suggestionText(names, kindLabel) {
  if (names.length === 0) return '（本装配清单没有' + kindLabel + '）'
  const shown = names.slice(0, BRIEF_NAME_LIMIT).join('、')
  if (names.length <= BRIEF_NAME_LIMIT) return shown
  return shown + '…等共 ' + names.length + ' 个'
}

/** Group pack rows by stage (first-seen order); unusable rows are skipped. */
function groupRows(value) {
  const groups = []
  const byKey = new Map()
  for (const row of Array.isArray(value) ? value : []) {
    if (!isPlainObject(row)) continue
    const stageId = textOr(row.stageId, '')
    const stageTitle = textOr(row.stageTitle, stageId === '' ? '未命名阶段' : stageId)
    const key = stageId === '' ? stageTitle : stageId
    let group = byKey.get(key)
    if (group === undefined) {
      group = { title: stageTitle, rows: [] }
      byKey.set(key, group)
      groups.push(group)
    }
    group.rows.push(row)
  }
  return groups
}

/**
 * Truncate to BRIEF_MAX_CODE_POINTS Unicode code points, appending a visible
 * marker inside the same budget. Short text is returned byte-for-byte unchanged.
 */
function truncateBrief(text) {
  const points = Array.from(text)
  if (points.length <= BRIEF_MAX_CODE_POINTS) return text
  const marker = '\n…（简报超过 ' + BRIEF_MAX_CODE_POINTS + ' 码点上限，已按码点截断）'
  const markerPoints = Array.from(marker)
  const keep = Math.max(0, BRIEF_MAX_CODE_POINTS - markerPoints.length)
  return points.slice(0, keep).join('') + marker
}

/**
 * Build the deterministic execution brief for one stored pack.
 *
 * @param {unknown} pack a schemas.pack-valid stored pack (tolerated if partial)
 * @param {unknown} mode the effective delegate mode ('off' | 'force'; anything
 *   else renders as off so a corrupt settings value cannot claim force)
 * @returns {string} the brief text, at most BRIEF_MAX_CODE_POINTS code points
 */
export function buildPackBrief(pack, mode) {
  const source = isPlainObject(pack) ? pack : {}
  const title = textOr(source.title, '未命名装配清单')
  const id = textOr(source.id, '未知 id')
  const modeKey = mode === 'force' ? 'force' : 'off'
  const tools = cleanNames(source.tools)
  const skills = cleanNames(source.skills)
  const stageIds = cleanNames(source.stageIds)
  const groups = groupRows(source.rows)
  const lines = []
  lines.push('归置执行简报：' + title)
  lines.push('- id：' + id)
  lines.push('- 当前档位：' + MODE_TEXT[modeKey])
  lines.push('')
  lines.push('## 阶段与能力点')
  if (groups.length === 0) {
    // Degrade to the pack-level shape instead of an empty section.
    lines.push('- 本装配清单没有逐能力点明细。阶段：' + (stageIds.length > 0 ? stageIds.join('、') : '（无）'))
    lines.push('- 请按下方建议工具/技能完成清单范围内的任务；缺少明细时不要自行扩大范围。')
  } else {
    for (const group of groups) {
      lines.push('### ' + group.title)
      for (const row of group.rows) {
        const capability = textOr(row.capabilityTitle, textOr(row.capabilityId, '未命名能力点'))
        const status = textOr(row.status, 'unknown')
        const rowTools = cleanNames(row.tools)
        const rowSkills = cleanNames(row.skills)
        lines.push(
          '- ' + capability + '（' + status + '）：工具 ' + (rowTools.length > 0 ? rowTools.join('、') : '无') +
            '；技能 ' + (rowSkills.length > 0 ? rowSkills.join('、') : '无'),
        )
      }
    }
  }
  lines.push('')
  lines.push('## 建议工具')
  lines.push(suggestionText(tools, '工具'))
  lines.push('## 建议技能')
  lines.push(suggestionText(skills, '技能'))
  lines.push('')
  lines.push('## 执行步骤')
  lines.push('1. 按「阶段与能力点」顺序执行；状态为 missing 的能力点先补齐再继续。')
  lines.push('2. 优先使用「建议工具」里的工具完成对应能力点。')
  lines.push('3. 需要方法论时加载「建议技能」里的技能。')
  lines.push('4. 完成后逐项勾选「验收清单」。')
  lines.push('')
  lines.push('## 验收清单')
  if (groups.length > 0) {
    for (const group of groups) lines.push('- [ ] 阶段「' + group.title + '」的能力点已全部处理')
  } else if (stageIds.length > 0) {
    for (const stageId of stageIds) lines.push('- [ ] 阶段 ' + stageId + ' 已处理')
  } else {
    lines.push('- [ ] 按上方阶段与能力点完成清单范围内的任务')
  }
  lines.push('- [ ] 建议工具已按需使用' + (tools.length > 0 ? '：' + tools.slice(0, BRIEF_NAME_LIMIT).join('、') : '（本清单没有工具）'))
  lines.push('- [ ] 建议技能已按需加载' + (skills.length > 0 ? '：' + skills.slice(0, BRIEF_NAME_LIMIT).join('、') : '（本清单没有技能）'))
  lines.push('')
  lines.push('## 软约束')
  lines.push(
    '说明：这是归置根据装配清单生成的执行简报，只是给会话里的 agent 一个软约束；归置不改变工具可见性，清单外工具即使可见也不要使用。归置「强制」档只约束归置自己的 /draft 与 /dispatch 入口，原生子代理与其他插件不受影响。',
  )
  return truncateBrief(lines.join('\n'))
}
