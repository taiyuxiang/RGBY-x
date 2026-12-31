# RGBY-x · 1.4.1

**一条四色边，三套独立的深色桌面主题。** Codex 用薄荷绿，Claude 用陶土橙，DeepSeek Harness（DSH）用蓝色。每个 ZIP 都自带安装与撤销说明。

![三端外观示意：方角输入框的四段红蓝黄绿边线相同，发送键分别为薄荷绿、陶土橙和蓝色。](preview.svg)

| 客户端 | 下载 | 新版入口 | 安装与撤销 |
| --- | --- | --- | --- |
| Codex · Mint `#74AA9C` | [RGBY-Codex.zip](https://github.com/taiyuxiang/RGBY-x/releases/download/v1.4.1/RGBY-Codex.zip) | `RGBY-Codex-Current.js` | [Codex](codex/README.md) |
| Claude · Clay `#D97757` | [RGBY-Claude.zip](https://github.com/taiyuxiang/RGBY-x/releases/download/v1.4.1/RGBY-Claude.zip) | `RGBY-Claude-Current.js` | [Claude Desktop / Code](claude/README.md) |
| DSH · Blue `#4D6BFE` | [RGBY-DSH.zip](https://github.com/taiyuxiang/RGBY-x/releases/download/v1.4.1/RGBY-DSH.zip) | `install.py` 注册样式插件 | [DeepSeek Harness](dsh/README.md) |

[发布说明](https://github.com/taiyuxiang/RGBY-x/releases/tag/v1.4.1) · [SHA-256](https://github.com/taiyuxiang/RGBY-x/releases/download/v1.4.1/SHA256SUMS.txt) · [代码 MIT](LICENSE) · [字体 OFL 1.1](fonts/README.md)

**Download only the ZIP for your client.** For Codex and Claude, use **Current** for the new layout, not the older Standard or Personal preset. DSH uses a CSS-only host plugin. Open fonts are included and loaded offline. No system font installation, cloud key or recording service is required.

## 1.4.1 · 三端内置同一套开源字体

- **Open Sans**（字宽轴 96）用于西文；**思源宋体**用于中文；**JetBrains Mono** 用于代码。正文的连续破折号单独由 **Inter** 绘制，不替换文字。
- 三个 ZIP 都带有完整的离线字体资源和[四份许可](fonts/README.md)。不需要系统安装或外部字体服务，保留原来的界面字号。Codex 和 Claude 的三种桌面预设均包含所需字体，可独立运行。
- 纯 CSS 方式先按文件位置加载解压目录的 `fonts/faces.css`，再加载样式。原生配色文件本身不提供字体。下载时请选择对应客户端 ZIP，不要把仓库源码包当作安装包。

## 三端布局

- **Codex**：新建页和对话页的输入框对齐。发送、排队和引导用薄荷绿，停止和禁用状态分开处理。还包括侧栏轮色、任务进度环、智能体编号、右键菜单和只读上下文用量面板。
- **Claude**：新建页根据可用宽度安排文件夹与模型控件。选中文字后，「引用」排在「在支线对话中提问」之前，左右方向键跟随可见顺序。保留正圆、上下文环、对话导航条和失焦时的窗口按钮亮度。
- **DSH**：沿用同一套输入框、侧栏和滚动条。选中开关、主按钮和发送键用蓝色，停止键维持灰色。使用 DSH 宿主的样式入口，不修改应用安装目录。

## Windows 快速检查

把所需 ZIP 解压到独立目录，开启客户端的深色模式。在解压目录的普通终端中，**只运行对应的一行**。Codex 与 Claude 的启动器需要 Node.js 22+；DSH 安装器需要 Python 3.11+。

```powershell
node windows/desktop.mjs Codex --current --check
node windows/desktop.mjs Claude --current --check
python -B install.py --check
```

`--check` 不启动程序，也不安装主题。检查通过后，保存工作、正常退出相应客户端，去掉 `--check` 再运行。Codex 和 Claude 每次从启动器进入；DSH 只注册一次，之后正常打开。DSH 卸载前不要移动或删除解压目录。

Codex 和 Claude 也可以在客户端支持的主窗口 Snippets 入口运行 `-Current.js`，再运行一次撤销。脚本已经包含 `current.css`；不要叠加样式。只想换原生配色时，Codex 用 `mint.txt`，Claude **Code** 用 `rgby-claude.json`。

### 从旧版升级

先撤销旧片段或正常退出旧启动器打开的窗口。1.4.1 已内置离线字体，解压到新目录后，请改用新片段或新启动器。DSH 在完全退出后从新目录重新注册。新建快捷方式时用 `--current`；原有的 `--theme`（标准版）和 `--personal`（Personal）保留之前的布局，不会悄悄切换。纯 CSS 的 `theme.css`、`compact.css` 仍对应兼容预设。详见 [Windows 快捷方式](windows/SHORTCUTS.md)。

### 本地数据和可选功能

Current 不写入账号名、固定项目或聊天内容。它默认在同一客户端的同源窗口间交换可关联的会话标识摘要与选中状态，设 `syncWindows: false` 可禁用。精简布局会收起部分入口，包括匹配的权限标签；不改变授权。各包 README 说明如何保留这些入口。

Codex、Claude 的[听写与翻译](services/README.md)仍是单独配对的选项；仅启用后使用。Google 听写会发送音频，DeepSeek 云翻译会发送所翻译的文字，可能产生费用。DSH 包只加载外观和字体。三个包都不含账号、密钥、个人头像、会话记录或客户端程序。

## 构建与验证

在仓库根目录执行。构建只读[清单](themes.json)及仓库文件。三份独立 ZIP 及 `SHA256SUMS.txt` 输出到 `dist/`。直接使用构建后的文件，不要运行源码中的片段模板。使用 DSH 时也请从构建后的 ZIP 运行安装器，确保它能找到字体。

```sh
python -B build.py
npm ci --ignore-scripts
npm test
```

要复核下载包，把三份 ZIP 和校验文件放在同一目录，在对应版本的仓库中运行 `python -B tests/check.py <目录>`。测试使用合成页面、临时配置和模拟服务，不接入用户聊天。可选的 Google SDK 类型测试见 `npm run test:google`，需要先安装 `services/requirements-voice.txt`。

RGBY-x 是独立项目。客户端升级可能改变页面结构和可用加载方式。
