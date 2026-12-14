# Images for the gateway and the MyDoc mock.
#   docker build --target gateway -t mydoc-gateway .   — gateway only (pilot: talks to api.my-doc.kz)
#   docker build --target mock -t mydoc-mock .         — mock MyDoc only
#   docker build -t mydoc-demo .                       — DEMO (last stage, the default): gateway +
#     in-process mock + web build of the app on one port. This is what Railway/Render build.
FROM node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/shared/package.json packages/shared/
COPY packages/mydoc-client/package.json packages/mydoc-client/
COPY apps/gateway/package.json apps/gateway/
COPY apps/mock-mydoc/package.json apps/mock-mydoc/
COPY apps/mobile/package.json apps/mobile/
RUN pnpm install --frozen-lockfile --filter "@mydoc/gateway..." --filter "@mydoc/mock-mydoc..."
COPY packages packages
COPY apps/gateway apps/gateway
COPY apps/mock-mydoc apps/mock-mydoc
ENV NODE_ENV=production
USER node

FROM base AS gateway
WORKDIR /app/apps/gateway
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/ready || exit 1
CMD ["node", "--import", "tsx", "src/server.ts"]

FROM base AS mock
WORKDIR /app/apps/mock-mydoc
EXPOSE 4010
CMD ["node", "--import", "tsx", "src/server.ts"]

# Expo exports served by the demo image. The web build uses the same origin for its API.
FROM node:22-bookworm-slim AS web
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages packages
COPY apps/mobile apps/mobile
RUN pnpm install --frozen-lockfile --filter "@mydoc/mobile..."
WORKDIR /app/apps/mobile
ARG RAILWAY_GIT_COMMIT_SHA
ENV EXPO_PUBLIC_API_URL=same-origin CI=1 DUOHEALTH_SOURCE_REVISION=$RAILWAY_GIT_COMMIT_SHA
RUN npx expo export --platform web --output-dir /app/web

ARG EXPO_IOS_API_URL=https://mydocgateway-production.up.railway.app
COPY scripts/expo-go-ios-manifest.mjs /app/scripts/
RUN EXPO_PUBLIC_API_URL="$EXPO_IOS_API_URL" npx expo export --platform ios --platform android --no-bytecode --output-dir /app/expo-go-ios \
    && npx expo config --type public --json > /tmp/expo-config.json \
    && node /app/scripts/expo-go-ios-manifest.mjs /app/expo-go-ios /tmp/expo-config.json "$EXPO_IOS_API_URL/expo-go-ios/" > /app/expo-go-ios/manifest.json \
    && node /app/scripts/expo-go-ios-manifest.mjs /app/expo-go-ios /tmp/expo-config.json "$EXPO_IOS_API_URL/expo-go-ios/" --android > /app/expo-go-ios/android.json \
    && node /app/scripts/expo-go-ios-manifest.mjs /app/expo-go-ios /tmp/expo-config.json "$EXPO_IOS_API_URL/expo-go-ios/" --lab-chat-preview > /app/expo-go-ios/lab-chat-preview.json \
    && rm /app/expo-go-ios/metadata.json /tmp/expo-config.json

# On-demand CPU inference for the synthetic lab preview. Only the demo image includes it.
FROM node:22-alpine AS lab-runtime
RUN apk add --no-cache cmake curl g++ linux-headers ninja \
    && curl -fsSL --retry 3 https://codeload.github.com/ggml-org/llama.cpp/tar.gz/refs/tags/b7437 -o /tmp/llama.tar.gz \
    && echo '13fc729656c94b3b44e9c0cf9531087094e550a826243a953e76d62cfecefac2  /tmp/llama.tar.gz' | sha256sum -c - \
    && mkdir -p /tmp/llama /opt/lab-preview \
    && tar -xzf /tmp/llama.tar.gz -C /tmp/llama --strip-components=1 \
    && cmake -G Ninja -S /tmp/llama -B /tmp/build -DCMAKE_BUILD_TYPE=Release \
       -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
       -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF \
    && cmake --build /tmp/build --target llama-server --parallel 2 \
    && cp /tmp/build/bin/llama-server /tmp/llama/LICENSE /opt/lab-preview/

FROM lab-runtime AS lab-quantizer
RUN cmake --build /tmp/build --target llama-quantize --parallel 2

FROM node:22-alpine AS lab-weights
RUN apk add --no-cache curl \
    && mkdir -p /opt/lab-preview \
    && curl -fsSL --retry 3 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf?download=true' -o /opt/lab-preview/weights.gguf \
    && echo '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db  /opt/lab-preview/weights.gguf' | sha256sum -c - \
    && curl -fsSL --retry 3 https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/raw/9217f5db79a29953eb74d5343926648285ec7e67/LICENSE -o /opt/lab-preview/LICENSE.qwen

FROM lab-weights AS lab-compact-weights
RUN apk add --no-cache py3-numpy py3-yaml
COPY --from=lab-quantizer /tmp/build/bin/llama-quantize /usr/local/bin/llama-quantize
COPY --from=lab-quantizer /tmp/llama/gguf-py/gguf /tmp/gguf-py/gguf
COPY scripts/compact-lab-weights.py /tmp/
RUN llama-quantize --allow-requantize --output-tensor-type q4_0 --token-embedding-type q4_0 /opt/lab-preview/weights.gguf /tmp/quantized.gguf Q2_K 2 \
    && PYTHONPATH=/tmp/gguf-py python3 /tmp/compact-lab-weights.py /tmp/quantized.gguf /opt/lab-preview/compact.gguf

# DEMO: app, API, Swagger, Демо-МИС and the iOS Expo Go export on one port.
# Required env: JWT_SECRET, CLINIC_TOKEN_ENC_KEY, PUBLIC_URL (https://your-host). PORT is honoured.
FROM base AS demo
COPY --from=web --chown=node:node /app/web /app/web
COPY --from=web --chown=node:node /app/expo-go-ios /app/expo-go-ios
COPY --from=lab-runtime /opt/lab-preview /opt/lab-preview
COPY --from=lab-compact-weights /opt/lab-preview/compact.gguf /opt/lab-preview/LICENSE.qwen /opt/lab-preview/
COPY --chown=node:node docs/demo /app/jury
WORKDIR /app/apps/gateway
ENV WEB_DIST_DIR=/app/web EXPO_GO_IOS_DIR=/app/expo-go-ios JURY_DIST_DIR=/app/jury AUTH_PROVIDER=demo DEMO_SEED_CLINICS=true
ENV LAB_PREVIEW_BINARY=/opt/lab-preview/llama-server LAB_PREVIEW_WEIGHTS=/opt/lab-preview/compact.gguf LAB_PREVIEW_COMPACT=1
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT:-8080}/ready || exit 1
CMD ["node", "--import", "tsx", "src/demo-server.ts"]
