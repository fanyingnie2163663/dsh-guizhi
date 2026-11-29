# 归置 P0 验收交接（DSH → Kimi / 下一次会话）

> 日期：2026-11-30 02:35（Asia/Shanghai）
> 工作区：`F:\工作区\dsh-guizhi`，分支 `v1`，HEAD `1848de0`（本地领先 origin/v1 两个提交）
> 状态：P0 修复仍在**未提交工作区**；未 commit、未 push、未发布。DSH 已完成真实宿主验收并恢复现场。

## 0. 一句话结论

P0「一键整理 → 预览 → 应用」状态链已在**真实 DSH 宿主**上验证可用，旧预览不会被误应用；**结论 PARTIAL：核心链路 PASS，pipeline 失败路径与 DevTools 控制台 not-run**。

## 1. 工作区现状（不要清理、不要回退）

tracked（Kimi 的 P0 改动，`git diff --stat` = 7 files, +105/−4）：
- `client.js`、`lib/routes.js`
- `docs/DEMO.md`、`package.json`
- `test/client-sync.test.js`、`test/e2e.test.js`、`test/routes.test.js`

untracked：
- `.agents/`（develop-dsh-guizhi skill）
- `NEXT_SESSION_HANDOFF.md`（上一轮实现交接，保留）
- `p0-context.png`（来源/证明范围未核实，**不得作为验收证据**）
- `scripts/verify.cjs`
- `docs/assets/acceptance-p0-20261130/`（本次 DSH 真机验收截图 6 张）

禁止：`git reset` / `rebase` / `push`；回退 `d7decad` 或 `1848de0`；清理上述未跟踪文件（尤其验收截图）。

## 2. DSH 真机验收（已完成）

**环境：** DSH 0.2.2-rc.5，desktop profile；宿主进程 PID 19524 启动于 2026-11-30 **01:43:38**；Node v24.19.0（shell，仅自动化用）。

**加载证据：** profile `package.json` 依赖 `"@fanyingnie/dsh-guizhi": "link:F:/工作区/dsh-guizhi"`（junction 实测指向工作区）；`client.js` 写入 01:33:33、`lib/routes.js` 01:39:23，**均早于宿主启动 01:43:38** ⇒ 宿主加载的就是当前工作区 P0 代码。行为旁证：预览前「应用」按钮为禁用（旧版恒可用），且一键整理后未点「预览变更」直接应用成功。

**自动化复核（DSH 独立跑）：** `npm run verify` → **627/627 pass**，`git diff --check` 干净。新增测试是行为级：e2e 用 pipeline.items 直接 apply、断言导出内容等于本次 pack、默认不装技能、回滚删除导出；routes 断言 items 与 /preview 同源同形状；client-sync 断言失效时机与失败分支不写回旧预览。

**真机步骤与结果：**
1. 工作流页 →「一键整理」（真机耗时约 50–60s，扫描步占大部分）→ 100% 完成；结果卡「一键整理完成（已到预览，未写入文件）」：扫描 32 插件/69 工具/44 技能、查缺补漏 2 条、生成装配清单 `pack-36772e09`（阶段 5）、预览变更 2 条；**预览完成 2 条（hash 37f84e2ef0b493e1…）**；快照 `20261129T181814011Z-000001`。
2. **未点「预览变更」**，直接点「应用」→「已应用 2 条」；快照 `20261129T182044620Z-000010` 自动填入回滚框；导出 `packs/pack-36772e09.json`（10343 B）与 `packs/pack-23a675ba.json`（6220 B），对应预览里的两份装配清单；**未安装技能/插件**。
3. **旧预览失效：**「预览变更」→「查缺补漏」→「应用」立即变灰不可用；再「一键整理」→ 新预览 2 条 + 快照 `20261129T182408805Z-000018`，应用恢复可用；未出现旧预览被误应用。
4. **回滚：**应用快照回滚 → `restored: true`；重复回滚 → 仍 `true`、无报错（幂等）。

**not-run：** pipeline 失败路径（未安全构造，不伪造）；DevTools 控制台（未打开）。

**截图（`docs/assets/acceptance-p0-20261130/`）：**
- `02-pipeline-done-apply-enabled.png`（一键整理完成、应用可用）
- `03-apply-applied-2-items.png`（应用 2 条）
- `04-rollback-restored-true.png`（回滚）
- `05-rollback-second-idempotent.png`（重复回滚）
- `06-gaps-invalidates-preview-apply-disabled.png`（旧预览失效、应用禁用）
- `07-second-pipeline-after-old-preview.png`（旧预览后再一键整理）
- 原计划的 `01-before-pipeline-apply-disabled.png` 附件对象丢失未保存；06 已覆盖禁用态证据。

**附带发现（不阻塞 P0，建议 Kimi 复核）：**
- 真机一键整理约 50–60s，与 DEMO 中「无宿主近似 240ms」差距大，建议补入真机记录。
- 「查缺补漏」结果卡标题写「2 条安装提案」，列表行却是「装配清单」（pack 提案）；pipeline 步骤详情也写「2 条安装提案」——计数口径疑似复用 `items.length`。
- 扫描后统计 68/42 → 69/44 属新增工具/技能，正常。

## 3. 验收后的现场恢复（DSH 已做）

- 用 pipeline 快照回滚后，当前 `~/.dsh/guizhi` 的 **9 个状态文件 + 2 个导出 JSON 与验收前副本逐字节一致**（map/packs/packUsage/proposals/scan/selections/settings/sources/dispatch + packs/*.json）。
- 技能目录未动（stow-* 仍为 2026-11-28 两份）。
- 验收产生的 3 个快照目录保留作证据：`20261129T181814011Z-000001`（pipeline1）、`20261129T182044620Z-000010`（apply）、`20261129T182408805Z-000018`（pipeline2）。
- 验收前数据副本：`C:\Users\Administrator\AppData\Local\Temp\guizhi-accept-backup-20261130`（仓库外）。
- 误建于仓库根的临时目录已移出：`C:\Users\Administrator\AppData\Local\Temp\misplaced-dsh-guizhi-1-023522`。
- 桌面窗口已切回本会话视图；DSH 未改任何 tracked 文件。

## 4. 剩余工作（按顺序）

1. **决定是否提交 P0。** 如提交，只提交 7 个 tracked 文件相关 diff（截图可选）；不要带 `.agents/`、`NEXT_SESSION_HANDOFF.md`、`p0-context.png`、`scripts/verify.cjs`，除非明确要。建议 message：`fix(p0): pipeline 返回完整预览条目，一键整理后可直接应用并作废旧预览`。提交后跑 `npm run verify` 并 `git show --stat` 复核。
2. **回填 docs/DEMO.md §4：** 写入本次真机记录（环境、加载路径、步骤、耗时、not-run、截图路径）；不要把 PARTIAL 写成 PASS。
3. **复核「查缺补漏」计数口径**（见附带发现 2）。
4. **失败路径验收设计：** 在测试 profile 或先备份数据根的前提下安全构造 pipeline 失败（例如临时不可读 map/packs 或测试 hook），验证「失败后旧预览仍不可应用」。不要在生产 profile 硬造。
5. **P1 backlog（P0 之外）：** currentPack/latestPack 与清单行派发；结果区术语折叠；清单覆盖「更新/另存为」契约决策；preview 分组与安装出口；删除撤销与快照历史；首闭环模板/编辑。次级：剪贴板原文、3000 码点、清单 10 条分页。

## 5. 复现真机验收的最小步骤（下次照做）

1. 确认宿主加载工作区：读 profile `package.json` 的 link 依赖；对比宿主启动时间与 `client.js`/`lib/routes.js` mtime（宿主启动更晚才是新代码）。
2. 打开桌面窗口侧栏「归置」→「工作流」页。**不要用 HTTP 直连**：Web GUI 需要 `dsh web` 打印的带 token URL；从 shell 或 ego 浏览器直连 `127.0.0.1:61333` 会 401/403。
3. 滚到「生成与应用」，点「一键整理」，等结果卡「已到预览」。
4. 不点「预览变更」，点「应用」，核对「已应用 N 条」与快照自动填充。
5. 用 `~/.dsh/guizhi` 文件 mtime/内容核对导出与技能目录；回滚并重复回滚。
6. 旧预览：先「预览变更」→「查缺补漏」→ 确认应用禁用；再一键整理恢复。
7. 备份/状态：优先用插件快照 + apply 的 `packs-backup`；如需文件备份，**写成 .ps1 脚本文件再执行**（避免 bash 双引号吞 `$` 导致 Copy-Item 落到当前目录——本次踩过并已清理）。

## 6. 风险与边界

- 未提交、未发布；发布前真实宿主只覆盖了核心链路，失败路径/控制台仍未覆盖。
- `p0-context.png`、`docs/ui-preview.html` 都不是本次真机验收证据。
- 验收截图可作为证据，但属 untracked；是否提交由用户/Kimi 决定。

## 7. 可直接粘贴的验收回填

```text
环境：DSH 0.2.2-rc.5（desktop profile）；宿主 PID 19524 启动 2026-11-30 01:43:38；Node v24.19.0（shell）
实际加载的代码版本／路径：0.3.1 + 未提交 P0 工作区（HEAD 1848de0）；profile link:F:/工作区/dsh-guizhi（junction）
一键整理后直接应用的步骤与现象：工作流页→一键整理→结果卡「已到预览，未写入文件」，预览完成 2 条（hash 37f84e2e…）、快照 20261129T181814011Z-000001；未点「预览变更」直接点「应用」→「已应用 2 条」
应用的是否为本次预览条目：是；两份装配清单（stow-pack-36772e09 / stow-pack-23a675ba），应用结果 2 条与预览一致
导出文件：C:\Users\Administrator\.dsh\guizhi\packs\pack-36772e09.json（10343 B）、pack-23a675ba.json（6220 B）；回滚后逐字节恢复
默认未安装技能／插件：是；~/.dsh/skills 下 stow-* 仍只有 11-28 两份，mtime 未变；插件/profile 未改
旧预览失效结果：预览变更→查缺补漏后「应用」立即禁用；再一键整理（快照 20261129T182408805Z-000018）后恢复可用；未误用旧预览
失败路径结果：not-run（未安全构造，不伪造）
回滚及重复回滚结果：apply 快照回滚 restored:true；重复回滚仍 true 无报错；pipeline 快照回滚后 9 个状态文件 + 2 个导出与验收前逐字节一致
控制台／警告：面板无错误/警告卡；DevTools 控制台未检查（not-run）
截图：docs/assets/acceptance-p0-20261130/02–07（01 附件对象丢失未保存）
未执行项与遗留问题：pipeline 失败路径 not-run；DevTools 控制台 not-run；验收产生的 3 个快照目录保留作证据
验收结论：PARTIAL（核心 P0 链路 PASS；失败路径/控制台 not-run）
```
