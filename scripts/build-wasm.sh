#!/usr/bin/env bash
set -euo pipefail

export PATH="${HOME}/.cargo/bin:${PATH}"

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SDK_WASM_DIR="${ROOT_DIR}/packages/sdk/wasm"
STUDIO_WASM_DIR="${ROOT_DIR}/apps/studio/public/wasm"

echo "[hayat2d] Building crates/hayat-wasm for wasm32-unknown-unknown (release)..."
cargo build \
  --manifest-path "${ROOT_DIR}/Cargo.toml" \
  --package hayat-wasm \
  --target wasm32-unknown-unknown \
  --release

WASM_INPUT="${ROOT_DIR}/target/wasm32-unknown-unknown/release/hayat_wasm.wasm"

mkdir -p "${SDK_WASM_DIR}" "${STUDIO_WASM_DIR}"

echo "[hayat2d] Running wasm-bindgen --target web..."
wasm-bindgen "${WASM_INPUT}" \
  --out-dir "${SDK_WASM_DIR}" \
  --target web \
  --out-name hayat_wasm

cp "${SDK_WASM_DIR}/hayat_wasm_bg.wasm" "${STUDIO_WASM_DIR}/hayat_wasm_bg.wasm"

HASH="$(sha256sum "${SDK_WASM_DIR}/hayat_wasm_bg.wasm" | awk '{print $1}')"
SIZE_BYTES="$(wc -c < "${SDK_WASM_DIR}/hayat_wasm_bg.wasm" | tr -d ' ')"

cat > "${SDK_WASM_DIR}/artifact-meta.json" <<EOF
{
  "crate": "hayat-wasm",
  "target": "wasm32-unknown-unknown",
  "profile": "release",
  "rustc": "$(rustc --version)",
  "wasmBindgen": "$(wasm-bindgen --version)",
  "wasmFile": "hayat_wasm_bg.wasm",
  "sizeBytes": ${SIZE_BYTES},
  "sha256": "${HASH}"
}
EOF

cp "${SDK_WASM_DIR}/artifact-meta.json" "${STUDIO_WASM_DIR}/artifact-meta.json"

echo "[hayat2d] Built ${SDK_WASM_DIR}/hayat_wasm_bg.wasm (${SIZE_BYTES} bytes, sha256=${HASH})"
