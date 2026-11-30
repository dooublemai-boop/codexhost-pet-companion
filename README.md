# Pet Companion · 宠物伙伴

独立的 CodexHost v2 扩展。默认 CodexHost 水獭陪伴任务，也可以搜索、预览和下载在线市场的动画宠物。

- **Desktop**：独立、置顶的宠物浮窗；主窗口最小化或切到其他应用后仍显示。悬停展开任务中心，查看运行、待处理、未读通知及会话实际使用的 Agent 图标；支持固定、拖动、大小和位置锁定。
- **Web**：当前可见的 CodexHost 标签页有未读通知时，用所选宠物头像替换 favicon；切到其他标签页、最小化浏览器、确认通知或停用插件后恢复。
- **宠物库**：内置水獭和水獭女仆均可离线使用；接入 [Codex Pets](https://codex-pets.net/)、[Petdex](https://petdex.dev/) 和 [CodexPets.net](https://codexpets.net/gallery)。保留作者、来源和素材包提供的许可证。

![任务中心](docs/screenshots/session-overview.png)

## 1.0.10 独立发布

- 将插件发布到独立公开仓库，并在清单中提供仓库链接，便于扩展市场审核和用户查阅源码。
- 保留水獭与水獭女仆两个离线内置预设，首次启用仍选择原水獭。

## 1.0.9 子会话图标叠放

- 子 Agent 保留原尺寸和左对齐方式，图标横向叠放并控制遮挡程度；悬停或 Tab 聚焦时，当前图标会浮到最前面。
- 保留每个图标各自的任务摘要与打开对应会话操作；无子会话时卡片仍保持紧凑。

## 1.0.8 卡片摘要优化

- 子会话仍在父卡片下方显示；没有派发任务时父卡片保持紧凑。
- 悬停子 Agent 显示当前指向的摘要；键盘 Tab 焦点显示对应摘要，并避免鼠标经过其他图标抢走焦点内容。
- 摘要根据卡片、浮窗宠物和可用空间自动定位；卡片滚动、窗口缩放及展开偏好设置时及时刷新。移除子会话或收起任务区后清理失效摘要。
- 新增子 Agent 悬停／键盘摘要回归检查；1.0.7 女仆任务表演继续保留。

## 1.0.7 女仆任务表演

- 任务失败时先愣一下，再流泪大哭、擦眼泪，约 4 秒后缓过来；任务完成时笑着拍手、小跳庆祝，约 3 秒后恢复。
- 只响应新发生的完成和失败事件；同批失败优先，新失败可以打断庆祝，连续同类结果合并播放。动画结束后根据当前任务和鼠标状态继续维修、挥手或待机。
- 新增两组各 8 帧的动作，沿用女仆形象和服务器；启用减少动态效果时显示静态表情，并在正常时限后恢复。

## 1.0.6 子会话卡片

- 父会话有派发任务时，同一张卡片会自适应增高，并在下方展示全部子会话 Agent 图标；空间不足时自动换行，悬停或键盘聚焦图标可查看摘要。
- 没有子会话时仍是紧凑的单行卡片，不显示空白区域；不再挤压父会话内容、重叠侧栏图标或合并为 `+N` 数量。
- 保持每张会话各自独立的玻璃卡片，无外层容器；点击 Agent 图标仍可打开对应子会话。

## 1.0.5 暗色玻璃卡片

- 会话卡片、状态卡片、Agent 摘要和浮窗偏好采用半透明夜色玻璃材质、柔和边缘高光与深色内缘。
- 保留彼此独立的会话卡片、现有窗口布局与任务交互；香槟金仅用于重要通知与主操作。

## 1.0.4 水獭女仆

- 新增可选的内置 **水獭女仆**，默认水獭仍保留并继续作为首次启动角色。
- 女仆空闲时会眨眼；鼠标悬停宠物本体时挥手；有运行任务时专心维修服务器，悬停不会打断维修，并显示工具火花。
- 女仆使用项目专用 4×3 场景表；管理页可以在两个内置角色之间切换并恢复默认水獭。市场宠物继续使用 Codex 标准图集。

## 1.0.3 界面精简

- 移除宠物旁的快捷按钮栏，让悬浮宠物与任务卡片更简洁。
- 每个会话继续独立显示为悬浮卡片；悬停可查看 Agent 摘要并打开对应会话。

## 1.0.2 交互更新

- 管理页面和浮窗中的大小滑块均可实时预览实际桌面宠物大小，拖动期间不写入设置，释放后保存最终值。取消调整时恢复已保存大小。
- 管理页面的偏好设置直接展开显示，不再需要点击顶部按钮。
- 鼠标离开宠物和任务面板后，未固定的面板会短暂延迟后自动收起；移动到面板、快速移回或使用键盘导航时不会误关。手动固定仍保持展开，Escape 可关闭。

## 安装与兼容

1. 下载 Release 附带的 `pet-companion.zip`。从源码打包见下文；无需在安装后的插件里运行 npm。
2. Desktop：「设置 → 插件 → 导入」，选择 ZIP，启用「宠物伙伴」。
3. Web：「插件 → 插件中心 → 导入」，选择 ZIP 并启用。管理页面位于插件工作区顶部切页栏。
4. 启用后默认选中水獭；进入管理页面调整偏好或安装其他宠物。

**宿主必须包含 [CodexHost #1332](https://github.com/BytePioneer-AI/codex-host/pull/1332) 的公共扩展能力。** 主线已合入这些接口；请核对所用发行版是否包含该变更。此插件独立分发，不需要修改宿主源码，但不能给旧版宿主补装接口。

- 任务摘要使用 `ctx.activity.read()`，会话 Agent 图标使用 `ctx.harnesses.describe(id)`，支持宿主已安装且提供图标的所有会话 Harness，无需固定图标列表。临时失败会重试，找不到素材时显示通用图标。
- 原生浮窗需要 Host 本机安装独立 **CodexHost Desktop Shell**。仅安装官方 Codex Desktop 或远程浏览器访问，不会在浏览器所在电脑创建浮窗。浮窗中的「打开会话」唤起独立 CodexHost Desktop Shell。
- Windows、macOS 和 Linux X11 使用透明区域点击穿透；Linux Wayland 根据宿主能力标志使用紧凑窗口，不启用不支持的点击穿透。Wayland 窗口中的空白处仍会接收点击。
- 关闭管理页面不会停止后端或宠物；停用、卸载、更新插件或完全退出共享 Host 时，原生窗口会关闭。
- 任务中心显示宿主观察到的最多 32 个近期会话，不枚举全部历史。「确认通知」只确认已经展示的通知版本，不代替授权或回答问题。

共享设置和下载素材保存在 `$CODEXHOST_DATA_DIR/host-extension-data/pet-companion/`。从原版本更新时保留扩展 ID、设置和宠物库。插件只读取有界任务摘要，不读取或向市场发送会话正文；访问市场需要联网，已安装宠物和默认水獭可离线使用。

## 本地开发与打包

使用 Node.js 22.19+（22 系列）或 24。根目录 `manifest.json` 是实际安装清单，`backend/`、`page/`、`window/`、`web/`、`shared/`、`assets/` 和 `vendor/` 是运行文件。

```sh
npm ci --ignore-scripts
npm test
npm run package
```

输出为 `dist/pet-companion.zip` 和 `.sha256` 校验文件；`manifest.json` 位于 ZIP 根。打包使用明确的运行文件清单，不包含 `node_modules`、测试、开发脚本或本地数据。PNG/WebP 解码器及 WASM 已随源码和 ZIP 附带。

只在更换已锁定的解码器依赖后运行 `npm run build:codecs`。图像解码校验在后端落盘前进行，安装坏图不会改变已选宠物。市场宠物支持 1536×1872 和 1536×2288 两种标准图集尺寸；内置女仆使用专用的 1536×2912 场景表。下载仅解析受限的图像资源包，不运行市场包中的脚本。

女仆新动作使用项目已配置的灵法库生图流程生成。此前已在 Windows 隔离 Chromium 中检查多行 Agent 卡片与摘要悬停；新动作的素材检查和自动化播放测试不等于桌面宿主实机验收。新动画在浏览器中的实际渲染、原生窗口拖动、系统点击穿透及 macOS/Linux 实机效果仍需平台验收。详见 [验收记录](docs/validation.md)。

## 发布与市场收录

将这个独立目录发布到自己的公开 GitHub 仓库，保持根级 `manifest.json`。核对 `author` 并在远程仓库确定后补上清单的 `repository` URL。每次包字节变化都递增插件版本；建立稳定 Release，上传 `pet-companion.zip`、校验文件、`assets/icon.png` 和清单引用的四张截图。安装包不包含下载来的第三方宠物。

用户可以先通过 ZIP 或仓库 URL 导入。希望列入 CodexHost 官方扩展市场时，按 [扩展索引仓库](https://github.com/BytePioneer-AI/codexhost-extensions-registry) 的投稿表单提交公开仓库 URL，等待来源审核。发布仓库或导入插件不会自动上架。完整交付步骤见 [发布检查表](docs/publishing.md)。

## English

Pet Companion is a standalone `manifestVersion: 2` CodexHost extension. It includes two offline built-in companions (the default CodexHost otter and an optional otter maid), a persistent Desktop floating window, a theme-aware task center with each session's actual Agent icon, three public pet catalogs, and notification avatars for the visible CodexHost Web tab.

Version 1.0.10 publishes the standalone extension source and adds its public repository URL to the manifest. Version 1.0.9 keeps child Agent icons at their original size and left-aligns them in a single overlapping row. Each icon still shows its own summary on hover or keyboard focus and opens its child session when activated. Version 1.0.8 improves child-session Agent summary hover, keyboard focus and viewport placement while preserving compact parent cards and the optional maid's reactions introduced in 1.0.7. Version 1.0.7 adds generated crying and celebration reactions for failed and completed tasks to the optional maid. Version 1.0.6 grows parent task cards only when dispatched Agent sessions are present, showing every child icon in a wrapping row below the parent; cards without children remain compact. Version 1.0.5 restyles the separate session cards, status card, Agent summary and window preferences as translucent dark-glass surfaces with directional highlights and restrained champagne accents. Version 1.0.4 adds the optional otter maid, while 1.0.3 removes the shortcut bar beside the floating pet.

Use a Host build containing [#1332](https://github.com/BytePioneer-AI/codex-host/pull/1332). Import the release ZIP in **Desktop → Settings → Plugins → Import** or **Web → Plugins → Plugin Center → Import**, then enable it. Open the shared page from the Web plugin workspace's top page switcher. Native windows appear on the Host computer and require the independent CodexHost Desktop Shell. Minimizing the main window keeps the pet alive; disabling the extension or shutting down the shared Host closes it. Wayland uses a compact window without transparent-area click-through.

Run `npm ci --ignore-scripts`, `npm test`, and `npm run package` to build from source. Runtime codecs and their licenses are bundled; users do not install Node packages inside the extension. Releases must include the ZIP, checksum, icon and declared screenshots. Submit the public repository URL to the extension registry separately for listing. See [third-party notices](THIRD-PARTY-NOTICES.md) for upstream artwork and codec sources.
