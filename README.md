<p align="center">
  <img src="icon.svg" width="88" height="88" alt="归置 Stow" />
</p>

<h1 align="center">归置 · Stow</h1>

<p align="center">
  <strong>把插件、工具和技能，按你的工作流归置清楚。</strong><br />
  只读盘点本机 DSH 能力，识别缺口与冗余，生成可审阅、可交接、可回滚的装配清单。
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@fanyingnie/dsh-guizhi"><img src="https://img.shields.io/npm/v/%40fanyingnie%2Fdsh-guizhi?label=npm" alt="npm" /></a>
  <a href="#环境要求"><img src="https://img.shields.io/badge/Node-%E2%89%A524.9-339933" alt="Node" /></a>
  <a href="#环境要求"><img src="https://img.shields.io/badge/DSH-0.2.x-4d6bfe" alt="DSH" /></a>
  <a href="#开发"><img src="https://img.shields.io/badge/tests-664%20passing-2ea44f" alt="Tests" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License" /></a>
</p>

<p align="center">
  <a href="#核心功能">核心功能</a> ·
  <a href="#界面与预览">界面</a> ·
  <a href="#安装">安装</a> ·
  <a href="#快速开始">快速开始</a> ·
  <a href="#安全边界">安全边界</a> ·
  <a href="#开发">开发</a> ·
  <a href="#文档">文档</a>
</p>

---

**归置（Stow）** 是一款 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai) 插件。它盘点本机已安装的插件、工具与技能，结合近 30 天用量和你的工作流场景，整理出阶段地图、装配清单、执行简报与软派单载荷，减少重复选择、无关干扰和交接成本。

> **默认安全**：扫描只读，应用默认只导出 JSON；写入先建快照。安装工作流技能、授权 AI 安装或删除，都需要你显式操作。

归置适合希望理清本机能力、按场景组织工作流，并把配置交给其他会话或协作者复用的人。它不是插件市场或预设管理器，也不会把装配清单变成强制工具隔离。

## 核心功能

| 能力 | 你能得到什么 |
| --- | --- |
| **本机能力盘点** | 一次看清插件、工具、技能及其归属，支持按工具名或归属插件搜索。 |
| **近 30 天用量** | 查看调用次数与最后使用时间；数据不可用时明确显示「未知」，不把它写成 0。 |
| **场景化工作流** | 从 6 个内置场景和一句自定义需求出发，拆解阶段与能力点，标出已有、缺失和冗余。 |
| **可交接装配清单** | 按阶段或能力点裁剪，导出可读 JSON，并生成只读执行简报或结构化软派单草稿。 |
| **预览、快照与回滚** | 应用前查看 diff 与稳定 hash；写入前创建快照和备份，回滚幂等。 |
| **可选 AI 协助** | 查缺补漏默认只读；安装候选或一键精简仅在本次显式授权后执行。 |

**一条完整链路：**

```text
整理：扫描家底 → 场景：选择需求 → 工作流：拆解与装配 → 清单：简报、派单与维护
```

## 效率口径：质量调整效率

归置关注质量调整后的效率，而不只看 token。每个成功任务的综合成本可表示为 **(token + 人工时间 + 返工) / 成功率**；减少返工、工具误用和交接成本，与提升成功率同样是收益。

就装配清单与软派单而言，当前工具可见量不变，不承诺节省 token。建议在真实任务上进行 A/B 实测，记录成功率、返工轮数、工具误用、人工交接时间与 token 消耗，不伪造未测数字或结论。

## 界面与预览

四屏面板采用「安静、清晰的本地工作台」设计：

| 页面 | 主要内容 |
| --- | --- |
| **整理** | 插件 / 工具 / 技能明细切换与搜索、近 30 天未用、归属与用量口径，以及默认折叠的高危精简入口。 |
| **场景** | 6 个内置场景多选、自定义需求、保存与一键前往工作流。 |
| **工作流** | 主链路（一键整理到预览 → 确认应用）、阶段时间线、补漏与目录源、折叠式高级分步操作与回滚。 |
| **清单** | 最近 10 份与展开全部检索、派单模式、执行简报（含剪贴板降级）、行内草稿/派发与删除即时撤销。 |

没有 DSH 也可以先看静态演示：

```bash
npm run dev
# 打开 http://127.0.0.1:7100/
```

预览使用示例数据，支持四屏切换、浅色 / 深色和窄面板演示；不会请求真实 API、扫描本机或执行写入。预览源文件见 [`docs/ui-preview.html`](docs/ui-preview.html)。

## 安装

### 环境要求

- DSH Desktop：`>= 0.2.2-rc.2 < 0.3.0`，当前开发基线为 `0.2.2-rc.5`
- Node.js：`>= 24.9.0`
- 当前包版本：`0.4.0`；仍属 0.x 早期版本，接口与界面可能调整

### 方式一：DSH 面板

1. 打开 DSH 插件页，选择「从本地安装」。
2. 指向本仓库目录，或安装 npm 包 [`@fanyingnie/dsh-guizhi`](https://www.npmjs.com/package/@fanyingnie/dsh-guizhi)。
3. 重启 DSH，在左侧栏打开「归置」。

### 方式二：命令行

```bash
# 从本地目录安装
dsh plugin --profile <profile> add /path/to/dsh-guizhi

# 或从 npm 安装
dsh plugin --profile <profile> add @fanyingnie/dsh-guizhi
```

插件改动通常在下一个会话或重启后生效。

<details>
<summary><strong>方式三：手动编辑 profile</strong></summary>

1. 将本仓库 [`cordis.patch.yml`](cordis.patch.yml) 中的 insert 行合并到 `$DSH_HOME/profiles/<profile>/cordis.patch.yml`。
2. 在该 profile 的 `package.json` 中，将本包加入 `dependencies` 与 `dsh.profile.bundles`。
3. 在 profile 目录运行 `pnpm install`，然后重启 DSH。

完整步骤与验证判据见 [`docs/DEMO.md`](docs/DEMO.md) 和 [`docs/host-notes.md`](docs/host-notes.md)。

</details>

## 快速开始

### 1. 盘点本机能力

打开「整理」，点击「重新扫描」。扫描只读采集插件、工具、技能和近 30 天用量，不调用模型。

### 2. 选择工作场景

在「场景」中勾选一个或多个内置场景，也可以补一句自定义需求，然后保存。

### 3. 建立工作流地图

让会话 Agent 根据已选场景拆解并保存工作流；也可以使用 `stow_map_save` 直接保存阶段、能力点与证据。冗余能力点可附 `suggestion`，作为精简建议。

### 4. 查缺补漏（可选）

在「工作流」中填写并保存一个公共目录源，再点击「查缺补漏」。目录不可达或格式错误时会明确报错，不会伪装成「没有缺口」。

也可点击「让 AI 查缺补漏」：默认只读检索候选；只有你勾选本次授权后，后台 Agent 才可使用宿主现有安装能力。

### 5. 生成、预览并应用清单

1. 点击「生成装配清单」，可按阶段或能力点选择生成范围。
2. 点击「预览变更」，检查 diff 与稳定 hash。
3. 点击「应用」，默认导出 `packs/<id>.json`。
4. 如需撤销，使用本次快照执行「回滚」。

同一标题与同一组阶段会得到确定性的清单 id；再次生成会更新同一份清单。想另建一份，请修改标题。

> 「一键整理」会复用有效扫描，依次完成查缺补漏、生成清单与预览，但**不会替你应用或安装技能**。

### 6. 交接或派发

- **复制执行简报**：在「清单」中取得一份可直接交给 Agent 的只读说明书。
- **生成派单草稿**：生成父到子的结构化软约束文本，面板不会代发。
- **派发 worker**：实验性入口，返回实际工具面诊断，不代表严格隔离已经生效。
- **维护清单**：查看分项或二次确认删除；删除前先建快照，已安装的技能文件会保留。

删除清单的快照用于恢复清单状态、提案与用量记录，不恢复已删除的导出 JSON；需要时可重新「应用」生成。

### 高级选项：安装工作流技能

默认应用只导出清单 JSON。显式勾选「应用时安装工作流技能」后，才会额外写入：

```text
$DSH_HOME/skills/stow-<id>/SKILL.md
```

生成的技能默认带 `disable-model-invocation: true`，不会被模型自动加载。如需启用，请手动调整并新建会话或重启 DSH。技能写入同样支持快照与回滚。

## Agent 工具

归置提供 **12 个 `stow_*` 业务工具**，另有第 13 个只读宿主探针 `stow_probe`。面板与 Agent 复用同一套路由实现；`/pack` 可通过 `capabilityIds` 对所选阶段做分项裁剪。

| 工具 | 用途 |
| --- | --- |
| `stow_scan` | 扫描插件、工具、技能与近 30 天用量。 |
| `stow_status` | 查看状态汇总、当前派单档位与下一步建议。 |
| `stow_map_save` | 保存工作流地图及可选精简建议。 |
| `stow_pack_build` | 从地图生成装配清单，支持按能力点裁剪。 |
| `stow_gaps` | 使用公共目录匹配缺口并生成提案。 |
| `stow_preview` | 只读预览待应用变更与稳定 hash。 |
| `stow_apply` | 先建快照，再导出清单；可选安装工作流技能。 |
| `stow_rollback` | 按快照回滚一次应用，重复执行保持幂等。 |
| `stow_draft` | 生成基于扫描或清单的软派单草稿。 |
| `stow_dispatch` | 拆解地图或实验性派发 worker，并返回工具面诊断。 |
| `stow_brief` | 获取只读执行简报，对应 `POST /api/guizhi/brief`；不写状态、不派发、不改变工具可见性。 |
| `stow_pack_delete` | 二次确认后删除清单；先建快照，保留已安装技能。 |
| `stow_probe` | 只读探测 DSH 宿主能力与版本，不计入业务工具。 |

`stow_brief` 在关闭档要求显式传入 `packId`，否则返回 `PACK_ID_REQUIRED`；强制档可省略并取最近一份清单，没有清单时返回 `PACK_REQUIRED`。

<details>
<summary><strong>HTTP 接口概览（18 条本机路由）</strong></summary>

```text
GET  /api/guizhi/state
GET  /api/guizhi/packs
GET  /api/guizhi/pipeline/status

POST /api/guizhi/{scan,scenarios,map,pack,pack-delete,gaps}
POST /api/guizhi/{preview,apply,rollback,draft,brief,dispatch}
POST /api/guizhi/{settings,sources,pipeline}
```

写路由带本机连接围栏、同源检查与 JSON Content-Type 校验。具体参数、错误码和降级行为见 [`lib/routes.js`](lib/routes.js)。

</details>

## 目录源

查缺补漏使用 **format-1 JSON 索引**。归置不内置默认可信源；面板推荐源也只会填入地址，不会自动保存或发起请求。

```json
{
  "format": 1,
  "plugins": [
    {
      "name": "@example/dsh-web-research",
      "title": "网页调研",
      "description": "实时网页浏览、检索与页面结构抽取"
    }
  ]
}
```

- 每条插件至少包含 `name`，可选 `title`、`description`、`version`。
- `title` 和 `description` 支持字符串或 `{ "en": "...", "zh": "..." }`。
- 仅接受 HTTP(S) 地址；内容只作为数据解析，不执行、不自动安装。
- 目录缓存 6 小时；拉取或校验失败时返回明确错误，主流程仍可继续。

可以从 [`docs/catalog.example.json`](docs/catalog.example.json) 开始维护自托管目录。

## 安全边界

| 边界 | 当前行为 |
| --- | --- |
| **扫描** | 只读；不读凭据，不读与插件或技能无关的会话内容。 |
| **模型调用** | 插件自身不调用模型 API；AI 能力由宿主会话中的 Agent 提供。 |
| **应用变更** | 默认只导出清单；不自动安装插件、不改 profile、不改预设。 |
| **安装与删除** | AI 安装候选和一键精简均需本次显式授权，派单后授权复位。 |
| **写入与删除** | 先预览或确认、写快照、保留台账；具体可恢复范围以快照记录为准。 |
| **外部目录** | schema 校验、缓存、失败显式报错；外部内容不执行。 |
| **工具可见性** | 装配清单和派单文本是软约束，不等于真正缩减 worker 工具面。 |

### 实验性：worker 派发与工具面诊断

`stow_dispatch` 支持 `kind: 'map' | 'pack'`。按清单派发时传入 `packId`，插件会把清单工具名作为 allowlist，并在 worker 创建后调用 `agent.ctx.tools.restrict({ allow })`。

`toolFaceApplied: true` 只表示 `restrict` 调用成功，不代表限制已经生效。`toolFace.report.visible` 是 restrict 后实际可见工具的**实测字段**，`leaked` 记录清单外仍可见的工具；取不到报告时返回 `report: null` 和 warning，不伪造可见列表。

在 DSH `0.2.2-rc.5` 真机实测中，`restrict` 调用成功，但 worker 实际可见工具仍为 **67/67（未缩减）**。因此当前版本不承诺工具面隔离、不承诺严格 N 个工具，也不承诺 token 成本下降；验收应查看 `report.visible` 与 `leaked`，而不是只看 `toolFaceApplied`。

| 情况 | 行为 |
| --- | --- |
| 缺少后台会话服务 | 返回 503，不派发。 |
| 宿主不支持工具面准备 | 降级为软派单并返回 warning。 |
| 创建或投递会话失败 | 返回 502，保留失败记录供重试。 |
| 已有运行中记录 | 返回 409，避免并发重复派发。 |

派单档位只约束归置自己的草稿与派发入口：「强制」档要求按清单执行；原生子代理和其他插件不受影响。

## 数据与隐私

扫描结果和配置默认保存在本机：

```text
$DSH_HOME/guizhi/
├── scan.json / map.json / proposals.json
├── selections.json / sources.json / settings.json
├── packs.json / packUsage.json / dispatch.json
├── packs/<id>.json          # 应用后导出的装配清单
└── snapshots/<id>/          # 快照、备份与写入台账

$DSH_HOME/skills/stow-<id>/SKILL.md
                             # 仅显式选择安装技能时写入
```

- 技能清单会合并宿主结果与磁盘补扫，host 优先、按 name 去重。
- 用量统计只取工具调用名与时间，不保存会话明细；未知数据不会写成 0。
- 清单分别记录生成、预览、应用、草稿与派发五类触达；面板「使用次数」只合计应用、草稿与派发。归置外的调用不可见。
- 只有配置外部目录或主动发起 AI 查缺补漏时，才会访问相应外部服务或宿主后台会话。

## 架构

```text
DSH Web GUI
  └─ client.js：整理 / 场景 / 工作流 / 清单
       └─ /api/guizhi/*（面板每 3 秒轮询状态）
            └─ lib/index.js：宿主适配与插件挂载
                 ├─ lib/routes.js：18 条路由 + 12 个业务工具
                 ├─ lib/*.js：扫描、地图、目录、清单、派单、快照与存储
                 └─ $DSH_HOME/guizhi：本地 JSON 状态与快照
```

纯 ESM、无前端框架、无构建步骤；运行时依赖只有 `yaml`。

## 开发

```bash
pnpm install
npm run dev                      # 静态 UI 预览，默认 127.0.0.1:7100
node --test test/*.test.js       # 664 个测试
npm run verify                   # 语法检查 + 全量测试 + git diff --check
npm run verify -- --syntax-only  # 只做语法检查
npm run verify:coverage          # Node 内置覆盖率
```

项目结构：

```text
client.js          DSH 客户端面板，React.createElement，无 JSX
lib/               宿主适配、业务逻辑、路由与工具
scripts/           静态预览与验证脚本
test/              单元、路由、HTTP 适配与端到端测试
docs/              设计、宿主笔记、演示验收与静态预览
cordis.patch.yml   DSH 插件行
```

在 Electron 自带 Node 的环境中，验证脚本会尝试使用仓库内 `.tools/node/node.exe`；否则请改用独立 Node.js `>= 24.9`。

## 项目状态

- **当前版本**：`v0.4.0`，四屏面板采用「安静、清晰的本地工作台」视觉方向。
- **自动化验证**：664/664 测试通过（此前回归基线为 649）；完整结果以 `npm run verify` 为准。
- **真实宿主验收**：已覆盖主要工作流，但不同项目的证据范围不同；通过项、用户自报项和未运行项均在 [`docs/DEMO.md`](docs/DEMO.md) 中单独标明。
- **后续方向**：插件安装提案、真正的工具可见性控制、项目级 `.dsh/skills`、来源信任等级、场景到工作流的自动拆解等，均不视为当前能力。

## 文档

- [产品与技术设计](docs/superpowers/specs/2026-11-26-guizhi-design.md)
- [宿主 API 笔记](docs/host-notes.md)
- [演示脚本与验收记录](docs/DEMO.md)
- [UI 静态预览](docs/ui-preview.html)
- [UI 交接说明](docs/archive/UI_HANDOFF.md)

v0.4.0 的视觉与交互刷新由 Kimi 3.1 Pro 协助完成。

## 参与与支持

- **欢迎 PR**：bug 修复、文档修正、新场景与公共目录源都欢迎。较大的改动建议先开 Issue 对齐方向；提交前请运行 `npm run verify`。
- **反馈问题**：通过 [GitHub Issues](https://github.com/fanyingnie2163663/dsh-guizhi/issues) 提交，并附上 DSH 版本、`node -v`、复现步骤和截图。
- **点个 Star**：如果归置帮你理清了插件、工具和技能，欢迎给 [fanyingnie2163663/dsh-guizhi](https://github.com/fanyingnie2163663/dsh-guizhi) 点个 Star，让更多人发现它。

## License

[MIT](LICENSE) © 2026 聂凡瑛（fanyingnie）
