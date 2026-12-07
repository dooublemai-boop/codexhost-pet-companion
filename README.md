# Pet Companion · 宠物伙伴

## 1.0.16 · 双端线程树同步、浮窗实时推送与官方 Desktop 直达跳转

![水獭女仆与三阶黑曜石任务浮窗](docs/screenshots/session-overview.png)

独立 CodexHost v2 扩展，内置两位离线角色：**水獭女仆**（空闲眨眼、悬停挥手、运行任务时维修服务器并带火花、失败大哭、完成庆祝）与 **3D 科技屏 CodexHost 水獭**（全姿势手持半透明青色科技屏、9 帧工作循环、自然眨眼与摆尾），可随时切换。

- **三阶黑曜石卡片舞台**：采用四分区防冲突布局（`120–260px` 宠物尺寸与 `360×420` 紧凑窗均零重叠）。自动提炼 1 张舒展的焦点主卡，其余运行中任务收窄压薄为次级轻卡，已结束的未读父会话默认收纳至底部静谧微胶囊，日常画面留白通透、免滚动；长列表彻底隐藏原生滚动条并启用动态边缘羽化。
- **父卡内联子会话树**：委派出的子会话不再单独占满大卡。父卡底部以微缩协作者轨汇总子会话图标与关键状态，点击即可在父卡内部平滑推开带竖向引导线的 `26px` 树形细目抽屉，直达任意子会话。
- **恒定高度折耳完成喜报**：宠物正下方专属喜报槽展示真实 Agent 图标、翠绿微标与悬停自动暂停的顶部倒计时光条；最多 3 张干净折耳叠放（杜绝后层残字重影），支持点击页码或滚轮切换，并可在浮窗偏好中开关。
- **轻量化状态微胶囊 & 统一轻弹动效**：宠物头顶显示被动中文单行状态微胶囊（列表展开时柔和压暗）；列表支持错峰涟漪展开、跨缝宽限与反向回吸收起，完成通知触发左列对应卡片微光呼应。
- **CodexHost 0.34+ 双端原生同步 & 实时推送**：同时打通官方 Desktop（`watchTree`、`watchUnread`、`navigate.openThread`）与 Web / 独立 Desktop Shell（`watchTree`、`session.onChange`），支持子会话按 `delegations.createdAtMs` 委派顺序稳定展示、主窗口切入会话自动消已读、官方 Desktop 从浮窗直达目标会话，以及浮窗 SSE 实时状态推送。
- **Web 通知 & 宠物库**：Web 收到未读通知时替换当前可见标签页图标；支持浏览 [Codex Pets](https://codex-pets.net/)、[Petdex](https://petdex.dev/) 和 [CodexPets.net](https://codexpets.net/gallery)，下载保留作者与许可证信息。

## 当前界面

![3D 水獭与父卡内联子会话树展开](docs/screenshots/session-overview-dark.png)

![新版黑曜石浮窗偏好设置](docs/screenshots/window-preferences.png)

![宠物管理与在线市场页面](docs/screenshots/market.jpg)

## 安装与兼容

1. 从 [GitHub Releases](https://github.com/dooublemai-boop/codexhost-pet-companion/releases/latest) 下载 `pet-companion.zip`（或本地执行 `npm run package`）。
2. Desktop：「设置 → 插件 → 导入」；Web：「插件 → 插件中心 → 导入」。选择 ZIP 并启用。
3. 更新安装保持稳定 ID `pet-companion`，保留你原有的宠物选择、尺寸与偏好设置。

需要包含 [CodexHost #1332](https://github.com/BytePioneer-AI/codex-host/pull/1332) 扩展 API 的 Host；桌面置顶浮窗需安装 CodexHost Desktop Shell；Desktop 线程树父子归组与原生未读同步需要 **CodexHost 0.34+**。Wayland 使用不启用透明区域点击穿透的紧凑窗口。

任务数据仅从 Host 与 Desktop 扩展接口读取有界摘要，不读取或发送会话正文；市场浏览和下载需要联网，内置宠物可离线使用。详见[许可与素材说明](THIRD-PARTY-NOTICES.md)和[验收记录](docs/validation.md)。

## 本地开发与打包

使用 Node.js 22.19+（22 系列）或 24。根目录 `manifest.json` 是实际安装清单；主要代码位于 `backend/`、`desktop/`、`page/`、`window/`、`web/`、`shared/` 和 `assets/`。

```sh
npm ci --ignore-scripts
npm test
npm run package
```

输出为 `dist/pet-companion.zip` 和 `.sha256` 校验文件。安装包根目录包含 `manifest.json`，明确列出运行资源，不包含 `node_modules`、测试、开发脚本或本地数据。

## 发布与市场收录

本插件独立发布在 [GitHub 仓库](https://github.com/dooublemai-boop/codexhost-pet-companion)。用户可从 [GitHub Releases](https://github.com/dooublemai-boop/codexhost-pet-companion/releases/latest) 下载 ZIP，或使用仓库 URL 导入。

## English

Pet Companion **1.0.16** is a standalone `manifestVersion: 2` CodexHost extension featuring the expressive **Otter Maid** and the **3D cyan-screen CodexHost Otter** as offline built-in companions.

![Otter Maid with the tiered obsidian floating task stage](docs/screenshots/session-overview.png)

- **Three-tier obsidian floating window**: Strict four-zone non-overlapping layout across `120–260px` pet sizes and `360×420` compact windows. Promotes the top active parent session into a spacious Hero card, streamlines secondary running tasks into slimmer rows, and folds completed unread items into a quiet bottom summary capsule—keeping everyday views airy and scroll-free, with hidden native scrollbars and dynamic edge fades when overflow occurs.
- **Inline sub-agent tree drawer**: Dispatched child sessions stay inside their parent card via a compact collaborator micro-rail and an inline `26px` hairline-guided tree drawer instead of taking up full-size cards.
- **Folded completion dock & unified spring motion**: Constant-height completion dock below the pet with real Agent icons, hover-pausing countdown bar, clean folded bottom edges for up to 3 cards, and click/wheel cycling; paired with staggered ripple expand/collapse and a single-line passive status capsule above the pet.
- **CodexHost 0.34+ Desktop & Web sync + live SSE push**: Bridges both Desktop (`watchTree`, `watchUnread`, `navigate.openThread`) and Web / standalone Desktop Shell (`watchTree`, `session.onChange`) for stable delegation-ordered sub-agent trees, automatic read clearing when viewing sessions, direct Desktop thread navigation from the floating window, and immediate SSE state updates.
- **Web notifications & pet markets**: Updates the visible CodexHost Web tab favicon on unread notifications, and browses Codex Pets, Petdex, and CodexPets.net with retained author and license metadata.

Import `pet-companion.zip` in **Desktop → Settings → Plugins → Import** or **Web → Plugins → Plugin Center → Import**. Requires a Host with [#1332](https://github.com/BytePioneer-AI/codex-host/pull/1332) extension services (and CodexHost 0.34+ for Desktop thread-tree and native unread sync). See [third-party notices](THIRD-PARTY-NOTICES.md) and [validation notes](docs/validation.md).
