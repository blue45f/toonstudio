# syntax=docker/dockerfile:1.7

FROM rust:1.97.0-bookworm AS rust-builder
WORKDIR /build

COPY crates /build/crates
RUN --mount=type=cache,id=core-api-cargo-reg,target=/usr/local/cargo/registry \
    --mount=type=cache,id=core-api-cargo-target,target=/build/target \
    CARGO_TARGET_DIR=/build/target \
    cargo build --release --locked \
      --manifest-path /build/crates/toonstudio-core-api/Cargo.toml \
      --bin toonstudio-core-api-server \
  && strip /build/target/release/toonstudio-core-api-server \
  && install -m 0755 /build/target/release/toonstudio-core-api-server /usr/local/bin/toonstudio-core-api-server

FROM node:24.16.0-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=320 \
    MALLOC_ARENA_MAX=2 \
    NODE_EXTRA_CA_CERTS=/app/deploy/trust/supabase-prod-ca-2021.crt \
    PORT=3000 \
    CORE_API_HOST=0.0.0.0 \
    LEGACY_API_INTERNAL_PORT=3001

COPY --from=rust-builder --chmod=0755 \
  /usr/local/bin/toonstudio-core-api-server \
  /usr/local/bin/toonstudio-core-api-server
COPY --chown=node:node deploy/trust /app/deploy/trust
COPY --chown=node:node --chmod=0755 deploy/core-api/entrypoint.sh /app/deploy/core-api/entrypoint.sh
COPY --chown=node:node apps/api/package.json /app/apps/api/package.json
COPY --chown=node:node apps/api/node_modules /app/apps/api/node_modules
COPY --chown=node:node apps/api/data /app/apps/api/data
COPY --chown=node:node apps/api/dist /app/apps/api/dist
COPY --chown=node:node RELEASE_SHA /app/RELEASE_SHA

USER node
EXPOSE 3000
ENTRYPOINT ["/app/deploy/core-api/entrypoint.sh"]
