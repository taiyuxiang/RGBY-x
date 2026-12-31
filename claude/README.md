# RGBY-x 1.4.1 · RGBY-Claude

**Clay · `#D97757`**。桌面样式用于 Claude Desktop，独立 JSON 配色用于 Claude Code。以下文件名以解压后的 `RGBY-Claude.zip` 为准。

## 新版 Current · Windows

从 ZIP 全部解压，打开深色模式，使用 Node.js 22+。先检查，再在正常退出 Claude 后用第二行启动。检查不会打开窗口。启动器只处理自己启动的客户端，不接管任何正在进行的会话。

```powershell
node windows/desktop.mjs Claude --current --check
node windows/desktop.mjs Claude --current
```

如果客户端提供开发者工具，也可以在主聊天窗口的 Sources → Snippets 中新建片段，检查并运行 **RGBY-Claude-Current.js**。不要粘贴到聊天框。再次运行同一片段即可撤销；使用启动器时也可退出后从原入口启动。更新版本或换预设前先撤掉旧版。

脚本内置当前的 current.css 和动态组件，不需要再加载样式表。不要与 Personal 或标准版同时运行。新版样式依赖脚本标记，纯 CSS 请选择下面的兼容方案。

**1.4.1 内置字体**：Current、标准版和 Personal 都可以独立离线运行。西文使用 Open Sans（字宽轴 96），中文使用思源宋体，代码使用 JetBrains Mono，正文破折号使用 Inter。无需安装系统字体，不修改系统、账号或聊天内容。手动加载片段时请使用完整文件；若编辑器限制长片段，可使用上面的 Windows 启动器。仅用静态 CSS 时，先按文件位置加载解压目录的 `fonts/faces.css`，再加载主题。字体的版权与许可见 解压目录的 `fonts/README.md`。

Current 默认在同源窗口间同步侧栏轮色与打开状态，只传可关联的标识摘要和状态，不传标题与消息。需要只在一个窗口内轮色时，在片段顶部设 `syncWindows: false`。
- **输入框与选区**：空间足够时，新建页的工具栏与输入框对齐。选中文字时「引用」排在支线提问前，左右方向键按可见顺序移动，原节点顺序保留。
- **侧栏与导航**：有「更多」时，把「搜索」放到菜单里；`moreSearch: false` 保留原入口。不自动修改固定项。Code 对话有足够空间和消息时显示导航条，悬停预览在当前窗口内读取并显示片段。`messageRail: false` 关闭。
- **权限与语音**：收起匹配的「跳过权限确认」标签和语音通话入口，保留听写。`quietPermissionLabel: false` 保留原权限标签。主题不会切换权限模式或自动开始录音。

## Claude Desktop 兼容预设：标准版 / Personal / 纯 CSS

先切到深色模式。静态样式提供四色输入框、直角面板、柔白正文和偏亮的陶土色链接，保留键盘焦点提示。要同时还原原生圆形和上下文圆环，请用脚本。以下三种方式选一种。

1. **Windows 启动器**：在解压目录用 Node.js 22+ 运行 `node windows/desktop.mjs Claude --personal --check`。这一步只检查注册信息、签名和脚本文件。保存工作并正常退出 Claude 后，运行 `node windows/desktop.mjs Claude --personal`。将 `--personal` 换为 `--theme` 可用标准版。若当前构建不支持启动通道，不要更改安全设置，改用客户端提供的入口。
2. **手动片段**：如果客户端提供开发者工具，在主聊天页的 Sources → Snippets 中新建片段，检查并运行 `RGBY-Claude-Personal.js` 或 `RGBY-Claude.js`。再次运行同一片段即可撤销。刷新或重启后不常驻。不要粘贴到聊天框中。
3. **纯 CSS**：有样式加载器时仅在主聊天页面加载 `theme.css`，可再加载 `compact.css`。静态版按位置着色，只保留可直接识别的圆形，不根据实际尺寸动态判断。移除样式表即可还原。

侧栏中，三点气泡表示正在处理，白点表示已经完成但未读。菜单改用向下箭头，避免和生成状态混淆。鼠标悬停或键盘聚焦时仍能打开菜单。需要你处理的提示和错误标记不变。

片段已包含 CSS。切换或更新前先撤掉原片段，不要同时运行两种预设。需要改选项时编辑所选脚本开头的 `options`，再重新加载。

| 选项 | 标准版 | Personal | 作用 |
| --- | --- | --- | --- |
| `preserveCircles` | 开 | 开 | 测量候选控件的边长和四角半径，保留原生正圆及其绘制层。带圆角的矩形和长条按钮改用直角。 |
| `contextRing` | 开 | 开 | 有可靠的原生百分比时，将上下文条显示为 14 px 圆环。优先使用原生颜色，否则在 75% 和 90% 提示。没有有效数据就显示原组件。 |
| `compact` | 关 | 开 | 收起「与 Claude 语音对话」入口，保留听写和发送。 |
| `syncWindows` | 关 | 开 | 同源窗口在内存中共享最近对话的轮色与打开状态，只交换标识摘要，不传标题或正文。摘要仍可关联。 |
| `quietPermissionLabel` | 关 | 开 | 收起「跳过权限确认」按钮中的文字，悬停、展开或聚焦时再显示。不会改变实际权限。 |

## 可选听写和翻译

按照 `services/README.md` 选择 `--client claude` 和需要的服务。启动本机程序后，另外运行 `RGBY-Claude-Services.js`，或给 Windows 主题启动命令追加 `--services`。配对后还需要勾选具体功能。只使用外观时不用执行这一步。

- **听写**：用麦克风或 Ctrl+Alt+M 开始、停止。默认 14 分钟，配对时可选一小时。使用 Google 云识别。
- **翻译**：只处理本窗口启用后新发送消息所产生、当前可见的英文状态摘要。不翻译整个历史记录。默认需要手动展开；自动展开是独立选项。原文不替换，译文显示在原文下方。
- **离线模式**：只指定 `--offline-dir`，使用你自己有权使用的本地模型。DeepSeek 只在指定 `--deepseek` 且配对启用后参与翻译。云服务使用你自己的账户，可能产生费用。

快捷方式、自定义图标和搜狗分号键的独立设置见 `windows/SHORTCUTS.md`。

## Claude Code

适用于支持自定义主题的版本。请先保留原来的主题名称和同名文件。

1. 将 `rgby-claude.json` 放入用户主目录的 `.claude/themes/`。
2. 在 `~/.claude/settings.json` 顶层设置 `"theme": "custom:rgby-claude"`，保留其他配置及有效 JSON 格式，重新打开 Claude Code。
3. 要还原，恢复原来的主题名称；原先没有这一项时，移除新增的设置。

这个 JSON 不能直接导入 Claude Desktop，也不需要安装 Codex。
