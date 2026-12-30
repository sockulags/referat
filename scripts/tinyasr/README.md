# TinyASR lab

This preview includes the two models used for Swedish and English in the
[upstream demo](https://github.com/dkaraush/tinyasr/tree/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web)
plus TinyLID, Silero VAD and TinyPar. `npm run build` and `npm run dev` run
`models.mjs` to download and verify the compressed weights once. For offline
builds copy the five files listed there to `resources/tinyasr/models/` first.
The installed app uses only local assets.

## Build the WASM module

On Linux with rustup, git and patch, from the app root, run

```sh
rustup toolchain install nightly-2026-12-30 --profile minimal --component rust-src
git clone --filter=blob:none --sparse https://github.com/dkaraush/tinyasr ../tinyasr
git -C ../tinyasr sparse-checkout set src web/wasm
bash scripts/tinyasr/build.sh ../tinyasr
```

The build script archives the pinned sources, applies `compare.patch` to
the temporary copy and adds two C entry points. The resulting shared-memory
WASM uses relaxed SIMD, atomics and thread-local storage. Node workers
under `resources/tinyasr` provide up to four threads. No change to renderer
sandboxing or cross-origin policy is needed. The main process owns the
worker and accepts only lab operations. It terminates the worker when the
view closes or a comparison is cancelled.

## Comparing the same input

Recordings and imports are limited to one minute. Live recognition receives
40 ms frames, with a shorter initial refresh interval until the first words.
It uses the original speech onset guard and adaptive compute budget.
Automatic mode starts with Swedish or the last live language and replays
the buffered recording if TinyLID detects a switch. It identifies one
language for a clip. Choose the language explicitly to override it.

The file path uses 5 s chunks and the upstream final flush. Each pass gets
an independent search on identical 16 kHz mono samples. When the end-of-turn
head has just done the same greedy search, beam 1 takes those tokens directly.
During one comparison, up to 32 MiB of audio and encoder outputs may be reused
for matching segments of the same model and language. This temporary cache
is cleared before a fresh comparison and after the last pass. Only the models
stay loaded. The times show incremental cost per step, excluding model loading,
language selection and IPC. Use beam 1 for comparisons to the demo.
The optional third run calls `set_context_phrases` for beam 4. TinyASR
only boosts phrases encodable as 2–12 model tokens. An empty beam result
is retained, including in error calculations.

WER uses a user-supplied reference, lowercased Unicode words and Levenshtein
distance. Visible differences between outputs also reflect case and punctuation.
History is opt-in. The last 100 saved tests can include error pairs and
metadata in local storage. Audio and full transcripts are never saved as
history. Saving again replaces the record for the currently loaded clip.
Repeated errors are counted once per saved test per language and search mode.

## Verify that reuse preserves words and timing

Use real speech clips, one minute or shorter, and run from the project root.

```sh
ffmpeg -i lecture.wav -ar 16000 -ac 1 -f f32le lecture.raw
ffmpeg -i presentation.wav -ar 16000 -ac 1 -f f32le presentation.raw
node scripts/tinyasr/verify.mjs en:lecture.raw sv:presentation.raw
```

This runs beam 1, beam 4 and beam 4 with phrases, first independently and
then sharing features. It requires identical words and timestamps.
