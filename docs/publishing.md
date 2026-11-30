# 发布检查表

当前目录是可以独立发布的插件项目。远程仓库创建、Release 发布、市场投稿和旧 PR 回复分别是独立的对外操作。

1. 确认所用 CodexHost 构建包含 #1332。检查插件页、默认水獭、独立浮窗、悬停会话、会话 Agent 图标、通知确认和 Web favicon。不要用旧版宿主的缺失能力判断插件安装是否成功。
2. 运行 `npm ci --ignore-scripts`、`npm test` 和 `npm run package`。保留 `dist/pet-companion.zip.sha256`。根目录清单与 `package.json` 版本应一致。
3. 在自己的 GitHub 账号建立公开仓库，建议名称 `codexhost-pet-companion`。上传源文件和已生成的 `vendor/`，排除 `.work/`、`node_modules/`、本地数据和下载的第三方宠物。将确定的仓库 URL 写入 `manifest.json.repository`，核对作者字段，再重新打包。
4. 建立与版本匹配的稳定 Release。上传 `pet-companion.zip`、`.sha256`、`assets/icon.png`，以及 `manifest.json.screenshots` 对应的四张图片，单独资产名称使用图片文件名。Release 说明给出 Desktop/Web 导入步骤、兼容要求和平台限制。
5. 向 `BytePioneer-AI/codexhost-extensions-registry` 的扩展投稿 Issue Form 提交公开仓库主页 URL。维护者审核来源后登记为社区扩展；不要将自己标成官方来源，也不需要手工修改生成的市场索引。
6. 独立仓库和安装包可访问后，完善本地回复草稿中的实际交付信息，回复原 PR #1312。说明宿主能力已由 #1332 接纳、宠物改为独立分发及已处理的插件问题，再按维护者建议关闭原 PR。关闭不影响 #1332 已合入的代码。

后续发布只需更新此插件项目。新版本递增清单版本并重新生成 ZIP；保持 `id: pet-companion`，宿主更新插件时会保留其私有设置与素材目录。
