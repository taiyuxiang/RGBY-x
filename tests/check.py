"""Offline checks against all three client archives. No account or running desktop client."""

import ast
from base64 import b64decode
import json
import re
import shutil
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
DIST = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else ROOT / "dist"
manifest = json.loads((ROOT / "themes.json").read_text(encoding="utf8"))
version = manifest["version"]
assert version == json.loads((ROOT / "package.json").read_text(encoding="utf8"))["version"]
lock = json.loads((ROOT / "package-lock.json").read_text(encoding="utf8"))
assert version == lock["version"] == lock["packages"][""]["version"]
lines = (DIST / "SHA256SUMS.txt").read_text(encoding="ascii").splitlines()
sums = dict(line.split("  ")[::-1] for line in lines)
assert len(lines) == 3 and set(sums) == {v["id"] + ".zip" for v in manifest["variants"]}
blocked = re.compile(
    r"[a-zA-Z]:[\\/]Users[\\/]|file:///|sk-[a-zA-Z0-9_-]{16,}|AIza[\w-]{30,}|"
    r"gh[pousr]_[A-Za-z0-9_]{24,}|github_pat_[A-Za-z0-9_]{18,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|"
    r"\b(?:cookieStore|localStorage|sessionStorage|XMLHttpRequest|WebSocket)\b\s*[.(]|document\.cookie",
    re.I,
)
template = re.compile(
    r"__(?:THEME_CSS|OFFLINE_FONTS|CURRENT_CSS|COMPACT_CSS|COMPONENTS|APP|CLIENT|NAME|VERSION|OPTIONS|SETUP|VOICE|TRANSLATION)__"
)
faces = json.loads((ROOT / "fonts/faces.json").read_text(encoding="utf8"))
assert len(faces) == 6
binary = {"fonts/" + face["file"]: face["sha256"] for face in faces}
assert len(binary) == 6
font_files = {"fonts/faces.json", "fonts/faces.css", "fonts/README.md"} | set(binary) | {
    "fonts/OFL-" + family + ".txt" for family in ("Inter", "OpenSans", "SourceHanSerif", "JetBrainsMono")
}


def check_fonts(archive):
    for name in font_files:
        raw = archive.read(name)
        if name in binary:
            assert raw[:4] == b"wOF2" and sha256(raw).hexdigest() == binary[name]
            assert raw == (ROOT / name).read_bytes()
        elif name == "fonts/faces.css":
            css = raw.decode("utf8")
            assert css.count("@font-face") == len(faces) and "@import" not in css and "://" not in css
            assert css.count("url(") == len(faces)
            assert all('url("' + face["file"] + '")' in css for face in faces)
        else:
            assert (ROOT / name).read_text(encoding="utf8").rstrip() == raw.decode("utf8").rstrip()
            if name.endswith(".txt"):
                assert b"SIL OPEN FONT LICENSE" in raw.upper()


def check_payload(text):
    # Check the actual binary bytes first. Scan executable text separately from base64.
    start = text.index("const fonts = [[") + len("const fonts = ")
    end = text.index("]];", start) + 2
    rows = json.loads(text[start:end])
    assert len(rows) == len(faces)
    for (name, desc, body), face in zip(rows, faces):
        assert name == face["family"]
        expected = {"weight": face["weight"], "style": face["style"], "display": "swap"}
        if name == "RGBY Dash":
            expected["unicodeRange"] = "U+2014"
        assert desc == expected
        assert sha256(b64decode(body, validate=True)).hexdigest() == face["sha256"]
    return text[:start] + "[]" + text[end:]


common = {
    "windows/desktop.mjs",
    "windows/store-entry.ps1",
    "windows/Check-Desktop.ps1",
    "windows/SHORTCUTS.md",
    "services/README.md",
    "services/bridge.py",
    "services/google_live.py",
    "services/translation.py",
    "services/requirements-voice.txt",
}
extras = {
    "Codex": {
        "windows/Open-Codex.ps1",
        "codex/readback.py",
        "codex/word_receipt.py",
        "codex/READBACK.md",
    },
    "Claude": {"services/offline.py", "services/requirements-offline.txt"},
}
ps = shutil.which("pwsh") or shutil.which("powershell")
with TemporaryDirectory() as temp:
    for v in manifest["variants"]:
        name, client = v["id"] + ".zip", v["client"]
        path = DIST / name
        assert sha256(path.read_bytes()).hexdigest() == sums[name]
        folder = Path(temp) / client
        if client == "DSH":
            assert (v["style"], v["installer"], v["plugin"]) == ("theme.css", "install.py", "index.mjs")
            expected = {"LICENSE", "README.md", "theme.css", "install.py", "index.mjs"} | font_files
            with ZipFile(path) as archive:
                assert len(archive.namelist()) == len(expected) and set(archive.namelist()) == expected
                assert archive.testzip() is None
                check_fonts(archive)
                for file in expected - font_files:
                    raw = archive.read(file).decode("utf8")
                    assert not blocked.search(raw) and "\x00" not in raw and "127.0.0.1" not in raw
                    src = ROOT / ("" if file == "LICENSE" else "dsh") / file
                    assert raw.rstrip() == src.read_text(encoding="utf8").rstrip(), file
                    if file == "install.py":
                        ast.parse(raw, filename=file)
                    elif file == "theme.css":
                        assert not re.search(r"url\s*\(|@import|</style", raw, re.I)
                    elif file == "index.mjs":
                        assert not re.search(r"child_process|fetch\(|node:http|register\(|kind: 'script'", raw)
                archive.extractall(folder)
            subprocess.run(["node", "--check", str(folder / "index.mjs")], check=True)
            subprocess.run([sys.executable, "-B", str(ROOT / "tests/test_dsh.py"), str(folder)], check=True)
            print("Verified:", name, len(expected), "files", flush=True)
            continue
        scripts = {v["snippet"], v["personal"], v["services"], v["current"]}
        assert len(scripts) == 4
        assert set(v["extras"]) == common | extras[client]
        expected = (
            {"LICENSE", "README.md", v["style"], v["compactStyle"], v["currentStyle"], v["preset"]}
            | scripts | font_files
            | set(v["extras"])
        )
        with ZipFile(path) as archive:
            assert len(archive.namelist()) == len(expected) and set(archive.namelist()) == expected
            assert archive.testzip() is None
            check_fonts(archive)
            for file in sorted(expected - font_files):
                assert re.fullmatch(r"(?:[a-z]+/)?[\w.-]+", file) and ".." not in file
                raw = archive.read(file).decode("utf8")
                if file in scripts and file != v["services"]:
                    raw = check_payload(raw)
                assert not blocked.search(raw) and "\x00" not in raw, (name, file)
                if "127.0.0.1" in raw:
                    assert file in {v["services"], "services/bridge.py", "services/README.md"}
                if file.endswith(".css"):
                    assert not re.search(r"url\s*\(|@import|</script", raw, re.I)
                if file.endswith(".py"):
                    ast.parse(raw, filename=file)
                if file in scripts:
                    assert (
                        raw.startswith("// RGBY-x")
                        and version in raw.splitlines()[0]
                        and not template.search(raw)
                    )
                    if file == v["services"]:
                        assert "http://127.0.0.1:" in raw and raw.count("fetch(") == 1
                        assert ("function installTranslation(" in raw) == (client == "Claude")
                        for source in v["serviceComponents"]:
                            assert (ROOT / source).read_text(encoding="utf8").strip() in raw
                    elif file == v["current"]:
                        assert not re.search(
                            r"\b(?:fetch|eval|sendBeacon|require|getUserMedia|sendRequest|compactThread|toggleRow)\s*[.(]|clipboard",
                            raw, re.I
                        )
                        assert "installVoice(" not in raw and "syncWindows: true," in raw
                        assert archive.read(v["currentStyle"]).decode("utf8") in raw
                        # Only the user's explicit Search action in Claude's More menu can forward a click.
                        clicks = re.findall(r"(\w+)\.click\(", raw)
                        assert clicks == (["row"] if client == "Claude" else [])
                        if clicks:
                            assert "row.matches(SEARCH)" in raw
                    else:
                        assert not re.search(
                            r"\b(?:fetch|eval|sendBeacon|require|getUserMedia)\s*[.(]|clipboard|\.click\(",
                            raw,
                            re.I,
                        )
                        assert ("compact: true," in raw) == (file == v["personal"])
                        assert ("syncWindows: true," in raw) == (file == v["personal"])
                        assert "installVoice(" not in raw
                else:
                    origin = ROOT / ("" if "/" in file or file == "LICENSE" else client.lower()) / file
                    assert origin.read_text(encoding="utf8").rstrip() == raw.rstrip(), file
            archive.extractall(folder)
        for file in sorted(scripts | {"windows/desktop.mjs"}):
            subprocess.run(["node", "--check", str(folder / file)], check=True)
        if ps:
            parser = (
                "$ErrorActionPreference='Stop'; Get-ChildItem -LiteralPath ./windows -Filter '*.ps1' | "
                "ForEach-Object { $errors=$null; [void][Management.Automation.Language.Parser]::ParseFile("
                "$_.FullName,[ref]$null,[ref]$errors); if ($errors.Count){throw $errors[0]} }"
            )
            subprocess.run(
                [ps, "-NoProfile", "-NonInteractive", "-Command", parser], cwd=folder, check=True
            )
        print("Verified:", name, len(expected), "files", flush=True)
    for test in ("smoke.cjs", "guard.cjs", "features.cjs", "launcher.mjs", "current.mjs"):
        subprocess.run(["node", str(ROOT / "tests" / test), temp], check=True)
