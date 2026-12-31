# RGBY-DSH · 1.4.1

**DeepSeek Harness 桌面版 · Blue `#4D6BFE`**。独立的深色主题。输入框使用红、蓝、黄、绿四色细边，侧栏会话行轮换颜色。发送键、选中的开关和主要操作使用蓝色；停止键仍是灰底圆形。与 Codex、Claude 版共用字体回退、直角面板和灰阶滚动条。

## 安装（Windows）

1. 先启动过一次 DeepSeek Harness，选择深色模式。保存工作并完全退出，包括托盘。应用运行时可能自行回写配置。
2. 把 **整个** `RGBY-DSH.zip` 解压到一个要长期保留的目录，不要在压缩包内运行。在该目录打开普通 PowerShell，使用 Python 3.11+：

   ```powershell
   python -B install.py --check
   python -B install.py
   ```

3. 重新启动 DSH。深色聊天页应有四色输入框和蓝色发送键。若启动时要求确认本地插件，先核对它指向刚解压的 `index.mjs`。修改 `theme.css` 后完全退出并重开 DSH。

`--check` 只检查本地文件、字体校验值和配置格式，不启动客户端。无参数运行时，安装器在 `~/.dsh/profiles/desktop/cordis.patch.yml` 注册一条标记为 `RGBY-DSH` 的 `insert`。插件只通过 `webserver/index-inject` 提供相邻的 CSS，不改程序安装目录、不注册网络接口，也不添加录音、会话删除或快捷键服务。

## 布局与恢复

- 这套紧凑布局收起输入框中的权限选择和下方统计条；它不修改权限。仍可在设置中查看会话默认权限。需要保留入口时，可移除 `theme.css` 内标注 `permission:` 的规则；要显示下方统计条，移除包含 `[data-composer-card] + [data-composer-dock]` 的规则。
- 本包的字体文件夹必须保留：Open Sans 字宽轴 96、思源宋体、JetBrains Mono；正文破折号使用 Inter。插件在本地加载，不需要系统安装。四份许可和来源见解压目录的 fonts/README.md。
- **更新或移动**：完全退出 DSH 后在新目录再运行 `python -B install.py`。同一标记块会更新，不会重复添加。检测到旧版独立 K75 插件或人工改过的标记时，安装器停止，不会替换已有插件。
- **卸载**：完全退出 DSH，在解压目录运行 `python -B install.py --undo`，再重开。仅移除本插件的标记块。确认卸载后才删除解压目录。如果原文件已不在，可再解压本版后执行同一命令。
- 如果你的桌面配置位置不同，可为上述命令追加 `--profile "包含 cordis.patch.yml 的目录"`。只支持 DSH 的块式 YAML 列表或空列表。不要把整份用户配置上传到问题报告。

本版针对 DeepSeek Harness 桌面版 0.4.0-rc.2 的宿主事件及页面标记。客户端更新后，若控件类名或插件加载机制改变，部分样式可能不再生效。
