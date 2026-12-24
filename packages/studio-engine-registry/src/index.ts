export * from "./descriptor";
export * from "./feature-contract";
export * from "./capability-gap-plan";
export * from "./workload-fingerprint";
export * from "./island-compiler";
export * from "./registry";
export * from "./planner";
export * from "./planner-cost-shadow";
export * from "./manifest";
// 발급 장부 자체는 꾸러미 밖으로 내보내지 않는다. 확인된 발급을 풀어 보는 이름만 드러낸다.
export { ProviderActivationError, resolveVerifiedProviderActivationDescriptor } from "./provider-activation-ledger";
export type { VerifiedProviderActivation } from "./provider-activation-ledger";
export * from "./filter-providers";
export * from "./effect-compiler";
export * from "./benchmark-registry";
export * from "./tournament";
export * from "./tournament-execution";
export * from "./provider-quarantine";
export * from "./scene-fingerprint";
// 선택형 WGSL 생성기는 전용 진입점으로 불러와 일반 엔진 레지스트리의 초기 그래프에서 분리한다.
// "@toonstudio/studio-engine-registry/wgsl-variants" 경로는 기존 생성 API를 그대로 제공한다.
export * from "./wgsl-sandbox";
export * from "./wgsl-pipeline-cache";
// The WESL variant compiler imports `*.wesl?raw` sources and the ESM-only `wesl` package, so it
// only loads under Vite. Keeping it out of this barrel lets tsx-run tooling (the brush verifier,
// benchmarks, migration scripts) import brush modules that reach this package through
// `@toonstudio/studio-brush-platform` — the static `wesl` import here was rejecting every one of
// them with ERR_PACKAGE_PATH_NOT_EXPORTED. Import it from
// "@toonstudio/studio-engine-registry/wesl-compile" instead.
export * from "./external-filter-bridge";
// The renderer role ledger is documentation and test evidence, not runtime code. It stays out of
// this barrel so the Studio route bundle does not carry ~35 KiB of ledger notes; import it from
// "@toonstudio/studio-engine-registry/renderer-roles" (tests, the doc generator, CI gates).
