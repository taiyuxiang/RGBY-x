"""Offline exercise: installed SDK types, accelerated PCM, deterministic server messages."""

import asyncio
import base64
import importlib.util
import struct
import threading
import types
from pathlib import Path
from unittest.mock import patch

from google.genai import types as gt

r = Path(__file__).resolve().parent


def module(path):
    spec = importlib.util.spec_from_file_location("candidate", path)
    g = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(g)
    return g


g = module(r.parent / "services/google_live.py")


def msg(text=None, final=False, finished=None, go=False):
    if go:
        return gt.LiveServerMessage(go_away=gt.LiveServerGoAway(time_left="5s"))
    key = "input_transcription" if final else "interim_input_transcription"
    data = gt.Transcription(text=text, finished=finished)
    return gt.LiveServerMessage(server_content=gt.LiveServerContent(**{key: data}))


class FakeLive:
    def __init__(self, client, num):
        self.c = client
        self.num = num
        self.kind = client.modes.get(num, "ok")
        self.queue = asyncio.Queue()
        self.count = 0
        self.ended = 0

    async def __aenter__(self):
        if self.kind == "denied":
            raise RuntimeError("403: forbidden")
        return self

    async def __aexit__(self, *args):
        pass

    async def send_realtime_input(self, **msgargs):
        if "audio" in msgargs:
            a = msgargs["audio"]
            assert a.mime_type == "audio/pcm;rate=16000"
            self.c.received.append(a.data)
            self.count += 1
            if self.count == 1 and self.kind not in ("noText", "noTurn", "silent"):
                await self.queue.put(msg("正在理解第%d段。" % self.num))
            if self.count == 3 and self.kind == "early":
                await self.queue.put(msg("第%d段。" % self.num, True, True))
            if self.count == 3 and self.kind == "interrupted":
                await self.queue.put(None)
            if self.count == 3 and self.kind == "network":
                await self.queue.put(ConnectionError("offline"))
            if self.count == 3 and self.kind == "noTurn":
                await self.queue.put(None)
            if self.count == 3 and self.kind == "goaway":
                await self.queue.put(msg(go=True))
            if self.count == 3 and self.kind == "unstable":
                await self.queue.put(msg("这是实测样例。" * 21))
                await self.queue.put(msg("末尾"))
            if self.count == 3 and self.kind == "partial":
                await self.queue.put(msg("第", True, False))
            if self.count == 3 and self.kind == "throttle":
                await self.queue.put(RuntimeError("quota 429"))
        elif "activity_end" in msgargs:
            self.ended += 1
            assert self.ended == 1
            if self.kind == "noText":
                await self.queue.put(None)
            elif self.kind == "timeout":
                await self.queue.put(TimeoutError())
            elif self.kind == "english":
                await self.queue.put(msg("Test", True, True))
            elif self.kind == "unstable":
                await self.queue.put(msg("末尾", True, True))
            elif self.kind == "silent":
                await self.queue.put(msg("  ", True, True))
            elif self.kind == "blank":
                await self.queue.put(msg("", True, None))
            else:
                await self.queue.put(msg("第%d段。" % self.num, True, True))
        else:
            assert "activity_start" in msgargs
        await asyncio.sleep(0)

    async def receive(self):
        while True:
            data = await self.queue.get()
            if data is None:
                return
            if isinstance(data, Exception):
                raise data
            yield data


class Client:
    def __init__(self, modes):
        self.modes = modes
        self.turns = []
        self.received = []
        self.aio = types.SimpleNamespace(live=self, aclose=self.aclose)

    def connect(self, model, config):
        assert model == g.MODEL and config.realtime_input_config.automatic_activity_detection.disabled
        assert config.input_audio_transcription.mode == "SMART"
        t = FakeLive(self, len(self.turns) + 1)
        self.turns.append(t)
        assert len(self.turns) < 100
        return t

    async def aclose(self):
        pass

    def close(self):
        pass


async def run(case, modes, count=10, quiet=False, expect_error=None):
    global g
    g = module(r.parent / "services" / "google_live.py")
    c = Client(modes)
    g.new_client = lambda _key: c
    with patch.object(threading.Thread, "start", lambda s: None):
        session = g.Session([], None)
    frames = [
        struct.pack("<I", k) + (b"\x00\x00" if quiet and k % 400 >= 352 else b"\x00\x10") * 2046
        for k in range(count)
    ]

    async def next_audio():
        await asyncio.sleep(0)
        if session.seq < count:
            m = dict(
                op="stream", seq=session.seq, pcm=base64.b64encode(frames[session.seq]).decode("ascii")
            )
            rep = session.answer(m)
            assert rep["seq"] == m["seq"] + 1
        else:
            session.answer({"op": "stop"})
        return session.frames.get_nowait()

    session.next_audio = next_audio
    error = None
    try:
        await asyncio.wait_for(session.process(), 18)
    except Exception as e:
        error = g.error_kind(e)
        if error != expect_error:
            raise
    assert error == expect_error, (case, error, expect_error)
    if not error:
        assert session.phase == "final"
        assert session.spent == len(frames) * 4096
        assert len(c.received) == len(frames) and c.received == frames, (
            "skipped, reordered or repeated PCM"
        )
        assert session.closed
    text = session.text
    print(
        case,
        "seconds",
        round(count * 0.128, 1),
        "turns",
        len(c.turns),
        "sent",
        len(c.received),
        "phase",
        error or session.phase,
        "chars",
        len(text),
        "partial",
        getattr(session, "partial", False),
        flush=True,
    )
    return text, c, session


async def checks():
    for quiet in [True, False]:
        x, c, s = await run("pauses" if quiet else "continuous", {}, 28125, quiet)
        assert x == "".join("第%d段。" % i for i in range(1, len(c.turns) + 1))
        assert len(c.turns) > 45 if quiet else len(c.turns) == 45
        assert s.spent == 3600 * 32000 and not s.partial
        print(
            "PASS: 28,125 frames in order, one final with every segment, no microphone and no network"
        )
    for first, expected in [
        ("denied", "access"),
        ("throttle", "limit"),
        ("noTurn", "interrupted"),
        ("noText", "interrupted"),
        ("silent", "empty"),
    ]:
        await run(first, {1: first}, expect_error=expected)
    for first in ["blank", "interrupted", "network", "unstable", "timeout"]:
        text, client, s = await run(first, {1: first})
        assert text and s.partial
    for first in ["early", "goaway", "partial"]:
        text, client, s = await run(first, {1: first})
        assert text and not s.partial


asyncio.run(checks())
