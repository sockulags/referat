"""Mötesläget: livetranskribering av ljud som värden matar in.

Referat spelar in mötet själv (mikrofon och systemljud, mixat) och matar
motorn med 16 kHz mono PCM. Motorn skriver ut det med samma teknik som
dikteringens liveläge: ljudet efter det som redan låsts transkriberas om med
jämna mellanrum, och en fras låses när den följs av verklig tystnad. Låst
text ändras aldrig; den ännu inte låsta svansen skickas som förhandsvisning.

Skillnader mot dikteringen:

- Tiderna räknas från inspelningens början, inte från senaste låsningen.
- Modellen tas med låg prioritet. En diktering som väntar går före, och
  mötesljudet buffras under tiden och skrivs ut i efterhand. Inget hoppas
  över.
- Ett pass läser som mest WINDOW_S sekunder. Ligger mer ljud och väntar,
  eller pratar någon länge utan paus, låses frasen som slutar en bit före
  fönstrets slut ändå. Så kommer texten ikapp efter en diktering, och en
  lång monolog blir inte hängande som förhandsvisning.
- Tiderna kommer från orden (word_timestamps), och ett segment delas vid
  varje meningsslut. Whispers egna segmenttider är grövre, och ett segment
  kan annars bli en halv minut långt när motorn kommer ikapp.
- Vid stopp skrivs svansen ut och låses innan stoppet är klart.
"""

import logging
import threading
import time
from dataclasses import dataclass, field

import numpy as np

from viska.audio import SAMPLE_RATE
from viska.stream import SILENCE_RMS

log = logging.getLogger(__name__)

# Längsta ljud per pass. Whisper arbetar i fönster om 30 sekunder.
WINDOW_S = 20.0
FRAME_10MS = SAMPLE_RATE // 100
FORCE_MARGIN_S = 2.0
MIN_AUDIO_S = 0.6
QUIET_PEAK = 0.003
SENTENCE_END = (".", "!", "?", "…")
# Ordens sluttider ligger ofta en bit före ljudets slut. Pausen efter den
# sista meningen i fönstret söks så här långt efter ordet.
END_SLACK_S = 0.8
# Paus som räcker efter ett meningsslut. I ett samtal är ett andetag mellan
# två meningar ofta bara så här långt; tystnaden mäts, så snittet hamnar
# aldrig i ett ord.
SENTENCE_PAUSE_S = 0.2


@dataclass
class Piece:
    """En mening (eller ett segment utan ord), med tider i fönstret."""

    text: str
    start: float
    end: float
    words: list = field(default_factory=list, compare=False)


def word_times(words, text, offset):
    """Map timed fragments to the displayed words, without inventing boundaries."""
    if not words:
        return []
    expected = text.split()
    if [w.word.strip() for w in words] == expected:
        return [[round(offset + w.start, 3), round(offset + w.end, 3)] for w in words]

    # Whisper can split a single displayed word, e.g. " 25", "-", "30".
    # Join only contiguous fragments and verify the entire sentence afterwards.
    tokens, times = [], []
    for w in words:
        token = w.word.strip()
        if not token:
            return []
        end = round(offset + w.end, 3)
        if not tokens or w.word[0].isspace():
            tokens.append(token)
            times.append([round(offset + w.start, 3), end])
        else:
            tokens[-1] += token
            times[-1][1] = end
    return times if tokens == expected else []


def sentences(segments) -> list[Piece]:
    """Segmenten delade vid varje meningsslut, med tider från orden. Ett
    segment utan ord (word_timestamps av) blir en bit som det är."""
    pieces = []
    for s in segments:
        words = getattr(s, "words", None)
        if not words:
            pieces.append(Piece(s.text.strip(), s.start, s.end))
            continue
        current = []
        for w in words:
            current.append(w)
            if w.word.rstrip().endswith(SENTENCE_END):
                pieces.append(_piece(current))
                current = []
        if current:
            pieces.append(_piece(current))
    return pieces


def _piece(words) -> Piece:
    return Piece("".join(w.word for w in words).strip(), words[0].start, words[-1].end, words)


def sound_start(audio: np.ndarray, start_s: float, end_s: float) -> float:
    """Där ljudet börjar, från start_s. Efter en paus lägger Whisper ofta
    första ordets start en bit in i tystnaden."""
    step = FRAME_10MS
    first = int(start_s * SAMPLE_RATE) // step
    last = min(int(end_s * SAMPLE_RATE), len(audio)) // step
    if last <= first:
        return start_s
    frames = audio[first * step : last * step].reshape(-1, step)
    loud = np.nonzero(np.sqrt(np.mean(frames**2, axis=1)) >= SILENCE_RMS)[0]
    return (first + loud[0]) * step / SAMPLE_RATE if len(loud) else start_s


def pause_after(audio: np.ndarray, end_s: float, pause_s: float, until_s: float) -> float | None:
    """Var den första pausen om minst pause_s sekunder börjar, någonstans
    mellan end_s och until_s. None om det inte finns någon där."""
    step = FRAME_10MS
    need = max(1, round(pause_s * SAMPLE_RATE / step))
    first = int(end_s * SAMPLE_RATE) // step
    last = min(int(until_s * SAMPLE_RATE), len(audio)) // step
    if last - first < need:
        return None
    frames = audio[first * step : last * step].reshape(-1, step)
    quiet = np.sqrt(np.mean(frames**2, axis=1)) < SILENCE_RMS
    run = 0
    for i, q in enumerate(quiet):
        run = run + 1 if q else 0
        if run == need:
            return (first + i - need + 1) * step / SAMPLE_RATE
    return None


class FedAudio:
    """Ljudet värden matat in, som float32. Det som låsts kan släppas, så att
    ett långt möte inte ligger kvar i minnet."""

    def __init__(self):
        self._lock = threading.Lock()
        self._chunks: list[np.ndarray] = []
        self._first_frame = 0
        self._frames = 0

    @property
    def frames(self) -> int:
        with self._lock:
            return self._frames

    def feed(self, samples: np.ndarray) -> None:
        if len(samples) == 0:
            return
        with self._lock:
            self._chunks.append(samples)
            self._frames += len(samples)

    def read(self, start: int, max_frames: int | None = None) -> np.ndarray:
        """Från och med frame start (i hela inspelningen), som mest max_frames."""
        with self._lock:
            base = self._first_frame
            chunks = []
            remaining = None if max_frames is None else max_frames + max(0, start - base)
            for chunk in self._chunks:
                chunks.append(chunk)
                if remaining is not None:
                    remaining -= len(chunk)
                    if remaining <= 0:
                        break
        if not chunks:
            return np.zeros(0, dtype=np.float32)
        audio = np.concatenate(chunks)[max(0, start - base) :]
        return audio if max_frames is None else audio[:max_frames]

    def drop_before(self, frame: int) -> None:
        """Släpp hela bitar som slutar före frame."""
        with self._lock:
            while self._chunks and self._first_frame + len(self._chunks[0]) <= frame:
                self._first_frame += len(self._chunks.pop(0))


def pcm16_to_float(data: bytes) -> np.ndarray:
    """16-bitars PCM (little endian) som float32 i [-1, 1]."""
    if len(data) % 2:
        raise ValueError("PCM-datan har ett udda antal byte")
    return np.frombuffer(data, dtype="<i2").astype(np.float32) / 32768.0


class MeetingTranscription:
    """Ett mötes livetranskribering. on_segment(start, end, text, times) får varje
    låst fras med tider i sekunder från inspelningens början, i ordning.
    on_partial(text) får den ännu inte låsta svansen ("" när den är tom)."""

    def __init__(
        self,
        transcriber_for,
        language: str,
        on_segment,
        on_partial,
        on_failed=None,
        initial_prompt: str | None = None,
        interval_s: float = 1.0,
        commit_silence_s: float = 0.45,
    ):
        self._transcriber_for = transcriber_for
        self.transcriber = None
        self.language = language
        self.on_segment = on_segment
        self.on_partial = on_partial
        self.on_failed = on_failed
        self.initial_prompt = initial_prompt
        self.interval_s = interval_s
        self.commit_silence_s = commit_silence_s
        self.audio = FedAudio()
        self.locked_frames = 0
        self._last_pass_s = 0.0
        self._stop = threading.Event()
        self._commit_lock = threading.Lock()
        # At most one uncommitted, full-quality pass, owned by this meeting.
        self._tail: tuple[tuple, np.ndarray, list[Piece]] | None = None
        self._thread = threading.Thread(target=self._run, daemon=True, name="viska-meeting")

    @property
    def behind_s(self) -> float:
        """Inmatat ljud som inte är låst än."""
        return max(0, self.audio.frames - self.locked_frames) / SAMPLE_RATE

    def start(self) -> None:
        self._thread.start()

    def feed(self, samples: np.ndarray) -> None:
        self.audio.feed(samples)

    def stop(self, join_timeout_s: float = 120.0) -> float:
        """Stoppa, skriv ut svansen och lås den. Returnerar inspelningens längd
        i sekunder."""
        self._stop.set()
        if self._thread.ident is not None:
            self._thread.join(timeout=join_timeout_s)
        if self._thread.is_alive():
            log.warning("Mötesarbetaren svarar inte – svansen skrivs ut ändå")
        with self._commit_lock:
            self._flush()
        return self.audio.frames / SAMPLE_RATE

    def abort(self) -> None:
        """Stoppa utan att skriva ut svansen (motorn avslutas)."""
        self._stop.set()


    def _model(self):
        if self.transcriber is None:
            self.transcriber = self._transcriber_for(self.language)
        return self.transcriber

    def _run(self) -> None:
        try:
            self._model()
        except Exception as e:
            log.exception("Mötets modell kunde inte laddas")
            if self.on_failed:
                self.on_failed(str(e))
            return
        # A complete window needs no more audio. Drain it immediately after
        # a long dictation, yielding the model between windows.
        while True:
            delay = 0 if self.behind_s >= WINDOW_S else max(self.interval_s, self._last_pass_s)
            if self._stop.wait(delay):
                return
            t0 = time.perf_counter()
            try:
                self._pass()
            except Exception:
                log.exception("Mötespasset misslyckades")
                if self.on_failed:
                    self.on_failed("Mötespasset misslyckades")
                return
            finally:
                self._last_pass_s = time.perf_counter() - t0

    def _pass(self) -> None:
        self._window(final=False)

    def _flush(self) -> None:
        """Svansen, fönster för fönster, tills allt inmatat ljud är låst."""
        while self.audio.frames > self.locked_frames:
            self._window(final=True)
        self._tail = None
        self._partial("")

    def _window(self, final: bool) -> None:
        """Ett pass över ljudet efter det som låsts. final är stoppet: det
        sista fönstret låses helt, och inget avbryts av stoppflaggan."""
        start = self.locked_frames
        window = int(WINDOW_S * SAMPLE_RATE)
        audio = self.audio.read(start, window)
        full = len(audio) >= window
        last = final and not full
        if not last and len(audio) < int(MIN_AUDIO_S * SAMPLE_RATE):
            return
        pieces = []
        key = None
        if len(audio) and float(np.abs(audio).max()) >= QUIET_PEAK:
            model = self._model()
            prompt = self.initial_prompt if self.initial_prompt is not None else model.initial_prompt
            key = (start, model, self.language, prompt, model.beam_size)
            tail = self._tail
            if tail is not None and key == tail[0] and np.array_equal(audio, tail[1]):
                if not final:
                    return  # The same partial was already shown.
                pieces = tail[2]
            else:
                pieces = sentences(model.transcribe_segments(
                    audio, self.language, initial_prompt=prompt,
                    low_priority=True, word_timestamps=True,
                ))
        elif not full and not last:
            return  # tyst och inte fullt: vänta på mer ljud
        if final:
            self._lock(start, audio, pieces, full, last)
            return
        with self._commit_lock:
            if not self._stop.is_set():
                self._lock(start, audio, pieces, full, last)
            # If stop arrived during inference, only _flush may publish.
            # A committed prefix changes the next window, invalidating reuse.
            self._tail = (
                (key, audio.copy(), pieces)
                if key is not None and start == self.locked_frames else None
            )

    def _lock(self, start: int, audio: np.ndarray, pieces: list[Piece], full: bool, last: bool) -> None:
        offset = start / SAMPLE_RATE
        length = len(audio) / SAMPLE_RATE
        latest = length - FORCE_MARGIN_S
        count, cut = 0, 0.0
        for i, p in enumerate(pieces):
            if last:
                break
            until = pieces[i + 1].start if i + 1 < len(pieces) else p.end + END_SLACK_S
            needed = SENTENCE_PAUSE_S if p.text.endswith(SENTENCE_END) else self.commit_silence_s
            pause = pause_after(audio, p.end, needed, until + needed)
            if pause is not None:
                count, cut = i + 1, pause
            elif full and p.end <= latest:
                count, cut = i + 1, p.end
        locked = list(pieces) if last else pieces[:count]
        force_window_cut = full and not locked
        if force_window_cut:
            locked = list(pieces)
            cut = pieces[-1].end if pieces else 0.0
        for i, p in enumerate(locked):
            # Word timestamps can end in the middle of the final syllable.
            # Extend at most to the measured pause, never into the next word.
            limit = min(p.end + END_SLACK_S, pieces[i + 1].start) if i + 1 < len(pieces) else p.end + END_SLACK_S
            end = pause_after(audio, p.end, SENTENCE_PAUSE_S, limit + SENTENCE_PAUSE_S)
            end = min(length, max(p.end, end or p.end))
            self._emit(offset + sound_start(audio, p.start, end), offset + end, p.text, word_times(p.words, p.text, offset))
        forced = start + len(audio) - int(FORCE_MARGIN_S * SAMPLE_RATE)
        if last:
            self._advance(start + len(audio))
        elif locked and cut > 0:
            self._advance(start + int(cut * SAMPLE_RATE))
        elif full:
            self._advance(forced)
        tail = " ".join(" ".join(p.text.split()) for p in pieces[len(locked) :])
        self._partial(tail)

    def _advance(self, frame: int) -> None:
        if frame > self.locked_frames:
            self.locked_frames = frame
            self.audio.drop_before(frame)

    def _emit(self, start_s: float, end_s: float, text: str, times: list) -> None:
        text = " ".join(text.split())
        if not text:
            return
        try:
            self.on_segment(round(start_s, 2), round(end_s, 2), text, times)
        except Exception:
            log.exception("on_segment misslyckades")

    def _partial(self, text: str) -> None:
        try:
            self.on_partial(text)
        except Exception:
            log.exception("on_partial misslyckades")
