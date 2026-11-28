# 归置 · 装配清单可见性、清单页与「强制」档位（短设计）

- 日期：2026-11-28
- 状态：**已按用户决策更新，进入实现**（多智能体协作 + 装配清单实际派单实验）
- 分支 / 基线：`v1`，HEAD `2272043 chore: release 0.2.0`，工作区干净
- 决策快照：
  1. 档位**只做「关闭 / 强制」**（不做「提示」与「代劳」）；
  2. 装配清单**单独一页**（第四屏「清单」），不塞进整理页；
  3. 计量口径 **A**：使用次数 + 规模，**不显示 token 节省**；
  4. 实现方式：**多智能体协作**，并用装配清单实际派单做实验（吃自己的狗粮）。

## 1. 意图与为什么

装配清单目前是**隐形资产**：面板没有它的位置，用户不知道有什么清单、用过几次；agent 也不会主动拿它派单。两个改动解决「看得见 + 用得着」：

- **任务 1（档位：关闭 / 强制）**：让用户显式选择是否让归置把清单带进派单流程。默认关闭；开启即「强制」——**只在归置自己的派单入口强制**（见 §5.3 边界）。
- **任务 2（清单页）**：新增第四屏「清单」，列出清单、使用次数与规模，并把档位控件放在这一页。

## 2. 目标 / 非目标 / 反目标

**目标**
- 清单可发现：清单页列出最近清单（标题 / id / 阶段数 / 工具数 / 技能数 / 体积 / 使用次数 / 最近使用）。
- 使用可计量：只统计归置内触达（生成 / 预览 / 应用 / 草稿 / 派发），未知不写 0。
- 授权可控：默认关闭；「强制」档下归置的草稿与派发入口必须携带清单。
- 不破坏现有 492 测试与既有产品口径。

**非目标**
- token 节省估算；档位「提示」「代劳」；宿主级强制（原生 subagent 注入 / 工具面硬限制）。
- 团队任务板集成、读会话内容推断清单使用、多用户/云端。

**反目标**
- 把未知显示成 0；把理论值写成事实；悄悄改 README/测试锁定的「不承诺节省 token」口径；把「归置内强制」说成「全局强制」。

## 3. 约束

- 宿主 UI 只有 `sidebar.panellist` + `main` 两个插件槽位（[docs/host-notes.md](../host-notes.md) §5）；团队任务板无插件扩展点。
- 工具描述注册后不可热改：档位只能影响工具**输出与默认参数**，不能改模型看到的描述文本。
- `agent.ctx.tools.restrict` 真机实测未缩减可见工具（67/67）；**任何档位最高只到软约束**。
- 无 token 计量：`sessionQuery` 的 `tool/call` 只有 `{tool, at, sessionId}`；不读会话正文（隐私承诺）。
- 文案守卫：`test/client-sync.test.js` 的 `PROMISE_PATTERNS` + `NEGATION` 禁止正向「省 token / 节省 token / token 收益 / 只用 N 个工具」等措辞；否定式限制句允许。
- 存储：1 MB/文件、原子写、闭合 schema；`store.restore` 只覆盖快照 `meta.files` 列出的文件，**快照之后新建的状态文件不会被删除**（新文档对旧快照安全）。
- 既有约定：写操作先预览/快照、可回滚；不安装插件、不改 profile/预设；插件不调模型 API。

## 4. 方案与取舍

| 决策 | 选定 | 被否 / 原因 |
|---|---|---|
| 展示位置 | **新增第四屏「清单」** | 整理页内嵌（用户要求单独一页）；团队任务板（无扩展点） |
| 计量口径 | **A：使用次数 + 规模** | B：理论 token 差值（需改口径/测试，且 restrict 未生效时是假收益）；C：占位（信息量低） |
| 档位 | **关闭 / 强制（归置内）** | 「提示」效果太弱（用户否决）；「代劳」需独立设计写盘/清理；「全局强制」依赖宿主 |
| 计数来源 | **只看归置内触达** | 读会话正文推断原生使用（违反隐私承诺、不稳定） |

## 5. 设计

### 5.1 状态文档

**新增 `settings.json`**（state 名 `settings`）

```json
{ "delegate": { "mode": "off" } }
```

- `mode` 仅 `off` | `force`；默认 `off`。
- 读取容错：缺失 → off；JSON 坏 / 形状不符 → off + warning（不抛错）。
- 写入只接受合法值（400 `SETTINGS_INVALID`）；**只允许人从面板/HTTP 改**，不提供 agent 写工具（agent 只能从 `stow_status` 读到当前档位）。

**新增 `packUsage.json`**（state 名 `packUsage`）

```json
{ "items": [ { "id": "pack-36772e09", "built": 1, "previewed": 2, "applied": 0, "drafted": 1, "dispatched": 0, "lastUsedAt": "2026-11-28T11:13:20.514Z" } ] }
```

- 按 pack id upsert；计数非负整数；`lastUsedAt` 可空；上限 100 条（按 lastUsedAt 淘汰，追加 warning，不静默）。
- 不并入 `packs.json`：pack schema 是闭合契约，加字段会影响导出/回滚产物。
- 两个新文档加入 `STATE_NAMES` 后自动进入快照；旧快照不含它们 → restore 不删除、不回退（需测试锁定）。

### 5.2 计数点（服务端旁路）

| 事件 | 计数 | 位置 |
|---|---|---|
| `/pack` 生成/upsert（含 pipeline） | `built++` | `runPack` |
| `/preview` 涉及该 pack 提案 | `previewed++` | `runPreview` |
| `/apply` 应用该 pack 提案 | `applied++` | `runApply` |
| `/draft` 按 pack 生成草稿 | `drafted++` | `runDraft` |
| `/dispatch kind='pack'` 成功准入 | `dispatched++` | `runDispatch`（只算 200；409/502 不算） |

- 使用次数（UI 口径）= `applied + drafted + dispatched`；五项明细放 tooltip。
- 计数写失败只追加 warning，不影响主流程返回。
- 读-改-写 + 原子写；单用户面板不加锁（3s 轮询只读）。

### 5.3 档位语义（关闭 / 强制）

| 出口 | `off`（默认） | `force`（归置内强制） |
|---|---|---|
| `stow_status` | 不加新字段 | 增加 `delegateMode='force'`、`latestPack`、`nextAction`（要求按清单派发；`nextAction` 提示可用 `stow_brief` 查看执行简报） |
| `/draft` | 现状：无 packId = 扫描草稿 | **必须解析到一份清单**：`packId` 可省略（取最近生成），解析不到 → 400 `PACK_REQUIRED`；不再提供扫描草稿 |
| `/dispatch` | 现状：map / pack 均可 | **只接受 kind='pack'**；kind='map' → 400 `FORCE_REQUIRES_PACK`；packId 可省略取最近，解析不到 → 400 |
| `stow_brief` | 必须显式 `packId`（缺失 → 400 `PACK_ID_REQUIRED`） | 可省略 `packId`，取最近生成的一份（无清单 → 400 `PACK_REQUIRED`）；只读通道（两种档位都可用），不受强制内容影响 |
| 面板 | 清单页照常展示；档位显示「关闭」 | 清单页高亮「强制」；派发动作只提供「按清单派发」；结果卡带当前档位说明 |
| 工具描述 | 不改（静态注册） | 不改；错误信息与 status 文案承担提示职责 |
| 原生 subagent / 其他插件 | 不受影响 | **不受影响**；「强制」只约束归置自己的草稿与派发入口 |

- 「最近一份」= `packs` 状态中 `createdAt` 最新的一项。
- 档位切换即时生效于输出与默认参数（每次调用读 settings），不需要重启；描述文本不受影响。

#### 5.3.1 `stow_brief` 执行简报（T8，2026-11-28 追加）

- `stow_brief` = **只读执行简报通道**（第 11 个业务工具；宿主探针 `stow_probe` 为当前第 13 个 `stow_*`）：读取已保存的 `packs` 与当前档位，输出确定性文本（标题 / id、当前档位、阶段与能力点、建议工具 / 技能各 ≤20 个、执行步骤、验收清单、末尾软约束），总长 **≤3000 Unicode 码点**（超出按码点截断并标记）。面板清单行「复制执行简报」调同一 `POST /brief`。
- **档位语义**：**off（默认）必须显式 `packId`**，缺失 400 `PACK_ID_REQUIRED`；**force 可省略 `packId`**，取最近生成的一份，无清单 400 `PACK_REQUIRED`；`packId` 非法 / 不存在 400。
- **只读**：不写状态、不派发、不改变工具可见性；`stow_status` 的 force `nextAction` 提示可用 `stow_brief` 查看执行简报。
- **和「强制」的关系**：档位只约束 `/draft` 与 `/dispatch` 的准入；`stow_brief` 是常驻只读通道（两种档位都可用），不在强制范围内。

#### 5.3.2 生成范围分项（`stow_pack_build.capabilityIds`，T13，2026-11-29 追加）

- `stow_pack_build`（`POST /pack`）新增可选 `capabilityIds: string[]`：对所选阶段做**分项裁剪**——只保留命中的能力点；**未选中的阶段从 `stageIds` 丢弃**；部分选择时清单**不含未选阶段的阶段级工具 / 技能**（只含能力点 evidence 派生）；清单 id 仍由标题 + **有效 `stageIds`** 决定。
- 未知能力点 id，或过滤后没有任何分项 → 400；地图本身不修改（只影响本次 pack 的 `stageIds` / `rows`）。
- 面板：工作流操作区 `details`「生成范围：已选 X / N 个能力点」按阶段 / 能力点勾选，默认全选（排除表），支持全选 / 全不选 / 本阶段全选 / 本阶段全不选；一个都不选时前端报「至少选择一个能力点」；提交 `{ stageIds, capabilityIds, title }`；结果卡显示「本次分项 N 个 · 阶段 M 个」。

#### 5.3.3 删除装配清单（`stow_pack_delete`，T13 追加）

- 第 12 个业务工具（宿主探针 `stow_probe` 为第 13 个 `stow_*`）；`POST /api/guizhi/pack-delete` body `{ packId }`，破坏性但可回滚。
- 固定顺序：**校验 → 快照（tag=`delete-pack`）→ 写 `packs`（移除清单）→ 写 `proposals`（移除同 id 提案）→ 写 `packUsage`（移除同 id 用量）→ 删除导出 `<home>/packs/<packId>.json`**。校验全部通过前不写任何状态；用量与导出文件删除是 best-effort（失败只追加 warning，状态删除仍生效）。
- **已安装的 `$DSH_HOME/skills/stow-<id>/SKILL.md` 故意保留**（需要时用快照 / apply 回滚）；删除前快照可恢复删除前的状态文档（packs / proposals / packUsage），但**不备份导出文件**，已删的 `packs/<id>.json` 需重新 apply 生成。
- 响应 `{ deleted, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted, warnings? }`；错误码：`PACK_ID_INVALID`（缺 / 非法 packId）、`PACKS_INVALID`（packs 不可读 / 形状不符）、`PACK_NOT_FOUND`（未知清单）、`PROPOSALS_INVALID`（提案不可读 / 形状不符，避免悬挂提案）。

### 5.4 第四屏「清单」

- 页签：**整理 / 场景 / 工作流 / 清单**（沿用面板现有三屏的实际标题；同一面板，`PANEL_ORDER` 不变）。
- 顶部：档位分段控件「派单模式：关闭 / 强制」+ 一句边界说明（只对归置派单入口生效；原生子代理不受影响）+ 保存状态。
- 列表（按 createdAt 倒序，最多 10 条）：标题 + id + 阶段数 / 工具数 / 技能数 + JSON 体积（字节）+ 使用次数（tooltip 明细：生成/预览/应用/草稿/派发）+ 最近使用时间；空清单标「空清单」徽标；每行有「复制执行简报」「查看分项」（`POST /brief` 行内展开、只读、>3000 码点标记截断）与「删除」（二次确认后 `POST /pack-delete`，先建快照 tag=`delete-pack`，保留已装 SKILL.md）。
- 空态：「去工作流页生成装配清单」。
- 底部口径注：「不统计 token 节省：工具可见量不变，归置不承诺节省 token。」（含否定词，符合文案守卫）。

### 5.5 接口

- `GET /api/guizhi/state` 增加 `settings` 与 `packs` 摘要视图 `{ items: [{ id, title, stageIds, stages, tools, skills, bytes, createdAt, usage }] }`（不返回完整 pack）。
- 新增 `POST /api/guizhi/settings`：body `{ delegate: { mode: 'off'|'force' } }`；非法 → 400 `SETTINGS_INVALID`；沿用 loopback 围栏；返回归一化 settings。
- 新增 `POST /api/guizhi/brief`（T8）：body `{ packId? }`；响应 `{ packId, title, mode, text, warnings? }`；off 档缺 `packId` → 400 `PACK_ID_REQUIRED`，force 档省略取最近、无清单 → 400 `PACK_REQUIRED`，`packId` 非法 / 不存在 → 400；`text` 由 `lib/brief.js` 生成，≤3000 Unicode 码点。**路由总数 17 条（2 GET + 15 POST）。**
- 新增 `POST /api/guizhi/pack-delete`（T13）：body `{ packId }`；响应 `{ deleted, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted, warnings? }`；顺序与错误码见 §5.3.3；先建快照 tag=`delete-pack`，已装 SKILL.md 保留。
- `stow_status`：force 时增加 `delegateMode/latestPack/nextAction`；off 时保持旧形状（新增字段可选，向后兼容）。
- `TOOL_SPECS`：**12 个业务工具**（T8 新增第 11 个 `stow_brief`；T13 新增第 12 个 `stow_pack_delete`；另有宿主探针 `stow_probe` 为第 13 个 `stow_*`）。`stow_pack_build` 新增可选 `capabilityIds`；`stow_draft.packId`、`stow_dispatch.packId`、`stow_brief.packId` 为可选并注明缺省语义（`stow_brief` 的 off 档强制要求在 handler 内完成）；`stow_pack_delete.packId` 必填；force 的入口校验同样在 handler 内完成。

### 5.6 失败与一致性

- settings 写失败 → 500 + 可读错误（原子写，无半成品）。
- usage 写失败 → 主流程照常 200，响应 warnings 追加一条。
- 回滚：apply 快照包含 settings/packUsage，回滚会一并恢复计数（有意为之，README 注明）；旧快照不含新文件，restore 保持现状。

### 5.7 派单任务文本（`stow_dispatch.task`，本轮追加）

- `stow_dispatch` 增加可选 `task: string`：仅 `kind='pack'` 时允许；`kind='map'` 携带 → 400 `TASK_ONLY_FOR_PACK`；非字符串 → 400；trim 后空视为未给。
- 长度上限 2000 Unicode 码点，超长按码点截断并追加 warning（不静默）。
- `buildPackWorkerPrompt(pack, task)` 在「## 装配清单」之前插入「## 具体任务」段；未给 task 时 worker prompt 与现状逐字节一致（旧测试不得回归）。
- 本轮只服务 agent 侧实验；面板输入控件不做（记 v-next）。

## 6. 测试计划

- `test/schemas.test.js`：settings / packUsage 闭合校验、默认归一化、非法 mode。
- `test/store.test.js`：新 state 名；snapshot 含新文档；restore 幂等；旧快照不含新文件时不删除当前文件。
- `test/routes.test.js`：state 含 settings/packs 摘要；POST settings 合法/非法/围栏；五个计数点 +1；计数写失败只 warning；status 两档形状；force 下 draft/dispatch 的 400 分支与「缺省取最近」。
- `test/client-sync.test.js`：第四屏与档位控件文案、区块标题、口径注；`assertNoPromiseClaims` 覆盖新增文案；不得出现被禁正向措辞。
- `test/e2e.test.js`：pipeline → preview → apply 后计数增长；force 下 draft/dispatch 缺省 packId 生效；off 下旧行为不变。
- 全量 `node --test test/*.test.js` 保持全绿（T3 后 555/555 → T7 后 560/560 → T10 后 592/592 → **T15 后 618/618**）。

- 新增 `stow_dispatch.task` 参数测试：kind=map 携带 task → 400 `TASK_ONLY_FOR_PACK`；超长截断 + warning；给了 task 时 worker prompt 含「具体任务」段，未给时与旧输出一致。
- 新增 `stow_brief` 测试（T10）：off 缺 `packId` → 400 `PACK_ID_REQUIRED`；force 省略取最近；无清单 → 400 `PACK_REQUIRED`；`packId` 非法 / 不存在 400；文本 ≤3000 码点（按码点截断、不劈代理对）；只读（不写 state）；`stow_status` force 的 `nextAction` 提到 `stow_brief`；client-sync 锁 11 工具与第 10 / 第 11 个说法。
- 新增分项与删除测试（T15，2026-11-29）：`capabilityIds` 裁剪（未选阶段丢弃、部分选择不含阶段级工具 / 技能、不明 id / 空分项 400、id 用有效 stageIds）；`pack-delete` 顺序与错误码（`PACK_ID_INVALID` / `PACKS_INVALID` / `PACK_NOT_FOUND` / `PROPOSALS_INVALID`）、快照 tag=`delete-pack`、已装 SKILL.md 保留、用量 / 导出失败只 warning；client-sync 锁 12 工具（第 10 / 11 / 12 个）与生成范围 / 查看分项 / 删除二次确认文案；全量 618/618。

## 7. 文档与验收

- README：清单页、档位（关闭/强制，边界）、计数口径（只统计归置内触达；不统计 token 节省）。
- DEMO：手动验收步骤（生成 → 清单页计数；切强制 → draft/dispatch 缺省 packId；关档 → 旧行为）。
- 真机项（面板渲染、档位控件）按惯例标 not-run，重启/新会话后由用户验证，不写成 pass。

## 8. 风险与开放项

- **强制只覆盖归置入口**：原生 subagent 不受影响；UI/README 必须写明，否则是过度承诺。
- **计数只覆盖归置内触达**：原生 subagent/技能调用不可见；「使用 0」不等于「没用过」。
- **回滚会恢复计数**：若你更希望「计数是遥测、不随回滚」，需把 packUsage 从快照排除（二选一，本版按恢复处理）。
- **档位默认 off**：用户可能看不到变化；空态与文案要解释「关闭 = 不参与派发，不影响清单生成与展示」。
- **工具描述不可热改**：force 的提示只能走 status/错误信息/面板；真正的全局强制要等宿主钩子（v-next）。
- **体积指标含义**：JSON 字节只是清单文件大小，不是上下文成本；文案不得暗示成本收益。

## 9. 实现拆分（多智能体 + 狗粮实验）

| 任务 | 范围 | 写域 | 依赖 |
|---|---|---|---|
| T1 服务端契约 | schemas / store / packUsage / routes（settings、state、计数、档位、tool 参数） | `lib/` | 无 |
| T2 客户端第四屏 | 清单页 + 档位控件 + 文案守卫 | `client.js` | T1 契约（文档即契约） |
| T3 测试 | 按 §6 补测试并修红 | `test/` | T1, T2 |
| T4 文档 | README / DEMO 口径与验收步骤 | `README.md`、`docs/DEMO.md` | T1, T2 |
| T8 服务端 `stow_brief` | `lib/brief.js` + `POST /brief` 路由 + 第 11 个工具 + status `nextAction` | `lib/` | T1–T7 |
| T9 客户端 | 清单行「复制执行简报」+ 技能安装降级为「高级（可选）」折叠区 | `client.js` | T8 |
| T10 测试 | `stow_brief` / 16 路由 / 11 工具 / 客户端新文案，全量回绿 | `test/` | T8, T9 |
| T11 文档 | README / DEMO / 本设计文档同步 brief、路由 16、11 工具、592 与技能降级 | `README.md`、`docs/DEMO.md`、本文件 | T8–T10 |
| T13 服务端分项与删除 | `capabilityIds` 分项裁剪 + `lib/packdelete` / `POST /pack-delete` + 第 12 个工具 | `lib/` | T8–T12 |
| T14 客户端 | 工作流页「生成范围」勾选 + 结果卡分项数 + 清单行「查看分项」「删除」二次确认 | `client.js` | T13 |
| T15 测试 | 分项 / 删除 / 14 工具 / 17 路由与客户端新文案，全量回绿 | `test/` | T13, T14 |
| T16 文档 | README / DEMO / 本设计文档同步分项、删除、17 路由、12 工具、618 | `README.md`、`docs/DEMO.md`、本文件 | T13–T15 |

**狗粮实验**：用 `stow_pack_build` 从现有地图生成任务专用清单（阶段：规划/工程/交付）→ `stow_draft` 生成父→子派单载荷 → 作为 worker brief 的一部分实际派单；记录清单工具/技能是否覆盖真实需要、载荷是否可执行、`stow_dispatch` 无任务参数的限制。

**实现状态（2026-11-29）**：T1/T2 完成 → T3 全绿 555/555（新增 63 用例）→ T5/T6 修复 → T7 全绿 **560/560** → T4 文档同步 → T8 服务端 `stow_brief` + `POST /brief`（路由 16 条 / 业务工具 11 个）→ T9 客户端「复制执行简报」与技能安装降级 → T10 全绿 **592/592** → T11 文档同步 → T13 服务端分项裁剪 + `stow_pack_delete` + `POST /pack-delete`（路由 17 条 / 业务工具 12 个）→ T14 客户端「生成范围」「查看分项」「删除」二次确认 → T15 全绿 **618/618** → T16 文档同步。所有改动已于 2026-11-29 随 **v0.3.0** 发布（`v1` 合并到 `main`，tag `v0.3.0`）；发布前审查修复后 620/620 绿，**0.3.1** 补齐审查遗留项后全量 **624/624** 绿。

## 10. 狗粮实验记录（进行中）

- **2026-11-28 准备**：从现有地图的阶段 `plan/build/ship` 生成任务专用清单 `pack-23a675ba`「归置清单页与派单档位开发」（不覆盖现有地图，只新增 pack 与提案）。
- **载荷**：`stow_draft({ kind: 'dispatch', packId: 'pack-23a675ba' })` 生成 2817 字符的父→子软载荷，已作为两个 worker（T1 服务端 / T2 客户端）brief 的参考。
- **观察 1（已确认）**：该清单建议工具 20 个，全部是平台/协作/评审/浏览器类工具（`team_task_*`、`ops_*`、`review_*`、`ego_*`），**不含 write/edit 等文件写入工具**。按「只使用清单工具」严格执行无法完成代码实现 → 本轮只作参考、不作硬约束。含义：地图能力点的 evidence 需要补「文件写入」能力，否则清单对实现类任务覆盖不足。
- **观察 2（待验证）**：`stow_dispatch({ kind: 'pack' })` 没有任务文本参数，worker 只能「按清单阶段执行」，无法承载具体开发任务；本轮没有用它派代码任务，只记录为产品缺口（派单载荷缺任务输入）。
- **2026-11-28 回填（T1/T2 实现 worker）**：
  - 清单作参考**有效**：两个 worker 都实际用了 `team_task_*`（认领/完成）、`ops_bash`（node --check / node --test）、`ops_glob/ops_grep/ops_read_files`（读设计与定位）；T2 还按建议技能走了 verification-before-completion 的取证路径；载荷「软约束、不改变工具可见性」的口径准确。
  - 缺口确认：清单 20 个工具**不含 write/edit/ops_edit_file**，两个 worker 的实现都必须用清单外工具才能完成 → 硬约束不可用；建议技能 18 个无优先级，只是泛化提示。
  - 载荷不含具体任务文本（T1 已新增 `stow_dispatch.task` 修复，待端到端实验）。
  - 结论：清单当前适合当「协作框架 + 提示」，不适合当「执行边界」；地图 evidence 需补文件写入能力。
- **2026-11-28 追加**：`stow_dispatch` 增加可选 `task` 文本参数，使后台 worker 能同时拿到「具体任务 + 装配清单」；下一步用 pack+task 做第一次真实 worker 派单实验并回填。
- **2026-11-28 回填（T3 测试 worker）**：全量 555/555 绿、新增 63 用例；同样确认清单缺「文件写入/命令执行」工具；并指出载荷缺「具体任务 / 写域 / 基线 / 验收命令」槽位——正好由 `task` 参数补；建议 task 模板至少覆盖：目标、写域、基线、验收命令、约束（保持未提交/v1）。
- **2026-11-28 终态**：T7 后全量 **560/560** 绿。用户重启 DSH 后完成 S4 真机回填：`GET state` 新形状、`settings.json` 落盘与 off/force 行为、真实 `stow_dispatch({kind:'pack', task})`（worker `session-9b5c7811-…`；`toolFace.report` allowed 14 / skipped 6（`ops_*` 全部 skipped，restrictableNames 不含 OPS 层）/ leaked 53 → visible 67 未缩减）、`packUsage` drafted/dispatched 计数均 PASS；面板四屏/档位/清单页渲染已由用户 2026-11-28 22:42 截图验收（四页签、档位控件、3 份清单、使用次数、口径注均正确）；agent 浏览器仍受 `dsh web` 认证隔离，worker 是否遵守软约束未回填。本轮实验仍只到「清单 draft 作为 brief 参考」层，且已发现上述工具覆盖缺口。
- **2026-11-28 T8–T11 追加**：`stow_brief` 成为**模型可见通道**——只读执行简报（标题 / id、档位、阶段 / 能力点、建议工具 / 技能各 ≤20、执行步骤、验收清单、末尾软约束；≤3000 Unicode 码点），off 档必须显式 `packId`、force 档可省略取最近，不写状态 / 不派发 / 不改变工具可见性；面板清单行「复制执行简报」调同一接口。**技能安装降级为「高级（可选）」草稿**：默认不装、默认 `disable-model-invocation: true` 不会被模型自动加载、要启用需手改 + 新会话 / 重启；**默认交接产物改为清单 JSON 导出**，技能不再是默认路径。
- **2026-11-28 测试终态（T10）**：全量 **592/592** 绿；`stow_brief` 与技能「高级（可选）」折叠区真机 not-run（本会话插件启动时加载的旧代码，需重启 DSH 后按 DEMO §4.2-15 验收）。
- **2026-11-29 T13/T14/T15 追加**：装配清单从「整包」细化到「分项」——`stow_pack_build` 支持 `capabilityIds` 按能力点裁剪（未选阶段丢弃、部分选择不含阶段级工具 / 技能、清单 id 用有效 stageIds），面板「生成范围」默认全选并可全局 / 阶段级全选与全不选；新增第 12 个业务工具 `stow_pack_delete`（`POST /pack-delete`，先快照 tag=`delete-pack` 再删 packs / 提案 / 用量 / 导出 JSON，**保留已装 SKILL.md**）；清单行新增「查看分项」（复用 `stow_brief`，只读行内展开）与「删除」二次确认。路由 **17 条（2 GET + 15 POST）**、业务工具 **12 个**（probe 第 13 个 `stow_*`）。
- **2026-11-29 测试终态（T15）**：全量 **618/618** 绿；生成范围勾选 / 查看分项 / 删除二次确认真机 not-run（本会话插件启动时加载的旧代码，需重启 DSH 后按 DEMO §4.2-16/17/18 验收）。

