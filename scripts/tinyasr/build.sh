#!/bin/bash
# Rebuild the single-threaded SIMD module with rustc 1.101.0 and wasm32-unknown-unknown.
# Run from the repository root, pointing at a clean clone of dkaraush/tinyasr.
set -eu
src=${1:?Pass the path to the TinyASR checkout}
test "$(git -C "$src" rev-parse HEAD)" = c2e03f26442ab2e4b9e14c3919a85eede2f86d84
test -z "$(git -C "$src" status --porcelain -- src)"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
flags=(--edition 2024 --target wasm32-unknown-unknown -C target-feature=+simd128 -C opt-level=3 -C panic=abort -C codegen-units=1)
rustc "${flags[@]}" --crate-name tinyasr --crate-type rlib --cfg 'feature="std"' --remap-path-prefix="$src"=tinyasr "$src/src/lib.rs" -o "$work/libtinyasr.rlib"
rustc "${flags[@]}" --extern tinyasr="$work/libtinyasr.rlib" --crate-type cdylib -C lto -C strip=symbols scripts/tinyasr/lab.rs -o src/renderer/src/lab/tinyasr.wasm
