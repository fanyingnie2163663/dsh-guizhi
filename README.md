<p align="center">
  <img src="icon.svg" width="72" height="72" alt="归置 Stow" />
</p>

<h1 align="center">归置 · Stow</h1>

<p align="center"><b>看清你装了什么，按你的工作流归置成可交接的装配清单与软派单载荷。</b></p>

<p align="center">
  <a href="https://github.com/fanyingnie2163663/dsh-guizhi/actions"><img src="https://img.shields.io/badge/tests-649%20passing-2ea44f" alt="tests"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A524.9-339933" alt="node">
  <img src="https://img.shields.io/badge/DSH-%E2%89%A50.2.2-4d6bfe" alt="dsh">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="license">
  <img src="https://img.shields.io/badge/status-v0.4.0-8b5cf6" alt="status">
</p>

<p align="center">
  <a href="#参与与支持">参与与支持</a> ·
  <a href="#它解决什么">它解决什么</a> ·
  <a href="#效率口径质量调整效率">效率口径</a> ·
  <a href="#四屏面板">四屏面板</a> ·
  <a href="#安装">安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#数据与隐私">数据与隐私</a> ·
  <a href="#开发">开发</a>
</p>

---

**归置（Stow）** 是一个 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai) 插件：只读盘点本机已装的 **插件 / 技能 / 工具** 与近 30 天用量，按你的工作流拆成阶段、标出**缺口与冗余**，整理成**可交接的装配清单**（一份 JSON 声明：阶段 / 工具 / 技能 / 建议）、**软派单载荷**与只读的**执行简报**（`stow_brief`）——装配清单还可按阶段 / 能力点**分项裁剪**，删除时先建快照可回滚；减少重复、冲突与无关能力干扰，提高任务质量与一致性。它**不以 token 成本为卖点**：当前工具可见量不变，也不承诺 token 成本下降（口径见 [效率口径：质量调整效率](#效率口径质量调整效率)）。应用时默认只导出装配清单（`packs/<id>.json`，默认交接产物）；把清单编译成工作流技能是**高级（可选）草稿**（展开高级折叠区并勾选「应用时安装工作流技能」才写 `$DSH_HOME/skills/stow-<id>/SKILL.md`，frontmatter 默认 `disable-model-invocation: true`，不会被模型自动加载）。v1 的装配清单与派单仍是**声明 + 软约束**：归置自身不安装插件、不改 profile；面板另有默认只读的后台 AI 分支——「让 AI 查缺补漏」只有本次显式勾选才授权它使用宿主现有安装能力，「一键精简」只有本次显式勾选才授权删除，授权派单后即复位，归置不自动安装或删除任何东西。S3 起可实验性派发 worker 并回传**工具面诊断**，但真机实测 restrict 调用成功而 worker 实际可见工具仍为 **67/67**（未缩减），因此 v1 **不承诺工具面隔离、不承诺严格 N 个工具、不承诺 token 成本下降**。任何写操作都先预览、写快照、可回滚。它不改你的预设、不做团队编排、不做插件市场。

> 工欲善其事，必先利其器。—— 先归置，再开工。

## 参与与支持

- **欢迎 PR**：bug 修复、文档修正、新的场景与公共目录源，以及 [状态与已知限制](#状态与已知限制) 里 v1.1 backlog 的任何一项都欢迎。较大的改动建议先开 issue 对一下方向；提交前跑一遍 `node --test test/*.test.js`（649 个测试），保持全绿。
- **点个 Star**：如果归置帮你理清了插件、工具和技能，欢迎给 [fanyingnie2163663/dsh-guizhi](https://github.com/fanyingnie2163663/dsh-guizhi) 点个 ⭐。对这类小工具来说，star 是「继续维护」最直接的信号，也能让更多需要它的人发现它。
- **反馈问题**：用 [GitHub Issues](https://github.com/fanyingnie2163663/dsh-guizhi/issues) 提，附上 DSH 版本、`node -v`、复现步骤和截图更好；真机验收清单见 [`docs/DEMO.md`](docs/DEMO.md) §4。

## 四屏面板

![左侧栏入口与归置面板总览](docs/assets/ui-overview.png)

> 上图为三屏版本的界面截图存档；第四屏「清单」与档位控件已由用户于 2026-11-28 22:42 肉眼验收（仓库未收录第四屏截图）。2026-11-30 真实宿主复验：宽面板（1936×1096）四屏与本轮新增控件显示正常；宿主机窗口最小宽度为 536px，420px / 264px 窄宽在桌面宿主无法呈现（宿主窗口最小宽度 536px），用户已另行自测（用户自报通过；仓库未收录截图）。T9/T13/T14 新增的简报 / 分项 / 删除客户端也由用户自测（用户自报通过；未收录证据）。
>
> **视觉刷新（2026-11-30，v0.4.0）**：把面板收成「安静、清晰的本地工作台」——低饱和中性色 + 蓝色强调、细分隔线与留白，减少胶囊 / 阴影 / 吸底操作区；新增整理页工具搜索与空态、页签图标与方向键 / Home / End 切换、场景卡（标题 + 说明 + 勾选）、清单元数据标签 / 数值分栏，工作流操作区改为正常文档流（不再吸底遮挡目录源与结果卡）。四屏结构、业务逻辑与全部边界口径未变。本轮**美工（视觉与交互刷新）使用 Kimi 3.1 Pro 完成**。上方截图仍是刷新前存档，最新视觉见下方静态预览（`npm run dev`）；2026-11-30 真实宿主复验确认宽面板显示正常，新截图待补。

**入口**：DSH 左侧栏面板列表里的「归置」行（排在「定时」之后、「技能中心」之前，`PANEL_ORDER 20`；hover 由 shell 显示「归置」tooltip）——产品记忆点落在左栏；点击后四屏内容（整理 / 场景 / 工作流 / 清单）在中央区展开。

| 整理 | 场景 | 工作流 | 清单 |
|:---:|:---:|:---:|:---:|
| 家底：插件 / 工具 / 技能 / 近 30 天未用 + 工具表（归属、用量、最后使用；支持按工具名 / 归属插件搜索，无匹配有空态与「清除搜索」）；未知用量显示「未知」，绝不写成 0。 | 6 个内置场景卡（标题 + 说明 + 勾选，选中不只靠颜色区分）多选 + 一句自定义，保存为工作流选择。 | 顶部「快速整理」（复用扫描 → 查缺补漏 → 生成清单 → 预览；有效预览后可勾选技能安装并一键应用）与「一键精简」（默认禁用，需勾选「允许 AI 删除（本次）」）；阶段卡片 + 能力点（绿=已有、琥珀=缺、灰=冗余），点开先看「精简建议」再看证据；底部「生成范围」按阶段 / 能力点勾选（默认全选，可全选 / 全不选 / 本阶段全选 / 全不选）+ 查缺补漏 / 生成装配清单 / 预览 / 应用（默认只导出装配清单 JSON；技能安装是高级（可选）草稿）/ 回滚。 | 装配清单摘要 + 派单模式档位（关闭 / 强制）：标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数（tooltip 五项明细）/ 最近使用，按创建时间倒序最多 10 条；空清单徽标、空态引导与体积口径注；每行可「复制执行简报」「查看分项」（只读）与「删除」（二次确认，先建快照可回滚）。 |

<details>
<summary>单独看各屏大图（截图为三屏版本；清单页暂无截图）</summary>

| 整理 | 场景 | 工作流 |
|:---:|:---:|:---:|
| ![整理页](docs/assets/ui-clean.png) | ![场景页](docs/assets/ui-scenes.png) | ![工作流页](docs/assets/ui-map.png) |

</details>

> 无 DSH 也可先看纯静态视觉预览：[`docs/ui-preview.html`](docs/ui-preview.html)；本地起服务 `npm run dev`（默认 <http://127.0.0.1:7100/>，示例数据，非真实面板）。

> **第四屏「清单」（2026-11-28 新增）**：列出装配清单的标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数 / 最近使用，按创建时间倒序最多 10 条；空清单打「空清单」徽标，空态提示去工作流页生成。**使用次数 = 应用 + 草稿 + 派发**（tooltip 展开生成 / 预览 / 应用 / 草稿 / 派发五项明细），**只统计归置内触达**（生成 / 预览 / 应用 / 草稿 / 派发五个计数点），原生子代理 / 技能调用等归置外使用不可见；服务端没返回的字段显示「未知」，不写 0。**体积 = 清单 JSON 的字节数，不是上下文成本**；本页不统计 token 收益，也不承诺节省 token；清单行可「复制执行简报」（只读，≤3000 码点）。
>
> **派单档位（关闭 / 强制）**：清单页顶部的「派单模式」分段控件，默认 **关闭**；人从面板或 `POST /api/guizhi/settings` 修改（非乐观更新，保存失败保留原显示）。档位只做两档，**强制只约束归置自己的 `/draft` 与 `/dispatch` 的 map/pack 派发**：`stow_draft` 必须解析到一份装配清单（`packId` 可省略、取最近一份，没有清单返回 400 `PACK_REQUIRED`，不再生成扫描草稿）；`stow_dispatch` 在强制档只接受 `kind: 'pack'`（`kind: 'map'` 返回 400 `FORCE_REQUIRES_PACK`，面板的 map 拆解按钮同时禁用）；`stow_status` 在强制档额外返回 `delegateMode` / `latestPack` / `nextAction`。**面板专用 `/dispatch` 另有 `sources` / `prune` 两个独立后台分支，两档都可用**：`sources` 默认只读寻找目录、插件或技能候选，只有本次显式 `allowInstall: true` 才授权后台 agent 使用宿主现有安装能力；`prune` 必须带本次 `allowDelete: true`，才允许后台 agent 在宿主现有删除能力内精简。两者都不增加清单用量、不调用 restrict；目录源仍不自动保存，派单也不等于安装或删除完成。`stow_dispatch` 工具 schema 仍只暴露 map/pack，不暴露这两个分支及授权参数。**原生 subagent 与其他插件不受影响；关闭档下旧行为不变，关闭也不影响清单的生成与展示。**

> **查看分项与删除（T13/T14）**：清单行的「查看分项」调 `POST /api/guizhi/brief`（只读）在行内展开阶段→能力点→工具 / 技能 / 步骤 / 验收，服务端按码点硬截断（文本末尾带截断说明，面板显示「文本已截断」徽标），再次点击「收起分项」且不重复请求。「删除」需要二次确认（确认删除 / 取消）：`POST /api/guizhi/pack-delete` body `{ packId }`，**先建快照（tag=`delete-pack`）**，再删 `packs.json` 里的清单、同 id 提案、`packUsage.json` 用量与导出的 `packs/<id>.json`；**已安装的 `$DSH_HOME/skills/stow-<id>/SKILL.md` 保留**（需要时用快照回滚）。未知 / 非法 packId 返回 400 `PACK_ID_INVALID` / `PACK_NOT_FOUND`；用量或导出文件删除失败只追加 warning，状态删除仍生效。

> **技能清单来源（本轮修复）**：`stow_scan` / `stow_status` 的技能清单 = 宿主 `skills.list` 结果 **+ 磁盘技能根补扫**（`$DSH_HOME/skills`、`~/.agents/skills`，以及有项目上下文时的项目 `.dsh/skills` / `.agents/skills`）。host 行优先，磁盘行只补 host 未报的名字（按 name 去重；磁盘行的 source 标记为 `user-dsh` / `user-agents` / `project-dsh` / `project-agents`）。所以刚写进磁盘技能根的新技能，归置的扫描能看到，不必等宿主缓存刷新；但 **DSH 自身的技能目录 / 模型可见性仍是宿主行为**：技能要进入模型技能目录，通常仍需新会话 / 重启（或按技能 frontmatter 的 invocation 策略），归置不承诺「装完立刻进模型目录」。

## 它解决什么

| 你遇到的问题 | 归置的回答 |
|---|---|
| 装了很多插件，不知道谁带来了哪个工具、哪些从没用过、哪些重复。 | **整理页**一次盘点：工具 → 归属插件、近 30 天调用次数、最后使用时间；未知就写未知。 |
| 知道缺什么，但不知道按当前工作流该怎么组合。 | **场景 → 地图**：6 个内置场景拆成阶段，每个阶段挂能力点并带证据。 |
| 想调整，怕改坏。 | **提案 → 预览 → 应用 → 回滚**：先出 diff 与稳定 hash；应用先写快照、备份被覆盖文件、记台账；回滚幂等。 |
| 担心装配清单「装进来」改坏环境？ | **写入只有两样，技能安装是高级（可选）草稿**：应用默认只导出 `packs/<id>.json`（默认交接产物）；技能安装收在「高级（可选）」折叠区，勾选并应用才写 `$DSH_HOME/skills/stow-<id>/SKILL.md`（可回滚；默认 `disable-model-invocation: true`，不会被模型自动加载）。不安装插件、不写 profile、不改预设；普通派单是软约束（worker prompt 会写「只用清单工具」，但真机实测它不改变实际可见工具）；应用前先预览，写入前先快照，回滚幂等。 |
| 装配清单只能看、不能用？ | **装配清单 + 高级（可选）技能草稿**：勾选安装后，把工作流阶段 / 能力点、建议工具与技能、执行步骤与验收清单编译成 `$DSH_HOME/skills/stow-<id>/SKILL.md`；frontmatter 默认 `disable-model-invocation: true`，不占模型技能目录、不会被模型自动加载（要启用需手改 + 新会话 / 重启）。它仍是建议式说明书，不改变工具可见性；执行简报（`stow_brief`）在任何档位都可只读获取；需要派发时只有实验性 worker 派发（工具面诊断，不保证生效）。 |
| 派单草稿只能泛泛说一句？ | **按装配清单派单**：`stow_draft` 可选 `packId`，生成「只用这些工具 / 技能」的父→子结构化软载荷（阶段 / 能力点、建议工具 / 技能、执行步骤、验收清单）。它只是文本软约束：不删工具 schema、不改变 worker 实际可见工具；S3 的 worker 派发只做工具面诊断（真机实测 restrict 未缩减可见工具）。 |
| 地图标出了冗余，但不知道该精简哪一个。 | **精简建议 + 一键精简**：地图里的冗余能力点展开后先看建议（地图可写 `capability.suggestion`；旧地图按证据与扫描用量自动归纳）；默认只给建议，不自动停用/卸载任何东西。确需清理时用「一键精简」：默认禁用，本次显式勾选「允许 AI 删除（本次）」后才派发后台判断，只用宿主现有删除能力并回读。 |
| 外部目录不可靠。 | 目录源 **schema 校验 + 缓存 + fail-open**：不可达/格式错会明确报错，绝不显示成「没有缺口」。 |
| 不知道目录源填什么、缺的插件或技能去哪找。 | **让 AI 查缺补漏**：独立后台会话按场景、缺漏与当前目录联网检索并实际访问候选，默认只返回目录 / 插件 / 技能建议；显式勾选后才授权本次安装并回读，目录源仍不自动保存。 |

## 效率口径：质量调整效率

归置不把「少用 token」当产品目标，而看**质量调整后的效率**：把成功率与质量放进分母，省下的返工、干扰与人工时间也算收益。

- **定义**：每个成功任务的综合成本 = (token + 人工时间 + 返工) / 成功率。成功率上升、返工与无关干扰下降、交接成本降低，都是效率提升；质量提升本身就是效率。
- **不承诺 token 下降**：当前工具可见量不变，归置不缩减工具面，也不承诺节省 token；token 只是度量里的一项，不是卖点。

| 场景 | 用归置的收益 | 不用的代价 / 归置自身的成本 |
|---|---|---|
| 盘点 | 一次看清插件 / 工具 / 技能与近 30 天用量，未知写未知 | 靠记忆猜谁带来了哪个工具；归置需要定期重扫 |
| 冲突与冗余 | 标出重复 / 冗余能力点并给精简建议（只建议、不执行） | 同类工具叠加，误用与选择成本上升 |
| 工作流一致性 | 场景 → 阶段地图 → 装配清单，团队按同一份清单协作 | 每次口头约定，执行口径漂移 |
| 交接 | 装配清单是可读 JSON，可导出、可审阅、可回滚 | 上下文在人脑里，换人 / 换会话就重来 |
| 软派单 | 按清单生成父→子派单载荷，减少无关能力干扰 | 派单靠一句话，范围漂移；归置需要先维护地图与清单 |
| token | 当前工具可见量不变，不承诺节省 | 归置自身也有维护成本（建地图、更新清单） |

- **成功度量建议（需 A/B 实测，不伪造数字）**：成功率、返工轮数、工具误用 / 越界次数、人工交接时间、token 消耗。在真实任务上对比「用 / 不用归置」两组，记录样本量与任务类型；任何未测数字都不写成结论。

## 架构

```text
┌────────────── DSH Web GUI ──────────────┐
│  侧栏「归置」面板（client.js，四屏）      │
│      │ fetch api/guizhi/*  每 3s 轮询     │
└──────┼──────────────────────────────────┘
       ▼
┌────────────── 宿主插件（lib/index.js） ──┐
│  HTTP 路由 /api/guizhi/*                 │
│  12 个 agent 工具 stow_*（含 pack_delete）  │
│  ┌ lib/routes.js ─ 薄壳与校验/I-O 边界 ┐  │
│  │ scan · usage · scenarios · map      │  │
│  │ catalog · packs · preview/apply     │  │
│  │ attribution · store · schemas       │  │
│  └─────────────────────────────────────┘  │
│  数据根 $DSH_HOME/guizhi/（JSON + 快照）  │
└───────────────────────────────────────────┘
```

纯 ESM、无构建步骤、无运行时框架；插件自身**不调用模型 API**，AI 只在会话里由 agent 调 `stow_*` 工具参与。

## 安装

要求：DSH Desktop `≥ 0.2.2`（开发基线 `0.2.2-rc.5`）、Node `≥ 24.9`。

npm：<https://www.npmjs.com/package/@fanyingnie/dsh-guizhi>（当前 `0.4.0`，仍属 0.x 早期版本，接口与界面可能变化）。

<details>
<summary><b>方式一：GUI（推荐）</b></summary>

1. 打开 DSH 的插件页，选择「从本地安装」，指向本仓库目录（或发布后的 npm 包名）。
2. 重启 DSH（插件行与客户端面板在启动时加载）。
3. 侧栏出现「归置」行，点开即四屏面板（整理 / 场景 / 工作流 / 清单）。
</details>

<details>
<summary><b>方式二：CLI</b></summary>

```bash
dsh plugin --profile <profile> add /path/to/dsh-guizhi
# 或发布后：
dsh plugin --profile <profile> add @fanyingnie/dsh-guizhi
```

> 插件改动只对**下一个会话 / 重启后**生效。
</details>

<details>
<summary><b>方式三：手动编辑 profile（无 CLI 时）</b></summary>

1. 将本仓库 `cordis.patch.yml` 的 insert 行合并进 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`；
2. 在该 profile 的 `package.json` 的 `dependencies` 与 `dsh.profile.bundles` 中加入本包；
3. 在 profile 目录执行 `pnpm install`，然后重启 DSH。

完整手动步骤与验证判据见 [`docs/DEMO.md`](docs/DEMO.md) §4 与 [`docs/host-notes.md`](docs/host-notes.md) §8。
</details>

## 快速开始

> 想省事可直接用工作流页顶部的「快速整理」→ 勾选「应用时安装工作流技能」→「一键应用」，不必逐步点；只想导出清单时仍用普通「应用」。下面是完整的逐步操作与各入口说明。

1. **整理**页点「重新扫描」：只读盘点本机，不调模型。
2. **场景**页选场景 + 写一句自定义，保存。
3. 让会话 agent 用 `stow_map_save` 把工作流落成阶段地图（阶段 + 能力点 + 证据）；冗余能力点建议让 agent 写 `capability.suggestion`（精简建议），没写时面板会按证据与扫描用量自动归纳。
4. **工作流**页先在「目录源」填一个 format-1 目录地址并保存（推荐源见下节），再点「查缺补漏」：从该目录匹配缺口（不可达会明确报错）。
5. 点「生成装配清单」：只生成 `kind=pack` **提案**（装配清单），不落盘；如果清单里没有任何工具 / 技能，结果区会**告警**（空清单不伪装成可应用内容）。工作流操作区可填「清单标题」：**同一标题 + 同一组阶段 = 同一个确定性 pack id，会原地更新同一份清单（不是新增）**；要新增一份请先改标题。结果卡会区分「已新增 / 已更新」，并提供「在清单页查看（已高亮）」入口。生成前可在「生成范围」折叠区**按阶段 / 能力点勾选**（默认全选；支持全选 / 全不选 / 本阶段全选 / 本阶段全不选；一个都不选会报「至少选择一个能力点」）：只把勾选的能力点写进本次清单，未选中的阶段自动丢弃；**部分选择时清单不含未选阶段的阶段级工具 / 技能**；清单 id 仍由标题 + 有效阶段 id 决定，勾选变化会得到不同 id；结果卡会显示「本次分项 N 个 · 阶段 M 个」。
6. 点「预览变更」：看 diff 与稳定 hash，确认要应用的条目。
7. 点「应用」：默认**只导出**装配清单 `packs/<id>.json`（先写快照、备份会被覆盖的旧包、记台账；它是**默认交接产物**）。**技能安装是高级（可选）草稿**：展开工作流操作区的「高级（可选）：把清单编译成工作流技能」并勾选「应用时安装工作流技能」后，应用才会额外把非空清单写为 `$DSH_HOME/skills/stow-<id>/SKILL.md`（可回滚；默认 `disable-model-invocation: true`，**不会被模型自动加载**，要启用需手改并新会话 / 重启）。
8. 点「回滚」：删除本次新建的包；若勾选安装过技能，一并删除本次新建的技能文件 / 恢复被覆盖的旧 `SKILL.md`；恢复状态，重复回滚幂等。
9. 点「生成派单草稿」：生成装配清单成功后，面板会记住最近一次 pack id，草稿改为按该清单生成父→子结构化软载荷（关闭档无 pack id 时仍是旧的扫描草稿；强制档必须按清单生成，没有清单返回 400 `PACK_REQUIRED`）；草稿只是文本，面板不会代发。
10. 点「派发 worker（实验性）」：按最近一次装配清单派发 worker（与 `stow_dispatch` 同一实现）；结果卡展示 worker 会话 id、`toolFaceApplied`（只说明 restrict 被调用）、请求限制工具数与 warnings，以及宿主回传的 `toolFace.report`（`report.visible` 列出 restrict 后实际可见工具，前 12 个 + 总数、allowed/skipped/leaked 计数；report 为 null 时按 warnings 说明、不伪造列表）。**真机实测（DSH 0.2.2-rc.5）：restrict 调用成功但可见工具仍为 67/67（未缩减），因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、也不承诺 token 成本下降**；验收以 worker 实际工具列表 / `report.visible` 为准，而不是只看 `toolFaceApplied`。强制档下面板只提供按清单派发（map 拆解按钮禁用）；要拆地图先切回关闭。
11. **清单**页看使用次数：按创建时间倒序最多 10 条装配清单，展示标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数 / 最近使用 / 生成时间；使用次数 = 应用 + 草稿 + 派发（tooltip 展开生成 / 预览 / 应用 / 草稿 / 派发五项明细），**只统计归置内触达**（原生子代理 / 技能调用不可见），服务端没返回就显示「未知」，不写 0；体积只是清单 JSON 的字节数，不是上下文成本；每行还有「复制执行简报」「查看分项」与「删除」按钮（见步骤 14–16）。
12. 切换**派单档位**「关闭 / 强制」：默认关闭，保存后即时生效；切到强制后 `stow_draft` / `/api/guizhi/draft` 与 `stow_dispatch` / `/api/guizhi/dispatch` 必须按清单走——`packId` 可省略（取最近一份），没有清单时 `/draft` 返回 400 `PACK_REQUIRED`、`/dispatch` 的 `kind: 'map'` 返回 400 `FORCE_REQUIRES_PACK`；`stow_status` 在强制档额外返回 `delegateMode` / `latestPack` / `nextAction`。档位只约束归置自己的入口，原生子代理与其他插件不受影响；关闭不影响清单生成与展示。
13. 会话里让 agent 调 `stow_dispatch` 时可带可选 `task`：仅 `kind: 'pack'` 可用（最长 2000 Unicode 码点，超出按码点截断并在 warnings 说明；`kind: 'map'` 携带返回 400 `TASK_ONLY_FOR_PACK`），worker prompt 会先给「具体任务」段再给装配清单；不给 `task` 时 prompt 与旧输出一致。
14. **清单**页点「复制执行简报」：调 `POST /api/guizhi/brief` 取一份只读执行简报（标题 / id、当前档位、阶段与能力点、建议工具 / 技能各最多 20 个、执行步骤、验收清单、末尾软约束），复制到剪贴板后可直接粘给会话 agent 当执行说明书。**关闭档（默认）必须显式传 `packId`**（缺失 400 `PACK_ID_REQUIRED`）；**强制档可省略**，自动取最近生成的一份（没有清单 400 `PACK_REQUIRED`）。简报只读：不写状态、不派发、不改变工具可见性；文本 ≤3000 Unicode 码点（超出按码点截断并标记）。
15. **清单**页点「查看分项」：对某份清单调 `POST /api/guizhi/brief`（只读）在行内展开**结构化分项卡片**：阶段 → 能力点（状态徽标 + 工具 / 技能 chips）、建议工具 / 技能、执行步骤与验收清单；不是一整段纯文本。服务端按码点硬截断（文本末尾带截断说明，面板显示「文本已截断」徽标），再次点击「收起分项」，只读、不重复请求、不改变任何状态。
16. **清单**页点「删除」（破坏性，可回滚）：点「删除」后出现「确认删除 / 取消」，取消不做任何事；确认后调 `POST /api/guizhi/pack-delete`（body `{ packId }`）。服务端**先建快照（tag=`delete-pack`）**，再删 `packs.json` 里的清单、同 id 提案、`packUsage.json` 用量与导出的 `packs/<id>.json`，返回 `{ deleted, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted }`（+`warnings`）；**已安装的 `SKILL.md` 保留**，可用快照回滚。缺 / 非法 `packId` 400 `PACK_ID_INVALID`，未知清单 400 `PACK_NOT_FOUND`，`packs` / 提案不可用 400 `PACKS_INVALID` / `PROPOSALS_INVALID`；用量或导出文件删除失败只追加 warning。

> **「一键整理」只到预览**：工作流页顶部的「快速整理」先检查已有扫描：通过 schema 校验就直接复用，不重复读取宿主清单或会话日志；没有、不可读或格式无效时才重新扫描（需刷新时仍可单独点「重新扫描」）。随后查缺补漏 → 生成装配清单（全部阶段）→ 预览；它**不会替用户应用**：不写 `packs/` 文件、也不安装技能。顶部与高级区的「应用时安装工作流技能」共用同一状态，**默认未勾选**；整理成功后出现的一键应用在未勾选时禁用，勾选后才可点击，并会**导出本次清单 + 安装非空工作流技能**（先快照、可回滚）。只需导出清单时，仍可用下方普通「应用」，它不受勾选禁用。一键整理、快捷应用与普通应用成功后都会把两处勾选复位为未勾选。没有工作流时「一键整理」禁用，下方仍保留完整高级操作区。空清单同样会告警。进度通过 `GET /api/guizhi/pipeline/status` 立即开始、逐次串行轮询真实阶段状态；空间充足时显示「检查扫描 → 查缺补漏 → 生成清单 → 预览变更」横向步骤条，复用扫描显示「已复用」，空间不足时回退为圆环与紧凑步骤列表。填充动画只跟随真实百分比，并尊重系统的减少动画设置。
>
> **面板专用的两个后台 AI 分支（默认只读 / 显式单次授权）**：目录源区的「让 AI 查缺补漏」派发独立后台会话，按场景、工作流缺漏与当前目录联网检索目录、插件或技能；默认只读，不保存目录源、不安装、不写文件，勾选「允许安装核验通过的候选（本次）」才在本次 prompt 里授权使用宿主现有安装能力（核对名称 / 版本、禁止执行候选安装脚本、装后回读），派单成功即复位。「一键精简」默认禁用，勾选「允许 AI 删除（本次）」后才派发独立后台会话，按真实扫描 / 近 30 天用量 / 冗余建议判断，仅用宿主现有卸载 / 删除能力并回读；用量未知或依赖不明时保留。两者都不增加清单用量、不调用 restrict，也不进入 `stow_dispatch` 工具 schema，两档派单档位下均可用；派单成功不等于研究 / 安装 / 删除完成，详见下文「目录源」与 [`docs/DEMO.md`](docs/DEMO.md) §4.2-19/20。
>
> **v1 的装配清单产物是「JSON 声明 + 可选工作流技能」**：应用默认只导出 `packs/<id>.json`；技能安装是**高级（可选）草稿**（默认不装，勾选后才写 `$DSH_HOME/skills/stow-<id>/SKILL.md`，可回滚；默认 `disable-model-invocation: true`，不会被模型自动加载）；不安装插件、不改 profile、也不改变工具可见性；「派单草稿」同样只是文本建议。S3 新增实验性 worker 派发：把清单工具名作为 allowlist 调一次 `restrict` 并回传工具面诊断（`toolFace.report.visible` / `leaked`），真机实测 restrict 未改变 worker 可见工具（67/67），不承诺隔离 / 严格 N / token 成本下降。
>
> **技能安装是高级（可选）草稿**：默认不装；`SKILL.md` frontmatter 默认带 `disable-model-invocation: true`，**不会被模型自动加载**；要启用请手改这一行并**新会话 / 重启**（宿主行为，归置不承诺当前会话生效）。**默认交接产物是清单 JSON 导出**（`packs/<id>.json`）；技能目录 `$DSH_HOME/skills` 是全局目录，有可见范围；项目级 `.dsh/skills` 是后续方向。


### 高级（可选）草稿：把清单编译成工作流技能

- **默认不装**：应用只导出 `packs/<id>.json`——它是默认交接产物（可读、可审阅、可回滚）；技能安装收在工作流操作区的 `details`「高级（可选）：把清单编译成工作流技能」里，默认不勾选。
- **默认不会被模型自动加载**：生成的 `$DSH_HOME/skills/stow-<id>/SKILL.md` frontmatter 默认 `disable-model-invocation: true`，不占模型技能目录；要启用需手改这一行并**新会话 / 重启**（宿主行为，归置不承诺当前会话立刻生效）。
- **写入可回滚**：勾选并应用后才写技能目录；先快照、旧技能备份到 `skills-backup/`、记台账 `skills-created.json`；回滚删除本次新建 / 恢复被覆盖的旧 `SKILL.md`。
- **它只是一份说明书**：不含工具面控制、不派发、不改变工具可见性；会话内执行路径是清单 JSON + `stow_brief` 执行简报 / `stow_draft` 软派单。

### 目录源（查缺补漏用）

查缺补漏需要一个**公共目录**（format-1 JSON 索引）来匹配本机缺失的能力。目录源不内置默认值：外部内容默认不可信，请自己确认来源后填入。

**在面板里填**：工作流页 →「目录源」输入框 → 粘贴 http(s) 地址 →「保存」。配置写入 `$DSH_HOME/guizhi/sources.json`；随后「查缺补漏」或「一键整理」就会使用它（结果缓存 6 小时；不可达/格式错会明确报错并 fail-open，不会显示成「没有缺口」）。

**让 AI 查缺补漏（2026-11-30）**：目录不理想或找不到时，不用自己找——点目录源区的「让 AI 查缺补漏」派发独立后台会话，按已保存场景、工作流缺漏与当前目录 URL 联网检索 format-1 目录、插件市场或公开仓库，返回 1–3 个候选（类型 / URL / 实际访问结果 / 版本或条目信息 / 匹配理由 / 来源与供应链风险）；默认只读，不保存目录源、不安装、不写文件、不改 profile，候选要你复制 URL 后自己点「保存」。需要它顺手安装时，勾选「允许安装核验通过的候选（本次）」——授权只覆盖本次派单、派单成功即复位，要求核对名称 / 版本、只用宿主现有安装能力、禁止执行候选安装脚本、装后回读，是否真的安装以后台会话与回读为准。宿主缺后台会话服务时按钮禁用并给出原因；派单不会自动切换主面板，需要你显式点「查看后台会话」。

**面板里的推荐源**：输入框上方有一排推荐源胶囊（dshopen、jsDelivr 精选）。点一下只会把地址**填入输入框**——不自动保存，也不会主动发起请求；确认来源后自己点「保存」才生效。推荐源均为第三方目录、非官方，是否信任由你决定。

**推荐源**（2026-11-27 联网核对了前三个可访问源的返回形状；外部目录随时可能变化，填入后点一次「查缺补漏」即可确认能否解析）：

| 源 | 地址 | 实测（2026-11-27，本机） | 说明 |
|---|---|---|---|
| dshopen 开放插件市场 | `https://dshopen.org/index.json` | 2.8s · 2.4MB · 缓存 594KB（在 1MB 内） | 社区维护的独立索引；`title` 为 `{en,zh}` 本地化对象；**面板推荐源之一** |
| Awesome DSH Plugin（jsDelivr） | `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json` | 6.9s · 5.7MB · 缓存 3.2MB（超 1MB 上限，会每次重拉） | 社区精选列表的 format-1 索引，npm/CDN 分发；DSH 0.2.1+ 的「插件 → 发现 → 索引源」也用它；**面板推荐源之一** |
| Awesome DSH Plugin（源站） | `https://awesome-dsh-plugin.com/index.json` | 浏览器通道可访问；node 直连 >20s 超时 | 同一份目录的 GitHub Pages 源站；部分网络很慢 |
| dsh-market 镜像 | `https://dshmarket.com/index.json` | 超时，未确认 | 同一份目录的镜像；本次未核验通过 |
| 自托管示例 | 把 [`docs/catalog.example.json`](docs/catalog.example.json) 放到任意 HTTPS 静态地址 | 取决于托管位置 | 纯字符串字段的简化示例，插件条目请按你的真实来源替换 |

> 自托管示例的 raw 地址形如 `https://raw.githubusercontent.com/<你的 GitHub 账号>/dsh-guizhi/v1/docs/catalog.example.json`（需对应分支已推送）。目录源不内置默认值：外部内容默认不可信，选哪个由你决定。
>
> 设计的可选增强源 **dsh.so**（Plugin Record / 验证等级 / 下载量 / agent skill）不在 v1 范围，留待 v1.1；上表只列 v1 能直接消费的 format-1 索引。

**目录格式（format-1）**：根对象含 `plugins` 数组；每条至少 `name`，可选 `title` / `description` / `version`。`title` / `description` 可以是字符串，也可以是 `{ en, zh }` 语言文案对象（真实公共索引多为后者；标题按 `zh` → `en` 取一个，描述拼接所有语言用于匹配）。查缺补漏会用能力点 id/标题与条目的 name/title/description 做包含匹配（单向），已安装的插件名会跳过，最多生成 20 条安装提案。

```json
{
  "format": 1,
  "plugins": [
    { "name": "@example/dsh-web-research", "title": "网页调研", "description": "实时网页浏览与检索、页面结构抽取" },
    { "name": "dsh-plan-note", "title": { "zh": "计划批注", "en": "Plan notes" }, "description": { "zh": "给计划加批注", "en": "Inline annotations" } }
  ]
}
```

- 只接受 `http(s)` 地址；目录内容只解析为数据，不执行、不自动安装；磁盘缓存 6 小时。
- 源不可达或格式不符会 fail-open：返回空结果 + 明确 `error`，绝不显示成「你没有缺口」。
- 想要一份更完整的清单，可以按 format-1 自己维护并托管（gist / 静态站点 / 内部服务均可）。
### Agent 工具（12 个 `stow_*`）

| 工具 | 作用 |
|---|---|
| `stow_scan` | 只读扫描插件 / 技能 / 工具与近 30 天用量 |
| `stow_status` | 状态汇总（家底、用量是否未知、最近扫描）；强制档额外返回 `delegateMode` / `latestPack` / `nextAction`（`nextAction` 会提示可用 `stow_brief` 查看执行简报；关闭档保持旧形状） |
| `stow_map_save` | 保存工作流地图（阶段 / 能力点 / 证据；冗余能力点可带 `suggestion` 精简建议） |
| `stow_pack_build` | 由地图阶段生成装配清单提案（stage 声明与能力点 evidence 派生工具 / 技能；空清单会告警）。可选 `capabilityIds` 对所选阶段做**分项裁剪**：只保留命中的能力点，未选中的阶段从 `stageIds` 丢弃；未知 id 或空 capabilityIds 返回 400；部分选择时清单不含未选阶段的阶段级工具 / 技能（清单 id 用有效 `stageIds`） |
| `stow_gaps` | 目录匹配缺口并生成提案 |
| `stow_preview` | 预览要应用的变更与 hash |
| `stow_apply` | 应用（先快照，默认只导出装配清单 `packs/<id>.json`；`installSkill: true` 时才把非空清单安装为工作流技能 `stow-<id>`；v1 不安装插件、不改 profile） |
| `stow_rollback` | 回滚指定快照（含本次安装的技能文件 / 被覆盖的旧技能） |
| `stow_draft` | 生成「这个活只需要 A/B/C」派单草稿（不代发）；可选 `packId` 按装配清单生成父→子软载荷（软约束，不删工具 schema、不改变实际可见工具）。关闭档（默认）无 `packId` 时是扫描草稿；强制档必须解析到一份清单（`packId` 可省略、取最近一份），没有清单返回 400 `PACK_REQUIRED`，不再生成扫描草稿 |
| `stow_dispatch`（第 10 个工具） | 派发后台执行会话（S3 实验性 worker 派发 + 工具面诊断）：`kind: 'map'` 按场景拆解地图；`kind: 'pack'` + `packId`（强制档可省略、取最近一份）按装配清单派发 worker，把清单工具名作为 allowlist 调用 `agent.ctx.tools.restrict({ allow })` 并回传工具面诊断 `toolFace.report`（visible / allowed / skipped / leaked）。真机实测（DSH 0.2.2-rc.5）：restrict 调用成功但 worker 实际可见工具仍为 67/67（未缩减），因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降；worker prompt 的「只用清单工具」是软约束，宿主不支持时降级为纯软约束并返回 warning。请以 `report.visible` 为准而非 `toolFaceApplied`。强制档只接受 `kind: 'pack'`（`kind: 'map'` 返回 400 `FORCE_REQUIRES_PACK`），`packId` 可省略取最近一份；`kind: 'pack'` 可用可选 `task` 传本次具体任务（最长 2000 Unicode 码点，超出按码点截断 + warning；`kind: 'map'` 携带返回 400 `TASK_ONLY_FOR_PACK`），worker prompt 先写「具体任务」段再写装配清单。 |
| `stow_brief`（第 11 个工具） | 获取装配清单的只读执行简报：文本含标题 / id、当前派单档位、阶段与能力点、建议工具 / 技能（各最多 20 个，超出写「…等共 N 个」）、执行步骤、验收清单与末尾软约束，总长 ≤3000 Unicode 码点（超出按码点截断并标记）。**关闭档（默认）必须显式传 `packId`**（缺失 400 `PACK_ID_REQUIRED`）；**强制档可省略 `packId`**，自动取最近生成的一份（没有清单 400 `PACK_REQUIRED`）。只读：不写状态、不派发、不改变工具可见性；面板清单行「复制执行简报」调同一 `POST /api/guizhi/brief`。 |
| `stow_pack_delete`（第 12 个工具） | 删除一份装配清单（破坏性但可回滚）：先建快照（tag=`delete-pack`）→ 从 `packs.json` 移除清单、从 proposals 移除同 id 提案、从 `packUsage.json` 移除同 id 用量、删除已导出的 `packs/<id>.json`；**已安装的 `SKILL.md` 保留**。返回 `{ deleted, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted }`（+`warnings`）；缺 / 非法 packId 400 `PACK_ID_INVALID`，未知清单 400 `PACK_NOT_FOUND`，`packs` / 提案不可用 400 `PACKS_INVALID` / `PROPOSALS_INVALID`；用量与导出文件删除失败只追加 warning。 |

### 档位 vs `stow_brief`（只读通道）

- **档位只决定准入**：`关闭 / 强制` 只影响归置自己的 `/draft` 与 `/dispatch` 两个写入口（是否必须带清单）；它**不改变** `stow_brief` 的可用性——任何档位下都可以取执行简报。
- **`stow_brief` 是常驻只读通道**：只读取已保存的 `packs` 与当前档位，不写状态、不派发、不改变工具可见性。它让 agent 在会话里随时拿到「按这份清单怎么执行」的说明书，而不用先走一遍派单。
- **缺省参数不同**：`关闭`（默认）下 `stow_brief` 必须显式传 `packId`（400 `PACK_ID_REQUIRED`）；`强制`下可省略，自动取最近生成的一份（没有清单 400 `PACK_REQUIRED`）。这是有意为之——关闭档不默认替用户选清单。
- **与 `stow_draft` 的区别**：`stow_draft` 生成父→子软派单载荷（供人复制 / 交给 worker）；`stow_brief` 输出执行简报（只读、≤3000 码点，可直接交给会话 agent 当执行说明书）。

> 另：宿主探针 `stow_probe` 是第 13 个 `stow_*`（探测宿主能力，不计入上面 12 个业务工具）。

### HTTP 路由

共 **17 条路由**（2 条 GET + 15 条 POST）：`GET /api/guizhi/state`（含派生 `advice` 精简建议视图；本轮新增 `settings`、`packs.items`（≤10 条摘要）与截断前总数 `packs.total`、`latestPack`） · `POST /api/guizhi/settings`（body `{ delegate: { mode: 'off' | 'force' } }`；非法 400 `SETTINGS_INVALID`；只允许人从面板 / HTTP 改，不提供 agent 写工具） · 生成 body 为 `{ stageIds, title, capabilityIds? }`（`capabilityIds` 可选：只保留命中的能力点、未选阶段丢弃，未知 id / 过滤后无分项 400；响应 `{ pack, proposal, existed }`，`existed=true` 表示覆盖同一确定性 id 的旧清单——面板据此显示「已更新」，不再用轮询缓存推断） · 删除 body 为 `{ packId }`（先建快照 tag=`delete-pack`；返回 `{ deleted, packId, snapshotId, proposalsRemoved, usageRemoved, exportedFileDeleted }` + 可选 `warnings`；缺 / 非法 packId 400 `PACK_ID_INVALID`、未知 400 `PACK_NOT_FOUND`、packs / 提案不可用 400 `PACKS_INVALID` / `PROPOSALS_INVALID`；已装技能保留） · 其余 14 条 POST：`POST /api/guizhi/{scan,scenarios,map,pack,pack-delete,gaps,preview,apply,rollback,draft,brief,dispatch,sources,pipeline}` · `GET /api/guizhi/pipeline/status`（仅本机 loopback，按插件内围栏拒绝远端）。应用 body 为 `{ ids, installSkill? }`（缺省 `false` 只导出装配清单；非布尔 400 `INSTALL_SKILL_INVALID`）；草稿 body 为 `{ kind: 'dispatch', packId? }`（`packId` 非法 / 不存在 400；强制档可省略、取最近一份，无清单 400 `PACK_REQUIRED`）；简报 body 为 `{ packId? }`（**关闭档必须显式 `packId`**，缺失 400 `PACK_ID_REQUIRED`；强制档可省略取最近一份，无清单 400 `PACK_REQUIRED`；响应 `{ packId, title, mode, text }`，`text` ≤3000 Unicode 码点）；派发 body 为 `{ kind: 'map' | 'pack' | 'sources' | 'prune', packId?, task?, allowInstall?, allowDelete? }`：`kind='pack'` 必填 `packId`（强制档可省略取最近一份），`task` 仅 `kind='pack'`（最长 2000 Unicode 码点；`kind='map'` 携带 400 `TASK_ONLY_FOR_PACK`）；`kind='sources'` 是面板专用只读研究分支，`allowInstall` 必须为布尔且只此 kind 接受（其它 kind 携带 400 `ALLOW_INSTALL_ONLY_FOR_SOURCES`，非布尔 400 `ALLOW_INSTALL_INVALID`），仅显式 `true` 才在本次 prompt 放开安装；`kind='prune'` 是面板专用精简分支，必须显式 `allowDelete: true`（缺失 / `false` 400 `DELETE_CONSENT_REQUIRED`，非布尔 400 `ALLOW_DELETE_INVALID`，其它 kind 携带 400 `ALLOW_DELETE_ONLY_FOR_PRUNE`）；`sources` / `prune` 都不写清单用量、不调用 restrict，`dispatch.json` 记录对应 kind。成功响应含 `dispatch.kind / sessionId / state`，pack 额外含 `toolFaceApplied` / `toolFace`（`report.visible` 为 restrict 后实测可见工具，真机实测 67/67、未缩减；取不到时 null）/ `warnings`；缺 `sessionController` / `sessionQuery` 时 503；强制档下 map/pack 入口的 `kind='map'` 400 `FORCE_REQUIRES_PACK`，而面板专用 `sources` / `prune` 两档都可用。目录源 body 为 `{ url }`（http(s) URL、最多 500 字符，空字符串清空；非法 400 `SOURCE_URL_INVALID`，路由不访问网络）。

### 实验性：worker 派发与工具面诊断（S3）

入口：工作流操作区的「派发 worker（实验性）」（需先生成装配清单，按最近一次 pack id 派发），或会话里的第 10 个工具 `stow_dispatch({ kind: 'pack', packId, task? })`（`task` 是可选的任务文本，仅 `kind: 'pack'` 可用，最长 2000 Unicode 码点，超出按码点截断 + warning；强制档下 `packId` 可省略、取最近一份，`kind: 'map'` 返回 400 `FORCE_REQUIRES_PACK`）；两者与 `POST /api/guizhi/dispatch` 同一实现。

机制：pack 派发先把清单里的工具名作为 allowlist、为 worker 预生成 session id；宿主触发 `agent/created` 后，插件调用 `agent.ctx.tools.restrict({ allow })`，`agent/disposed` 时释放。响应中的 `toolFaceApplied: true` 只表示这次 `restrict` 被调用并返回成功，**不代表 worker 实际只看到 N 个工具**，也不代表工具可见性被改变。

**工具面诊断（不是限制生效的证据）**：pack 派发在 worker 创建后向宿主取一次 restrict 后的工具面，写入响应 `toolFace.report = { sessionId, applied, allowed, skipped, leaked, visible, reason? }`。`visible` 是 restrict 之后 worker 实际可见的工具名（诊断证据，可能仍含 `run_code`、归置自身层 / 宿主豁免工具）；`allowed` / `skipped` / `leaked` 分别是进入 allowlist、宿主未提供、清单外仍可见的工具。1 秒内取不到报告时 `report: null` 并在 warnings 说明——不伪造。

**真机实测（2026-11-28，DSH 0.2.2-rc.5）：`agent.ctx.tools.restrict({ allow })` 调用成功，但 worker 实际可见工具仍为 67/67（未缩减）；`toolFace.report.visible`（67）与 `leaked` 是这一结论的诊断证据。** 因此 v1 **不承诺工具面隔离、不承诺严格 N 个工具、不承诺 token 成本下降**；当前价值在盘点 / 地图 / 装配清单 / 软派单 / 质量与交接，worker 派发只作为实验性入口与诊断工具。worker prompt 要求「即使可见也不要用清单外工具」，这是**软约束**。

降级矩阵：

| 情况 | 行为 |
|---|---|
| 缺 `sessionController` / `sessionQuery` | **503**，不派发（面板按钮禁用并提示） |
| 宿主适配器不支持工具面准备 | 软派单 + `toolFaceApplied: false` + warning |
| 宿主未采用预生成会话 id | 诊断不生效 + warning（计划中的 allowlist 被丢弃） |
| 宿主不回传实测工具面 | `toolFace.report = null` + warning（不伪造可见列表，派单照常） |
| 可限制工具与清单无交集 / `restrict` 不可用 | 软派单 + warning（`toolFace.prepared = false`） |
| 创建 / 投递会话失败 | **502** + 持久化 `state=failed` 记录，可重试 |
| 已有 running 记录 | 409 单飞拒绝 |

**真机状态**：restrict 调用与 `toolFace.report` 回传已在 DSH 0.2.2-rc.5 实测（结果 67/67，未缩减）；面板渲染、worker 是否遵守软约束、录屏仍 not-run。验收方式不是只看 `toolFaceApplied`：看结果卡的 `toolFace.report.visible` / `leaked` 并让 worker 汇报实际工具列表，按实测记录，不要写成「已隔离」「严格 N」或「能降低 token 成本」。

## 数据与隐私

```text
$DSH_HOME/guizhi/
├── scan.json          # 最近一次扫描
├── map.json           # 工作流阶段 / 能力点 / 证据
├── proposals.json     # 缺口与 pack 提案
├── selections.json    # 场景选择
├── packs.json         # /pack 生成时的 pack 内容（保证 preview=apply）
├── sources.json       # 公共目录源配置
├── settings.json      # 派单档位 { delegate: { mode: 'off' | 'force' } }（默认 off；只有人从面板 / HTTP 改）
├── packUsage.json     # 每个装配清单的触达计数（built / previewed / applied / drafted / dispatched + lastUsedAt；100 条上限）
├── dispatch.json      # 最近一次后台派单记录（kind / sessionId / requestId / startedAt / state；GET state 派生终态时回写 finishedAt / error）
├── packs/<id>.json    # apply 后导出的装配清单；pack-delete 会删除（先快照 tag=delete-pack）
└── snapshots/<id>/    # 快照 + packs-created.json / skills-created.json 台账 + packs-backup/ / skills-backup/

$DSH_HOME/skills/stow-<id>/SKILL.md   # 高级（可选）勾选安装技能时 apply 写入（opt-in 草稿；frontmatter 默认 disable-model-invocation: true，不会被模型自动加载；rollback 删除或恢复；真机探针（修复前）：当前会话技能列表未刷新（32→32）；已加入 skills.invalidateCache() 刷新修复，待重启复验）
```

- **只读扫描**：不读凭据、不读与插件/技能无关的会话内容；用量只取工具调用名与时间，不上行、不落盘明细。
- **新状态文档与回滚**：`settings.json` / `packUsage.json` 已加入状态文档列表，apply 快照会包含它们，**回滚会一并恢复档位与使用次数**（有意为之）；更新前生成的旧快照不含这两个文件，回滚只恢复快照列出的文件，**不会删除之后新建的 settings.json / packUsage.json**。计数只统计归置内触达（生成 / 预览 / 应用 / 草稿 / 派发），写失败只追加 warning、不影响主流程；原生子代理 / 技能调用等归置外使用不可见，未知不写 0；归置不统计 token 收益，也不承诺节省 token。
- **不调模型**：插件自身不调用任何模型 API。
- **派单记录终态回写（2026-11-30）**：`dispatch.json` 只记录最近一次后台派单（kind / sessionId / requestId / startedAt / state），不保存会话内容；GET state 由会话事件派生 `done` / `timeout` / `lost` 时把终态与 `finishedAt` / `error` 原子写回，文件不再停留在准入时的 `running`；回写失败只追加 warning、不影响本次读取，下次 GET 重试。
- **面板写路由的跨站防护（2026-11-28 外部审查 F1 修复）**：宿主 connection 围栏的明确拒绝是终局（loopback 来源也不能覆盖）；写路由要求同源（`Origin` 的 host 与 `Host` 一致、拒绝 `Sec-Fetch-Site: cross-site`）且 `Content-Type: application/json`，否则 403 / 415；已补「围栏拒绝 + loopback」「跨站 text/plain 简单请求」用例。
- **写操作可回滚**：任何落盘先写快照、备份会被覆盖的文件（包文件台账 `packs-created.json` / 技能台账 `skills-created.json`）、记台账；回滚幂等。
- **删除装配清单可回滚**：`stow_pack_delete` / `POST /api/guizhi/pack-delete` 先建快照（tag=`delete-pack`）再删状态 / 提案 / 用量 / 导出 JSON；**已安装的 `$DSH_HOME/skills/stow-<id>/SKILL.md` 不删除**。快照恢复的是清单状态（`packs.json` / proposals / `packUsage.json`）；**已删除的导出 `packs/<id>.json` 不随快照恢复**，需要时重新「应用」生成。分项裁剪只改本次清单的内容（`stageIds` / `rows`），不改地图本身。
- **外部目录只当数据**：format-1 索引做 schema 校验、缓存、fail-open；内容不执行、不自动安装。
- **应用 = 默认导出装配清单 JSON；技能安装是高级（可选）草稿**：默认只写 `packs/<id>.json`（默认交接产物）；显式 `installSkill: true` 时才写 `$DSH_HOME/skills/stow-<id>/SKILL.md`（frontmatter 默认 `disable-model-invocation: true`，不占模型技能目录、不会被模型自动加载，要启用需手改 + 新会话 / 重启；真机探针（修复前）：当前会话技能列表未刷新；已加入 skills.invalidateCache() 刷新修复，待重启复验）。不安装插件、不改 profile、不改预设、也不限制工具面；`install` 类提案只提示不执行（v1.1）。写盘同样先快照、可回滚。

## 开发

```bash
pnpm install                    # 仅 yaml 运行时依赖
npm run dev                     # 静态预览（示例数据）：无依赖静态服务器，默认 http://127.0.0.1:7100/
node --test test/*.test.js      # 649 个测试
npm run verify                  # 语法检查 + 全量 node:test + git diff --check（51 个 JavaScript 文件）
npm run verify -- --syntax-only # 只做语法检查
npm run verify:coverage         # 额外跑 Node 内置覆盖率（无第三方依赖）
node --check client.js lib/*.js # 语法检查（无构建步骤）
```

> 在 Kimi Desktop 这类 Electron 自带 Node 的环境里，`npm run verify` 会自动改用仓库内 `.tools/node/node.exe`（独立 Node ≥ 24.9）重跑；没有该运行时则提示改用独立 Node。

```text
lib/           纯函数与 I/O 层（scan / usage / scenarios / map / advice / catalog / packs / packusage / brief / apply / routes / store / schemas / host / attribution / http / dispatch / skillpack / skillscan / probe）
client.js      DSH client 插件：四屏面板（整理 / 场景 / 工作流 / 清单；无构建步骤，React.createElement）
cordis.patch.yml  插件行
docs/          设计、计划、宿主 API 笔记、演示脚本、UI 静态预览
scripts/       dev.cjs：无依赖静态预览服务器（npm run dev）；verify.cjs：语法检查 + 全量测试 + git diff --check（--coverage / --syntax-only）
test/          node:test：单元 + 路由 + HTTP 适配 + e2e
```

## 状态与已知限制

- **v0.4.0 已发布（2026-11-30）**：四屏面板按「安静工作台」方向重做视觉与信息层级（详见 [四屏面板](#四屏面板)），并新增整理页工具搜索与空态、页签键盘导航、场景卡、清单元数据分栏；新增 [`docs/ui-preview.html`](docs/ui-preview.html) 静态预览与 [`scripts/dev.cjs`](scripts/dev.cjs)（`npm run dev`）；文本换行统一为 LF 并新增 `.gitattributes`。一键整理已修正进度状态地址并复用有效扫描，避免 0% 直接跳 100% 与重复采集；进度展示新增宽屏四阶段横向步骤条与窄屏圆环回退，复用扫描显示「已复用」，动画只跟随真实百分比并支持减少动画设置。一键应用的技能安装勾选、AI 查缺补漏（单次安装授权）与一键精简（单次删除授权）已闭合，并修复 `dispatch.json` 终态不回写与禁用主按钮的视觉误导；`npm run verify` 实际 **649/649 测试通过**（51 个 JavaScript 文件语法检查、`git diff --check` 通过）。**真实宿主验收（DSH 0.2.2-rc.5，插件热重载）为 PARTIAL**：一键整理 → 本次预览 → 直接应用 → 回滚、顶部 / 高级区勾选同步与复位、普通应用只导出、旧预览失效均 PASS；「让 AI 查缺补漏」的只读派单与真实联网检索 PASS（`sources.json` 哈希不变、不写 `packUsage`、不调用 restrict），「一键精简」的默认禁用与参数校验 PASS；**其余项（授权安装、实际删除、pipeline 失败路径、420px / 264px 窄宽、完整 DevTools 控制台）已由用户于 2026-11-30 在真实宿主自测（用户自报通过；仓库未收录逐项证据）**。静态预览只作示例证据，不当作真实联网 / 安装 / 删除证据；未收录证据的通过项均标注「用户自报」，不伪造截图 / 日志。详见 [`docs/DEMO.md`](docs/DEMO.md) §4.4–§4.6。
- **v0.3.1 已发布（2026-11-29）**：624/624 测试通过（含 S2「技能安装 opt-in」「按 pack 生成派单草稿」、S3 实验性「worker 派发 + 工具面诊断」、S4 第四屏「清单」、派单档位「关闭 / 强制」、`packUsage` 使用计数与 `stow_dispatch.task`，T8–T11 的 `stow_brief` 只读执行简报、清单行「复制执行简报」与技能安装降级为「高级（可选）」草稿，以及 T13/T14 的装配清单**生成范围分项裁剪**（`capabilityIds`）、第 12 个工具 `stow_pack_delete`（可回滚删除）、清单行「查看分项」与「删除」二次确认；S1–S4 / T8–T16 改动随 `v0.3.0` 提交，发布前审查与 0.3.1 补齐随 `v0.3.1` 提交（`v1` 合并到 `main`，tag `v0.3.0` / `v0.3.1`）；npm `0.3.1` 为 0.x 早期版本）。
- **2026-11-28 外部代码审查（GitHub 6 仓库）**：dsh-guizhi 报告 1×P1 + 4×P2 + 6×P3（审查快照为 commit a77934f / v0.2.0，未含本轮 S4 改动）。**已修**：P1 面板写路由 CSRF / 围栏回退（`lib/http.js`：同源 + JSON Content-Type + 围栏拒绝终局）、P3 `stow_status.usageUnknown` 零工具口径、P3 路由数量注释；测试 560→618（含审查修复、T8–T11 与 T13–T15；当前 **624/624**）。**待排期**：P2（catalog 拉取边界 / 总超时 / 重定向、preview 指纹不覆盖导出内容、dispatch 终态仍轮询读会话、回滚台账 realpath）、P3 原子写重复实现等。
- **2026-11-29 发布前代码审查（Brooks-Lint，PR Review）**：对 0.3.0 工作区改动（18 改 + 5 新，约 4 千行）做服务端 / 前端 / 测试文档三路审查。**已修**：①`capabilityIds` 全选与省略在「零能力点阶段」上不等价（会静默丢阶段级工具 / 技能并改变 pack id，导致同标题再生成变成新增而非 upsert）；②`pack-delete` 快照之后写状态失败不返回 `snapshotId`（半删状态无法回滚）；③`stow_dispatch.packId` 工具描述把 off 档写成可省略（实际缺失返回 400 `PACK_ID_INVALID`）；④面板档位保存成功到下一次 state 确认之间仍按旧档位渲染（高亮与派发闸门短暂矛盾）；⑤删除成功漏展示服务端 `warnings` / `exportedFileDeleted`；⑥「查看分项」把「…等共 N 个」溢出标记当成工具名。同步修正注释与文档漂移（路由计数注释 / DNS-rebinding 注释 / 面板验收状态 / 工具计数），新增 2 条回归用例（620/620）。**0.3.1 补齐（2026-11-29）**：残留 4 项已全部处理——补 4 条回归用例（pack 派发 409/502 与 install 提案不计数、pack-delete 两条 best-effort 失败路径）至 624/624；`/pack` 响应新增 `existed` 服务端事实，面板不再用 ≤10 条 / ≤3s 的轮询缓存推断「已新增 / 已更新」，缺失时显示三态「未知」；删除面板里与 `lib/brief.js` 重复的 3000 码点二次截断死分支（client-sync 曾把它锁成契约）。**仍记录**：`packUsage` 读-改-写无锁（设计上接受单用户假设）；client-sync 仍有少量表达式级断言；真机 UI 项 not-run（见下）。
- **冗余精简建议（v1.1 先行项）**：`capability.suggestion` 可选字段 + `GET /api/guizhi/state.advice` 派生视图；地图没写建议时按证据与扫描用量自动归纳（用量未知不写成 0，0 次不代表无用），只建议、不自动停用/卸载任何东西；面板的「一键精简」是独立入口，默认禁用，需要本次显式 `allowDelete` 授权才让后台只用宿主现有删除能力判断与执行。
- **「装配清单」v1 的真实能力**：`packs/<id>.json` 是 JSON 声明（阶段 / 工具 / 技能 / 建议）；**v1 的 pack 仍是声明 + 软派单**，应用默认只导出它。**技能安装是高级（可选）草稿（S2 opt-in，T9 收进高级折叠区）**：默认只导出 JSON（默认交接产物）；展开「高级（可选）」并勾选后才会把非空清单编译成 `$DSH_HOME/skills/stow-<id>/SKILL.md`（含工作流阶段 / 能力点、建议工具与技能、执行步骤与验收清单；frontmatter 默认 `disable-model-invocation: true`，**不会被模型自动加载**，要启用需手改 + 新会话 / 重启；可回滚）。**归置自身不安装插件、不改 profile、不改变工具可见性**；「一键整理」到预览即止，不会替用户应用；一键应用是另一个人工显式点击的入口（需勾选技能安装）。真机检测（修复前）：写入后当前会话技能列表未刷新（32→32）；已加入 skills.invalidateCache() 刷新修复（待重启复验）。S3 的 worker 派发会调用 restrict 并回传工具面诊断，真机实测可见工具未缩减（67/67），不承诺隔离 / 严格 N / token 收益。
- **按 pack 生成派单草稿（S2）**：`stow_draft` 可选 `packId`；有值时从 `packs` 状态生成父→子结构化软载荷（标题、阶段 / 能力点、建议工具 / 技能、执行步骤、验收清单，固定句说明「只使用上述工具/技能；这是软约束」）。它只是文本：不删工具 schema、不改变 worker 实际可见工具；S3 的 worker 派发会调用 restrict 并回传工具面诊断，真机实测未改变可见工具（67/67），不承诺隔离 / 严格 N / token 收益。
- **真机检测（2026-11-28，DSH 0.2.2-rc.5）**：插件与全部 `stow_*` 工具加载（当时为 10 个；T8 后 11 个、T13 后 12 个）；S1 pack 从 evidence 派生 42 工具 / 27 技能 / 27 行；pipeline 4 步到预览；S2 默认只导出、opt-in 安装/回滚文件正确；S3 派单完成（空清单降级软约束）。**发现并修复**：①插件 Node fs 写技能后 DSH skills 列表不刷新（apply/rollback 现在调用 `skills.invalidateCache()`，响应含 `skillsRefreshed`）；②空 pack dispatch 误报 `toolFaceApplied:true`；③map dispatch 可能复用 pack worker 会话。**本轮修复（待重启复验）**：④技能清单滞后（宿主 `skills.list` 缓存）：`listSkills` 现在合并磁盘技能根补扫（host 优先、按 name 去重）；⑤S3 响应新增 `toolFace.report.visible` 实测字段（restrict 后实际可见工具；取不到时 null + warning，不伪造）。**S3 工具面真机实测（本轮）**：restrict 调用成功，但 worker 实际可见工具仍为 67/67（未缩减，report.visible / leaked 为诊断证据）——因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降。修复需重启后复验；面板 GUI、worker 是否遵守软约束、token 变化仍 not-run。
- **第四屏「清单」与派单档位（S4，2026-11-28）**：清单页按创建时间倒序列出最近 10 份装配清单（标题 / id / 阶段数 / 工具数 / 技能数 / JSON 体积 / 使用次数 / 最近使用，空清单有徽标）；**使用次数 = 应用 + 草稿 + 派发**（tooltip 五项明细），**只统计归置内触达**，未知不写 0；**体积只是清单 JSON 字节数，不是上下文成本**。档位只做**关闭（默认）/ 强制**，从清单页或 `POST /api/guizhi/settings` 修改；强制只约束归置自己的 `/draft` 与 `/dispatch`（`packId` 可省略取最近一份；无清单 400 `PACK_REQUIRED`；`kind: 'map'` 400 `FORCE_REQUIRES_PACK`）；`stow_dispatch` 可带可选 `task`（仅 `kind: 'pack'`，2000 码点截断 + warning）。**真机回填（2026-11-28 重启后，DSH 0.2.2-rc.5）**：`GET state` 新形状与 `<数据根>/settings.json` 落盘、off/force 档位行为（off=扫描草稿；force=最近清单、`kind:'map'` 400 `FORCE_REQUIRES_PACK`）、真实 `stow_dispatch({ kind: 'pack', task })` 与工具面诊断（allowed 14 / skipped 6 / leaked 53 → visible 67，未缩减）、`packUsage` 计数（drafted / dispatched）均已实测；**面板渲染已由用户 2026-11-28 22:42 截图验收**（四页签 / 档位 / 清单列表 / 使用次数 / 口径注均正确）；agent 浏览器仍受 `dsh web` 认证隔离，无法自动截图。**T8–T11 新增（`stow_brief` 第 11 个工具 / 清单行「复制执行简报」/ 技能安装「高级（可选）」折叠区）真机 not-run**：本会话插件是启动时加载的旧代码，需重启 DSH 后按 [`docs/DEMO.md`](docs/DEMO.md) §4.2-15 验收。
- **装配清单分项与删除（T13/T14，2026-11-29）**：工作流页「生成范围」按阶段 / 能力点勾选（默认全选，可全局 / 阶段级全选与全不选）→ `stow_pack_build` / `POST /api/guizhi/pack` 提交 `stageIds + capabilityIds + title`：只保留勾选能力点、未选阶段从 `stageIds` 丢弃（**部分选择不含未选阶段的阶段级工具 / 技能**，清单 id 用有效 `stageIds`）；清单行「查看分项」复用 `POST /api/guizhi/brief` 行内展开（只读、≤3000 码点，超出标记截断）；「删除」二次确认后 `POST /api/guizhi/pack-delete` 先建快照（tag=`delete-pack`）再删 packs / 提案 / 用量 / 导出 JSON，**保留已装 `SKILL.md`**。**真机未验证（not-run）**：生成范围勾选、查看分项展开、删除二次确认与快照回滚——本会话插件是启动时加载的旧代码，需重启 DSH 后按 [`docs/DEMO.md`](docs/DEMO.md) §4.2-16/17/18 验收。
- **强制只覆盖归置入口**：档位只影响归置自己的 `/draft` 与 `/dispatch`；原生 subagent、其他插件与关闭档下的旧行为（扫描草稿、`kind: 'map'` 拆解）**都不受影响**，也不改工具描述文本（注册后不可热改）。关闭档不影响清单的生成与展示。
- **计数只覆盖归置内触达**：使用次数来自归置自己的五个计数点（生成 / 预览 / 应用 / 草稿 / 派发），原生子代理 / 技能调用等归置外使用不可见；「使用 0 次」不代表没用过，未知显示「未知」而不是 0；计数写失败只追加 warning，不影响主流程；归置不统计 token 收益，也不承诺节省 token。
- **空清单会告警**：地图与能力点 evidence 都派生不出工具 / 技能时，`/pack` 与「一键整理」都会在结果区给出 warnings，不把空清单当成可应用内容。
- **真机验证状态（2026-11-29）**：**已验收**：S4 面板四屏 / 档位控件 / 清单页渲染（用户 2026-11-28 22:42 截图肉眼验收）；API / 工具层（GET state 新形状、`settings.json` 落盘、off/force 行为、真实 `pack+task` 派发与工具面诊断、`packUsage` 计数）。**仍待验收（not-run）**：T8–T11 的 `stow_brief` / 清单行「复制执行简报」、T9 技能安装「高级（可选）」折叠区、T13/T14 的生成范围勾选 / 查看分项 / 删除二次确认与删除快照回滚——本会话插件是启动时加载的旧代码，需重启 DSH 后按 [`docs/DEMO.md`](docs/DEMO.md) §4.2-15/16/17/18 验收；worker 是否遵守软约束、token 变化、录屏与用户测试仍 not-run。本 README 不宣称这些未跑项通过。
- **v1.1 / next 计划（均未实现，不是 v1 现状）**：插件行安装与「需要新会话/重启」提示、能力点「生效方式/需单开会话」徽章、工具可见性控制（v-next；当前宿主 restrict 未缩减可见工具，v1 只做诊断）、项目级 `.dsh/skills`、整理页重复/冲突与上下文成本、应用抽屉逐条启用/忽略、冗余**提案**（当前只在地图能力点展开处显示「精简建议」，不生成可应用提案）与来源信任等级、无 client 插件时的 HTML 报告兜底、场景→工作流自动拆解。

## 文档

- 设计：[`docs/superpowers/specs/2026-11-26-guizhi-design.md`](docs/superpowers/specs/2026-11-26-guizhi-design.md)
- 实施计划：内部任务拆解不随仓库分发（以上设计文档为公开参考）。
- 宿主 API 笔记：[`docs/host-notes.md`](docs/host-notes.md)
- 演示与验收：[`docs/DEMO.md`](docs/DEMO.md)
- UI 静态预览：[`docs/ui-preview.html`](docs/ui-preview.html)（本地 `npm run dev`）
- UI 交接说明（2026-11-30 视觉刷新）：[`UI_HANDOFF.md`](UI_HANDOFF.md)

## License

MIT © 2026 聂凡瑛（fanyingnie）
