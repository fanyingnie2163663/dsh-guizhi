# 归置（Stow）DSH 真实宿主验收结果（2026-11-30）

> 执行：DSH（agent lead）；交接单：DSH_ACCEPTANCE_HANDOFF_2026-11-30.md
> 结论：**PARTIAL** —— 一键整理/一键应用/回滚、AI 查缺补漏只读派单、一键精简默认禁用与参数校验在真实宿主 PASS；授权安装、实际删除、420/264 窄宽度、主题/键盘/减少动画、pipeline 失败路径 not-run 或受宿主限制。

## 1. 环境与加载证据

- DSH 0.2.2-rc.5，desktop profile（`C:\Users\Administrator\.dsh\profiles\desktop`）。
- 宿主进程 PID 13688（DeepSeek Harness.exe）启动于 2026-11-30 02:53:34；被验收代码最后修改 04:48–04:55，宿主启动早于代码 → 不能直接代表最新代码。
- 采用**插件热重载**而非重启宿主：在「插件」页停用/启用 @fanyingnie/dsh-guizhi。插件操作日志（AppData\Roaming\@deepseek-ai\dsh-desktop\plugin-operations\operations.jsonl）记录：
  - 2026-11-29T21:24:32.946Z 停用（enabled=false，stage=enable，phase=settled，application=applied，changed=true）
  - 2026-11-29T21:24:44.461Z 启用（enabled=true，…application=applied，changed=true）
  - 即 2026-11-30 05:24:32/05:24:44（Asia/Shanghai）完成热重载。
- 加载证据：热重载后 UI 出现本次未提交改动的新控件（快速整理区、允许 AI 删除、一键精简、允许安装核验通过的候选）；服务端路由返回仅存在于最新 lib/routes.js 的参数校验码（DELETE_CONSENT_REQUIRED / ALLOW_DELETE_INVALID / ALLOW_INSTALL_ONLY_FOR_SOURCES / ALLOW_INSTALL_INVALID）⇒ 宿主实际运行的是当前工作区未提交代码（HEAD 1848de0 + 未提交工作区；插件版本 0.3.1，profile 依赖 link:F:/工作区/dsh-guizhi）。
- 自动化复核（验收开始时）：`./.tools/node/node.exe scripts/verify.cjs` → 语法 51 文件，tests 646，pass 646，fail 0，duration ≈1.95s；`git diff --check` 干净。
- 验收前备份：`C:\Users\Administrator\AppData\Local\Temp\guizhi-accept-backup-20261130-0520`（9 个状态文件 + 2 个导出包 + 2 个 SKILL.md，SHA-256 比对用）。

## 2. 结论逐项

### A. 一键整理与一键应用 —— PASS
1. 工作流页顶部「快速整理」存在（截图 01）。
2. 点「一键整理」：真实宿主约 8–14s 完成；扫描步骤为「复用已有扫描（2026-11-29T18:53:50.626Z）」，结果卡「一键整理完成（已到预览，未写入文件）」，预览 2 条（hash 37f84e2ef0b493e1…），自动填入回滚框快照 `20261129T212611024Z-000010`；未写 packs/skills。
3. 默认状态（DOM 实测）：`#gz-quick-install-skill.checked=false`、`#gz-install-skill.checked=false`、`#gz-quick-pipeline-apply.disabled=true`；下方普通「应用」可用（截图 01–03）。
4. 勾选顶部复选框 → 高级区复选框同步 true、一键应用 disabled=false（截图 02 / DOM 同步证据）；再点高级区复选框 → 两处同步 false、一键应用重新 disabled=true。
5. 勾选后重新一键整理：新快照 `20261129T213554684Z-000018`，完成后两处复选框均复位为未勾选、一键应用重新禁用。
6. 勾选后点「一键应用」：结果卡「已应用 2 条」，快照 `20261129T213654005Z-000026` 自动填入回滚框，安装技能 stow-pack-36772e09、stow-pack-23a675ba；导出 packs/pack-36772e09.json、pack-23a675ba.json；技能 frontmatter 含 `disable-model-invocation: true`；快照目录含 packs-backup/、packs-created.json、skills-created.json（existedBefore=true）（截图 04）。
7. 回滚：结果卡「已回滚 / 快照已恢复（restored: true）」；包文件与技能文件恢复；再点一次回滚仍 restored:true、无报错（截图 05–06）。
8. 普通「应用」（未勾选技能）：结果卡「已应用 2 条…本次只导出装配清单，未安装技能」，快照 `20261129T214040979Z-000034`；技能文件哈希未变（截图 07）。
9. 旧预览失效：预览有效（applyDisabled=false）后点「查缺补漏」→ 结果卡变为查缺补漏结果，applyDisabled=true；重新一键整理（快照 `20261129T214212938Z-000041`）后 applyDisabled=false（截图 08–09）。

### B. 「让 AI 查缺补漏」—— 只读链路 PASS；授权安装 not-run
1. 「允许安装核验通过的候选（本次）」默认未勾选（DOM `#gz-source-install-allowed.checked=false`，截图 11）。
2. 未勾选点「让 AI 查缺补漏」：派单成功，后台会话 `session-39fa6959-574b-41ce-aebc-5cf398b475fc`，kind=sources；主面板未自动切换，需显式点「查看后台会话」（截图 12）。
3. 后台 prompt 携带已保存场景/地图摘要；会话实际联网检索（可见「网页搜索 · dsh.so 插件市场…」，并读取 https://cdn.dsh.so/market/top-rank.json 等）——截图 15。
4. 边界：sources.json 哈希验收前后一致（b13c0092…）；dispatch 路由代码不触碰 packUsage；sources 派单不准备工具面/不调用 restrict（仅 pack 分支做工具面准备）。
5. 派单记录：`<数据根>/dispatch.json` 写入 `{kind:'sources', sessionId, requestId, startedAt, state:'running'}`；后台会话结束后 GET /api/guizhi/state 派生 state=done（派单成功 ≠ 研究完成，已按实际派生状态记录）。
6. B.4：后台会话已按 format-1/公开 http(s) JSON、根形状 {format:1, plugins:[...]} 核验候选（其分析过程可见 dsh.so / npm market 索引、排名与 provenance 讨论）；候选仍需人工复制 URL 显式保存，本次未保存。
7. 授权安装（勾选后派单）：**not-run** —— 生产 profile，按交接单要求不在生产 profile 测试授权安装；无测试 profile。

### C. 「一键精简」—— 默认禁用/参数校验 PASS；实际删除 not-run
1. 「允许 AI 删除（本次）」默认未勾选、一键精简 disabled（DOM `#gz-quick-prune-allow-delete.checked=false`、`#gz-quick-prune.disabled=true`，截图 01）。
2. 真实宿主页面内（已认证 dsh-app 页面上下文）直接请求 /api/guizhi/dispatch：
   - {kind:'prune'} → 400 `DELETE_CONSENT_REQUIRED`
   - {kind:'prune',allowDelete:false} → 400 `DELETE_CONSENT_REQUIRED`
   - {kind:'prune',allowDelete:'yes'} → 400 `ALLOW_DELETE_INVALID`
   - {kind:'prune',allowDelete:true,allowInstall:true} → 400 `ALLOW_INSTALL_ONLY_FOR_SOURCES`
   - {kind:'nope'} → 400 kind 校验；{kind:'sources',allowInstall:'yes'} → 400 `ALLOW_INSTALL_INVALID`
3. 实际 prune 派单与删除：**not-run**（生产 profile，不构造删除；未勾选、未点击一键精简）。
4. packUsage/restrict 边界：未执行 prune 派单，无实际删除与 restrict 调用。

### D. 最新视觉、失败路径与控制台 —— PARTIAL
1. 宽面板：最大化 1936×1096 下四屏与本轮新增控件显示正常（截图 14）。420px/264px：宿主窗口最小宽度被限制为 536px（SetWindowPos 264/420 均回落到 536），无法在真实宿主呈现 420/264 → **not-run**（截图 10 为 536px 实际效果，控件换行无横向溢出）。
2. 浅色/深色、页签键盘导航、减少动画设置：**not-run**（未逐项操作，避免扩大改动）。
3. DevTools 控制台：清空后在普通「应用」流程（无技能安装）运行期间无新增 error/warning（截图 13）。注：热重载插件/打开 DevTools 初期控制台曾出现重复 `dsh-app://app/sop/plugins/events net::ERR_FAILED`（疑似插件热重载导致事件流重连），清空后正常流程未复现；控制台曾保留 2 条 Issues 未展开核实。
4. pipeline 失败路径：**not-run**（未安全构造失败，不伪造）。

## 3. 文件与现场恢复

- 验收产生 5 个快照（保留作证据）：`20261129T212611024Z-000010`、`20261129T213554684Z-000018`、`20261129T213654005Z-000026`、`20261129T214040979Z-000034`、`20261129T214212938Z-000041`。
- 验收后按逆序回滚上述 5 个快照，全部返回 `restored:true, skillsRefreshed:true`；随后 13 个文件（9 状态 + 2 包 + 2 SKILL.md）SHA-256 与验收前备份**逐项一致**（0 mismatch）。
- 后台 AI 查缺补漏：派单产生的后台会话保留；sources.json 未变；不接受安装/保存。
- GUI 现场：DevTools 已关闭，宿主窗口恢复为 1296×828 @(585,110)，主面板仍为会话「DSH acceptance handoff file」（截图 16）。
- 仓库：未修改 tracked 文件；新增本文档；本轮验收截图含本机工作区/会话名称，按隐私要求**未入库**，并已从仓库与 git 历史移除。

## 4. 截图（未入库）

本轮验收截图含本机工作区/会话名称，按隐私要求未入库，并已从仓库与 git 历史移除。原截图清单（仅保留描述，文件不随仓库分发）：01 工作流默认/快速整理与精简默认态；02 顶部勾选同步/一键应用启用；03 结果卡与高级区；04 一键应用勾选；05–06 回滚与重复回滚；07 普通应用只导出；08 查缺补漏使旧预览失效；09 失效后重新一键整理；10 宿主最小宽度 536px；11 目录源默认未勾选；12 AI 查缺补漏已派单；13 普通应用期间控制台干净；14 宽面板；15 后台会话真实联网检索；16 现场恢复。

## 5. 遗留问题/建议

1. dispatch.json 文件在 sources 派单结束（GET state 派生 done）后仍保留 `state:"running"`；文件级记录与派生状态不一致，建议由插件在会话结束时回写或注明以 GET state 为准。
2. 宿主窗口最小宽度 536px，交接单要求的 420/264 真机宽度无法执行，建议明确改用可缩放 Web 入口或测试宿主。
3. 「一键应用」禁用时仍使用主按钮蓝色样式（DOM disabled 正确），视觉上易误读为可用，建议禁用态降级样式。
4. 生产 profile 下未验证授权安装/删除；建议准备可丢弃测试 profile 后再覆盖 B.5 与 C 实际删除。
