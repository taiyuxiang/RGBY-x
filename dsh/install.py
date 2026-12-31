"""Register one local DSH host plugin without reserializing unrelated YAML."""
import argparse
import codecs
from hashlib import sha256
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
BEGIN = "# >>> RGBY-DSH"
END = "# <<< RGBY-DSH"
ID = re.compile(r"""(?m)^\s*(?:-\s*)?id\s*:\s*['"]?(?:k75-theme|rgby-dsh)['"]?(?=[\s,#}]|$)""")
BLOCK = re.compile(
    rf"(?m)^{BEGIN} (list|join|empty|new|flow|flow-join)\r?\n"
    r"- insert:\r?\n    - id: rgby-dsh\r?\n      name: '(?:[^'\r\n]|'')+'\r?\n"
    rf"{END}(?:\r?\n|\Z)"
)


def entry(plugin, mode, nl):
    path = plugin.resolve().as_posix()
    if re.search(r"[\x00-\x1f\x7f\u0085\u2028\u2029]", path):
        raise ValueError("Unsupported characters in the installation path.")
    return nl.join([
        BEGIN + " " + mode,
        "- insert:",
        "    - id: rgby-dsh",
        "      name: '" + path.replace("'", "''") + "'",
        END, "",
    ])


def edit(raw, plugin, undo=False):
    """Return UTF-8 bytes. Reject ambiguous markers instead of changing a different entry."""
    bom = codecs.BOM_UTF8 if raw.startswith(codecs.BOM_UTF8) else b""
    text = raw[len(bom):].decode("utf8")
    nl = "\r\n" if "\r\n" in text else "\n"
    found = BLOCK.search(text)
    if BEGIN in text or END in text:
        if not found or text.count(BEGIN) != 1 or text.count(END) != 1:
            raise ValueError("RGBY-DSH block changed or duplicated; inspect the patch before editing.")
        lo, hi = found.span()
        mode = found[1]
        if undo:
            before, after = text[:lo], text[hi:]
            if mode == "join" and not after:
                before = before.removesuffix(nl)
            if mode.startswith("flow") and not any(
                line.strip() and not line.lstrip().startswith("#") for line in (before + after).splitlines()
            ):
                before += "[]" + (nl if mode == "flow" or after else "")
            if mode == "new" and not before and not after:
                return None
            text = before + after
        else:
            if ID.search(text[:lo] + text[hi:]):
                raise ValueError("Another RGBY or K75 theme is registered; will not stack themes.")
            text = text[:lo] + entry(plugin, mode, nl) + text[hi:]
    elif undo:
        if "rgby-dsh" in text:
            raise ValueError("Markers missing. Inspect the rgby-dsh entry before removing it.")
        return raw
    else:
        if ID.search(text) or "rgby-dsh" in text or "# >>> k75 theme" in text:
            raise ValueError("An RGBY or K75 theme is already registered outside our block.")
        rows = [s for s in text.splitlines() if s.strip() and not s.lstrip().startswith("#")]
        if rows == ["[]"]:
            at = text.splitlines(keepends=True)
            i = next(i for i, line in enumerate(at) if line.rstrip("\r\n") == "[]")
            at[i] = entry(plugin, "flow" if at[i].endswith("\n") else "flow-join", nl)
            text = "".join(at)
        else:
            if rows and (not rows[0].startswith("- ") or any(
                s[0] not in " \t" and not s.startswith("- ") for s in rows
            )):
                raise ValueError("Expected DSH's block-style YAML list. No changes made.")
            mode = "empty" if not text else "list" if text.endswith("\n") else "join"
            text += (nl if mode == "join" else "") + entry(plugin, mode, nl)
    return bom + text.encode("utf8")


def check_closed():
    if os.name != "nt":
        raise ValueError("This installer is for Windows. No changes made.")
    exe = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    result = subprocess.run([
        str(exe), "-NoProfile", "-NonInteractive", "-Command",
        "if (Get-Process -Name 'DeepSeek Harness' -ErrorAction SilentlyContinue) {exit 9}; exit 0",
    ], creationflags=subprocess.CREATE_NO_WINDOW, timeout=15)
    if result.returncode:
        raise ValueError("Close DeepSeek Harness completely before changing the desktop patch.")


def check_fonts():
    folder = HERE / "fonts"
    faces = json.loads((folder / "faces.json").read_text(encoding="utf-8"))
    if not isinstance(faces, list) or len(faces) != 6:
        raise ValueError("Expected the complete RGBY font set.")
    for face in faces:
        if not isinstance(face, dict) or not re.fullmatch(r"[a-zA-Z0-9-]+\.woff2", str(face.get("file"))):
            raise ValueError("Unexpected font filename.")
        data = (folder / face["file"]).read_bytes()
        if not data.startswith(b"wOF2") or sha256(data).hexdigest() != face.get("sha256"):
            raise ValueError("Damaged RGBY-DSH font. Extract the complete ZIP again.")


def update(profile, undo=False, check=False):
    if not profile.is_dir():
        raise ValueError("Desktop profile not found. Start DSH once or supply --profile PATH.")
    path = profile / "cordis.patch.yml"
    if path.is_symlink():
        raise ValueError("Refusing to replace a symlink. Use the actual profile directory.")
    plugin = HERE / "index.mjs"
    if not undo and not all(f.is_file() for f in (plugin, HERE / "theme.css")):
        raise ValueError("Please extract the complete RGBY-DSH ZIP.")
    if not undo:
        check_fonts()
    old = path.read_bytes() if path.exists() else None
    new = edit(old or b"", plugin, undo)
    if old is None and not undo:
        new = new.replace(b"# >>> RGBY-DSH empty", b"# >>> RGBY-DSH new", 1)
    if new == (old or b""):
        return "Not installed." if undo else "Already installed here."
    if check:
        return "Ready to remove." if undo else "Ready to install. Keep this folder in place."
    check_closed()
    if new is None:
        if path.is_symlink() or path.read_bytes() != old:
            raise ValueError("Patch changed. No changes made.")
        path.unlink()  # This file was created by us and still contains only our own block.
        return "Removed. Restart DSH."
    with tempfile.NamedTemporaryFile(dir=profile, prefix=".rgby-", delete=False) as handle:
        temp = Path(handle.name)
        try:
            handle.write(new)
            handle.flush()
            os.fsync(handle.fileno())
        except BaseException:
            handle.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        if path.is_symlink() or (path.read_bytes() if path.exists() else None) != old:
            raise ValueError("Patch changed during installation. No changes made.")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)
    return "Removed. Restart DSH." if undo else "Registered. Restart DSH in dark mode."


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Read only; no registration or client launch")
    parser.add_argument("--undo", action="store_true", help="Remove only the marked RGBY-DSH entry")
    parser.add_argument("--profile", type=Path, default=Path.home() / ".dsh/profiles/desktop",
                        help="Directory containing cordis.patch.yml")
    args = parser.parse_args()
    try:
        print(update(args.profile, args.undo, args.check))
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
