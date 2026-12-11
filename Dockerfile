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
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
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
ENV EXPO_PUBLIC_API_URL=same-origin CI=1
RUN npx expo export --platform web --output-dir /app/web

ARG EXPO_IOS_API_URL=https://mydocgateway-production.up.railway.app
COPY scripts/expo-go-ios-manifest.mjs /app/scripts/
RUN EXPO_PUBLIC_API_URL="$EXPO_IOS_API_URL" npx expo export --platform ios --no-bytecode --output-dir /app/expo-go-ios \
    && npx expo config --type public --json > /tmp/expo-config.json \
    && node /app/scripts/expo-go-ios-manifest.mjs /app/expo-go-ios /tmp/expo-config.json "$EXPO_IOS_API_URL/expo-go-ios/" > /app/expo-go-ios/manifest.json \
    && node /app/scripts/expo-go-ios-manifest.mjs /app/expo-go-ios /tmp/expo-config.json "$EXPO_IOS_API_URL/expo-go-ios/" --lab-chat-preview > /app/expo-go-ios/lab-chat-preview.json \
    && rm /app/expo-go-ios/metadata.json /tmp/expo-config.json

# DEMO: app, API, Swagger, Демо-МИС and the iOS Expo Go export on one port.
# Required env: JWT_SECRET, CLINIC_TOKEN_ENC_KEY, PUBLIC_URL (https://your-host). PORT is honoured.
FROM base AS demo
COPY --from=web --chown=node:node /app/web /app/web
COPY --from=web --chown=node:node /app/expo-go-ios /app/expo-go-ios
COPY --chown=node:node docs/demo /app/jury
WORKDIR /app/apps/gateway
ENV WEB_DIST_DIR=/app/web EXPO_GO_IOS_DIR=/app/expo-go-ios JURY_DIST_DIR=/app/jury AUTH_PROVIDER=demo DEMO_SEED_CLINICS=true
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT:-8080}/health || exit 1
CMD ["node", "--import", "tsx", "src/demo-server.ts"]
