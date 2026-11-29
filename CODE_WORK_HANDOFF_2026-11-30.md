# 归置（Stow）续作交接：Code + Work 协作

> 原交接时间：2026-11-30 03:37（Asia/Shanghai）；续作回填：2026-11-30
> 工作区：`F:\工作区\dsh-guizhi`
> 分支：`v1`；HEAD：`1848de0`；本地领先 `origin/v1` 两个提交
> 状态：**暂停时的断点已闭合；实现、自动化测试与静态预览验收完成。未提交、未推送、未发布；真实 DSH 宿主复验仍为 not-run。**
> 本交接优先于 `NEXT_SESSION_HANDOFF.md` 和 `ACCEPTANCE_HANDOFF_2026-11-30.md` 中的旧任务顺序；后两份仅作历史证据。

## 0. 最新续作结果（优先于下文暂停记录）

- 以续作时的最新文件系统为准，没有重做或回退此前的一键整理状态链、扫描复用、进度条，以及 Code 已继续加入的候选安装授权和一键精简。
- `buildSourceScoutPrompt()` 已导出并接入 `sources` 独立后台派发；客户端入口、结果反馈、只读／单次安装授权、成功与失败记录、测试和静态预览均已闭合。
- 顶部与高级区技能安装勾选共用状态；一键整理前、应用成功后均复位；普通「应用」不被该勾选禁用。
- `prune` 一键精简保留显式单次 `allowDelete=true` 授权，默认禁用，成功派单后复位；`sources` / `prune` 均不进入 `stow_dispatch` 工具 schema。
- 聚焦测试实际 **262/262** 通过；完整 `scripts/verify.cjs` 实际 **646/646** 通过，**51 个 JavaScript 文件**语法检查通过，`git diff --check` 通过。
- 静态预览实测：两处技能勾选同步、一键应用启用与复位、普通应用独立可用、重新整理复位、目录源只读／授权示例反馈、精简授权复位；宽面板、420px、264px 无横向溢出。
- 上述浏览器结果只针对 `docs/ui-preview.html` 示例页，不代表真实后台联网、安装、删除或 DSH 宿主行为。真实宿主仍按 `docs/DEMO.md` §4.2-9/19/20 验收并回填。
- 下文保留暂停时的原始需求与实现说明作历史上下文；其中「尚未导出」「尚未补上」「通过数量未知」等描述已被本节取代。

## 1. 用户最新需求与明确纠正

### 1.1 一键应用旁的勾选，就是「应用时安装工作流技能」

用户明确纠正：**不是新增“我已查看预览”确认框，不要引入 `quickApplyConfirmed` 之类的状态。**

目标交互：

1. 「一键整理」成功并持有本次有效预览后，顶部出现：
   - 复选框「应用时安装工作流技能」；
   - 「一键应用」按钮。
2. 复选框与下方高级区现有复选框共用 `installSkill` 状态和 `onInstallSkillChange`，不做两套逻辑。
3. 未勾选时，顶部「一键应用」禁用；勾选后才可点击。
4. 顶部一键应用会复用现有 `/apply`，因此会导出清单并安装工作流技能，写入前仍有快照、可回滚。
5. 下方普通「应用」保持原逻辑：**不被这个勾选禁用**；未勾选时仍可只导出清单 JSON。
6. 每次重新「一键整理」时重置 `installSkill=false`，避免沿用上轮选择；应用成功后也回到 `false`。

### 1.2 目录源旁增加「让 AI 找目录源」

已跟用户明确采用安全方案，不要改成自动写配置：

- 点击后交给本机后台 Agent 联网检索、访问并筛选适合当前工作流的 format-1 目录候选。
- **只返回候选建议；不自动保存目录源、不安装插件或技能、不写文件、不改 profile。**
- 后台完成后，用户显式点「查看后台会话」，复制候选 URL，再回面板自行粘贴并保存。
- 按钮常驻目录源区域，作为目录不合适或资源不足时的主动备选；不做自动“资源不足”检测。
- 不做“复制一段提示词”的假功能，必须复用现有后台 Session 派发链。
- 宿主不支持后台会话时禁用并给出既有可读原因；不得自动打开或切换会话。

## 2. 暂停时已经落下的新改动（未闭合）

以下只指本轮暂停前最后几项编辑，不包括此前已经完成的大量工作区改动。

### `client.js`

`renderQuickPipeline()` 已改为：

- 新增 `id: 'gz-quick-install-skill'` 的复选框；
- 绑定现有 `installSkill` / `onInstallSkillChange`；
- 「一键应用」使用 `disabled: busy || !installSkill`；
- 文案说明勾选后会导出清单并安装技能，普通「应用」用于只导出清单。

仍待补：

- `onPipeline()` 发起前 `setInstallSkill(false)`；
- `onApply()` 成功后 `setInstallSkill(false)`；
- `.gz-quick-skill-optin` 样式及静态预览同步；
- 实际浏览器验收。

### `lib/dispatch.js`

已新增：

```js
export const DISPATCH_KIND_SOURCES = 'sources'
```

尚未新增 `buildSourceScoutPrompt()`，也尚未接入任何 sources 行为。

### `lib/routes.js`

导入列表已新增：

```js
DISPATCH_KIND_SOURCES,
buildSourceScoutPrompt,
```

但 `runDispatch()` 仍只接受 `map` / `pack`。由于被导入函数尚不存在，当前模块加载会失败。不要只删掉导入来掩盖需求；应完成后端实现，除非用户另行决定撤回本需求。

### `test/client-sync.test.js`

快捷整理用例已扩展，锁定：

- 顶部技能安装复选框；
- `disabled: busy || !installSkill`；
- 复用 `installSkill` 状态；
- pipeline 开始和 apply 成功后的重置；
- 普通「应用」不被安装勾选禁用。

其中重置相关断言目前尚未被实现满足。

### `test/dispatch.test.js`

导入列表已新增 `DISPATCH_KIND_SOURCES` 和 `buildSourceScoutPrompt`，对应常量、prompt 与行为断言尚未补齐。

## 3. 推荐续作实现（Code 负责）

### 3.1 先闭合技能安装勾选

位置参考：

- `client.js`：`onPipeline()` 约 1473 行；`onApply()` 约 1605 行；`renderQuickPipeline()` 当前约 2955 行。
- 保持 `onApply()` 的请求体：`installSkill: installSkill === true`。
- 不改普通「应用」的 disabled 条件。
- 可复用 `.gz-skill-optin`，补 `.gz-quick-skill-optin{flex:1 1 240px;min-width:0}`，让宽面板同一行排列、窄面板自然换行。

### 3.2 在 `lib/dispatch.js` 增加 sources prompt

建议导出：

```js
buildSourceScoutPrompt({ selections, map, sources })
```

prompt 至少携带：

- 已保存内置场景与自定义需求；
- 工作流阶段 / 能力点摘要（没有地图时明确写尚未保存，仍允许按场景研究）；
- 当前目录 URL（有则提供，没有则写未配置）。

要求后台 Agent：

- 使用自己的联网搜索和网页读取能力，实际访问候选，而不是凭搜索摘要猜测；
- 候选必须是可公开访问的 http(s) JSON，根形状为 `{ format: 1, plugins: [...] }`；
- 返回 1–3 个候选，分别写 URL、实际访问结果、能确认的条目信息、与当前工作流的匹配理由、来源与供应链风险；
- 找不到就明确说找不到，不编造 URL、数量或可访问性；
- 只读研究，不保存、不写文件、不安装、不改 profile，不调用任何写入工具。

### 3.3 在 `runDispatch()` 接入 `kind='sources'`

位置：`lib/routes.js` 当前约 1915–2135 行。

建议保持最小分支：

- 接受 `map` / `pack` / `sources`，错误文案同步。
- `force` 档仍拒绝 `map`（`FORCE_REQUIRES_PACK`），但允许独立的只读 `sources` 研究。
- `task` 仍只允许 `pack`。
- sources 从状态读取 `selections`、`map`、`sources`，空场景和空地图也可派发。
- sources 不复用 map/pack 会话，创建独立后台 Session。
- 成功与失败记录都保留 `kind: 'sources'`。
- sources 不准备工具面、不调用 restrict、不增加 packUsage。
- 保持单飞与上一单 unreadable 防重复派发逻辑。
- **路由仍为 17 条、业务工具仍为 12 个。**
- `stow_dispatch` 工具 schema 仍只暴露 `map` / `pack`；`sources` 仅作为面板专用 HTTP 分支，不扩大 Agent 自主写操作入口。

### 3.4 客户端 sources 入口

位置参考：

- `renderSources()` 约 1343 行；
- `dispatchLabel()` 约 1733 行；
- `onDispatch()` 约 1746 行；
- `renderDispatchStatus()` 约 1870 行；
- `renderMap()` 中目录源后已经紧跟 `renderDispatchStatus()`。

建议：

- 新增 `onDispatchSources()`，复用 `runAction` + `apiRequest('dispatch', { method: 'POST', body: { kind: 'sources' } })`。
- 动作名可用「AI 目录源搜索派单」，避免刚准入就误报“搜索完成”。
- 按钮 `id: 'gz-source-scout'`，文案「让 AI 找目录源」；派发期间、后台 running、宿主不支持时禁用。
- 常驻说明：「只返回候选，不自动保存或安装；完成后打开后台会话复制 URL，再自行粘贴保存。」
- `dispatchLabel()` 对 `kind: 'sources'` 加「AI 目录源搜索」前缀，map/pack 原文不变。
- `openSession` 只能继续出现在显式点击处理里。

## 4. 测试与静态预览续作

### 自动化测试

尽量扩展现有用例，避免无意义的测试总数漂移；此前基线为 630 个。

- `test/client-sync.test.js`：补齐 sources 按钮、请求 kind、只读边界、显式打开后台会话的源码契约。
- `test/dispatch.test.js`：常量与 prompt 关键要求。
- `test/routes.test.js`：
  - sources 在空场景 / 空地图也可成功派发；
  - prompt 含 format-1 核验与禁止写入；
  - 记录 `kind='sources'`；
  - 不写 `sources` 状态、不增加 packUsage；
  - force 下 sources 允许、map 仍 `FORCE_REQUIRES_PACK`；
  - 必要时覆盖失败记录 kind。

### 静态预览

`docs/ui-preview.html` 尚未同步本轮最新需求。该行很长，务必定点替换，不做宽泛全文重写。

需要加入：

- 默认未勾选的「应用时安装工作流技能」与禁用的一键应用；勾选后启用，并与高级区示例复选框同步。
- 「让 AI 找目录源」及只读说明。
- 静态按钮必须有示例反馈，但不得伪装成真实后台派发或真实应用。
- 宽面板与 420px / 264px 容器不得横向溢出。

## 5. Code + Work 推荐协作方式

### Code：实现与自动化证据

1. 先读 `git status --short --branch` 和本交接点名的 diff，确认没有别人继续改动。
2. 按第 2–4 节闭合实现，不回退已有工作。
3. 运行聚焦测试、语法检查和全量验证，记录真实输出。
4. 不提交、不推送、不发版，除非用户另行明确要求。
5. 给 Work 留下简短接续信息：改动文件、测试数量、未验证项。

### Work：浏览器验收与证据回填

1. 等 Code 完成当前写入后再操作，**不要两边同时编辑同一批文件**。
2. 用户已有 Kimi 管理的 `http://localhost:7100/` 静态预览；不要停止该服务。
3. 如需浏览器工具，先用 `InAppBrowser.list_tabs` 重新解析标签，不信任旧上下文中的 tabId。
4. 实测：
   - 未勾选时一键应用禁用，勾选后启用；
   - 高级区与顶部勾选状态一致；
   - 重新一键整理后勾选复位；
   - AI 目录源按钮有明确示例反馈；
   - 420px / 264px 无横向溢出。
5. 更新 `README.md` / `docs/DEMO.md`，只写实际证据；真实 DSH 宿主未复验的项目继续标 `not-run`。
6. 如需自起临时预览服务，结束前关闭；不要关闭用户现有 Kimi 管理预览。

### 真实 DSH 验收

- 需要用户重新加载 / 重启宿主后进行，不把静态预览当成真实 DSH 证据。
- 验证一键应用确实导出并安装技能、可回滚；普通应用仍可只导出。
- 验证 sources 真正创建后台会话、Agent 实际联网并只给候选；目录源文件不被自动修改。
- 未经真实执行，不宣称这些项目 PASS。

## 6. 暂停前已有成果（不要重做，也不要误当当前验证）

以下在本轮最后几项未闭合编辑之前已经完成：

- 一键整理到预览、同源 `preview.items`、旧预览失效与直接应用链已闭合；P0 核心链路已有真实 DSH 验收记录，详见 `ACCEPTANCE_HANDOFF_2026-11-30.md` 和 `docs/DEMO.md` §4.4。
- 一键整理复用有效扫描，没有或无效时才重新扫描。
- 进度请求已修正为 `api/guizhi/pipeline/status`，串行轮询真实状态。
- 宽屏四阶段横向步骤条、窄屏圆环回退、扫描「已复用」状态已加入真实客户端和静态预览。
- 当时实测：630/630 测试通过、51 个 JavaScript 文件语法检查通过、`git diff --check` 通过。
- 当时浏览器实测：横向填充 55%、过渡 0.24s、减少动画模式 1e-05s，420px / 264px 无横向溢出。

**这些结果早于本轮最后的未闭合编辑。续作后必须重新跑全量验证；最新视觉和本轮新功能的真实 DSH 验收仍是 not-run。**

## 7. 暂停时工作区清单

`git status --short --branch` 实测：

```text
## v1...origin/v1 [ahead 2]
 M README.md
 M client.js
 M docs/DEMO.md
 M docs/ui-preview.html
 M lib/dispatch.js
 M lib/routes.js
 M package.json
 M test/client-sync.test.js
 M test/dispatch.test.js
 M test/e2e.test.js
 M test/routes.test.js
?? .agents/
?? ACCEPTANCE_HANDOFF_2026-11-30.md
?? NEXT_SESSION_HANDOFF.md
?? attachment-code-question.png
（验收截图未入库：含本机工作区/会话名称，已按隐私要求从仓库与 git 历史移除）
?? p0-context.png
?? progress-feedback.png
?? progress-steps-feedback.png
?? scripts/verify.cjs
```

另有本文件 `CODE_WORK_HANDOFF_2026-11-30.md`，是在上述状态核对后新建的交接文档。

- 当前 tracked diff 汇总（不含本交接文件）：11 个文件，约 461 行新增、47 行删除。
- 保留全部未跟踪材料，不要清理或误提交；尤其保留 `.agents/`、验收截图、既有交接和 `scripts/verify.cjs`。
- 不执行 `git reset` / `rebase` / `push`；不要回退 `d7decad` 或 `1848de0`。

## 8. 续作完成后的验证命令

先确认模块导入已闭合，再运行：

```bash
node --check client.js && node --check lib/dispatch.js && node --check lib/routes.js
node --test test/client-sync.test.js && node --test test/dispatch.test.js && node --test test/routes.test.js
npm run verify
git diff --check && git status --short --branch && git diff --stat
```

完成判据：

- 当前模块可加载，聚焦测试与全量测试真实通过；
- 顶部技能勾选与一键应用行为符合第 1.1 节；
- sources 后台派发真实存在且只读，不自动保存；
- 静态预览交互和窄屏布局经 Work 实测；
- README / DEMO 与实际证据一致；
- 未提交、未推送，真实 DSH 未跑项仍明确标为 not-run。
