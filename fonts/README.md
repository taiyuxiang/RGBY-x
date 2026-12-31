# RGBY-x · Offline fonts / 离线字体

The RGBY-x application code is MIT-licensed. **The fonts are not distributed under MIT.** Each font retains its copyright and its SIL Open Font License 1.1. Keep the four notices below with the font files when redistributing them.

| 用途 | 来源与版本 | 随包文件 | 许可 |
| --- | --- | --- | --- |
| 西文界面和正文 | [Open Sans](https://github.com/googlefonts/opensans) 3.003 | `RGBYUI.woff2`、`RGBYUI-Italic.woff2` | [OFL · Open Sans](OFL-OpenSans.txt) |
| 简体中文及中文标点 | [Source Han Serif](https://github.com/adobe-fonts/source-han-serif) 2.003 | `SourceHanSerifCN-VF.woff2` | [OFL · Adobe](OFL-SourceHanSerif.txt) |
| 代码 | [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono) 2.211 | `RGBYMono.woff2`、`RGBYMono-Italic.woff2` | [OFL · JetBrains](OFL-JetBrainsMono.txt) |
| 正文破折号 | [Inter](https://github.com/rsms/inter) 4.001 | `RGBYDash.woff2` | [OFL · Inter](OFL-Inter.txt) |

**改动说明。** Open Sans 的宽度轴固定在 96，保留 300–800 字重和独立斜体。JetBrains Mono 保留 100–800 字重和独立斜体。两者均转换为 WOFF2，使用新的家族名。Codex 的智能体编号使用 JetBrains Mono Bold 的数字轮廓。Inter 固定光学字号为 14，保留 100–900 字重，仅取 U+2014，改名为 RGBY Dash。这样连续的两个破折号可以相接，不改正文字符、短横线、范围线或减号。代码保持等宽。中文使用 Adobe 原样发布的简体中文区域版可变字体，未修改字体文件。

**无需系统安装。** Windows 启动器和桌面主题片段在当前页面内注册字体，撤销主题时移除；DSH 的宿主插件将文件读入页面样式。字体不发起网络请求。若用静态 CSS 加载器，请先从解压目录加载 `fonts/faces.css`，保持该文件与 WOFF2 文件的相对位置，再加载主题样式。仅复制 CSS 文本且不保留文件位置的工具无法解析相对路径，建议使用自带字体的桌面片段。原生配色文件只设置客户端支持的颜色或字体名称，不嵌入字体。

**Reproducibility.** In the source repository, `fonts/sources.json` pins the original files and checksums. The prepared webfonts and `fonts/faces.json` are checked in, so normal package builds run offline. To regenerate the font assets, store those original files under the names in the source manifest and run `python tools/prepare_fonts.py DIR` with fonttools 4.69.1 and Brotli 1.2.1. The release script verifies the WOFF2 hashes and attaches each license to every archive.
