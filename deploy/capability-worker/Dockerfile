FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS build
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@11.4.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY apps/admin-web/package.json apps/admin-web/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/brush-lab/package.json apps/brush-lab/package.json
COPY apps/desktop/package.json apps/desktop/package.json
COPY apps/desktop-sync/package.json apps/desktop-sync/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/play-core/package.json packages/play-core/package.json
COPY packages/product-tour-film/package.json packages/product-tour-film/package.json
COPY packages/studio-brush-platform/package.json packages/studio-brush-platform/package.json
COPY packages/studio-command-registry/package.json packages/studio-command-registry/package.json
COPY packages/studio-engine-registry/package.json packages/studio-engine-registry/package.json
COPY packages/studio-engine-skia/package.json packages/studio-engine-skia/package.json
COPY packages/studio-engine-thorvg/package.json packages/studio-engine-thorvg/package.json
COPY packages/studio-engine-vello/package.json packages/studio-engine-vello/package.json
COPY packages/studio-format-gateway/package.json packages/studio-format-gateway/package.json
COPY packages/studio-project-model/package.json packages/studio-project-model/package.json
COPY packages/toonstudio-cli/package.json packages/toonstudio-cli/package.json
COPY tests/integration/api-web/package.json tests/integration/api-web/package.json
COPY tools/typescript-native/package.json tools/typescript-native/package.json
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN pnpm --filter @webtoon-nest/api build

FROM node:24-bookworm-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54 AS runtime
WORKDIR /repo
RUN corepack enable && corepack prepare pnpm@11.4.0 --activate
ENV NODE_ENV=production
ENV API_RUNTIME_ROLE=capability-worker
ENV BACKEND_CAPABILITY_WORKER_ENABLED=true
ENV PORT=4001
COPY --from=build --chown=node:node /repo /repo
EXPOSE 4001
USER node
WORKDIR /repo/apps/api
CMD ["node", "dist/apps/api/src/main.js"]
