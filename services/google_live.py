"""One bounded microphone session. No draft, chat, audio, or returned text is written to disk."""

import asyncio
import base64
import queue
import re
import threading
import time

MODEL = "gemini-transcribe-live-1"

APIV = "v1beta"
RATE = 32000


class VoiceError(Exception):
    pass


def clean_terms(items):
    terms = {}
    for item in (items if isinstance(items, list) else [])[:48]:
        if (
            isinstance(item, str)
            and re.fullmatch(r"[A-Za-z][A-Za-z0-9]{1,25}", item)
            and not re.search(r"(?i)(?:^AIza|^AQAb|secret|password|token|authkey)", item)
        ):
            terms.setdefault(item.lower(), item)
    return list(terms.values())[:32]


def new_client(key):
    from google import genai
    from google.genai import types

    if not key:
        raise VoiceError("no_key")
    return genai.Client(
        api_key=key,
        vertexai=False,
        http_options=types.HttpOptions(
            api_version=APIV, base_url="https://generativelanguage.googleapis.com/"
        ),
    )


def config(terms):
    from google.genai import types as t

    return t.LiveConnectConfig(
        response_modalities=["TEXT"],
        realtime_input_config=t.RealtimeInputConfig(
            automatic_activity_detection=t.AutomaticActivityDetection(disabled=True)
        ),
        input_audio_transcription=t.AudioTranscriptionConfig(
            mode="SMART", language_codes=[], custom_vocabulary=clean_terms(terms) or None
        ),
    )


def error_kind(e):
    if isinstance(e, VoiceError):
        return str(e)
    if isinstance(e, TimeoutError):
        return "timeout"
    s = str(e).lower()
    if any(k in s for k in ("quota", "exhaust", "429", "rate limit", "billing", "balance")):
        return "limit"
    if any(
        k in s
        for k in (
            "forbidden",
            "invalid api key",
            "api key not valid",
            "authenticat",
            "permission denied",
            "403",
            "401",
            "unauthorized",
        )
    ):
        return "access"
    if any(
        k in s
        for k in (
            "unsupported",
            "unknown field",
            "unknown name",
            "invalid argument",
            "1007",
            "invalid_argument",
        )
    ):
        return "config"
    if any(k in s for k in ("not found", "404", "model is not")):
        return "model"
    return "network"


# One microphone capture can span several independent, non-overlapping SMART turns.
# No local recording, automatic provider switching or audio replay.
READ_NEXT = object()
SOFT_CUT = 45 * RATE
HARD_CUT = 80 * RATE
QUIET_CUT = int(0.38 * RATE)


def join_words(prefix, part):
    part = part.strip()
    if not prefix or not part:
        return prefix or part
    # Joining two English words must not create a third word. Leave Chinese
    # punctuation alone, including the common English-to-Chinese transition.
    space = (
        prefix[-1].isascii()
        and prefix[-1] not in " \t\n/\\-([{_"
        and part[0].isascii()
        and part[0].isalnum()
    )
    return prefix + (" " if space else "") + part


def collapsed(before, after):
    # A blank/near-empty answer after a long visible utterance must not remove
    # that utterance. Ordinary SMART corrections may legitimately shorten it.
    return len(before) - len(after) >= 32 and len(after) * 2 < len(before)


class Utterance:
    def __init__(self, parent, prefix):
        self.parent = parent
        self.prefix = prefix
        self.preview = ""
        self.peak = ""
        self.result = None
        self.draining = False
        self.sent = 0
        self.quiet = 0

    def update(self, text, final=False):
        text = (text or "").strip()
        if not text or collapsed(self.peak, text):
            if not final:
                return
            if self.preview:
                self.parent.partial = True
            text = self.preview
        if len(text) > len(self.peak):
            self.peak = text
        if text:
            self.preview = text
        if final:
            self.result = text
        self.parent.text = join_words(self.prefix, text)

    def cut(self, data):
        self.sent += len(data)
        if self.sent < SOFT_CUT:
            return False
        # Split preferentially at a quiet pause. Never discard silence or quiet
        # speech: this decision is made only AFTER the samples have been sent.
        samples = memoryview(data).cast("h")
        quiet = sum(n * n for n in samples) < (300**2) * len(samples)
        self.quiet = self.quiet + len(data) if quiet else 0
        return self.quiet >= QUIET_CUT or self.sent >= HARD_CUT


class Session:
    def __init__(self, hints, key):
        self.api_key = key
        self.hints = clean_terms(hints)
        self.frames = queue.Queue(maxsize=220)
        self.cancelled = threading.Event()
        self.phase = "starting"
        self.text = ""
        self.reason = ""
        self.seq = 0
        self.closed = False
        self.spent = 0
        self.previews = 0
        self.finals = 0
        self.partial = False
        self.pending = READ_NEXT
        self.progress = time.monotonic()
        self.worker = threading.Thread(target=self.run, daemon=True)
        self.worker.start()

    def answer(self, m):
        self.progress = time.monotonic()
        op = m.get("op")
        if op == "cancel":
            self.cancelled.set()
            return {"phase": "cancelled", "text": "", "seq": self.seq}
        if self.phase not in ("final", "error"):
            if op == "stream":
                if self.closed or self.seq != m.get("seq"):
                    raise VoiceError("sequence")
                frame = base64.b64decode(m["pcm"], validate=True)
                if not 0 < len(frame) <= 32768 or len(frame) % 2:
                    raise VoiceError("audio")
                self.frames.put_nowait(frame)
                self.seq += 1
            elif op == "stop" and not self.closed:
                self.frames.put_nowait(None)
                self.closed = True
        return {
            "phase": self.phase,
            "seq": self.seq,
            "text": self.text,
            "reason": self.reason,
            "partial": self.partial,
        }

    async def read_turn(self, session, u):
        async for msg in session.receive():
            if self.cancelled.is_set():
                raise VoiceError("cancelled")
            if getattr(msg, "go_away", None) is not None:
                u.draining = True
            body = msg.server_content
            if body is None:
                continue
            # SMART interim text is a replacement for this utterance, not a
            # delta and not a replacement for prior, completed connections.
            interim = body.interim_input_transcription
            if interim and interim.text:
                u.update(interim.text)
                self.previews += 1
            final = body.input_transcription
            if final is not None:
                if getattr(final, "finished", None) is False:
                    u.update(final.text)
                    continue
                u.update(final.text, True)
                self.finals += 1
                return
        raise VoiceError("interrupted")

    async def next_audio(self):
        while True:
            if self.cancelled.is_set():
                raise VoiceError("cancelled")
            if time.monotonic() - self.progress > 14:
                raise VoiceError("timeout")
            try:
                return self.frames.get_nowait()
            except queue.Empty:
                await asyncio.sleep(0.018)

    async def segment(self, client, u):
        from google.genai import types

        async with client.aio.live.connect(model=MODEL, config=config(self.hints)) as live:
            if self.cancelled.is_set():
                raise VoiceError("cancelled")
            self.phase = "recording"
            await live.send_realtime_input(activity_start=types.ActivityStart())
            reader = asyncio.create_task(self.read_turn(live, u))
            try:
                while self.pending is not None:
                    if self.cancelled.is_set():
                        raise VoiceError("cancelled")
                    # If the provider ended the turn before we asked, keep the
                    # unconsumed frame for the next connection. Do NOT cancel.
                    if reader.done() or (u.draining and u.sent):
                        break
                    data = self.pending
                    self.pending = READ_NEXT
                    await live.send_realtime_input(
                        audio=types.Blob(data=data, mime_type="audio/pcm;rate=16000")
                    )
                    self.spent += len(data)
                    if u.cut(data):
                        break
                    self.pending = await self.next_audio()
                if self.pending is None:
                    self.phase = "finishing"
                if not reader.done():
                    await live.send_realtime_input(activity_end=types.ActivityEnd())
                await asyncio.wait_for(reader, 26 if self.pending is None else 9)
            finally:
                reader.cancel()
                await asyncio.gather(reader, return_exceptions=True)

    async def process(self):
        self.pending = await self.next_audio()
        if self.pending is None:
            raise VoiceError("empty")
        client = new_client(self.api_key)
        prefix = ""
        try:
            while self.pending is not None:
                u = Utterance(self, prefix)
                try:
                    async with asyncio.timeout(120):
                        await self.segment(client, u)
                except Exception as exc:
                    if self.cancelled.is_set():
                        raise VoiceError("cancelled")
                    # Allow a clean rollover after a usable partial. Reconnect
                    # only for fresh audio, never replay a charged frame. A
                    # second failure without progress propagates to the UI.
                    if u.result is None:
                        if not u.preview or error_kind(exc) not in (
                            "interrupted",
                            "network",
                            "timeout",
                        ):
                            raise
                        self.partial = True
                if not u.sent:
                    raise VoiceError("interrupted")
                prefix = join_words(prefix, u.result if u.result is not None else u.preview)
                self.text = prefix
                if self.pending is READ_NEXT:
                    self.pending = await self.next_audio()
            if not prefix:
                raise VoiceError("empty")
            self.phase = "final"
        finally:
            await client.aio.aclose()
            client.close()

    def run(self):
        try:
            asyncio.run(self.process())
        except Exception as exc:
            if self.phase != "final":
                self.reason = error_kind(exc)
                self.phase = "error"
