/**
 * Guizhi · browser half: the four-screen panel (整理 / 场景 / 工作流 / 清单).
 *
 * Loaded as a plain script through window.__ModuleLoader__.load; the factory
 * receives require and returns a cordis descriptor ({ name, inject, apply }).
 * No build step, no JSX: plain ES2020 + React.createElement only.
 *
 * Visual layer (polish pass): brand header with a live system-status dot and
 * the rescan action; segmented tabs with aria-selected and a sliding
 * indicator; four stat cards with inline SVG icons; a sticky-header tool table
 * with owner chips and a 30-day usage mini bar; scenario chips with inline
 * icons; a timeline-style capability map with evidence grids; a sticky map
 * action bar; and one unified 「操作结果」result card. Every colour/size comes
 * from DSH theme variables with a safe fallback, so the panel follows the
 * shell's light/dark theme. docs/ui-preview.html is a static, non-running
 * visual reference (fake data) for human review.
 *
 * What it mounts (official slot seats, the same ones the shipped plugin/skill
 * pages use; docs/host-notes.md §5):
 * - a row in the shell's left sidebar list (sidebar.panellist);
 * - the page for that row (main, keyed by the same id), visible only while the
 *   row is selected.
 *
 * Four screens, all fed by GET api/guizhi/state polled every 3 seconds:
 * 1. 整理：totals cards (插件/工具/技能/近30天未用) + the tool table (name,
 *    owners, 30-day usage; used30d === null renders 未知, NEVER 0) + rescan.
 * 2. 场景：six built-in chips + one-sentence custom text + save (POST scenarios).
 * 3. 工作流：stage cards with capability dots (have green / missing yellow /
 *    redundant gray), click a capability to expand its 精简建议 (when the host
 *    derived one) and evidence; bottom buttons call 查缺补漏/生成装配清单/预览/
 *    应用/回滚 and 派单草稿, results shown in place. 一键整理 only reaches the
 *    preview: it writes no packs/<id>.json and never applies on its own.
 * 4. 清单：装配清单摘要（packs.items：标题/id/阶段数/工具数/技能数/JSON 体积/
 *    使用次数/最近使用，按 createdAt 倒序最多 10 条，空清单标「空清单」）
 *    + 派单模式档位（关闭/强制，POST settings）+ 边界说明与口径注。只读
 *    GET state；档位以服务端返回为准，保存失败保留原显示并给出可读错误。
 *
 * Transport: every request is document-relative (api/guizhi/...), never
 * root-absolute, because the host deploys the GUI under a base path and serves
 * routes at the origin root (docs/host-notes.md §6). The panel writes no files
 * itself: it only calls its own routes; the host half owns the data root.
 *
 * 真机面板验证 not-run（D5）：本文件只用 node --check 校验过语法，没有把插件
 * 装进测试 profile、没有重启 DSH、没有在真实 Web GUI 里渲染过。docs/ui-preview.html
 * 是静态视觉预览（假数据、非真实面板），不能当作真机验证。手动验证步骤：
 *   1) 按 docs/host-notes.md §8 建 guizhi-test profile 并安装本仓库；
 *   2) 打开侧栏「归置」，确认四屏可切换；
 *   3) 点「重新扫描」，整理页数字应变化；用量未知时用量列显示「未知」；
 *   4) 浏览器 Network 面板确认 api/guizhi/state 每 3 秒返回 200。
 *
 * Failure policy: a shell without the slots seats logs a warning and leaves the
 * GUI untouched; a failed fetch only renders an error banner/line, never throws
 * into the shell. An external plugin must never take the whole GUI boot down.
 *
 * @module @fanyingnie/dsh-guizhi/client
 */
(function () {
  'use strict'

  /** The row id, shared with the main slot key. */
  var PANEL_ID = 'guizhi'
  var SLOT_PANEL_LIST = 'sidebar.panellist'
  var SLOT_MAIN = 'main'
  /**
   * Row order among the shell's global panel rows. The shell's own rows use
   * Plugins 0 / Schedule 10 / skill center 30, so 20 slots 归置 right after
   * Schedule and before the skill center: early enough in a long panel list to
   * become the product's memory hook, without pushing the shell's primary rows
   * (Plugins) down. Keep this a single small number; the shell sorts ascending.
   */
  var PANEL_ORDER = 20
  /** The only version constant in the browser half. */
  var PLUGIN_VERSION = '0.4.0'
  var STYLE_MARKER = 'data-guizhi-style'
  /** Document-relative API prefix (never root-absolute; see module header). */
  var API_BASE = 'api/guizhi/'
  /** State poll interval: the design asks for every 2-5 seconds. */
  var POLL_MS = 3000
  /** Client root context captured at mount; only used by explicit user clicks. */
  var panelContext = null
  /** Must match CUSTOM_MAX_CHARS in lib/scenarios.js (code points; the input
   *  maxlength below counts UTF-16 units, slightly stricter for astral chars). */
  var CUSTOM_MAX_CHARS = 200

  /**
   * The six built-in scenario chips. Duplicated from lib/scenarios.js on
   * purpose: the client half has no build step and may not import host modules.
   * Keep both lists in sync if the vocabulary changes (contract D7).
   */
  var SCENARIOS = [
    { id: 'content', title: '内容生产' },
    { id: 'design', title: '视觉设计' },
    { id: 'dev', title: '研发' },
    { id: 'research', title: '调研' },
    { id: 'office', title: '办公' },
    { id: 'daily', title: '日常' },
  ]

  var TABS = [
    { id: 'clean', title: '整理' },
    { id: 'scenarios', title: '场景' },
    { id: 'map', title: '工作流' },
    { id: 'packs', title: '清单' },
  ]

  var TAB_ICONS = { clean: 'layers', scenarios: 'sparkles', map: 'grid', packs: 'box' }

  /** One inline icon per scenario chip (stroke SVGs, no external assets). */
  var SCENARIO_ICONS = {
    content: 'pen',
    design: 'palette',
    dev: 'code',
    research: 'search',
    office: 'briefcase',
    daily: 'sun',
  }

  var SCENARIO_DETAILS = {
    content: '写作、改写与内容发布',
    design: '界面、图形与视觉资产',
    dev: '编码、调试与项目交付',
    research: '搜索、整理与形成结论',
    office: '文档、表格与日常协作',
    daily: '个人事务与效率管理',
  }

  /**
   * One-click catalog presets. A chip only fills the URL input — it never saves
   * and never requests the source; the user still has to press 「保存」. Keep in
   * sync with the README 「推荐源」 table (guarded by test/client-sync.test.js).
   */
  var SOURCE_PRESETS = [
    {
      id: 'dshopen',
      label: 'dshopen 开放市场',
      url: 'https://dshopen.org/index.json',
      note: '社区索引 · 实测约 3s、缓存约 0.6MB（在 1MB 缓存上限内）',
    },
    {
      id: 'jsdelivr',
      label: 'jsDelivr 精选索引',
      url: 'https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json',
      note: '索引较大 · 实测约 7s、缓存约 3.2MB，超过 1MB 缓存上限，会每次重新拉取',
    },
  ]

  /** Human labels for the evidence keys the host half writes; unknown keys show raw. */
  var EVIDENCE_LABELS = {
    source: '来源',
    plugin: '插件',
    plugins: '插件',
    tool: '工具',
    tools: '工具',
    skill: '技能',
    skills: '技能',
    used30d: '近 30 天用量',
    lastUsedAt: '最后使用',
    at: '时间',
    refs: '引用',
    note: '说明',
    origin: '来源类型',
    overlap: '重叠说明',
    installSource: '安装方式',
    pluginVersion: '插件版本',
    toolUsed30d: '工具近 30 天用量',
  }

  /** Known `origin` values rendered in Chinese; anything else stays raw. */
  var ORIGIN_LABELS = { bundled: '内置（bundled）', custom: '自定义（custom）' }

  var STATUS_LABELS = { have: '已有', missing: '缺', redundant: '冗余' }

  /** Proposal kind chips in the unified result card. */
  var KIND_LABELS = { pack: '装配清单', install: '安装', skill: '技能', plugin: '插件' }

  /** 清单页的派单模式档位（设计 §5.3：只做「关闭 / 强制」）。 */
  var DELEGATE_MODES = [
    { id: 'off', label: '关闭' },
    { id: 'force', label: '强制' },
  ]

  /** 清单页最多展示的行数（按 createdAt 倒序）。 */
  var PACK_LIST_LIMIT = 10

  /** Inline stroke-icon shapes, [tag, props] tuples shared by every icon() call. */
  var ICON_SHAPES = {
    stow: [
      ['path', { d: 'M12 3.4v8.1' }],
      ['path', { d: 'M8.7 8.4 12 11.7l3.3-3.3' }],
      ['path', { d: 'M4 14h16' }],
      ['path', { d: 'M5 14v3.3c0 1.4 1.1 2.5 2.5 2.5h9c1.4 0 2.5-1.1 2.5-2.5V14' }],
      ['path', { d: 'M9.4 17.7h5.2' }],
    ],
    layers: [
      ['path', { d: 'M12 3.6 20 8l-8 4.4L4 8l8-4.4Z' }],
      ['path', { d: 'M4 12.2 12 16.6l8-4.4' }],
      ['path', { d: 'M4 16.2 12 20.6l8-4.4' }],
    ],
    grid: [
      ['rect', { x: 3.5, y: 3.5, width: 7, height: 7, rx: 1.6 }],
      ['rect', { x: 13.5, y: 3.5, width: 7, height: 7, rx: 1.6 }],
      ['rect', { x: 3.5, y: 13.5, width: 7, height: 7, rx: 1.6 }],
      ['rect', { x: 13.5, y: 13.5, width: 7, height: 7, rx: 1.6 }],
    ],
    wrench: [
      ['path', { d: 'M14.6 6.4a3.6 3.6 0 0 0-4.7 4.5L4 16.8 7.2 20l5.9-5.9a3.6 3.6 0 0 0 4.5-4.7l-2.2 2.2-2.4-.6-.6-2.4 2.2-2.2Z' }],
    ],
    sparkles: [
      ['path', { d: 'M11 3.8 12.6 7.6 16.4 9.2 12.6 10.8 11 14.6 9.4 10.8 5.6 9.2 9.4 7.6 11 3.8Z' }],
      ['path', { d: 'M17.4 13.6 18.3 15.7 20.4 16.6 18.3 17.5 17.4 19.6 16.5 17.5 14.4 16.6 16.5 15.7 17.4 13.6Z' }],
    ],
    clock: [
      ['circle', { cx: 12, cy: 12, r: 8 }],
      ['path', { d: 'M12 7.4V12l3.1 2' }],
    ],
    refresh: [
      ['path', { d: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3' }],
      ['path', { d: 'M20 4.4v4.8h-4.8' }],
    ],
    check: [['path', { d: 'M4.8 12.4 9 16.6 19.2 6.4' }]],
    alert: [
      ['path', { d: 'M12 4.4 20.4 19.2H3.6L12 4.4Z' }],
      ['path', { d: 'M12 9.8v4.2' }],
      ['circle', { cx: 12, cy: 16.7, r: 0.8, fill: 'currentColor', stroke: 'none' }],
    ],
    info: [
      ['circle', { cx: 12, cy: 12, r: 8.2 }],
      ['path', { d: 'M12 11v5.2' }],
      ['circle', { cx: 12, cy: 7.8, r: 0.8, fill: 'currentColor', stroke: 'none' }],
    ],
    chevron: [['path', { d: 'M7.6 9.8 12 14.2l4.4-4.4' }]],
    pen: [
      ['path', { d: 'M4 20.2h4L19.4 8.8l-4.2-4.2L4 16.2v4Z' }],
      ['path', { d: 'M13.4 6.4l4.2 4.2' }],
    ],
    palette: [
      ['path', { d: 'M12 3.2a8.8 8.8 0 0 0 0 17.6h1.4a2.4 2.4 0 0 0 1.1-4.5 1.9 1.9 0 0 1 1-3.6h1.9a3 3 0 0 0 3-3A8.8 8.8 0 0 0 12 3.2Z' }],
      ['circle', { cx: 8.2, cy: 10.2, r: 0.9, fill: 'currentColor', stroke: 'none' }],
      ['circle', { cx: 12.2, cy: 7.8, r: 0.9, fill: 'currentColor', stroke: 'none' }],
      ['circle', { cx: 15.8, cy: 10.4, r: 0.9, fill: 'currentColor', stroke: 'none' }],
    ],
    code: [
      ['path', { d: 'M9 7.4 4.4 12 9 16.6' }],
      ['path', { d: 'M15 7.4 19.6 12 15 16.6' }],
    ],
    search: [
      ['circle', { cx: 11, cy: 11, r: 6.4 }],
      ['path', { d: 'M15.8 15.8 20 20' }],
    ],
    briefcase: [
      ['rect', { x: 3.6, y: 7.2, width: 16.8, height: 11.8, rx: 2 }],
      ['path', { d: 'M9 7.2V5.6A1.6 1.6 0 0 1 10.6 4h2.8A1.6 1.6 0 0 1 15 5.6v1.6' }],
      ['path', { d: 'M3.6 12.4h16.8' }],
    ],
    sun: [
      ['circle', { cx: 12, cy: 12, r: 4 }],
      ['path', { d: 'M12 2.6v2.2M12 19.2v2.2M4.4 12H2.2M21.8 12h-2.2M5.8 5.8l1.6 1.6M16.6 16.6l1.6 1.6M18.2 5.8l-1.6 1.6M7.4 16.6l-1.6 1.6' }],
    ],
    box: [
      ['path', { d: 'M12 3.4 20 7.8v8.4L12 20.6 4 16.2V7.8l8-4.4Z' }],
      ['path', { d: 'M4 7.8 12 12.2l8-4.4M12 12.2v8.4' }],
    ],
    dot: [['circle', { cx: 12, cy: 12, r: 3.2, fill: 'currentColor', stroke: 'none' }]],
  }

  var PANEL_REFINEMENT_CSS = `

/* Quiet workbench refresh: hierarchy first, decoration second. */
.gz-root{
  --gz-fb-bg:oklch(.985 .004 255);--gz-fb-card:oklch(1 0 0);--gz-fb-text:oklch(.25 .025 260);
  --gz-fb-text-2:oklch(.46 .03 260);--gz-fb-text-3:oklch(.58 .025 260);
  --gz-fb-border:oklch(.78 .025 260 / .72);--gz-fb-border-soft:oklch(.86 .018 260 / .72);
  --gz-fb-hover:oklch(.94 .012 255);--gz-fb-accent:oklch(.55 .19 262);--gz-fb-accent-ink:oklch(.985 .004 255);
  --gz-fb-focus:oklch(.55 .19 262);--gz-fb-ok:oklch(.52 .14 150);--gz-fb-warn:oklch(.57 .14 65);--gz-fb-danger:oklch(.55 .19 25);
  --gz-accent-soft:color-mix(in oklab,var(--gz-accent) 9%,var(--gz-card-bg));
  width:100%;max-width:1120px;margin:0 auto;padding:28px 32px 0;
  font:14px/1.6 var(--dsw-font-family,"Segoe UI Variable","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif);
  letter-spacing:.002em;
}
.gz-root ::selection{background:var(--gz-accent-soft);color:var(--gz-text)}
.gz-head{gap:10px;padding-bottom:20px;border-bottom:0}
.gz-brandbar{gap:16px}
.gz-brand{gap:12px}
.gz-brand-mark{width:40px;height:40px;border-radius:12px;background:var(--gz-accent-soft);color:var(--gz-accent);border:1px solid color-mix(in oklab,var(--gz-accent) 18%,transparent);box-shadow:none}
.gz-brand-mark .gz-ico{width:20px;height:20px}
.gz-brand-text{gap:9px}
.gz-title{font-size:24px;font-weight:700;letter-spacing:-.025em}
.gz-wordmark{padding:0;border:0;font-size:10px;font-weight:650;letter-spacing:.18em;color:var(--gz-text-3)}
.gz-head-actions{gap:14px}
.gz-sys{padding:0;border:0;background:transparent;font-size:11.5px}
.gz-sys-dot{width:6px;height:6px}
.gz-sys-ready .gz-sys-dot,.gz-sys-loading .gz-sys-dot,.gz-sys-error .gz-sys-dot{box-shadow:none}
.gz-sub{max-width:70ch;font-size:12.5px;line-height:1.65;color:var(--gz-text-2)}
.gz-sub-note{color:var(--gz-text-3)}
.gz-navrow{position:sticky;top:0;z-index:4;flex-wrap:nowrap;gap:24px;padding:0;border-bottom:1px solid var(--gz-border-soft);background:var(--gz-bg)}
.gz-tabs{flex:0 1 440px;gap:0;padding:0;border:0;border-radius:0;background:transparent}
.gz-tab{display:flex;align-items:center;justify-content:center;gap:6px;min-width:0;padding:12px 8px 13px;border-radius:0;font-size:13px;font-weight:550;color:var(--gz-text-3);transition:color 160ms var(--gz-ease)}
.gz-tab .gz-ico{opacity:.85}
.gz-tab:hover{color:var(--gz-text);background:transparent}
.gz-tab:focus-visible{outline-offset:-3px;border-radius:6px}
.gz-tab-on{color:var(--gz-accent);font-weight:650}
.gz-tab-ind{top:auto;bottom:-1px;height:2px;border:0;border-radius:2px;background:var(--gz-accent);box-shadow:none;transition:transform 180ms var(--gz-ease)}
.gz-badges{gap:16px;margin-left:auto}
.gz-badge{gap:5px;padding:0;border:0;background:transparent;font-size:11px;color:var(--gz-text-3)}
.gz-badge-num{font-size:12.5px;font-weight:650;color:var(--gz-text-2)}
.gz-body{gap:16px;padding:26px 0 18px}
.gz-panel{gap:18px;animation:gz-refresh-enter 180ms var(--gz-ease)}
.gz-section{gap:18px}
.gz-section-head{align-items:flex-start;gap:16px}
.gz-section-heading{display:flex;flex-direction:column;gap:4px;min-width:0}
.gz-section-title{font-size:20px;line-height:1.35;font-weight:680;letter-spacing:-.015em}
.gz-section-description{margin:0;max-width:68ch;font-size:12.5px;line-height:1.65;color:var(--gz-text-2)}
.gz-meta{padding-top:4px;font-size:11.5px;white-space:nowrap}
.gz-cards{gap:12px}
.gz-card{gap:9px;padding:18px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg);box-shadow:0 1px 2px oklch(.25 .025 260 / .025)}
.gz-card::before{display:none}
.gz-card:hover{border-color:var(--gz-border);background:var(--gz-card-bg)}
.gz-card-top{gap:8px}
.gz-card-icon{order:2;width:28px;height:28px;margin-left:auto;border-radius:8px;background:var(--gz-accent-soft);color:var(--gz-accent)}
.gz-card-icon .gz-ico{width:15px;height:15px}
.gz-card-label{font-size:12px;font-weight:550;color:var(--gz-text-2)}
.gz-card-num{font-size:34px;line-height:1.05;font-weight:690;letter-spacing:-.035em}
.gz-card-hint{font-size:11.5px;line-height:1.5;color:var(--gz-text-3)}
.gz-card[data-tone=warn] .gz-card-num{color:var(--gz-text)}
.gz-card[data-tone=warn] .gz-card-icon{background:color-mix(in oklab,var(--gz-warn) 10%,var(--gz-card-bg));color:var(--gz-warn)}
.gz-note{padding:10px 12px;border-color:color-mix(in oklab,var(--gz-warn) 22%,transparent);background:color-mix(in oklab,var(--gz-warn) 5%,var(--gz-card-bg));font-size:12px}
.gz-table-toolbar{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.gz-table-heading{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}
.gz-table-title{margin:0;font-size:14px;font-weight:650;color:var(--gz-text)}
.gz-table-count{font-size:11.5px;color:var(--gz-text-3);font-variant-numeric:tabular-nums}
.gz-search{position:relative;display:block;flex:0 1 280px;min-width:190px}
.gz-search>.gz-ico{position:absolute;z-index:1;left:12px;top:50%;transform:translateY(-50%);color:var(--gz-text-3);pointer-events:none}
.gz-search .gz-input{padding-left:35px;padding-right:12px;min-height:38px;background:var(--gz-card-bg)}
.gz-table-card{border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-table-scroll{max-height:56vh}
.gz-table{font-size:13px}
.gz-table th{padding:12px 16px;font-size:10.5px;font-weight:650;letter-spacing:.06em;color:var(--gz-text-3);background:var(--gz-card-bg)}
.gz-table td{padding:12px 16px}
.gz-tool-name{font-size:12.5px;font-weight:550}
.gz-owner-chip{max-width:230px;padding:2px 7px;border:0;border-radius:6px;background:var(--gz-hover);font-size:10.5px;line-height:1.55}
.gz-usage{justify-content:flex-end;min-width:126px}
.gz-usage-bar{flex:0 1 76px;height:5px;background:var(--gz-hover)}
.gz-usage-fill{opacity:.9}
.gz-usage-num{font-size:12.5px;color:var(--gz-text)}
.gz-unknown{padding:1px 0;border:0;background:transparent;font-size:11.5px}
.gz-empty{padding:30px 24px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg);font-size:13px}
.gz-empty-compact{padding:24px}
.gz-empty-icon{width:40px;height:40px;border-radius:12px;background:var(--gz-accent-soft);color:var(--gz-accent)}
.gz-hint{font-size:11.5px;line-height:1.65}
.gz-scenario-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.gz-scenario-grid .gz-chip{position:relative;justify-content:flex-start;align-items:flex-start;gap:11px;min-height:92px;padding:16px;border-color:var(--gz-border-soft);border-radius:12px;background:var(--gz-card-bg);color:var(--gz-text);text-align:left;box-shadow:none;transition:border-color 160ms var(--gz-ease),background-color 160ms var(--gz-ease),transform 120ms var(--gz-ease)}
.gz-scenario-grid .gz-chip:hover{border-color:var(--gz-border);background:var(--gz-card-bg);color:var(--gz-text)}
.gz-scenario-grid .gz-chip:active{transform:scale(.99)}
.gz-scenario-grid .gz-chip-icon{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;flex:0 0 auto;border-radius:8px;background:var(--gz-hover);color:var(--gz-text-2)}
.gz-scenario-grid .gz-chip-copy{display:flex;flex-direction:column;gap:3px;min-width:0;padding-right:10px}
.gz-chip-title{font-size:13.5px;font-weight:620;line-height:1.45}
.gz-chip-detail{font-size:11px;line-height:1.55;color:var(--gz-text-3)}
.gz-scenario-grid .gz-chip-on{border-color:var(--gz-accent);background:var(--gz-accent-soft);color:var(--gz-text);box-shadow:0 0 0 1px color-mix(in oklab,var(--gz-accent) 18%,transparent)}
.gz-scenario-grid .gz-chip-on .gz-chip-icon{background:color-mix(in oklab,var(--gz-accent) 13%,var(--gz-card-bg));color:var(--gz-accent)}
.gz-scenario-grid .gz-chip-check{position:absolute;top:12px;right:12px;color:var(--gz-accent)}
.gz-field{gap:8px;margin-top:2px}
.gz-field-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.gz-field-label{font-size:12.5px;font-weight:620;color:var(--gz-text)}
.gz-input{padding:10px 12px;border-color:var(--gz-border-soft);border-radius:10px;background:var(--gz-card-bg);font-size:13px;line-height:1.6}
.gz-input:hover{border-color:var(--gz-border)}
.gz-input-inline{min-height:36px;padding:7px 10px;font-size:12px}
.gz-counter{font-size:11px}
.gz-btn{min-height:36px;padding:8px 14px;border-color:var(--gz-border-soft);border-radius:9px;background:var(--gz-card-bg);font-size:12.5px;font-weight:570;box-shadow:0 1px 1px oklch(.25 .025 260 / .025);transition:background-color 150ms var(--gz-ease),border-color 150ms var(--gz-ease),color 150ms var(--gz-ease),transform 100ms var(--gz-ease)}
.gz-btn:hover:not(:disabled){border-color:var(--gz-border);background:var(--gz-hover)}
.gz-btn-primary{border-color:var(--gz-accent);background:var(--gz-accent);color:var(--gz-accent-ink);font-weight:650;box-shadow:none}
.gz-btn-primary:hover:not(:disabled){border-color:var(--gz-accent);background:var(--gz-accent);filter:brightness(1.04)}
.gz-btn-primary:disabled{border-color:var(--gz-border-soft);background:var(--gz-hover);color:var(--gz-text-3);opacity:1;filter:none;box-shadow:none;cursor:not-allowed}
.gz-actions-flush{padding-top:16px;border-top:1px solid var(--gz-border-soft)}
.gz-saved{font-size:11.5px;line-height:1.65;color:var(--gz-text-2)}
.gz-map-meta{margin-top:-8px;font-size:12px;color:var(--gz-text-2)}
.gz-timeline{gap:16px}
.gz-stage{gap:12px;padding:0}
.gz-stage-marker{width:30px;padding-top:16px}
.gz-stage-marker::before{top:46px;bottom:-16px;width:1px;background:var(--gz-border-soft)}
.gz-stage-num{width:28px;height:28px;border:1px solid color-mix(in oklab,var(--gz-accent) 17%,transparent);border-radius:9px;background:var(--gz-accent-soft);color:var(--gz-accent);font-size:11.5px}
.gz-stage-body{gap:12px;padding:16px 18px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-stage-title{font-size:14px}
.gz-stage-id{padding:1px 0;background:transparent;font-size:10px}
.gz-stage-count{font-size:11px}
.gz-caps{gap:0;border-top:1px solid var(--gz-border-soft)}
.gz-cap-block{gap:0}
.gz-cap-block+.gz-cap-block{border-top:1px solid var(--gz-border-soft)}
.gz-cap{min-height:44px;padding:10px 6px;border:0;border-radius:8px;background:transparent;font-size:12.5px}
.gz-cap:hover{border-color:transparent;background:var(--gz-hover)}
.gz-cap[aria-expanded=true]{background:var(--gz-hover)}
.gz-cap-icon{width:22px;height:22px;background:transparent}
.gz-cap-status{padding:0;background:transparent;font-size:10.5px}
.gz-cap-have .gz-cap-icon,.gz-cap-missing .gz-cap-icon{background:transparent}
.gz-cap-have .gz-cap-status,.gz-cap-missing .gz-cap-status{background:transparent}
.gz-evidence{margin:0 6px 12px 34px;padding:12px;border:0;border-radius:10px;background:var(--gz-hover);animation:gz-refresh-enter 140ms var(--gz-ease)}
.gz-evidence-grid{gap:8px 20px}
.gz-evidence-key{font-size:10.5px}
.gz-evidence-val{font-size:12px}
.gz-advice{margin:0 0 10px;padding:10px 12px;border:1px solid color-mix(in oklab,var(--gz-accent) 16%,transparent);border-radius:9px;background:var(--gz-accent-soft)}
.gz-sources,.gz-progress{padding:14px 16px;border:1px solid var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-sources{gap:10px}
.gz-sources-head strong{font-size:13px}
.gz-source-preset{border-radius:8px;background:var(--gz-hover)}
.gz-progress{align-items:stretch;gap:8px}
.gz-progress-ring,.gz-progress-list{display:none}
.gz-progress-body{gap:10px}
.gz-progress-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.gz-progress-percent{flex:0 0 auto;color:var(--gz-accent);font-size:13px;font-weight:680;font-variant-numeric:tabular-nums}
.gz-progress-track{position:relative;margin-top:2px}
.gz-progress-track-line{position:absolute;top:15px;right:12.5%;left:12.5%;height:2px;border-radius:2px;background:var(--gz-hover);overflow:hidden}
.gz-progress-track-fill{display:block;width:0;height:100%;border-radius:inherit;background:var(--gz-accent);transition:width 240ms var(--gz-ease)}
.gz-progress-stages{position:relative;z-index:1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));list-style:none;margin:0;padding:0}
.gz-progress-stage{display:flex;min-width:0;flex-direction:column;align-items:center;gap:7px;text-align:center}
.gz-progress-node{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:1px solid var(--gz-border);border-radius:50%;background:var(--gz-card-bg);color:var(--gz-text-3);font-size:11px;font-weight:680;line-height:1;transition:border-color 180ms var(--gz-ease),background-color 180ms var(--gz-ease),color 180ms var(--gz-ease)}
.gz-progress-stage-copy{display:flex;min-width:0;flex-direction:column;gap:1px}
.gz-progress-stage-label{color:var(--gz-text-2);font-size:12px;font-weight:570;line-height:1.5;white-space:nowrap}
.gz-progress-stage-state{color:var(--gz-text-3);font-size:10.5px;line-height:1.5}
.gz-progress-stage[data-state=ok] .gz-progress-node,.gz-progress-stage[data-state=skip] .gz-progress-node{border-color:color-mix(in oklab,var(--gz-ok) 36%,var(--gz-card-bg));background:color-mix(in oklab,var(--gz-ok) 10%,var(--gz-card-bg));color:var(--gz-ok)}
.gz-progress-stage[data-state=ok] .gz-progress-stage-state,.gz-progress-stage[data-state=skip] .gz-progress-stage-state{color:var(--gz-ok)}
.gz-progress-stage[data-state=warn] .gz-progress-node{border-color:color-mix(in oklab,var(--gz-warn) 40%,var(--gz-card-bg));background:color-mix(in oklab,var(--gz-warn) 10%,var(--gz-card-bg));color:var(--gz-warn)}
.gz-progress-stage[data-state=warn] .gz-progress-stage-state{color:var(--gz-warn)}
.gz-progress-stage[data-state=running] .gz-progress-node{border-color:var(--gz-accent);background:var(--gz-accent-soft);color:var(--gz-accent);box-shadow:0 0 0 4px var(--gz-accent-soft)}
.gz-progress-stage[data-state=running] .gz-progress-stage-label,.gz-progress-stage[data-state=running] .gz-progress-stage-state{color:var(--gz-accent)}
.gz-progress-stage[data-state=failed] .gz-progress-node{border-color:var(--gz-danger);background:color-mix(in oklab,var(--gz-danger) 9%,var(--gz-card-bg));color:var(--gz-danger)}
.gz-progress-stage[data-state=failed] .gz-progress-stage-state{color:var(--gz-danger)}
.gz-progress-list li[data-state=ok],.gz-progress-list li[data-state=skip]{color:var(--gz-ok)}
.gz-progress-list li[data-state=warn]{color:var(--gz-warn)}
.gz-progress-list li[data-state=running]{color:var(--gz-accent)}
@container gz (max-width:620px){
  .gz-progress{align-items:center;gap:14px}
  .gz-progress-ring{display:flex}
  .gz-progress-track{display:none}
  .gz-progress-list{display:flex}
  .gz-progress-body{gap:4px}
  .gz-progress-percent{display:none}
}
.gz-actionbar{position:static;bottom:auto;gap:10px;padding:14px 16px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-bg);box-shadow:0 14px 34px -20px oklch(.2 .03 260 / .45)}
.gz-actionbar-heading{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid var(--gz-border-soft)}
.gz-actionbar-heading strong{font-size:13px;font-weight:650;color:var(--gz-text)}
.gz-actionbar-heading span{font-size:11px;color:var(--gz-text-3)}
.gz-actionbar-main{gap:8px}
.gz-actionbar-title{gap:8px 10px}
.gz-actionbar-title .gz-input{max-width:260px}
.gz-actionbar-snap,.gz-actionbar-skill{padding-top:10px}
.gz-details{padding:0 2px;border:0;border-top:1px solid var(--gz-border-soft);border-radius:0;background:transparent}
.gz-details[open]{padding-bottom:8px}
.gz-details>summary{min-height:38px;padding:10px 0 6px;font-size:11.5px}
.gz-danger-drawer{padding:0 16px;border:1px solid color-mix(in oklab,var(--gz-danger) 28%,var(--gz-border-soft));border-radius:14px;background:color-mix(in oklab,var(--gz-danger) 4%,var(--gz-card-bg))}
.gz-danger-drawer[open]{padding-bottom:14px}
.gz-danger-drawer>summary{min-height:42px;padding:10px 0;font-size:12.5px;font-weight:620;color:var(--gz-danger)}
.gz-danger-drawer>summary .gz-ico{color:var(--gz-danger)}
.gz-danger-body{gap:10px;padding-top:2px}
.gz-manual-ops{padding:0 16px;border:1px solid var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-manual-ops[open]{padding-bottom:16px}
.gz-manual-ops>summary{min-height:42px;padding:10px 0;font-size:12.5px;font-weight:620;color:var(--gz-text-2)}
.gz-manual-ops-body{gap:12px;padding-top:4px}
.gz-card-btn{width:100%;text-align:left;font:inherit;color:inherit;cursor:pointer}
.gz-card-btn[aria-pressed=true]{border-color:var(--gz-accent);box-shadow:0 0 0 1px color-mix(in oklab,var(--gz-accent) 22%,transparent)}
.gz-card-btn:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px}
.gz-clean-tools-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.gz-packs-toolbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.gz-brief-fallback{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--gz-border-soft);border-radius:10px;background:var(--gz-hover)}
.gz-brief-fallback-text{min-height:110px;font-family:var(--gz-mono);font-size:11px;line-height:1.55}
.gz-overwrite-warn{display:flex;align-items:center;justify-content:space-between;gap:8px 12px;flex-wrap:wrap;padding:9px 12px;border:1px solid color-mix(in oklab,var(--gz-warn) 28%,transparent);border-radius:10px;background:color-mix(in oklab,var(--gz-warn) 6%,var(--gz-card-bg));font-size:12px;line-height:1.55;color:var(--gz-text-2)}
.gz-overwrite-warn-text{flex:1 1 200px;min-width:0;word-break:break-word}
.gz-result{padding:16px 18px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-result-title{font-size:13px}
.gz-result-kicker{font-size:10px}
.gz-result-icon{border-radius:8px;background:var(--gz-accent-soft);color:var(--gz-accent)}
.gz-result-item{padding:9px 0}
.gz-banner{border-radius:12px}
.gz-packs-mode{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:12px 16px;padding:16px 18px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-packs-mode-label{font-size:12.5px;color:var(--gz-text)}
.gz-seg{padding:3px;border:0;border-radius:10px;background:var(--gz-hover)}
.gz-seg-btn{min-width:58px;padding:6px 14px;border-radius:8px;font-size:12px}
.gz-seg-btn[aria-pressed=true]{background:var(--gz-card-bg);color:var(--gz-accent);box-shadow:0 1px 3px oklch(.25 .025 260 / .1)}
.gz-packs-save{align-self:center;font-size:11.5px}
.gz-packs-boundary{margin-top:-8px;font-size:11.5px}
.gz-pack-list{gap:12px}
.gz-pack-row{gap:12px;padding:18px;border-color:var(--gz-border-soft);border-radius:14px;background:var(--gz-card-bg)}
.gz-pack-row-recent{border-color:color-mix(in oklab,var(--gz-accent) 45%,var(--gz-border-soft));box-shadow:none}
.gz-pack-head{gap:6px 10px}
.gz-pack-title{font-size:14px}
.gz-pack-id{padding:1px 0;background:transparent;font-size:10px}
.gz-pack-badge{border-radius:6px}
.gz-pack-meta{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px 18px;margin:0;padding:14px 0;border-top:1px solid var(--gz-border-soft);border-bottom:1px solid var(--gz-border-soft)}
.gz-pack-meta-item{display:flex;flex-direction:column;gap:2px;min-width:0;white-space:normal!important}
.gz-pack-meta-label{font-size:10.5px;line-height:1.5;color:var(--gz-text-3)}
.gz-pack-meta-value{font-size:12px;line-height:1.55;color:var(--gz-text);word-break:break-word;font-variant-numeric:tabular-nums}
.gz-pack-actions{gap:8px}
.gz-pack-actions .gz-btn{min-height:34px;padding:6px 11px;font-size:11.5px}
.gz-pack-unknown{padding:0;border:0;background:transparent}
.gz-packs-note{padding-top:8px;font-size:11px}
.gz-brief{border-color:var(--gz-border-soft);border-radius:10px;background:var(--gz-hover)}
.gz-brief-stage{background:var(--gz-card-bg)}
.gz-status{min-height:42px;padding:16px 0 20px;font-size:11px}
.gz-status-ver{font-size:10px}
@keyframes gz-refresh-enter{from{opacity:.65;transform:translateY(3px)}to{opacity:1;transform:none}}
@container gz (max-width:760px){
  .gz-root{padding:24px 24px 0}
  .gz-cards,.gz-skel-cards{grid-template-columns:repeat(2,minmax(0,1fr))}
  .gz-scenario-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .gz-pack-meta{grid-template-columns:repeat(3,minmax(0,1fr))}
  .gz-badges{display:none}
  .gz-tabs{flex:1 1 auto;max-width:480px}
}
@container gz (max-width:520px){
  .gz-root{padding:20px 16px 0}
  .gz-head{padding-bottom:16px}
  .gz-brand-mark{width:36px;height:36px}
  .gz-title{font-size:22px}
  .gz-head-actions{gap:10px}
  .gz-sys{font-size:11px}
  .gz-body{padding-top:22px}
  .gz-section-head{gap:8px}
  .gz-section-title{font-size:18px}
  .gz-meta{white-space:normal}
  .gz-card{padding:15px}
  .gz-card-num{font-size:30px}
  .gz-table-toolbar{align-items:stretch;flex-direction:column;gap:10px}
  .gz-clean-tools-right,.gz-packs-toolbar{align-items:stretch;flex-direction:column;width:100%}
  .gz-search{flex:0 0 auto;width:100%;min-width:0}
  .gz-table th,.gz-table td{padding:10px 12px}
  .gz-owner-chip{max-width:170px}
  .gz-pack-meta{grid-template-columns:repeat(2,minmax(0,1fr))}
  .gz-packs-mode{grid-template-columns:auto 1fr}
  .gz-packs-save{grid-column:1/-1}
  .gz-actionbar{bottom:4px;padding:12px}
  .gz-stage-body{padding:14px}
  .gz-stage{gap:8px}
  .gz-stage-marker{width:26px}
}
@container gz (max-width:340px){
  .gz-root{min-width:264px;padding:16px 12px 0}
  .gz-brandbar{align-items:flex-start}
  .gz-brand{gap:8px}
  .gz-wordmark{display:none}
  .gz-head-actions{gap:8px}
  .gz-sys-label{display:none}
  .gz-head .gz-btn{padding:8px 10px;font-size:11.5px}
  .gz-sub-note{display:block;margin-top:2px}
  .gz-tab{gap:4px;padding:11px 4px 12px;font-size:12px}
  .gz-tab .gz-ico{width:12px;height:12px}
  .gz-cards,.gz-skel-cards,.gz-scenario-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .gz-card{padding:12px;min-height:116px}
  .gz-card-label{white-space:normal;font-size:11px}
  .gz-card-icon{width:24px;height:24px}
  .gz-card-num{font-size:27px}
  .gz-card-hint{display:block;font-size:10px}
  .gz-scenario-grid .gz-chip{min-height:104px;padding:12px;gap:8px;flex-direction:column}
  .gz-scenario-grid .gz-chip-copy{padding-right:0}
  .gz-chip-detail{font-size:10px}
  .gz-scenario-grid .gz-chip-check{top:10px;right:10px}
  .gz-stage-marker{display:none}
  .gz-stage-body{padding:12px}
  .gz-evidence{margin-left:6px}
  .gz-cap-status{font-size:10px}
  .gz-pack-row{padding:14px}
  .gz-actionbar-main .gz-btn,.gz-sources-row .gz-btn{flex:1 1 auto}
  .gz-danger-drawer,.gz-manual-ops{padding:0 12px}
  .gz-danger-drawer[open],.gz-manual-ops[open]{padding-bottom:12px}
  .gz-actionbar-title .gz-input,.gz-input-inline{max-width:100%;width:100%}
  .gz-sources-input{flex:1 1 100%}
  .gz-pack-actions .gz-btn{flex:1 1 auto}
}
[data-theme=dark] .gz-root{
  --gz-fb-bg:oklch(.19 .018 260);--gz-fb-card:oklch(.225 .018 260);--gz-fb-text:oklch(.92 .012 260);
  --gz-fb-text-2:oklch(.76 .018 260);--gz-fb-text-3:oklch(.64 .02 260);--gz-fb-border:oklch(.52 .025 260 / .75);
  --gz-fb-border-soft:oklch(.42 .022 260 / .65);--gz-fb-hover:oklch(.275 .02 260);--gz-fb-accent:oklch(.74 .13 255);
  --gz-fb-accent-ink:oklch(.2 .035 260);--gz-fb-focus:oklch(.74 .13 255);--gz-fb-ok:oklch(.75 .15 150);
  --gz-fb-warn:oklch(.78 .14 75);--gz-fb-danger:oklch(.72 .16 25);
}
@media (prefers-color-scheme:dark){
  .gz-root{
    --gz-fb-bg:oklch(.19 .018 260);--gz-fb-card:oklch(.225 .018 260);--gz-fb-text:oklch(.92 .012 260);
    --gz-fb-text-2:oklch(.76 .018 260);--gz-fb-text-3:oklch(.64 .02 260);--gz-fb-border:oklch(.52 .025 260 / .75);
    --gz-fb-border-soft:oklch(.42 .022 260 / .65);--gz-fb-hover:oklch(.275 .02 260);--gz-fb-accent:oklch(.74 .13 255);
    --gz-fb-accent-ink:oklch(.2 .035 260);--gz-fb-focus:oklch(.74 .13 255);--gz-fb-ok:oklch(.75 .15 150);
    --gz-fb-warn:oklch(.78 .14 75);--gz-fb-danger:oklch(.72 .16 25);
  }
}
`

  /** Inject the panel stylesheet once, tagged so re-apply never stacks sheets. */
  function ensureStyle() {
    if (typeof document === 'undefined' || !document.head) return
    if (document.querySelector('style[' + STYLE_MARKER + ']') !== null) return
    var style = document.createElement('style')
    style.setAttribute(STYLE_MARKER, '')
    style.textContent = [
      '.gz-root{--gz-fb-bg:#ffffff;--gz-fb-card:#f7f8fa;--gz-fb-text:#1f2328;--gz-fb-text-2:#59606b;--gz-fb-text-3:#8b919c;--gz-fb-border:rgba(31,35,40,.16);--gz-fb-border-soft:rgba(31,35,40,.09);--gz-fb-hover:rgba(31,35,40,.055);--gz-fb-accent:#2563eb;--gz-fb-accent-ink:#ffffff;--gz-fb-focus:#2563eb;--gz-fb-mono:ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;--gz-fb-ok:#15803d;--gz-fb-warn:#b45309;--gz-fb-danger:#b91c1c;--gz-bg:var(--dsw-alias-bg-base,var(--gz-fb-bg));--gz-card-bg:var(--gz-fb-card);--gz-text:var(--dsw-alias-label-primary,var(--gz-fb-text));--gz-text-2:var(--dsw-alias-label-secondary,var(--gz-fb-text-2));--gz-text-3:var(--dsw-alias-label-tertiary,var(--gz-fb-text-3));--gz-border:var(--dsw-alias-border-l2,var(--gz-fb-border));--gz-border-soft:var(--dsw-alias-border-l3,var(--gz-fb-border-soft));--gz-hover:var(--dsw-alias-interactive-bg-hover,var(--gz-fb-hover));--gz-tint:var(--gz-fb-hover);--gz-accent:var(--dsw-alias-state-business-primary,var(--gz-fb-accent));--gz-accent-ink:var(--dsw-alias-label-primary-inverted,var(--gz-fb-accent-ink));--gz-focus:var(--dsw-focus-ring-color,var(--gz-fb-focus));--gz-focus-w:var(--dsw-focus-ring-width,2px);--gz-radius-sm:var(--dsw-radius-sm,8px);--gz-radius-md:var(--dsw-radius-md,12px);--gz-mono:var(--ds-font-family-code,var(--gz-fb-mono));--gz-ease:var(--ds-ease-in-out,cubic-bezier(.2,.7,.3,1));--gz-ok:var(--gz-fb-ok);--gz-warn:var(--gz-fb-warn);--gz-danger:var(--gz-fb-danger);display:flex;flex-direction:column;box-sizing:border-box;height:100%;min-width:264px;padding:20px 22px 0;color:var(--gz-text);background:var(--gz-bg);overflow:auto;font:13px/1.5 var(--dsw-font-family,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif);container-type:inline-size;container-name:gz;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-scrollbar-bg-l2,var(--gz-fb-border-soft)) transparent}',
      '@media (prefers-color-scheme:dark){.gz-root{--gz-fb-bg:#101216;--gz-fb-card:#171a21;--gz-fb-text:#e8eaed;--gz-fb-text-2:#a7aeb9;--gz-fb-text-3:#7f8794;--gz-fb-border:rgba(232,234,237,.18);--gz-fb-border-soft:rgba(232,234,237,.1);--gz-fb-hover:rgba(232,234,237,.07);--gz-fb-accent:#60a5fa;--gz-fb-accent-ink:#0b1220;--gz-fb-focus:#60a5fa;--gz-fb-ok:#4ade80;--gz-fb-warn:#fbbf24;--gz-fb-danger:#f87171}}',
      '.gz-root *{box-sizing:border-box}',
      '.gz-root ::selection{background:var(--gz-tint)}',
      '.gz-root .gz-ico{display:block;flex:0 0 auto}',
      '.gz-head{display:flex;flex-direction:column;gap:7px;padding-bottom:14px;border-bottom:1px solid var(--gz-border-soft);flex:0 0 auto}',
      '.gz-brandbar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.gz-brand{display:flex;align-items:center;gap:10px;min-width:0}',
      '.gz-brand-mark{display:inline-flex;align-items:center;justify-content:center;width:33px;height:33px;border-radius:10px;background:var(--gz-accent);color:var(--gz-accent-ink);flex:0 0 auto;box-shadow:0 1px 2px rgba(0,0,0,.14)}',
      '.gz-brand-mark .gz-ico{width:18px;height:18px}',
      '.gz-brand-text{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}',
      '.gz-title{margin:0;font-size:20px;line-height:1.2;font-weight:650;letter-spacing:.03em;color:var(--gz-text)}',
      '.gz-wordmark{font-size:10px;line-height:1.6;letter-spacing:.16em;text-transform:uppercase;color:var(--gz-text-3);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 7px}',
      '.gz-head-actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap}',
      '.gz-sys{display:inline-flex;align-items:center;gap:6px;font-size:11px;line-height:1.6;color:var(--gz-text-2);padding:2px 9px 2px 8px;border:1px solid var(--gz-border-soft);border-radius:999px;background:var(--gz-card-bg);white-space:nowrap}',
      '.gz-sys-dot{width:7px;height:7px;border-radius:50%;background:var(--gz-text-3);flex:0 0 auto;transition:background-color 140ms var(--gz-ease)}',
      '.gz-sys-ready .gz-sys-dot{background:var(--gz-ok);box-shadow:0 0 0 3px rgba(22,163,74,.14)}',
      '.gz-sys-loading .gz-sys-dot{background:var(--gz-warn);box-shadow:0 0 0 3px rgba(217,119,6,.14);animation:gz-pulse 1.3s ease-in-out infinite}',
      '.gz-sys-error .gz-sys-dot{background:var(--gz-danger);box-shadow:0 0 0 3px rgba(220,38,38,.14)}',
      '.gz-sub{margin:0;font-size:12px;line-height:1.55;color:var(--gz-text-2);max-width:62ch}',
      '.gz-sub-note{color:var(--gz-text-3)}',
      '.gz-navrow{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-top:12px;flex-wrap:wrap}',
      '.gz-tabs{position:relative;display:flex;align-items:stretch;gap:2px;padding:3px;border:1px solid var(--gz-border-soft);border-radius:12px;background:var(--gz-card-bg);flex:0 1 auto;min-width:0}',
      '.gz-tab{position:relative;z-index:1;flex:1 1 0;min-width:46px;border:0;background:transparent;color:var(--gz-text-2);font:inherit;font-size:12.5px;font-weight:500;line-height:1.4;padding:6px 10px;border-radius:9px;white-space:nowrap;cursor:pointer;transition:color 140ms var(--gz-ease)}',
      '.gz-tab:hover{color:var(--gz-text)}',
      '.gz-tab:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px}',
      '.gz-tab-on{color:var(--gz-text);font-weight:650}',
      '.gz-tab-ind{position:absolute;z-index:0;top:3px;bottom:3px;left:3px;width:calc((100% - 6px)/4);border-radius:9px;background:var(--gz-bg);border:1px solid var(--gz-border-soft);box-shadow:0 1px 2px rgba(0,0,0,.08);transition:transform 160ms var(--gz-ease)}',
      '.gz-badges{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.gz-badge{display:inline-flex;align-items:baseline;gap:5px;font-size:10.5px;line-height:1.7;color:var(--gz-text-2);background:var(--gz-card-bg);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 9px;white-space:nowrap}',
      '.gz-badge-num{font-size:12px;font-weight:650;color:var(--gz-text);font-variant-numeric:tabular-nums}',
      '.gz-body{display:flex;flex-direction:column;gap:14px;flex:1 0 auto;min-height:0;padding:16px 0 6px}',
      '.gz-panel{display:flex;flex-direction:column;gap:14px;outline:none;animation:gz-fade 150ms var(--gz-ease)}',
      '.gz-section{display:flex;flex-direction:column;gap:12px}',
      '.gz-section-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.gz-section-title{margin:0;font-size:14px;font-weight:650;letter-spacing:.01em;color:var(--gz-text)}',
      '.gz-meta{font-size:11px;color:var(--gz-text-3);font-variant-numeric:tabular-nums}',
      '.gz-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}',
      '.gz-card{position:relative;display:flex;flex-direction:column;gap:5px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);padding:12px 13px 11px;background:var(--gz-card-bg);overflow:hidden;transition:border-color 140ms var(--gz-ease),background-color 140ms var(--gz-ease)}',
      '.gz-card::before{content:"";position:absolute;top:0;bottom:0;left:0;width:3px;background:var(--gz-accent);opacity:.7}',
      '.gz-card:hover{border-color:var(--gz-border)}',
      '.gz-card-top{display:flex;align-items:center;gap:6px;color:var(--gz-text-2);min-width:0}',
      '.gz-card-icon{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;background:var(--gz-tint);color:var(--gz-accent);flex:0 0 auto}',
      '.gz-card-label{font-size:11px;font-weight:500;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.gz-card-num{font-size:26px;line-height:1.05;font-weight:660;letter-spacing:-.01em;color:var(--gz-text);font-variant-numeric:tabular-nums}',
      '.gz-card-hint{font-size:10px;line-height:1.45;color:var(--gz-text-3)}',
      '.gz-card[data-tone=warn]::before{background:var(--gz-warn)}',
      '.gz-card[data-tone=warn] .gz-card-icon{background:rgba(217,119,6,.13);color:var(--gz-warn)}',
      '.gz-card[data-tone=warn] .gz-card-num{color:var(--gz-warn)}',
      '.gz-note{display:flex;align-items:flex-start;gap:8px;font-size:11px;line-height:1.55;color:var(--gz-text-2);background:var(--gz-tint);border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-sm);padding:7px 10px}',
      '.gz-note .gz-ico{margin-top:1px;color:var(--gz-warn)}',
      '.gz-details{border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-sm);background:var(--gz-card-bg);padding:0 11px}',
      '.gz-details[open]{padding-bottom:8px}',
      '.gz-details>summary{display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none;padding:8px 0;font-size:11px;line-height:1.4;color:var(--gz-text-2)}',
      '.gz-details>summary::-webkit-details-marker{display:none}',
      '.gz-details>summary .gz-ico{flex:0 0 auto;color:var(--gz-text-3);transition:transform 140ms var(--gz-ease)}',
      '.gz-details>summary>span{min-width:0;word-break:break-word}',
      '.gz-details[open]>summary .gz-ico{transform:rotate(180deg)}',
      '.gz-details[open]>summary .gz-ico:first-child:not(:last-child){transform:none}',
      '.gz-details>summary .gz-ico:last-child:not(:first-child){margin-left:auto}',
      '.gz-details>summary:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px;border-radius:4px}',
      '.gz-danger-drawer{border:1px solid rgba(220,38,38,.28);border-radius:var(--gz-radius-md);background:rgba(220,38,38,.03);padding:0 12px}',
      '.gz-danger-drawer[open]{padding-bottom:10px}',
      '.gz-danger-drawer>summary{font-weight:600;color:var(--gz-danger)}',
      '.gz-danger-drawer>summary .gz-ico{color:var(--gz-danger)}',
      '.gz-danger-body{display:flex;flex-direction:column;gap:8px;padding-top:4px}',
      '.gz-manual-ops{border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);padding:0 12px}',
      '.gz-manual-ops[open]{padding-bottom:12px}',
      '.gz-manual-ops>summary{font-weight:600;color:var(--gz-text-2)}',
      '.gz-manual-ops-body{display:flex;flex-direction:column;gap:10px;padding-top:4px}',
      '.gz-sources-split{display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px dashed var(--gz-border-soft)}',
      '.gz-warn-list{margin:0;padding-left:16px;display:flex;flex-direction:column;gap:3px;font-size:11px;line-height:1.5;color:var(--gz-warn)}',
      '.gz-warn-list li{word-break:break-word}',
      '.gz-table-card{border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);overflow:hidden;background:var(--gz-card-bg)}',
      '.gz-table-scroll{max-height:52vh;overflow:auto;overscroll-behavior:contain}',
      '.gz-table{width:100%;border-collapse:separate;border-spacing:0;font-size:12.5px}',
      '.gz-table th{position:sticky;top:0;z-index:1;text-align:left;font-size:10.5px;font-weight:600;letter-spacing:.04em;color:var(--gz-text-3);background:var(--gz-card-bg);padding:9px 12px;border-bottom:1px solid var(--gz-border-soft);white-space:nowrap}',
      '.gz-table td{padding:8px 12px;border-bottom:1px solid var(--gz-border-soft);vertical-align:middle}',
      '.gz-table tbody tr{transition:background-color 120ms var(--gz-ease)}',
      '.gz-table tbody tr:hover{background:var(--gz-hover)}',
      '.gz-table tbody tr:last-child td{border-bottom:none}',
      '.gz-tool-name{font-family:var(--gz-mono);font-size:12px;white-space:nowrap;color:var(--gz-text)}',
      '.gz-owners{display:inline-flex;flex-wrap:wrap;gap:4px;max-width:100%}',
      '.gz-owner-chip{display:inline-block;max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:10px;line-height:1.8;padding:0 7px;border-radius:999px;border:1px solid var(--gz-border-soft);background:var(--gz-bg);color:var(--gz-text-2)}',
      '.gz-owner-none{color:var(--gz-text-3)}',
      '.gz-usage{display:flex;align-items:center;gap:8px;min-width:108px}',
      '.gz-usage-bar{position:relative;flex:1 1 auto;min-width:38px;height:6px;border-radius:999px;background:var(--gz-tint);overflow:hidden}',
      '.gz-usage-fill{display:block;height:100%;border-radius:999px;background:var(--gz-accent);opacity:.8;transition:width 180ms var(--gz-ease)}',
      '.gz-usage-num{font-size:12px;color:var(--gz-text-2);font-variant-numeric:tabular-nums;min-width:2ch;text-align:right}',
      '.gz-unknown{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--gz-text-3);background:var(--gz-tint);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 8px;line-height:1.7;cursor:help;white-space:nowrap}',
      '.gz-empty{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:24px 20px;border:1px dashed var(--gz-border);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);color:var(--gz-text-2);font-size:12.5px}',
      '.gz-empty-icon{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:10px;background:var(--gz-tint);color:var(--gz-text-2)}',
      '.gz-empty p{margin:0;max-width:62ch;line-height:1.6}',
      '.gz-empty strong{color:var(--gz-text);font-weight:650}',
      '.gz-skel{display:flex;flex-direction:column;gap:12px}',
      '.gz-skel-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}',
      '.gz-skel-block{border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:linear-gradient(90deg,var(--gz-card-bg) 25%,var(--gz-hover) 37%,var(--gz-card-bg) 63%);background-size:400% 100%;animation:gz-shimmer 1.4s linear infinite}',
      '.gz-skel-card{height:88px}',
      '.gz-skel-rows{display:flex;flex-direction:column;gap:1px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);overflow:hidden;background:var(--gz-card-bg)}',
      '.gz-skel-row{height:35px;margin:1px 12px;border-radius:6px;background:linear-gradient(90deg,var(--gz-card-bg) 25%,var(--gz-hover) 37%,var(--gz-card-bg) 63%);background-size:400% 100%;animation:gz-shimmer 1.4s linear infinite}',
      '.gz-chips{display:flex;flex-wrap:wrap;gap:8px}',
      '.gz-chip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--gz-border);border-radius:999px;background:var(--gz-bg);color:var(--gz-text-2);font:inherit;font-size:12.5px;line-height:1.4;padding:6px 13px;cursor:pointer;transition:background-color 140ms var(--gz-ease),border-color 140ms,color 140ms,transform 140ms}',
      '.gz-chip:hover{background:var(--gz-hover);color:var(--gz-text)}',
      '.gz-chip:active{transform:scale(.98)}',
      '.gz-chip:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px}',
      '.gz-chip .gz-chip-check{display:none;color:var(--gz-accent)}',
      '.gz-chip-on{background:var(--gz-tint);border-color:var(--gz-accent);color:var(--gz-accent);font-weight:600;box-shadow:inset 0 0 0 1px var(--gz-accent)}',
      '.gz-chip-on .gz-chip-check{display:inline-flex}',
      '.gz-chip-on .gz-chip-icon{color:var(--gz-accent)}',
      '.gz-chip-icon{display:inline-flex;color:var(--gz-text-3)}',
      '.gz-field{display:flex;flex-direction:column;gap:6px}',
      '.gz-input{width:100%;border:1px solid var(--gz-border);border-radius:var(--gz-radius-sm);background:var(--gz-bg);color:var(--gz-text);font:inherit;font-size:12.5px;line-height:1.55;padding:8px 11px;resize:vertical;transition:border-color 140ms var(--gz-ease),box-shadow 140ms var(--gz-ease)}',
      '.gz-input::placeholder{color:var(--gz-text-3)}',
      '.gz-input:hover{border-color:var(--gz-text-3)}',
      '.gz-input:focus-visible{outline:none;border-color:var(--gz-focus);box-shadow:0 0 0 calc(var(--gz-focus-w) - 1px) var(--gz-focus)}',
      '.gz-input-inline{width:auto;flex:1 1 150px;min-width:110px;max-width:230px;padding:5px 9px;font-size:11.5px}',
      '.gz-counter{display:flex;justify-content:flex-end;gap:8px;font-size:11px;line-height:1.5;color:var(--gz-text-3);font-variant-numeric:tabular-nums}',
      '.gz-counter-warn{color:var(--gz-warn);font-weight:600}',
      '.gz-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px}',
      '.gz-actions-flush{border:0;padding:0}',
      '.gz-saved{font-size:11px;line-height:1.55;color:var(--gz-text-3);word-break:break-word;flex:1 1 200px;min-width:0}',
      '.gz-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--gz-border);border-radius:var(--gz-radius-sm);background:var(--gz-bg);color:var(--gz-text);font:inherit;font-size:12.5px;font-weight:500;line-height:1.2;padding:7px 13px;cursor:pointer;white-space:nowrap;transition:background-color 140ms var(--gz-ease),border-color 140ms,color 140ms,box-shadow 140ms,transform 100ms}',
      '.gz-btn:hover{background:var(--gz-hover)}',
      '.gz-btn:active{transform:translateY(1px)}',
      '.gz-btn:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px}',
      '.gz-btn:disabled{opacity:.45;cursor:not-allowed;transform:none}',
      '.gz-btn-primary{background:var(--gz-accent);border-color:var(--gz-accent);color:var(--gz-accent-ink);font-weight:600}',
      '.gz-btn-primary:hover{background:var(--gz-accent);filter:brightness(1.07)}',
      '.gz-btn-primary:disabled{filter:none}',
      '.gz-map-meta{margin:0;font-size:11.5px;line-height:1.55;color:var(--gz-text-3);word-break:break-word}',
      '.gz-timeline{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}',
      '.gz-stage{position:relative;display:flex;gap:12px;padding-bottom:12px}',
      '.gz-stage:last-child{padding-bottom:0}',
      '.gz-stage-marker{position:relative;flex:0 0 auto;width:26px;display:flex;justify-content:center;padding-top:11px}',
      '.gz-stage-marker::before{content:"";position:absolute;top:34px;bottom:-12px;left:50%;width:2px;transform:translateX(-50%);background:var(--gz-border-soft)}',
      '.gz-stage:last-child .gz-stage-marker::before{display:none}',
      '.gz-stage-num{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:var(--gz-bg);border:1px solid var(--gz-border);color:var(--gz-text-2);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums}',
      '.gz-stage-body{flex:1 1 auto;min-width:0;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);padding:12px 14px;display:flex;flex-direction:column;gap:10px}',
      '.gz-stage-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gz-stage-title{margin:0;font-size:13.5px;font-weight:650;color:var(--gz-text)}',
      '.gz-stage-id{font-family:var(--gz-mono);font-size:10px;line-height:1.8;color:var(--gz-text-3);background:var(--gz-tint);border-radius:999px;padding:0 7px}',
      '.gz-stage-count{margin-left:auto;font-size:10.5px;color:var(--gz-text-3)}',
      '.gz-stage-empty{margin:0;font-size:11.5px;color:var(--gz-text-3)}',
      '.gz-caps{display:flex;flex-direction:column;gap:6px}',
      '.gz-cap-block{display:flex;flex-direction:column;gap:6px}',
      '.gz-cap{display:flex;align-items:center;gap:8px;width:100%;text-align:left;border:1px solid var(--gz-border-soft);border-radius:999px;background:var(--gz-bg);color:var(--gz-text);font:inherit;font-size:12px;line-height:1.4;padding:5px 11px 5px 7px;cursor:pointer;transition:background-color 140ms var(--gz-ease),border-color 140ms,box-shadow 140ms}',
      '.gz-cap:hover{background:var(--gz-hover);border-color:var(--gz-border)}',
      '.gz-cap:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px}',
      '.gz-cap-icon{display:inline-flex;align-items:center;justify-content:center;width:19px;height:19px;border-radius:50%;flex:0 0 auto;background:var(--gz-tint);color:var(--gz-text-2)}',
      '.gz-cap-title{flex:1 1 auto;min-width:0;word-break:break-word}',
      '.gz-cap-status{flex:0 0 auto;font-size:10px;line-height:1.8;font-weight:600;padding:0 8px;border-radius:999px;background:var(--gz-tint);color:var(--gz-text-2);white-space:nowrap}',
      '.gz-cap-status::before{content:"";display:inline-block;width:5px;height:5px;border-radius:50%;margin-right:4px;vertical-align:middle;background:currentColor;opacity:.9}',
      '.gz-cap-chevron{display:inline-flex;color:var(--gz-text-3);transition:transform 140ms var(--gz-ease)}',
      '.gz-cap[aria-expanded=true] .gz-cap-chevron{transform:rotate(180deg)}',
      '.gz-cap-have .gz-cap-icon{background:rgba(22,163,74,.14);color:var(--gz-ok)}',
      '.gz-cap-have .gz-cap-status{background:rgba(22,163,74,.12);color:var(--gz-ok)}',
      '.gz-cap-missing .gz-cap-icon{background:rgba(217,119,6,.15);color:var(--gz-warn)}',
      '.gz-cap-missing .gz-cap-status{background:rgba(217,119,6,.13);color:var(--gz-warn)}',
      '.gz-cap-redundant .gz-cap-icon{background:var(--gz-tint);color:var(--gz-text-3)}',
      '.gz-cap-redundant .gz-cap-title{color:var(--gz-text-2)}',
      '.gz-evidence{margin:0 0 2px 27px;padding:2px 0 2px 12px;border-left:2px solid var(--gz-border-soft);animation:gz-fade 140ms var(--gz-ease)}',
      '.gz-evidence-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr));gap:4px 16px;margin:0}',
      '.gz-evidence-row{display:flex;flex-direction:column;gap:1px;min-width:0;padding:3px 0}',
      '.gz-evidence-key{font-size:10px;line-height:1.5;color:var(--gz-text-3);letter-spacing:.02em}',
      '.gz-evidence-val{font-size:11.5px;line-height:1.5;color:var(--gz-text-2);word-break:break-word}',
      '.gz-evidence-empty{margin:0;font-size:11.5px;color:var(--gz-text-3);padding:2px 0}',
      '.gz-advice{display:flex;flex-direction:column;gap:4px;margin:0 0 8px;padding:8px 10px;border:1px solid var(--gz-border-soft);border-left:3px solid var(--gz-accent);border-radius:var(--gz-radius-sm);background:var(--gz-tint);animation:gz-fade 140ms var(--gz-ease)}',
      '.gz-advice-head{display:flex;align-items:center;gap:6px;font-size:11.5px;font-weight:650;color:var(--gz-text)}',
      '.gz-advice-icon{display:inline-flex;color:var(--gz-accent)}',
      '.gz-advice-text{margin:0;font-size:11.5px;line-height:1.6;color:var(--gz-text-2);word-break:break-word}',
      '.gz-advice-hint{margin:0;font-size:10.5px;line-height:1.5;color:var(--gz-text-3)}',
      '.gz-actionbar{position:sticky;bottom:-4px;z-index:3;display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-bg);box-shadow:0 -8px 20px -14px rgba(0,0,0,.3)}',
      '.gz-actionbar-main{display:flex;flex-wrap:wrap;gap:7px;align-items:center}',
      '.gz-actionbar-snap{display:flex;flex-wrap:wrap;gap:7px;align-items:center;padding-top:8px;border-top:1px dashed var(--gz-border-soft)}',
      '.gz-actionbar-skill{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;padding-top:8px;border-top:1px dashed var(--gz-border-soft)}',
      '.gz-skill-optin{display:inline-flex;align-items:center;gap:6px;font-size:11.5px;line-height:1.5;color:var(--gz-text-2);cursor:pointer;user-select:none}',
      '.gz-quick-skill-optin{flex:1 1 240px;min-width:0}',
      '.gz-skill-optin input{margin:0;accent-color:var(--gz-accent)}',
      '.gz-snap-label{font-size:10.5px;color:var(--gz-text-3);letter-spacing:.02em;white-space:nowrap}',
      '.gz-result{border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);padding:12px 14px;display:flex;flex-direction:column;gap:10px;animation:gz-fade 150ms var(--gz-ease)}',
      '.gz-result-head{display:flex;align-items:flex-start;gap:9px}',
      '.gz-result-icon{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:var(--gz-tint);color:var(--gz-text-2)}',
      '.gz-result[data-tone=success] .gz-result-icon{background:rgba(22,163,74,.14);color:var(--gz-ok)}',
      '.gz-result[data-tone=warn] .gz-result-icon{background:rgba(217,119,6,.14);color:var(--gz-warn)}',
      '.gz-result-headings{display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.gz-result-kicker{font-size:9.5px;line-height:1.5;letter-spacing:.1em;color:var(--gz-text-3)}',
      '.gz-result-title{margin:0;font-size:12.5px;font-weight:650;line-height:1.45;color:var(--gz-text);word-break:break-word}',
      '.gz-result-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;border-top:1px solid var(--gz-border-soft)}',
      '.gz-result-item{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;padding:7px 0;border-bottom:1px solid var(--gz-border-soft);font-size:12px}',
      '.gz-result-item:last-child{border-bottom:none}',
      '.gz-kind-chip{flex:0 0 auto;font-size:10px;font-weight:600;line-height:1.8;color:var(--gz-text-2);background:var(--gz-tint);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 7px;white-space:nowrap}',
      '.gz-result-item-title{flex:1 1 auto;min-width:0;word-break:break-word}',
      '.gz-result-effect{font-size:11px;color:var(--gz-text-3);word-break:break-word}',
      '.gz-result-meta{margin:0;font-size:11.5px;line-height:1.55;color:var(--gz-text-2);word-break:break-word}',
      '.gz-sources{display:flex;flex-direction:column;gap:6px;border:1px solid var(--gz-line,rgba(127,127,127,.24));border-radius:var(--gz-radius-md);padding:10px 12px;background:rgba(127,127,127,.04)}',
      '.gz-sources-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}',
      '.gz-sources-head strong{font-size:12px;font-weight:650;color:var(--gz-text)}',
      '.gz-sources-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gz-sources-presets{display:flex;flex-direction:column;gap:6px}',
      '.gz-sources-input{flex:1 1 260px;min-width:0}',
      '.gz-progress{display:flex;align-items:center;gap:14px;border:1px solid var(--gz-line,rgba(127,127,127,.24));border-radius:var(--gz-radius-md);padding:12px;background:rgba(127,127,127,.05)}',
      '.gz-progress-ring{position:relative;display:flex;align-items:center;justify-content:center;width:72px;height:72px;flex:0 0 auto}',
      '.gz-progress-ring svg{position:absolute;inset:0}',
      '.gz-ring-track{stroke:rgba(127,127,127,.22)}',
      '.gz-ring-value{stroke:var(--gz-accent,#6c8cff);transition:stroke-dashoffset .4s ease}',
      '.gz-ring-num{position:relative;font-size:15px;font-weight:650;color:var(--gz-text)}',
      '.gz-progress-body{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 auto}',
      '.gz-progress-title{font-size:12.5px;font-weight:650;color:var(--gz-text)}',
      '.gz-progress-step{margin:0;font-size:11.5px;line-height:1.5;color:var(--gz-text-2);word-break:break-word}',
      '.gz-progress-list{list-style:none;margin:2px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:4px 10px}',
      '.gz-progress-list li{font-size:10.5px;color:var(--gz-text-3)}',
      '.gz-progress-list li[data-state="ok"]{color:#16a34a}',
      '.gz-progress-list li[data-state="warn"]{color:#d97706}',
      '.gz-hash{font-family:var(--gz-mono);font-size:11px;background:var(--gz-tint);border-radius:6px;padding:1px 6px;color:var(--gz-text-2);word-break:break-all}',
      '.gz-result-ok{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--gz-ok)}',
      '.gz-result-err{display:flex;align-items:flex-start;gap:6px;margin:0;font-size:11.5px;line-height:1.5;color:var(--gz-danger);word-break:break-word}',
      '.gz-result-err .gz-ico{margin-top:2px}',
      '.gz-draft{min-height:120px;font-family:var(--gz-mono);font-size:11.5px;line-height:1.55}',
      '.gz-banner{display:flex;align-items:flex-start;gap:9px;border-radius:var(--gz-radius-md);padding:10px 12px;font-size:12px;line-height:1.5;animation:gz-fade 150ms var(--gz-ease)}',
      '.gz-banner .gz-ico{margin-top:2px}',
      '.gz-banner-error{border:1px solid rgba(220,38,38,.4);background:rgba(220,38,38,.08);color:var(--gz-danger)}',
      '.gz-banner-warn{border:1px solid rgba(217,119,6,.32);background:rgba(217,119,6,.07);color:var(--gz-text-2)}',
      '.gz-banner-body{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.gz-banner-body strong{font-size:12px;font-weight:650;color:var(--gz-text)}',
      '.gz-banner-text{min-width:0;word-break:break-word}',
      '.gz-banner-hint{font-size:10.5px;line-height:1.5;color:var(--gz-text-3);flex:0 1 auto}',
      '.gz-status{display:flex;flex-wrap:wrap;align-items:center;gap:10px;min-height:34px;padding:9px 0 11px;margin-top:2px;border-top:1px solid var(--gz-border-soft);font-size:11px;line-height:1.5;color:var(--gz-text-3);flex:0 0 auto}',
      '.gz-status-ok{color:var(--gz-ok);font-weight:600}',
      '.gz-status-warn{color:var(--gz-warn);font-weight:600}',
      '.gz-status-error{color:var(--gz-danger);font-weight:600;word-break:break-word}',
      '.gz-status-ver{margin-left:auto;font-family:var(--gz-mono);font-size:10.5px;color:var(--gz-text-3)}',
      '.gz-hint{font-size:11px;line-height:1.55;color:var(--gz-text-3);word-break:break-word}',
      '@keyframes gz-pulse{0%,100%{opacity:1}50%{opacity:.3}}',
      '@keyframes gz-fade{from{opacity:0;transform:translateY(2px)}to{opacity:1;transform:none}}',
      '@keyframes gz-shimmer{from{background-position:100% 0}to{background-position:-100% 0}}',
      '@container gz (max-width:520px){.gz-cards,.gz-skel-cards{grid-template-columns:repeat(2,minmax(0,1fr))}.gz-card-num{font-size:23px}.gz-tab{padding:6px 11px}.gz-badges{gap:5px}}',
      '@container gz (max-width:340px){.gz-card-hint{display:none}.gz-badge{padding:0 7px}.gz-btn{padding:6px 10px}.gz-actionbar{padding:9px 10px}.gz-snap-label{display:none}.gz-input-inline{max-width:none}.gz-cap{gap:6px;padding:5px 9px 5px 6px}.gz-cap-status{font-size:9.5px;padding:0 6px}.gz-stage-body{padding:10px 11px}.gz-stage-head{gap:6px}.gz-stage-count{display:none}.gz-evidence{margin-left:14px;padding-left:10px}}',
      '@container gz (max-width:440px){.gz-table th,.gz-table td{padding:8px 9px}.gz-card{padding:11px 11px 10px}.gz-title{font-size:19px}.gz-evidence-grid{gap:4px 12px}.gz-owner-chip{max-width:104px}.gz-usage{min-width:84px}.gz-table{font-size:12px}.gz-tool-name{font-size:11.5px}}',
      '@container gz (max-width:330px){.gz-table thead{display:none}.gz-table,.gz-table tbody{display:block}.gz-table tr{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;padding:8px 10px;border-bottom:1px solid var(--gz-border-soft)}.gz-table tbody tr:last-child{border-bottom:none}.gz-table tbody tr:hover{background:var(--gz-hover)}.gz-table td{display:block;border:0;padding:0}.gz-table td:nth-child(1){flex:1 1 auto;min-width:0}.gz-table td:nth-child(2){order:3;flex:1 1 100%}.gz-table td:nth-child(3){flex:0 0 auto}.gz-usage-bar{min-width:26px}}',
      '.gz-packs-mode{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);padding:10px 12px}',
      '.gz-packs-mode-label{font-size:11.5px;font-weight:650;color:var(--gz-text-2);white-space:nowrap}',
      '.gz-seg{display:inline-flex;align-items:stretch;gap:2px;padding:2px;border:1px solid var(--gz-border-soft);border-radius:10px;background:var(--gz-bg)}',
      '.gz-seg-btn{position:relative;border:0;background:transparent;color:var(--gz-text-2);font:inherit;font-size:12px;line-height:1.4;padding:4px 14px;border-radius:8px;cursor:pointer;transition:background-color 140ms var(--gz-ease),color 140ms}',
      '.gz-seg-btn:hover:not(:disabled){background:var(--gz-hover);color:var(--gz-text)}',
      '.gz-seg-btn:focus-visible{outline:var(--gz-focus-w) solid var(--gz-focus);outline-offset:2px}',
      '.gz-seg-btn[aria-pressed=true]{background:var(--gz-bg);color:var(--gz-text);font-weight:650;box-shadow:inset 0 0 0 1px var(--gz-border),0 1px 2px rgba(0,0,0,.08)}',
      '.gz-seg-btn:disabled{opacity:.45;cursor:not-allowed}',
      '.gz-packs-save{font-size:11px;line-height:1.5;color:var(--gz-text-3);word-break:break-word}',
      '.gz-packs-save[data-tone=ok]{color:var(--gz-ok);font-weight:600}',
      '.gz-packs-save[data-tone=err]{color:var(--gz-danger);font-weight:600}',
      '.gz-packs-boundary{margin:0;font-size:11px;line-height:1.55;color:var(--gz-text-3)}',
      '.gz-pack-list{display:flex;flex-direction:column;gap:8px}',
      '.gz-pack-row{display:flex;flex-direction:column;gap:7px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);padding:10px 12px;transition:border-color 140ms var(--gz-ease)}',
      '.gz-pack-row:hover{border-color:var(--gz-border)}',
      '.gz-pack-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:5px 9px;min-width:0}',
      '.gz-pack-title{margin:0;font-size:13px;font-weight:650;line-height:1.45;color:var(--gz-text);word-break:break-word}',
      '.gz-pack-id{font-family:var(--gz-mono);font-size:10px;line-height:1.8;color:var(--gz-text-3);background:var(--gz-tint);border-radius:999px;padding:0 7px;white-space:nowrap}',
      '.gz-pack-badge{flex:0 0 auto;font-size:10px;font-weight:600;line-height:1.8;color:var(--gz-text-2);background:var(--gz-tint);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 7px;white-space:nowrap}',
      '.gz-pack-badge[data-tone=warn]{color:var(--gz-warn);border-color:rgba(217,119,6,.32);background:rgba(217,119,6,.1)}',
      '.gz-pack-meta{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0;font-size:11px;line-height:1.55;color:var(--gz-text-3)}',
      '.gz-pack-meta > span{white-space:nowrap}',
      '.gz-pack-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gz-pack-actions .gz-btn{padding:5px 10px;font-size:11.5px}',
      '.gz-pack-brief{margin:0;max-height:320px;overflow:auto;padding:8px 10px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-sm);background:var(--gz-tint);color:var(--gz-text-2);font-family:var(--gz-mono);font-size:11px;line-height:1.55;white-space:pre-wrap;word-break:break-word}',
      '.gz-pack-brief-error{margin:0;font-size:11px;line-height:1.55;color:var(--gz-danger);word-break:break-word}',
      '.gz-brief{display:flex;flex-direction:column;gap:10px;margin-top:2px;padding:12px 14px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-md);background:var(--gz-card-bg);max-height:470px;overflow:auto}',
      '.gz-brief-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.gz-brief-heading{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}',
      '.gz-brief-title{margin:0;font-size:13.5px;font-weight:650;line-height:1.4;color:var(--gz-text);word-break:break-word}',
      '.gz-brief-id{font-family:var(--gz-mono);font-size:10px;line-height:1.8;color:var(--gz-text-3);background:var(--gz-tint);border-radius:999px;padding:0 7px;white-space:nowrap}',
      '.gz-brief-badges{display:flex;gap:5px;flex-wrap:wrap}',
      '.gz-brief-badge{font-size:10px;font-weight:600;line-height:1.8;color:var(--gz-text-2);background:var(--gz-tint);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 7px;white-space:nowrap}',
      '.gz-brief-badge[data-tone=muted]{color:var(--gz-text-3)}',
      '.gz-brief-sub{margin:0;font-size:11px;line-height:1.5;color:var(--gz-text-3)}',
      '.gz-brief-stages{display:flex;flex-direction:column;gap:8px}',
      '.gz-brief-stage{border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-sm);background:var(--gz-tint);padding:8px 10px}',
      '.gz-brief-stage-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}',
      '.gz-brief-stage-title{margin:0;font-size:12px;font-weight:650;line-height:1.45;color:var(--gz-text)}',
      '.gz-brief-stage-count{font-size:10px;color:var(--gz-text-3)}',
      '.gz-brief-caps{list-style:none;margin:7px 0 0;padding:0;display:flex;flex-direction:column;gap:7px}',
      '.gz-brief-cap{display:flex;flex-direction:column;gap:4px}',
      '.gz-brief-cap-main{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.gz-brief-status{flex:0 0 auto;font-size:10px;font-weight:650;line-height:1.7;border-radius:999px;padding:0 6px;border:1px solid var(--gz-border-soft);color:var(--gz-text-2);background:var(--gz-card-bg)}',
      '.gz-brief-status[data-tone=ok]{color:var(--gz-ok);border-color:rgba(22,163,74,.3);background:rgba(22,163,74,.08)}',
      '.gz-brief-status[data-tone=warn]{color:var(--gz-warn);border-color:rgba(217,119,6,.3);background:rgba(217,119,6,.08)}',
      '.gz-brief-status[data-tone=muted]{color:var(--gz-text-3);background:var(--gz-tint)}',
      '.gz-brief-cap-title{font-size:12px;font-weight:550;line-height:1.5;color:var(--gz-text);word-break:break-word}',
      '.gz-brief-pills{display:flex;flex-wrap:wrap;gap:4px}',
      '.gz-brief-pill{font-family:var(--gz-mono);font-size:10px;line-height:1.7;border-radius:6px;padding:0 6px;background:var(--gz-card-bg);border:1px solid var(--gz-border-soft);color:var(--gz-text-2)}',
      '.gz-brief-pill.is-skill{color:var(--gz-accent);border-color:rgba(52,120,246,.28);background:rgba(52,120,246,.06)}',
      '.gz-brief-none{font-size:10.5px;color:var(--gz-text-3)}',
      '.gz-brief-block{display:flex;flex-direction:column;gap:5px}',
      '.gz-brief-label{margin:0;font-size:11px;font-weight:650;letter-spacing:.02em;color:var(--gz-text-2)}',
      '.gz-brief-steps{margin:0;padding-left:18px;font-size:11.5px;line-height:1.65;color:var(--gz-text-2)}',
      '.gz-brief-checks{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px;font-size:11.5px;line-height:1.6;color:var(--gz-text-2)}',
      '.gz-brief-checks li{display:flex;align-items:flex-start;gap:6px}',
      '.gz-brief-box{flex:0 0 auto;width:12px;height:12px;margin-top:3px;border:1px solid var(--gz-border);border-radius:3px;background:var(--gz-card-bg)}',
      '.gz-brief-soft{margin:0;font-size:11px;line-height:1.6;color:var(--gz-text-3)}',
      '.gz-btn-danger{border-color:rgba(220,38,38,.45);color:var(--gz-danger)}',
      '.gz-btn-danger:hover:not(:disabled){background:rgba(220,38,38,.08)}',
      '.gz-scope{display:flex;flex-direction:column;gap:8px;padding-top:8px}',
      '.gz-scope-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gz-scope-stage{display:flex;flex-direction:column;gap:4px;border:1px solid var(--gz-border-soft);border-radius:var(--gz-radius-sm);background:var(--gz-bg);padding:7px 9px}',
      '.gz-scope-stage-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gz-scope-stage-title{font-size:12px;font-weight:650;color:var(--gz-text)}',
      '.gz-scope-caps{display:flex;flex-wrap:wrap;gap:4px 14px}',
      '.gz-scope-cap{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;line-height:1.5;color:var(--gz-text-2);cursor:pointer;user-select:none}',
      '.gz-scope-cap input{margin:0;accent-color:var(--gz-accent)}',
      '.gz-scope-stage-head .gz-btn{padding:3px 8px;font-size:10.5px}',
      '.gz-pack-row-recent{border-color:var(--gz-accent);box-shadow:inset 3px 0 0 var(--gz-accent)}',
      '.gz-pack-badge[data-tone=recent]{color:var(--gz-accent);border-color:rgba(52,120,246,.32);background:rgba(52,120,246,.1)}',
      '.gz-actionbar-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.gz-actionbar-title .gz-input{max-width:240px}',
      '.gz-pack-unknown{color:var(--gz-text-3);background:var(--gz-tint);border:1px solid var(--gz-border-soft);border-radius:999px;padding:0 6px;cursor:help}',
      '.gz-packs-note{margin:0;font-size:10.5px;line-height:1.5;color:var(--gz-text-3);border-top:1px dashed var(--gz-border-soft);padding-top:8px}',
      '@media (prefers-reduced-motion:reduce){.gz-root,.gz-root *,.gz-root *::before,.gz-root *::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;scroll-behavior:auto!important}}',
    ].join('\n') + '\n' + PANEL_REFINEMENT_CSS
    document.head.appendChild(style)
  }

  /**
   * The left-sidebar panel row icon (the product's memory hook). One-color
   * currentColor stroke so the shell tints it exactly like its own rows; the
   * same mark is the 64x64 brand graphic in icon.svg and the panel brand mark.
   * The hover tooltip comes from the slot label ("归置"), not from the icon, so
   * no title/self-drawn tooltip is attached here.
   * @param {*} React
   * @returns {Function} React component
   */
  function createIcon(React) {
    return function GuizhiIcon() {
      return React.createElement(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: 18,
          height: 18,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          role: 'img',
          'aria-label': '归置',
          focusable: 'false',
        },
        // 归位：向下的箭头落进收纳盒。
        React.createElement('path', { d: 'M12 3.4v8.1' }),
        React.createElement('path', { d: 'M8.7 8.4 12 11.7l3.3-3.3' }),
        // 收纳盒：开口托盘 + 盒内已归置的一条。
        React.createElement('path', { d: 'M4 14h16' }),
        React.createElement('path', { d: 'M5 14v3.3c0 1.4 1.1 2.5 2.5 2.5h9c1.4 0 2.5-1.1 2.5-2.5V14' }),
        React.createElement('path', { d: 'M9.4 17.7h5.2' }),
      )
    }
  }

  /**
   * One JSON request against the panel routes (document-relative). A non-2xx
   * answer becomes an Error carrying .status and .payload so the caller can
   * render warnings/codes without crashing the panel.
   * @param {string} path path below api/guizhi/
   * @param {{ method?: string, body?: unknown }} [options]
   * @returns {Promise<unknown>}
   */
  function apiRequest(path, options) {
    var settings = options || {}
    var init = { method: settings.method || 'GET', headers: { 'content-type': 'application/json' } }
    if (settings.body !== undefined) init.body = JSON.stringify(settings.body)
    return fetch(API_BASE + path, init).then(function (response) {
      return response.text().then(function (text) {
        var data = null
        if (text !== '') {
          try {
            data = JSON.parse(text)
          } catch (error) {
            data = null
          }
        }
        if (!response.ok) {
          var message = data !== null && typeof data.error === 'string' ? data.error : 'HTTP ' + response.status
          var failure = new Error(message)
          failure.status = response.status
          failure.payload = data
          throw failure
        }
        return data
      })
    })
  }

  /** Render one error for the status line. @param {unknown} error */
  function errorText(error) {
    if (error === null || error === undefined) return '未知错误'
    if (typeof error.message === 'string' && error.message !== '') return error.message
    return String(error)
  }

  /**
   * 30-day usage: null/undefined means UNKNOWN and must never read as 0 (D12).
   * The loose null check is intentional (fix round 1): both null and undefined
   * are "unknown", so every caller uses one rule.
   */
  function usageText(tool) {
    if (tool === null || typeof tool !== 'object') return '未知'
    return tool.used30d == null ? '未知' : String(tool.used30d) // eslint-disable-line eqeqeq
  }

  /**
   * True when the scan HAS tools but every one has null/undefined usage (the
   * scan could not know). F7: an empty tool list is not "unknown" — there is
   * nothing to show, so the 用量未知 note must not appear.
   */
  function usageUnknown(scan) {
    if (scan === null || typeof scan !== 'object' || !Array.isArray(scan.tools)) return true
    if (scan.tools.length === 0) return false
    for (var index = 0; index < scan.tools.length; index += 1) {
      var tool = scan.tools[index]
      if (tool !== null && typeof tool === 'object' && tool.used30d != null) return false // eslint-disable-line eqeqeq
    }
    return true
  }

  /**
   * Truncate one string by code points (Array.from), so a surrogate pair is
   * never split. F7: identical to lib/scenarios.js truncateCustom, which the
   * map route now reuses on the host half.
   * @param {unknown} value @param {number} max @returns {string}
   */
  function truncateByCodePoints(value, max) {
    var text = value === undefined || value === null ? '' : String(value)
    var chars = Array.from(text)
    return chars.length > max ? chars.slice(0, max).join('') : text
  }

  /** Display title for a scenario id. */
  function scenarioTitle(id) {
    for (var index = 0; index < SCENARIOS.length; index += 1) {
      if (SCENARIOS[index].id === id) return SCENARIOS[index].title
    }
    return String(id)
  }

  /** Human label for a capability status. */
  function statusLabel(status) {
    return STATUS_LABELS[status] || String(status || '')
  }

  /** One evidence value as plain text (arrays joined, objects JSON). */
  function evidenceValue(value) {
    if (value === null || value === undefined) return '—'
    if (Array.isArray(value)) {
      var parts = []
      for (var index = 0; index < value.length; index += 1) parts.push(evidenceValue(value[index]))
      return parts.join('、')
    }
    if (typeof value === 'object') {
      try {
        return JSON.stringify(value)
      } catch (error) {
        return String(value)
      }
    }
    return String(value)
  }

  /** Evidence object -> [{label, value}] pairs for the grid (never raw keys only). */
  function evidencePairs(evidence) {
    if (evidence === null || typeof evidence !== 'object' || Array.isArray(evidence)) return []
    var keys = Object.keys(evidence)
    var pairs = []
    for (var index = 0; index < keys.length; index += 1) {
      var key = keys[index]
      var value = evidence[key]
      if (key === 'origin' && typeof value === 'string' && ORIGIN_LABELS[value] !== undefined) value = ORIGIN_LABELS[value]
      pairs.push({ label: EVIDENCE_LABELS[key] || key, value: evidenceValue(value) })
    }
    return pairs
  }

  /**
   * Key shared by the map renderer and GET state's advice view. The host's
   * advice item carries stageId/capabilityId; the panel expands by the same pair.
   */
  function capabilityKey(stageId, capabilityId) {
    return String(stageId) + '::' + String(capabilityId)
  }

  /**
   * GET state advice ({ items }) -> lookup keyed by capabilityKey(). Tolerant of
   * a missing or older host: malformed rows are ignored, so the panel simply
   * shows the evidence grid as before.
   */
  function adviceLookup(advice) {
    var table = {}
    if (advice === null || typeof advice !== 'object' || !Array.isArray(advice.items)) return table
    for (var index = 0; index < advice.items.length; index += 1) {
      var item = advice.items[index]
      if (item === null || typeof item !== 'object') continue
      if (typeof item.stageId !== 'string' || typeof item.capabilityId !== 'string') continue
      if (typeof item.text !== 'string' || item.text === '') continue
      table[capabilityKey(item.stageId, item.capabilityId)] = item
    }
    return table
  }

  /**
   * The panel page: four tabs over one polled state document. Hooks are the
   * shell's React (React.createElement + useState/useEffect/useCallback); no
   * JSX and no build step.
   * @param {*} React
   * @returns {Function} React component
   */
  function createPage(React) {
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useCallback = React.useCallback

    return function GuizhiPage() {
      var viewHook = useState({ loading: true, error: null, data: null, updatedAt: null })
      var view = viewHook[0]
      var setView = viewHook[1]

      var tabHook = useState('clean')
      var tab = tabHook[0]
      var setTab = tabHook[1]

      var toolQueryHook = useState('')
      var toolQuery = toolQueryHook[0]
      var setToolQuery = toolQueryHook[1]

      /** 整理页明细视图切换：tools / plugins / skills（默认 tools）。 */
      var cleanViewHook = useState('tools')
      var cleanView = cleanViewHook[0]
      var setCleanView = cleanViewHook[1]

      function changeTab(next) {
        setTab(next)
        if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return
        var root = document.querySelector('.gz-root[data-dsh-plugin="guizhi"]')
        if (root !== null) root.scrollTop = 0
      }

      var actionHook = useState({ busy: '', message: '', error: '', warnings: [] })
      var action = actionHook[0]
      var setAction = actionHook[1]

      var sourceHook = useState({ url: '', touched: false })
      var sourceDraft = sourceHook[0]
      var setSourceDraft = sourceHook[1]

      /** One-dispatch permission: research is the default; installs are opt-in. */
      var sourceInstallHook = useState(false)
      var sourceInstallAllowed = sourceInstallHook[0]
      var setSourceInstallAllowed = sourceInstallHook[1]

      var scenariosHook = useState({ selected: [], custom: '', touched: false })
      var scenarioDraft = scenariosHook[0]
      var setScenarioDraft = scenariosHook[1]

      var expandedHook = useState('')
      var expandedCap = expandedHook[0]
      var setExpandedCap = expandedHook[1]

      var previewHook = useState(null)
      var preview = previewHook[0]
      var setPreview = previewHook[1]

      var resultHook = useState(null)
      var result = resultHook[0]
      var setResult = resultHook[1]

      var pipelineHook = useState({ status: 'idle', percent: 0, step: null, steps: [] })
      var pipeline = pipelineHook[0]
      var setPipeline = pipelineHook[1]

      var draftHook = useState('')
      var draftText = draftHook[0]
      var setDraftText = draftHook[1]

      /** Opt-in skill install: default false, so apply only exports the pack. */
      var installSkillHook = useState(false)
      var installSkill = installSkillHook[0]
      var setInstallSkill = installSkillHook[1]

      /** Destructive AI pruning requires a fresh, explicit opt-in per dispatch. */
      var allowAiDeleteHook = useState(false)
      var allowAiDelete = allowAiDeleteHook[0]
      var setAllowAiDelete = allowAiDeleteHook[1]

      /** 清单标题：同一标题 + 同一组阶段会生成同一个确定性 pack id（更新同一份）。 */
      var packTitleHook = useState('归置装配清单')
      var packTitle = packTitleHook[0]
      var setPackTitle = packTitleHook[1]

      /** 最近一次生成 / 更新的清单 id：清单页据此高亮该行。 */
      var recentPackHook = useState('')
      var recentPackId = recentPackHook[0]
      var setRecentPackId = recentPackHook[1]

      /** The most recently generated pack id; pack-aware drafts reuse it. */
      var lastPackIdHook = useState('')
      var lastPackId = lastPackIdHook[0]
      var setLastPackId = lastPackIdHook[1]

      var snapshotHook = useState('')
      var snapshotId = snapshotHook[0]
      var setSnapshotId = snapshotHook[1]

      var copyHook = useState('')
      var copyHint = copyHook[0]
      var setCopyHint = copyHook[1]

      /** 清单页派单模式的保存状态：保存中 / 已保存 / 保存失败。 */
      var delegateSaveHook = useState({ busy: false, tone: '', message: '' })
      var delegateSave = delegateSaveHook[0]
      var setDelegateSave = delegateSaveHook[1]
      /** 服务端保存成功后回传的归一化档位；GET state 尚未刷新时以它为准。 */
      var delegateSavedModeHook = useState('')
      var delegateSavedMode = delegateSavedModeHook[0]
      var setDelegateSavedMode = delegateSavedModeHook[1]

      /** 清单行「复制执行简报」状态：正在生成的清单 id / 成功提示 / 错误提示。 */
      var briefCopyHook = useState({ busyId: '', message: '', error: '' })
      var briefCopy = briefCopyHook[0]
      var setBriefCopy = briefCopyHook[1]

      /** 生成范围：capabilityId -> true 表示未选；默认 {} 即全选。 */
      var packScopeExcludedHook = useState({})
      var packScopeExcluded = packScopeExcludedHook[0]
      var setPackScopeExcluded = packScopeExcludedHook[1]

      /** 清单行「查看分项」状态：加载中的 pack id / 展开的 pack id / 文本 / 行内错误。 */
      var packViewHook = useState({ busyId: '', packId: '', text: '', error: '' })
      var packView = packViewHook[0]
      var setPackView = packViewHook[1]

      /** 清单行「删除」二次确认状态：确认态 pack id / 请求中。 */
      var deleteArmHook = useState({ id: '', busy: false })
      var deleteArm = deleteArmHook[0]
      var setDeleteArm = deleteArmHook[1]

      /** 清单行删除后的一键撤销上下文：{ packId, snapshotId, exportedDeleted }。 */
      var deletedUndoHook = useState(null)
      var deletedUndo = deletedUndoHook[0]
      var setDeletedUndo = deletedUndoHook[1]

      /** 剪贴板写入失败时行内展开可读可全选文本：{ packId, text, reason }。 */
      var briefFallbackHook = useState({ packId: '', text: '', reason: '' })
      var briefFallback = briefFallbackHook[0]
      var setBriefFallback = briefFallbackHook[1]

      /** 清单页标题/id 搜索与「展开全部（GET /api/guizhi/packs）」缓存。 */
      var packQueryHook = useState('')
      var packQuery = packQueryHook[0]
      var setPackQuery = packQueryHook[1]

      var allPacksHook = useState({ loading: false, loaded: false, items: null, total: null, error: '' })
      var allPacks = allPacksHook[0]
      var setAllPacks = allPacksHook[1]

      /** Build one inline stroke icon from ICON_SHAPES. */
      function icon(name, size) {
        var shapes = ICON_SHAPES[name] || ICON_SHAPES.dot
        var children = []
        for (var index = 0; index < shapes.length; index += 1) {
          var shape = shapes[index]
          var props = { key: 'shape-' + index }
          for (var key in shape[1]) {
            if (Object.prototype.hasOwnProperty.call(shape[1], key)) props[key] = shape[1][key]
          }
          children.push(h(shape[0], props))
        }
        return h(
          'svg',
          {
            viewBox: '0 0 24 24',
            width: size || 14,
            height: size || 14,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.8,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': 'true',
            focusable: 'false',
            className: 'gz-ico',
          },
          children,
        )
      }

      /** Fetch GET state once (also used by the 3s poll). */
      var loadState = useCallback(function () {
        return apiRequest('state')
          .then(function (payload) {
            // 档位保存回执一旦被服务端 state 确认，就清掉回执、回到以服务端为准；
            // 未被确认期间（in-flight 旧响应 / 失败）回执继续生效。
            var confirmedDelegate = null
            if (payload !== null && typeof payload === 'object' && payload.settings !== null && typeof payload.settings === 'object') {
              var confirmedDoc = payload.settings.delegate
              if (confirmedDoc !== null && typeof confirmedDoc === 'object' && (confirmedDoc.mode === 'off' || confirmedDoc.mode === 'force')) confirmedDelegate = confirmedDoc.mode
            }
            if (confirmedDelegate !== null) {
              setDelegateSavedMode(function (previous) {
                return previous === confirmedDelegate ? '' : previous
              })
            }
            setView({ loading: false, error: null, data: payload, updatedAt: Date.now() })
            return payload
          })
          .catch(function (error) {
            setView(function (previous) {
              return { loading: false, error: errorText(error), data: previous.data, updatedAt: previous.updatedAt }
            })
            return null
          })
      }, [])

      useEffect(function () {
        loadState()
        var timer = setInterval(loadState, POLL_MS)
        return function () {
          clearInterval(timer)
        }
      }, [loadState])

      var data = view.data
      var selections =
        data !== null && data !== undefined && data.selections !== null && typeof data.selections === 'object'
          ? data.selections
          : null
      var selectionsKey = selections === null ? '' : JSON.stringify(selections)

      var sourcesDoc = data !== null && data !== undefined && data.sources !== null && typeof data.sources === 'object' ? data.sources : null
      var sourcesKey = sourcesDoc === null ? '' : JSON.stringify(sourcesDoc)

      /**
       * 第四屏数据：settings.delegate.mode 与 packs 摘要视图（设计 §5.5）。
       * 缺失 / 形状不符一律按「未知」处理，不猜默认值、不把未知当 0。
       */
      var settingsDoc = data !== null && data !== undefined && data.settings !== null && typeof data.settings === 'object' ? data.settings : null
      var delegateDoc = settingsDoc !== null && settingsDoc.delegate !== null && typeof settingsDoc.delegate === 'object' ? settingsDoc.delegate : null
      var serverDelegateMode = delegateDoc !== null && (delegateDoc.mode === 'off' || delegateDoc.mode === 'force') ? delegateDoc.mode : null
      /**
       * 保存回执优先：POST /settings 成功到下一次 GET state 确认之间，服务端
       * state 还是旧档位；这时必须按刚保存的档位渲染（高亮 + 派发闸门），
       * 否则「已保存」提示与按钮状态会矛盾。loadState 看到服务端值等于回执后
       * 会清空回执，回到以服务端为准。
       */
      var effectiveDelegateMode = delegateSavedMode === 'off' || delegateSavedMode === 'force' ? delegateSavedMode : serverDelegateMode
      var packsDoc = data !== null && data !== undefined && data.packs !== null && typeof data.packs === 'object' ? data.packs : null
      var packItems = packsDoc !== null && Array.isArray(packsDoc.items) ? packsDoc.items : null
      /** state.packs.total：截断前的清单总数（服务端契约）；缺失时显示「未知」，不按 0。 */
      var packTotal = packsDoc !== null && typeof packsDoc.total === 'number' && Number.isFinite(packsDoc.total) && packsDoc.total >= 0 ? packsDoc.total : null

      useEffect(function () {
        if (sourcesDoc === null) return
        if (sourceDraft.touched) return
        setSourceDraft({ url: typeof sourcesDoc.url === 'string' ? sourcesDoc.url : '', touched: false })
      }, [sourcesKey])

      useEffect(function () {
        if (selections === null) return
        if (scenarioDraft.touched) return
        setScenarioDraft({
          selected: Array.isArray(selections.selected) ? selections.selected.slice() : [],
          custom: typeof selections.custom === 'string' ? selections.custom : '',
          touched: false,
        })
      }, [selectionsKey])

      /**
       * Run one panel action: busy line, then a status message or a readable
       * error (with schema errors appended). Business warnings are surfaced.
       */
      function runAction(name, request, onSuccess) {
        setAction({ busy: name, message: '', error: '', warnings: [] })
        return Promise.resolve()
          .then(request)
          .then(function (payload) {
            var warnings = payload !== null && typeof payload === 'object' && Array.isArray(payload.warnings) ? payload.warnings : []
            setAction({ busy: '', message: name + '完成', error: '', warnings: warnings })
            loadState()
            if (typeof onSuccess === 'function') onSuccess(payload)
            return payload
          })
          .catch(function (error) {
            var payload = error !== null && error !== undefined ? error.payload : null
            var warnings = payload !== null && typeof payload === 'object' && Array.isArray(payload.warnings) ? payload.warnings : []
            var details = payload !== null && typeof payload === 'object' && Array.isArray(payload.errors) && payload.errors.length > 0 ? '（' + payload.errors.join('；') + '）' : ''
            setAction({ busy: '', message: '', error: errorText(error) + details, warnings: warnings })
            return null
          })
      }

      /** Catalog source form: save/clear the user-supplied format-1 index URL. */
      function onSourceChange(event) {
        var value = event !== null && event !== undefined && event.target !== null && event.target !== undefined ? event.target.value : ''
        setSourceDraft({ url: truncateByCodePoints(value, 500), touched: true })
      }

      function saveSource(url) {
        runAction('保存目录源', function () {
          return apiRequest('sources', { method: 'POST', body: { url: url } })
        }, function (saved) {
          setSourceDraft({ url: saved !== null && typeof saved === 'object' && typeof saved.url === 'string' ? saved.url : '', touched: false })
        })
      }

      function onSaveSource() {
        saveSource(sourceDraft.url)
      }

      function onClearSource() {
        setSourceDraft({ url: '', touched: true })
        saveSource('')
      }

      /** Fill the URL input from a recommended-source chip; never saves, never requests. */
      function applySourcePreset(preset) {
        setSourceDraft({ url: truncateByCodePoints(preset.url, 500), touched: true })
      }

      function renderSources() {
        var busy = action.busy !== ''
        var draftUrl = typeof sourceDraft.url === 'string' ? sourceDraft.url : ''
        var savedUrl = sourcesDoc !== null && typeof sourcesDoc.url === 'string' ? sourcesDoc.url : ''
        var configured = draftUrl.trim() !== ''
        var dirty = draftUrl !== savedUrl
        var dispatch = dispatchView()
        var sourceScoutRunning = dispatch !== null && dispatch.state === 'running'
        var sourceScoutSupported = !(data !== null && data !== undefined && data.dispatchSupported === false)
        var sourceScoutDisabled = busy || sourceScoutRunning || !sourceScoutSupported
        var sourceScoutHint = !sourceScoutSupported
          ? '当前宿主不支持后台派单（缺少后台会话服务）。'
          : sourceInstallAllowed
            ? '已授权本次安装：由后台 AI 联网寻找补漏，并仅使用宿主现有安装能力后回读核验；目录源仍不自动保存。'
            : '让后台 AI 联网检索市场或公开仓库并推荐候选；只给建议，不自动保存或安装。'
        return h('div', { className: 'gz-sources' },
          h('div', { className: 'gz-sources-head' },
            h('strong', {}, '补漏与目录源'),
            h('span', { className: 'gz-hint' }, '区分两种补漏方式：联网 AI 寻找候选 vs 按下方已保存目录本地匹配'),
          ),
          h('div', { className: 'gz-actions gz-actions-flush gz-sources-scout' },
            h('button', {
              type: 'button',
              id: 'gz-source-scout',
              className: 'gz-btn',
              disabled: sourceScoutDisabled,
              title: sourceScoutSupported ? '派发独立后台会话联网寻找目录、插件或技能补漏候选' : sourceScoutHint,
              onClick: onDispatchSources,
            }, '让 AI 联网寻找补漏'),
            h('label', { className: 'gz-skill-optin gz-source-install-optin', htmlFor: 'gz-source-install-allowed' },
              h('input', {
                id: 'gz-source-install-allowed',
                type: 'checkbox',
                checked: sourceInstallAllowed,
                disabled: sourceScoutDisabled,
                onChange: function (event) {
                  setSourceInstallAllowed(event !== null && event !== undefined && event.target !== null && event.target !== undefined && event.target.checked === true)
                },
              }),
              h('span', {}, '允许安装核验通过的候选（本次）'),
            ),
            h('span', { className: 'gz-hint' }, sourceScoutHint),
          ),
          h('div', { className: 'gz-sources-split' },
            h('div', { className: 'gz-sources-presets' },
              h('span', { className: 'gz-hint' }, '已保存目录源（本地匹配用）· 推荐源（第三方 · 非官方）：点一下只填入输入框，不自动保存、不主动联网'),
              h('div', { className: 'gz-chips' }, SOURCE_PRESETS.map(function (preset) {
                return h('button', {
                  key: preset.id,
                  type: 'button',
                  className: 'gz-chip gz-source-preset',
                  title: preset.url + ' —— ' + preset.note + '（点一下只填入，不自动保存）',
                  onClick: function () {
                    applySourcePreset(preset)
                  },
                }, preset.label)
              })),
            ),
            h('div', { className: 'gz-sources-row' },
              h('input', {
                className: 'gz-input gz-sources-input',
                type: 'url',
                inputMode: 'url',
                placeholder: 'https://example.com/catalog.json',
                value: sourceDraft.url,
                onChange: onSourceChange,
                'aria-label': '目录源 URL',
              }),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: onSaveSource }, '保存'),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: onClearSource }, '清空'),
            ),
            h('p', { className: 'gz-hint' }, dirty
              ? '已填入但未保存：点「保存」后才会在「按已保存目录匹配」或「一键整理」时生效。'
              : configured
                ? '已保存：点「一键整理」或手动「按已保存目录匹配」时，会按这份目录比对缺口（不可达时会明确提示）。'
                : '仅支持 http(s) 链接；可点上方推荐源快速填入，或粘贴兼容的目录地址。保存后用于本地静态匹配。'),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（目录格式、缓存与信任边界）'), icon('chevron', 12)),
              h('p', { className: 'gz-hint' }, '不内置默认目录源：推荐源只是快捷填入，外部目录需为 format-1 目录索引且只当数据读取，是否信任由你决定；缓存 6 小时（1MB 缓存上限内有效）。'),
            ),
          ),
        )
      }

      /** Opt-in: install the workflow skill only when the user ticks the box. */
      function onInstallSkillChange(event) {
        var checked =
          event !== null && event !== undefined && event.target !== null && event.target !== undefined && event.target.checked === true
        setInstallSkill(checked)
      }

      /**
       * 切换派单模式（关闭 / 强制）：不做乐观更新，只有服务端 200 后才按返回的
       * 归一化 settings 更新显示；失败保留原显示并给出可读错误。
       */
      function onDelegateModeChange(mode) {
        if (delegateSave.busy) return
        if (mode !== 'off' && mode !== 'force') return
        setDelegateSave({ busy: true, tone: '', message: '保存中…' })
        apiRequest('settings', { method: 'POST', body: { delegate: { mode: mode } } })
          .then(function (payload) {
            var next = ''
            if (payload !== null && typeof payload === 'object') {
              var delegate = payload.delegate !== null && typeof payload.delegate === 'object' ? payload.delegate : null
              if (delegate !== null && (delegate.mode === 'off' || delegate.mode === 'force')) next = delegate.mode
              var nestedDoc = payload.settings !== null && typeof payload.settings === 'object' ? payload.settings : null
              var nestedDelegate = nestedDoc !== null && nestedDoc.delegate !== null && typeof nestedDoc.delegate === 'object' ? nestedDoc.delegate : null
              if (next === '' && nestedDelegate !== null && (nestedDelegate.mode === 'off' || nestedDelegate.mode === 'force')) next = nestedDelegate.mode
            }
            if (next !== '') setDelegateSavedMode(next)
            setDelegateSave({
              busy: false,
              tone: 'ok',
              message: '已保存' + (next === '' ? '（等待状态刷新）' : '（服务端返回：' + (next === 'force' ? '强制' : '关闭') + '）'),
            })
            loadState()
          })
          .catch(function (error) {
            setDelegateSave({ busy: false, tone: 'err', message: '保存失败：' + errorText(error) })
          })
      }

      function onToolQueryChange(event) {
        var value = event !== null && event !== undefined && event.target !== null && event.target !== undefined ? event.target.value : ''
        setToolQuery(truncateByCodePoints(value, 100))
      }

      function onScan() {
        runAction('扫描', function () {
          return apiRequest('scan', { method: 'POST', body: {} })
        })
      }

      function onToggleChip(id) {
        setScenarioDraft(function (previous) {
          var selected = previous.selected.slice()
          var index = selected.indexOf(id)
          if (index >= 0) selected.splice(index, 1)
          else selected.push(id)
          return { selected: selected, custom: previous.custom, touched: true }
        })
      }

      function onCustomChange(event) {
        var value = event !== null && event !== undefined && event.target !== null && event.target !== undefined ? event.target.value : ''
        setScenarioDraft(function (previous) {
          return { selected: previous.selected.slice(), custom: truncateByCodePoints(value, CUSTOM_MAX_CHARS), touched: true }
        })
      }

      function onSaveScenarios() {
        runAction('保存场景', function () {
          return apiRequest('scenarios', { method: 'POST', body: { selected: scenarioDraft.selected, custom: scenarioDraft.custom } })
        }, function (saved) {
          setScenarioDraft({
            selected: Array.isArray(saved.selected) ? saved.selected.slice() : [],
            custom: typeof saved.custom === 'string' ? saved.custom : '',
            touched: false,
          })
        })
      }

      function invalidatePreview() {
        setPreview(null)
      }

      /** One-click chain: poll the real status route immediately, one request at a time. */
      function onPipeline() {
        if (action.busy !== '') return
        var scopeInfo = computeSelectedScope()
        if (scopeInfo.totalCapabilities > 0 && scopeInfo.capabilityIds.length === 0) {
          setAction({ busy: '', message: '', error: '至少选择一个能力点：生成范围里当前没有勾选任何能力点', warnings: [] })
          return
        }
        var pipelineBody = {}
        var customTitle = packTitle.trim()
        if (customTitle !== '') pipelineBody.title = customTitle
        if (scopeInfo.hasExcluded) {
          pipelineBody.stageIds = scopeInfo.stageIds
          pipelineBody.capabilityIds = scopeInfo.capabilityIds
        }
        setInstallSkill(false)
        invalidatePreview()
        setAction({ busy: '一键整理', message: '', error: '', warnings: [] })
        setPipeline({ status: 'running', percent: 0, step: { id: 'scan', label: '检查扫描结果' }, steps: [] })
        var pollTimer = null
        var pollStopped = false
        function stopPipelinePolling() {
          pollStopped = true
          if (pollTimer !== null) clearTimeout(pollTimer)
          pollTimer = null
        }
        function pollPipelineProgress() {
          if (pollStopped) return
          pollTimer = null
          apiRequest('pipeline/status').then(function (progress) {
            // A previous run may still have status=done/failed before this POST
            // initializes its progress. Only running updates belong in the ring;
            // this run's own completion is committed by the POST handlers below.
            if (!pollStopped && progress !== null && typeof progress === 'object' && progress.status === 'running') setPipeline(progress)
          }, function () {
            // A transient status failure must not fail the actual pipeline POST.
          }).then(function () {
            // Schedule only after the previous request settles: no overlapping
            // polls and no late response overwriting a newer pipeline state.
            if (!pollStopped) pollTimer = setTimeout(pollPipelineProgress, 150)
          })
        }
        var pipelineRequest = apiRequest('pipeline', { method: 'POST', body: pipelineBody })
        pollPipelineProgress()
        pipelineRequest.then(function (payload) {
          stopPipelinePolling()
          var pipelineWarnings = payload !== null && typeof payload === 'object' && Array.isArray(payload.warnings) ? payload.warnings : []
          if (payload !== null && typeof payload === 'object' && typeof payload.snapshotId === 'string' && payload.snapshotId !== '') setSnapshotId(payload.snapshotId)
          if (payload !== null && typeof payload === 'object' && payload.preview !== null && typeof payload.preview === 'object' && Array.isArray(payload.preview.items)) {
            setPreview(payload.preview)
          }
          if (payload !== null && typeof payload === 'object' && payload.pack !== null && typeof payload.pack === 'object' && typeof payload.pack.id === 'string' && payload.pack.id !== '') {
            setLastPackId(payload.pack.id)
            setRecentPackId(payload.pack.id)
          }
          setPipeline({ status: 'done', percent: 100, step: null, steps: Array.isArray(payload.steps) ? payload.steps : [] })
          setResult({ kind: 'pipeline', payload: payload })
          setAction({ busy: '', message: '一键整理完成（已到预览，未写入文件）', error: '', warnings: pipelineWarnings })
          loadState()
          if (allPacks.loaded) onExpandAllPacks()
        }, function (error) {
          stopPipelinePolling()
          var payload = error !== null && error !== undefined ? error.payload : null
          var warnings = payload !== null && typeof payload === 'object' && Array.isArray(payload.warnings) ? payload.warnings : []
          var details = payload !== null && typeof payload === 'object' && Array.isArray(payload.errors) && payload.errors.length > 0 ? '（' + payload.errors.join('；') + '）' : ''
          setPipeline({ status: 'failed', percent: 100, step: null, steps: [] })
          setAction({ busy: '', message: '', error: errorText(error) + details, warnings: warnings })
        })
      }

      function onGaps() {
        runAction('按已保存目录匹配', function () {
          return apiRequest('gaps', { method: 'POST', body: {} })
        }, function (payload) {
          invalidatePreview()
          setResult({ kind: 'gaps', payload: payload })
        })
      }

      /** 清单标题输入：标题 + 阶段决定 pack id；空标题由 onPack 拦截。 */
      function onPackTitleChange(event) {
        setPackTitle(event !== null && event !== undefined && event.target ? String(event.target.value) : '')
      }

      function onPack() {
        var map = data !== null && typeof data === 'object' && data.map !== null && typeof data.map === 'object' ? data.map : null
        var stages = map !== null && Array.isArray(map.stages) ? map.stages : []
        if (stages.length === 0) {
          setAction({ busy: '', message: '', error: '还没有工作流阶段：先保存工作流（或让会话里的 agent 调 stow_map_save）', warnings: [] })
          return
        }
        var title = packTitle.trim()
        if (title === '') {
          setAction({ busy: '', message: '', error: '清单标题不能为空：标题 + 阶段决定清单 id', warnings: [] })
          return
        }
        var scopeGroups = mapScopeStages()
        var stageIds = []
        var capabilityIds = []
        for (var scopeIndex = 0; scopeIndex < scopeGroups.length; scopeIndex += 1) {
          var scopeGroup = scopeGroups[scopeIndex]
          // 零能力点的阶段没有可勾选分项：保持旧行为（默认纳入），否则「全选」
          // 与省略 capabilityIds 的产物不一致（服务端会保留它的阶段级工具/技能）。
          if (scopeGroup.capabilities.length === 0) {
            stageIds.push(scopeGroup.id)
            continue
          }
          var selectedKeys = []
          for (var scopeCapIndex = 0; scopeCapIndex < scopeGroup.capabilities.length; scopeCapIndex += 1) {
            var scopeKey = scopeGroup.capabilities[scopeCapIndex].key
            // 没有真实 capabilityId 的兜底 key（含 ::）不提交，避免服务端把它们当未知 id。
            if (packScopeExcluded[scopeKey] !== true && scopeKey.indexOf('::') < 0) selectedKeys.push(scopeKey)
          }
          if (selectedKeys.length > 0) {
            stageIds.push(scopeGroup.id)
            for (var selectedIndex = 0; selectedIndex < selectedKeys.length; selectedIndex += 1) capabilityIds.push(selectedKeys[selectedIndex])
          }
        }
        if (capabilityIds.length === 0) {
          setAction({ busy: '', message: '', error: '至少选择一个能力点：生成范围里当前没有勾选任何能力点', warnings: [] })
          return
        }
        runAction('生成装配清单', function () {
          return apiRequest('pack', { method: 'POST', body: { stageIds: stageIds, capabilityIds: capabilityIds, title: title } })
        }, function (payload) {
          invalidatePreview()
          var generatedPack =
            payload !== null && typeof payload === 'object' && payload.pack !== null && typeof payload.pack === 'object' ? payload.pack : null
          // 新增/更新是服务端的事实（runPack 在写盘前判定），不再拿 ≤3s / ≤10 条的
          // 客户端缓存推断；字段缺失时保持三态「未知」，不猜成新增。
          var existed = payload !== null && typeof payload === 'object' && typeof payload.existed === 'boolean' ? payload.existed : null
          if (generatedPack !== null && typeof generatedPack.id === 'string' && generatedPack.id !== '') {
            setLastPackId(generatedPack.id)
            setRecentPackId(generatedPack.id)
          }
          setResult({ kind: 'pack', payload: payload, existed: existed, title: title })
          if (allPacks.loaded) onExpandAllPacks()
        })
      }

      function onPreview() {
        runAction('预览变更', function () {
          return apiRequest('preview', { method: 'POST', body: {} })
        }, function (payload) {
          setPreview(payload)
          setResult({ kind: 'preview', payload: payload })
        })
      }

      function onApply() {
        if (preview === null || typeof preview !== 'object' || !Array.isArray(preview.items)) {
          setAction({ busy: '', message: '', error: '请先点「预览变更」，再按预览的条目应用', warnings: [] })
          return
        }
        var ids = []
        for (var index = 0; index < preview.items.length; index += 1) ids.push(preview.items[index].id)
        var appliedPreviewItems = preview.items.slice()
        var currentPackId = lastPackId || recentPackId
        runAction('应用', function () {
          return apiRequest('apply', { method: 'POST', body: { ids: ids, installSkill: installSkill === true } })
        }, function (payload) {
          if (payload !== null && typeof payload === 'object' && typeof payload.snapshotId === 'string' && payload.snapshotId !== '') {
            setSnapshotId(payload.snapshotId)
          }
          setResult({
            kind: 'apply',
            payload: payload,
            installSkill: installSkill === true,
            previewItems: appliedPreviewItems,
            currentPackId: currentPackId,
          })
          setInstallSkill(false)
          setPreview(null)
          if (allPacks.loaded) onExpandAllPacks()
        })
      }

      function onSnapshotChange(event) {
        setSnapshotId(event !== null && event !== undefined && event.target ? String(event.target.value) : '')
      }

      function onRollback(explicitSnapshotId) {
        var id = (typeof explicitSnapshotId === 'string' ? explicitSnapshotId : snapshotId).trim()
        if (id === '') {
          setAction({ busy: '', message: '', error: '请先填写快照 id（应用成功后会自动填入）', warnings: [] })
          return
        }
        runAction('回滚', function () {
          return apiRequest('rollback', { method: 'POST', body: { snapshotId: id } })
        }, function (payload) {
          invalidatePreview()
          setDeletedUndo(null)
          setBriefCopy(function (previous) {
            if (previous !== null && typeof previous === 'object' && typeof previous.message === 'string' && previous.message.indexOf('已删除清单') === 0) {
              return { busyId: '', message: '已撤销删除并恢复清单状态。', error: '' }
            }
            return previous
          })
          setResult({ kind: 'rollback', payload: payload })
          if (allPacks.loaded) onExpandAllPacks()
        })
      }

      function onDraft(explicitPackId) {
        var targetPackId = typeof explicitPackId === 'string' ? explicitPackId : lastPackId
        var body = { kind: 'dispatch' }
        if (targetPackId !== '') body.packId = targetPackId
        var usedPackId = targetPackId
        runAction('生成派单草稿', function () {
          return apiRequest('draft', { method: 'POST', body: body })
        }, function (payload) {
          setDraftText(typeof payload.text === 'string' ? payload.text : '')
          setResult({ kind: 'draft', payload: payload, packId: usedPackId })
          setCopyHint('')
        })
      }

      function onCopyDraft() {
        if (draftText === '') return
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(draftText).then(
              function () {
                setCopyHint('已复制到剪贴板，请自行粘贴发送。')
              },
              function () {
                setCopyHint('复制失败：请手动全选下方文本复制。')
              },
            )
            return
          }
        } catch (error) {
          // Fall through to the manual-copy hint.
        }
        setCopyHint('当前环境不支持剪贴板：请手动全选下方文本复制。')
      }

      /**
       * 清单行「复制执行简报」：POST api/guizhi/brief 取文本后写入剪贴板。
       * 剪贴板不可用 / 写入失败时自动展开行内可读/可全选文本框，确保可手动复制。
       */
      function onCopyBrief(pack) {
        if (briefCopy.busyId !== '') return
        var packId = pack !== null && typeof pack === 'object' && typeof pack.id === 'string' ? pack.id : ''
        var displayTitle = pack !== null && typeof pack === 'object' && typeof pack.title === 'string' && pack.title !== '' ? pack.title : '未知'
        if (packId === '') {
          setBriefCopy({ busyId: '', message: '', error: '这份清单缺少 id，无法生成执行简报。' })
          return
        }
        setBriefCopy({ busyId: packId, message: '', error: '' })
        apiRequest('brief', { method: 'POST', body: { packId: packId } })
          .then(function (payload) {
            var text = payload !== null && typeof payload === 'object' && typeof payload.text === 'string' ? payload.text : ''
            if (text === '') {
              setBriefCopy({ busyId: '', message: '', error: '执行简报为空：服务端没有返回 text。' })
              return
            }
            try {
              if (typeof navigator !== 'undefined' && navigator.clipboard !== undefined && typeof navigator.clipboard.writeText === 'function') {
                navigator.clipboard.writeText(payload.text).then(
                  function () {
                    setBriefFallback({ packId: '', text: '', reason: '' })
                    setBriefCopy({ busyId: '', message: '已复制「' + displayTitle + '」执行简报。', error: '' })
                  },
                  function () {
                    setBriefFallback({ packId: packId, text: text, reason: '剪贴板未授权或不可用：已展开下方原文，点「全选」即可复制。' })
                    setBriefCopy({ busyId: '', message: '', error: '复制失败：浏览器未授权剪贴板，请打开执行简报文本手动复制。' })
                  },
                )
                return
              }
            } catch (error) {
              // Fall through to the unsupported fallback.
            }
            setBriefFallback({ packId: packId, text: text, reason: '当前环境不支持自动写入剪贴板：已展开下方原文，点「全选」即可复制。' })
            setBriefCopy({ busyId: '', message: '', error: '当前环境不支持剪贴板：执行简报未能复制，请在下方手动复制。' })
          })
          .catch(function (error) {
            setBriefCopy({ busyId: '', message: '', error: '生成执行简报失败：' + errorText(error) })
          })
      }

      /** The polled dispatch view; null when no background dispatch has ever run. */
      function dispatchView() {
        var value = data !== null && data !== undefined ? data.dispatch : null
        return value !== null && typeof value === 'object' ? value : null
      }

      /** HH:MM for one ISO timestamp; '' when unusable. */
      function dispatchClock(value) {
        if (typeof value !== 'string' || value === '') return ''
        var time = Date.parse(value)
        if (Number.isNaN(time)) return ''
        var date = new Date(time)
        function pad(number) { return number < 10 ? '0' + String(number) : String(number) }
        return pad(date.getHours()) + ':' + pad(date.getMinutes())
      }

      /** One readable line for the dispatch state. */
      function dispatchLabel(dispatch) {
        var state = dispatch !== null && typeof dispatch.state === 'string' ? dispatch.state : 'unknown'
        var started = dispatch !== null ? dispatchClock(dispatch.startedAt) : ''
        var finished = dispatch !== null ? dispatchClock(dispatch.finishedAt) : ''
        var error = dispatch !== null && typeof dispatch.error === 'string' && dispatch.error !== '' ? '：' + dispatch.error : ''
        var prefix = dispatch !== null && dispatch.kind === 'sources'
          ? 'AI 查缺补漏 · '
          : dispatch !== null && dispatch.kind === 'prune'
            ? 'AI 一键精简 · '
            : ''
        if (state === 'running') return prefix + '后台执行中…' + (started === '' ? '' : '（开始于 ' + started + '）')
        if (state === 'done') return prefix + '已完成' + (finished === '' ? '' : '（' + finished + '）')
        if (state === 'timeout') return prefix + '后台执行超时' + error
        if (state === 'lost') return prefix + '后台会话已丢失' + error
        if (state === 'failed') return prefix + '派单失败' + error
        return prefix + '状态未知' + error
      }

      function onDispatch() {
        if (effectiveDelegateMode === 'force') {
          setAction({ busy: '', message: '', error: '「强制」档只接受按清单派发；可先切回关闭再拆地图。', warnings: [] })
          return
        }
        runAction('后台派单', function () {
          return apiRequest('dispatch', { method: 'POST', body: { kind: 'map' } })
        }, function (payload) {
          setResult({ kind: 'dispatch', payload: payload })
        })
      }

      /** Panel-only gap scouting: install permission applies to this dispatch only. */
      function onDispatchSources() {
        if (data !== null && data !== undefined && data.dispatchSupported === false) {
          setAction({ busy: '', message: '', error: '当前宿主不支持后台派单（缺少后台会话服务）。', warnings: [] })
          return
        }
        var allowInstall = sourceInstallAllowed === true
        runAction('AI 查缺补漏派单', function () {
          return apiRequest('dispatch', { method: 'POST', body: { kind: 'sources', allowInstall: allowInstall } })
        }, function (payload) {
          setResult({ kind: 'dispatchSources', payload: payload, allowInstall: allowInstall })
          setSourceInstallAllowed(false)
        })
      }

      /** Panel-only pruning: destructive work requires an explicit per-run opt-in. */
      function onDispatchPrune() {
        if (data !== null && data !== undefined && data.dispatchSupported === false) {
          setAction({ busy: '', message: '', error: '当前宿主不支持后台派单（缺少后台会话服务）。', warnings: [] })
          return
        }
        if (!allowAiDelete) {
          setAction({ busy: '', message: '', error: '先勾选「允许 AI 删除（本次）」，再使用一键精简。', warnings: [] })
          return
        }
        runAction('AI 一键精简派单', function () {
          return apiRequest('dispatch', { method: 'POST', body: { kind: 'prune', allowDelete: true } })
        }, function (payload) {
          setResult({ kind: 'dispatchPrune', payload: payload })
          setAllowAiDelete(false)
        })
      }

      /**
       * S3: dispatch one experimental worker for the most recent pack and report
       * the tool-face diagnostics the host returns (toolFace.report). The panel
       * never assumes the visible tool set changed: toolFaceApplied only means
       * restrict was called, and the real-machine reading stayed 67/67.
       */
      function onDispatchPack(explicitPackId) {
        var forceMode = effectiveDelegateMode === 'force'
        var targetPackId = typeof explicitPackId === 'string' ? explicitPackId : lastPackId
        // off 档保持旧行为：必须有目标 pack id（来自行内按钮或最近一次生成）；
        // force 档允许省略，由服务端解析最近一份装配清单（400 PACK_REQUIRED 照常展示）。
        if (!forceMode && targetPackId === '') {
          setAction({ busy: '', message: '', error: '先生成装配清单：派发 worker 需要最近一次装配清单 id', warnings: [] })
          return
        }
        var packId = targetPackId
        runAction('派发 worker（实验性）', function () {
          if (forceMode && packId === '') {
            return apiRequest('dispatch', { method: 'POST', body: { kind: 'pack' } })
          }
          return apiRequest('dispatch', { method: 'POST', body: { kind: 'pack', packId: packId } })
        }, function (payload) {
          setResult({ kind: 'dispatchPack', payload: payload, packId: packId })
        })
      }

      /** Open the background Session only when the user explicitly clicks it. */
      function onOpenDispatchSession(sessionId) {
        try {
          if (panelContext === null || panelContext === undefined || typeof panelContext.get !== 'function') return
          var uiWorkspace = panelContext.get('uiWorkspace', false)
          if (uiWorkspace !== undefined && uiWorkspace !== null && typeof uiWorkspace.openSession === 'function') {
            uiWorkspace.openSession(sessionId)
          }
        } catch (error) {
          console.warn('[guizhi] 打开后台会话失败：', error)
        }
      }

      /** Responsive four-stage tracker + compact circular fallback for 一键整理. */
      function renderPipelineProgress() {
        if (pipeline === null || typeof pipeline !== 'object' || pipeline.status === 'idle') return null
        var percent = typeof pipeline.percent === 'number' && isFinite(pipeline.percent) ? Math.max(0, Math.min(100, Math.round(pipeline.percent))) : 0
        var radius = 30
        var circumference = 2 * Math.PI * radius
        var offset = circumference * (1 - percent / 100)
        var state = typeof pipeline.status === 'string' ? pipeline.status : 'running'
        var current = pipeline.step !== null && typeof pipeline.step === 'object' ? pipeline.step : null
        var currentLabel = state === 'done' ? '全部完成' : state === 'failed' ? '执行失败' : current !== null && typeof current.label === 'string' ? current.label : '准备中'
        var stepList = Array.isArray(pipeline.steps) ? pipeline.steps : []
        var stageDefs = [
          { id: 'scan', label: '检查扫描' },
          { id: 'gaps', label: '查缺补漏' },
          { id: 'pack', label: '生成清单' },
          { id: 'preview', label: '预览变更' },
        ]
        var body = [
          h('div', { className: 'gz-progress-head' },
            h('strong', { className: 'gz-progress-title' }, state === 'done' ? '一键整理完成' : state === 'failed' ? '一键整理失败' : '正在' + currentLabel),
            h('span', { className: 'gz-progress-percent' }, String(percent) + '%'),
          ),
        ]
        if (state === 'running') {
          body.push(h('p', { className: 'gz-progress-step' }, '当前：' + currentLabel + (current !== null && typeof current.detail === 'string' && current.detail !== '' ? ' · ' + current.detail : '')))
        } else if (state === 'failed' && typeof pipeline.error === 'string') {
          body.push(h('p', { className: 'gz-progress-step gz-status-error' }, pipeline.error))
        }
        body.push(h('div', { className: 'gz-progress-track' },
          h('div', { className: 'gz-progress-track-line', 'aria-hidden': 'true' },
            h('span', { className: 'gz-progress-track-fill', style: { width: String(percent) + '%' } }),
          ),
          h('ol', { className: 'gz-progress-stages', 'aria-label': '整理阶段' }, stageDefs.map(function (definition, stageIndex) {
            var step = null
            for (var stepIndex = 0; stepIndex < stepList.length; stepIndex += 1) {
              if (stepList[stepIndex] !== null && typeof stepList[stepIndex] === 'object' && stepList[stepIndex].id === definition.id) {
                step = stepList[stepIndex]
                break
              }
            }
            var itemState = step !== null && typeof step.status === 'string' && ['ok', 'warn', 'skip', 'running'].indexOf(step.status) >= 0 ? step.status : 'pending'
            if (state === 'done' && (itemState === 'pending' || itemState === 'running')) itemState = 'ok'
            if (state === 'failed' && itemState === 'running') itemState = 'failed'
            var statusLabel = itemState === 'ok' ? '已完成' : itemState === 'skip' ? '已复用' : itemState === 'warn' ? '有提醒' : itemState === 'running' ? '进行中' : itemState === 'failed' ? '已中断' : '待处理'
            var mark = itemState === 'ok' || itemState === 'skip' ? '✓' : itemState === 'warn' || itemState === 'failed' ? '!' : itemState === 'running' ? '…' : String(stageIndex + 1)
            return h('li', { key: 'pipeline-stage-' + definition.id, className: 'gz-progress-stage', 'data-step': definition.id, 'data-state': itemState },
              h('span', { className: 'gz-progress-node', 'aria-hidden': 'true' }, mark),
              h('span', { className: 'gz-progress-stage-copy' },
                h('span', { className: 'gz-progress-stage-label' }, definition.label),
                h('span', { className: 'gz-progress-stage-state' }, statusLabel),
              ),
            )
          })),
        ))
        if (stepList.length > 0) {
          body.push(h('ul', { className: 'gz-progress-list' }, stepList.map(function (step, stepIndex) {
            var itemState = step !== null && typeof step === 'object' && typeof step.status === 'string' ? step.status : 'running'
            var label = step !== null && typeof step === 'object' && typeof step.label === 'string' ? step.label : ''
            var mark = itemState === 'ok' || itemState === 'skip' ? '✓ ' : itemState === 'warn' ? '! ' : '… '
            return h('li', { key: 'pipeline-progress-' + stepIndex, 'data-state': itemState }, mark + label + (itemState === 'skip' ? '（已复用）' : ''))
          })))
        }
        return h('div', { className: 'gz-progress', role: 'status', 'aria-live': 'polite', 'aria-label': '一键整理进度 ' + String(percent) + '%', 'data-state': state },
          h('div', { className: 'gz-progress-ring' },
            h('svg', { viewBox: '0 0 72 72', width: 72, height: 72, 'aria-hidden': 'true' },
              h('circle', { className: 'gz-ring-track', cx: 36, cy: 36, r: radius, fill: 'none', strokeWidth: 6 }),
              h('circle', { className: 'gz-ring-value', cx: 36, cy: 36, r: radius, fill: 'none', strokeWidth: 6, strokeLinecap: 'round', strokeDasharray: String(circumference), strokeDashoffset: String(offset), transform: 'rotate(-90 36 36)' }),
            ),
            h('span', { className: 'gz-ring-num' }, String(percent) + '%'),
          ),
          h('div', { className: 'gz-progress-body' }, body),
        )
      }
      /** Dispatch status line + optional 查看后台会话 button (never auto-navigates). */
      function renderDispatchStatus() {
        var dispatch = dispatchView()
        if (dispatch === null) return null
        var children = [h('p', { className: 'gz-result-meta' }, dispatchLabel(dispatch))]
        if (typeof dispatch.sessionId === 'string' && dispatch.sessionId !== '') {
          children.push(h('div', { className: 'gz-actions gz-actions-flush' },
            h('button', { type: 'button', className: 'gz-btn', onClick: function () { onOpenDispatchSession(dispatch.sessionId) } }, '查看后台会话'),
            h('span', { className: 'gz-saved' }, '只在你点击时打开，不自动切换。'),
          ))
        }
        return h('div', { className: 'gz-banner', role: 'status' }, h('div', { className: 'gz-banner-body' }, children))
      }

      /** Warning list shared by the scan summary and the action results. */
      function renderWarnings(warnings) {
        if (!Array.isArray(warnings) || warnings.length === 0) return null
        return h('ul', { className: 'gz-warn-list' }, warnings.map(function (message, index) {
          return h('li', { key: 'warn-' + index }, String(message))
        }))
      }

      /** Collapsible warnings block (details/summary, keyboard accessible). */
      function renderWarningDetails(warnings, label) {
        if (!Array.isArray(warnings) || warnings.length === 0) return null
        return h('details', { className: 'gz-details' },
          h('summary', {}, icon('alert', 12), h('span', {}, (label || '警告') + ' ' + String(warnings.length) + ' 条')),
          renderWarnings(warnings),
        )
      }
      /**
       * Scan warnings are mostly engine internals (attribution file caps, a long
       * unowned-tool list). Show a plain-language summary first and keep the raw
       * lines behind 技术详情 so a user is never asked to read them.
       */
      function renderScanWarnings(warnings) {
        if (!Array.isArray(warnings) || warnings.length === 0) return null
        var limitCount = 0
        var missingCount = 0
        var usageCount = 0
        var otherCount = 0
        for (var index = 0; index < warnings.length; index += 1) {
          var message = String(warnings[index])
          if (message.indexOf('源码扫描超过上限') >= 0) limitCount += 1
          else if (message.indexOf('无法归因到插件') >= 0) missingCount += 1
          else if (message.indexOf('用量') >= 0) usageCount += 1
          else otherCount += 1
        }
        var summaries = []
        if (limitCount > 0) summaries.push('部分插件的工具归属信息不完整（扫描量到上限），不影响插件/工具/技能统计。')
        if (missingCount > 0) summaries.push('有部分工具暂时识别不出来源（多为内置或动态注册工具），不影响统计。')
        if (usageCount > 0) summaries.push('用量统计不完整：未知用量显示为「未知」，不会当成 0。')
        if (otherCount > 0) summaries.push('扫描过程中还有 ' + String(otherCount) + ' 条其它提示（详见技术详情）。')
        return h('div', { className: 'gz-banner gz-banner-warn', role: 'status' },
          h('div', { className: 'gz-banner-body' },
            h('strong', {}, '扫描提示（不影响使用）'),
            h('ul', { className: 'gz-warn-list' }, summaries.map(function (text, summaryIndex) {
              return h('li', { key: 'scan-summary-' + summaryIndex }, text)
            })),
            h('details', { className: 'gz-details' },
              h('summary', {}, '技术详情（' + String(warnings.length) + ' 条，供排障）'),
              renderWarnings(warnings),
            ),
          ),
        )
      }

      /** Local YYYY-MM-DD HH:MM for one ISO timestamp; '' when unusable. */
      function formatTimestamp(value) {
        if (typeof value !== 'string' || value === '') return ''
        var time = Date.parse(value)
        if (Number.isNaN(time)) return ''
        var date = new Date(time)
        function pad(number) { return number < 10 ? '0' + String(number) : String(number) }
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
      }

      /** 数组取长度、非负数字取值；其它一律返回 null（未知，不按 0 处理）。 */
      function countOfValue(value) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
        if (Array.isArray(value)) return value.length
        return null
      }

      /** JSON 体积：字节 → 人类可读（B / KB / MB）；缺失或非法返回 null（未知）。 */
      function bytesText(value) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
        if (value < 1024) return String(value) + ' B'
        if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB'
        return (value / (1024 * 1024)).toFixed(1) + ' MB'
      }

      /** 使用次数五项明细中的一项；usage=null 表示还没有用量记录（已知为 0）。 */
      function packUsagePart(usage, key) {
        if (usage === null) return '0'
        var value = usage !== undefined && usage !== null && typeof usage === 'object' ? countOfValue(usage[key]) : null
        return value === null ? '未知' : String(value)
      }

      /**
       * 使用次数 tooltip：生成/预览/应用/草稿/派发五项明细（设计 §5.4）。
       * 服务端契约（lib/routes.js summarizePack）：usage=null = 还没有用量记录（已知 0）；
       * usage 字段缺失 = 未知，绝不当成 0。
       */
      function packUsageDetail(usage) {
        if (usage === null) return '还没有用量记录：生成 0 · 预览 0 · 应用 0 · 草稿 0 · 派发 0'
        if (usage === undefined || typeof usage !== 'object') return '使用明细未知：服务端未返回 usage'
        return '生成 ' + packUsagePart(usage, 'built') +
          ' · 预览 ' + packUsagePart(usage, 'previewed') +
          ' · 应用 ' + packUsagePart(usage, 'applied') +
          ' · 草稿 ' + packUsagePart(usage, 'drafted') +
          ' · 派发 ' + packUsagePart(usage, 'dispatched') +
          '；使用次数 = 应用 + 草稿 + 派发'
      }

      /** 使用次数 = applied + drafted + dispatched；usage=null 是已知 0，字段缺失才未知。 */
      function packUsageCount(usage) {
        if (usage === null) return 0
        if (usage === undefined || typeof usage !== 'object') return null
        var appliedCount = countOfValue(usage.applied)
        var draftedCount = countOfValue(usage.drafted)
        var dispatchedCount = countOfValue(usage.dispatched)
        if (appliedCount === null || draftedCount === null || dispatchedCount === null) return null
        return appliedCount + draftedCount + dispatchedCount
      }

      /** 最近使用：还没有用量记录显示「—」；usage 缺失返回 null（未知），不猜时间。 */
      function packLastUsed(usage) {
        if (usage === null) return '—'
        if (usage === undefined || typeof usage !== 'object') return null
        if (usage.lastUsedAt === null || usage.lastUsedAt === undefined || usage.lastUsedAt === '') return '—'
        var text = formatTimestamp(usage.lastUsedAt)
        return text === '' ? '未知' : text
      }

      function packCreatedAtMs(pack) {
        if (pack === null || typeof pack !== 'object') return null
        if (typeof pack.createdAt !== 'string' || pack.createdAt === '') return null
        var time = Date.parse(pack.createdAt)
        return Number.isNaN(time) ? null : time
      }

      /** 按 createdAt 倒序排列清单摘要（不截断）。 */
      function sortedAllPackItems(items) {
        if (!Array.isArray(items)) return []
        var rows = []
        for (var index = 0; index < items.length; index += 1) {
          var item = items[index]
          if (item !== null && typeof item === 'object' && !Array.isArray(item)) rows.push(item)
        }
        rows.sort(function (left, right) {
          var leftAt = packCreatedAtMs(left)
          var rightAt = packCreatedAtMs(right)
          if (leftAt === null && rightAt === null) return 0
          if (leftAt === null) return 1
          if (rightAt === null) return -1
          return rightAt - leftAt
        })
        return rows
      }

      /** 按 createdAt 倒序（缺失的排最后）取最近 PACK_LIST_LIMIT 条。 */
      function sortedPackItems(items) {
        return sortedAllPackItems(items).slice(0, PACK_LIST_LIMIT)
      }

      /** 只读加载完整清单摘要列表（GET /api/guizhi/packs），绝不在 renderPacks 内调用。 */
      function onExpandAllPacks() {
        if (allPacks.loading) return
        setAllPacks(function (previous) {
          return { loading: true, loaded: previous.loaded, items: previous.items, total: previous.total, error: '' }
        })
        apiRequest('packs')
          .then(function (payload) {
            var items = payload !== null && typeof payload === 'object' && Array.isArray(payload.items) ? payload.items : []
            var total = payload !== null && typeof payload === 'object' && typeof payload.total === 'number' ? payload.total : items.length
            setAllPacks({ loading: false, loaded: true, items: items, total: total, error: '' })
          })
          .catch(function (error) {
            setAllPacks(function (previous) {
              return { loading: false, loaded: previous.loaded, items: previous.items, total: previous.total, error: '加载全部清单失败：' + errorText(error) }
            })
          })
      }

      /** 清单行的一项元数据：缺失显示「未知」，绝不显示 0；空值由调用方传 '—'。 */
      function packMetaItem(key, label, value, title) {
        var known = value !== null && value !== undefined && value !== ''
        var tooltip = known
          ? (typeof title === 'string' && title !== '' ? title : undefined)
          : '服务端未返回该字段；未知不按 0 处理'
        return h('span', { className: 'gz-pack-meta-item gz-pack-meta-' + key, key: key, title: tooltip },
          h('span', { className: 'gz-pack-meta-label' }, label),
          h('span', { className: 'gz-pack-meta-value' }, known ? String(value) : h('span', { className: 'gz-pack-unknown' }, '未知')),
        )
      }

      /** 当前派单档位的中文名；缺失或形状不符时显示「未知」，不猜默认值。 */
      function delegateModeText() {
        if (effectiveDelegateMode === 'off') return '关闭'
        if (effectiveDelegateMode === 'force') return '强制'
        return '未知'
      }

      /** State-level read warnings (e.g. a corrupt scan.json) are never hidden. */
      function renderStateWarnings() {
        if (data === null || !Array.isArray(data.warnings) || data.warnings.length === 0) return null
        return h('div', { className: 'gz-banner gz-banner-warn', role: 'status' },
          icon('alert', 15),
          h('div', { className: 'gz-banner-body' },
            h('strong', {}, '状态读取提示'),
            renderWarnings(data.warnings),
          ),
        )
      }

      function renderStatusBar() {
        var items = []
        if (action.busy !== '') items.push(h('span', { key: 'busy', className: 'gz-hint' }, '正在执行：' + action.busy + '…'))
        if (action.message !== '') items.push(h('span', { key: 'message', className: 'gz-status-ok' }, action.message))
        if (action.error !== '') items.push(h('span', { key: 'action-error', className: 'gz-status-error' }, action.error))
        if (Array.isArray(action.warnings) && action.warnings.length > 0) {
          items.push(h('span', { key: 'action-warnings', className: 'gz-status-warn' }, '警告 ' + action.warnings.length + ' 条（见结果区）'))
        }
        if (view.updatedAt !== null) items.push(h('span', { key: 'updated', className: 'gz-hint' }, '更新于 ' + new Date(view.updatedAt).toLocaleTimeString()))
        if (items.length === 0) items.push(h('span', { key: 'idle', className: 'gz-hint' }, '面板已连接 · 每 3 秒自动刷新'))
        items.push(h('span', { key: 'version', className: 'gz-status-ver' }, 'v' + PLUGIN_VERSION))
        return h('footer', { className: 'gz-status', 'aria-live': 'polite' }, items)
      }

      function renderErrorBanner() {
        if (view.error === null) return null
        return h('div', { className: 'gz-banner gz-banner-error', role: 'alert' },
          icon('alert', 15),
          h('span', { className: 'gz-banner-text' }, '状态读取失败：' + view.error),
          h('span', { className: 'gz-banner-hint' }, '面板会继续每 3 秒重试。'),
        )
      }

      /** Scan totals for header badges; null until the first scan exists. */
      function scanTotals() {
        var scan = data !== null && typeof data === 'object' && data.scan !== null && typeof data.scan === 'object' ? data.scan : null
        if (scan === null) return null
        return scan.totals !== null && typeof scan.totals === 'object' ? scan.totals : {}
      }

      function badgeValue(totals, key) {
        if (totals === null) return '—'
        var value = totals[key]
        return value === null || value === undefined ? '—' : String(value)
      }

      /** Status dot in the brand header: ready / loading / error. */
      function systemStatus() {
        if (view.error !== null) return { tone: 'error', label: '错误' }
        if (view.loading && data === null) return { tone: 'loading', label: '加载中' }
        if (action.busy !== '') return { tone: 'loading', label: '执行中' }
        return { tone: 'ready', label: '就绪' }
      }

      function renderHeader() {
        var status = systemStatus()
        return h('header', { className: 'gz-head' },
          h('div', { className: 'gz-brandbar' },
            h('div', { className: 'gz-brand' },
              h('span', { className: 'gz-brand-mark' }, icon('stow', 18)),
              h('div', { className: 'gz-brand-text' },
                h('h1', { className: 'gz-title' }, '归置'),
                h('span', { className: 'gz-wordmark' }, 'Stow'),
              ),
            ),
            h('div', { className: 'gz-head-actions' },
              h('span', { className: 'gz-sys gz-sys-' + status.tone, title: '系统状态：' + status.label },
                h('span', { className: 'gz-sys-dot' }),
                h('span', { className: 'gz-sys-label' }, status.label),
              ),
              h('button', {
                type: 'button',
                className: 'gz-btn gz-btn-primary',
                disabled: action.busy !== '',
                onClick: onScan,
                title: '重新扫描本机的插件 / 工具 / 技能 / 近 30 天用量（只读）',
              }, icon('refresh', 14), '重新扫描'),
            ),
          ),
          h('p', { className: 'gz-sub' },
            '把插件、工具和技能，按你的工作流归置清楚。',
            h('span', { className: 'gz-sub-note' }, ' 只读扫描 · 本机保存 · 不改 profile。'),
          ),
        )
      }

      function onTabKeyDown(event) {
        var key = event !== null && event !== undefined ? event.key : ''
        if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return
        var current = 0
        for (var index = 0; index < TABS.length; index += 1) {
          if (TABS[index].id === tab) current = index
        }
        var next = key === 'Home' ? 0 : key === 'End' ? TABS.length - 1 : (current + (key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length
        event.preventDefault()
        changeTab(TABS[next].id)
        var nav = event.currentTarget !== null && event.currentTarget !== undefined ? event.currentTarget.parentElement : null
        var buttons = nav !== null && nav !== undefined && typeof nav.querySelectorAll === 'function' ? nav.querySelectorAll('[role="tab"]') : []
        if (buttons[next] !== undefined && typeof buttons[next].focus === 'function') buttons[next].focus()
      }

      function renderTabs() {
        var activeIndex = 0
        for (var index = 0; index < TABS.length; index += 1) {
          if (TABS[index].id === tab) activeIndex = index
        }
        var totals = scanTotals()
        var badges = [
          { key: 'plugins', label: '插件' },
          { key: 'tools', label: '工具' },
          { key: 'skills', label: '技能' },
        ]
        return h('div', { className: 'gz-navrow' },
          h('nav', { className: 'gz-tabs', role: 'tablist', 'aria-label': '归置四屏' },
            h('span', {
              className: 'gz-tab-ind',
              'aria-hidden': 'true',
              style: {
                width: 'calc((100% - 6px) / ' + String(TABS.length) + ')',
                transform: 'translateX(' + String(activeIndex * 100) + '%)',
              },
            }),
            TABS.map(function (item) {
              var on = tab === item.id
              return h('button', {
                key: item.id,
                type: 'button',
                role: 'tab',
                id: 'gz-tab-' + item.id,
                'aria-selected': on ? 'true' : 'false',
                'aria-controls': 'gz-panel-' + item.id,
                className: 'gz-tab' + (on ? ' gz-tab-on' : ''),
                tabIndex: on ? 0 : -1,
                onKeyDown: onTabKeyDown,
                onClick: function () {
                  changeTab(item.id)
                },
              }, icon(TAB_ICONS[item.id] || 'dot', 14), h('span', {}, item.title))
            }),
          ),
          h('div', { className: 'gz-badges', 'aria-label': '家底汇总' }, badges.map(function (badge) {
            return h('span', { className: 'gz-badge', key: badge.key },
              h('span', {}, badge.label),
              h('span', { className: 'gz-badge-num' }, badgeValue(totals, badge.key)),
            )
          })),
        )
      }

      function panelProps(id) {
        return { className: 'gz-panel', role: 'tabpanel', id: 'gz-panel-' + id, 'aria-labelledby': 'gz-tab-' + id }
      }

      function renderSectionHead(title, meta, description) {
        return h('div', { className: 'gz-section-head' },
          h('div', { className: 'gz-section-heading' },
            h('h2', { className: 'gz-section-title' }, title),
            description === '' ? null : h('p', { className: 'gz-section-description' }, description),
          ),
          h('span', { className: 'gz-meta' }, meta),
        )
      }

      function renderSkeleton() {
        var rows = [0, 1, 2, 3, 4]
        return h('section', panelProps(tab),
          h('div', { className: 'gz-skel', 'aria-hidden': 'true' },
            h('div', { className: 'gz-skel-cards' }, [0, 1, 2, 3].map(function (index) {
              return h('div', { className: 'gz-skel-block gz-skel-card', key: 'skel-card-' + index })
            })),
            h('div', { className: 'gz-skel-rows' }, rows.map(function (index) {
              return h('div', { className: 'gz-skel-row', key: 'skel-row-' + index })
            })),
          ),
          h('p', { className: 'gz-hint' }, '正在读取状态…'),
        )
      }

      function renderClean() {
        var scan = data !== null && typeof data === 'object' && data.scan !== null && typeof data.scan === 'object' ? data.scan : null
        if (scan === null) {
          return h('section', panelProps('clean'),
            h('div', { className: 'gz-section-head' }, h('h2', { className: 'gz-section-title' }, '本机家底')),
            h('div', { className: 'gz-empty' },
              h('span', { className: 'gz-empty-icon' }, icon('layers', 20)),
              h('p', {}, h('strong', {}, '还没有扫描结果。')),
              h('p', {}, '先点右上角「重新扫描」采集本机的插件、工具、技能与近 30 天用量；扫描只读，不改 profile、不调用模型。'),
            ),
          )
        }
        var totals = scan.totals !== null && typeof scan.totals === 'object' ? scan.totals : {}
        var unknown = usageUnknown(scan)
        var cards = [
          { key: 'plugins', label: '插件', value: totals.plugins, icon: 'grid', hint: '本机已安装插件（点击查看明细）', view: 'plugins' },
          { key: 'tools', label: '工具', value: totals.tools, icon: 'wrench', hint: '本次扫描可见工具（点击查看明细）', view: 'tools' },
          { key: 'skills', label: '技能', value: totals.skills, icon: 'sparkles', hint: '已发现的技能（点击查看明细）', view: 'skills' },
          { key: 'unused', label: '近 30 天未用', value: totals.unusedTools, icon: 'clock', hint: unknown ? '用量未知，只统计已知 0 次' : '已知 0 次调用的工具', tone: 'warn' },
        ]
        var hasPluginArray = Array.isArray(scan.plugins)
        var allPluginRows = hasPluginArray ? scan.plugins : []
        var hasSkillArray = Array.isArray(scan.skills)
        var allSkillRows = hasSkillArray ? scan.skills : []
        var allToolRows = Array.isArray(scan.tools) ? scan.tools : []
        var normalizedToolQuery = toolQuery.trim().toLocaleLowerCase()
        var toolRows = normalizedToolQuery === '' ? allToolRows : allToolRows.filter(function (tool) {
          if (tool === null || typeof tool !== 'object') return false
          var name = typeof tool.name === 'string' ? tool.name : ''
          var owners = Array.isArray(tool.owners) ? tool.owners.join(' ') : ''
          return (name + ' ' + owners).toLocaleLowerCase().indexOf(normalizedToolQuery) >= 0
        })
        var pluginRows = normalizedToolQuery === '' ? allPluginRows : allPluginRows.filter(function (plugin) {
          if (plugin === null || typeof plugin !== 'object') return false
          var name = typeof plugin.name === 'string' ? plugin.name : ''
          var version = typeof plugin.version === 'string' ? plugin.version : ''
          var source = typeof plugin.source === 'string' ? plugin.source : ''
          return (name + ' ' + version + ' ' + source).toLocaleLowerCase().indexOf(normalizedToolQuery) >= 0
        })
        var skillRows = normalizedToolQuery === '' ? allSkillRows : allSkillRows.filter(function (skill) {
          if (skill === null || typeof skill !== 'object') return false
          var name = typeof skill.name === 'string' ? skill.name : ''
          var source = typeof skill.source === 'string' ? skill.source : ''
          return (name + ' ' + source).toLocaleLowerCase().indexOf(normalizedToolQuery) >= 0
        })
        var scanWarnings = Array.isArray(scan.warnings) ? scan.warnings : []
        var dispatch = dispatchView()
        var pruneRunning = dispatch !== null && dispatch.state === 'running'
        var pruneSupported = !(data !== null && data !== undefined && data.dispatchSupported === false)
        var pruneControlsDisabled = action.busy !== '' || pruneRunning || !pruneSupported
        var maxUsage = 0
        for (var index = 0; index < allToolRows.length; index += 1) {
          var row = allToolRows[index]
          if (row !== null && typeof row === 'object' && row.used30d != null) { // eslint-disable-line eqeqeq
            var numeric = Number(row.used30d)
            if (isFinite(numeric) && numeric > maxUsage) maxUsage = numeric
          }
        }
        var pluginsTotalNum = typeof totals.plugins === 'number' && isFinite(totals.plugins) ? totals.plugins : 0
        var skillsTotalNum = typeof totals.skills === 'number' && isFinite(totals.skills) ? totals.skills : 0
        var pluginsIncomplete = !hasPluginArray || (allPluginRows.length === 0 && pluginsTotalNum > 0)
        var skillsIncomplete = !hasSkillArray || (allSkillRows.length === 0 && skillsTotalNum > 0)
        var activeTitle = cleanView === 'plugins' ? '插件明细' : (cleanView === 'skills' ? '技能明细' : '工具明细')
        var activeRows = cleanView === 'plugins' ? pluginRows : (cleanView === 'skills' ? skillRows : toolRows)
        var activeTotalRows = cleanView === 'plugins' ? allPluginRows : (cleanView === 'skills' ? allSkillRows : allToolRows)
        var searchPlaceholder = cleanView === 'plugins'
          ? '搜索插件名、版本或来源'
          : (cleanView === 'skills' ? '搜索技能名或来源' : '搜索工具或归属插件')
        var cleanDetailBody
        if (cleanView === 'plugins') {
          if (pluginRows.length === 0) {
            cleanDetailBody = h('div', { className: 'gz-empty' + (allPluginRows.length > 0 ? ' gz-empty-compact' : '') },
              h('span', { className: 'gz-empty-icon' }, icon(allPluginRows.length > 0 ? 'search' : 'grid', 20)),
              h('p', {}, h('strong', {}, allPluginRows.length > 0 ? '没有匹配的插件。' : (pluginsIncomplete ? '插件明细暂不可用。' : '扫描结果里没有插件。'))),
              h('p', {}, allPluginRows.length > 0
                ? '换一个插件名、版本或来源关键词试试。'
                : (pluginsIncomplete
                  ? '当前仅采集到插件汇总数（' + String(pluginsTotalNum) + ' 个），未返回插件明细列表，不伪造条目。'
                  : '宿主没有返回已安装插件。')),
              allPluginRows.length > 0
                ? h('button', { type: 'button', className: 'gz-btn', onClick: function () { setToolQuery('') } }, '清除搜索')
                : null,
            )
          } else {
            cleanDetailBody = h('div', { className: 'gz-table-card' },
              h('div', { className: 'gz-table-scroll' },
                h('table', { className: 'gz-table' },
                  h('thead', {}, h('tr', {},
                    h('th', {}, '插件'),
                    h('th', {}, '版本'),
                    h('th', {}, '来源'),
                  )),
                  h('tbody', {}, pluginRows.map(function (plugin, pluginIndex) {
                    var valid = plugin !== null && typeof plugin === 'object'
                    var name = valid && typeof plugin.name === 'string' && plugin.name !== '' ? plugin.name : '未知'
                    var version = valid && typeof plugin.version === 'string' && plugin.version !== '' ? plugin.version : '未知'
                    var source = valid && typeof plugin.source === 'string' && plugin.source !== '' ? plugin.source : '未知'
                    return h('tr', { key: 'plugin-' + pluginIndex },
                      h('td', { className: 'gz-tool-name' }, name),
                      h('td', {}, version === '未知' ? h('span', { className: 'gz-unknown' }, '未知') : version),
                      h('td', {}, source === '未知' ? h('span', { className: 'gz-unknown' }, '未知') : h('span', { className: 'gz-owner-chip', title: source }, source)),
                    )
                  })),
                ),
              ),
            )
          }
        } else if (cleanView === 'skills') {
          if (skillRows.length === 0) {
            cleanDetailBody = h('div', { className: 'gz-empty' + (allSkillRows.length > 0 ? ' gz-empty-compact' : '') },
              h('span', { className: 'gz-empty-icon' }, icon(allSkillRows.length > 0 ? 'search' : 'sparkles', 20)),
              h('p', {}, h('strong', {}, allSkillRows.length > 0 ? '没有匹配的技能。' : (skillsIncomplete ? '技能明细暂不可用。' : '扫描结果里没有技能。'))),
              h('p', {}, allSkillRows.length > 0
                ? '换一个技能名或来源关键词试试。'
                : (skillsIncomplete
                  ? '当前仅采集到技能汇总数（' + String(skillsTotalNum) + ' 个），未返回技能明细列表，不伪造条目。'
                  : '当前未发现技能条目。')),
              allSkillRows.length > 0
                ? h('button', { type: 'button', className: 'gz-btn', onClick: function () { setToolQuery('') } }, '清除搜索')
                : null,
            )
          } else {
            cleanDetailBody = h('div', { className: 'gz-table-card' },
              h('div', { className: 'gz-table-scroll' },
                h('table', { className: 'gz-table' },
                  h('thead', {}, h('tr', {},
                    h('th', {}, '技能'),
                    h('th', {}, '来源'),
                  )),
                  h('tbody', {}, skillRows.map(function (skill, skillIndex) {
                    var valid = skill !== null && typeof skill === 'object'
                    var name = valid && typeof skill.name === 'string' && skill.name !== '' ? skill.name : '未知'
                    var source = valid && typeof skill.source === 'string' && skill.source !== '' ? skill.source : '未知'
                    return h('tr', { key: 'skill-' + skillIndex },
                      h('td', { className: 'gz-tool-name' }, name),
                      h('td', {}, source === '未知' ? h('span', { className: 'gz-unknown' }, '未知') : h('span', { className: 'gz-owner-chip', title: source }, source)),
                    )
                  })),
                ),
              ),
            )
          }
        } else if (toolRows.length === 0) {
          cleanDetailBody = h('div', { className: 'gz-empty' + (allToolRows.length > 0 ? ' gz-empty-compact' : '') },
            h('span', { className: 'gz-empty-icon' }, icon(allToolRows.length > 0 ? 'search' : 'box', 20)),
            h('p', {}, h('strong', {}, allToolRows.length > 0 ? '没有匹配的工具。' : '扫描结果里没有工具。')),
            h('p', {}, allToolRows.length > 0 ? '换一个工具名或归属插件关键词试试。' : '宿主工具服务当前可能不可用，暂未扫描到工具。'),
            allToolRows.length === 0
              ? h('details', { className: 'gz-details' },
                  h('summary', {}, icon('info', 12), h('span', {}, '技术详情（排查方式）'), icon('chevron', 12)),
                  h('p', { className: 'gz-hint' }, '宿主 tools 服务可能不可用；可以在会话里运行 stow_probe 进一步排查。'),
                )
              : null,
            allToolRows.length > 0
              ? h('button', { type: 'button', className: 'gz-btn', onClick: function () { setToolQuery('') } }, '清除搜索')
              : null,
          )
        } else {
          cleanDetailBody = h('div', { className: 'gz-table-card' },
            h('div', { className: 'gz-table-scroll' },
              h('table', { className: 'gz-table' },
                h('thead', {}, h('tr', {},
                  h('th', {}, '工具'),
                  h('th', {}, '归属插件'),
                  h('th', {}, '近 30 天用量'),
                )),
                h('tbody', {}, toolRows.map(function (tool, toolIndex) {
                  var valid = tool !== null && typeof tool === 'object'
                  var name = valid && typeof tool.name === 'string' ? tool.name : '(无效行)'
                  var known = valid && tool.used30d != null // eslint-disable-line eqeqeq
                  var usageCell
                  if (!known) {
                    usageCell = h('span', {
                      className: 'gz-unknown',
                      title: '用量未知：宿主未提供近 30 天用量；未知不会显示成 0。',
                    }, '未知')
                  } else {
                    var usageNumber = Number(tool.used30d)
                    var width = 0
                    if (isFinite(usageNumber) && maxUsage > 0) width = Math.max(usageNumber > 0 ? 8 : 0, Math.round((usageNumber / maxUsage) * 100))
                    usageCell = h('div', { className: 'gz-usage' },
                      h('span', { className: 'gz-usage-bar', 'aria-hidden': 'true' },
                        h('span', { className: 'gz-usage-fill', style: { width: String(width) + '%' } }),
                      ),
                      h('span', { className: 'gz-usage-num gz-num' }, String(usageText(valid ? tool : null))),
                    )
                  }
                  return h('tr', { key: 'tool-' + toolIndex },
                    h('td', { className: 'gz-tool-name' }, name),
                    h('td', {}, ownerChips(valid ? tool.owners : null)),
                    h('td', {}, usageCell),
                  )
                })),
              ),
            ),
          )
        }
        return h('section', panelProps('clean'),
          h('div', { className: 'gz-section' },
            renderSectionHead('本机家底', '扫描时间：' + (formatTimestamp(scan.generatedAt) || '未知'), '看清已经装了什么，以及哪些工具真正被使用。'),
            h('div', { className: 'gz-cards' }, cards.map(function (card) {
              var value = card.value === null || card.value === undefined ? '未知' : String(card.value)
              var cardBody = [
                h('div', { className: 'gz-card-top', key: 'top' },
                  h('span', { className: 'gz-card-icon' }, icon(card.icon, 13)),
                  h('span', { className: 'gz-card-label' }, card.label),
                ),
                h('span', { className: 'gz-card-num', key: 'num' }, value),
                card.hint !== undefined ? h('span', { className: 'gz-card-hint', key: 'hint' }, card.hint) : null,
              ]
              if (card.view !== undefined) {
                return h('button', {
                  type: 'button',
                  className: 'gz-card gz-card-btn',
                  key: card.key,
                  'data-tone': card.tone || 'accent',
                  'aria-pressed': cleanView === card.view ? 'true' : 'false',
                  onClick: function () { setCleanView(card.view) },
                }, cardBody)
              }
              return h('article', { className: 'gz-card', key: card.key, 'data-tone': card.tone || 'accent' }, cardBody)
            })),
            unknown
              ? h('div', { className: 'gz-note' }, icon('alert', 13),
                  h('span', {}, '用量统计不可用：工具表用量列显示「未知」，绝不显示 0。'),
                )
              : null,
            renderScanWarnings(scanWarnings),
            h('details', { className: 'gz-details gz-danger-drawer', id: 'gz-clean-prune-drawer' },
              h('summary', {},
                icon('alert', 13),
                h('span', {}, '高危操作：让 AI 协助精简闲置工具（默认关闭）'),
                icon('chevron', 12),
              ),
              h('div', { className: 'gz-danger-body' },
                h('p', { className: 'gz-hint' }, '「近 30 天未用」仅统计已知调用为 0 次的工具；「未知」或 0 次都不代表一定无用。授权后将派发后台会话核对真实用量与依赖，再决定保留或卸载。'),
                h('div', { className: 'gz-actionbar-main' },
                  h('label', { className: 'gz-skill-optin gz-quick-prune-optin', htmlFor: 'gz-quick-prune-allow-delete' },
                    h('input', {
                      id: 'gz-quick-prune-allow-delete',
                      type: 'checkbox',
                      checked: allowAiDelete,
                      disabled: pruneControlsDisabled,
                      onChange: function (event) {
                        setAllowAiDelete(event !== null && event !== undefined && event.target !== null && event.target !== undefined && event.target.checked === true)
                      },
                    }),
                    h('span', {}, '允许 AI 删除（本次）'),
                  ),
                  h('button', {
                    type: 'button',
                    id: 'gz-quick-prune',
                    className: 'gz-btn gz-btn-danger',
                    disabled: pruneControlsDisabled || !allowAiDelete,
                    title: !pruneSupported
                      ? '当前宿主不支持后台派单（缺少后台会话服务）'
                      : allowAiDelete
                        ? '授权本次后台 AI 判断并使用宿主现有卸载／删除能力'
                        : '先勾选「允许 AI 删除（本次）」',
                    onClick: onDispatchPrune,
                  }, action.busy === 'AI 一键精简派单' ? '派单中…' : '一键精简'),
                ),
                h('p', { className: 'gz-hint' }, !pruneSupported
                  ? '当前宿主不支持后台派单（缺少后台会话服务）。'
                  : allowAiDelete
                    ? '已授权本次删除：AI 仍须核对真实用量与依赖；未知或不确定时保留，完成后回读核验。'
                    : '一键精简默认禁用；只有勾选「允许 AI 删除（本次）」才可派单（仅本次有效，派单后立即复位）。'),
                dispatch !== null && dispatch.kind === 'prune' ? renderDispatchStatus() : null,
                result !== null && typeof result === 'object' && result.kind === 'dispatchPrune'
                  ? h('p', { className: 'gz-hint' }, 'AI 一键精简已派单：这里只确认已派单，不代表已经删除。后台结束后请点「查看后台会话」，核对保留、删除、跳过与回读结果。')
                  : null,
              ),
            ),
            h('div', { className: 'gz-table-toolbar' },
              h('div', { className: 'gz-table-heading' },
                h('h3', { className: 'gz-table-title' }, activeTitle),
                h('span', { className: 'gz-table-count' }, '显示 ' + String(activeRows.length) + ' / ' + String(activeTotalRows.length) + ' 个'),
              ),
              h('div', { className: 'gz-clean-tools-right' },
                h('div', { className: 'gz-seg', role: 'group', 'aria-label': '切换明细视图' },
                  [
                    { id: 'tools', label: '工具' },
                    { id: 'plugins', label: '插件' },
                    { id: 'skills', label: '技能' },
                  ].map(function (viewOption) {
                    return h('button', {
                      key: viewOption.id,
                      id: 'gz-clean-view-' + viewOption.id,
                      type: 'button',
                      className: 'gz-seg-btn',
                      'aria-pressed': cleanView === viewOption.id ? 'true' : 'false',
                      onClick: function () { setCleanView(viewOption.id) },
                    }, viewOption.label)
                  }),
                ),
                activeTotalRows.length > 0
                  ? h('label', { className: 'gz-search' },
                      icon('search', 14),
                      h('input', {
                        className: 'gz-input',
                        type: 'search',
                        value: toolQuery,
                        maxLength: 100,
                        placeholder: searchPlaceholder,
                        onChange: onToolQueryChange,
                        'aria-label': searchPlaceholder,
                      }),
                    )
                  : null,
              ),
            ),
            cleanDetailBody,
            h('p', { className: 'gz-hint' }, '扫描只读采集本机事实；没有用量记录时显示「未知」而不是 0；已知 0 次调用也不代表无用。'),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（字段与统计口径）'), icon('chevron', 12)),
              h('p', { className: 'gz-hint' }, '表头「归属插件」对应扫描字段 owners；用量缺失（used30d = null）时显示「未知」而不是 0。'),
            ),
          ),
        )
      }

      /** owners -> chips (or an em dash when the scan could not attribute). */
      function ownerChips(owners) {
        if (!Array.isArray(owners) || owners.length === 0) return h('span', { className: 'gz-owner-none' }, '—')
        var chips = []
        for (var index = 0; index < owners.length; index += 1) {
          chips.push(h('span', { className: 'gz-owner-chip', key: 'owner-' + index, title: String(owners[index]) }, String(owners[index])))
        }
        return h('span', { className: 'gz-owners' }, chips)
      }

      function renderScenarios() {
        var selected = scenarioDraft.selected
        var custom = scenarioDraft.custom
        var customLength = Array.from(custom).length
        var counterText = String(customLength) + ' / ' + String(CUSTOM_MAX_CHARS)
        if (customLength >= CUSTOM_MAX_CHARS) counterText += ' · 已到上限'
        else if (customLength >= CUSTOM_MAX_CHARS - 20) counterText += ' · 接近上限'
        var savedText = '还没有保存过场景选择'
        if (selections !== null) {
          var savedSelected = Array.isArray(selections.selected) ? selections.selected : []
          savedText = '已保存：' + (savedSelected.length > 0 ? savedSelected.map(scenarioTitle).join('、') : '无内置场景')
          if (typeof selections.custom === 'string' && selections.custom !== '') savedText += '；自定义：' + selections.custom
        }
        return h('section', panelProps('scenarios'),
          h('div', { className: 'gz-section' },
            renderSectionHead('选场景', '已选 ' + String(selected.length) + ' / 6', '从常见工作方式出发，再用一句话补足你的具体需求。'),
            h('p', { className: 'gz-hint' }, '内置 6 个场景可多选；自定义一句话用于补充。保存只写本机状态，不生成工作流、不调用模型。'),
            h('div', { className: 'gz-chips gz-scenario-grid' }, SCENARIOS.map(function (scenario) {
              var active = selected.indexOf(scenario.id) >= 0
              return h('button', {
                key: scenario.id,
                type: 'button',
                className: 'gz-chip' + (active ? ' gz-chip-on' : ''),
                'aria-pressed': active ? 'true' : 'false',
                onClick: function () {
                  onToggleChip(scenario.id)
                },
              },
                h('span', { className: 'gz-chip-icon' }, icon(SCENARIO_ICONS[scenario.id] || 'dot', 15)),
                h('span', { className: 'gz-chip-copy' },
                  h('span', { className: 'gz-chip-title' }, scenario.title),
                  h('span', { className: 'gz-chip-detail' }, SCENARIO_DETAILS[scenario.id] || ''),
                ),
                h('span', { className: 'gz-chip-check' }, icon('check', 13)),
              )
            })),
            h('div', { className: 'gz-field' },
              h('div', { className: 'gz-field-head' },
                h('label', { className: 'gz-field-label', htmlFor: 'gz-custom-scenario' }, '补充一句你的实际工作方式'),
                h('span', { className: 'gz-meta' }, '可选'),
              ),
              h('textarea', {
                id: 'gz-custom-scenario',
                className: 'gz-input',
                rows: 2,
                maxLength: CUSTOM_MAX_CHARS,
                placeholder: '用一句话描述你的场景（200 字以内）',
                value: custom,
                onChange: onCustomChange,
                'aria-label': '自定义场景（一句话，200 字以内）',
              }),
              h('div', { className: 'gz-counter' },
                h('span', { className: customLength >= CUSTOM_MAX_CHARS - 20 ? 'gz-counter-warn' : '' }, counterText),
              ),
            ),
            h('div', { className: 'gz-actions gz-actions-flush' },
              h('button', { type: 'button', className: 'gz-btn gz-btn-primary', disabled: action.busy !== '', onClick: onSaveScenarios }, '保存场景'),
              h('button', { type: 'button', id: 'gz-go-map', className: 'gz-btn', onClick: function () { changeTab('map') } }, '前往工作流 →'),
              h('span', { className: 'gz-saved' }, savedText),
            ),
          ),
        )
      }

      /** One unified 「操作结果」card for every action payload. */
      function resultCard(tone, title, children) {
        var iconName = tone === 'success' ? 'check' : tone === 'warn' ? 'alert' : 'info'
        return h('section', { className: 'gz-result', 'data-tone': tone },
          h('div', { className: 'gz-result-head' },
            h('span', { className: 'gz-result-icon' }, icon(iconName, 14)),
            h('div', { className: 'gz-result-headings' },
              h('span', { className: 'gz-result-kicker' }, '操作结果'),
              h('h3', { className: 'gz-result-title' }, title),
            ),
          ),
          children,
        )
      }

      function renderProposalList(items) {
        if (!Array.isArray(items) || items.length === 0) return null
        return h('ul', { className: 'gz-result-list' }, items.map(function (item, index) {
          return h('li', { className: 'gz-result-item', key: 'item-' + index },
            item !== null && typeof item === 'object' && item.kind ? h('span', { className: 'gz-kind-chip' }, KIND_LABELS[item.kind] || String(item.kind)) : null,
            h('span', { className: 'gz-result-item-title' }, String(item !== null && typeof item === 'object' ? item.title || item.id : item)),
            item !== null && typeof item === 'object' && item.effect ? h('span', { className: 'gz-result-effect' }, String(item.effect)) : null,
          )
        }))
      }

      function renderResult() {
        if (result === null || typeof result !== 'object') return null
        var payload = result.payload !== null && typeof result.payload === 'object' ? result.payload : {}
        if (result.kind === 'gaps') {
          var gapItems = Array.isArray(payload.items) ? payload.items : []
          var gapChildren = []
          if (gapItems.length === 0 && !payload.error) gapChildren.push(h('p', { className: 'gz-hint' }, '已保存目录中没有匹配到缺口提案。'))
          gapChildren.push(renderProposalList(gapItems))
          gapChildren.push(renderWarningDetails(payload.warnings, '警告'))
          if (payload.error) {
            gapChildren.push(h('p', { className: 'gz-result-err' }, icon('alert', 13), h('span', {}, '目录读取失败：' + String(payload.error))))
            if (String(payload.error).indexOf('目录源') >= 0) gapChildren.push(h('p', { className: 'gz-hint' }, '请在下方「补漏与目录源」填入地址并保存后重试（可点选推荐源）。'))
          }
          if (payload.stale === true) {
            gapChildren.push(h('p', { className: 'gz-status-warn' }, '目录刷新失败，当前使用过期缓存的结果'))
          }
          return resultCard(payload.error ? 'warn' : 'info', '按已保存目录匹配：' + String(gapItems.length) + ' 条提案', gapChildren)
        }
        if (result.kind === 'pack') {
          var pack = payload.pack !== null && typeof payload.pack === 'object' ? payload.pack : {}
          var packWarnCount = Array.isArray(payload.warnings) ? payload.warnings.length : 0
          var packExisted = result.existed === true
          var packKnown = result.existed === true || result.existed === false
          var generatedTitle = typeof result.title === 'string' && result.title !== '' ? result.title : '装配清单'
          var generatedRows = payload !== null && payload.pack !== null && typeof payload.pack === 'object' && Array.isArray(payload.pack.rows) ? payload.pack.rows : []
          var generatedStages = Array.isArray(pack.stageIds) ? pack.stageIds.length : 0
          return resultCard(packWarnCount > 0 ? 'warn' : 'info', (packExisted ? '已更新装配清单' : (packKnown ? '已新增装配清单' : '已生成装配清单')) + '（等待预览/应用）', [
            h('p', { className: 'gz-result-meta' },
              '编号 ' + String(pack.id || '') +
              '；工具 ' + String(Array.isArray(pack.tools) ? pack.tools.length : 0) + ' 个' +
              '；技能 ' + String(Array.isArray(pack.skills) ? pack.skills.length : 0) + ' 个' +
              '；阶段 ' + String(generatedStages) + ' 个' +
              '；分项 ' + String(generatedRows.length) + ' 个'),
            h('p', { className: 'gz-result-meta' }, '本次分项 ' + String(generatedRows.length) + ' 个 · 阶段 ' + String(generatedStages) + ' 个'),
            h('p', { className: 'gz-hint' }, '去「清单」页点「查看分项」可查看每个能力点的执行简报（只读，不派发）。'),
            h('p', { className: 'gz-result-meta' }, packExisted
              ? '「' + generatedTitle + '」已存在（同一标题 + 同一组阶段会复用同一编号），本次是更新，不是新增；要新增一份请改标题。'
              : (packKnown
                ? '已新增「' + generatedTitle + '」；之后同标题 + 同阶段会继续更新这一份。'
                : '已生成「' + generatedTitle + '」；暂未确认是否为新增，可稍后在清单页核对。')),
            h('div', { className: 'gz-actions gz-actions-flush' },
              h('button', { type: 'button', className: 'gz-btn', onClick: function () { changeTab('packs') } }, '在清单页查看（已高亮）'),
            ),
            h('p', { className: 'gz-hint' }, '应用时默认只导出清单文件；如需同时安装工作流技能，请勾选「应用时安装工作流技能」（新技能通常需新会话或重启后才可能进入技能列表，且默认不会自动被模型调用；写入前会建快照，可回滚）。不安装插件、不改配置，也不改变实际可见工具。'),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（导出路径、技能配置与真机探针）'), icon('chevron', 12)),
              h('p', { className: 'gz-hint' }, '应用时默认只导出 packs/<id>.json；勾选「应用时安装工作流技能」时会写入 $DSH_HOME/skills/stow-<id>/SKILL.md（frontmatter 默认 disable-model-invocation: true，不进模型技能目录；可回滚）。真机探针：写入 SKILL.md 后当前会话的技能列表没有刷新（skills 总数不变），预计需要新会话 / 重启后才可能可见（未完全验证）。不安装插件、不改 profile，也不限制工具面。'),
            ),
            renderWarningDetails(payload.warnings, '警告'),
          ])
        }
        if (result.kind === 'preview') {
          var previewItems = Array.isArray(payload.items) ? payload.items : []
          return resultCard('info', '预览：将应用 ' + String(previewItems.length) + ' 条', [
            renderProposalList(previewItems),
            h('p', { className: 'gz-hint' }, '确认后点「一键应用」或「应用」会按这批条目执行；写入前会先建快照。'),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（预览校验摘要）'), icon('chevron', 12)),
              h('p', { className: 'gz-result-meta' }, 'hash：', h('code', { className: 'gz-hash' }, String(payload.hash || '').slice(0, 16) + '…')),
            ),
          ])
        }
        if (result.kind === 'apply') {
          var applied = Array.isArray(payload.applied) ? payload.applied : []
          var installRequested = result.installSkill === true
          var applyPreviewItems = Array.isArray(result.previewItems) ? result.previewItems : []
          var applyCurrentPackId = typeof result.currentPackId === 'string' ? result.currentPackId : ''
          var previewById = {}
          var skippedNonPack = []
          for (var previewIdx = 0; previewIdx < applyPreviewItems.length; previewIdx += 1) {
            var previewItem = applyPreviewItems[previewIdx]
            if (previewItem !== null && typeof previewItem === 'object' && typeof previewItem.id === 'string') {
              previewById[previewItem.id] = previewItem
              if (previewItem.kind && previewItem.kind !== 'pack') skippedNonPack.push(previewItem)
            }
          }
          var applyChildren = [h('p', { className: 'gz-result-ok' }, icon('check', 13), h('span', {}, '已应用 ' + String(applied.length) + ' 条'))]
          if (applied.length > 0) {
            var breakdownText = applied.length === 1
              ? '本次导出 1 份装配清单'
              : '本次共导出 ' + String(applied.length) + ' 份待应用装配清单（含当前与既有清单提案）'
            if (skippedNonPack.length > 0) {
              breakdownText += '；另有 ' + String(skippedNonPack.length) + ' 条非清单提案仅作提示，暂不自动安装'
            }
            applyChildren.push(h('p', { className: 'gz-hint' }, breakdownText + '。'))
          }
          if (typeof payload.snapshotId === 'string' && payload.snapshotId !== '') {
            applyChildren.push(h('p', { className: 'gz-result-meta' }, '快照编号（已自动填入回滚框）：', h('code', { className: 'gz-hash' }, payload.snapshotId)))
          }
          var installedSkills = Array.isArray(payload.skills) ? payload.skills : []
          var newSkillsCount = 0
          var updatedSkillsCount = 0
          var unknownSkillStatusCount = 0
          for (var countIdx = 0; countIdx < installedSkills.length; countIdx += 1) {
            var skillEntry = installedSkills[countIdx]
            if (skillEntry !== null && typeof skillEntry === 'object' && typeof skillEntry.existedBefore === 'boolean') {
              if (skillEntry.existedBefore) updatedSkillsCount += 1
              else newSkillsCount += 1
            } else {
              unknownSkillStatusCount += 1
            }
          }
          if (installedSkills.length > 0) {
            var skillsSummaryText = '已安装工作流技能'
            if (unknownSkillStatusCount === 0) {
              if (newSkillsCount > 0 && updatedSkillsCount > 0) {
                skillsSummaryText += '：新增 ' + String(newSkillsCount) + ' 个，更新（重装）' + String(updatedSkillsCount) + ' 个'
              } else if (newSkillsCount > 0) {
                skillsSummaryText += '：新增 ' + String(newSkillsCount) + ' 个'
              } else if (updatedSkillsCount > 0) {
                skillsSummaryText += '：更新（重装）' + String(updatedSkillsCount) + ' 个'
              }
            }
            skillsSummaryText += '（通常需新会话或重启后才可能生效；已建快照，可回滚）：'
            applyChildren.push(h('p', { className: 'gz-result-meta' }, skillsSummaryText))
            applyChildren.push(h('ul', { className: 'gz-result-list' }, installedSkills.map(function (skill, skillIndex) {
              var skillName = skill !== null && typeof skill === 'object' && typeof skill.name === 'string' ? skill.name : String(skill)
              var hasExistedFlag = skill !== null && typeof skill === 'object' && typeof skill.existedBefore === 'boolean'
              return h('li', { className: 'gz-result-item', key: 'apply-skill-' + skillIndex },
                hasExistedFlag
                  ? h('span', { className: 'gz-kind-chip' }, skill.existedBefore ? '更新（重装）' : '新增')
                  : null,
                h('span', { className: 'gz-result-item-title' }, skillName),
              )
            })))
          } else if (installRequested) {
            applyChildren.push(h('p', { className: 'gz-result-meta' }, '本次未安装技能（清单为空或技能目录不可用，见警告）。'))
          } else {
            applyChildren.push(h('p', { className: 'gz-result-meta' }, '本次只导出装配清单，未安装技能（勾选「应用时安装工作流技能」可安装）。'))
          }
          if (installedSkills.length > 0 || applied.length > 0 || skippedNonPack.length > 0) {
            var applyTechRows = []
            for (var appliedIdx = 0; appliedIdx < applied.length; appliedIdx += 1) {
              var appliedId = String(applied[appliedIdx])
              var matchedPreview = previewById[appliedId]
              var appliedTitle = matchedPreview && typeof matchedPreview.title === 'string' && matchedPreview.title !== '' ? matchedPreview.title : appliedId
              var roleLabel = applyCurrentPackId !== '' && appliedId === applyCurrentPackId ? '本次生成' : '既有待应用'
              applyTechRows.push(h('li', { key: 'applied-detail-' + appliedIdx }, '[' + roleLabel + '] ' + appliedTitle + '（' + appliedId + '）'))
            }
            for (var skippedIdx = 0; skippedIdx < skippedNonPack.length; skippedIdx += 1) {
              var skippedItem = skippedNonPack[skippedIdx]
              applyTechRows.push(h('li', { key: 'skipped-detail-' + skippedIdx }, '[仅提示未安装] ' + String(skippedItem.title || skippedItem.id) + '（' + String(skippedItem.kind || '') + '）'))
            }
            applyChildren.push(h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, installedSkills.length > 0 ? '技术详情（应用明细、技能目录与真机探针）' : '技术详情（应用明细）'), icon('chevron', 12)),
              applyTechRows.length > 0 ? h('ul', { className: 'gz-warn-list' }, applyTechRows) : null,
              installedSkills.length > 0
                ? h('p', { className: 'gz-hint' }, '已安装工作流技能（$DSH_HOME/skills；真机探针：当前会话的技能列表没有刷新，skills 总数不变，新会话 / 重启后是否可见未完全验证；可回滚）。')
                : null,
            ))
          }
          applyChildren.push(renderWarningDetails(payload.warnings, '警告'))
          return resultCard('success', '已应用 ' + String(applied.length) + ' 条', applyChildren)
        }
        if (result.kind === 'rollback') {
          return resultCard('success', '已回滚', [
            h('p', { className: 'gz-result-ok' }, icon('check', 13), h('span', {}, payload.restored === true ? '快照已恢复' : '回滚请求已返回（未确认是否恢复，请检查技术详情）')),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（回滚状态字段）'), icon('chevron', 12)),
              h('p', { className: 'gz-result-meta' }, 'restored: ' + String(payload.restored === true)),
            ),
          ])
        }
        if (result.kind === 'pipeline') {
          var steps = Array.isArray(payload.steps) ? payload.steps : []
          var previewInfo = payload.preview !== null && typeof payload.preview === 'object' ? payload.preview : {}
          var previewCount = typeof previewInfo.itemCount === 'number' && isFinite(previewInfo.itemCount) ? previewInfo.itemCount : 0
          var previewHash = typeof previewInfo.hash === 'string' ? previewInfo.hash : ''
          var stepRows = steps.map(function (step, stepIndex) {
            var status = step !== null && typeof step === 'object' && typeof step.status === 'string' ? step.status : 'ok'
            var label = step !== null && typeof step === 'object' && typeof step.label === 'string' ? step.label : ''
            var detail = step !== null && typeof step === 'object' && typeof step.detail === 'string' ? step.detail : ''
            return h('li', { key: 'pipeline-step-' + stepIndex, className: status === 'warn' ? 'gz-status-warn' : '' }, label + '：' + detail)
          })
          var pipelineChildren = [h('ul', { className: 'gz-warn-list' }, stepRows)]
          pipelineChildren.push(h('p', { className: 'gz-result-ok' }, icon('check', 13), h('span', {}, '预览完成：' + String(previewCount) + ' 条')))
          if (typeof payload.snapshotId === 'string' && payload.snapshotId !== '') {
            pipelineChildren.push(h('p', { className: 'gz-result-meta' }, '已建快照：', h('code', { className: 'gz-hash' }, payload.snapshotId)))
          }
          pipelineChildren.push(h('p', { className: 'gz-hint' }, '确认后点「一键应用」才会导出清单文件；默认只导出，勾选「应用时安装工作流技能」才会同时安装技能（写入前先建快照、可回滚）。不安装插件、不改配置，也不改变实际可见工具。'))
          pipelineChildren.push(h('details', { className: 'gz-details' },
            h('summary', {}, icon('info', 12), h('span', {}, '技术详情（导出路径、校验摘要与边界）'), icon('chevron', 12)),
            previewHash === '' ? null : h('p', { className: 'gz-result-meta' }, '预览校验摘要（hash）：', h('code', { className: 'gz-hash' }, previewHash.slice(0, 16) + '…')),
            h('p', { className: 'gz-hint' }, '确认后点「应用」或「一键应用」才会写 packs/<id>.json；应用时默认只导出，勾选「应用时安装工作流技能」才会写技能目录（先快照、可回滚）；v1 不安装插件、不改 profile，也不限制工具面。'),
          ))
          pipelineChildren.push(renderWarningDetails(payload.warnings, '警告'))
          var hasWarn = (payload.gaps !== null && typeof payload.gaps === 'object' && typeof payload.gaps.error === 'string' && payload.gaps.error !== '') || (Array.isArray(payload.warnings) && payload.warnings.length > 0)
          for (var warnIndex = 0; warnIndex < steps.length; warnIndex += 1) {
            if (steps[warnIndex] !== null && typeof steps[warnIndex] === 'object' && steps[warnIndex].status === 'warn') hasWarn = true
          }
          return resultCard(hasWarn ? 'warn' : 'success', '一键整理完成（已到预览，未写入文件）', pipelineChildren)
        }
        if (result.kind === 'draft') {
          var draftChildren = [
            h('textarea', { className: 'gz-input gz-draft', readOnly: true, value: typeof payload.text === 'string' ? payload.text : draftText, 'aria-label': '派单草稿文本' }),
            h('div', { className: 'gz-actions gz-actions-flush' },
              h('button', { type: 'button', className: 'gz-btn', onClick: onCopyDraft }, '复制到剪贴板'),
              h('span', { className: 'gz-saved' }, copyHint),
            ),
          ]
          if (typeof result.packId === 'string' && result.packId !== '') {
            draftChildren.push(h('p', { className: 'gz-hint' }, '这是按装配清单生成的任务交接草稿（软约束建议）：只建议按清单选用工具与技能，不会减少执行者实际可见的工具，也不承诺降低消耗；面板不会代为发送。'))
            draftChildren.push(h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（软约束边界）'), icon('chevron', 12)),
              h('p', { className: 'gz-hint' }, '这是按装配清单生成的父→子软约束派单：只使用上述工具 / 技能；它不删工具 schema、不改变 worker 实际可见工具，也不承诺 token 成本下降；面板不会代发。'),
            ))
          }
          return resultCard('info', '派单草稿（面板不会代发）', draftChildren)
        }
        if (result.kind === 'dispatchSources') {
          var sourceDispatch = payload.dispatch !== null && typeof payload.dispatch === 'object' ? payload.dispatch : {}
          var sourceStarted = typeof sourceDispatch.startedAt === 'string' ? dispatchClock(sourceDispatch.startedAt) : ''
          return resultCard('info', 'AI 查缺补漏已派单', [
            h('p', { className: 'gz-result-meta' }, '后台会话：' + String(sourceDispatch.sessionId || '') + (sourceStarted === '' ? '' : '；开始于 ' + sourceStarted)),
            h('p', { className: 'gz-hint' }, result.allowInstall === true
              ? '这里只确认已派单，不代表已找到或安装。本次已允许 AI 使用宿主现有安装能力；后台结束后点「查看后台会话」，核对实际访问、安装与回读结果。目录源仍不会自动保存。'
              : '这里只确认已派单，不代表搜索已完成。后台结束后点「查看后台会话」查看目录、插件或技能候选；本次只读，不自动保存、安装或修改配置。'),
          ])
        }
        if (result.kind === 'dispatchPrune') {
          var pruneDispatch = payload.dispatch !== null && typeof payload.dispatch === 'object' ? payload.dispatch : {}
          var pruneStarted = typeof pruneDispatch.startedAt === 'string' ? dispatchClock(pruneDispatch.startedAt) : ''
          return resultCard('info', 'AI 一键精简已派单', [
            h('p', { className: 'gz-result-meta' }, '后台会话：' + String(pruneDispatch.sessionId || '') + (pruneStarted === '' ? '' : '；开始于 ' + pruneStarted)),
            h('p', { className: 'gz-hint' }, '这里只确认已派单，不代表已经删除。本次已允许 AI 使用宿主现有卸载／删除能力；后台结束后点「查看后台会话」，核对保留、删除、跳过与回读结果。'),
          ])
        }
        if (result.kind === 'dispatch') {
          var dispatchPayload = payload.dispatch !== null && typeof payload.dispatch === 'object' ? payload.dispatch : {}
          var startedText = typeof dispatchPayload.startedAt === 'string' ? dispatchClock(dispatchPayload.startedAt) : ''
          return resultCard('info', '已提交后台派单', [
            h('p', { className: 'gz-result-meta' }, '当前档位：' + delegateModeText()),
            h('p', { className: 'gz-result-meta' }, '后台会话：' + String(dispatchPayload.sessionId || '') + (startedText === '' ? '' : '；开始于 ' + startedText)),
            h('p', { className: 'gz-hint' }, '助手会在后台会话里拆解并保存工作流；面板每 3 秒自动刷新，完成后工作流会自动出现。'),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（后台保存接口）'), icon('chevron', 12)),
              h('p', { className: 'gz-hint' }, '后台会话会在拆解完成后调用 stow_map_save 写入工作流。'),
            ),
          ])
        }
        if (result.kind === 'dispatchPack') {
          var workerDispatch = payload.dispatch !== null && typeof payload.dispatch === 'object' ? payload.dispatch : {}
          var toolFace = payload.toolFace !== null && typeof payload.toolFace === 'object' ? payload.toolFace : {}
          var requestedTools = Array.isArray(toolFace.requested) ? toolFace.requested : []
          var toolFaceReport = toolFace.report !== null && typeof toolFace.report === 'object' ? toolFace.report : null
          var workerStarted = typeof workerDispatch.startedAt === 'string' ? dispatchClock(workerDispatch.startedAt) : ''
          var dispatchedPackId = typeof result.packId === 'string' && result.packId !== '' ? result.packId : ''
          var diagDetails = [
            h('p', { key: 'diag-session', className: 'gz-result-meta' }, 'worker 会话：' + String(workerDispatch.sessionId || '') + (workerStarted === '' ? '' : '；开始于 ' + workerStarted) + (dispatchedPackId === '' ? '' : '；装配清单：' + dispatchedPackId)),
            h('p', { key: 'diag-applied', className: 'gz-result-meta' }, '工具面诊断（toolFaceApplied）：' + (payload.toolFaceApplied === true ? 'true' : 'false') + '；请求限制工具 ' + String(requestedTools.length) + ' 个 —— toolFaceApplied 只说明 restrict 被调用过，不代表工具可见性改变；实际可见工具以 report.visible 为准。'),
          ]
          var dispatchChildren = [
            h('p', { className: 'gz-result-meta' }, '当前档位：' + delegateModeText()),
            h('p', { className: 'gz-result-meta' }, '后台执行已提交（实验性）' + (dispatchedPackId === '' ? '' : '；使用清单：' + dispatchedPackId)),
            h('p', { className: 'gz-hint' }, '边界说明：当前版本仅附带软约束交接清单，不会真正缩减后台实际可见的工具数量，也不承诺降低消耗。'),
          ]
          if (toolFaceReport !== null) {
            var visibleTools = Array.isArray(toolFaceReport.visible) ? toolFaceReport.visible : []
            var visibleShown = visibleTools.slice(0, 12)
            var visibleRest = visibleTools.length - visibleShown.length
            var allowedCount = Array.isArray(toolFaceReport.allowed) ? toolFaceReport.allowed.length : 0
            var skippedCount = Array.isArray(toolFaceReport.skipped) ? toolFaceReport.skipped.length : 0
            var leakedCount = Array.isArray(toolFaceReport.leaked) ? toolFaceReport.leaked.length : 0
            dispatchChildren.push(h('p', { className: 'gz-result-meta' }, '后台实际可见工具 ' + String(visibleTools.length) + ' 个（仅作实测核对，未做数量硬限制）。'))
            diagDetails.push(h('p', { key: 'diag-visible', className: 'gz-result-meta' }, '实际可见工具（restrict 后）' + String(visibleTools.length) + ' 个' + (visibleShown.length === 0 ? '：' : '：' + visibleShown.join('、') + (visibleRest > 0 ? ' …（其余 ' + String(visibleRest) + ' 个省略）' : ''))))
            diagDetails.push(h('p', { key: 'diag-counts', className: 'gz-result-meta' }, 'allowed ' + String(allowedCount) + ' / skipped ' + String(skippedCount) + ' / leaked ' + String(leakedCount) + '（诊断证据；leaked 是清单外仍可见的工具）'))
            diagDetails.push(h('p', { key: 'diag-note', className: 'gz-hint' }, '以上是宿主在 worker 创建后回传的实测工具名（诊断证据），不是「严格 N 个工具」的承诺：run_code、归置自身层与宿主豁免工具仍可能出现在其中，请以这份实测列表为准。'))
            if (typeof toolFaceReport.reason === 'string' && toolFaceReport.reason !== '') {
              diagDetails.push(h('p', { key: 'diag-reason', className: 'gz-hint' }, '工具面降级原因：' + toolFaceReport.reason))
            }
          } else {
            dispatchChildren.push(h('p', { className: 'gz-hint' }, '本次暂未取到宿主实测工具列表，不作假展示；可展开下方诊断详情核对。'))
            diagDetails.push(h('p', { key: 'diag-empty', className: 'gz-hint' }, '本次 1 秒内未取到宿主实测报告（toolFace.report 为空），不伪造可见工具列表；请按下面的 warnings 与 worker 实际工具列表核对。'))
          }
          diagDetails.push(h('p', { key: 'diag-probe', className: 'gz-hint' }, '真机实测（DSH 0.2.2-rc.5）：agent.ctx.tools.restrict({ allow }) 调用成功，但 worker 实际可见工具仍为 67/67（未缩减，report.visible / leaked 为诊断证据）。因此 v1 不承诺隔离 worker 工具面、不承诺严格 N 个工具、不承诺 token 成本下降。'))
          diagDetails.push(h('p', { key: 'diag-exp', className: 'gz-hint' }, '实验性：在 agent/created 后对 agent.ctx.tools.restrict({ allow }) 做一次调用并回传工具面诊断；它不会改变 worker 实际可见工具，run_code 与部分宿主豁免工具可能仍可见，宿主版本不支持或未采用预生成会话 id 时会降级为纯软约束。验收请以宿主实测的 report.visible / worker 实际工具列表为准，不要只看 toolFaceApplied。'))
          diagDetails.push(h('p', { key: 'diag-impl', className: 'gz-hint' }, '与第 10 个 stow_* 工具 stow_dispatch 同一实现（POST /api/guizhi/dispatch，kind=pack）。'))
          dispatchChildren.push(h('details', { className: 'gz-details' },
            h('summary', {}, icon('info', 12), h('span', {}, '诊断详情（工具面与实测数据）'), icon('chevron', 12)),
            diagDetails,
          ))
          dispatchChildren.push(renderWarningDetails(payload.warnings, '警告'))
          return resultCard(payload.toolFaceApplied === true ? 'info' : 'warn', '已提交 worker 派发（实验性）', dispatchChildren)
        }
        return null
      }

      /**
       * One capability's 精简建议 block. The host's GET state `advice` view is
       * the source of the text (a suggestion written into the map, or a
       * fact-only derived one); the panel neither generates nor executes it.
       */
      function renderCapabilityAdvice(advice) {
        if (advice === null || typeof advice !== 'object') return null
        var title = typeof advice.title === 'string' && advice.title !== '' ? advice.title : '建议'
        var text = typeof advice.text === 'string' ? advice.text : ''
        if (text === '') return null
        var hint = typeof advice.hint === 'string' ? advice.hint : ''
        return h('div', { className: 'gz-advice', role: 'note' },
          h('div', { className: 'gz-advice-head' },
            h('span', { className: 'gz-advice-icon' }, icon('sparkles', 12)),
            h('span', { className: 'gz-advice-title' }, title),
          ),
          h('p', { className: 'gz-advice-text' }, text),
          hint === '' ? null : h('p', { className: 'gz-advice-hint' }, hint),
        )
      }

      /** 生成范围：capabilityId 作为勾选 key（缺 id 时用 阶段 id::序号 兜底且不提交）。 */
      function scopeCapabilityKey(stageId, capability, index) {
        if (capability !== null && typeof capability === 'object' && typeof capability.id === 'string' && capability.id !== '') return capability.id
        return String(stageId) + '::' + String(index)
      }

      /** 当前地图的能力点分组（保持地图顺序）。 */
      function mapScopeStages() {
        var map = data !== null && typeof data === 'object' && data.map !== null && typeof data.map === 'object' ? data.map : null
        var stages = map !== null && Array.isArray(map.stages) ? map.stages : []
        var groups = []
        for (var stageIndex = 0; stageIndex < stages.length; stageIndex += 1) {
          var stage = stages[stageIndex]
          if (stage === null || typeof stage !== 'object') continue
          var capabilities = Array.isArray(stage.capabilities) ? stage.capabilities : []
          var items = []
          for (var capabilityIndex = 0; capabilityIndex < capabilities.length; capabilityIndex += 1) {
            var capability = capabilities[capabilityIndex]
            if (capability === null || typeof capability !== 'object') continue
            items.push({
              key: scopeCapabilityKey(stage.id, capability, capabilityIndex),
              title: typeof capability.title === 'string' && capability.title !== '' ? capability.title : String(capability.id || capabilityIndex),
            })
          }
          groups.push({
            id: typeof stage.id === 'string' ? stage.id : String(stageIndex),
            title: typeof stage.title === 'string' && stage.title !== '' ? stage.title : String(stage.id || stageIndex),
            capabilities: items,
          })
        }
        return groups
      }

      /** 计算当前生成范围：选中的 stageIds / capabilityIds / 总数与是否存在裁剪。 */
      function computeSelectedScope() {
        var scopeGroups = mapScopeStages()
        var stageIds = []
        var capabilityIds = []
        var totalCapabilities = 0
        var selectedCapabilities = 0
        var hasExcluded = false
        for (var scopeIndex = 0; scopeIndex < scopeGroups.length; scopeIndex += 1) {
          var scopeGroup = scopeGroups[scopeIndex]
          if (scopeGroup.capabilities.length === 0) {
            stageIds.push(scopeGroup.id)
            continue
          }
          totalCapabilities += scopeGroup.capabilities.length
          var selectedKeys = []
          for (var capIndex = 0; capIndex < scopeGroup.capabilities.length; capIndex += 1) {
            var capKey = scopeGroup.capabilities[capIndex].key
            if (packScopeExcluded[capKey] === true) {
              hasExcluded = true
            } else {
              selectedCapabilities += 1
              if (capKey.indexOf('::') < 0) selectedKeys.push(capKey)
            }
          }
          if (selectedKeys.length > 0) {
            stageIds.push(scopeGroup.id)
            for (var keyIndex = 0; keyIndex < selectedKeys.length; keyIndex += 1) capabilityIds.push(selectedKeys[keyIndex])
          }
        }
        return {
          stageIds: stageIds,
          capabilityIds: capabilityIds,
          totalCapabilities: totalCapabilities,
          selectedCapabilities: selectedCapabilities,
          hasExcluded: hasExcluded,
        }
      }

      function sameStageIds(left, right) {
        if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
        for (var index = 0; index < left.length; index += 1) {
          if (String(left[index]) !== String(right[index])) return false
        }
        return true
      }

      /** 检查当前标题 + 阶段范围是否命中已有清单（同标题 + 同阶段会原地覆盖）。 */
      function findPackCollision(effectiveTitle, stageIds) {
        var knownPacks = allPacks.loaded && Array.isArray(allPacks.items) ? allPacks.items : packItems
        if (!Array.isArray(knownPacks) || effectiveTitle === '' || stageIds.length === 0) return null
        for (var index = 0; index < knownPacks.length; index += 1) {
          var pack = knownPacks[index]
          if (pack === null || typeof pack !== 'object') continue
          if (pack.title !== effectiveTitle) continue
          if (Array.isArray(pack.stageIds)) {
            if (sameStageIds(pack.stageIds, stageIds)) return pack
          } else if (typeof pack.stages === 'number' && pack.stages === stageIds.length) {
            return pack
          }
        }
        return null
      }

      function suggestNonCollidingTitle(baseTitle) {
        var trimmed = (typeof baseTitle === 'string' ? baseTitle : '').trim()
        var rootTitle = (trimmed === '' ? '归置装配清单' : trimmed).replace(/-\d+$/, '')
        var knownPacks = allPacks.loaded && Array.isArray(allPacks.items) ? allPacks.items : packItems
        var usedTitles = {}
        if (Array.isArray(knownPacks)) {
          for (var index = 0; index < knownPacks.length; index += 1) {
            var item = knownPacks[index]
            if (item !== null && typeof item === 'object' && typeof item.title === 'string') usedTitles[item.title] = true
          }
        }
        for (var suffix = 2; suffix <= 99; suffix += 1) {
          var tag = '-' + String(suffix)
          var candidate = truncateByCodePoints(rootTitle, Math.max(1, 60 - tag.length)) + tag
          if (!usedTitles[candidate]) return candidate
        }
        return truncateByCodePoints(rootTitle, 52) + '-副本'
      }

      /** 把一组能力点设为选中 / 未选（只改排除表，不改地图）。 */
      function updateScopeExcluded(keys, selected) {
        setPackScopeExcluded(function (previous) {
          var next = {}
          if (previous !== null && typeof previous === 'object') {
            for (var key in previous) {
              if (Object.prototype.hasOwnProperty.call(previous, key)) next[key] = previous[key]
            }
          }
          for (var index = 0; index < keys.length; index += 1) {
            if (selected) delete next[keys[index]]
            else next[keys[index]] = true
          }
          return next
        })
      }

      function toggleScopeCapability(key) {
        updateScopeExcluded([key], packScopeExcluded[key] === true)
      }

      function setAllScopeSelected(selected) {
        var groups = mapScopeStages()
        var keys = []
        for (var groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
          for (var capabilityIndex = 0; capabilityIndex < groups[groupIndex].capabilities.length; capabilityIndex += 1) {
            keys.push(groups[groupIndex].capabilities[capabilityIndex].key)
          }
        }
        updateScopeExcluded(keys, selected)
      }

      /** 清单行「查看分项」：POST brief 取文本，解析成阶段→能力点卡片后行内展开 / 收起（服务端 ≤3000 码点并自带截断说明，面板原样渲染，滚动区由 CSS 限制）。 */
      function onLoadBrief(pack) {
        var packId = pack !== null && typeof pack === 'object' && typeof pack.id === 'string' ? pack.id : ''
        if (packId === '') {
          setPackView({ busyId: '', packId: '', text: '', error: '这份清单缺少 id，无法查看分项。' })
          return
        }
        if (packView.busyId !== '') return
        if (packView.packId === packId && packView.text !== '') {
          setPackView({ busyId: '', packId: '', text: '', error: '' })
          return
        }
        setPackView({ busyId: packId, packId: packId, text: '', error: '' })
        apiRequest('brief', { method: 'POST', body: { packId: packId } })
          .then(function (payload) {
            var text = payload !== null && typeof payload === 'object' && typeof payload.text === 'string' ? payload.text : ''
            if (text === '') {
              setPackView({ busyId: '', packId: packId, text: '', error: '分项为空：服务端没有返回 text。' })
              return
            }
            // 服务端已有 3000 码点硬上限，并在文本里写自己的截断说明；
            // parseBriefDetail 把该说明转成「文本已截断」徽标。面板不得二次截断：
            // 重复实现同一规则会漂移，还可能把服务端标记本身截掉。
            setPackView({ busyId: '', packId: packId, text: text, error: '' })
          })
          .catch(function (error) {
            setPackView({ busyId: '', packId: packId, text: '', error: '加载分项失败：' + errorText(error) })
          })
      }

      /** 「a、b、无」→ 名称数组；只用于展示，不改 brief 文本。 */
      function briefNames(value) {
        if (typeof value !== 'string') return []
        // 服务端 suggestionText 的溢出标记是「…等共 N 个」，不是名字：先剥掉，
        // 否则它会被当成最后一个工具/技能名渲染成 pill。
        var text = value.trim().replace(/…等共 \d+ 个$/, '').trim()
        if (text === '' || text === '无') return []
        var parts = text.split('、')
        var names = []
        for (var partIndex = 0; partIndex < parts.length; partIndex += 1) {
          var name = parts[partIndex].trim()
          if (name !== '') names.push(name)
        }
        return names
      }

      function briefStatusTone(status) {
        if (status === 'have') return 'ok'
        if (status === 'missing' || status === 'gap') return 'warn'
        if (status === 'redundant') return 'muted'
        return ''
      }

      function briefStatusLabel(status) {
        if (status === 'have') return '已有'
        if (status === 'missing' || status === 'gap') return '缺失'
        if (status === 'redundant') return '冗余'
        return typeof status === 'string' && status !== '' ? status : '分项'
      }

      /**
       * 把 stow_brief 的纯文本解析成结构化分项：阶段 → 能力点 → 工具/技能，
       * 以及建议工具、执行步骤、验收清单与软约束。格式不认识时返回 null，
       * 调用方回退到 pre.gz-pack-brief（不丢信息、不假装解析成功）。
       */
      function parseBriefDetail(text) {
        var lines = (typeof text === 'string' ? text : '').split('\n')
        var detail = { title: '', id: '', mode: '', stages: [], tools: [], skills: [], steps: [], checks: [], notes: [], truncated: false }
        var section = ''
        var stage = null
        var sawCapability = false
        for (var lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
          var line = lines[lineIndex].trim()
          if (line === '') continue
          if (line.indexOf('归置执行简报：') === 0) {
            detail.title = line.slice('归置执行简报：'.length).trim()
            continue
          }
          if (line.indexOf('- id：') === 0) {
            detail.id = line.slice(5).trim()
            continue
          }
          if (line.indexOf('- 当前档位：') === 0) {
            detail.mode = line.slice(7).trim()
            continue
          }
          if (line === '## 阶段与能力点') { section = 'stages'; stage = null; continue }
          if (line === '## 建议工具') { section = 'tools'; continue }
          if (line === '## 建议技能') { section = 'skills'; continue }
          if (line === '## 执行步骤') { section = 'steps'; continue }
          if (line === '## 验收清单') { section = 'checks'; continue }
          if (line === '## 软约束') { section = 'notes'; continue }
          if (line.indexOf('…（') === 0) { detail.truncated = true; continue }
          if (section === 'stages') {
            if (line.indexOf('### ') === 0) {
              stage = { title: line.slice(4).trim(), caps: [] }
              detail.stages.push(stage)
              continue
            }
            if (line.indexOf('- ') === 0 && stage !== null) {
              var body = line.slice(2)
              var match = body.match(/^(.*?)（([^）]+)）：工具 (.*?)；技能 (.*)$/)
              if (match !== null) {
                sawCapability = true
                stage.caps.push({
                  title: match[1].trim(),
                  status: match[2].trim(),
                  tools: briefNames(match[3]),
                  skills: briefNames(match[4]),
                })
              } else {
                stage.caps.push({ title: body, status: '', tools: [], skills: [] })
              }
              continue
            }
            if (line.indexOf('- ') === 0) { detail.notes.push(line.slice(2)); continue }
            continue
          }
          if (section === 'tools' || section === 'skills') {
            if (line.indexOf('（本装配清单没有') === 0) continue
            var names = briefNames(line)
            for (var nameIndex = 0; nameIndex < names.length; nameIndex += 1) {
              if (section === 'tools') detail.tools.push(names[nameIndex])
              else detail.skills.push(names[nameIndex])
            }
            continue
          }
          if (section === 'steps') {
            var stepMatch = line.match(/^\d+\.\s*(.*)$/)
            if (stepMatch !== null) detail.steps.push(stepMatch[1])
            else detail.notes.push(line)
            continue
          }
          if (section === 'checks') {
            if (line.indexOf('- [ ] ') === 0) detail.checks.push(line.slice(6))
            else detail.notes.push(line)
            continue
          }
          if (section === 'notes') detail.notes.push(line)
        }
        if (!sawCapability && detail.stages.length === 0 && detail.tools.length === 0 && detail.skills.length === 0 && detail.steps.length === 0 && detail.checks.length === 0) return null
        return detail
      }

      /** 结构化分项卡片；解析失败时回退为 pre.gz-pack-brief。 */
      function renderBriefDetail(text) {
        var detail = parseBriefDetail(text)
        if (detail === null) return h('pre', { className: 'gz-pack-brief' }, text)
        var capabilityCount = 0
        for (var countStageIndex = 0; countStageIndex < detail.stages.length; countStageIndex += 1) {
          capabilityCount += detail.stages[countStageIndex].caps.length
        }
        var modeText = detail.mode.indexOf('强制') === 0 ? '强制' : (detail.mode.indexOf('关闭') === 0 ? '关闭' : '')
        var children = [
          h('div', { className: 'gz-brief-head' },
            h('div', { className: 'gz-brief-heading' },
              h('h4', { className: 'gz-brief-title' }, detail.title !== '' ? detail.title : '执行分项'),
              detail.id !== '' ? h('span', { className: 'gz-brief-id' }, detail.id) : null),
            h('div', { className: 'gz-brief-badges' },
              modeText !== '' ? h('span', { className: 'gz-brief-badge', 'data-tone': 'muted', title: detail.mode }, '档位：' + modeText) : null,
              h('span', { className: 'gz-brief-badge', 'data-tone': 'muted' }, '只读'))),
          h('p', { className: 'gz-brief-sub' }, '阶段 ' + String(detail.stages.length) + ' 个 · 能力点 ' + String(capabilityCount) + ' 个' + (detail.truncated ? ' · 文本已截断' : '')),
        ]
        if (detail.stages.length > 0) {
          children.push(h('div', { className: 'gz-brief-stages' }, detail.stages.map(function (group, groupIndex) {
            return h('section', { className: 'gz-brief-stage', key: 'brief-stage-' + groupIndex },
              h('div', { className: 'gz-brief-stage-head' },
                h('h5', { className: 'gz-brief-stage-title' }, group.title),
                h('span', { className: 'gz-brief-stage-count' }, String(group.caps.length) + ' 个能力点')),
              h('ul', { className: 'gz-brief-caps' }, group.caps.map(function (cap, capIndex) {
                var pills = []
                for (var toolIndex = 0; toolIndex < cap.tools.length; toolIndex += 1) {
                  pills.push(h('span', { className: 'gz-brief-pill', key: 'tool-' + toolIndex, title: '建议工具' }, cap.tools[toolIndex]))
                }
                for (var skillIndex = 0; skillIndex < cap.skills.length; skillIndex += 1) {
                  pills.push(h('span', { className: 'gz-brief-pill is-skill', key: 'skill-' + skillIndex, title: '建议技能' }, cap.skills[skillIndex]))
                }
                return h('li', { className: 'gz-brief-cap', key: 'brief-cap-' + groupIndex + '-' + capIndex },
                  h('div', { className: 'gz-brief-cap-main' },
                    h('span', { className: 'gz-brief-status', 'data-tone': briefStatusTone(cap.status) }, briefStatusLabel(cap.status)),
                    h('span', { className: 'gz-brief-cap-title' }, cap.title)),
                  pills.length > 0
                    ? h('div', { className: 'gz-brief-pills' }, pills)
                    : h('span', { className: 'gz-brief-none' }, '无建议工具 / 技能'))
              })))
          })))
        }
        if (detail.tools.length > 0) {
          children.push(h('div', { className: 'gz-brief-block' },
            h('h5', { className: 'gz-brief-label' }, '建议工具'),
            h('div', { className: 'gz-brief-pills' }, detail.tools.map(function (name, nameIndex) {
              return h('span', { className: 'gz-brief-pill', key: 'all-tool-' + nameIndex }, name)
            }))))
        }
        if (detail.skills.length > 0) {
          children.push(h('div', { className: 'gz-brief-block' },
            h('h5', { className: 'gz-brief-label' }, '建议技能'),
            h('div', { className: 'gz-brief-pills' }, detail.skills.map(function (name, nameIndex) {
              return h('span', { className: 'gz-brief-pill is-skill', key: 'all-skill-' + nameIndex }, name)
            }))))
        }
        if (detail.steps.length > 0) {
          children.push(h('div', { className: 'gz-brief-block' },
            h('h5', { className: 'gz-brief-label' }, '执行步骤'),
            h('ol', { className: 'gz-brief-steps' }, detail.steps.map(function (step, stepIndex) {
              return h('li', { key: 'brief-step-' + stepIndex }, step)
            }))))
        }
        if (detail.checks.length > 0) {
          children.push(h('div', { className: 'gz-brief-block' },
            h('h5', { className: 'gz-brief-label' }, '验收清单'),
            h('ul', { className: 'gz-brief-checks' }, detail.checks.map(function (check, checkIndex) {
              return h('li', { key: 'brief-check-' + checkIndex }, h('span', { className: 'gz-brief-box' }), h('span', {}, check))
            }))))
        }
        if (detail.notes.length > 0) children.push(h('p', { className: 'gz-brief-soft' }, detail.notes.join(' ')))
        return h('div', { className: 'gz-brief' }, children)
      }

      /** 清单行「删除」：二次确认后 POST pack-delete（服务端先建快照，可回滚）。 */
      function onDeletePack(pack) {
        var packId = pack !== null && typeof pack === 'object' && typeof pack.id === 'string' ? pack.id : ''
        if (packId === '' || deleteArm.id !== packId || deleteArm.busy) return
        setDeleteArm({ id: packId, busy: true })
        setBriefCopy({ busyId: '', message: '', error: '' })
        setDeletedUndo(null)
        apiRequest('pack-delete', { method: 'POST', body: { packId: packId } })
          .then(function (payload) {
            invalidatePreview()
            var rawSnapshotId = payload !== null && typeof payload === 'object' && typeof payload.snapshotId === 'string' && payload.snapshotId !== '' ? payload.snapshotId : ''
            var deleteSnapshot = rawSnapshotId !== '' ? rawSnapshotId : '未知'
            var deleteWarnings = payload !== null && typeof payload === 'object' && Array.isArray(payload.warnings) ? payload.warnings : []
            var exportedDeleted = payload !== null && typeof payload === 'object' && payload.exportedFileDeleted === true
            var hasExportWarning = deleteWarnings.some(function (warningText) {
              return typeof warningText === 'string' && warningText.indexOf('导出') >= 0
            })
            var exportedAbsent = !exportedDeleted && !hasExportWarning
            var deleteMessage = '已删除清单 ' + packId + '（快照 ' + deleteSnapshot + ' 可回滚）'
            if (exportedDeleted) deleteMessage += '；已清理导出文件'
            else if (exportedAbsent) deleteMessage += '；本无导出文件，无需清理'
            else deleteMessage += '；导出的清单文件未能清理（见警告）'
            if (deleteWarnings.length > 0) deleteMessage += '；警告：' + deleteWarnings.join('；')
            setDeleteArm({ id: '', busy: false })
            if (rawSnapshotId !== '') {
              setSnapshotId(rawSnapshotId)
              setDeletedUndo({ packId: packId, snapshotId: rawSnapshotId, exportedDeleted: exportedDeleted, exportedAbsent: exportedAbsent })
            }
            if (recentPackId === packId) setRecentPackId('')
            if (lastPackId === packId) setLastPackId('')
            if (packView.packId === packId) setPackView({ busyId: '', packId: '', text: '', error: '' })
            if (briefFallback.packId === packId) setBriefFallback({ packId: '', text: '', reason: '' })
            setBriefCopy({ busyId: '', message: deleteMessage, error: '' })
            loadState()
            if (allPacks.loaded) onExpandAllPacks()
          })
          .catch(function (error) {
            setDeleteArm({ id: '', busy: false })
            setBriefCopy({ busyId: '', message: '', error: '删除清单失败：' + errorText(error) })
          })
      }

      function renderQuickPipeline(hasMap) {
        var busy = action.busy !== ''
        var hasPreview = preview !== null && typeof preview === 'object' && Array.isArray(preview.items)
        var showApply = result !== null && typeof result === 'object' && result.kind === 'pipeline' && hasPreview
        var previewCount = showApply ? preview.items.length : 0
        var scopeInfo = computeSelectedScope()
        var effectiveTitle = packTitle.trim() || '归置装配清单'
        var hasCustomTitle = effectiveTitle !== '归置装配清单'
        var collidingPack = hasMap ? findPackCollision(effectiveTitle, scopeInfo.stageIds) : null
        var hint = '按「拆解工作流 → 一键整理到预览 → 确认应用」完成：先复用扫描并按已保存目录匹配，再生成预览（不会写入或安装）。'
        if (!hasMap) hint = '先让 Agent 后台拆解并保存工作流，再从这里一键整理。'
        else if (showApply) {
          hint = installSkill
            ? '本次预览 ' + String(previewCount) + ' 条。点「一键应用」将导出清单并安装工作流技能（写入前先建快照，可回滚）。'
            : '本次预览 ' + String(previewCount) + ' 条。点「一键应用」默认只导出装配清单；如需同时生成工作流技能，可勾选「应用时安装工作流技能」（可回滚）。'
        }
        return h('div', { className: 'gz-actionbar gz-quick-pipeline', id: 'gz-quick-pipeline', role: 'group', 'aria-label': '快速整理' },
          h('div', { className: 'gz-actionbar-heading' },
            h('strong', {}, '快速整理'),
            h('span', {}, '主流程：拆解工作流 → 一键整理到预览 → 确认应用（写入前先建快照）'),
          ),
          h('div', { className: 'gz-actionbar-main' },
            h('button', {
              type: 'button',
              id: 'gz-quick-pipeline-run',
              className: showApply ? 'gz-btn' : 'gz-btn gz-btn-primary',
              disabled: busy || !hasMap,
              onClick: onPipeline,
            }, action.busy === '一键整理' ? '整理中…' : '一键整理'),
            showApply
              ? h('label', { className: 'gz-skill-optin gz-quick-skill-optin', htmlFor: 'gz-quick-install-skill' },
                  h('input', {
                    id: 'gz-quick-install-skill',
                    type: 'checkbox',
                    checked: installSkill,
                    disabled: busy,
                    onChange: onInstallSkillChange,
                  }),
                  h('span', {}, '应用时安装工作流技能（可选）'),
                )
              : null,
            showApply
              ? h('button', {
                  type: 'button',
                  id: 'gz-quick-pipeline-apply',
                  className: 'gz-btn gz-btn-primary',
                  disabled: busy || !hasPreview,
                  title: installSkill
                    ? '导出本次清单并安装工作流技能（可回滚）'
                    : '导出本次装配清单（默认不安装技能，可回滚）',
                  onClick: onApply,
                }, action.busy === '应用' ? '应用中…' : '一键应用')
              : null,
          ),
          hasMap && (hasCustomTitle || scopeInfo.hasExcluded)
            ? h('p', { className: 'gz-hint', id: 'gz-quick-scope-hint' },
                '当前整理范围：标题「' + effectiveTitle + '」· 已选 ' + String(scopeInfo.selectedCapabilities) + ' / ' + String(scopeInfo.totalCapabilities) + ' 个能力点（可在下方「高级 / 手动分步操作」调整）。')
            : null,
          collidingPack !== null
            ? h('div', { className: 'gz-overwrite-warn', role: 'status' },
                h('span', { className: 'gz-overwrite-warn-text' }, scopeInfo.hasExcluded
                  ? '覆盖提醒：标题「' + effectiveTitle + '」与当前所选阶段会覆盖已有清单（你已裁剪能力点）。'
                  : '提示：标题「' + effectiveTitle + '」与当前阶段会更新已有清单，不会新建一份。'),
                h('button', {
                  type: 'button',
                  className: 'gz-btn',
                  disabled: busy,
                  onClick: function () { setPackTitle(suggestNonCollidingTitle(effectiveTitle)) },
                }, '改标题另存'),
              )
            : null,
          h('p', { className: 'gz-hint' }, hint),
        )
      }

      function renderMapActions() {
        var busy = action.busy !== ''
        var forceMode = effectiveDelegateMode === 'force'
        var scopeGroups = mapScopeStages()
        var scopeTotal = 0
        var scopeSelected = 0
        for (var scopeGroupIndex = 0; scopeGroupIndex < scopeGroups.length; scopeGroupIndex += 1) {
          var scopeGroupCapabilities = scopeGroups[scopeGroupIndex].capabilities
          scopeTotal += scopeGroupCapabilities.length
          for (var scopeCapabilityIndex = 0; scopeCapabilityIndex < scopeGroupCapabilities.length; scopeCapabilityIndex += 1) {
            if (packScopeExcluded[scopeGroupCapabilities[scopeCapabilityIndex].key] !== true) scopeSelected += 1
          }
        }
        var scopeInfo = computeSelectedScope()
        var effectiveTitle = packTitle.trim() || '归置装配清单'
        var collidingPack = scopeGroups.length > 0 ? findPackCollision(effectiveTitle, scopeInfo.stageIds) : null
        return h('details', { className: 'gz-details gz-manual-ops', id: 'gz-manual-actions' },
          h('summary', {},
            icon('wrench', 13),
            h('span', {}, '高级 / 手动分步操作（按已保存目录匹配、分步生成、清单范围与回滚）'),
            icon('chevron', 12),
          ),
          h('div', { className: 'gz-manual-ops-body', role: 'group', 'aria-label': '工作流操作' },
            h('div', { className: 'gz-actionbar-heading' },
              h('strong', {}, '分步生成与应用'),
              h('span', {}, '先预览，确认后再应用 · 写入前自动创建快照'),
            ),
            h('div', { className: 'gz-actionbar-main' },
              h('button', {
                type: 'button',
                className: 'gz-btn',
                disabled: busy,
                onClick: onGaps,
                title: '仅按下方已保存的目录源地址做本地静态匹配，不联网搜索',
              }, '按已保存目录匹配'),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: onPack }, '生成装配清单'),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: onPreview }, '预览变更'),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy || preview === null || typeof preview !== 'object' || !Array.isArray(preview.items), onClick: onApply }, '应用'),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: onDraft }, '生成派单草稿'),
              h('button', {
                type: 'button',
                className: 'gz-btn',
                disabled: busy || (!forceMode && lastPackId === ''),
                onClick: onDispatchPack,
                title: forceMode
                  ? (lastPackId === ''
                    ? '「强制」档：不指定装配清单，按最近一份派发 worker（实验性）'
                    : '按最近一次装配清单派发 worker（实验性，回传工具面诊断）')
                  : (lastPackId === '' ? '先生成装配清单后才能派发 worker（实验性）' : '按最近一次装配清单派发 worker（实验性，回传工具面诊断）'),
              }, '派发 worker（实验性）'),
            ),
            h('p', { className: 'gz-hint' }, '「按已保存目录匹配」只在本地比对已保存的目录源；如需让 AI 联网寻找补漏，请使用上方「补漏与目录源」。'),
            h('div', { className: 'gz-actionbar-title' },
              h('label', { className: 'gz-snap-label', htmlFor: 'gz-pack-title' }, '清单标题'),
              h('input', {
                id: 'gz-pack-title',
                className: 'gz-input gz-input-inline',
                value: packTitle,
                maxLength: 60,
                placeholder: '归置装配清单',
                disabled: busy,
                onChange: onPackTitleChange,
                'aria-label': '装配清单标题',
              }),
              h('span', { className: 'gz-hint' }, '同一标题 + 同一组阶段会复用同一份清单；改标题可生成新的一份。'),
            ),
            collidingPack !== null
              ? h('div', { className: 'gz-overwrite-warn', role: 'status' },
                  h('span', { className: 'gz-overwrite-warn-text' }, scopeInfo.hasExcluded
                    ? '覆盖提醒：标题「' + effectiveTitle + '」与当前所选阶段会覆盖已有清单（你已裁剪能力点）。'
                    : '提示：标题「' + effectiveTitle + '」与当前阶段会更新已有清单，不会新建一份。'),
                  h('button', {
                    type: 'button',
                    id: 'gz-pack-rename-new',
                    className: 'gz-btn',
                    disabled: busy,
                    onClick: function () { setPackTitle(suggestNonCollidingTitle(effectiveTitle)) },
                  }, '改标题另存'),
                )
              : null,
            h('details', { className: 'gz-details', id: 'gz-pack-scope' },
              h('summary', {}, '生成范围：已选 ' + String(scopeSelected) + ' / ' + String(scopeTotal) + ' 个能力点'),
              scopeTotal === 0
                ? h('p', { className: 'gz-hint' }, '当前地图还没有能力点：先在「工作流」页保存工作流并补充能力点，再生成装配清单。')
                : h('div', { className: 'gz-scope' },
                    h('div', { className: 'gz-scope-head' },
                      h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: function () { setAllScopeSelected(true) } }, '全选'),
                      h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: function () { setAllScopeSelected(false) } }, '全不选'),
                      h('span', { className: 'gz-hint' }, '默认全选；只把勾选的能力点写进本次装配清单。'),
                    ),
                    scopeGroups.map(function (group) {
                      var groupSelected = 0
                      for (var groupCapabilityIndex = 0; groupCapabilityIndex < group.capabilities.length; groupCapabilityIndex += 1) {
                        if (packScopeExcluded[group.capabilities[groupCapabilityIndex].key] !== true) groupSelected += 1
                      }
                      var groupAll = group.capabilities.length > 0 && groupSelected === group.capabilities.length
                      return h('div', { className: 'gz-scope-stage', key: 'scope-stage-' + String(group.id) },
                        h('div', { className: 'gz-scope-stage-head' },
                          h('span', { className: 'gz-scope-stage-title' }, String(group.title)),
                          h('span', { className: 'gz-hint' }, String(groupSelected) + ' / ' + String(group.capabilities.length)),
                          h('button', { type: 'button', className: 'gz-btn', disabled: busy || group.capabilities.length === 0, onClick: function () { updateScopeExcluded(group.capabilities.map(function (capability) { return capability.key }), !groupAll) } }, groupAll ? '本阶段全不选' : '本阶段全选'),
                        ),
                        group.capabilities.length === 0
                          ? h('p', { className: 'gz-hint' }, '这个阶段还没有能力点。')
                          : h('div', { className: 'gz-scope-caps' }, group.capabilities.map(function (capability) {
                              var checked = packScopeExcluded[capability.key] !== true
                              return h('label', { className: 'gz-scope-cap', key: 'scope-cap-' + String(capability.key) },
                                h('input', {
                                  type: 'checkbox',
                                  checked: checked,
                                  disabled: busy,
                                  onChange: function () { toggleScopeCapability(capability.key) },
                                  'aria-label': '能力点 ' + String(capability.title),
                                }),
                                h('span', {}, String(capability.title)),
                              )
                            })),
                      )
                    }),
                  ),
            ),
            h('details', { className: 'gz-details', id: 'gz-skill-advanced' },
              h('summary', {}, '高级（可选）：把清单编译成工作流技能（默认不会自动让模型加载）'),
              h('div', { className: 'gz-actionbar-skill' },
                h('label', { className: 'gz-skill-optin', htmlFor: 'gz-install-skill' },
                  h('input', {
                    id: 'gz-install-skill',
                    type: 'checkbox',
                    checked: installSkill,
                    onChange: onInstallSkillChange,
                  }),
                  h('span', {}, '应用时安装工作流技能（默认不装，可回滚）'),
                ),
                h('span', { className: 'gz-hint' }, installSkill
                  ? '已勾选：应用时会同时生成工作流技能草稿（可回滚），通常需新会话或重启后才可能可见。'
                  : '未勾选：应用时只导出清单文件，不安装技能。'),
              ),
              h('details', { className: 'gz-details' },
                h('summary', {}, icon('info', 12), h('span', {}, '技术详情（技能文件路径与探针说明）'), icon('chevron', 12)),
                h('p', { className: 'gz-hint' },
                  '应用时默认只导出 packs/<id>.json；勾选后只生成 SKILL.md 草稿：frontmatter 默认 disable-model-invocation: true，不会被模型自动加载；要启用请手改这一行并新会话/重启。写入 $DSH_HOME/skills/stow-<id>/SKILL.md，可回滚；真机探针：当前会话未刷新，需要新会话 / 重启后才可能可见（未完全验证）。'),
              ),
            ),
            h('div', { className: 'gz-actionbar-snap' },
              h('label', { className: 'gz-snap-label', htmlFor: 'gz-snapshot' }, '快照 id'),
              h('input', {
                id: 'gz-snapshot',
                className: 'gz-input gz-input-inline',
                placeholder: '快照 id（应用后自动填入）',
                value: snapshotId,
                onChange: onSnapshotChange,
                'aria-label': '快照 id',
              }),
              h('button', { type: 'button', className: 'gz-btn', disabled: busy, onClick: onRollback }, '回滚'),
            ),
            h('p', { className: 'gz-hint' }, forceMode
              ? (lastPackId === ''
                ? '「强制」档：派发时会自动使用最近一份已保存清单；若尚无清单会提示先生成。'
                : '「强制」档：按最近一次装配清单 ' + lastPackId + ' 派发（实验性，不减少可见工具）。')
              : (lastPackId === ''
                ? '「派发 worker（实验性）」需要最近一次装配清单：先点「生成装配清单」，再按该清单派发。'
                : '「派发 worker（实验性）」按最近一次装配清单 ' + lastPackId + ' 派发（实验性，不减少可见工具）。')),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（接口口径与工具面诊断）'), icon('chevron', 12)),
              h('p', { className: 'gz-hint' },
                '派发与第 10 个 stow_* 工具 stow_dispatch 同一实现（共 12 个 stow_* 工具）；「强制」档未指定且无历史清单时返回可读错误（400 PACK_REQUIRED）。结果卡回传工具面诊断（toolFaceApplied、report.visible 与 leaked），真机实测 restrict 未改变可见工具，验收以 report.visible 为准。'),
            ),
          ),
        )
      }

      function renderMap() {
        var map = data !== null && typeof data === 'object' && data.map !== null && typeof data.map === 'object' ? data.map : null
        var stages = map !== null && Array.isArray(map.stages) ? map.stages : []
        var scenarioList = map !== null && Array.isArray(map.scenarios) ? map.scenarios : []
        var adviceByKey = adviceLookup(data !== null && data !== undefined ? data.advice : null)
        var meta = '还没有选场景；可以先在「场景」页选择并保存。'
        if (scenarioList.length > 0) {
          meta = '已选场景：' + scenarioList.map(scenarioTitle).join('、')
          if (typeof map.custom === 'string' && map.custom !== '') meta += '；自定义：' + map.custom
        }
        var body
        if (stages.length === 0) {
          var selectedIds = selections !== null && Array.isArray(selections.selected) ? selections.selected : []
          var dispatch = dispatchView()
          var dispatchRunning = dispatch !== null && dispatch.state === 'running'
          var dispatchSupported = !(data !== null && data !== undefined && data.dispatchSupported === false)
          var hasScenarios = selectedIds.length > 0 || (selections !== null && typeof selections.custom === 'string' && selections.custom.trim() !== '')
          var forceMapDispatch = effectiveDelegateMode === 'force'
          var dispatchDisabled = action.busy !== '' || !dispatchSupported || !hasScenarios || dispatchRunning || forceMapDispatch
          var dispatchHint = ''
          if (forceMapDispatch) dispatchHint = '「强制」档只接受按清单派发；可先切回关闭再拆地图。'
          else if (!dispatchSupported) dispatchHint = '当前宿主不支持后台派单（缺少后台会话服务）。'
          else if (!hasScenarios) dispatchHint = '先在「场景」页选择场景或填写自定义场景，并保存。'
          else if (dispatchRunning) dispatchHint = '后台执行中…'
          else if (dispatch !== null && (dispatch.state === 'failed' || dispatch.state === 'timeout' || dispatch.state === 'lost')) dispatchHint = '上次没有成功，可以重试。'
          body = h('div', { className: 'gz-empty' },
            h('span', { className: 'gz-empty-icon' }, icon('box', 20)),
            h('p', {}, h('strong', {}, '还没有工作流。')),
            h('p', {}, '点下面按钮让后台 agent 拆解并保存；不需要你新开会话，也不会打断当前对话。'),
            h('div', { className: 'gz-actions' },
              h('button', {
                type: 'button',
                className: 'gz-btn gz-btn-primary',
                disabled: dispatchDisabled,
                onClick: onDispatch,
                title: forceMapDispatch ? '「强制」档只接受按清单派发；可先切回关闭再拆地图。' : undefined,
              }, dispatchRunning ? '后台执行中…' : (dispatch === null ? '让 Agent 后台拆解' : '重新让 Agent 后台拆解')),
              dispatchHint === '' ? null : h('span', { className: 'gz-saved' }, dispatchHint),
            ),
          )
        } else {
          body = h('ol', { className: 'gz-timeline' }, stages.map(function (stage, stageIndex) {
            var capabilities = stage !== null && typeof stage === 'object' && Array.isArray(stage.capabilities) ? stage.capabilities : []
            return h('li', { className: 'gz-stage', key: 'stage-' + String(stage.id) },
              h('span', { className: 'gz-stage-marker', 'aria-hidden': 'true' },
                h('span', { className: 'gz-stage-num' }, String(stageIndex + 1)),
              ),
              h('div', { className: 'gz-stage-body' },
                h('div', { className: 'gz-stage-head' },
                  h('h3', { className: 'gz-stage-title' }, String(stage.title || stage.id)),
                  h('span', { className: 'gz-stage-id' }, String(stage.id)),
                  h('span', { className: 'gz-stage-count' }, String(capabilities.length) + ' 个能力点'),
                ),
                capabilities.length === 0
                  ? h('p', { className: 'gz-stage-empty' }, '这个阶段还没有能力点')
                  : h('div', { className: 'gz-caps' }, capabilities.map(function (capability, capabilityIndex) {
                      var capId = capability !== null && capability !== undefined && capability.id !== undefined ? String(capability.id) : String(capabilityIndex)
                      var openKey = capabilityKey(stage.id, capId)
                      var open = expandedCap === openKey
                      var advice = adviceByKey[openKey] || null
                      var rawStatus = capability !== null && capability !== undefined ? capability.status : ''
                      var knownStatus = rawStatus === 'have' || rawStatus === 'missing' || rawStatus === 'redundant'
                      var statusText = knownStatus ? statusLabel(rawStatus) : '未标注'
                      var statusIcon = rawStatus === 'have' ? 'check' : rawStatus === 'missing' ? 'alert' : 'dot'
                      var pairs = evidencePairs(capability !== null && capability !== undefined ? capability.evidence : null)
                      return h('div', { className: 'gz-cap-block', key: 'cap-' + capId },
                        h('button', {
                          type: 'button',
                          className: 'gz-cap gz-cap-' + (knownStatus ? rawStatus : 'unknown'),
                          'aria-expanded': open ? 'true' : 'false',
                          onClick: function () {
                            setExpandedCap(open ? '' : openKey)
                          },
                        },
                          h('span', { className: 'gz-cap-icon' }, icon(statusIcon, 12)),
                          h('span', { className: 'gz-cap-title' }, String((capability !== null && capability !== undefined && capability.title) || capId)),
                          h('span', { className: 'gz-cap-status' }, statusText),
                          h('span', { className: 'gz-cap-chevron' }, icon('chevron', 12)),
                        ),
                        open
                          ? h('div', { className: 'gz-evidence' },
                              renderCapabilityAdvice(advice),
                              pairs.length === 0
                                ? h('p', { className: 'gz-evidence-empty' }, '（无证据字段）')
                                : h('dl', { className: 'gz-evidence-grid' }, pairs.map(function (pair, pairIndex) {
                                    return h('div', { className: 'gz-evidence-row', key: 'ev-' + pairIndex },
                                      h('dt', { className: 'gz-evidence-key' }, pair.label),
                                      h('dd', { className: 'gz-evidence-val' }, pair.value),
                                    )
                                  })),
                            )
                          : null,
                      )
                    })),
              ),
            )
          }))
        }
        return h('section', panelProps('map'),
          h('div', { className: 'gz-section' },
            renderSectionHead('工作流', String(stages.length) + ' 个阶段', '主流程：拆解工作流 → 一键整理到预览 → 确认应用。点击能力点可查看明细。'),
            renderQuickPipeline(stages.length > 0),
            renderPipelineProgress(),
            renderDispatchStatus(),
            renderResult(),
            h('p', { className: 'gz-map-meta' }, meta),
            body,
            renderSources(),
            renderMapActions(),
          ),
        )
      }

      /** 一条清单摘要：标题/id/空清单徽标 + 阶段/工具/技能/体积/使用/最近使用。 */
      function renderPackRow(pack, index) {
        var stages = countOfValue(pack.stages)
        if (stages === null) stages = countOfValue(pack.stageIds)
        var tools = countOfValue(pack.tools)
        var skills = countOfValue(pack.skills)
        var usage = pack.usage === undefined ? undefined : pack.usage
        var uses = packUsageCount(usage)
        var lastUsed = packLastUsed(usage)
        var bytes = bytesText(pack.bytes)
        var empty = tools === 0 && skills === 0
        var title = typeof pack.title === 'string' && pack.title !== '' ? pack.title : null
        var id = typeof pack.id === 'string' && pack.id !== '' ? pack.id : null
        var isRecent = recentPackId !== '' && id !== null && id === recentPackId
        var rowPackId = id !== null ? id : ''
        var createdAtText = formatTimestamp(pack.createdAt)
        return h('article', { className: 'gz-pack-row' + (isRecent ? ' gz-pack-row-recent' : ''), key: 'pack-' + (id !== null ? id : String(index)) },
          h('div', { className: 'gz-pack-head' },
            h('h3', { className: 'gz-pack-title' },
              title !== null ? title : h('span', { className: 'gz-pack-unknown', title: '服务端未返回该字段；未知不按 0 处理' }, '未知')),
            h('span', { className: 'gz-pack-id' }, id !== null ? id : '未知'),
            empty
              ? h('span', { className: 'gz-pack-badge', 'data-tone': 'warn', title: '这份清单没有工具也没有技能，应用时只会导出空清单' }, '空清单')
              : null,
            isRecent
              ? h('span', { className: 'gz-pack-badge', 'data-tone': 'recent', title: '最近一次生成 / 更新的清单' }, '最新')
              : null,
          ),
          h('div', { className: 'gz-pack-meta' },
            packMetaItem('stages', '阶段', stages),
            packMetaItem('tools', '工具', tools),
            packMetaItem('skills', '技能', skills),
            packMetaItem('bytes', '体积', bytes),
            packMetaItem('uses', '使用', uses === null ? null : String(uses) + ' 次', packUsageDetail(usage)),
            packMetaItem('lastUsed', '最近使用', lastUsed),
            packMetaItem('createdAt', '生成于', createdAtText === '' ? null : createdAtText),
          ),
          h('div', { className: 'gz-pack-actions' }, [
            h('button', {
              key: 'copy-brief',
              type: 'button',
              className: 'gz-btn',
              disabled: briefCopy.busyId !== '',
              onClick: function () {
                onCopyBrief(pack)
              },
              title: '按这份清单生成执行简报并复制到剪贴板（只读，不写文件）',
            }, briefCopy.busyId !== '' && briefCopy.busyId === rowPackId ? '正在生成执行简报…' : '复制执行简报'),
            h('button', {
              key: 'view-brief',
              type: 'button',
              className: 'gz-btn',
              disabled: packView.busyId !== '',
              onClick: function () {
                onLoadBrief(pack)
              },
              title: '按这份清单加载结构化分项卡片（只读，不复制、不写文件）',
            }, packView.busyId === rowPackId && rowPackId !== '' ? '加载分项…' : (packView.packId === rowPackId && rowPackId !== '' && packView.text !== '' ? '收起分项' : '查看分项')),
            h('button', {
              key: 'row-draft',
              type: 'button',
              className: 'gz-btn',
              disabled: action.busy !== '' || rowPackId === '',
              onClick: function () {
                onDraft(rowPackId)
              },
              title: '按这份清单直接生成派单草稿（软约束，不改可见工具，面板不代发）',
            }, '生成派单草稿'),
            h('button', {
              key: 'row-dispatch',
              type: 'button',
              className: 'gz-btn',
              disabled: action.busy !== '' || rowPackId === '' || (data !== null && data !== undefined && data.dispatchSupported === false),
              onClick: function () {
                onDispatchPack(rowPackId)
              },
              title: (data !== null && data !== undefined && data.dispatchSupported === false)
                ? '当前宿主不支持后台派单（缺少后台会话服务）'
                : '按这份清单直接派发后台执行（实验性，回传诊断信息）',
            }, '按此派发（实验性）'),
            deleteArm.id === rowPackId && rowPackId !== ''
              ? h('button', {
                  key: 'delete-confirm',
                  type: 'button',
                  className: 'gz-btn gz-btn-danger',
                  disabled: deleteArm.busy,
                  onClick: function () {
                    onDeletePack(pack)
                  },
                }, deleteArm.busy ? '删除中…' : '确认删除')
              : null,
            deleteArm.id === rowPackId && rowPackId !== ''
              ? h('button', {
                  key: 'delete-cancel',
                  type: 'button',
                  className: 'gz-btn',
                  disabled: deleteArm.busy,
                  onClick: function () {
                    setDeleteArm({ id: '', busy: false })
                  },
                }, '取消')
              : h('button', {
                  key: 'delete-arm',
                  type: 'button',
                  className: 'gz-btn gz-btn-danger',
                  disabled: deleteArm.busy,
                  onClick: function () {
                    if (rowPackId === '') {
                      setBriefCopy({ busyId: '', message: '', error: '这份清单缺少 id，无法删除。' })
                      return
                    }
                    setDeleteArm({ id: rowPackId, busy: false })
                  },
                  title: '删除会先建快照，可回滚；只删清单记录与导出文件，保留已安装的工作流技能',
                }, '删除'),
          ]),
          briefFallback.packId === rowPackId && rowPackId !== '' && briefFallback.text !== ''
            ? h('div', { className: 'gz-brief-fallback' },
                h('p', { className: 'gz-hint' }, briefFallback.reason),
                h('textarea', {
                  className: 'gz-input gz-brief-fallback-text',
                  readOnly: true,
                  value: briefFallback.text,
                  'aria-label': '可手动复制的执行简报文本',
                }),
                h('div', { className: 'gz-actions gz-actions-flush' },
                  h('button', {
                    type: 'button',
                    className: 'gz-btn',
                    onClick: function (event) {
                      var box = event && event.currentTarget && typeof event.currentTarget.closest === 'function'
                        ? event.currentTarget.closest('.gz-brief-fallback')
                        : null
                      var area = box !== null && typeof box.querySelector === 'function' ? box.querySelector('textarea') : null
                      if (area !== null) {
                        if (typeof area.focus === 'function') area.focus()
                        if (typeof area.select === 'function') area.select()
                      }
                    },
                  }, '全选'),
                  h('button', {
                    type: 'button',
                    className: 'gz-btn',
                    onClick: function () { setBriefFallback({ packId: '', text: '', reason: '' }) },
                  }, '收起'),
                ),
              )
            : null,
          packView.packId === rowPackId && rowPackId !== '' && packView.error !== ''
            ? h('p', { className: 'gz-pack-brief-error', role: 'alert' }, packView.error)
            : null,
          packView.packId === rowPackId && rowPackId !== '' && packView.text !== ''
            ? renderBriefDetail(packView.text)
            : null,
        )
      }

      /**
       * 第四屏「清单」：派单模式档位 + 清单摘要列表 + 口径注。数据只来自
       * GET state；除档位保存外不做任何写操作。
       */
      function renderPacks() {
        var mode = effectiveDelegateMode
        var modeText = delegateModeText()
        var saveText = delegateSave.message
        var rows = allPacks.loaded && Array.isArray(allPacks.items)
          ? sortedAllPackItems(allPacks.items)
          : sortedPackItems(packItems)
        var normalizedPackQuery = packQuery.trim().toLocaleLowerCase()
        var filteredRows = normalizedPackQuery === '' ? rows : rows.filter(function (pack) {
          var title = typeof pack.title === 'string' ? pack.title : ''
          var id = typeof pack.id === 'string' ? pack.id : ''
          return (title + ' ' + id).toLocaleLowerCase().indexOf(normalizedPackQuery) >= 0
        })
        // B3：服务端 state.packs.total 是截断前的总数；缺失显示「未知」，不按 0。
        var metaText = '未知'
        if (packItems !== null) {
          if (packTotal === null) {
            metaText = '未知'
          } else if (packTotal > rows.length) {
            metaText = '最近 ' + String(rows.length) + ' / 共 ' + String(packTotal) + ' 份'
          } else {
            metaText = String(packTotal) + ' 份'
          }
        }
        var dispatch = dispatchView()
        var showPackResult = result !== null && typeof result === 'object' && (result.kind === 'draft' || result.kind === 'dispatchPack' || result.kind === 'rollback')
        var listBody
        if (packItems === null) {
          listBody = h('div', { className: 'gz-empty' },
            h('span', { className: 'gz-empty-icon' }, icon('info', 20)),
            h('p', {}, h('strong', {}, '清单数据未知。')),
            h('p', {}, '暂未获取到清单摘要；未知不按 0 处理，面板会继续每 3 秒刷新。'),
          )
        } else if (rows.length === 0) {
          listBody = h('div', { className: 'gz-empty' },
            h('span', { className: 'gz-empty-icon' }, icon('box', 20)),
            h('p', {}, h('strong', {}, '还没有装配清单。')),
            h('p', {}, '去工作流页生成装配清单：生成后这里会按创建时间倒序列出最近 10 份，并显示规模与使用次数。'),
          )
        } else if (filteredRows.length === 0) {
          listBody = h('div', { className: 'gz-empty gz-empty-compact' },
            h('span', { className: 'gz-empty-icon' }, icon('search', 20)),
            h('p', {}, h('strong', {}, '没有匹配的装配清单。')),
            h('p', {}, '换一个清单标题或编号关键词试试。'),
            h('button', { type: 'button', className: 'gz-btn', onClick: function () { setPackQuery('') } }, '清除搜索'),
          )
        } else {
          listBody = h('div', { className: 'gz-pack-list' }, filteredRows.map(renderPackRow))
        }
        return h('section', panelProps('packs'),
          h('div', { className: 'gz-section' },
            renderSectionHead('装配清单', metaText, '查看、复用或删除已生成的清单，并统一管理派单模式。'),
            h('div', { className: 'gz-packs-mode' },
              h('span', { className: 'gz-packs-mode-label', id: 'gz-delegate-mode-label' }, '派单模式'),
              h('div', { className: 'gz-seg', role: 'group', 'aria-labelledby': 'gz-delegate-mode-label' },
                DELEGATE_MODES.map(function (item) {
                  var on = mode === item.id
                  return h('button', {
                    key: item.id,
                    type: 'button',
                    className: 'gz-seg-btn',
                    'aria-pressed': on ? 'true' : 'false',
                    disabled: delegateSave.busy,
                    onClick: function () {
                      onDelegateModeChange(item.id)
                    },
                  }, item.label)
                }),
              ),
              h('span', { className: 'gz-packs-save', 'data-tone': delegateSave.tone, role: 'status', 'aria-live': 'polite' },
                saveText !== '' ? saveText : '当前：' + modeText),
            ),
            h('p', { className: 'gz-packs-boundary' }, '边界：只对归置的派单入口生效；原生子代理不受影响。'),
            h('p', { className: 'gz-hint' },
              '关闭：归置的派单入口不强制带清单；强制：草稿与派发必须按清单走（未指定时取最近一份，解析不到会返回可读错误）。关闭不影响清单生成与展示。'),
            packItems !== null && rows.length > 0
              ? h('div', { className: 'gz-packs-toolbar' },
                  h('label', { className: 'gz-search' },
                    icon('search', 14),
                    h('input', {
                      id: 'gz-pack-search',
                      className: 'gz-input',
                      type: 'search',
                      value: packQuery,
                      maxLength: 100,
                      placeholder: '搜索清单标题或编号',
                      onChange: function (event) {
                        var value = event !== null && event !== undefined && event.target !== null && event.target !== undefined ? event.target.value : ''
                        setPackQuery(truncateByCodePoints(value, 100))
                      },
                      'aria-label': '搜索清单标题或编号',
                    }),
                  ),
                  packTotal !== null && packTotal > rows.length
                    ? h('button', {
                        type: 'button',
                        id: 'gz-packs-expand-all',
                        className: 'gz-btn',
                        disabled: allPacks.loading,
                        onClick: onExpandAllPacks,
                      }, allPacks.loading ? '加载全部…' : '展开全部（共 ' + String(packTotal) + ' 份）')
                    : (allPacks.loaded && rows.length > PACK_LIST_LIMIT
                      ? h('button', {
                          type: 'button',
                          id: 'gz-packs-collapse',
                          className: 'gz-btn',
                          onClick: function () { setAllPacks({ loading: false, loaded: false, items: null, total: null, error: '' }) },
                        }, '收起到最近 10 份')
                      : null),
                )
              : null,
            allPacks.error !== ''
              ? h('p', { className: 'gz-packs-save', 'data-tone': 'err', role: 'alert' }, allPacks.error)
              : null,
            deletedUndo !== null && typeof deletedUndo === 'object' && typeof deletedUndo.snapshotId === 'string' && deletedUndo.snapshotId !== ''
              ? h('div', { className: 'gz-banner gz-banner-warn', id: 'gz-pack-undo-banner', role: 'status' },
                  icon('alert', 15),
                  h('div', { className: 'gz-banner-body' },
                    h('strong', {}, '已删除清单 ' + String(deletedUndo.packId || '') + '（已自动建快照）'),
                    h('span', { className: 'gz-banner-text' }, deletedUndo.exportedAbsent === true
                      ? '撤销可恢复清单状态、提案与用量记录（该清单原本没有导出文件）。'
                      : '撤销可恢复清单状态、提案与用量记录；若此前已导出过清单文件，需在工作流页重新「应用」生成。'),
                    h('div', { className: 'gz-actions gz-actions-flush' },
                      h('button', {
                        type: 'button',
                        id: 'gz-pack-undo-delete',
                        className: 'gz-btn gz-btn-primary',
                        disabled: action.busy !== '',
                        onClick: function () { onRollback(deletedUndo.snapshotId) },
                      }, action.busy === '回滚' ? '恢复中…' : '撤销删除（恢复状态）'),
                    ),
                    h('details', { className: 'gz-details' },
                      h('summary', {}, icon('info', 12), h('span', {}, '技术详情（快照编号与导出文件）'), icon('chevron', 12)),
                      h('p', { className: 'gz-hint' }, '快照编号：' + deletedUndo.snapshotId + '；若此前已导出 packs/' + String(deletedUndo.packId || '<id>') + '.json 需重新「应用」生成。'),
                    ),
                  ),
                )
              : null,
            listBody,
            briefCopy.message === '' && briefCopy.error === ''
              ? null
              : h('p', {
                  className: 'gz-packs-save',
                  'data-tone': briefCopy.error !== '' ? 'err' : 'ok',
                  role: 'status',
                  'aria-live': 'polite',
                }, briefCopy.error !== '' ? briefCopy.error : briefCopy.message),
            dispatch !== null && dispatch.kind === 'pack' ? renderDispatchStatus() : null,
            showPackResult ? renderResult() : null,
            h('p', { className: 'gz-packs-note' }, '删除说明：删除前会先创建快照（可恢复状态），只删除清单记录与导出的清单文件，保留已安装技能；已删文件需重新「应用」生成。'),
            h('p', { className: 'gz-packs-note' }, '口径说明：体积只表示导出文件大小，不代表模型上下文消耗；工具实际可见量不变，归置不承诺节省消耗。'),
            h('details', { className: 'gz-details' },
              h('summary', {}, icon('info', 12), h('span', {}, '技术详情（文件路径与字段口径）'), icon('chevron', 12)),
              h('p', { className: 'gz-packs-note' }, '删除先建快照（可回滚状态）：只删清单状态、提案、用量与导出的 packs/<id>.json，保留已安装 SKILL.md；已删的导出 JSON 需重新「应用」生成。'),
              h('p', { className: 'gz-packs-note' }, '体积 = 清单 JSON 的字节数，不是上下文成本。'),
              h('p', { className: 'gz-packs-note' }, '不统计 token 节省：工具可见量不变，归置不承诺节省 token。'),
            ),
          ),
        )
      }

      function renderBody() {
        if (data === null && view.loading) return renderSkeleton()
        if (tab === 'scenarios') return renderScenarios()
        if (tab === 'map') return renderMap()
        if (tab === 'packs') return renderPacks()
        return renderClean()
      }

      return h('div', { className: 'gz-root', 'data-dsh-plugin': 'guizhi' },
        renderHeader(),
        renderTabs(),
        h('div', { className: 'gz-body' }, renderStateWarnings(), renderErrorBanner(), renderBody()),
        renderStatusBar(),
      )
    }
  }

  /**
   * Assemble the cordis descriptor the module loader mounts.
   * @param {*} React
   * @returns {{ name: string, inject: string[], apply: (ctx: *) => void }}
   */
  function createPanelPlugin(React) {
    var Icon = createIcon(React)
    var Page = createPage(React)
    return {
      name: 'guizhi',
      inject: ['slots'],
      /**
       * @param {*} ctx client root context (service: slots)
       * @returns {void}
       */
      apply(ctx) {
        panelContext = ctx
        ensureStyle()
        if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') {
          console.warn('[guizhi] slots service missing; panel not mounted')
          return
        }
        var disposers = []
        try {
          disposers.push(
            ctx.slots.inject(SLOT_PANEL_LIST, function () {
              return ctx.slots.register(
                { name: SLOT_PANEL_LIST, id: PANEL_ID, order: PANEL_ORDER, label: function () { return '归置' } },
                Icon,
              )
            }),
          )
          disposers.push(
            ctx.slots.inject(SLOT_MAIN, function () {
              return ctx.slots.register({ name: SLOT_MAIN, key: PANEL_ID }, Page)
            }),
          )
        } catch (error) {
          console.warn('[guizhi] panel registration failed:', error)
        }
        if (typeof ctx.effect === 'function') {
          ctx.effect(function () {
            return function () {
              for (var index = 0; index < disposers.length; index += 1) {
                try {
                  disposers[index]()
                } catch (error) {
                  console.warn('[guizhi] slot dispose failed:', error)
                }
              }
              disposers.length = 0
            }
          }, 'guizhi: ui mounts')
        }
      },
    }
  }

  if (typeof window !== 'undefined' && window.__ModuleLoader__ && typeof window.__ModuleLoader__.load === 'function') {
    window.__ModuleLoader__.load({
      id: '@fanyingnie/dsh-guizhi',
      factory(require) {
        return createPanelPlugin(require('react'))
      },
    })
  }
})()
