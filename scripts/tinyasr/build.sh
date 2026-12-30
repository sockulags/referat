#!/bin/bash
# Linux, rustup toolchain install nightly-2026-12-30 --profile minimal --component rust-src
set -euo pipefail
src=${1:?Pass the path to the TinyASR checkout}
rev=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git -C "$src" archive "$rev" Cargo.toml src web/wasm | tar -xf - -C "$work"
patch -d "$work" -p1 < scripts/tinyasr/compare.patch
# Add one explicit phrase entry point. The upstream C text API extracts
# candidates from prose and would discard some user-specified phrases.
cat >> "$work/src/ffi.rs" <<'RUST'

/// SAFETY: f comes from tinyasr_file_new; phrases is a NUL-terminated UTF-8 string.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn referat_phrases(f: *mut CFile, phrases: *const c_char, score: f32) {
    if let Some(file) = unsafe { f.as_mut() } {
        file.f.set_context_phrases(&unsafe { text(phrases) }.lines().collect::<Vec<_>>(), score);
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn referat_share_encodings(enable: i32) {
    crate::model::share_encodings(enable != 0);
}
RUST
# Match the shared-memory / TLS ABI of upstream web/build.sh.
export CARGO_PROFILE_RELEASE_TRIM_PATHS=all
export RUSTFLAGS="-C target-feature=+simd128,+relaxed-simd,+atomics,+bulk-memory,+mutable-globals -C link-arg=--shared-memory -C link-arg=--import-memory -C link-arg=--initial-memory=67108864 -C link-arg=--max-memory=1073741824"
for e in __wasm_init_tls __tls_size __tls_align __stack_pointer; do RUSTFLAGS="$RUSTFLAGS -C link-arg=--export=$e"; done
cargo +"${RUST_NIGHTLY:-nightly-2026-12-30}" build --manifest-path "$work/web/wasm/Cargo.toml" -Z build-std=std,panic_abort --release --target wasm32-unknown-unknown
cp "$work/web/wasm/target/wasm32-unknown-unknown/release/tinyasr_web.wasm" resources/tinyasr/lab.wasm
