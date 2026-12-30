# TinyASR lab

This preview includes the two models used for Swedish and English in the
[upstream demo](https://github.com/dkaraush/tinyasr/tree/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/web)
and Silero VAD. `npm run build` and `npm run dev` run `models.mjs` to
download and verify the compressed weights once. For offline builds copy
the three files listed there to `src/renderer/src/lab/models/` beforehand.
The installed app reads only local assets and uses no transcription server.

The checked-in WASM module links unmodified upstream Rust with `lab.rs`
for explicit phrases. To rebuild with Rust 1.101.0 on Linux, from the app root:

```sh
rustup target add wasm32-unknown-unknown
git clone --filter=blob:none --sparse https://github.com/dkaraush/tinyasr ../tinyasr
git -C ../tinyasr sparse-checkout set src
git -C ../tinyasr checkout c2e03f26442ab2e4b9e14c3919a85eede2f86d84
bash scripts/tinyasr/build.sh ../tinyasr
```

Recordings and imports are limited to one minute. One worker loads the
selected model once and reuses a mono 16 kHz buffer across fresh
`Transcription` instances. Beam 1 takes the greedy path and ignores context.
The optional third run calls `set_context_phrases` for beam 4. TinyASR
only boosts phrases encodable as 2–12 model tokens. Timings measure one
decoding pass, including phrase setup and excluding model loading. They
are illustrative and subject to warmup. WER uses a user-supplied reference,
lowercased Unicode words, and Levenshtein distance. Visible differences
between outputs also reflect case and punctuation.
