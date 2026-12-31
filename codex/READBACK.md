# Local answer readback · 本机原文对照

这个工具只读取你指定的文件，不扫描目录、查聊天数据库或联网。它不依赖听写和翻译服务。从解压目录运行：

```sh
python -I -B -X utf8 codex/readback.py receipt.json --compare answer.md
python -I -B -X utf8 codex/readback.py receipt.json --compare answer.md --view
```

第一条只报告是否完全相同。第二条在本机用 Tk 显示原文和待核对版本，按 Esc 关闭。不提供 `--compare` 时只检查原件。`--show` 会把正文显示在终端中，请留意终端日志。文件必须可信且由你选择。

- JSON：提供 `exact_reply` 与对应 UTF-8 正文的十六进制 `sha256`。哈希只检查一致性，不能证明来源或研究结论。比对按字节进行，空格、换行或 UTF-8 BOM 不同也会提示差异。
- Word：将 `receipt.json` 替换为带兼容本机校验记录的 `.docx`。仅在原 Windows 账户、安装了 pywin32 且文档绑定和最终答文都通过时读取。普通 Word 文档不适用。
- 返回码：`0` 校验通过且提供的副本相同，`1` 副本不同，`2` 无法核验或所需组件不可用。

The optional viewer reads explicit files only. It makes no claim about the authenticity of a JSON digest or the correctness of the underlying research. No sample documents, transcripts, local keys or personal directories are distributed.
