# AGENTS.md

## Architecture

- **Hugo** (0.164.0 extended) + theme **LoveIt**, deployed to GitHub Pages by CI.
- Blog posts are **Markdown files** under `content/posts/<dir>/`. They are NOT GitHub Issues.
- No local toolchain is *required*, but a local `hugo` CLI exists for preview/build.

## Where posts live

| Directory | front-matter category | Notes |
|-----------|----------------------|-------|
| `content/posts/yawang/` | 雅望停云 | |
| `content/posts/dushubiji/` | 读书笔记 | |
| `content/posts/banyun/` | 搬运 | |

- **`风雅涵章` was merged into `雅望停云`** (2026-09). Titles now read `[雅望停云] …`; filenames follow `雅望停云- …`. Old category URL `/categories/风雅涵章/` is gone, and the legacy `content/posts/fengya/` dir was merged into `content/posts/yawang/` (no aliases).

## Front matter (YAML)

```yaml
---
title: "[雅望停云] 文章标题"
date: 2026-09-06
draft: false
categories: ["雅望停云"]
tags: ["随笔", "人文思考"]      # real keywords, NOT category mirrors
series: "东湖往事"               # optional
subseries: "年度投资复盘"        # optional; requires series
---
```

- `title` carries the category prefix in brackets, matching the category.
- **类型标签五选一**：`读书笔记` / `搬运` / `人文思考` / `技术思考` / `总结类`，每篇恰好一个；`书籍/语文/理财/随笔` 等普通关键词可共存。搬运免 AI 评级。
- `date`: `YYYY-MM-DD`.
- `draft: true` hides the post.
- `series` / `subseries` 供终端 `cat` 按系列筛选；归档页不再展示系列区。当前系列：`年度记录`(→ 年度总结 / 年度投资复盘), `读书笔记`, `搬运`, `东湖往事`, `别后`.

## Key templates & assets (project overrides)

- `layouts/partials/header.html` — custom desktop/mobile header; holds the **开往/Travellings** link and includes the splash partial.
- `layouts/partials/splash.html` — full-screen welcome overlay (copy inside marked `【文案区】`).
- `layouts/home.html` — homepage (sidebar / Daily Pick / Now / Navigation / Recent) + terminal (`ls`/`cat`/`tags`/`server`, reads `#term-index`).
- `layouts/section/archive.html` — Archive page: **ECharts graph** (injects JSON + loads `bloggraph.js`) + **按半年折叠的时间归档**. Category tree and series area were removed.
- `layouts/section/finance.html` — Finance 持仓面板、账户筛选和金融工作台入口。
- Finance pages: `content/finance/{grid,dca,mortgage,option,fundfee,diewithzero,climb,rule72}.md`，计算器由 `layouts/shortcodes/` 下的对应模板实现（网格使用 `gridstrategy.html`）。
- `static/js/bloggraph.js` — Archive graph logic (modes: 全部/双链/关键词/分类).
- `assets/css/_override.scss` — palette variables (月白 / 天青 / 黛蓝).
- `assets/css/_custom.scss` — components & design tokens (`--ui-*`, `--g-*`); homepage, terminal, graph, curated, splash, header subtitle, Finance.
- `static/footprint.json`, `static/china-cities.json`, `static/lib/chart.umd.min.js`, `static/lib/echarts.min.js` (ECharts 5.5.1), `static/icons/` (4 个导航图标 SVG + 许可说明), `static/js/{terminal,bloggraph,finance}.js`. Archive/Curated 使用本地 ECharts，不走 CDN。

## Dark mode gotcha (important)

- LoveIt toggles `document.body[theme="dark"]`, **not** `html[data-theme="dark"]`.
- In SCSS always write `body[theme="dark"] & { … }` for dark overrides. Using `html[data-theme=…]` silently does nothing.

## Site palette

- 站点界面统一使用黑、白、灰。新增或修改页面时，复用 `assets/css/_custom.scss` 中的 `--ui-*`、`--g-*` 灰阶色值，覆盖背景、文字、边框、按钮、交互状态及图表。浅色和深色主题都遵循灰阶。
- 图表用明度、线型、纹理和文字区分数据与状态。只有作者明确要求时才加入彩色界面元素。

## CI / deployment

- `.github/workflows/hugo.yml` builds with Hugo `0.164.0` (extended), deploys `public/`.
- Triggered by `push` to `main` / `reconstruct_LoveIt`, and `workflow_dispatch`.
- No auto-commit back to the repo; deployment only.

## Git / push responsibility

- **Never push.** Pushing to `origin` is the human author's job; agent must NOT `git push` (avoid remote fetch/pull too).
- Agent may stage/commit locally, then stop. Tell the author to run `git push origin main`.
- Reason: network to `github.com` is unreliable here.

## Build gotchas

- A running `hugo server` holds `.hugo_build.lock` → a plain `hugo` build will hang. Stop the server first (or run builds with a timeout and kill `hugo`).
- Stale `public/` keeps removed pages (e.g. deleted category dirs). Use `hugo --gc --cleanDestinationDir` to get a truthful output.
- PowerShell 5.1 reads `.ps1` as ANSI: don't put Chinese literals in `.ps1` (they corrupt). Pass data via UTF-8 JSON + an ASCII-only script, or use the edit/write tools.
- Do NOT use PowerShell `Add-Content`/`Set-Content` for Chinese content in `.scss`/`.md` — it writes GBK and breaks Hugo's UTF-8 parse. Use the edit/write tools.
- Publishing a draft from `workbench/`: **check the destination path does not already exist first** (once overwrote an existing post).

## Auto-generated / ignored (do not edit)

- `public/` (build output), `.hugo_build.lock`, `resources/`, `static/pics/`, `.opencode/node_modules/` — gitignored.

## Config & content you can edit

- `hugo.toml` — main config (title, menu, `params`, timezone `Asia/Shanghai`, footer).
- `content/` — posts and pages (`about/`, `archive/`, `curated/`, `finance/`, `_index.md`).
- `data/portfolio.yaml` — Finance 各账户持仓记录，更新此文件同步所有账户及合并持仓占比。
- `static/` — static assets (`js/`, `lib/`, `.json`, images).
- `assets/` — stylesheets (`_override.scss`, `_custom.scss`).
- `layouts/` — template overrides listed above.
- `archetypes/` — content templates.

## Scratch / unrelated

- `workbench/` — plans & drafts: `TODO.md`, `Utility.md`, `writing-framework.md`, `写作结构模板.md`, `共同基金常识读书笔记.md`, `金融工程.md`.
- `.opencode/` — opencode config (`agent-additions.md`); project agents/skills currently removed.

## Known inconsistencies

- `archetypes/default.md` uses TOML front matter (`+++`); all posts use YAML (`---`). Edit manually after `hugo new`.
