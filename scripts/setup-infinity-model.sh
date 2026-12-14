#!/usr/bin/env bash
set -euo pipefail

destination=${1:-.infinity-model}
mkdir -p "$destination"
destination=$(cd "$destination" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

if [[ ! -x "$destination/llama-server" ]]; then
  curl -fsSL --retry 3 https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/b7437 -o "$work/llama.tar.gz"
  printf '13fc729656c94b3b44e9c0cf9531087094e550a826243a953e76d62cfecefac2  %s\n' "$work/llama.tar.gz" | sha256sum -c -
  mkdir -p "$work/llama"
  tar -xzf "$work/llama.tar.gz" -C "$work/llama" --strip-components=1
  cmake -G Ninja -S "$work/llama" -B "$work/build" -DCMAKE_BUILD_TYPE=Release \
    -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DLLAMA_CURL=OFF \
    -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF
  cmake --build "$work/build" --target llama-server --parallel 4
  cp "$work/build/bin/llama-server" "$destination/llama-server"
fi

if [[ ! -f "$destination/weights.gguf" ]]; then
  curl -fsSL --retry 3 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf?download=true' -o "$work/weights.gguf"
  printf '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db  %s\n' "$work/weights.gguf" | sha256sum -c -
  mv "$work/weights.gguf" "$destination/weights.gguf"
fi
printf '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db  %s\n' "$destination/weights.gguf" | sha256sum -c -
