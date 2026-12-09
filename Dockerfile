# Images for the gateway and the MyDoc mock. Build: docker build --target gateway -t mydoc-gateway .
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
