# Optional voice and translation · 可选听写与翻译

The ordinary and Personal themes run without this companion. The services script is separate. It does nothing until you pair it and explicitly enable a feature. Use it only with a trusted desktop client that supports scripts and local connections. Keep the terminal visible. No browser extension, public server, firewall exception, elevated privileges or account import is needed.

## 1. Start a bridge / 启动本机服务

In a terminal at the root of an extracted ZIP (Python 3.11+), create a dedicated environment. On Windows:

    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r services/requirements-voice.txt
    .\.venv\Scripts\python.exe -I -B -X utf8 services/bridge.py --client codex --voice

For Claude, replace codex with claude. For translation alone, skip the Google package and use:

    .\.venv\Scripts\python.exe -I -B -X utf8 services/bridge.py --client claude --deepseek

Combine --voice and --deepseek for both features in Claude. On macOS/Linux use .venv/bin/python. One terminal pairs to **one client window**. For another window, run a second instance. You can stop at any time with Ctrl+C.

Only enter provider keys in the terminal's hidden prompts. For non-interactive launches the companion also accepts RGBY_GOOGLE_API_KEY and RGBY_DEEPSEEK_API_KEY from the launching environment. Do not put these in a snippet, screenshot, shortcut, Git commit or chat. The bridge never consults your existing apps' credential stores.

密钥只填进你自己终端的隐藏输入提示。不要在客户端、聊天框、脚本源码或 issue 中填写。听写和云翻译各自使用你的服务账号，可能产生费用。只想换外观，不需要安装服务或申请密钥。

## 2. Pair and choose / 配对并选功能

Run the **Services.js** snippet for the current app in addition to the appearance snippet, or use the optional Windows launcher's --services flag. Enter the single-use port:code shown by your terminal into the RGBY pairing panel. This expires after five minutes and is not an API key. Pairing identifies the available services. Check the features you actually want, then choose Enable. The small RGBY control disconnects them. Finish recording before disconnecting. Running the same services snippet again also removes it.

把终端里的临时配对码填进 RGBY 面板，点配对，再勾选需要的功能并点启用。只在可信窗口中使用，不要把配对码发给别人。应用不支持本机连接或不允许麦克风时，保留正常主题；不要关闭安全设置、改网络策略或把本机服务暴露到公网。

## 3. Use / 使用

- **Codex:** click Dictate or press Ctrl+Shift+D. F1 can be used in the composer when enabled. Hold Alt while clicking to leave the client's original action alone. Use the recording controls to stop or cancel. A first Enter while recording stops dictation instead of sending; the result is a draft. Previews are replaced as recognition improves. The app may offer a local recovery button when an editor is replaced. There is no audio archive.
- **Claude:** click a recognized dictation button or use Ctrl+Alt+M. The session limit is 14 minutes by default; select the one-hour option if desired. The Codex limit is one hour. Hiding the page requests a stop. Native call buttons and dictation are different features.
- **Translation (Claude):** only newly rendered English status summaries after a send in this window are eligible. No historical import. By default you expand the summary yourself. Select the separate expand option to open new visible status panels automatically. Code, link targets and form fields are excluded. Click a failed translation to retry. Detection depends on client markup; an unrecognized layout will not be translated.

## Data flow / 数据流向

Google mode sends microphone audio to Gemini Transcribe Live, including silence while recording. Optional Codex hints check local draft and nearby conversation text against a fixed vocabulary; only matched technology names can accompany the audio. Hints are off until selected. The bridge does not write drafts, transcripts, keys or audio to a file. This does not control the connected client, OS, or provider retention. Recovery is session-local, not a durable backup.

DeepSeek mode sends eligible **visible English status text** to DeepSeek for Chinese translation, not full chats. Filters reject common identifiers, credentials, paths and sensitive terms. They cannot determine whether an arbitrary paragraph is private. Do not enable cloud features for confidential work. Use the local-only option when necessary.

听写期间环境音也可能被送到 Google。技术名词提示默认关闭，开启后只允许固定词表里的名字。云翻译只处理启用后新回复中符合条件的可见状态摘要；过滤不是保密保证。敏感环境请禁用云翻译和云听写。停止、断线或关闭应用后，未写入草稿的内容不保证可恢复。

## Offline translation

Use --client claude --offline-dir followed by an absolute path to your own trusted, licensed local model directory. Install services/requirements-offline.txt in the same environment first. This is a compatibility adapter, not a model downloader. It expects a matching English-to-Chinese Marian ONNX export with an 8-head, 64-dimensional cache and the >>cmn_Hans<< target token. Files: encoder_model_quantized.onnx, decoder_model_merged_quantized.onnx, source.spm, target.spm and vocab.json. Never run untrusted model files.

Omit --deepseek for offline-only translation. With both enabled, rejected or temporarily unavailable cloud requests can fall back locally. The worker does not call a second cloud provider.

## Protocol limits

The companion binds a random port on IPv4 loopback. A short-lived pairing code can be exchanged once for an in-memory, origin-bound session. Requests are bounded and don't accept URLs, files or shell commands. Closing the terminal ends the companion. An unpaired bridge stops after five minutes; a paired bridge expires after two hours of inactivity or twelve hours from startup. Re-pair before a long session. A trusted client page, its extensions, and other software on the device remain part of the trust boundary.
