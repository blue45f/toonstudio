# TOON-VENDOR — velato 0.12.0 (vendored fork)

Base: crates.io velato 0.12.0
  https://static.crates.io/crates/velato/velato-0.12.0.crate
  sha256 55c392c376a5b03fe20454f30e84c1d752334f40bb9ad78a3c9e01951e8ed9db
  (matches the crates.io index cksum, verified 2026-10-20)

WHY: velato 0.12.0 is the latest upstream release and pins
`vello ^0.10`. The Lottie lane feeds velato's `Scene` straight into
the vello 0.11 GPU render path, so the two must be the same `Scene`
type. Wired in via `[patch.crates-io]` in
`crates/studio-engine-vello/Cargo.toml`.

EDITS (everything else is upstream bytes, unmodified):
- `Cargo.lock`: RUSTSEC-2026-0649·0650·0659를 해결하기 위해 `serde_json`을
  1.0.157로 갱신했다. Cargo가 현재 `Cargo.toml`의 Vello 0.12 요구와
  어긋난 독립 개발용 잠금도 함께 정합화했다. 제품 빌드는 상위 Vello 잠금을 사용한다.
- `Cargo.toml`: `[dependencies.vello] version = "0.10.0"` -> `"0.12.0"`,
  and the same bump in `[dev-dependencies.vello]` for in-tree work.
- No source edits: velato's `vello::Scene` surface (push_layer /
  push_clip_layer / pop_layer / fill / stroke) is signature-identical
  between vello 0.10 and 0.12, verified by compilation.

REMOVE WHEN: upstream velato releases a version on vello 0.12+.
