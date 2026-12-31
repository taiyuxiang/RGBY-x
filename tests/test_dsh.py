"""Exercise the extracted installer against temporary desktop profiles only."""
import codecs
import importlib.util
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

plugin = Path(sys.argv[1]) / "index.mjs"
spec = importlib.util.spec_from_file_location("rgby_dsh", plugin.with_name("install.py"))
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


def refused(call):
    try:
        call()
    except ValueError:
        return
    raise AssertionError("Expected an unsafe edit to be refused")


with TemporaryDirectory(prefix="RGBY ") as folder:
    profile = Path(folder)
    path = profile / "cordis.patch.yml"
    samples = [
        b"", b"[]", b"[]\n", b"# comment\r\n[]\r\n", b"# comment",
        codecs.BOM_UTF8 + b"- id: first\r\n  enabled: true\r\n",
        b"- insert:\n    - id: other\n      name: example\n",
        "- id: other\n  value: '测试'".encode(),
    ]
    # Reject a corrupt archive before editing anything. Removal does not need a working font pack.
    with patch.object(installer, "sha256") as fake_hash:
        fake_hash.return_value.hexdigest.return_value = "incorrect"
        refused(lambda: installer.update(profile, check=True))
        assert not path.exists()
        assert installer.update(profile, undo=True).startswith("Not installed")
    with patch.object(installer, "check_closed") as check:
        assert installer.update(profile, check=True).startswith("Ready")
        assert not path.exists()
        assert installer.update(profile, undo=True).startswith("Not installed")
        check.assert_not_called()
        installer.update(profile)
        assert b"id: rgby-dsh" in path.read_bytes()
        installer.update(profile, undo=True)
        assert not path.exists()
        for original in samples:
            path.write_bytes(original)
            installer.update(profile)
            once = path.read_bytes()
            assert once.count(b"id: rgby-dsh") == 1 and b"\r\r\n" not in once
            assert installer.update(profile).startswith("Already")
            moved = installer.edit(once, profile / "另一处 O'Brien" / "index.mjs")
            assert "O''Brien" in moved.decode() and moved.count(b"id: rgby-dsh") == 1
            assert installer.edit(moved, plugin) == once
            installer.update(profile, undo=True)
            assert path.read_bytes() == original
        original = b"- id: one\n"
        added = installer.edit(original, plugin)
        later = b"- id: two\n"
        assert installer.edit(added + later, plugin, True) == original + later
        for bad in (
            added * 2, added.replace(b"<<<", b"???"), added.replace(b"id: rgby", b"id: other"),
            b"config: mapping\n", b"- insert:\n    - id: k75-theme\n", b"- id: rgby-dsh\n",
        ):
            path.write_bytes(bad)
            refused(lambda: installer.update(profile))
            assert path.read_bytes() == bad
    path.write_bytes(original)
    with patch.object(installer, "check_closed", side_effect=ValueError("DSH running")):
        refused(lambda: installer.update(profile))
        assert path.read_bytes() == original
    with patch.object(installer, "check_closed", side_effect=lambda: path.write_bytes(later)):
        refused(lambda: installer.update(profile))
        assert path.read_bytes() == later
    assert list(profile.iterdir()) == [path]
print("DSH: read-only check, registration, update, undo, YAML preservation and conflict guards OK")
