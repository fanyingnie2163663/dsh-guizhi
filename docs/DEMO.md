# 归置（Stow）· 演示脚本与 v1 验收记录

- 日期：2026-11-26（S1–S4 / T8–T11 于 2026-11-28 更新；T13/T14 于 2026-11-29 更新）
- 发布：2026-11-30 v0.4.0（npm `@fanyingnie/dsh-guizhi@0.4.0` / git tag `v0.4.0`：四屏视觉刷新、一键整理/一键应用、AI 查缺补漏与一键精简、`dispatch.json` 终态回写与禁用态样式；`npm run verify` 649/649）
- 上一版：2026-11-29 v0.3.1（npm `@fanyingnie/dsh-guizhi@0.3.1` / git tag `v0.3.1`；v0.3.0 同日先发布，0.3.1 补齐发布前审查遗留项后测试 624/624）
- 分支：v1；Task 8 BASE：7a7c905；T8.5（R-PACK 闭合 pack 提案链）在 784960b 之后提交
- 最终修复波：BASE 23c3754，F1-F7（R-6B 回滚数据丢失 / R-8A preview-apply 一致性 / DEMO format-1 / spec 承诺裁决 / 用量窗口下推 / HTTP 适配抽测 / client 文案与便宜 Minor）；内部修复记录不随仓库分发。
- S1（2026-11-28）：能力包 → 装配清单命名与诚实文案；一键整理到预览即止（不再自动应用）；/pack 空清单告警；pack 从能力点 evidence 派生工具 / 技能。
- S2（2026-11-28）：应用装配清单默认**只导出** `packs/<id>.json`；技能安装改为 **opt-in**（勾选操作区复选框才写 `$DSH_HOME/skills/stow-<id>/SKILL.md`，frontmatter 默认 `disable-model-invocation: true`；rollback 删除/恢复；快照台账 `skills-created.json` + `skills-backup/`）。新增按 pack 生成派单草稿（`stow_draft` 可选 `packId`：父→子软载荷，明确为软约束、不改变实际可见工具）。真机检测（修复前）：写入后当前会话未刷新（32→32）；已加入 `skills.invalidateCache()` 刷新修复（待重启复验）。
- S3（2026-11-28）：实验性「worker 派发 + 工具面诊断」——面板「派发 worker（实验性）」按钮（需先生成装配清单）、HTTP `POST /api/guizhi/dispatch` 与第 10 个工具 `stow_dispatch`；pack 派发在 `agent/created` 后调用 `agent.ctx.tools.restrict({ allow })` 并回传工具面诊断 `toolFace.report`。**真机实测（DSH 0.2.2-rc.5）：restrict 调用成功，但 worker 实际可见工具仍为 67/67（未缩减，`report.visible` / `leaked` 为诊断证据）**——因此本产品**不承诺工具面隔离、不承诺严格 N 个工具、不承诺 token 成本下降**；worker prompt 的「只用清单工具」是软约束。真机检测（修复前）：写入合法临时技能后当前会话 skills 数 32→32 未刷新；已加入 `skills.invalidateCache()` 刷新修复（待重启复验）。本轮修复：技能清单改为 host `skills.list` + 磁盘技能根补扫（host 优先、按 name 去重；`stow_scan` / `stow_status` 已能看到新写入磁盘的技能）；S3 响应新增 `toolFace.report`（`visible` 为 restrict 后实测可见工具，取不到时 null + warning，不伪造）。两者均需重启后复验（本次修复未加载）；DSH 自身技能目录 / 模型可见性仍是宿主行为（通常仍需新会话 / 重启或按 invocation 策略）。
- S4（2026-11-28）：第四屏「清单」（清单摘要列表：标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数 / 最近使用，按 createdAt 倒序最多 10 条；空清单徽标、空态、体积口径注「体积 = 清单 JSON 的字节数，不是上下文成本」）+ 派单档位「关闭 / 强制」（`settings.json`；只约束归置自己的 `/draft` 与 `/dispatch`：force 下 `packId` 可省略取最近一份、无清单 400 `PACK_REQUIRED`、`kind='map'` 400 `FORCE_REQUIRES_PACK`、不再生成扫描草稿；`stow_status` 增加 `delegateMode` / `latestPack` / `nextAction`；原生子代理与其他插件不受影响）+ `packUsage.json` 五事件计数（built / previewed / applied / drafted / dispatched，使用次数 = 应用 + 草稿 + 派发，只统计归置内触达、失败只 warning、100 条上限）+ `stow_dispatch` 可选 `task`（仅 kind=pack，2000 码点截断 + warning；kind=map 携带 400 `TASK_ONLY_FOR_PACK`）+ `GET state` 新增 `settings` / `packs.items`（`packs.total` 为截断前总数）/ `latestPack` + 16 条路由（新增 `POST /api/guizhi/settings` 与 `POST /api/guizhi/brief`）。测试 592/592 全绿（当时未提交，已随 v0.3.0 发布）；**真机回填（§4.3，2026-11-28 重启后）**：API/工具层已实测（settings 落盘、off/force 行为、state 新形状、真实 pack+task 派发与工具面诊断、packUsage 计数）；面板渲染已由用户 2026-11-28 22:42 截图肉眼验收 PASS（agent 浏览器仍受 `dsh web` 认证隔离，无法自动截图）。另：T8–T11 新增第 11 个业务工具 `stow_brief`（只读执行简报，`POST /api/guizhi/brief`；off 档必须显式 packId、force 档可省略取最近；≤3000 码点）与清单行「复制执行简报」；「应用时安装工作流技能」降级为工作流操作区的 `details`「高级（可选）」草稿（默认不装、默认 `disable-model-invocation: true` 不会被模型自动加载、要启用需手改 + 新会话 / 重启；默认交接产物仍是 JSON 导出）——真机 not-run，需重启后按 §4.2-15 验收。
- T13/T14（2026-11-29）：装配清单**生成范围分项**（`stow_pack_build` 可选 `capabilityIds`：按能力点裁剪分项，未选阶段从 stageIds 丢弃，部分选择不含阶段级工具 / 技能，清单 id 用有效 stageIds；面板 details 按阶段 / 能力点勾选，默认全选，提交 `stageIds + capabilityIds + title`，结果卡显示分项数 / 阶段数）+ 第 12 个业务工具 **`stow_pack_delete`**（`POST /api/guizhi/pack-delete`：先快照 tag=`delete-pack` 再删 packs / 同 id 提案 / 用量 / 导出 JSON，保留已装 SKILL.md；错误码 `PACK_ID_INVALID` / `PACKS_INVALID` / `PACK_NOT_FOUND` / `PROPOSALS_INVALID`）+ 清单行「查看分项」（复用 `POST /api/guizhi/brief`，只读行内展开）与「删除」二次确认；路由 **17 条（2 GET + 15 POST）**、业务工具 **12 个**（probe 为第 13 个 `stow_*`）、测试 **618/618** 绿（发布前审查修复后 620/620 随 v0.3.0 发布；0.3.1 补齐遗留项后 **624/624**）。真机 not-run（本会话插件为启动时加载的旧代码），需重启后按 §4.2-16/17/18 验收。
- 产品口径（2026-11-28 重构）：效率 = **质量调整效率**——每个成功任务的综合成本 = (token + 人工时间 + 返工) / 成功率；效率来自成功率、少返工、少干扰与省人工时间，而不是单纯省 token。归置不承诺 token 成本下降（当前工具可见量不变），收益需 A/B 实测，不伪造数字。
- 相关代码：[routes.js](../lib/routes.js)、[apply.js](../lib/apply.js)、[skillpack.js](../lib/skillpack.js)、[store.js](../lib/store.js)、[http.js](../lib/http.js)、[client.js](../client.js)、[e2e.test.js](../test/e2e.test.js)
- 本文件同时是「演示脚本」与「设计文档 §11 验收」的证据记录。真机安装/重启/面板/录屏在本机为 **not-run**（禁止重启宿主、禁止改真实 profile），凡 not-run 一律不写成 pass；用户自报的真机自测标注为「用户自测（自报）」并注明仓库是否收录证据，不补造截图 / 日志。

状态记号：**PASS** = 自动化测试/只读冒烟已给证据；**PARTIAL** = 链路有测试证据但真机项 not-run 或验收子项未实现；**NOT-RUN** = 本任务未执行，附手动步骤；**用户自测（自报）** = 用户在本机执行并自报结果（需注明仓库是否收录证据）。

---

## 1. 60 秒演示脚本

### 1.1 录屏前准备（一次性）

1. 真机安装（**需用户手动**，见 §4.1）：插件进 profile，重启 DSH，侧栏出现「归置」行。
2. 数据根：见 §5.2 的解析链；下文用 `<数据根>` 指代实际落点。
3. **目录源：演示「查缺补漏」必配**。写 `<数据根>/sources.json`，指向一个可访问的 format-1 目录索引；索引形如 `{ "format": 1, "plugins": [ { "name", "title", "description", "version"? } ] }`（与 lib/catalog.js 的 parseFormat1 及 [test/fixtures/index.json](../test/fixtures/index.json) 一致；根对象必须带 `plugins` 数组，不是 `entries`；`title` / `description` 可为字符串或 `{ en, zh }` 语言文案对象）：
~~~json
{ "catalog": { "url": "https://example.com/format-1-index.json" } }
~~~
   **格式核对状态（2026-11-27 更新）**：已联网核对三个真实源——`https://dshopen.org/index.json`、`https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`、`https://awesome-dsh-plugin.com/index.json`：根均为 `{format:1, plugins:[...]}`，`title` / `description` 有 `{en,zh}` 本地化对象（parseFormat1 已支持）；`https://dshmarket.com/index.json` 本次核验超时，未确认。演示前仍建议先点一次「查缺补漏」；解析失败会带明确 `error`（fail-open），不会静默当成「没有缺口」。
   **无源/源不可达分支（必须知道怎么讲）**：不会假装「你没有缺口」——查缺补漏返回 `items: []` + 明确 `error`（fail-open）。此时把第 4 镜改成「目录不可达」演示；后续「生成装配清单 → 预览 → 应用 → 回滚」**不依赖目录源**，仍可完整演示（pack 提案来自地图，不是目录）。
4. **地图：演示「能力点展开证据」必配**。v1 面板只读已保存地图：演示前在会话里让 agent 调 `stow_map_save`（参数见 §5.3），或把下面这份合法 `map.json` 放进数据根。`evidence` 里要有 `source/tools/used30d/lastUsedAt`，点能力点才有证据可讲：
~~~json
{
  "scenarios": ["dev", "content"],
  "custom": "给研发团队做内部小工具",
  "stages": [
    {
      "id": "understand",
      "title": "理解需求",
      "capabilities": [
        { "id": "read-code", "title": "读代码", "status": "have",
          "evidence": { "source": "scan", "tools": ["read"], "used30d": 2, "lastUsedAt": "2026-11-25T08:00:00.000Z" } }
      ],
      "tools": ["read", "grep"],
      "skills": ["brainstorming"]
    },
    {
      "id": "deliver",
      "title": "交付",
      "capabilities": [
        { "id": "web-search", "title": "联网搜索", "status": "missing", "evidence": { "source": "catalog" } },
        { "id": "write-doc", "title": "写文档", "status": "have",
          "evidence": { "source": "scan", "tools": ["write"], "used30d": 0, "lastUsedAt": null } },
        { "id": "notes", "title": "笔记", "status": "redundant", "evidence": { "source": "scan", "tools": [] } }
      ],
      "tools": ["write"],
      "skills": ["writing-plans"]
    }
  ]
}
~~~
   `stages[].tools/skills` 是 R-4A 可选字段，生成装配清单时按 stageIds 合并去重；缺声明时按能力点 `evidence` 派生工具 / 技能（`evidence.tools` / `tool` / `skills` / `skill`），并逐能力点写进 `rows`；`evidence` 是开放对象，字段由地图制作者提供。
5. 建议录屏前先点一次「重新扫描」，避免首屏是未扫描空态。
6. **技能目录（高级（可选）草稿分支才需要）**：apply 默认只导出 `packs/<id>.json`（默认交接产物），不碰技能目录。只有演示「展开高级（可选）并勾选安装技能」分支时才写 `$DSH_HOME/skills/stow-<id>/SKILL.md`（`$DSH_HOME` 与数据根同级，数据根通常是 `$DSH_HOME/guizhi`）；提前确认 skills 目录可写；若已有同名技能，apply 会先备份到 `snapshots/<id>/skills-backup/` 再覆盖（回滚恢复）。生成的 `SKILL.md` frontmatter 默认 `disable-model-invocation: true`（不占模型技能目录，可手改）。

7. **S3 worker 派发与工具面诊断（加演才需要）**：先按 §1.2 点一次「生成装配清单」（「派发 worker（实验性）」按钮在拿到最近 pack id 前禁用、提示先生成装配清单）；真机派发、工具面诊断读数与真实 67/67 结果见 §4.2-11。
8. **S4 清单页与档位（加演才需要）**：重启 DSH 后（本会话运行的是启动时加载的旧代码，清单页 / 档位 / `task` 参数都不在已加载版本里）切到「清单」页；先在工作流页生成过装配清单，清单列表才有行。真机渲染 not-run，验收步骤见 §4.2-12/13/14。

### 1.2 分镜（0:00 – 1:00）

| 时间 | 画面 / 操作 | 旁白要点 |
|---|---|---|
| 0:00–0:08 | 侧栏面板行「归置」→ 主区「整理」页。扫描后四张卡片：插件 / 工具 / 技能 / 近 30 天未用；下方工具表（名称、owners、近 30 天用量） | 「先看家底。插件、工具、技能一目了然；用量未知就显示『未知』，绝不写成 0。」 |
| 0:08–0:16 | 切「场景」页。点「研发」「内容生产」两个 chip，自定义一句「给研发团队做内部小工具」，点「保存场景」 | 「工作流先选场景；场景只写本机状态，不调模型、不生成工作流。」 |
| 0:16–0:30 | 切「地图」页：两张阶段卡（理解需求 / 交付），能力点绿（已有）/ 黄（缺）/ 灰（冗余）。点黄色「联网搜索」 | 「地图按阶段摊开能力点。点一下能力点，证据展开：来源、工具、近 30 天用量、最后使用时间。」 |
| 0:30–0:38 | 点「查缺补漏」。结果区出现安装提案（如 dsh-web-search），带来源与说明 | 「缺的部分来自公共目录；目录不可达会报错，不会显示成『没有缺口』。」 |
| 0:38–0:47 | 点「生成装配清单」（stageIds = 全部阶段）。**这一步只生成提案、不落盘**：proposals 里出现一条 `kind=pack` 提案，同时 `packs` 状态文档存入生成时的 pack（packs/ 目录仍为空）；结果区标题为「已生成装配清单提案（等待预览/应用）」，显示 pack id / 工具数 / 技能数 / 阶段数，空清单会带警告。再点「预览变更」：列表出现「安装提案 + 这条 pack 提案」与稳定 hash | 「装配清单先是一条可预览的提案，不是文件：阶段、工具、技能都写在提案里；生成时的内容已被保存，之后地图再改也不会影响它。预览给出稳定 hash，确认前不动任何东西。应用时默认只导出 packs/<id>.json；勾选「应用时安装工作流技能」才会写 SKILL.md；v1 不安装插件、不改 profile。」 |
| 0:47–0:56 | 点「应用」（先不勾选技能复选框）：applied 只有 pack 提案 id（install 提案 v1 只给 warning、不安装），显示 snapshotId；**这时在 packs/<id>.json 落盘，技能目录不变**。再展开「高级（可选）」并勾选「应用时安装工作流技能」，重新生成装配清单 → 预览 → 应用：这次额外写入 `$DSH_HOME/skills/stow-<id>/SKILL.md`（frontmatter 默认 `disable-model-invocation: true`；先快照、先写会被覆盖的旧包 / 旧技能的备份与台账）。点「回滚」：本次新建的包与技能文件被删除；若此前已存在，则恢复覆盖前的旧内容；四份状态恢复到应用前，重复回滚也不报错 | 「应用默认只导出装配清单；只有勾选安装技能才会写技能目录，而且默认不进入模型技能目录（disable-model-invocation: true），可手改。技能是一份工作流说明书（阶段 / 能力点 / 建议工具与技能 / 验收清单）；真机探针：当前会话技能列表未刷新（32→32），需要新会话 / 重启后才可能可见（未完全验证）。回滚会同时恢复包和技能。v1 不写 profile；S3 的 worker 派发会调用 restrict 并回传工具面诊断，真机实测它未改变 worker 可见工具（67/67），所以不把它说成工具面收紧。」 |
| 0:56–1:00 | 点「生成派单草稿」：若刚生成过装配清单，面板会把最近一次 pack id 传给 /draft，文本区显示父→子结构化软载荷（阶段 / 能力点、建议工具 / 技能、执行步骤、验收清单，并写明这是软约束、不改变实际可见工具）；未生成过装配清单时仍是旧的扫描草稿。点「复制到剪贴板」 | 「按装配清单派单只是给会话的软约束：不删工具 schema、不改变 worker 实际可见工具，面板不会代发、不会塞进输入框。全部只读，写操作先预览、先快照、可回滚。」 |

> **文案已同步（S1/S2/S3 + 2026-11-28 口径重构）**：client.js 的「生成装配清单」结果区标题为「已生成装配清单提案（等待预览/应用）」，提示「应用时默认只导出 packs/<id>.json；勾选「应用时安装工作流技能」时会写入 $DSH_HOME/skills/stow-<id>/SKILL.md（frontmatter 默认 disable-model-invocation: true，不进模型技能目录；可回滚）」；真机探针：写入 SKILL.md 后当前会话的技能列表没有刷新（32→32），需要新会话 / 重启后才可能可见（未完全验证）；「派发 worker（实验性）」结果卡展示 worker 会话、toolFaceApplied（只说明 restrict 被调用）、请求工具数、toolFace.report.visible / allowed-skipped-leaked 与 warnings，并写入真机实测 67/67 未缩减与不承诺项；工作流操作区有默认不勾选的「应用时安装工作流技能（写入 $DSH_HOME/skills，默认不装，可回滚）」复选框，onApply 的 body 带 `installSkill`；「应用」结果卡在「已应用 N 条」与 snapshotId 之后列出 payload.skills：未勾选且为空时提示「本次只导出装配清单，未安装技能（勾选「应用时安装工作流技能」可安装）」、勾选但为空时提示「本次未安装技能（清单为空或技能目录不可用，见警告）」；「生成派单草稿」会带上最近一次 pack id，draft 卡提示「父→子软约束、不改变实际可见工具（不删工具 schema）」；「一键整理」结果卡仍是「到预览即止」，提示「应用时默认只导出，勾选安装技能才会写技能目录」。空清单会渲染 warnings；全文不出现「应用即安装」「自动应用」等旧措辞。本轮同步：派发结果卡新增 `toolFace.report.visible`（restrict 后实际可见工具，前 12 个 + 总数，allowed/skipped/leaked 计数），report 为 null 时只按 warnings 说明、不伪造；`toolFaceApplied` 文案改为「只说明 restrict 被调用」；技能清单说明补充磁盘补扫（host 优先、按 name 去重）；产品口径改为质量调整效率，不承诺隔离 worker 工具面 / 严格 N / token 成本下降。本轮（T8/T9）同步：清单行新增「复制执行简报」（POST brief，只读，off 显式 packId / force 缺省取最近，≤3000 码点）；技能安装收进「高级（可选）」details 折叠区（默认不勾选、默认 `disable-model-invocation: true` 不会被模型自动加载、要启用需手改 + 新会话 / 重启）；业务工具 12 个、路由 17 条（2 GET + 15 POST）。本轮（T13/T14）同步：工作流页「生成范围」按阶段 / 能力点勾选（默认全选，提交 stageIds + capabilityIds + title）；结果卡显示「本次分项 N 个 · 阶段 M 个」；清单行新增「查看分项」（复用 brief，只读行内展开）与「删除」（二次确认，先快照 tag=delete-pack，删状态 / 提案 / 用量 / 导出 JSON，保留已装 SKILL.md）。

### 1.2.1 S3 加演：worker 派发与工具面诊断（可选，约 10 秒）

1. 前置：按 §1.2 的 0:38–0:47 生成过一次装配清单（结果区显示 pack id）；「派发 worker（实验性）」按钮此时才可用，否则禁用并提示先生成装配清单。
2. 点「派发 worker（实验性）」：调用 `POST /api/guizhi/dispatch` body `{ kind: 'pack', packId: <最近 pack id> }`（与会话内 `stow_dispatch` 同一实现）。
3. 看结果卡：worker 会话 id、`toolFaceApplied`（true/false，只说明 restrict 被调用）、请求限制工具数、`toolFace.report.visible`（restrict 后实际可见工具，前 12 个 + 总数）与 allowed/skipped/leaked 计数、warnings；report 为 null 时卡片会如实说「1 秒内未取到宿主实测报告，不伪造列表」，不会编造可见工具；卡片会写明「实验性：run_code 与部分宿主豁免工具可能仍可见，不承诺隔离 worker 工具面、不承诺严格 N、不承诺 token 成本下降，验收以 report.visible / worker 实际工具列表为准」，并写入真机实测 67/67 未缩减。
4. 解释口径：`toolFaceApplied: true` 只说明这次 restrict 被宿主接受，不等于可见工具被收紧；实际证据是结果卡的 `toolFace.report.visible` / `leaked`（宿主实测的 restrict 后可见工具），`report: null` 表示 1 秒内未取到、按 warnings 说明而不伪造；`false` 时是软派单继续。**真机实测（DSH 0.2.2-rc.5）：restrict 调用成功但可见工具仍为 67/67（未缩减）**，因此 v1 不承诺隔离 worker 工具面 / 严格 N / token 成本下降；真机验收见 §4.2-11。

### 1.2.2 S4 加演：清单页与派单档位（可选，约 10 秒）

1. 前置：重启 DSH 后切到「清单」页（S4 代码在本会话未加载，真机 not-run）；先按 §1.2 生成过一次装配清单。
2. 清单页：看列表行（标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数 / 最近使用 / 生成时间）、空清单徽标与体积口径注；看「使用」的 tooltip「生成 / 预览 / 应用 / 草稿 / 派发」五项明细。

   生成行为口径：工作流操作区可填「清单标题」；**同一标题 + 同一组阶段 = 同一个确定性 pack id，会原地更新同一份清单（不是新增）**，改标题再生成才会新增；结果卡区分「已新增 / 已更新」并提供「在清单页查看（已高亮）」，清单行会显示「最新」与「生成于」。
3. 档位：点「派单模式 → 强制」，保存后 POST `/api/guizhi/settings` 返回归一化 settings、`<数据根>/settings.json` 落盘 `{ "delegate": { "mode": "force" } }`；再切回「关闭」验证旧行为不变。
4. 强制档下：`/draft` 省略 packId 也能出草稿（取最近一份），没有清单时 400 `PACK_REQUIRED`；`/dispatch` 只接受 `kind='pack'`，`kind='map'` 400 `FORCE_REQUIRES_PACK`；`stow_status` 返回 `delegateMode` / `latestPack` / `nextAction`。
5. 边界口径：档位只约束归置自己的草稿与派发入口；原生子代理与其他插件不受影响；清单页照常展示，关闭档不影响清单生成与展示。真机渲染 not-run，结果按 §4.2-12/13 记录。
6. 清单行「复制执行简报」：点按钮 → POST brief → 文本写入剪贴板（只读，不写文件）；关闭档由按钮显式带 packId，强制档可省略取最近；关闭档缺 packId 400 `PACK_ID_REQUIRED`、无清单 400 `PACK_REQUIRED`。

### 1.2.3 T13/T14 加演：生成范围、查看分项、删除（可选，约 15 秒）

1. 前置：重启 DSH 后在工作流页保存带 ≥2 阶段、每阶段 ≥1 能力点的地图，并按 §1.2 生成过一次装配清单。
2. 生成范围：展开「生成范围：已选 X / N 个能力点」——默认全选；点「全不选」再点「生成装配清单」应提示「至少选择一个能力点」；只勾 1 个能力点后生成，结果卡应显示「本次分项 N 个 · 阶段 M 个」，清单里只含该能力点派生的工具 / 技能（部分选择不含阶段级工具 / 技能，未选阶段被丢弃）。
3. 查看分项：清单行点「查看分项」→ 行内展开结构化分项卡片：阶段 → 能力点（状态徽标 + 工具 / 技能 chips）、建议工具 / 技能、执行步骤与验收清单；服务端按码点硬截断（末尾带截断说明，面板标「文本已截断」）；再点「收起分项」（只读、不重复请求、不改状态）。
4. 删除：清单行点「删除」→ 出现「确认删除 / 取消」；点取消无变化；点确认 → 提示「已删除清单 …（快照 … 可回滚）」；`packs.json` / proposals / `packUsage.json` / 导出 `packs/<id>.json` 均删，`$DSH_HOME/skills/stow-<id>/SKILL.md` 保留；`snapshots/<id>` 可回滚状态（`packs.json` / proposals / `packUsage.json`）；已删的导出 `packs/<id>.json` 不随快照恢复，需要时重新「应用」生成。
5. 说明：删除是破坏性但有快照；「查看分项」与「复制执行简报」都只读；生成范围只影响本次清单的 `stageIds` / `rows`，不修改地图。真机 not-run（旧代码），验收记录见 §4.2-16/17/18。

### 1.3 60 秒必须讲清的四件事（对应设计 §11 #6）

1. **我的家底**：插件 / 工具 / 技能 / 近 30 天未用 + 每个工具的归属与用量（未知 ≠ 0）。
2. **我的工作流**：场景多选 → 阶段化地图 → 能力点状态。
3. **缺什么**：安装提案来自公共目录、可解释、可失败（fail-open 明示 error）；pack 提案来自地图（不依赖目录源）。
4. **建议工具清单（示例指前 5 个）**：普通链路只给建议、不改变工具可见性——派单草稿是文本（按 pack 时是父→子结构化软载荷）、装配清单是 JSON + 可选工作流技能（软约束）；装配清单先以提案形式出现在预览里，「应用」后默认只落盘成 `packs/<id>.json`，勾选安装技能才额外写 `SKILL.md`（技能是工作流说明书：阶段 / 能力点、建议工具与技能、验收清单；frontmatter 默认 `disable-model-invocation: true`；真机探针：当前会话技能列表未刷新（32→32），需要新会话 / 重启后才可能可见，未完全验证）。演示可在草稿 / 清单的工具列表里指出前 5 个；S3 的「派发 worker（实验性）」会调用 restrict 并回传工具面诊断（真机实测 67/67 未缩减），不要宣称工具面已被隔离或被收紧；结果卡的 report.visible 是宿主实测的 restrict 后可见工具，report 为 null 时如实说未取到、不伪造；也不要宣称草稿能降低 token 成本（它不删工具 schema）。

---

## 2. 设计 §11 验收清单（8 条）

| # | 验收条（设计 §11） | 状态 | 证据 | 缺口 / 手动步骤 |
|---|---|---|---|---|
| 1 | 在装了不少于 20 个插件的真实 DSH 上：扫描 10 秒内出结果（第二次缓存后更快） | **PARTIAL** | 真实 desktop profile 只读冒烟：30 插件（19 npm / 11 patch）、88 工具、scan 冷 240ms、归因 246ms、整链 987ms，均远小于 10s（§3） | 「缓存后更快」**未实现**：v1 没有扫描结果缓存，第二次 scan 仍 ~234ms；面板靠轮询 GET state 读已落盘 scan.json，不重复扫描。真机宿主内扫描 not-run（手动步骤 §4.2-5）。见 issue 1 |
| 2 | 工作流页每个能力点都能点出证据（插件、次数、时间） | **PARTIAL** | e2e 断言 map 能力点 evidence 对象持久化并可读回（scan 证据含 source / tools / used30d / lastUsedAt），client 工作流页点击能力点展开 evidence（中文 label 映射）；演示前按 §1.1-4 准备带这些字段的地图 | 证据字段由地图制作者写入（schema 允许开放 evidence 对象）；「自动把 scan 事实填进 map」未实现。真机面板 not-run（§4.2-2） |
| 3 | 任一建议能生成包并预览；确认后应用成功，回滚成功 | **PASS**（自动化链路证据；真机 not-run） | e2e 走**真实入口**全链路：/gaps 产生安装提案 → /pack 生成 kind=pack 提案并把生成时的 pack 存入 `packs` 状态（packs/ 目录仍无文件）→ /preview 含该 pack 提案且同输入 hash 稳定、ids 过滤 → /apply 建快照（tag=before-apply）+ 备份既有包/写 `packs-created.json` 台账（entries: {path, existedBefore}）+ 导出 `packs/<id>.json`（内容 = 生成时存储的 pack，R-8A），**默认不写技能（响应 skills=[]）**；高级（可选）草稿用例再以 `installSkill:true` 应用，把非空 pack 编译安装为 `$DSH_HOME/skills/stow-<id>/SKILL.md` 并写 `skills-created.json` 台账（被覆盖旧技能备份在快照 `skills-backup/<name>/`）→ /rollback 恢复被覆盖旧包与旧技能/删除本次新建包与技能 + store.restore 恢复状态、重复回滚幂等。e2e 13/13、全量 624/624 通过 | 真机面板/真机链路 not-run（§4.2-2/5/8）；**技能新会话可见性 not-run**（§4.2-8）；install 类提案（插件行安装）与「新会话/重启」提示留 v1.1（issue 3） |
| 4 | 包能导出成文件、人能读懂；显式勾选安装时，插件行安装成功并提示「需要新会话 / 重启」 | **PARTIAL** | 导出 ✅（apply 后落盘）：e2e 断言 `packs/<id>.json` 存在、内容与 /pack 时存入 `packs` 状态的 pack 全量深比较（id/version/stageIds/tools/skills/requirements/createdAt）、schemas.pack 合法。**S2 技能产物（高级（可选）草稿，自动化 ✅）**：默认 apply 不安装技能（响应 skills=[]、技能目录无文件）；`installSkill:true` 时才把非空 pack 编译成确定性 `SKILL.md`（工作流阶段 / 能力点、建议工具与技能、执行步骤、验收清单；frontmatter 默认 `disable-model-invocation: true`），写入 `$DSH_HOME/skills/stow-<id>/SKILL.md`；台账 + 备份 + 回滚/重复回滚有测试覆盖（skillpack/apply/e2e）；面板上收在 `details`「高级（可选）」折叠区，默认不勾选，默认 `disable-model-invocation: true` 不会被模型自动加载，要启用需手改 + 新会话 / 重启 | 插件行安装 **v1 不做**（D7 裁决：kind=install 只 warning）；v1.1 显式勾选插件安装与「需要新会话 / 重启」提示 not-run（§4.2-7）；**技能新会话可见性 not-run**（§4.2-8） |
| 5 | 每个能力点标出生效方式；「需单开会话」的插件有明确徽章和手动步骤 | **NOT-MET（v1 未实现，列入 v1.1 backlog）** | 无 | D7 map 形状没有「生效方式 / ownSession」字段，client 无徽章；属 v1 未实现范围（设计 §7/§11 要求，计划未排期，见 §2.1）。v1.1：evidence 增 appliesAt/ownSession + 面板徽章与手动步骤文案；**工具可见性控制同样不承诺**（S3 的 worker 派发只做工具面诊断：真机实测 restrict 未缩减可见工具 67/67；严格工具可见性控制属 v-next） |
| 6 | 60 秒录屏能讲清：家底 → 工作流 → 缺什么 → 建议工具清单（示例指前 5 个；普通派单只给建议，S3 worker 派发为实验性工具面诊断、不承诺严格 N） | **PARTIAL** | 脚本就位（本文 §1），流程与按钮均为 client.js 真实文案（含默认只导出 / 勾选安装技能 / 按 pack 派单草稿）；讲解口径见 §1.3-4 | **录屏 not-run**：需在真机安装后由人录制（§4.2-6） |
| 7 | 给 3 个已有自己配置的 DSH 用户看，至少 2 人问「怎么装的」 | **NOT-RUN** | 无 | 用户测试 not-run（§4.2-6），需真人参与 |
| 8 | 全流程不依赖 rc 版本的内部语义（不调 restrict、不挂钩子、不改预设） | **PARTIAL**（主链路 PASS；S3 worker 派发为实验性，工具面诊断已真机实测未缩减可见工具 67/67、面板仍 not-run） | 地图 / 装配清单 / 技能 / 回滚主链路只调用 lib 公开函数与路由 handler，lib 内无 agentPresets / 预设写入；写操作只落在数据根；`node --check` lib 全部模块 / client.js 通过；D11：静态测试断言仅 lib/index.js import @deepseek-ai/dsh-tools。**S3 例外**：pack 派发会注册 `agent/created` / `agent/disposed` 生命周期钩子并实验性调用 `agent.ctx.tools.restrict`（宿主不提供即降级为软约束 + warning） | 真机 not-run；worker 工具面诊断真机验收见 §4.2-11；宿主 API 兼容性以 docs/host-notes.md 的契约核对为准 |

### 2.1 设计承诺逐条裁决（修复波 F4）

以下设计承诺在 v1 **未实现**（计划未排期），统一列入 **v1.1 backlog**，不写成 pass：

| 设计承诺 | 出处 | v1 裁决 | 现状 / 说明 |
|---|---|---|---|
| 能力点「生效方式 / ownSession」徽章与手动步骤 | §11 #5、§7 | **NOT-MET（v1.1）** | map/pack 无该字段，client 无徽章（§2 表 #5） |
| 整理页「重复/冲突、上下文成本」 | §5 | **NOT-MET（v1.1）** | 整理页只有家底四卡 + 工具表 + 扫描提示（技术细节折叠）；无重复/冲突检测、无上下文成本估算 |
| 应用抽屉「逐条可启用/忽略」 | §5/§10 | **NOT-MET（v1.1）** | 预览后「应用」按 preview 全部条目执行；没有逐条开关/忽略的应用抽屉 |
| 「冗余提案 / 来源与信任等级」 | §7 | **NOT-MET（v1.1，精简建议已先行）** | proposals 仍只有 kind/title/effect/evidence，冗余能力点仍未生成提案、没有信任等级；但地图能力点已可带 `capability.suggestion`，`GET state.advice` 会为冗余能力点派生「精简建议」（地图未写时按证据与扫描用量自动归纳，只建议不执行） |
| 无 client 插件时的 HTML 报告兜底 | §13 | **NOT-MET（v1.1）** | 当前只有 Web 面板 + HTTP 路由；没有静态 HTML 报告导出 |
| 「场景 → 工作流自动生成」 | §5/§13 | **NOT-MET（v1.1）** | 场景只保存选择；地图阶段由会话 agent 调 stow_map_save 写入（确定性种子，无 AI 拆解） |
| 工具可见性控制（restrict / 只启用装配清单内工具） | §13 | **PARTIAL（S3 实验性，仅诊断）** | S3 起 pack 派发会调用 `agent.ctx.tools.restrict({ allow })` 并回传 `toolFace.report.visible` / `leaked` 作为诊断；真机实测（DSH 0.2.2-rc.5）restrict 调用成功但 worker 实际可见工具仍为 67/67（未缩减），因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降；严格工具可见性控制仍属 v-next（preset enforcer 等未实现） |

---

## 3. 真实 profile 只读冒烟（§11 #1 的近似证据）

- 方法：一次性脚本（不提交；位于本地 gitignored 的内部工作目录）调用 lib/host.js 的 createHostAdapter（ctx 桩，仅读 profile 文件）+ lib/attribution.js 的 attributeTools/withAttribution + lib/usage.js 的 summarizeUsage + lib/scan.js 的 scanFacts。**不启动宿主、不写 profile、不写数据根**。
- profile：`~/.dsh/profiles/desktop`；数据根在冒烟前后均不存在（guizhiDataRootBefore=false / After=false），profile/package.json mtime 前后一致。
- 命令（在仓库根执行）：`node <内部工作目录>/t8-smoke.mjs`
- **可复现性（如实说明）**：该脚本是一次性工具，位于本地 gitignored 的内部工作目录，**不随仓库分发**（输出存档同目录 `t8-smoke.out.json`）。所以上表是「当时这台机器 / 这份 profile」的读数，不是读者可一键复跑的 benchmark。复现方法：
  1) 用仓库公开函数重建最小脚本：`createHostAdapter`（ctx 桩，仅读 profile 文件，不启动宿主）→ `withAttribution` → `summarizeUsage` → `scanFacts`；**不写 profile、不写数据根、不联网**；
  2) 显式传入 profile 路径与 DSH 版本；profile 需装 ≥20 个插件；
  3) 读数随机器、插件数量与会话日志大小变化，只作量级参考；等价的自动化覆盖见 test/attribution.test.js、test/scan.test.js、test/usage.test.js。

| 指标 | 实测 |
|---|---|
| 插件 | 30（npm 19 / patch 11） |
| 工具（当前会话工具面，宿主未启动所以非桌面 profile 运行时工具表） | 88 |
| 归因结果 | 88 行，其中 38 个工具有 owner（2 个 owner：dsh-ego-browser 37、@deepseek-ai/dsh-experimental-tool-worktree 1） |
| 技能 | 宿主 skills 服务不可用 → 0 + warning（降级不静默）；文件系统旁证 ~/.dsh/skills 下 10 个 SKILL.md（非 host 真值） |
| 用量 | unknown=true（sessionQuery 服务不可用，不写 0） |
| scan schema | 校验通过 |
| 耗时（ms） | 插件枚举 冷 13 / 热 7；归因 246；withAttribution.listTools 245；usage 0.2；scanFacts 冷 240 / 热 234；整条扫描链 987 |
| 归因告警 | 8 个插件源码扫描截断（200 文件 / 1MB 上限）；50 个工具无法归因（不虚构来源，汇总一条 warning） |

结论：**扫描 < 10s 达标**（240ms 级）；「缓存后更快」不达标（无缓存，见 issue 1）；归因覆盖 38/88 属 v1 已知上限（issue 4）。注意这是「无宿主、当前会话工具面」的近似，真机宿主内 stow_scan 尚未执行（§4.2-5）。

---

## 4. not-run 清单与手动步骤

### 4.1 为什么 not-run

本会话运行在真实 DSH 内；任务约束（D5）禁止重启宿主、禁止修改真实 profile、禁止起替代服务，因此所有「安装生效后」的验证都在本任务停止，等用户执行。

### 4.2 手动步骤

1. **安装插件（用户执行）**：把 @fanyingnie/dsh-guizhi 装进 desktop profile（pnpm add file: 或复制到 profile/node_modules），并在 profile 的 cordis.patch.yml 增加一行（id: guizhi / name: @fanyingnie/dsh-guizhi）。注意：本任务未执行，也不建议直接改生产 profile；建议新开一个测试 profile。
2. **重启 DSH（用户执行）**：重启后侧栏出现「归置」面板行，主区「整理 / 场景 / 工作流 / 清单」四屏可切换（第四屏「清单」为 S4 新增；本会话加载的是旧代码，真机渲染 not-run）；slots 缺失只 console.warn，不应有 console.error。
3. **工具面（用户执行）**：新会话应出现 12 个 stow_* 业务工具（另有宿主探针 stow_probe，共 13 个 stow_*）：stow_scan / stow_status / stow_map_save / stow_pack_build / stow_gaps / stow_preview / stow_apply / stow_rollback / stow_draft / stow_dispatch（第 10 个）/ stow_brief（第 11 个，只读执行简报）/ stow_pack_delete（第 12 个，先快照的删除）；逐个调用一次，业务失败应返回 {ok:false,...} 文本而不是崩溃。真机注册尚未验证（自动化只覆盖宿主 defineTool 编译，不是运行注册）。
4. **路由（用户执行，只读）**：GET http://127.0.0.1:<宿主端口>/api/guizhi/state 应返回 {scan,map,proposals,selections,settings,packs,latestPack,sources,advice,dispatch,dispatchSupported,warnings}（`settings` 默认 `{delegate:{mode:'off'}}`；`packs` = 最近 10 条摘要 + 截断前总数 `total`；`latestPack` 是最近一份摘要或 null）；advice 是派生的精简建议视图（不落盘），非 loopback 请求应被围栏拒绝；`POST /api/guizhi/settings` body `{ delegate: { mode: 'off' | 'force' } }` 合法返回归一化 settings，其余 400 `SETTINGS_INVALID`；`POST /api/guizhi/brief` body `{ packId? }` 返回 `{ packId, title, mode, text }`（关闭档缺 `packId` 400 `PACK_ID_REQUIRED`；强制档可省略取最近一份，无清单 400 `PACK_REQUIRED`；只读，≤3000 码点）。
5. **≥20 插件真机扫描（用户执行）**：在宿主内点「重新扫描」或调用 stow_scan，记录：插件数 / 工具数 / 技能数 / 归因数 / 每步耗时；第一次扫描应 ≤10s（本任务只读近似 240ms，但真机含会话日志用量统计会更慢），第二次是否更快（当前实现没有扫描缓存 → 预期相近，记 issue）。
6. **60 秒录屏与用户测试（用户执行）**：按 §1 录制；找 3 位已有自己 DSH 配置的用户看，记录是否有人问「怎么装的」。
7. **v1.1 插件行安装与生效方式（未来任务）**：显式勾选安装插件行（写 profile 前预览 + 快照 + 回滚 + 「需要新会话 / 重启」提示）；能力点生效方式与「需单开会话」徽章（§11 #4/#5）。（工作流技能安装 S2 已实现，但改为 opt-in，见 §4.2-8；真机检测（修复前）：当前会话未刷新（32→32）；已加入 `skills.invalidateCache()` 刷新修复（待重启复验）。）
8. **「生成装配清单 → 预览 → 应用 → 回滚」真机闭环（用户执行）**：点「生成装配清单」后确认 `<数据根>/packs/` 仍为空、proposals 里出现 kind=pack 提案、`<数据根>/packs.json` 里存入生成时的 pack，空清单（无工具无技能）时结果区应带警告；「预览变更」能看到该提案（effect 应含「应用时可选择安装工作流技能 stow-…（默认不安装）」）。**先不勾选**（默认）操作区「高级（可选）」折叠区里的「应用时安装工作流技能」点「应用」：`packs/<id>.json` 出现、`snapshots/<snapshotId>/packs-created.json` 有台账（`entries: [{path, existedBefore}]`），而 `$DSH_HOME/skills/` 下不应出现 `stow-<id>`，结果卡提示「本次只导出装配清单，未安装技能（勾选「应用时安装工作流技能」可安装）」；「回滚」后包文件恢复、状态恢复，再点一次回滚不报错。**再演示高级（可选）草稿分支**：展开「高级（可选）」details 并勾选复选框 → 重新生成 / 预览 / 应用后 `$DSH_HOME/skills/stow-<id>/SKILL.md` 出现（apply 结果卡「已安装工作流技能」列出 `stow-<id>`）、`snapshots/<snapshotId>/skills-created.json` 有技能台账，frontmatter 应带 `disable-model-invocation: true`；若该技能此前已有 SKILL.md，`skills-backup/<name>/SKILL.md` 存旧字节；「回滚」后包与技能文件一起恢复（新建的删除、覆盖的还原）、四份状态恢复。**技能新会话可见性（not-run）**：真机探针已确认写入后当前会话 skills 数 32→32 未刷新；新会话 / 重启后是否可见尚未验证（本文件不宣称已可见）。技能清单滞后本轮做了磁盘补扫（host 优先、按 name 去重）：`stow_scan` / `stow_status` 已能看到新写入磁盘的技能，但 DSH 自身技能目录 / 模型可见性仍是宿主行为（通常仍需新会话 / 重启，或按 invocation 策略），待重启后复验。**技能安装默认只是高级（可选）草稿**：默认 `disable-model-invocation: true` 不会被模型自动加载，要启用需手改 + 新会话 / 重启；默认交接产物仍是 `packs/<id>.json`。
9. **一键整理与一键应用（用户执行，真实宿主 not-run）**：工作流页顶部「快速整理」区点「一键整理」（没有工作流时按钮禁用并提示先拆解）；宽面板顶部的横向步骤条按「检查扫描 → 查缺补漏 → 生成清单 → 预览变更」逐项推进，复用扫描标为「已复用」，标题右侧显示真实百分比；容器宽度 ≤620px 时回退为圆环与紧凑步骤列表。过渡只跟随真实 pipeline 状态，系统的减少动画设置会关闭过渡。检查并复用已有的有效扫描（没有、不可读或无效时才重新扫描；需刷新可单独点「重新扫描」）→ 查缺补漏 → 生成装配清单（全部阶段）→ 预览，**到预览即止：不替用户应用、不写 `packs/` 文件、也不安装技能**。结果区标题为「一键整理完成（已到预览，未写入文件）」，显示每步摘要、预览条数与 hash、已建快照 snapshotId（已填入回滚框）、警告（空清单时 pack 步骤标黄）。顶部与「高级（可选）」区的「应用时安装工作流技能」共用同一状态，**默认都不勾选**；有有效预览但未勾选时，顶部「一键应用」禁用并提示先勾选，普通「应用」仍可按未勾选状态只导出清单。分别勾选顶部、高级区一次，确认另一处同步且「一键应用」启用；再次一键整理后两处都复位为未勾选、「一键应用」重新禁用。重新勾选后点「一键应用」，应复用普通 `/apply` 状态链，**导出本次清单并安装非空工作流技能**（先快照、可回滚）；成功后两处复位、结果卡仍按本次快照说明已安装技能。再用未勾选状态点普通「应用」，确认只导出、不安装，成功后同样复位。install 类提案仍只作为提案、v1 不安装。下方「生成与应用」保留完整高级操作，但不重复放置「一键整理」。
10. **后台派单真机（用户执行）**：工作流页空状态点「让 Agent 后台拆解」（需先在「场景」页选择并保存场景）。预期：结果区显示「已提交后台派单」与后台会话 id；状态行显示「后台执行中…（开始于 HH:MM）」；数据根 `<数据根>/dispatch.json` 出现 `state:running` 记录；GET `/api/guizhi/state` 的 `dispatch.state` 为 running；agent 在后台会话里调用 `stow_map_save` 后，地图页 3 秒轮询自动出现阶段（不需要刷新或切会话）；失败/超时/会话丢失显示原因并可重试；「查看后台会话」只在点击时打开，不自动切主界面。若宿主缺少 `sessionController`，按钮禁用并提示、POST 返回 503。连点两次只会准入一次：第二次提示「后台派单正在提交/执行中」；上一单状态读取失败时不会重复派单。
11. **worker 工具面诊断真机（用户执行，S3 实验性）**：先生成一次装配清单（「派发 worker（实验性）」按钮才可用），点「派发 worker（实验性）」；记录结果卡上的 worker 会话 id、`toolFaceApplied`（只说明 restrict 被调用）、`toolFace.requested`、`toolFace.report.visible` / allowed-skipped-leaked 计数与 warnings（report 为 null 时如实记 not-run，不伪造列表）。**已实测（DSH 0.2.2-rc.5）：restrict 调用成功但可见工具仍为 67/67（未缩减），`report.visible` / `leaked` 是诊断证据**；因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降。预期降级：缺 `sessionController` / `sessionQuery` 时按钮禁用、POST 返回 503；宿主不支持工具面准备时 `toolFaceApplied: false` + warning（软派单继续）；宿主未采用预生成会话 id 时诊断不生效 + warning。仍待真机：worker 是否遵守软约束、面板渲染（not-run）。
12. **第四屏「清单」与使用次数（用户执行，S4）**：重启后切到「清单」页：顶部「派单模式」显示「关闭」，列表按创建时间倒序最多 10 条，行内展示标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数 / 最近使用（缺失显示「未知」，不写 0），空清单行有「空清单」徽标，无清单时是「还没有装配清单」空态 + 去工作流页生成的引导，底部注「体积 = 清单 JSON 的字节数，不是上下文成本」与「不统计 token 节省：工具可见量不变，归置不承诺节省 token」。**计数验收**：对同一份清单依次做 生成（/pack 或一键整理）/ 预览 / 应用 / 草稿（/draft 带 packId）/ 派发（/dispatch kind=pack 成功准入），`<数据根>/packUsage.json` 对应行 built / previewed / applied / drafted / dispatched 各 +1，面板「使用」= 应用 + 草稿 + 派发，最近使用时间更新；超过 100 条时按 lastUsedAt 淘汰最旧并追加 warning。`packUsage.json` 写失败时主流程照常成功、warnings 多一条。
13. **派单档位「关闭 / 强制」（用户执行，S4）**：清单页点「强制」→ POST `/api/guizhi/settings` 200、`<数据根>/settings.json` 为 `{ "delegate": { "mode": "force" } }`、GET state.settings 同步（非乐观更新：保存失败保留原显示）；force 下 `stow_status` 带 `delegateMode='force'` / `latestPack` / `nextAction`；`stow_draft({kind:'dispatch'})` 省略 packId 取最近一份，没有清单时 400 `PACK_REQUIRED`（不再生成扫描草稿）；`stow_dispatch({kind:'map'})` 400 `FORCE_REQUIRES_PACK`，`kind:'pack'` 省略 packId 取最近一份；面板 map 拆解按钮禁用并提示「可先切回关闭再拆地图」。切回「关闭」后：无 packId 的草稿恢复扫描草稿、`kind:'map'` 派发恢复旧行为、原生子代理不受影响；回滚一次 apply 快照会恢复当时的档位与计数（新文档已进入快照）。
14. **真实 `stow_dispatch({ kind: 'pack', task })` 后台派发（用户执行，重启后）**：重启 DSH 后新会话具备新代码：先 `stow_pack_build` 生成清单并 `stow_status` 确认 `latestPack`；调 `stow_dispatch({ kind: 'pack', task: '目标：…；写域：…；基线：…；验收命令：…；约束：保持未提交/v1' })`：预期响应含 worker 会话 id 与 `toolFace` / `warnings`，worker prompt 先出现「## 具体任务」段再出现「## 装配清单」；不给 `task` 时 prompt 与旧输出逐字节一致；`task` 超 2000 Unicode 码点按码点截断并追加 warning（不静默）；`kind='map'` 携带 `task` → 400 `TASK_ONLY_FOR_PACK`；`kind='pack'` 在关闭 / 强制档都可用（强制档 packId 可省略）。**已执行**：2026-11-28 重启后真实派发成功，结果见 §4.3。
15. **复制执行简报 / `stow_brief` 真机（用户执行，重启后，T8–T9）**：重启 DSH 后切到「清单」页，点任意清单行的「复制执行简报」——预期结果行显示「已复制「<标题>」执行简报。」，剪贴板得到执行简报文本（标题 / id、当前档位、阶段与能力点、建议工具 / 技能各最多 20 个、执行步骤、验收清单、末尾软约束），文本 ≤3000 Unicode 码点（超长按码点截断并标记）；状态文件不应变化（只读：不写状态、不派发、不改变工具可见性）。会话内直接调 `stow_brief({ packId })`：**关闭档（默认）必须显式传 packId**，缺失 400 `PACK_ID_REQUIRED`；**强制档可省略**，自动取最近生成的一份；没有清单时 400 `PACK_REQUIRED`；packId 非法 / 不存在 400；`stow_status` 在 force 档的 `nextAction` 会提示可用 `stow_brief` 查看执行简报。**本轮 not-run**：本会话插件是启动时加载的旧代码（`stow_brief` / 面板简报按钮都不在已加载版本里），需重启 DSH 后按此验收，不写成 pass。
16. **生成范围分项（用户执行，T13）**：工作流页展开「生成范围：已选 X / N 个能力点」：默认全选；点「全不选」后点「生成装配清单」应报「至少选择一个能力点」（可读错误，不发请求）；只勾 1 个能力点后生成，结果卡显示「本次分项 N 个 · 阶段 M 个」；检查 `packs.json` 里该 pack 的 `rows` / `tools` / `skills` 只来自选中的能力点、`stageIds` 已丢弃未选阶段（部分选择不含阶段级工具 / 技能）；直接调 `stow_pack_build({ stageIds, title, capabilityIds })`：未知 `capabilityIds` 或过滤后没有分项返回 400。**本轮 not-run**：旧代码未加载，需重启后验收。
17. **查看分项（用户执行，T13/T14）**：清单行点「查看分项」→ 行内展开阶段→能力点→工具 / 技能 / 步骤 / 验收；服务端按码点硬截断（末尾带截断说明，面板显示「文本已截断」）；再点「收起分项」应直接收起（只读、不重复请求）。关闭档由按钮显式带 `packId`；无 id 时给出「这份清单缺少 id，无法查看分项。」。**本轮 not-run**：旧代码未加载，需重启后验收。
18. **删除清单（用户执行，T13/T14）**：清单行点「删除」→ 出现「确认删除 / 取消」；点「取消」不做任何改动；再点「删除」并「确认删除」→ `POST /api/guizhi/pack-delete`，成功提示「已删除清单 <id>（快照 <id> 可回滚）」；确认 `packs.json` / proposals / `packUsage.json` 中的该清单记录已删、导出的 `packs/<id>.json` 已删，而 `$DSH_HOME/skills/stow-<id>/SKILL.md` 仍在；`snapshots/<snapshotId>`（tag=`delete-pack`）可恢复删除前状态。错误分支：缺 / 非法 `packId` 400 `PACK_ID_INVALID`，未知清单 400 `PACK_NOT_FOUND`，`packs` / 提案不可用 400 `PACKS_INVALID` / `PROPOSALS_INVALID`。**本轮 not-run**：旧代码未加载，需重启后验收。
19. **「让 AI 查缺补漏」真机（用户执行，本轮 not-run）**：重载当前工作区插件后，在工作流页「目录源」区操作。「允许安装核验通过的候选（本次）」默认不勾选。先在未勾选状态点「让 AI 查缺补漏」：空场景 / 空地图也应能派单；已有选择、地图与当前目录 URL 时，确认后台 prompt 携带这些上下文与缺漏摘要。后台 agent 可按缺失能力从 format-1 目录、插件市场或公开仓库寻找目录、插件、技能，实际联网核验并返回候选、匹配理由、来源与供应链风险；找不到时明确说找不到，不编造。预期结果卡以「AI 查缺补漏 · 已派单」开头并给出独立后台会话 id，只确认已派单，不代表研究完成；主面板不自动切换。此只读分支不得安装、不得保存目录源或改写 profile。再勾选安装授权，确认提示变化后派单：prompt 才允许使用宿主现有安装能力，要求防同名仿冒、禁止执行候选安装脚本或用 shell 绕权限、安装后回读；成功派单后复选框与提示立即复位。确认 `<数据根>/sources.json` 未被自动保存、`packUsage.json` 未增加、未调用 restrict，`dispatch.json` 的成功 / 失败记录均保留 `kind:'sources'`；实际是否安装只能以后台会话和宿主回读证据为准。强制档下该入口仍可用；`stow_dispatch` 工具 schema 仍只暴露 map/pack，且不暴露授权参数。目录候选仍需人工复制 URL 并显式点「保存」。**本轮真实宿主、联网搜索、授权安装与写入边界复验均 not-run；静态预览按钮反馈不是此项证据。**
20. **「一键精简」真机（用户执行，本轮 not-run）**：工作流页「快速整理」区的「允许 AI 删除（本次）」默认不勾选，「一键精简」默认禁用。未勾选时直接 POST `/api/guizhi/dispatch` `{kind:'prune'}` 或 `allowDelete:false` 应返回 400 `DELETE_CONSENT_REQUIRED`；非布尔值返回 `ALLOW_DELETE_INVALID`，其它 kind 携带该参数返回 `ALLOW_DELETE_ONLY_FOR_PRUNE`。勾选后按钮才启用，点击发送 `{kind:'prune', allowDelete:true}` 并创建独立后台会话；成功派单后复选框复位、按钮重新禁用。后台 agent 应依据真实扫描、近 30 天用量、冗余建议与依赖作判断，仅可使用宿主现有卸载 / 删除能力；用量未知、依赖不明或没有安全能力时保留，禁止手改 profile、用通用 shell / 文件工具绕权限，或删除工作区、清单、快照与日志，完成后必须回读。结果卡以「AI 一键精简 · 已派单」开头，不代表删除完成，主面板不自动切换。确认 `packUsage.json` 未增加、未调用 restrict，`dispatch.json` 成功 / 失败记录均为 `kind:'prune'`；强制档仍可用，工具 schema 不暴露 prune 或删除授权。**本轮真实宿主派单、实际删除与回读均 not-run；不要把静态预览的“未删除任何内容”当成真实删除证据。**

### 4.3 S4 真机回填（2026-11-28 重启后，DSH 0.2.2-rc.5）

用户在 2026-11-28 重启 DSH；本会话加载到新代码（`stow_dispatch.task` 已出现在工具面），按 §4.2-12/13/14 实测：

| 项 | 结果 | 证据 |
|---|---|---|
| GET state 新形状 | PASS | `settings` / `packs.items`（含 `total`）/ `latestPack` 均返回；`settings={delegate:{mode:'off'}}` |
| settings 落盘与档位切换 | PASS | `POST /api/guizhi/settings` force → 200；`<数据根>/settings.json` 落盘；state 同步；切回 off 后恢复 |
| off 档草稿 | PASS | 无 packId → 扫描草稿（「这个活只需要…」）；带 `packId=pack-23a675ba` → 2817 字符装配清单载荷 |
| force 档草稿 | PASS | 省略 packId → 取最近一份 `pack-23a675ba` |
| force 档 dispatch | PASS | `kind='map'` → 400 `FORCE_REQUIRES_PACK` |
| 真实 `stow_dispatch({kind:'pack', task})` | PASS（API 层） | worker 会话 `session-9b5c7811-…`；`toolFaceApplied:true`；`report.requested=20` / `allowed=14` / `skipped=6`（`ops_*` 全部 skipped）/ `leaked=53` → `visible=67`（未缩减）；`packUsage` `dispatched=1`；`dispatch.state=running`（记录时） |
| `packUsage` 计数 | PASS | `pack-23a675ba`：`drafted=2`、`dispatched=1`；`lastUsedAt` 更新 |
| 面板四屏 / 档位 / 清单页渲染 | **PASS（用户肉眼验收）** | 用户 2026-11-28 22:42 截图：四页签「整理 / 场景 / 工作流 / 清单」、档位「关闭 / 强制（当前：关闭）」、3 份清单（含 42/27、20/18、0/0 空清单徽标）、使用次数 3、体积/最近使用、两条口径注均正确渲染；agent 浏览器仍因 `dsh web` 认证隔离无法自动截图 |
| T9 新增：技能安装「高级（可选）」折叠区 + 清单行「复制执行简报」 | **NOT-RUN** | 本会话插件是启动时加载的旧代码（T9 客户端改动 / `stow_brief` 工具未加载）；重启后按 §4.2-8 / §4.2-15 验收 |
| T13/T14 新增：生成范围分项 / 查看分项 / 删除二次确认 | **NOT-RUN** | 本会话插件是启动时加载的旧代码（T13/T14 服务端与客户端改动均未加载）；重启后按 §4.2-16/17/18 验收 |

结论：S4 的 API/工具层真机 PASS；面板渲染仍 not-run（认证隔离）；后台 worker 是否遵守软约束、其产出质量未回填（会话仍 running，且归置不提供 worker 输出读取）。T8/T9 的 `stow_brief` 与技能安装「高级（可选）」折叠区真机 not-run（需重启后复验）；T13/T14 的生成范围分项、查看分项、删除二次确认同样 not-run（需重启后按 §4.2-16/17/18 验收）。

### 4.4 P0 真机回填（2026-11-30，DSH → Kimi）

以下来自 DSH 的真实宿主验收回填；Kimi 已核对 6 张截图文件存在，但没有重新执行宿主操作。验收使用 DSH 0.2.2-rc.5 desktop profile，profile 通过 `link:F:/工作区/dsh-guizhi` 加载 HEAD `1848de0` 之上的未提交 P0 工作区；宿主启动时间晚于 `client.js` / `lib/routes.js` 修改时间。shell Node 为 v24.19.0，DSH 独立复核 `npm run verify` 为 627/627 通过、`git diff --check` 干净。

| 项 | 结果 | 真实宿主证据 |
|---|---|---|
| 一键整理到预览 | PASS | 工作流页点击「一键整理」，约 50–60s 完成（扫描占大部分），结果卡显示「已到预览，未写入文件」；扫描 32 插件 / 69 工具 / 44 技能，查缺补漏 2 条，生成 `pack-36772e09`（5 阶段），预览 2 条，hash `37f84e2ef0b493e1…`，pipeline 快照 `20261129T181814011Z-000001` |
| 不重复预览，直接应用 | PASS | 未点「预览变更」，直接点「应用」→「已应用 2 条」；apply 快照 `20261129T182044620Z-000010` 自动填入回滚框 |
| 默认应用边界 | PASS | 导出 `packs/pack-36772e09.json`（10343 B）与 `packs/pack-23a675ba.json`（6220 B），对应本次预览的两份清单；未安装技能或插件，技能目录与 profile 未改 |
| 旧预览失效 | PASS | 「预览变更」→「查缺补漏」后「应用」立即禁用；再次一键整理得到新预览 2 条与快照 `20261129T182408805Z-000018`，应用恢复可用，未误应用旧预览 |
| 回滚与重复回滚 | PASS | apply 快照回滚返回 `restored:true`；重复回滚仍为 true、无报错 |
| 验收后现场恢复 | PASS | 用 pipeline 快照恢复后，数据根 9 个状态文件与 2 个导出 JSON 和验收前副本逐字节一致；技能目录未动；3 个验收快照保留作证据 |
| pipeline 失败路径 | **DSH 未执行；用户自测（自报通过，2026-11-30）** | DSH 未在生产 profile 硬造失败；用户另行在本机安全构造并自测（仓库未收录日志，见 §4.6） |
| DevTools 控制台 | **DSH 未执行；用户自测（自报通过，2026-11-30）** | DSH 未打开 DevTools；用户另行检查（用户自报无新增 error／warning，仓库未收录截图，见 §4.6） |

截图：本轮验收截图含本机工作区/会话名称，按隐私要求**未入库**，并已从仓库与 git 历史中移除；场景与步骤以本节文字为准（原计划 01 禁用态截图当时未保存，06 曾覆盖另一禁用态证据）。

**结论：DSH 侧 PARTIAL——核心 P0「一键整理 → 本次预览 → 直接应用 → 回滚」真实宿主 PASS，旧预览不会被误应用；pipeline 失败路径与 DevTools 控制台 DSH 未执行，后由用户于 2026-11-30 自测（用户自报通过，见 §4.6）。** 真机 50–60s 是整条 pipeline 的面板耗时，不能与 §3 的无宿主近似 240ms 扫描耗时直接等同。

附带发现复核：`/gaps` 的 `items` 是新目录提案与保留的 pack 等非目录提案的合并列表，原面板结果卡和 pipeline 步骤把合并总数统称「安装提案」确有误标；现已改为中性的「提案」并补回归断言。该文案修正发生在上述宿主启动之后，**真机复验 not-run**。随后按用户反馈把「一键整理」与进度移到工作流顶部，并在本次 pipeline 成功且持有有效预览时显示「一键应用」；这项布局与交互调整同样**真机 not-run**。之后用户实测发现进度从 0% 直接跳到 100%：根因是客户端误请求不存在的 `api/guizhi/pipelineStatus`，而真实路由是 `api/guizhi/pipeline/status`，轮询失败又被静默忽略；现已修正地址，并改为 POST 后立即开始、上一次返回后再安排下一次的串行轮询，且忽略上一轮 done/failed 残留。针对重复扫描，pipeline 也已改为复用通过 schema 校验的已有扫描，只有缺失、不可读或无效时才重新采集。**这两项最新修复的真实宿主复验均 not-run**，需重新加载后确认中间百分比、当前步骤和「复用已有扫描」摘要。随后进度展示改为宽屏四阶段横向步骤条（含扫描「已复用」态），窄容器回退为圆环与紧凑列表，填充只跟随真实百分比并尊重减少动画设置；**这项新视觉的真实宿主验收同样 not-run**，需在宽、窄面板分别复测。它们不改变已验收的 P0 状态链；相关改动随 v0.4.0 发布并由用户于 2026-11-30 在真实宿主自测（用户自报通过；仓库未收录逐项证据）。

### 4.5 本轮续作自动化与静态预览回填（2026-11-30）

- 已闭合顶部／高级区技能安装勾选共用状态、一键整理前与应用成功后的复位；普通「应用」保持独立可用。
- 已闭合 `sources` 独立后台派发、空场景／空地图上下文、默认只读与单次 `allowInstall` 授权、成功／失败记录及客户端入口；另保留并验证 `prune` 的显式单次删除授权。两者均不向 `stow_dispatch` 工具 schema 暴露。
- 使用项目独立 Node 运行 `scripts/verify.cjs`：**51 个 JavaScript 文件语法检查通过，649/649 测试通过，0 失败，`git diff --check` 通过**。
- 在 `http://localhost:7100/` 静态预览实测：未勾选时一键应用禁用；顶部勾选后高级区同步且一键应用启用，普通应用不受禁用；一键应用与重新一键整理后两处勾选复位。目录源只读／授权安装两种示例均显示明确的「未真实派发」反馈并复位授权，示例 URL 未变化；精简授权示例也在点击后复位。
- 宽面板、420px、264px 下文档无横向溢出；420px 的根容器 `clientWidth=scrollWidth=418`，264px 下为 `262`，快速整理与目录源区域也无内部横向溢出。
- **证据边界：以上仅是自动化与静态预览结果；同一批功能随后由用户于 2026-11-30 在真实宿主自测（用户自报通过；仓库未收录逐项证据）。静态反馈仍不得写成真实联网、安装或删除证据。**

### 4.6 最新功能真机验收与遗留问题修复（2026-11-30）

DSH 在 desktop profile 上以插件热重载加载当前工作区（HEAD `1848de0` + 未提交工作区），原始记录见 `docs/archive/DSH_ACCEPTANCE_RESULTS_2026-11-30.md`。DSH 未执行的项（授权安装、实际删除、pipeline 失败路径、420px / 264px 窄宽、完整 DevTools 控制台）后由用户在本机自测，结果为用户自报（2026-11-30），仓库未收录逐项证据。

| 项 | 结果 | 证据边界 |
|---|---|---|
| 勾选技能安装后「一键应用」 | PASS | 复用 `/apply`：导出 `packs/pack-36772e09.json`、`packs/pack-23a675ba.json` 并安装 `stow-pack-36772e09`、`stow-pack-23a675ba`（frontmatter `disable-model-invocation: true`）；快照回滚 `restored:true`，重复回滚幂等 |
| 顶部 / 高级区勾选同步与复位 | PASS | 两处同步；重新一键整理与应用成功后均复位为未勾选，「一键应用」重新禁用 |
| 普通「应用」只导出 | PASS | 未勾选时只导出清单 JSON，技能文件哈希未变 |
| 旧预览失效 | PASS | 预览有效 → 查缺补漏 → 「应用」立即禁用；重新一键整理后恢复 |
| 「让 AI 查缺补漏」只读派单 | PASS（只读链路） | 独立后台会话，后台 Agent 实际联网检索市场 / 目录索引；`sources.json` 哈希不变、不写 `packUsage`、不调用 restrict；授权安装由用户自测（自报通过） |
| 「一键精简」默认禁用与参数校验 | PASS | 未授权 400 `DELETE_CONSENT_REQUIRED`、非布尔 400 `ALLOW_DELETE_INVALID` 等；实际删除由用户自测（自报通过） |
| 宽面板（1936×1096） | PASS | 四屏与本轮新控件无溢出 |
| 420px / 264px | **PASS（用户自测）** | 桌面宿主窗口最小宽度被限制为 536px；用户另行自测（用户自报通过，仓库未收录截图） |
| DevTools 控制台 | **PASS（用户自测）** | DSH 视角：普通应用流程无新增 error / warning；完整控制台检查由用户自测（自报通过） |
| pipeline 失败路径 | **PASS（用户自测）** | 由用户在本机安全构造失败并自测（用户自报通过，仓库未收录日志） |

**本轮遗留问题修复（自动化证据 + 用户 2026-11-30 真机自测）**

1. `dispatch.json` 终态不回写：GET state 由会话事件派生 `done` / `timeout` / `lost` 时把终态（含 `finishedAt` / `error`）写回记录，文件不再停留在准入时的 `running`；回写失败只追加 warning，下次 GET 重试。见 §5.3。
2. 禁用主按钮样式：「一键应用」等 `gz-btn-primary` 禁用时改为中性底色 / 次级文字，不再以主按钮蓝底误导可点；`docs/ui-preview.html` 同步。
3. 复核「查缺补漏」计数口径：合并后的提案已统一称「提案」；该文案修正早于本次宿主启动，真机复验由用户自测（自报通过）。

**自动化复核**：`scripts/verify.cjs` → 51 个 JavaScript 文件语法检查通过，**649/649 测试通过**，0 失败，`git diff --check` 通过。**上述修复与本轮新功能已由用户于 2026-11-30 在真实宿主自测（用户自报通过；仓库未收录逐项证据）。**

### 4.7 用户体验打磨与真机验收（2026-12-06 ~ 2026-12-07）

基于四屏面板用户视角评测与两项产品决策（**决策 A2**：有有效预览即可点击「一键应用」导出清单，技能安装保持可选不阻塞导出；**决策 B1**：将「允许 AI 删除（本次）+ 一键精简」从工作流页顶部移至「整理」页默认折叠的风险抽屉 `#gz-clean-prune-drawer`），完成三批体验打磨与真机增量打磨：

- **Batch 1（P0-1 / P0-2）**：工作流页聚焦「拆解工作流 → 一键整理到预览 → 确认应用」主链路，手动分步操作收纳进 `#gz-manual-actions`；清晰区分「按已保存目录匹配」（本地）与「让 AI 联网寻找补漏」（后台联网）；主视觉层去掉原始字段名、HTTP 错误码与内部协议术语，将其与探针细节统一折叠进 `<details>`。
- **Batch 2（P1-1 ~ P1-4）**：清单页支持行内直接「生成派单草稿 / 按此派发（实验性）」、删除后回填快照 id 与一键「撤销删除（恢复状态）」、剪贴板失败自动展开只读文本框、按标题/id 搜索及 `GET /api/guizhi/packs` 展开全部；整理页顶部统计卡与分段切换支持查看并搜索「工具 / 插件 / 技能」明细；场景页新增「前往工作流 →」，`POST /api/guizhi/pipeline` 支持可选 `{ title, stageIds, capabilityIds }`（空请求体 `{}` 保持向后兼容），工作流页新增覆盖提醒与「改标题另存」。
- **Batch 3（P2-1）与真机反馈 §7 打磨**：核查并测试 `dispatch.json` 终态（`done`/`timeout`/`lost`）回写；`scripts/verify.cjs` 在缺少 `git` 时输出明确警告并安全放行；刷新 `docs/assets/*.png`（含新增 `ui-packs.png`）；按真机验收建议区分删除无导出文件提示（「本无导出文件，无需清理」）、`apply` 技能结果 `existedBefore`（「新增」/「更新（重装）」）及应用多条清单明细拆解；整理根目录旧交接文档与截图至 `docs/archive/`。

| 项 | 结果 | 证据边界 |
|---|---|---|
| 四屏联动、A2 统一应用、B1 折叠风险区与双回滚幂等 | PASS | DSH Desktop `0.2.2-rc.5` 热重载 `v0.4.0` 实测；不勾选技能直接导出 `packs/*.json`，勾选技能安装写入含 `disable-model-invocation: true` 的 `SKILL.md` 并可幂等回滚 |
| 整理明细切换、场景跳工作流、自定义范围整理与覆盖提醒 | PASS | 实测插件/工具/技能三视图切换与搜索、能力点裁剪与覆盖提醒生效；无 `used30d === null` 工具数据，故空用量「未知」渲染标 `not-run` |
| 清单行直接生成草稿、15 份检索展开、删除与撤销、§7 文案/口径 | PASS | 实测历史清单行直接生成草稿、>10 份展开/收起、删除无导出清单显示「本无导出文件，无需清理」、技能区分「新增/更新（重装）」与多条明细拆解 |
| 后台 `sources` 只读派单与 `dispatch.json` 终态回写 | PASS | 实测后台会话完成后磁盘 `dispatch.json` 从 `running` 回写为 `done`（含历史遗留记录），`sources.json` 与 `packUsage.json` 保持未改 |
| 宽屏 / 536px 响应式、浅/深色主题、键盘导航与 DevTools 控制台 | PASS | 1920px 与宿主最小宽度 536px 无横向溢出；主题跟随切换、Tab/Enter 导航正常；DevTools 清空后零插件新增 `error`/`warning` |
| AI 授权删除/安装、实际 worker 派发、剪贴板拒绝态、420/264 原生宽度 | **not-run** | 生产 profile 不构造真实删除/安装/worker 派发；剪贴板正常未触发拒绝态；桌面宿主强制最小宽度 536px（静态预览已测 `light`/`dark` × `wide`/`536px`/`420px`/`264px` 共 40 项零溢出） |

**最新自动化复核**：`node scripts/verify.cjs` → 52 个 JavaScript 文件语法检查通过，**664/664 测试通过**，0 失败。

---

## 5. 关键契约（给未来维护者）

### 5.1 前缀与命名

- 插件 id：guizhi；包名：@fanyingnie/dsh-guizhi。
- 工具前缀：stow_，共 12 个业务工具（`stow_dispatch` 第 10 个、`stow_brief` 第 11 个、`stow_pack_delete` 第 12 个；另有宿主探针 `stow_probe` 为第 13 个 `stow_*`；见 §4.2-3）。
- 路由前缀：/api/guizhi，root-absolute；客户端 fetch 必须 document-relative（api/guizhi/...，宿主以 <base href="./"> 部署）。
- 路由（**18 条**，见 [routes.js](../lib/routes.js) ROUTE_PATHS）：GET state / packs / pipeline/status（3 条 GET）；POST settings / scan / scenarios / map / pack / pack-delete / gaps / preview / apply / rollback / draft / brief / dispatch / sources / pipeline（15 条 POST）。合计 3 条 GET + 15 条 POST。

### 5.2 数据根（D16 修订）

- **宿主服务优先**：`dshHomePath('guizhi')` → `profileContext.home + /guizhi`（rc.5 是否提供这些服务按 docs/host-notes.md 核对；真机落点 not-run）。
- 以上都不可用时，按 `resolveDshHome` 的 **3 级回退链**再拼 `/guizhi`（lib/host.js）：
  1. 显式 `options.home`（测试 / 嵌入方传入）；
  2. `$DSH_HOME`（纯空白视为未设）；
  3. `~/.dsh`。
- 本仓库测试与演示脚本一律显式传入 `home`，不依赖上述探测。

文件布局（1MB/文件上限，全部原子写：临时文件 + rename）：

~~~
<数据根>/scan.json          最近一次扫描（D7 scan）
<数据根>/map.json           工作流地图（D7 map，R-4A 允许 stage.tools/skills）
<数据根>/proposals.json     { items: Proposal[], generatedAt }
<数据根>/selections.json    { selected: string[], custom: string }
<数据根>/packs.json         { packs: Pack[] }（F2/R-8A：/pack 生成时存入，上限 50 条，最旧淘汰）
<数据根>/sources.json       目录源配置（可选）
<数据根>/settings.json      派单档位 { delegate: { mode: 'off' | 'force' } }（默认 off；只允许人从面板 / HTTP 改）
<数据根>/packUsage.json     每个装配清单的触达计数 { items: [{ id, built, previewed, applied, drafted, dispatched, lastUsedAt }] }（100 条上限）
<数据根>/packs/<id>.json    导出的装配清单（只有 apply 会写）
<数据根>/snapshots/<id>/    状态副本 + meta.json + packs-created.json / skills-created.json（apply 台账）+ packs-backup/ / skills-backup/（被覆盖旧包 / 旧技能的字节备份）
<数据根>/catalog/           目录缓存（index-<sha256 前16>.json）
$DSH_HOME/skills/stow-<id>/SKILL.md   高级（可选）勾选安装技能时 apply 写入（opt-in 草稿；frontmatter 默认 disable-model-invocation: true，不会被模型自动加载；rollback 删除或恢复；真机检测（修复前）：当前会话技能列表未刷新（32→32）；已加入 `skills.invalidateCache()` 刷新修复（待重启复验））
~~~

新增两个状态文档后，apply 快照的 meta.files 会包含 settings.json / packUsage.json，**回滚会一并恢复档位与计数**（设计 §5.6，有意为之）；更新前生成的旧快照不含这两个文件，restore 只覆盖快照里列出的文件，**不会删除之后新建的 settings.json / packUsage.json**（e2e 有断言）。

### 5.3 契约形状（D7 + 修订）

- map = { scenarios, custom?, stages: [{ id, title, capabilities: [{ id, title, status: have|missing|redundant, evidence: object, suggestion?: string }], tools?, skills? }] }，stage id 唯一（R-4A）；`suggestion` 是可选精简建议（v1.1 先行项）。
- pack = { version:1, id, title, createdAt, stageIds, rows:[], tools:[], skills:[], items:[], requirements:{appliesAt:'new-session',ownSession:false} }；id = pack- + sha256(title+stageIds) 前 8 hex（确定性）。
- Proposal = { id, kind: 'install'|'pack'|'skill', title, effect, evidence:{source, refs?} }。
- **装配清单提案（pack 提案，R-PACK）**：`/pack`（stow_pack_build）产出 `{ id: pack.id, kind: 'pack', title: pack.title, effect: '导出装配清单 <title>（N 个工具 / M 个技能）；应用时可选择安装工作流技能 stow-<pack.id>（默认不安装）', evidence: { source: 'map', refs: stageIds } }`（空清单时 effect 为「…；清单为空，应用时跳过技能安装」），upsert 进 proposals（同 id 原地替换、其余提案保留）；同时把生成时的完整 pack upsert 进 `packs` 状态（同 id 原地替换、上限 50 条、超出丢弃最旧并 warning，F2）；**不写 packs/ 文件、不写技能、不写 profile**。清单 tools/skills 来自 stage 声明 + 能力点 evidence 派生（S1）；空清单时响应带 `warnings`（「无工具无技能，未生成可应用内容」），仍可预览、不伪装成可应用内容。
- **packs 状态文档（F2/R-8A）**：`{ packs: Pack[] }`，每项复用 schemas.pack 严格校验；apply 只按这里存储的 pack 导出 JSON 与编译技能，不再用当前 map 重建。
- **生成范围分项（stow_pack_build.capabilityIds，T13）**：POST /pack body `{ stageIds, title, capabilityIds? }`；`capabilityIds` 只保留命中的能力点，**未选中的阶段从 `stageIds` 丢弃**；部分选择时清单不含未选阶段的阶段级工具 / 技能（只含能力点 evidence 派生）；清单 id 仍用标题 + **有效** `stageIds`；未知 id 或过滤后没有分项 → 400。地图本身不修改。
- **删除装配清单（stow_pack_delete，T13）**：POST /pack-delete body `{ packId }`；固定顺序 **validate → snapshot(tag=`delete-pack`) → write packs → write proposals → write packUsage → remove exported `<home>/packs/<packId>.json`**；`packUsage` 与导出文件删除是 best-effort（失败只 warning，状态删除仍生效）；**已安装的 `$DSH_HOME/skills/stow-<id>/SKILL.md` 故意保留**（回滚/重装由快照与 apply 负责）。响应 `{ deleted, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted, warnings? }`；错误码 `PACK_ID_INVALID`（缺 / 非法）、`PACKS_INVALID`（packs 不可用 / 形状不符）、`PACK_NOT_FOUND`（未知清单）、`PROPOSALS_INVALID`（提案不可读 / 形状不符，避免悬挂提案）；校验全部通过前不写任何状态。
- **settings（S4）：`{ delegate: { mode: 'off' | 'force' } }`，默认 `off`；缺失 → off，JSON 坏 / 形状不符 → off + warning（不抛错）；写入只接受合法值（非法 400 `SETTINGS_INVALID`），**只允许人从面板 / `POST /api/guizhi/settings` 改**，没有 agent 写工具（agent 只能从 `stow_status` 读到当前档位）。
- **packUsage（S4）**：`{ items: [{ id, built, previewed, applied, drafted, dispatched, lastUsedAt }] }`；按 pack id upsert、计数非负整数、`lastUsedAt` 可空、上限 100 条（按 lastUsedAt 淘汰 + warning）；**使用次数（UI）= applied + drafted + dispatched**；写失败只追加 warning，不影响主流程；只统计归置内触达（原生子代理 / 技能调用不可见）。
- **GET state（S4）**：`{ scan, map, proposals, selections, settings, packs: { items, total }, latestPack, sources, advice, dispatch, dispatchSupported, warnings }`；`packs.items` 是最近 10 条摘要（含 usage），**不返回完整 pack**；`packs.total` 是截断前总数；`latestPack` 是最近一份摘要或 null。
- **派单草稿（pack-aware，S2）**：POST /draft body `{ kind: 'dispatch', packId? }`；无 packId = 旧扫描草稿；有 packId 从 store('packs') 取包生成父→子结构化软载荷（标题、阶段 / 能力点、建议工具 / 技能、执行步骤、验收清单 + 固定句「只使用上述工具/技能；这是软约束」；真机实测 restrict 未缩减可见工具（67/67），草稿不承诺工具控制效果）；packId 非法 / 不存在返回 400。**S4 强制档**：必须解析到一份清单——`packId` 可省略（取最近生成的一份，解析不到 400 `PACK_REQUIRED`），不再生成扫描草稿；档位只约束归置自己的草稿入口（原生子代理 / 其他插件不受影响）。
- **执行简报（stow_brief，T8 2026-11-28）**：POST /brief body `{ packId? }`；响应 `{ packId, title, mode, text, warnings? }`。`text` 由 `lib/brief.js` 生成（纯函数、确定性、≤3000 Unicode 码点，超出按码点截断并标记；建议工具 / 技能各最多 20 个，超出写「…等共 N 个」）。**off 档（默认）必须显式 `packId`**，缺失 400 `PACK_ID_REQUIRED`；**force 档可省略**，取最近生成的一份，无清单 400 `PACK_REQUIRED`；packId 非法 / 不存在 400。**只读**：不写状态、不派发、不改变工具可见性；`stow_status` 在 force 档的 `nextAction` 会提示可用 `stow_brief` 查看执行简报。
- **worker 派发与工具面诊断（S3 实验性）**：POST /dispatch body `{ kind: 'map' | 'pack', packId?, task? }`。`kind='map'` = 旧地图拆解（单飞、可复用会话）；`kind='pack'` 需带 `packId`（强制档可省略、取最近一份），从 store('packs') 读包 → `buildPackWorkerPrompt(pack)` + allowlist → 预生成 `session-<uuid>` → `prepareWorkerToolFace(sessionId, allowTools)` → `createDispatchSession({ sessionId })` → `promptDispatchSession`。响应 `{ ok, dispatch: { kind: 'pack', sessionId, startedAt, state: 'running' }, toolFaceApplied, toolFace: { applied, prepared, requested, report: { sessionId, applied, allowed, skipped, leaked, visible, reason? } | null }, warnings }`；其中 `toolFace.report.visible` 是 restrict 后宿主实测可见工具（**真机实测 67/67，未缩减**），1s 内取不到时 report=null + warning（不伪造）；`toolFaceApplied` 只在「已 prepare 且宿主采用预生成 id」时为 true，**只表示 restrict 被调用，不表示可见工具被收紧**。缺 `sessionController` / `sessionQuery` → 503；create/prompt 失败 → 502 + `dispatch.json` 写 `state=failed`；已有 running → 409；packId 非法 / 不存在 → 400。**派单终态回写（2026-11-30）**：GET state 由会话事件派生 `done` / `timeout` / `lost` 时，若 `<数据根>/dispatch.json` 仍是准入时的 `running`，就原子写回终态（含 `finishedAt` / `error`）；回写失败只追加 warning、不影响本次读取，下次 GET 重试。响应中的 `dispatch.state` 仍以本次派生结果为准。**S4 追加**：强制档下 `kind='map'` → 400 `FORCE_REQUIRES_PACK`，`kind='pack'` 省略 `packId` 取最近一份（无清单 400 `PACK_REQUIRED`）；`task` 仅 `kind='pack'` 可用（trim 后为空视为未给；最长 2000 Unicode 码点，超出按码点截断 + warning），`kind='map'` 携带 → 400 `TASK_ONLY_FOR_PACK`；worker prompt 在「## 装配清单」之前插入「## 具体任务」段，未给 task 时与旧 prompt 逐字节一致。
- scan = { plugins, tools[{name,description,owners[],used30d:number|null,lastUsedAt}], skills, totals{plugins,tools,skills,unusedTools}, warnings, generatedAt }；用量未知时 used30d=null 且 unusedTools 只统计已知 0。
- preview 的 hash = sha256(canonical JSON(选中 items 的 id/kind/title/effect))。
- advice = { items: [{ stageId, capabilityId, title, text, hint, source: 'map'|'derived' }] }：GET state 的派生视图，不落盘；`capability.suggestion` 优先，否则只为 redundant 能力点按 evidence + scan 自动归纳（用量未知不写 0，0 次不代表无用）。

### 5.4 v1 行为裁决（写代码前先读）

- **/pack 只生成提案，不落盘**（R-PACK）：读已保存地图 → buildPack → 把生成时的 pack upsert 进 `packs` 状态、把一条 kind=pack 提案 upsert 进 proposals；同 id 原地替换（幂等，不重复追加），其余提案/pack 保留；不写 packs/、不写 profile。返回 {pack, proposal}（F2：proposals 与 packs 都先校验再写，坏文档不覆盖）。
- **/pack 分项裁剪（T13）**：`capabilityIds` 可选；只保留命中能力点、未选阶段丢弃；未知 id / 过滤后无分项 400；部分选择不含阶段级工具 / 技能；清单 id 用有效 `stageIds`（勾选变化会得到不同清单）。
- **删除装配清单（T13）**：`stow_pack_delete` 先快照（tag=`delete-pack`）再删 packs / 提案 / 用量 / 导出 JSON；已装 SKILL.md 保留；用量 / 导出删除失败只 warning；错误码见 §5.3。
- **apply 默认只导出 pack 文件；工作流技能是高级（可选）草稿（S2 opt-in，T9 收进 details 折叠区）**：kind install/skill 提案只给 warning、绝不写 profile（D7）。apply 的 kind=pack 分支**从 `packs` 状态读取提案 id 对应的 pack**（R-8A，缺失 → 400 PACK_NOT_FOUND，绝不用当前 map 重建），默认只 exportPack（响应 `skills: []`）；只有 HTTP body `installSkill === true`（路由把 `skillsHome` 传给 apply）时才把非空 pack 编译为 `$DSH_HOME/skills/stow-<id>/SKILL.md`：`skillsHome = dirname(数据根)/skills`，写入前校验 skills 根目录类型、目标路径与名字（kebab-case），空 pack 跳过并给可读 warning；`installSkill` 非布尔 → 400 `INSTALL_SKILL_INVALID`；技能根不可用 / 写失败仍是 200 + warning（装配清单已导出，不把已完成的导出伪装成失败）。写盘顺序：先快照 → 对要被覆盖的旧包 / 旧技能把旧字节备份到 `snapshots/<id>/packs-backup/` / `skills-backup/<name>/` 并写台账 `packs-created.json` / `skills-created.json` → 再 exportPack 与写 SKILL.md（R-6A/R-6B/S2：崩溃或写失败都可恢复/回滚）。中途失败：删除本次新建文件、恢复已覆盖文件的备份、台账收敛为仍需回滚的条目（全部清理干净则删台账），错误带 snapshotId。面板上技能安装收在工作流操作区 `details`「高级（可选）：把清单编译成工作流技能」里，默认不勾选；生成的 SKILL.md frontmatter 默认 `disable-model-invocation: true`，**不会被模型自动加载**，要启用需手改 + 新会话 / 重启；**默认交接产物仍是 `packs/<id>.json`**。
- **一键整理只到预览**（pipeline，S1）：先读取已有 scan，通过 `schemas.scan` 校验就复用并将 scan 步骤标为 `skip`，不重复访问宿主清单或会话日志；缺失、不可读或无效时才调用 `/scan` 同一实现补扫。首写前先 `store.snapshot('before-pipeline')`（在任何状态写之前）；成功响应 `{ steps: [scan, gaps, pack, preview], scan, gaps, pack, preview: { hash, itemCount, items }, snapshotId, warnings }`，其中 `items` 与 `/preview` 同源同形状，面板可直接把本次条目 id 交给 `/apply`，无需重复请求预览——**没有 apply 字段、不写 `packs/` 文件**；空清单时 pack 步骤 `status: 'warn'` 并追加 warning；快照之后任一步失败会带 snapshotId 返回，供回滚。面板进度请求必须走 `api/guizhi/pipeline/status`，POST 后立即开始并逐次串行轮询，不用不存在的 `pipelineStatus`。
- **rollback（S2）** = 按台账把 `existedBefore:true` 的文件恢复成备份字节、`existedBefore:false` 的本次新建文件删除（缺失跳过）；包路径限定 `<数据根>/packs`，技能路径限定 `$DSH_HOME/skills` 下的 `<name>/SKILL.md`（台账路径必须与 name 对得上，防止被篡改的台账指向别处）。顺序：先恢复技能 → 再恢复包文件 → 最后 store.restore；重复回滚幂等。旧快照没有 `skills-created.json` 视为未装技能、只回滚包；带技能台账但调用方没给 skillsHome 会明确报错，不假装已回滚。错误映射（F7）：快照不存在/非法 id → 404 `ROLLBACK_FAILED`；快照存在但恢复 I/O 失败 → 500 `ROLLBACK_RESTORE_FAILED`。
- **gaps 无地图 = 400 NO_MAP 且不写 proposals**（R-7A）；目录不可达 fail-open 返回 items [] + error，仍写 proposals。
- **档位与派发任务（S4，2026-11-28）**：settings 每次调用即时读取（改档不需要重启，工具描述仍静态）；force 只改归置自己的 `/draft` 与 `/dispatch` 输出与默认参数：`/draft` 必须解析到清单（无则 400 `PACK_REQUIRED`，不再生成扫描草稿）、`/dispatch` 只接受 `kind='pack'`（`kind='map'` 400 `FORCE_REQUIRES_PACK`）、`stow_status` 增加 `delegateMode` / `latestPack` / `nextAction`；**原生 subagent / 其他插件 / 关闭档旧行为不受影响**。`stow_dispatch.task` 只服务 `kind='pack'` 的 worker prompt（2000 码点截断 + warning；`kind='map'` 400 `TASK_ONLY_FOR_PACK`）。`stow_brief` 是常驻只读通道（关闭 / 强制都可用），**不在档位约束内**——档位只管 `/draft` 与 `/dispatch` 准入。
- **使用计数（S4）**：五个计数点（`/pack`=built、`/preview`=previewed、`/apply`=applied、`/draft`=drafted、`/dispatch kind='pack'` 成功准入=dispatched，409/502 不算）；`packUsage` 已加入 `STATE_NAMES`，apply 快照包含它，**回滚会恢复计数**；旧快照不含新文件时 restore 不删除当前文件。
- **已知接缝（v1 接受）**：再次执行「查缺补漏」时，目录来源的安装提案会整体替换旧的目录提案；/pack 生成的 pack 提案会保留（S1 起 gaps 改为合并）。重新点「生成装配清单」仍可幂等补回（同 id 原地替换）。
- **精简建议只建议不执行**（v1.1 先行）：GET state 附带 advice（纯视图，不写状态）；地图里 `capability.suggestion` 优先，否则冗余能力点按证据与扫描用量自动归纳；不自动停用/卸载/安装任何东西，也不生成可应用提案（留给 v1.1）。
- **v1 不写 profile、不改预设**；普通链路不调 restrict / 不挂 agent 钩子。**S3 例外（实验性）**：仅 `kind='pack'` 派发会注册 `agent/created` / `agent/disposed` 钩子并尝试 `agent.ctx.tools.restrict({ allow })`，宿主不支持即降级为软约束 + warning；真机实测 restrict 未缩减可见工具（67/67）；写盘只落在数据根与 `$DSH_HOME/skills/stow-*`；不调模型 API；外部目录数据只当数据，schema 校验 + 缓存 + fail-open。
- D11：**只有 lib/index.js 可以 import @deepseek-ai/dsh-tools**；测试不得 import lib/index.js。

### 5.5 验证命令

~~~bash
node --test test/e2e.test.js     # 全链路验收（真实 /pack 提案入口 + R-6B/R-8A + S2 默认只导出 / opt-in 技能安装 / 回滚 + S4 计数 / force 档 / 旧快照安全）：13/13 通过
node --test test/*.test.js       # 全量：664/664 通过
node --check lib/apply.js && node --check lib/routes.js && node --check lib/host.js && node --check lib/http.js && node --check lib/index.js && node --check client.js
~~~
11. **（S3 实验性）worker 工具面诊断已真机实测**：`agent/created` → `agent.ctx.tools.restrict({ allow })` 在 DSH 0.2.2-rc.5 上调用成功，但 worker 实际可见工具仍为 67/67（未缩减；`report.visible` / `leaked` 为诊断证据）；`restrictableNames` 可见性、宿主是否采用预生成会话 id 仍以契约核对为准。v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降；验收看 `report.visible` / worker 实际工具列表（§4.2-11），不要只看 `toolFaceApplied`。

---

## 6. 已知缺口 / issue 列表（v1 不阻塞，交后续分诊）

1. **没有扫描缓存**：§11 #1 的「第二次缓存后更快」不满足；面板靠读 scan.json 呈现，不重复扫描。真机耗时需在宿主内复测。
2. **§11 #5 与 §2.1 的设计承诺多数未实现**：工具可见性控制（S3 只做到工具面诊断，真机未缩减可见工具）与其余项统一列入 v1.1 backlog（计划未排期，不是 v1 缺陷；逐条裁决见 §2.1）。
3. **§11 #4 插件行安装未实现**：v1 按 D7 不安装插件、不写 profile，插件行安装与「新会话 / 重启」提示留 v1.1。工作流技能安装已由 S2 实现，但改为 **opt-in**（默认只导出，勾选才装；§2 #3/#4），且**真机检测（修复前）：当前会话未刷新（32→32），已加入 `skills.invalidateCache()` 刷新修复（待重启复验）**。
4. **归因覆盖 38/88**：静态归因受 200 文件 / 1MB / 仅 npm 插件限制；无法归因的工具汇总一条 warning，不虚构来源。
5. **无宿主冒烟中 skills 服务不可用**：技能数只能用文件系统旁证（10），真机需以 skills 服务为准。
6. **真机未验证项**：安装、重启、面板四屏（含第四屏「清单」）与档位控件渲染（API/settings 落盘已于 2026-11-28 回填）、12 工具注册、路由挂载、≥20 插件宿主内扫描、「生成装配清单→预览→应用→回滚」真机闭环（默认只导出 JSON + 高级（可选）技能草稿两条分支）、**worker 实际可见工具（已实测 restrict 未缩减：67/67；worker 是否遵守软约束、面板展示仍 not-run）**、**`stow_brief` 与清单行「复制执行简报」、技能安装「高级（可选）」折叠区（本会话插件是启动时加载的旧代码，需重启后验收）**、**生成范围分项 / 查看分项 / 删除二次确认（本会话插件是启动时加载的旧代码，需重启后验收）**、**技能新会话可见性（refresh 修复 + 磁盘补扫待重启复验）**、录屏、用户测试（见 §4；worker 工具面诊断手动步骤 §4.2-11，S4 手动步骤 §4.2-12/13/14，执行简报 §4.2-15，T13/T14 手动步骤 §4.2-16/17/18）。
7. **（S1/S2/S3 均已更新文案；2026-11-28 口径重构）** 面板「生成装配清单」结果文案：标题为「已生成装配清单提案（等待预览/应用）」，删除空的「路径：」行；提示「应用时默认只导出 packs/<id>.json；勾选「应用时安装工作流技能」时才写 $DSH_HOME/skills/stow-<id>/SKILL.md（frontmatter 默认 disable-model-invocation: true，不进模型技能目录；可回滚）」。工作流操作区新增默认不勾选的安装复选框；「应用」结果卡空 skills 分两种提示（未勾选 / 勾选但为空）；「生成派单草稿」带最近 pack id，draft 卡提示父→子软约束、不改变实际可见工具。pack 结果卡渲染空清单 warnings；一键整理结果卡只展示预览条数 / hash / 快照 id，仍是到预览即止。S3 的「派发 worker（实验性）」结果卡展示 worker 会话 / toolFaceApplied 只说明 restrict 被调用 / toolFace.report.visible 实测可见工具与 allowed-skipped-leaked 计数 / report 为 null 时不伪造 / 真机 67/67 未缩减与不承诺项 + warnings；技能探针文案；本轮补磁盘技能补扫说明（host 优先、按 name 去重）；产品口径改为质量调整效率。静态同步测试锁住 12 工具（第 10 个 dispatch / 第 11 个 brief / 第 12 个 pack_delete）、dispatch pack body、探针结论、report.visible 与 report=null 分支、测试计数一致性与禁令措辞；T8/T9 后锁「复制执行简报」与「高级（可选）」折叠区文案，T13/T14 后锁生成范围 / 查看分项 / 删除二次确认文案。
8. **（S1 已修复）「查缺补漏」不再覆盖 pack 提案**：gaps 改为合并——目录来源的安装提案替换旧的目录提案，/pack 生成的 pack 提案保留；不再需要演示时反复补回提案。
9. **真实公共目录源格式已核验三个源（2026-11-27）**：dshopen / jsDelivr / awesome 源站均为 `{format:1, plugins:[...]}`，`title` / `description` 为 `{en,zh}` 本地化对象（parseFormat1 已支持，见 test/catalog.test.js 本地化用例）；`dshmarket.com/index.json` 本次超时未确认。解析失败仍 fail-open 返回明确 error，不会假装没有缺口。
10. **（S2 opt-in，T9 降级为高级（可选）草稿）技能安装**：apply 默认只导出 `packs/<id>.json`（默认交接产物）；只有 `installSkill:true` 才把非空 pack 编译为确定性 SKILL.md（lib/skillpack.js：阶段 / 能力点、建议工具与技能、执行步骤、验收清单；frontmatter 默认 `disable-model-invocation: true`），安装到 `$DSH_HOME/skills/stow-<id>/SKILL.md`；台账 `skills-created.json` + 备份 `skills-backup/`，rollback 删除/恢复；client「应用」结果卡展示 payload.skills（未勾选为空 → 提示本次只导出；勾选但为空 → 提示清单为空或技能目录不可用）。空清单跳过技能安装；技能根不可用 / 写失败仍 200 + warning。真机技能探针：写入后当前会话技能列表未刷新（32→32），新会话 / 重启后是否可见 not-run（§4.2-8）。面板上收在 `details`「高级（可选）：把清单编译成工作流技能」折叠区，默认不勾选；frontmatter 默认 `disable-model-invocation: true`，**不会被模型自动加载**，要启用需手改 + 新会话 / 重启；默认交接产物仍是 JSON 导出。
11. **（S4 已部分回填）第四屏清单与档位真机**：API/工具层已实测（GET state 新形状、settings.json 落盘、off/force 行为、真实 pack+task 派发与工具面诊断、packUsage 计数，见 §4.3）；**面板渲染已由用户截图验收（2026-11-28 22:42）**；agent 浏览器仍受 `dsh web` 认证隔离，无法自动截图。
12. **（S4 边界）强制只覆盖归置入口**：档位只约束归置自己的 `/draft` 与 `/dispatch`；原生 subagent、其他插件与关闭档旧行为不受影响，也不改工具描述文本（注册后不可热改）；真正的全局强制要等宿主钩子（v-next）。
13. **（S4 边界）计数只覆盖归置内触达**：使用次数来自归置五个计数点（生成 / 预览 / 应用 / 草稿 / 派发），原生子代理 / 技能调用不可见；「使用 0 次」不代表没用过，未知不写 0；`packUsage` 上限 100 条、写失败只 warning；回滚会恢复计数（有意为之）。
14. **（外部代码审查 2026-11-28）**：P1 面板写路由 CSRF / 围栏回退已修（`lib/http.js`：围栏拒绝终局 + 同源 + JSON Content-Type，新增 4 条 http 用例）；P3 `stow_status.usageUnknown` 零工具口径、路由数量注释已修；P2（catalog 拉取边界、preview 指纹、dispatch 轮询、回滚台账 realpath）与 P3 原子写等仍待排期。完整报告在审查工作区 `scratch/gh-review-20261128/reports/dsh-guizhi.md`，不随仓库分发。T8–T11 后全量 592/592、T13/T14 后 618/618、发布前审查修复后 620/620、0.3.1 补齐审查遗留项后 **624/624** 绿；`stow_brief` 与技能安装「高级（可选）」折叠区、生成范围分项、查看分项、删除二次确认均已实现（真机 not-run，见 §4.2-15/16/17/18）。
