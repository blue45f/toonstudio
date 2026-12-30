# syntax=docker/dockerfile:1.7

FROM rust:1.97.0-bookworm@sha256:8fa55b2f3ddf97471ab6a767bfa3f37e6bad0986ba823e75fea57e2a2a5c3073 AS rust-builder
WORKDIR /build
# The image context can omit the workspace root. Use Thin-LTO with 4 codegen units
# and 2 parallel Cargo jobs for bounded peak RAM and fast rebuilds, keeping
# panic=unwind so http_server isolates handler panics at the request boundary.
ENV CARGO_PROFILE_RELEASE_LTO=thin \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=4 \
    CARGO_PROFILE_RELEASE_STRIP=true \
    CARGO_PROFILE_RELEASE_PANIC=unwind \
    CARGO_BUILD_JOBS=2

COPY crates/toonstudio-core-api/Cargo.toml /build/crates/toonstudio-core-api/Cargo.toml
COPY crates/toonstudio-core-api/Cargo.lock /build/crates/toonstudio-core-api/Cargo.lock
COPY crates/toonstudio-crypto-tls/Cargo.toml /build/crates/toonstudio-crypto-tls/Cargo.toml
COPY crates/toonstudio-db-ops/Cargo.toml /build/crates/toonstudio-db-ops/Cargo.toml
COPY crates/toonstudio-media-codecs/Cargo.toml /build/crates/toonstudio-media-codecs/Cargo.toml
COPY crates/toonstudio-outbound-http/Cargo.toml /build/crates/toonstudio-outbound-http/Cargo.toml
COPY crates/toonstudio-rust-db/Cargo.toml /build/crates/toonstudio-rust-db/Cargo.toml
COPY crates/toonstudio-yjs-wire/Cargo.toml /build/crates/toonstudio-yjs-wire/Cargo.toml
COPY crates/studio-ai-stream-gateway/Cargo.toml /build/crates/studio-ai-stream-gateway/Cargo.toml
COPY crates/studio-crdt-sync-kernel/Cargo.toml /build/crates/studio-crdt-sync-kernel/Cargo.toml
COPY crates/studio-glb-envelope/Cargo.toml /build/crates/studio-glb-envelope/Cargo.toml
COPY crates/studio-llm-hybrid-store/Cargo.toml /build/crates/studio-llm-hybrid-store/Cargo.toml
COPY crates/studio-realtime-data-plane/Cargo.toml /build/crates/studio-realtime-data-plane/Cargo.toml
COPY crates/studio-unified-fabric/Cargo.toml /build/crates/studio-unified-fabric/Cargo.toml

RUN --mount=type=cache,id=core-api-cargo-reg,target=/usr/local/cargo/registry \
    set -eu; \
    for crate in \
      toonstudio-core-api \
      toonstudio-crypto-tls \
      toonstudio-db-ops \
      toonstudio-media-codecs \
      toonstudio-outbound-http \
      toonstudio-rust-db \
      toonstudio-yjs-wire \
      studio-ai-stream-gateway \
      studio-crdt-sync-kernel \
      studio-glb-envelope \
      studio-llm-hybrid-store \
      studio-realtime-data-plane \
      studio-unified-fabric; do \
      mkdir -p "/build/crates/$crate/src"; \
      printf '#![forbid(unsafe_code)]\n' > "/build/crates/$crate/src/lib.rs"; \
    done; \
    printf '#![forbid(unsafe_code)]\nfn main() {}\n' > /build/crates/toonstudio-core-api/src/main.rs; \
    printf '#![forbid(unsafe_code)]\nfn main() {}\n' > /build/crates/studio-unified-fabric/src/main.rs; \
    mkdir -p \
      /build/crates/studio-ai-stream-gateway/src/bin \
      /build/crates/studio-realtime-data-plane/src/bin \
      /build/crates/studio-glb-envelope/examples; \
    printf '#![forbid(unsafe_code)]\nfn main() {}\n' > /build/crates/studio-ai-stream-gateway/src/bin/studio-ai-gateway-daemon.rs; \
    printf '#![forbid(unsafe_code)]\nfn main() {}\n' > /build/crates/studio-realtime-data-plane/src/bin/studio-realtime-data-plane-daemon.rs; \
    printf '#![forbid(unsafe_code)]\n' > /build/crates/studio-glb-envelope/examples/browser_shadow.rs; \
    CARGO_TARGET_DIR=/build/target \
    cargo build --release --locked \
      --manifest-path /build/crates/toonstudio-core-api/Cargo.toml \
      --bin toonstudio-core-api-server; \
    rm -rf \
      /build/target/release/.fingerprint/toonstudio-core-api-* \
      /build/target/release/.fingerprint/toonstudio-crypto-tls-* \
      /build/target/release/.fingerprint/toonstudio-db-ops-* \
      /build/target/release/.fingerprint/toonstudio-media-codecs-* \
      /build/target/release/.fingerprint/toonstudio-outbound-http-* \
      /build/target/release/.fingerprint/toonstudio-rust-db-* \
      /build/target/release/.fingerprint/toonstudio-yjs-wire-* \
      /build/target/release/.fingerprint/studio-ai-stream-gateway-* \
      /build/target/release/.fingerprint/studio-crdt-sync-kernel-* \
      /build/target/release/.fingerprint/studio-glb-envelope-* \
      /build/target/release/.fingerprint/studio-llm-hybrid-store-* \
      /build/target/release/.fingerprint/studio-realtime-data-plane-* \
      /build/target/release/.fingerprint/studio-unified-fabric-* \
      /build/target/release/deps/*toonstudio_core_api* \
      /build/target/release/deps/*toonstudio_crypto_tls* \
      /build/target/release/deps/*toonstudio_db_ops* \
      /build/target/release/deps/*toonstudio_media_codecs* \
      /build/target/release/deps/*toonstudio_outbound_http* \
      /build/target/release/deps/*toonstudio_rust_db* \
      /build/target/release/deps/*toonstudio_yjs_wire* \
      /build/target/release/deps/*studio_ai_stream_gateway* \
      /build/target/release/deps/*studio_crdt_sync_kernel* \
      /build/target/release/deps/*studio_glb_envelope* \
      /build/target/release/deps/*studio_llm_hybrid_store* \
      /build/target/release/deps/*studio_realtime_data_plane* \
      /build/target/release/deps/*studio_unified_fabric* \
      /build/target/release/toonstudio-core-api-server* \
      /build/target/release/*toonstudio* \
      /build/target/release/*studio* \
      /build/crates/*/src \
      /build/crates/*/examples

COPY crates /build/crates
RUN --mount=type=cache,id=core-api-cargo-reg,target=/usr/local/cargo/registry \
    CARGO_TARGET_DIR=/build/target \
    cargo build --release --locked \
      --manifest-path /build/crates/toonstudio-core-api/Cargo.toml \
      --bin toonstudio-core-api-server \
  && install -m 0755 /build/target/release/toonstudio-core-api-server /usr/local/bin/toonstudio-core-api-server

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS rust-standalone-runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg \
  && ffmpeg -version >/dev/null \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 1000 --create-home --home-dir /home/app app \
  && mkdir -p /app/data \
  && chown -R app:app /app/data
WORKDIR /app
ENV NODE_ENV=production \
    CORE_API_RUNTIME_MODE=rust-standalone \
    CORE_API_SHUTDOWN_ON_STDIN_EOF=1 \
    MALLOC_ARENA_MAX=2 \
    SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
    WEBDEX_CATALOG_FILE=/app/catalog-data/catalog.json.gz \
    WEBDEX_EPISODES_FILE=/app/catalog-data/title-episodes.json \
    PORT=3000 \
    CORE_API_HOST=0.0.0.0

COPY --from=rust-builder --chmod=0755 \
  /usr/local/bin/toonstudio-core-api-server \
  /usr/local/bin/toonstudio-core-api-server
COPY --chown=app:app data/catalog /app/catalog-data
COPY --chown=app:app deploy/trust /app/deploy/trust
COPY --chown=app:app --chmod=0755 deploy/core-api/entrypoint.sh /app/deploy/core-api/entrypoint.sh
COPY --chown=app:app RELEASE_SHA /app/RELEASE_SHA

USER app
EXPOSE 3000
ENTRYPOINT ["/app/deploy/core-api/entrypoint.sh"]

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS rust-pg17-runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg \
  && ffmpeg -version >/dev/null \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --system --uid 1000 --create-home --home-dir /home/app app
WORKDIR /app
ENV NODE_ENV=production \
    CORE_API_RUNTIME_MODE=rust-pg17-runtime \
    CORE_API_SHUTDOWN_ON_STDIN_EOF=1 \
    MALLOC_ARENA_MAX=2 \
    SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
    WEBDEX_CATALOG_FILE=/app/catalog-data/catalog.json.gz \
    WEBDEX_EPISODES_FILE=/app/catalog-data/title-episodes.json \
    PORT=3000 \
    CORE_API_HOST=0.0.0.0

COPY --from=rust-builder --chmod=0755 \
  /usr/local/bin/toonstudio-core-api-server \
  /usr/local/bin/toonstudio-core-api-server
COPY --chown=app:app data/catalog /app/catalog-data
COPY --chown=app:app deploy/trust /app/deploy/trust
COPY --chown=app:app --chmod=0755 deploy/core-api/entrypoint.sh /app/deploy/core-api/entrypoint.sh
COPY --chown=app:app RELEASE_SHA /app/RELEASE_SHA

USER app
EXPOSE 3000
ENTRYPOINT ["/app/deploy/core-api/entrypoint.sh"]

FROM node:24.16.0-bookworm-slim@sha256:2c87ef9bd3c6a3bd4b472b4bec2ce9d16354b0c574f736c476489d09f560a203 AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg \
  && ffmpeg -version >/dev/null \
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
COPY --chown=node:node data/catalog /app/data/catalog
COPY --chown=node:node apps/api/dist /app/apps/api/dist
COPY --chown=node:node RELEASE_SHA /app/RELEASE_SHA

USER node
EXPOSE 3000
ENTRYPOINT ["/app/deploy/core-api/entrypoint.sh"]
