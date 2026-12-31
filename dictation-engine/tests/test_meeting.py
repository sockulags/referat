"""Mötesläget: ljud som värden matar in skrivs ut live, med tider från
inspelningens början. Låst text ändras aldrig, en diktering går före och
mötet tappar inget ljud, och vid stopp skrivs svansen ut.

Modellen är en låtsasmodell som "hör" ljudet: varje yttrande i testljudet
har en egen nivå, och modellen ger ett segment per sammanhängande nivå med
de tider det har i ljudet den får."""

import base64
import threading
import time
from dataclasses import dataclass

import numpy as np
import pytest

from viska import stdio
from viska.audio import SAMPLE_RATE
from viska.gate import PriorityGate
from viska.meeting import FedAudio, MeetingTranscription, Piece, pcm16_to_float, sentences

FRAME = SAMPLE_RATE // 100  # 10 ms


@dataclass
class Word:
    word: str
    start: float
    end: float


@dataclass
class Segment:
    text: str
    start: float
    end: float
    words: list[Word] | None = None

    def with_words(self, end_early_s: float = 0.0, start_early_s: float = 0.0) -> "Segment":
        # Två ord per yttrande; det andra slutar meningen.
        start, end = max(0.0, self.start - start_early_s), self.end - end_early_s
        mid = round((self.start + end) / 2, 2)
        head, tail = self.text.split()
        words = [Word(f" {head}", start, mid), Word(f" {tail}", mid, end)]
        return Segment(self.text, start, end, words)


def level(i: int) -> float:
    return 0.02 * (i + 1)


def build(script: list[tuple[float, float]]) -> tuple[np.ndarray, list[tuple[float, float, str]]]:
    """Ljud med ett yttrande per (tal, paus efter), och facit (start, slut, text)."""
    parts, truth, t = [], [], 0.0
    for i, (talk, pause) in enumerate(script):
        n = int(talk * SAMPLE_RATE)
        tone = np.where(np.arange(n) % 2 == 0, level(i), -level(i)).astype(np.float32)
        parts += [tone, np.zeros(int(pause * SAMPLE_RATE), dtype=np.float32)]
        truth.append((t, t + talk, f"yttrande {i}."))
        t += talk + pause
    return np.concatenate(parts), truth


def hear(audio: np.ndarray) -> list[Segment]:
    """Ett segment per sammanhängande nivå, med tider i det här ljudet."""
    segments, current, start = [], None, 0
    frames = len(audio) // FRAME
    for f in range(frames + 1):
        if f < frames:
            rms = float(np.sqrt(np.mean(audio[f * FRAME : (f + 1) * FRAME] ** 2)))
            idx = round(rms / 0.02) - 1 if rms > 0.003 else None
        else:
            idx = None
        if idx != current:
            if current is not None:
                segments.append(Segment(f"yttrande {current}.", start / 100, f / 100))
            current, start = idx, f
    return segments


class FakeModel:
    def __init__(self, delay_s: float = 0.0):
        self.delay_s = delay_s

    def transcribe(self, audio, **_kwargs):
        if self.delay_s:
            time.sleep(self.delay_s)
        return iter(hear(audio)), None


class FakeTranscriber:
    beam_size = 1
    initial_prompt = ""

    def __init__(self, delay_s: float = 0.0, words_end_early_s: float = 0.0, words_start_early_s: float = 0.0):
        self.words_end_early_s = words_end_early_s
        self.words_start_early_s = words_start_early_s
        self.gate = PriorityGate()
        self._model = FakeModel(delay_s)
        self.calls = 0

    def transcribe_segments(
        self, audio, language, initial_prompt=None, beam_size=None, low_priority=False, word_timestamps=False
    ):
        self.calls += 1
        with self.gate.low() if low_priority else self.gate.high():
            segments = list(self._model.transcribe(audio)[0])
        if not word_timestamps:
            return segments
        return [s.with_words(self.words_end_early_s, self.words_start_early_s) for s in segments]


def meeting(transcriber=None, **kwargs):
    transcriber = transcriber or FakeTranscriber()
    segments, partials = [], []
    m = MeetingTranscription(
        lambda _lang: transcriber,
        "sv",
        on_segment=lambda s, e, t, times: segments.append((s, e, t)),
        on_partial=partials.append,
        **kwargs,
    )
    return m, segments, partials


def feed_in_steps(m, audio, step_s=0.5):
    step = int(step_s * SAMPLE_RATE)
    for pos in range(0, len(audio), step):
        m.feed(audio[pos : pos + step])
        m._pass()


def assert_matches(segments, truth, tolerance=0.5):
    assert [t for _s, _e, t in segments] == [t for _s, _e, t in truth]
    for (start, end, _), (want_start, want_end, _) in zip(segments, truth, strict=True):
        assert abs(start - want_start) <= tolerance
        assert abs(end - want_end) <= tolerance


def test_lasta_stycken_har_inspelningens_tider_och_andras_aldrig():
    audio, truth = build([(2.0, 1.0), (3.0, 0.8), (1.5, 1.2), (2.5, 0.0)])
    m, segments, partials = meeting()
    m._model()

    seen = []
    step = int(0.5 * SAMPLE_RATE)
    for pos in range(0, len(audio), step):
        m.feed(audio[pos : pos + step])
        m._pass()
        assert segments[: len(seen)] == seen
        seen = list(segments)

    assert [t for *_, t in segments] == ["yttrande 0.", "yttrande 1.", "yttrande 2."]
    assert partials[-1] == "yttrande 3."
    m.stop()
    assert_matches(segments, truth)
    assert partials[-1] == ""


def test_stopp_skriver_ut_och_lasar_svansen():
    audio, truth = build([(2.0, 1.0), (3.0, 0.0)])
    m, segments, _ = meeting()
    feed_in_steps(m, audio)
    assert len(segments) == 1

    duration = m.stop()

    assert_matches(segments, truth)
    assert duration == pytest.approx(len(audio) / SAMPLE_RATE)
    assert m.behind_s == 0


def test_motorn_kommer_ikapp_utan_att_hoppa_over_nagot():
    audio, truth = build([(1.7, 0.15)] * 2 + [(2.3, 0.2), (1.1, 0.1)] * 15)
    m, segments, _ = meeting()
    m.feed(audio)
    for _ in range(20):
        m._pass()
    assert m.behind_s < 10
    m.stop()
    assert_matches(segments, truth)


def test_dikteringen_gar_fore_och_motet_tappar_inget():
    audio, truth = build([(1.2, 0.6)] * 10)
    transcriber = FakeTranscriber(delay_s=0.05)
    m, segments, _ = meeting(transcriber, interval_s=0.02)
    m.start()
    step = int(0.25 * SAMPLE_RATE)

    with transcriber.gate.high():
        for pos in range(0, len(audio) // 2, step):
            m.feed(audio[pos : pos + step])
        time.sleep(0.2)
        assert segments == []

    for pos in range(len(audio) // 2, len(audio), step):
        m.feed(audio[pos : pos + step])
        waited = time.perf_counter()
        with transcriber.gate.high():
            assert time.perf_counter() - waited < 0.5

    deadline = time.time() + 5
    while m.behind_s > 2 and time.time() < deadline:
        time.sleep(0.02)
    m.stop()
    assert_matches(segments, truth)


def test_lang_monolog_lases_i_fonster():
    audio, truth = build([(45.0, 0.0)])
    m, segments, partials = meeting()
    feed_in_steps(m, audio, step_s=1.0)
    assert segments and segments[0][2] == "yttrande 0."
    assert m.behind_s < 25
    m.stop()
    assert {t for *_, t in segments} == {"yttrande 0."}
    assert segments[0][0] == pytest.approx(0.0, abs=0.5)
    assert segments[-1][1] == pytest.approx(45.0, abs=0.5)


def test_tystnad_lases_utan_att_bli_text():
    audio = np.zeros(int(50 * SAMPLE_RATE), dtype=np.float32)
    transcriber = FakeTranscriber()
    m, segments, _ = meeting(transcriber)
    feed_in_steps(m, audio, step_s=5.0)
    assert m.behind_s < 25
    m.stop()
    assert segments == []
    assert transcriber.calls == 0


def test_stopp_skriver_ut_svansen_aven_innan_modellen_anvants():
    audio, truth = build([(1.0, 0.0)])
    m, segments, _ = meeting()
    m.feed(audio)
    m.stop()
    assert_matches(segments, truth)


def test_ord_som_slutar_fore_ljudet_lases_anda_i_pausen():
    # Whispers ordtider slutar ofta en bit innan ljudet tystnar. Pausen
    # efter ska ändå hittas, så att texten låses direkt och inte först när
    # fönstret är fullt.
    audio, truth = build([(2.0, 0.6), (2.0, 0.6), (2.0, 0.0)])
    m, segments, _ = meeting(FakeTranscriber(words_end_early_s=0.25))
    feed_in_steps(m, audio)
    assert [t for *_, t in segments] == ["yttrande 0.", "yttrande 1."]
    m.stop()
    assert_matches(segments, truth)


def test_ord_som_borjar_i_pausen_far_ljudets_starttid():
    # Efter en paus lägger Whisper ofta första ordet en bit in i tystnaden.
    audio, truth = build([(2.0, 1.5), (2.0, 1.5), (2.0, 0.0)])
    m, segments, _ = meeting(FakeTranscriber(words_start_early_s=1.0))
    feed_in_steps(m, audio)
    m.stop()
    assert_matches(segments, truth, tolerance=0.05)


def test_ett_segment_med_flera_meningar_delas_med_ordens_tider():
    words = [Word(" Hej", 1.0, 1.4), Word(" alla.", 1.5, 2.0), Word(" Nu", 2.6, 2.8), Word(" kör", 2.9, 3.3)]
    merged = Segment(" Hej alla. Nu kör", 0.0, 30.0, words)
    assert sentences([merged, Segment(" utan ord", 31.0, 32.0)]) == [
        Piece("Hej alla.", 1.0, 2.0),
        Piece("Nu kör", 2.6, 3.3),
        Piece("utan ord", 31.0, 32.0),
    ]


def test_inmatat_ljud_slapps_nar_det_lasts():
    fed = FedAudio()
    for i in range(4):
        fed.feed(np.full(100, i, dtype=np.float32))
    fed.drop_before(250)
    assert fed.frames == 400
    assert fed.read(250, 100).tolist() == [2.0] * 50 + [3.0] * 50
    assert fed.read(390).tolist() == [3.0] * 10


def test_pcm_blir_flyttal():
    data = np.array([0, 16384, -32768], dtype="<i2").tobytes()
    assert pcm16_to_float(data).tolist() == [0.0, 0.5, -1.0]
    with pytest.raises(ValueError):
        pcm16_to_float(b"\x00")


class Collect:
    def __init__(self):
        self.events = []
        self.lock = threading.Lock()

    def send(self, event, **data):
        with self.lock:
            self.events.append({"event": event, **data})

    def of(self, name):
        with self.lock:
            return [e for e in self.events if e["event"] == name]


@pytest.fixture
def host(monkeypatch):
    out = Collect()
    h = stdio.EngineHost(out)
    transcriber = FakeTranscriber()
    monkeypatch.setattr(h.engine, "transcriber_for", lambda _lang: transcriber)
    yield h
    h.close()


def pcm(audio: np.ndarray) -> str:
    return base64.b64encode((audio * 32767).astype("<i2").tobytes()).decode("ascii")


def wait_for(predicate, timeout=5.0):
    deadline = time.time() + timeout
    while not predicate() and time.time() < deadline:
        time.sleep(0.01)
    assert predicate()


def test_mote_over_protokollet(host):
    audio, truth = build([(2.0, 1.0), (1.5, 0.0)])
    host.handle({"cmd": "meeting_start", "id": 1, "meeting": "m1"})
    assert host.out.of("ok") == [{"event": "ok", "cmd": "meeting_start", "id": 1, "started": True}]

    step = int(0.1 * SAMPLE_RATE)
    for pos in range(0, len(audio), step):
        host.handle({"cmd": "meeting_audio", "pcm": pcm(audio[pos : pos + step])})
    assert len(host.out.of("ok")) == 1

    host.handle({"cmd": "meeting_stop", "id": 2})
    wait_for(lambda: len(host.out.of("ok")) == 2)
    done = host.out.of("ok")[-1]
    assert done["cmd"] == "meeting_stop" and done["id"] == 2 and done["stopped"]
    assert done["duration_s"] == pytest.approx(len(audio) / SAMPLE_RATE, abs=0.01)

    segments = host.out.of("meeting_segment")
    assert all(e["meeting"] == "m1" for e in segments)
    assert segments[0]["word_times"][0][0] == 0
    assert segments[-1]["word_times"][-1][1] == pytest.approx(4.5, abs=0.01)
    assert_matches([(e["start"], e["end"], e["text"]) for e in segments], truth)
    events = host.out.events
    assert events.index(segments[-1]) < events.index(done)
    assert host.out.of("meeting_partial")[-1]["text"] == ""


def test_ett_mote_i_taget_och_ljud_kraver_ett_mote(host):
    host.handle({"cmd": "meeting_audio", "id": 1, "pcm": ""})
    assert host.out.events[-1]["event"] == "error"
    host.handle({"cmd": "meeting_start", "id": 2})
    host.handle({"cmd": "meeting_start", "id": 3})
    assert host.out.events[-1] == {
        "event": "error", "cmd": "meeting_start", "id": 3, "message": "ett möte transkriberas redan",
    }
    host.handle({"cmd": "meeting_audio", "id": 4, "pcm": "inte base64!"})
    assert host.out.events[-1]["event"] == "error"


def test_cancel_discards_unfinished_speech_and_releases_engine(host):
    host.handle({"cmd": "meeting_start", "meeting": "a"})
    host.handle({"cmd": "meeting_stop", "meeting": "old", "discard": True})
    assert not host.out.of("ok")[-1]["stopped"]
    host.handle({"cmd": "meeting_audio", "pcm": pcm(build([(1.0, 0)])[0])})
    host.handle({"cmd": "meeting_stop", "discard": True})
    assert not host.out.of("meeting_segment")
    host.handle({"cmd": "meeting_start", "meeting": "b"})
    assert host.out.of("ok")[-1]["started"]


def test_end_time_includes_the_last_syllable():
    audio, truth = build([(2.0, 1.0)])
    m, segments, _ = meeting(FakeTranscriber(words_end_early_s=0.65))
    m.feed(audio)
    m.stop()
    assert_matches(segments, truth, tolerance=0.05)


def test_stopp_utan_mote(host):
    host.handle({"cmd": "meeting_stop", "id": 1})
    assert host.out.events[-1] == {"event": "ok", "cmd": "meeting_stop", "id": 1, "stopped": False}


def test_modell_som_inte_laddas_rapporteras(host, monkeypatch):
    def broken(_lang):
        raise RuntimeError("modellen kunde inte laddas")

    monkeypatch.setattr(host.engine, "transcriber_for", broken)
    host.handle({"cmd": "meeting_start", "meeting": "m1"})
    wait_for(lambda: host.out.of("meeting_failed"))
    assert host.out.of("meeting_failed")[0]["message"] == "modellen kunde inte laddas"


@pytest.mark.parametrize("extra", [False, True])
def test_stop_during_pass_reuses_only_an_unchanged_tail(extra):
    started = threading.Event()

    class InFlight(FakeTranscriber):
        def transcribe_segments(self, *args, **kwargs):
            if self.calls == 0:
                started.set()
                assert m._stop.wait(5)
            return super().transcribe_segments(*args, **kwargs)

    model = InFlight()
    m, segments, _ = meeting(model, interval_s=0.01)
    audio, truth = build([(1.5, 0.6), (1.0, 0.0)])
    split = 2 * SAMPLE_RATE
    m.feed(audio[:split] if extra else audio)
    m.start()
    assert started.wait(5)
    if extra:
        m.feed(audio[split:])
    m.stop()
    assert_matches(segments, truth)
    assert model.calls == (2 if extra else 1)
    assert m.behind_s == 0


def test_reuse_partial_only_for_same_audio_and_prompt():
    model = FakeTranscriber()
    m, segments, _ = meeting(model)
    audio, truth = build([(1.5, 0)])
    m.feed(audio)
    m._pass()
    m._pass()
    assert model.calls == 1
    model.initial_prompt = "KTH"
    m._pass()
    assert model.calls == 2
    audio[-1] *= -1
    m._pass()
    assert model.calls == 3
    m.stop()
    assert model.calls == 3
    assert_matches(segments, truth)


def test_partial_with_committed_prefix_is_redecoded_on_stop():
    model = FakeTranscriber()
    m, segments, _ = meeting(model)
    audio, truth = build([(1.0, 0.6), (1.0, 0)])
    m.feed(audio)
    m._pass()
    assert len(segments) == 1
    m.stop()
    assert model.calls == 2
    assert_matches(segments, truth)


def test_word_times_join_split_number_without_losing_other_words():
    from viska.meeting import word_times

    words = [
        Word(" by", 0.1, 0.2), Word(" 25", 0.2, 0.5), Word("-", 0.5, 0.5),
        Word("30", 0.5, 0.7), Word(" years.", 0.7, 1.0),
    ]
    assert word_times(words, "by 25-30 years.", 10) == [
        [10.1, 10.2], [10.2, 10.7], [10.7, 11.0],
    ]
    assert word_times(words, "by 25 to 30 years.", 10) == []
    assert word_times([Word(" two words", 0.0, 0.4)], "two words", 0) == []
