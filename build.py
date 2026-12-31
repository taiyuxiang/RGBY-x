"""Build three deterministic RGBY-x archives; only public, repository-relative assets are inputs."""

import json
import re
from base64 import b64encode
from hashlib import sha256
from pathlib import Path
from textwrap import indent
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
THEMES = json.loads((ROOT / "themes.json").read_text(encoding="utf8"))


def require(test, name):
    if not test:
        raise ValueError(name)


def read(name):
    path = ROOT / name
    require(
        path.resolve().is_relative_to(ROOT) and not path.is_symlink(),
        "Asset must stay in this project: " + str(name),
    )
    return path.read_text(encoding="utf8").rstrip() + "\n"


FONT_MARKER = "/*__OFFLINE_FONTS__*/[]"
FONT_LICENSES = ("OpenSans", "SourceHanSerif", "JetBrainsMono", "Inter")


def font_assets():
    files = {"fonts/faces.json": read("fonts/faces.json"), "fonts/README.md": read("fonts/README.md")}
    for family in FONT_LICENSES:
        name = "fonts/OFL-" + family + ".txt"
        files[name] = read(name)
        require("SIL OPEN FONT LICENSE" in files[name].upper(), "Missing font license")
    payload, styles = [], []
    for entry in json.loads(files["fonts/faces.json"]):
        filename = entry["file"]
        require(re.fullmatch(r"[A-Za-z0-9-]+\.woff2", filename), "Invalid font filename")
        name = "fonts/" + filename
        path = ROOT / name
        require(not path.is_symlink() and path.resolve().is_relative_to(ROOT), "Unexpected font source")
        data = path.read_bytes()
        require(data[:4] == b"wOF2" and sha256(data).hexdigest() == entry["sha256"], "Changed font: " + name)
        require(name not in files, "Duplicate font")
        files[name] = data
        family, style, weight = entry["family"], entry["style"], entry["weight"]
        require(family in {"RGBY Dash", "RGBY UI", "RGBY Mono", "RGBY Han"}, "Unknown family")
        require(style in {"normal", "italic"} and re.fullmatch(r"\d{3} \d{3}", weight), "Bad face")
        descriptors = {"style": style, "weight": weight, "display": "swap"}
        coverage = ""
        if family == "RGBY Dash":
            require(entry["unicodeRange"] == "U+2014", "Unexpected punctuation override")
            descriptors["unicodeRange"] = "U+2014"
            coverage = "unicode-range:U+2014;"
        payload.append([family, descriptors, b64encode(data).decode("ascii")])
        styles.append(
            f'@font-face{{font-family:"{family}";font-weight:{weight};font-style:{style};'
            f'font-display:swap;{coverage}src:url("{filename}") format("woff2")}}'
        )
    require(len(payload) == 6, "Incomplete font pack")
    files["fonts/faces.css"] = "\n".join(styles) + "\n"
    return files, json.dumps(payload, separators=(",", ":"))


def encoded(value):
    return value if isinstance(value, bytes) else value.encode("utf8")


def css_literal(css):
    require(
        not any(t in css.lower() for t in ("@import", "url(", "</script", "`", "${")),
        "Only self-contained CSS is supported",
    )
    return "String.raw`\n" + css + "`"


def standalone(variant, css, compact):
    app = variant["client"].lower()
    features, setup = "", ""
    if app == "codex":
        features = """reasoning: true,
    contextMeter: true,
    holdReading: false,     // Pause native follow when reading streamed responses.
    sidebarGuard: false,    // Opt-in click/rename protection. Read the notes before enabling.
    profileAlias: '',       // Optional local display text. Never put a secret here.
    mutedSkill: '',         // Compact only: hide a named historical skill chip."""
        setup = """if (options.reasoning || options.profileAlias || options.mutedSkill) cleanups.push(decorateCodex(options));
    if (options.contextMeter) cleanups.push(installUsageTip());
    if (options.holdReading) cleanups.push(installReading());
    if (options.sidebarGuard) cleanups.push(protectSidebarTargets());"""

    else:
        features = """preserveCircles: true,  // Measure actual controls, including painted states.
    contextRing: true,      // Native percentage only. Unknown data stays native."""
        setup = """if (options.preserveCircles) cleanups.push(trackCircles());
    if (options.contextRing) cleanups.push(installContextRing());"""

    components = "\n".join(read(p) for p in variant["components"])
    slots = {
        "__NAME__": variant["id"],
        "__VERSION__": THEMES["version"],
        "__APP__": app,
        "/*__OPTIONS__*/": features,
        "/*__COMPONENTS__*/": indent(components.strip(), "  ").lstrip(),
        "/*__SETUP__*/": setup,
        "'__THEME_CSS__'": css_literal(css),
        "'__COMPACT_CSS__'": css_literal(compact),
    }
    script = read("snippet.js")
    for marker, replacement in slots.items():
        require(script.count(marker) == 1, "Missing or duplicated template slot: " + marker)
        script = script.replace(marker, replacement)
    return "\n".join(s.rstrip() for s in script.splitlines()) + "\n"


def personal_preset(script, client):
    for key in ["compact", "syncWindows", "quietPermissionLabel"] + (
        ["sidebarGuard"] if client == "Codex" else []
    ):
        before = key + ": false,"
        require(script.count(before) == 1, "Missing personal option: " + key)
        script = script.replace(before, key + ": true,")
    if client == "Codex":
        require(script.count("mutedSkill: '',") == 1, "Missing mutedSkill option")
        script = script.replace("mutedSkill: '',", "mutedSkill: 'formal-research',")
    return script


def current_snippet(variant, css):
    app = variant["client"].lower()
    components = "\n".join(read(part) for part in variant["currentComponents"])
    options = (
        "sidebarGuard: true,       // Keep a double click from renaming a conversation."
        if app == "codex" else
        "messageRail: true,       // In-memory navigation and previews of this chat.\n"
        "    moreSearch: true,        // Forward Search only when selected from More."
    )
    slots = {
        "__NAME__": variant["id"],
        "__APP__": app,
        "__VERSION__": THEMES["version"],
        "/*__OPTIONS__*/": options,
        "/*__COMPONENTS__*/": indent(components.strip(), "  ").lstrip(),
        "'__CURRENT_CSS__'": css_literal(css),
    }
    script = read("shared/current.js")
    for marker, replacement in slots.items():
        require(script.count(marker) == 1, "Missing or duplicated template slot: " + marker)
        script = script.replace(marker, replacement)
    return script


def services_snippet(variant):
    script = read("services/pair.js")
    slots = {
        "__APP__": variant["client"],
        "__CLIENT__": variant["client"].lower(),
        "__VERSION__": THEMES["version"],
        "/*__VOICE__*/": read(variant["serviceComponents"][0]),
        "/*__TRANSLATION__*/": read(variant["serviceComponents"][1])
        if variant["client"] == "Claude"
        else "",
    }
    for key, content in slots.items():
        require(script.count(key) == 1, "Missing service template slot: " + key)
        script = script.replace(key, content)
    return script


def build(variant):
    if variant["client"] == "DSH":
        files = ["README.md", variant["style"], variant["plugin"], variant["installer"]]
        entries = {name: read(Path("dsh") / name) for name in files}
        entries["LICENSE"] = read("LICENSE")
        css = entries[variant["style"]]
        css_literal(css)
        require(variant["accent"].lower() in css.lower() and "</style" not in css.lower(), "Invalid DSH CSS")
        return archive_package(variant, entries)
    directory = Path(variant["client"].lower())
    css = read(directory / variant["style"])
    compact = read(directory / variant["compactStyle"])
    native = read(directory / variant["preset"])
    if directory.name == "codex":
        prefix = "codex-theme-v1:"
        require(native.startswith(prefix), "Invalid Codex import string")
        preset = json.loads(native[len(prefix) :])
        require(preset["variant"] == "dark", "Wrong Codex scheme")
        accent = preset["theme"]["accent"]
    else:
        preset = json.loads(native)
        require(preset["base"] == "dark", "Wrong Claude scheme")
        accent = preset["overrides"]["claude"]
    require(
        variant["accent"].lower() == accent.lower() and accent.lower() in css.lower(), "Accent mismatch"
    )
    entries = {
        "LICENSE": read("LICENSE"),
        "README.md": read(directory / "README.md"),
        variant["preset"]: native,
        variant["style"]: css,
        variant["compactStyle"]: compact,
        variant["snippet"]: standalone(variant, css, compact),
    }
    entries[variant["personal"]] = personal_preset(entries[variant["snippet"]], variant["client"])
    entries[variant["services"]] = services_snippet(variant)
    current = read(directory / variant["currentStyle"])
    require(variant["accent"].lower() in current.lower(), "Current theme accent mismatch")
    entries[variant["currentStyle"]] = current
    entries[variant["current"]] = current_snippet(variant, current)
    for asset in variant["extras"]:
        require(
            asset not in entries and asset.startswith(("codex/", "windows/", "services/")),
            "Unexpected extra",
        )
        entries[asset] = read(asset)
    return archive_package(variant, entries)


def archive_package(variant, entries):
    require(variant["id"] in {"RGBY-Codex", "RGBY-Claude", "RGBY-DSH"}, "Invalid package ID")
    output = DIST / (variant["id"] + ".zip")
    assets, payload = font_assets()
    if variant["client"] != "DSH":
        for field in ("snippet", "personal", "current"):
            script = variant[field]
            require(entries[script].count(FONT_MARKER) == 1, "Missing offline fonts template")
            entries[script] = entries[script].replace(FONT_MARKER, payload)
    entries.update(assets)
    with ZipFile(output, "w") as archive:
        for filename, text in entries.items():
            require(
                Path(filename).as_posix() == filename
                and ".." not in filename
                and ":" not in filename
                and not filename.startswith("/"),
                "Unsafe output filename",
            )
            info = ZipInfo(filename)
            info.create_system = 0
            info.external_attr = 0x20
            archive.writestr(info, encoded(text), ZIP_DEFLATED, compresslevel=6)
    with ZipFile(output) as archive:
        require(archive.testzip() is None and archive.namelist() == list(entries), "Invalid archive")
        for filename, text in entries.items():
            require(archive.read(filename) == encoded(text), "Incorrect asset: " + filename)
    return sha256(output.read_bytes()).hexdigest() + "  " + output.name


if __name__ == "__main__":
    DIST.mkdir(exist_ok=True)
    sums = [build(item) for item in THEMES["variants"]]
    result = "\n".join(sums) + "\n"
    (DIST / "SHA256SUMS.txt").write_bytes(result.encode("ascii"))
    print(result, end="")
