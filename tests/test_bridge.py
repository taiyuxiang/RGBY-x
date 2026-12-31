"""HTTP and API fixtures: localhost only, dummy audio and fake provider connections."""

import base64
import hashlib
import http.client
import json
import subprocess
import sys
import threading
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services"))
import bridge
import google_live
import translation


class SilentVoice(google_live.Session):
    def run(self):
        # Keep the actual queue, sequence, PCM and cancellation behavior. Do not open a socket.
        pass

    def answer(self, m):
        value = super().answer(m)
        if m["op"] == "stop":
            value.update(phase="final", text="Synthetic sample.")
        return value


class LocalTest(unittest.TestCase):
    def start(self, client="codex", **kwargs):
        self.origin = "app://-" if client == "codex" else "https://claude.ai"
        self.service = bridge.Bridge(client, voice_factory=SilentVoice, **kwargs)
        self.token = self.service.code
        self.server = bridge.LocalServer(self.service)
        self.thread = threading.Thread(
            target=self.server.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True
        )
        self.thread.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.thread.join, 2)
        self.addCleanup(self.server.shutdown)
        self.addCleanup(self.service.close)

    def call(self, op, data, status=200, method="POST", **headers):
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        request_headers = {
            "Origin": self.origin,
            "Content-Type": "application/json",
            "X-RGBY-Session": self.token,
        }
        request_headers.update(headers)
        try:
            payload = data if isinstance(data, bytes) else json.dumps(data).encode()
            conn.request(method, "/" + op, payload, request_headers)
            res = conn.getresponse()
            body = res.read()
            self.assertEqual(res.status, status, op)
            self.assertEqual(res.getheader("Cache-Control"), "no-store")
            if status >= 400:
                self.assertEqual(body, b"")
            for value in (
                self.service.voice_key,
                self.service.translator and self.service.translator.key,
            ):
                if value:
                    self.assertNotIn(value.encode(), body)
            self.assertNotIn(self.token.encode(), body)
            return res, body
        finally:
            conn.close()

    def pair(self):
        _, buf = self.call("pair", {"client": self.service.app})
        info = json.loads(buf)
        self.assertEqual(info["client"], self.service.app)
        self.assertEqual(len(info["session"]), 43)
        self.token = info["session"]
        return info

    def test_preflight_origin_one_time_code_and_logout(self):
        self.start("claude", voice_key="fake-voice-key")
        pre = {
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Private-Network": "true",
        }
        res, _ = self.call("pair", b"", 204, "OPTIONS", **pre)
        self.assertEqual(res.getheader("Access-Control-Allow-Origin"), self.origin)
        self.assertEqual(res.getheader("Access-Control-Allow-Private-Network"), "true")
        for origin in ("null", "https://example.org", "app://-", "https://claude.ai.invalid"):
            res, _ = self.call("pair", {}, 403, Origin=origin)
            self.assertIsNone(res.getheader("Access-Control-Allow-Origin"))
        self.call("pair", {}, 403, Host="wrong.invalid")
        self.call("pair", {"client": "codex"}, 400)
        self.call("pair", {"client": "claude"}, 403, **{"X-RGBY-Session": "incorrect"})
        self.call("voice", {}, 403)
        old = self.token
        self.assertTrue(self.pair()["voice"])
        self.call("pair", {"client": "claude"}, 403, **{"X-RGBY-Session": old})
        self.call("disconnect", {}, 403, Origin="https://app.claude.ai")
        self.call("disconnect", {})
        self.call("voice", {}, 403)
        self.assertIsNone(self.service.session_key)
        self.assertTrue(self.service.ended)

    def test_framing(self):
        self.start(voice_key="not-a-provider-key")
        self.call("pair", b'{"client":"codex","client":"codex"}', 400)
        self.call("pair", b"not json", 400)
        self.call("pair", [], 400)
        self.call("pair", b"z" * (bridge.MAX_BODY + 1), 413)
        self.call("pair", {}, 415, **{"Content-Type": "text/plain"})
        self.call("pair", {"client": "codex", "file": "ignored"}, 400)
        self.call("other", {}, 404)
        self.pair()
        self.call("translate", {"text": "Not a Claude client."}, 403)

    def test_timeouts(self):
        self.start(voice_key="dummy")
        self.service.created -= 301
        self.call("pair", {"client": "codex"}, 403)
        self.assertTrue(self.service.ended)

    def test_inactive(self):
        self.start(voice_key="dummy")
        self.pair()
        self.service.last -= 7201
        self.call("voice", {}, 403)
        self.assertTrue(self.service.ended)

    def test_pcm_and_cancel(self):
        self.start(voice_key="fake-voice-key")
        self.pair()
        sid = str(uuid4())

        def packet(op, **options):
            return {"op": op, "id": sid, **options}

        self.call("voice", packet("start", hints=["not in the approved list"]), 400)
        self.call("voice", packet("start", hints=["Chrome", "MCP", "Python"]), 200)
        original = self.service.voice
        self.call("voice", packet("start"), 409)
        self.call("voice", packet("status", url="external"), 400)
        self.call("voice", packet("stream", seq=True, pcm="AAA="), 400)
        for invalid in ("", "not_base64", "YQ=="):
            self.call("voice", packet("stream", seq=0, pcm=invalid), 400)
        self.assertEqual(self.service.stream_bytes, 0)
        raw = b"\x01\x02" * 2048
        pcm = base64.b64encode(raw).decode()
        _, body = self.call("voice", packet("stream", seq=0, pcm=pcm))
        self.assertEqual(json.loads(body)["seq"], 1)
        self.assertEqual(original.frames.get_nowait(), raw)
        self.assertEqual(self.service.stream_bytes, len(raw))
        self.call("voice", packet("stream", seq=0, pcm=pcm), 409)
        self.assertTrue(original.cancelled.is_set())
        self.call("voice", packet("start"), 409)
        sid = str(uuid4())
        self.call("voice", packet("start"))
        _, body = self.call("voice", packet("cancel"))
        self.assertEqual(json.loads(body)["phase"], "cancelled")
        self.assertIsNone(self.service.voice)
        sid = str(uuid4())
        self.call("voice", packet("start"))
        self.call("voice", packet("stream", seq=0, pcm=pcm))
        _, body = self.call("voice", packet("stop"))
        self.assertEqual(json.loads(body)["phase"], "final")
        self.assertIsNone(self.service.voice)
        sid = str(uuid4())
        self.call("voice", packet("start"))
        self.service.stream_bytes = 3600 * 32000 - len(raw)
        self.call("voice", packet("stream", seq=0, pcm=pcm))
        self.call("voice", packet("stream", seq=1, pcm=pcm), 413)
        self.assertIsNone(self.service.voice)

    @patch.object(
        translation.http.client,
        "HTTPSConnection",
        side_effect=AssertionError("unexpected cloud request"),
    )
    def test_offline_isolation(self, cloud):
        self.start("claude", offline_dir=Path("example"))
        info = self.pair()
        self.assertEqual([info[k] for k in ("voice", "deepseek", "offline")], [False, False, True])
        self.call("voice", {"op": "start", "id": str(uuid4())}, 403)
        self.call("translate", {"text": "short"}, 422)
        self.call("translate", {"text": "Test message", "path": "file"}, 403)
        self.call("translate", {"text": "a" * 2301}, 422)
        with patch.object(translation, "offline", return_value="测试译文") as local:
            res, out = self.call("translate", {"text": "Testing the offline path."})
            self.assertIn("application/x-ndjson", res.getheader("Content-Type"))
            self.assertEqual(
                [json.loads(line) for line in out.splitlines()], [{"part": "测试译文"}, {"done": True}]
            )
            local.assert_called_once()
        cloud.assert_not_called()

    @patch.object(translation.http.client, "HTTPSConnection")
    def test_translation_filter_stream_and_cooldown(self, cloud):
        self.start("claude", deepseek_key="fake-translation-key")
        self.pair()
        for text in (
            "Checking an email a@example.org",
            "https://example.org/",
            "Reading a medical report",
            "Opening a private note",
            "Use an API key here",
            "Checking 123456789 now",
        ):
            self.call("translate", {"text": text}, 422)
        cloud.assert_not_called()
        conn = cloud.return_value
        resp = conn.getresponse.return_value
        resp.status = 200
        resp.getheader.return_value = "text/event-stream"
        chunks = [
            json.dumps({"choices": [{"delta": {"content": part}}]}).encode() for part in ("第", "一句")
        ]
        resp.__iter__.return_value = [b"data: " + s + b"\n" for s in chunks] + [b"data: [DONE]\n"]
        data = {"text": "Working on a summary."}
        _, out = self.call("translate", data)
        self.assertEqual(
            [json.loads(line) for line in out.splitlines()],
            [{"part": "第"}, {"part": "一句"}, {"done": True}],
        )
        cloud.assert_called_once_with("api.deepseek.com", timeout=21)
        method, route, body = conn.request.call_args.args
        self.assertEqual((method, route), ("POST", "/chat/completions"))
        self.assertEqual(json.loads(body)["messages"][-1], {"role": "user", "content": data["text"]})
        resp.status = 429
        resp.getheader.return_value = "19"
        res, _ = self.call("translate", data, 429)
        self.assertEqual(res.getheader("Retry-After"), "19")
        self.call("translate", data, 429)
        self.assertEqual(cloud.call_count, 2)

    def test_never_mix_partial_translation_with_local_result(self):
        service = translation.Translator("dummy", Path("model"))

        def trunc(_):
            yield "Partial"
            raise translation.Unavailable(503)

        with (
            patch.object(service, "cloud", trunc),
            patch.object(translation, "offline", return_value="本地") as local,
        ):
            parts = service.stream("Read the new paragraph.")
            self.assertEqual(next(parts), "Partial")
            with self.assertRaises(translation.Unavailable):
                next(parts)
            local.assert_not_called()
            self.assertEqual(list(service.stream("Reading a private paragraph.")), ["本地"])

    def test_cli_requires_selection(self):
        for args in (
            ["--client", "codex"],
            ["--client", "codex", "--deepseek"],
            ["--client", "claude", "--offline-dir", "incomplete"],
        ):
            res = subprocess.run(
                [sys.executable, "-I", "-B", str(ROOT / "services" / "bridge.py"), *args],
                stdin=subprocess.DEVNULL,
                capture_output=True,
                timeout=10,
            )
            self.assertEqual(res.returncode, 2)

    @unittest.skipUnless(sys.platform == "win32", "Windows-only record binding")
    def test_local_word_record(self):
        try:
            import win32crypt
        except ImportError:
            self.skipTest("optional pywin32 not installed")
        sys.path.insert(0, str(ROOT / "codex"))
        import word_receipt

        sha = lambda data: hashlib.sha256(data).hexdigest()
        text = "Synthetic answer."
        case_id = "20000101-" + "a" * 12
        record = json.dumps(
            {
                "id": case_id,
                "answer": text,
                "schema": 2,
                "phase": "closed",
                "receipt": True,
                "proof": {"body": sha(text.encode())},
            }
        )
        content = b"<synthetic/>"
        binding = [case_id, sha(record.encode()), {"word/document.xml": sha(content)}]
        raw = json.dumps(binding, separators=(",", ":"), sort_keys=True).encode()
        protected = win32crypt.CryptProtectData(
            hashlib.sha256(raw).digest(), "RGBY test", b"Codex formal research v2", None, None, 1
        )
        xml = ET.Element("{urn:local:formal:2}state", {"stamp": base64.b64encode(protected).decode()})
        xml.text = record
        with TemporaryDirectory() as directory:
            path = Path(directory) / "fixture.docx"
            for body in [content, b"<changed/>"]:
                with ZipFile(path, "w") as archive:
                    archive.writestr("word/document.xml", body)
                    archive.writestr(word_receipt.PART, ET.tostring(xml, encoding="utf8"))
                if body == content:
                    self.assertEqual(word_receipt.check_document(path), text)
                else:
                    with self.assertRaises(ValueError):
                        word_receipt.check_document(path)

    def test_readback(self):
        with TemporaryDirectory() as directory:
            answer = "First sentence.\n下一句。"
            folder = Path(directory)
            f = folder / "result.json"
            target = folder / "answer.md"

            def compare():
                return subprocess.run(
                    [
                        sys.executable,
                        "-I",
                        "-B",
                        "-X",
                        "utf8",
                        str(ROOT / "codex" / "readback.py"),
                        str(f),
                        "--compare",
                        str(target),
                    ],
                    capture_output=True,
                    timeout=8,
                )

            f.write_text(
                json.dumps(
                    {"exact_reply": answer, "sha256": hashlib.sha256(answer.encode()).hexdigest()}
                )
            )
            target.write_bytes(answer.encode())
            result = compare()
            self.assertEqual(result.returncode, 0)
            self.assertNotIn(answer.encode(), result.stdout)
            target.write_bytes((answer + ".").encode())
            self.assertEqual(compare().returncode, 1)
            f.write_text(json.dumps({"exact_reply": answer, "sha256": "0" * 64}))
            self.assertEqual(compare().returncode, 2)


if __name__ == "__main__":
    unittest.main(verbosity=2)
