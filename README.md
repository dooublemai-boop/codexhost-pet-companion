# Pet Companion · 宠物伙伴

## 1.0.13 · 桌面状态气泡与完成通知

![水獭女仆与最新任务玻璃卡片](docs/screenshots/session-overview.png)

独立 CodexHost v2 扩展，主展示角色是**水獭女仆**：空闲时眨眼、悬停时挥手，任务运行时维修服务器；遇到失败会大哭，任务完成后开心庆祝。内置 CodexHost 水獭手持半透明青色科技屏，工作时连续点按、眨眼和轻摆尾巴，空闲时也会自然眨眼，可随时切换。

- **桌面浮窗**：置顶陪伴；悬停展开独立玻璃任务卡片，显示运行状态、待处理请求、未读通知及真实 Agent 图标。父会话卡片内叠放子 Agent 图标；悬停或键盘聚焦显示任务摘要，点击可打开对应会话。
- **完成弹窗**：任务完成时在宠物下方弹出轻巧卡片，多个通知像实体卡片一样错位叠放；点击可打开会话，也可手动关闭。可在浮窗偏好中关闭此效果。
- **状态气泡**：宠物上方显示中文状态气泡；任务运行时显示“正在努力”、实时运行数量和柔和呼吸灯。气泡不响应点击，也不会阻止悬停宠物展开任务面板。
- **聚焦任务**：只显示活跃的父会话，以及仍有未读通知的已结束父会话。已读的完成任务会收起；打开父会话只标记父会话已读，子 Agent 的通知独立保留。
- **Web 通知**：当前可见的 CodexHost 标签页收到未读通知时，用当前选择的宠物头像替换网站图标；切走页面、确认通知或停用插件后恢复。
- **宠物库**：女仆和原版水獭都能离线使用；也可浏览 [Codex Pets](https://codex-pets.net/)、[Petdex](https://petdex.dev/) 和 [CodexPets.net](https://codexpets.net/gallery)，下载时保留作者、来源和素材许可证。

## 当前界面

![任务卡片与子 Agent 摘要](docs/screenshots/session-overview-dark.png)

![女仆偏好设置](docs/screenshots/window-preferences.png)

## 安装与兼容

1. 从本地构建取得 `dist/pet-companion.zip`。
2. Desktop：「设置 → 插件 → 导入」；Web：「插件 → 插件中心 → 导入」。选择 ZIP 并启用。
3. 插件包内提供女仆与原版水獭两个内置预设；可在插件管理页切换宠物。

需要包含 [CodexHost #1332](https://github.com/BytePioneer-AI/codex-host/pull/1332) 扩展 API 的 Host。桌面系统浮窗还需要本机安装独立 CodexHost Desktop Shell。Wayland 使用不启用透明区域点击穿透的紧凑窗口。

会话卡片使用 Host 提供的会话标题；若 Host 返回空标题，卡片仍会显示“未命名会话”，需要更新 Host 的标题摘要逻辑后恢复。单独更新此插件无法补回 Host 未提供的标题。

任务数据仅从 Host 读取有界摘要，不读取或发送会话正文；市场浏览和下载需要联网，内置宠物可离线使用。详见[许可与素材说明](THIRD-PARTY-NOTICES.md)和[验收记录](docs/validation.md)。

## 本地开发与打包

使用 Node.js 22.19+（22 系列）或 24。根目录 `manifest.json` 是实际安装清单；主要代码位于 `backend/`、`page/`、`window/`、`web/`、`shared/` 和 `assets/`。

```sh
npm ci --ignore-scripts
npm test
npm run package
```

输出为 `dist/pet-companion.zip` 和 `.sha256` 校验文件。安装包根目录包含 `manifest.json`，明确列出运行资源，不包含 `node_modules`、测试、开发脚本或本地数据。

## 发布与市场收录

本插件独立发布在 [GitHub 仓库](https://github.com/dooublemai-boop/codexhost-pet-companion)。用户可从 [GitHub Releases](https://github.com/dooublemai-boop/codexhost-pet-companion/releases/latest) 下载 ZIP，或使用仓库 URL 导入。官方扩展索引投稿正在等待维护者审核；提交不代表已正式收录。

## English

Pet Companion 1.0.13 is a standalone `manifestVersion: 2` CodexHost extension featuring the expressive Otter Maid and the CodexHost Otter as built-in companions. The maid blinks at rest, waves on hover, repairs the server during work, cries when a task fails, and celebrates completed tasks. The otter holds a translucent cyan display in every pose, taps it continuously during work, blinks naturally and gently sways its tail.

The Desktop window shows a passive Chinese status bubble above the pet. While tasks run it displays 正在努力, the live running count and a softly pulsing light. Completion cards pop up in a compact stack below the pet with a clear gap.

![Otter Maid with the latest glass task cards](docs/screenshots/session-overview.png)

The persistent Desktop floating window filters session cards to active parent Threads and completed parent Threads with unread notifications. Its passive Chinese status bubble sits above the pet, showing 正在努力, the live running count and a softly pulsing light while tasks run. Completion cards open in a compact stack below the pet with a clear gap. Each card shows the completed task and Agent, and can open or dismiss that notification. Window preferences include a switch for this effect. Opening a parent acknowledges only its own notifications; child-Agent notifications remain independently unread. Cards show actual per-session Agent icons and task summaries. The visible CodexHost Web tab can use the selected pet avatar for unread notifications. Browse Codex Pets, Petdex, and CodexPets.net for optional market pets.

Import the ZIP in **Desktop → Settings → Plugins → Import** or **Web → Plugins → Plugin Center → Import**. Use a Host build containing [#1332](https://github.com/BytePioneer-AI/codex-host/pull/1332); native windows also require the independent CodexHost Desktop Shell. Desktop and Web shared Host API does not expose the main-window unread state, so a session marked read elsewhere may still appear until it is opened from the companion. See [third-party notices](THIRD-PARTY-NOTICES.md) for artwork and codec sources.

Session titles come from the Host activity summary. If the Host supplies an empty title, the companion still shows “Untitled session”; restoring its preview fallback requires a Host update in addition to this plugin update.
