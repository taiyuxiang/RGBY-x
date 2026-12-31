"""RGBY-x opt-in companion. One app, one paired page, no file or command API."""

from __future__ import annotations

import argparse
import base64
import getpass
import hmac
import http.server
import json
import logging
import os
import re
import secrets
import socket
import sys
import threading
import time
import warnings
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from translation import Translator, Unavailable

ORIGINS = {
    "codex": {"app://-"},
    "claude": {"https://claude.ai", "https://app.claude.ai", "https://claude.com", "app://localhost"},
}
HINTS = set(
    "Lean Python Codex Gemini Claude Chrome Git Linux Windows Rust Node Zotero LaTeX Markdown TypeScript Obsidian JavaScript DeepSeek ChatGPT GitHub OpenAI Google Anthropic MCP API CSS HTML JSON SQL React Docker PowerShell Kotlin Swift Android iOS macOS CMake".split()
)
MODEL_FILES = (
    "encoder_model_quantized.onnx",
    "decoder_model_merged_quantized.onnx",
    "source.spm",
    "target.spm",
    "vocab.json",
)
MAX_BODY = 48000
ID = re.compile(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}", re.I)


def ensure(cond, status=400):
    if not cond:
        raise Unavailable(status)


def unique_object(items):
    result = {}
    for k, v in items:
        ensure(k not in result)
        result[k] = v
    return result


class Bridge:
    def __init__(self, app, voice_key=None, deepseek_key=None, offline_dir=None, voice_factory=None):
        if app not in ORIGINS or (app == "codex" and (deepseek_key or offline_dir)):
            raise ValueError("Invalid client or translation profile")
        self.app = app
        self.voice_key = voice_key
        self.voice_factory = voice_factory
        self.translator = Translator(deepseek_key, offline_dir) if deepseek_key or offline_dir else None
        self.features = {
            "voice": bool(voice_key),
            "deepseek": bool(deepseek_key),
            "offline": bool(offline_dir),
        }
        self.code = secrets.token_urlsafe(24)
        self.created = time.monotonic()
        self.guard = threading.RLock()
        self.session_key = None
        self.origin = None
        self.voice = None
        self.voice_id = None
        self.stream_bytes = 0
        self.used = set()
        self.ended = False
        self.last = time.monotonic()
        self.busy = threading.BoundedSemaphore(2)

    def cancel(self):
        with self.guard:
            if self.voice is not None:
                self.voice.cancelled.set()
            self.voice = None
            self.voice_id = None

    def close(self):
        with self.guard:
            self.cancel()
            self.session_key = self.code = None
            self.ended = True

    def maintain(self):
        with self.guard:
            now = time.monotonic()
            if self.voice and (now - self.voice.progress > 15 or now - self.started > 3630):
                self.cancel()
            if not self.session_key and now - self.created > 300:
                self.close()
            if self.session_key and (now - self.last > 7200 or now - self.created > 43200):
                self.close()

    def authorize(self, route, origin, secret):
        with self.guard:
            self.maintain()
            ensure(not self.ended and origin in ORIGINS[self.app], 403)
            expected = self.code if route == "pair" else self.session_key
            ensure(
                expected is not None
                and isinstance(secret, str)
                and secret.isascii()
                and hmac.compare_digest(expected, secret),
                403,
            )
            ensure(route == "pair" or origin == self.origin, 403)

    def pair(self, origin, code, body):
        with self.guard:
            self.authorize("pair", origin, code)
            ensure(body == {"client": self.app})
            self.origin = origin
            self.code = None
            self.session_key = secrets.token_urlsafe(32)
            self.last = time.monotonic()
            return {"session": self.session_key, "client": self.app, **self.features}

    def audio(self, packet):
        with self.guard:
            ensure(bool(self.voice_key) and not self.ended, 403)
            op = packet.get("op")
            sid = packet.get("id")
            ensure(isinstance(sid, str) and ID.fullmatch(sid))
            ensure(op in ("start", "stream", "status", "stop", "cancel"))
            allowed = {"op", "id"} | (
                {"hints"} if op == "start" else {"seq", "pcm"} if op == "stream" else set()
            )
            ensure(set(packet) <= allowed)
            if op == "start":
                ensure(self.voice is None and sid not in self.used, 409)
                hints = packet.get("hints", [])
                ensure(
                    isinstance(hints, list)
                    and len(hints) <= 24
                    and all(isinstance(h, str) and h in HINTS for h in hints)
                )
                if self.voice_factory is None:
                    from google_live import Session

                    self.voice_factory = Session
                self.voice = self.voice_factory(hints, self.voice_key)
                self.started = time.monotonic()
                self.stream_bytes = 0
                self.voice_id = sid
                self.used.add(sid)
            ensure(self.voice and sid == self.voice_id, 409)
            if op == "stream":
                ensure(
                    type(packet.get("seq")) is int
                    and packet["seq"] >= 0
                    and isinstance(packet.get("pcm"), str)
                    and 1 <= len(packet["pcm"]) <= 43700
                )
                try:
                    length = len(base64.b64decode(packet["pcm"], validate=True))
                except ValueError:
                    raise Unavailable(400) from None
                ensure(0 < length <= 32768 and length % 2 == 0)
                self.stream_bytes += length
                if self.stream_bytes > 3600 * 32000:
                    self.cancel()
                    raise Unavailable(413)
            self.last = time.monotonic()
            try:
                result = self.voice.answer(packet)
                if result.get("phase") in ("final", "cancelled", "error"):
                    self.cancel()
                return {**result, "provider": "google"}
            except Exception:
                self.cancel()
                raise Unavailable(409) from None


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "RGBY"
    sys_version = ""

    def setup(self):
        super().setup()
        self.connection.settimeout(12)

    def log_message(self, *args):
        pass

    def finish(self):
        # When declining a POST before reading its body, a close with unread
        # bytes can reset the connection on Windows and hide the 4xx response.
        # Signal EOF first, then discard at most one bounded body for 150 ms.
        if getattr(self, "rejected", False):
            try:
                self.wfile.flush()
                self.connection.shutdown(socket.SHUT_WR)
                remaining = MAX_BODY + 1024
                deadline = time.monotonic() + 0.15
                while remaining > 0:
                    limit = deadline - time.monotonic()
                    if limit <= 0:
                        break
                    self.connection.settimeout(limit)
                    data = self.connection.recv(min(remaining, 8192))
                    if not data:
                        break
                    remaining -= len(data)
            except OSError:
                pass
        super().finish()

    def check(self):
        ensure(
            self.client_address[0] == "127.0.0.1"
            and self.headers.get_all("Host") == [self.server.host],
            403,
        )
        origins = self.headers.get_all("Origin", [])
        ensure(len(origins) == 1 and origins[0] in ORIGINS[self.server.bridge.app], 403)
        ensure(self.path in ("/pair", "/voice", "/translate", "/disconnect"), 404)
        self.origin = origins[0]
        return self.path[1:]

    def headers_for(self, status, ctype="application/json", length=0, delay=0):
        self.rejected = status >= 400
        self.send_response(status)
        if getattr(self, "origin", None):
            self.send_header("Access-Control-Allow-Origin", self.origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-RGBY-Session")
            if self.headers.get("Access-Control-Request-Private-Network") == "true":
                self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        if length is not None:
            self.send_header("Content-Length", str(length))
        if delay:
            self.send_header("Retry-After", str(delay))
        self.end_headers()

    def do_OPTIONS(self):
        try:
            self.check()
            ensure(self.headers.get("Access-Control-Request-Method") == "POST", 405)
            self.headers_for(204)
        except Unavailable as exc:
            self.headers_for(exc.status)

    def do_POST(self):
        bridge = self.server.bridge
        started = False
        try:
            route = self.check()
            tokens = self.headers.get_all("X-RGBY-Session", [])
            ensure(len(tokens) == 1, 403)
            bridge.authorize(route, self.origin, tokens[0])
            ensure(
                self.headers.get_content_type() == "application/json"
                and not self.headers.get("Transfer-Encoding"),
                415,
            )
            lengths = self.headers.get_all("Content-Length", [])
            ensure(
                len(lengths) == 1
                and re.fullmatch(r"\d{1,5}", lengths[0])
                and 1 <= int(lengths[0]) <= MAX_BODY,
                413,
            )
            payload = self.rfile.read(int(lengths[0]))
            ensure(len(payload) == int(lengths[0]))
            packet = json.loads(payload.decode("utf-8"), object_pairs_hook=unique_object)
            ensure(isinstance(packet, dict))
            bridge.authorize(route, self.origin, tokens[0])
            if route == "pair":
                response = bridge.pair(self.origin, tokens[0], packet)
            elif route == "disconnect":
                ensure(not packet)
                bridge.close()
                response = {"closed": True}
            elif route == "voice":
                response = bridge.audio(packet)
            else:
                ensure(bridge.translator and set(packet) == {"text"}, 403)
                ensure(bridge.busy.acquire(blocking=False), 429)
                try:
                    bridge.last = time.monotonic()
                    gen = bridge.translator.stream(packet["text"])
                    try:
                        first = next(gen)
                        self.headers_for(200, "application/x-ndjson", None)
                        started = True
                        self.wfile.write((json.dumps({"part": first}) + "\n").encode())
                        for part in gen:
                            if bridge.ended:
                                return
                            self.wfile.write((json.dumps({"part": part}) + "\n").encode())
                        self.wfile.write(b'{"done":true}\n')
                    finally:
                        gen.close()
                finally:
                    bridge.busy.release()
                return
            data = json.dumps(response, ensure_ascii=True).encode()
            self.headers_for(200, length=len(data))
            started = True
            self.wfile.write(data)
        except Unavailable as exc:
            if not started:
                self.headers_for(exc.status, delay=exc.delay)
        except (ValueError, UnicodeError, RecursionError, TypeError):
            if not started:
                self.headers_for(400)
        except OSError:
            return
        except Exception:
            if not started:
                self.headers_for(503)


class LocalServer(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False

    def __init__(self, bridge):
        self.bridge = bridge
        super().__init__(("127.0.0.1", 0), Handler)
        self.host = "127.0.0.1:" + str(self.server_port)
        self.timeout = 1

    def handle_error(self, *args):
        pass

    def run(self):
        try:
            while not self.bridge.ended:
                self.handle_request()
                self.bridge.maintain()
        finally:
            self.bridge.close()


def ask(name):
    key = os.environ.pop("RGBY_" + name + "_API_KEY", "")
    if not key:
        if not sys.stdin.isatty():
            raise SystemExit(
                "Supply the key in an interactive terminal or dedicated environment variable."
            )
        with warnings.catch_warnings():
            warnings.simplefilter("error", getpass.GetPassWarning)
            try:
                key = getpass.getpass(name + " API key (hidden; never paste this key in the app): ")
            except getpass.GetPassWarning:
                raise SystemExit("A terminal with hidden input is required.") from None
    if not re.fullmatch(r"[!-~]{8,512}", key):
        raise SystemExit("Missing or invalid API key.")
    return key


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--client", choices=tuple(ORIGINS), required=True)
    parser.add_argument("--voice", action="store_true", help="Google cloud dictation on a user gesture")
    parser.add_argument(
        "--deepseek",
        action="store_true",
        help="Claude only: translate selected new visible status summaries",
    )
    parser.add_argument(
        "--offline-dir", type=Path, help="Claude only: directory with your own compatible model files"
    )
    options = parser.parse_args()
    if not (options.voice or options.deepseek or options.offline_dir):
        parser.error("Select a feature; nothing starts implicitly.")
    if options.client != "claude" and (options.deepseek or options.offline_dir):
        parser.error("Translation requires --client claude")
    if options.offline_dir:
        if (
            not options.offline_dir.is_absolute()
            or str(options.offline_dir).startswith(("//", "\\\\"))
            or not all((options.offline_dir / n).is_file() for n in MODEL_FILES)
        ):
            parser.error("Incomplete local model directory (see guide).")
    if options.voice:
        try:
            from google.genai import types

            types.AudioTranscriptionConfig(mode="SMART", custom_vocabulary=["Python"])
        except (ImportError, AttributeError, ValueError):
            raise SystemExit(
                "Install the compatible google-genai SDK listed in requirements-voice.txt."
            ) from None
    logging.disable(logging.CRITICAL)
    print("RGBY-x | " + options.client + " | local session only. Close this terminal to stop.")
    if options.voice:
        print(
            "Voice sends microphone audio to Google only after activation. Provider charges may apply."
        )
    if options.deepseek:
        print(
            "Translation sends eligible, visible English status text to DeepSeek. Provider charges may apply."
        )
    if options.offline_dir:
        print("Local translation only uses the model folder you specified.")
    bridge = Bridge(
        options.client,
        ask("GOOGLE") if options.voice else None,
        ask("DEEPSEEK") if options.deepseek else None,
        options.offline_dir,
    )
    with LocalServer(bridge) as server:
        print("Pair in the RGBY services dialog within five minutes. Do not share this one-time code:")
        print(str(server.server_port) + ":" + bridge.code, flush=True)
        try:
            server.run()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
