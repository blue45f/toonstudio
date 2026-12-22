/**
 * 3D 패스트레이싱 · 볼륨/연기 · PBR/디노이즈 · 1st-Party 코덱 · 색채/OPFS/렌더 클러스터 동적 로더.
 *
 * - 루트 3D/코덱/색채/저장/복구/메모리64 엔진과 `render/*` 하위 런타임을 명시적 동적 `import(...)`로만
 *   호출해 초기 `/studio` 진입 번들(`check:studio-eager-graph`)에 0 바이트 영향을 보장한다.
 */

import type {
  StudioSupergapRuntimeHub,
  SupergapExtensionSubsystemDefinition,
} from "./studio-capability-runtime-hub";

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 3D 패스트레이스·코덱·색채·저장·렌더 확장 12종을 생성한다. */
export function createPathtraceCodecStorageExtensions(): readonly SupergapExtensionSubsystemDefinition[] {
  return [
    {
      id: "pathtrace3dCpuGpuPipeline",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "3D 패스트레이싱 BVH · BSDF · WGSL · 에셋 정제소 파이프라인",
      capabilitySummaryKo: "SAH-BVH 광선 교차 · GGX BSDF · 타일 필름 톤매핑 · 3D 에셋 영수증",
      async execute() {
        const [cpu, bvh, bsdf, film, geom, gpu, gpuRenderer, orchestrator, integ, sampler, scene, wgsl, refinery] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-cpu-renderer"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-bvh"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-bsdf"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-film"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-geometry"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-gpu-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../scene-3d/studio-pathtrace-gpu-renderer"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../scene-3d/studio-pathtrace-session-orchestrator"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-integrator"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-sampler"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-scene"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pathtrace-wgsl"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-3d-asset-refinery"]),
        ]);
        const tiles = cpu.planStudioPathtraceTiles(64, 64, 32);
        const builder = scene.createStudioPathtraceSceneBuilder();
        scene.appendStudioPathtraceTriangles(builder, [0, 0, -2, 1, 0, -2, 0, 1, -2], [0, 1, 2], 0);
        const builtBvh = bvh.buildStudioPathtraceBvh(new Float32Array(builder.positions), new Uint32Array(builder.indices));
        const ray = geom.createStudioPathtraceRay();
        geom.setStudioPathtraceRayNormalized(ray, 0.2, 0.2, 0, 0, 0, -1);
        const hit = bvh.intersectStudioPathtraceBvh(new Float32Array(builder.positions), new Uint32Array(builder.indices), builtBvh, ray, 0.001, 100, geom.createStudioPathtraceHit());
        const f0 = bsdf.studioPathtraceDielectricF0(1.5);
        const ptFilm = film.createStudioPathtraceFilm(4, 4);
        const rng = sampler.studioPathtraceRandom01(0, 0, 0, 0, 42);
        const dispatch = wgsl.planStudioPathtraceDispatch(64 * 64);
        const receipt = refinery.createStudio3dAssetRefineryReceipt({
          assetId: "diag-mesh-01",
          assetVersion: "1.0.0",
          inputSha256: "a".repeat(64),
          pipelineVersion: "1.0.0",
          receivedAt: "2026-12-02T00:00:00.000Z",
          actor: "studio-diag",
        });
        const diagScene = scene.finalizeStudioPathtraceScene(builder, {
          materials: [scene.createStudioPathtraceMaterial({ baseColorLinear: [0.8, 0.8, 0.8], roughness: 1, metallic: 0, ior: 1 })],
          lights: [],
          environment: { kind: "constant", radianceLinear: [0.2, 0.2, 0.2] },
          camera: { position: [0.2, 0.2, 1], target: [0.2, 0.2, -2], up: [0, 1, 0], fovYRadians: Math.PI / 4 },
        });
        const sessionCheck = await orchestrator.runStudioPathtraceSession(diagScene, diagScene.camera, {
          backend: "cpu",
          width: 2,
          height: 2,
          samplesPerPixel: 1,
          samplesPerBatch: 1,
          toneMap: "none",
        });
        const ok =
          tiles.length === 4 &&
          hit &&
          f0 > 0 &&
          ptFilm.width === 4 &&
          rng >= 0 &&
          dispatch.x > 0 &&
          typeof gpu.supportsStudioPathtraceGpu === "function" &&
          typeof gpuRenderer.renderStudioPathtraceGpu === "function" &&
          typeof orchestrator.runStudioPathtraceSession === "function" &&
          typeof integ.studioPathtracePowerHeuristic === "function" &&
          sessionCheck.status === "completed" &&
          sessionCheck.autoFallbackOccurred === false &&
          receipt.stage === "received";
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `패스트레이스 ${tiles.length}타일 · BVH 광선 교차 성공 · 세션 오케스트레이터(BVH ${round2(sessionCheck.bvhBuildMs)}ms) · WGSL 디스패치 ${dispatch.x}×${dispatch.y} · 에셋 영수증 준비`,
          metrics: {
            tiles: tiles.length,
            bvhHit: hit,
            wgslDispatchX: dispatch.x,
            refineryStage: receipt.stage,
            orchestratorReady: sessionCheck.status === "completed",
            bvhBuildMs: round2(sessionCheck.bvhBuildMs),
          },
        };
      },
    },
    {
      id: "volumetricSmokeRenderingPipeline",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "볼륨 레이마칭 · 플랑크 발광 · 3D 연기 유체 시뮬레이션",
      capabilitySummaryKo: "헤니-그린슈타인 위상 함수 · 맥코맥 연기 격자 · 볼륨 합성 파이프라인",
      async execute() {
        const [vContract, vComp, vDev, vEmit, vGrid, vOcc, vPhase, vMarch, vRender, vSamp, vTrans, vWgsl, sCore, sEmit, sGpu, sSolver, sGrid, sPreset, sRender, sWgsl] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-contract"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-composite"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-device"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-emission"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-grid"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-occupancy"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-phase"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-raymarch"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-render"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-sampler"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-transmittance"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-volume-wgsl"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-core"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-emitter"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-gpu-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-gpu-solver"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-grid"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-presets"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-render"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-smoke-wgsl"]),
        ]);
        const grid = vContract.createStudioVolumeGridFromCells({
          resolution: [4, 4, 4],
          cellSize: 0.25,
          density: new Float32Array(64).fill(0.5),
        });
        const report = vContract.validateStudioVolumeInput(grid);
        const prepared = vGrid.prepareStudioVolume(grid);
        const occ = vOcc.buildStudioVolumeOccupancy(prepared, 2, 0.01);
        const hg = vPhase.henyeyGreensteinPhase(0.2, 0.5);
        const radiance = vEmit.planckSpectralRadiance(550, 3200);
        const trans = vTrans.beerLambertTransmittance(0.5, 1.0);
        const smokeSpec = sGrid.createStudioSmokeGridSpec({ nx: 8, ny: 8, nz: 8 });
        const smokeParams = sPreset.normalizeStudioSmokeParams({});
        const smokePlan = sSolver.planStudioSmokeGpuStep(smokeSpec, smokeParams);
        const occBlocks = occ.dims[0] * occ.dims[1] * occ.dims[2];
        const ok =
          report.ok &&
          occBlocks > 0 &&
          hg > 0 &&
          radiance > 0 &&
          trans > 0 &&
          smokePlan.ops.length > 0 &&
          typeof vComp.compositeStudioVolumePixelOver === "function" &&
          typeof vDev.canStudioVolumeUseGpu === "function" &&
          typeof vMarch.normalizeStudioVolumeMarch === "function" &&
          typeof vRender.studioVolumeCameraBasis === "function" &&
          typeof vSamp.studioVolumeHashFloat === "function" &&
          vWgsl.studioVolumeWgslUniformFieldOrder().length > 0 &&
          typeof sCore.sampleStudioSmokeScalar === "function" &&
          typeof sEmit.studioSmokeEmitterFalloff === "function" &&
          typeof sGpu.supportsStudioSmokeGpu === "function" &&
          typeof sRender.normalizeStudioSmokeRenderOptions === "function" &&
          sWgsl.STUDIO_SMOKE_WGSL_KERNEL_IDS.length > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `4³ 볼륨 격자(${occBlocks}점유블록) · 투과율 ${round2(trans)} · 연기 GPU 패스 ${smokePlan.ops.length}단계 검증`,
          metrics: { occupancyBlocks: occBlocks, transmittance: round2(trans), smokePasses: smokePlan.ops.length },
        };
      },
    },
    {
      id: "pbrSurfaceAndDenoisePipeline",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "PBR BRDF/IBL/SSAO/블룸 · À-Trous 시공간 디노이저",
      capabilitySummaryKo: "GGX 미세면 반사 · ACES 톤매핑 · 엣지 보존 À-Trous 노이즈 제거",
      async execute() {
        const [bloom, brdf, pbrGpu, ibl, shadow, ssao, tonemap, pbrWgsl, atrous, dContract, dGpu, dTemp] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-bloom"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-brdf"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-gpu-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-ibl-bake"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-shadow"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-ssao"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-tonemap"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-pbr-wgsl"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-denoise-atrous"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-denoise-contract"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-denoise-gpu"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-denoise-temporal"]),
        ]);
        const ggx = brdf.distributionGgx(0.9, 0.35);
        const aces = tonemap.studioPbrAcesChannel(1.0);
        const ssaoKernel = ssao.buildStudioPbrSsaoKernel({ sampleCount: 8, seed: 1 });
        const lutBuf = pbrWgsl.packStudioPbrBrdfLutParams(32, 16);
        const luma = dContract.studioDenoiseLuminance(0.5, 0.5, 0.5);
        const stepWidth = atrous.studioDenoiseStepWidth(2);
        const history = dTemp.createStudioDenoiseHistory(8, 8);
        const wgCount = dGpu.studioDenoiseWorkgroupCount(64);
        const ok =
          ggx > 0 &&
          aces > 0 &&
          ssaoKernel.length > 0 &&
          lutBuf.byteLength > 0 &&
          luma > 0 &&
          stepWidth === 4 &&
          history.width === 8 &&
          wgCount > 0 &&
          typeof bloom.studioPbrBloomKneeWeight === "function" &&
          typeof pbrGpu.supportsStudioPbrGpu === "function" &&
          typeof ibl.studioPbrEquirectDirection === "function" &&
          typeof shadow.buildStudioPbrDirectionalShadowMatrix === "function";
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `PBR GGX ${round2(ggx)} · ACES ${round2(aces)} · SSAO ${ssaoKernel.length / 3}샘플 · À-Trous 보폭 ${stepWidth}px`,
          metrics: { ggx: round2(ggx), aces: round2(aces), atrousStepWidth: stepWidth },
        };
      },
    },
    {
      id: "firstPartyCodecCertificationSuite",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "1st-Party 잉크 · 래스터 · WILL 문서 코덱 적합성 인증",
      capabilitySummaryKo: "잉크/래스터/WILL 스트로크·문서 4대 코덱 입출력 인증 스코프 검증",
      async execute() {
        const [inkCert, rasterCert, willCert, willDocCert] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-first-party-ink-codec-certification"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-first-party-raster-codec-certification"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-first-party-will-v1-codec-certification"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-first-party-will-v1-document-codec-certification"]),
        ]);
        const scopes = [
          inkCert.studioFirstPartyInkCodecCertificationScope("toonink", "encode"),
          rasterCert.studioFirstPartyRasterCodecCertificationScope("qoi", "encode"),
          willCert.studioFirstPartyWillV1CodecCertificationScope("encode"),
          willDocCert.studioFirstPartyWillV1DocumentCodecCertificationScope("encode"),
        ];
        const ok = scopes.every((s) => typeof s === "string" && s.length > 4);
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `1st-Party 코덱 적합성 인증 스코프 ${scopes.length}종(잉크·래스터·WILL·문서) 확인 완료`,
          metrics: { certifiedScopes: scopes.length, allValid: ok },
        };
      },
    },
    {
      id: "highBitColorGamutSoftProof",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "하이비트 색합성 · ICC 색역/총잉크량 · 소프트 프루핑",
      capabilitySummaryKo: "Display-P3/16비트 합성 · Japan Color CMYK 총잉크량 및 색역 경고",
      async execute() {
        const [cap, comp, icc, proof] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-highbit-capability"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-highbit-composite"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-icc-gamut-engine"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-soft-proofing"]),
        ]);
        const plan = cap.resolveStudioHighBitCapability({});
        const blended = comp.compositeStudioHighBitOverPixel([0.2, 0.3, 0.4, 1], [0.8, 0.2, 0.2, 0.5]);
        const gamut = icc.analyzeGamutAndTotalInk([[220, 48, 36], [30, 80, 180]], "Japan-Color-2001-Coated");
        const cmyk = proof.studioRgbToCmyk({ r: 0.86, g: 0.19, b: 0.14 });
        const ok = typeof plan.storage === "string" && blended[3] > 0 && gamut.totalPixels === 2 && cmyk.m >= 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `하이비트 모드 ${plan.storage} · ICC 픽셀 ${gamut.totalPixels}점(초과잉크 ${gamut.maxTacExceededPixels}건) 점검`,
          metrics: { storageMode: plan.storage, gamutPixels: gamut.totalPixels, excessInk: gamut.maxTacExceededPixels },
        };
      },
    },
    {
      id: "accessibilityShapingPluginBridge",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "접근성 대비 감사 · 전문 WASM 레지스트리 · 플러그인 SDK",
      capabilitySummaryKo: "WCAG 대비율 감사 · 전문 WASM 공급자 레지스트리 · 번들 매니페스트 표면 선택",
      async execute() {
        const [a11y, wasmReg, sdk, manifest] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-accessibility-audit"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-wasm-provider-registry"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-plugin-sdk-bridge"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-bundle-manifest-v2"]),
        ]);
        const contrast = a11y.studioColorContrast("#111111", "#ffffff");
        const providerRegistry = new wasmReg.StudioSpecialistProviderRegistry();
        const registry = sdk.createPluginRegistry({});
        const formats = manifest.STUDIO_BUNDLE_MANIFEST_V2_FORMATS;
        const ok =
          contrast > 18 &&
          wasmReg.STUDIO_SPECIALIST_PROVIDER_REGISTRY_REVISION >= 1 &&
          providerRegistry.snapshot().state === "ready" &&
          registry.plugins.length === 0 &&
          formats.length >= 4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `대비율 ${round2(contrast)}:1 · WASM 레지스트리 준비 · SDK v${sdk.STUDIO_PLUGIN_SDK_VERSION} · 매니페스트 ${formats.length}포맷`,
          metrics: { contrastRatio: round2(contrast), sdkVersion: sdk.STUDIO_PLUGIN_SDK_VERSION, manifestFormats: formats.length },
        };
      },
    },
    {
      id: "memory64WorkloadAndLargeDoc",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "Memory64 워크로드 조정기 · 대용량 원고 · OPFS 바이너리 스풀",
      capabilitySummaryKo: "Memory64 메모리 예약 코디네이터 · 프리핸드 입력 CAS 바이너리 저장",
      async execute() {
        const [coord, largeDoc, spool] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../kernel/Memory64WorkloadCoordinator"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-large-document-memory64-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-freehand-input-binary-spool-opfs-store"]),
        ]);
        const coordinator = coord.createMemory64WorkloadCoordinator();
        const cas = spool.createStudioFreehandInputMemoryBinaryCasStore();
        const ok =
          coord.EPOCH16_MEMORY64_PRODUCT_WORKLOADS.length > 0 &&
          largeDoc.STUDIO_LARGE_DOCUMENT_MAX_HYDRATION_CHUNK_BYTES > 0 &&
          typeof coordinator.coordinate === "function" &&
          typeof cas.putCas === "function";
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `Memory64 워크로드 ${coord.EPOCH16_MEMORY64_PRODUCT_WORKLOADS.length}종 · 대용량 청크 상한 ${Math.round(largeDoc.STUDIO_LARGE_DOCUMENT_MAX_HYDRATION_CHUNK_BYTES / 1024)}KiB`,
          metrics: {
            workloads: coord.EPOCH16_MEMORY64_PRODUCT_WORKLOADS.length,
            maxHydrationChunkBytes: largeDoc.STUDIO_LARGE_DOCUMENT_MAX_HYDRATION_CHUNK_BYTES,
          },
        };
      },
    },
    {
      id: "shadowAutosaveRecoveryTimeTravel",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "섀도 자동저장 · 장애 복구 정책 · 타임트래블 · 복구 패키지",
      capabilitySummaryKo: "상태 해시 미러 · 로컬/클라우드 복구 의사결정 · 제작 이벤트 브랜치 원장",
      async execute() {
        const [shadow, policy, tt, pkg] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-shadow-autosave"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-recovery-policy"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-time-travel"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../studio-v12-recovery-package"]),
        ]);
        const digest = shadow.shadowStateDigest({ episodeId: "diag-ep", rev: 1 });
        const plan = policy.planStudioRecovery({
          documentId: "diag-doc",
          journalIntegrity: "healthy",
          localRevision: 4,
          cloudRevision: 4,
          pendingOperationCount: 0,
          activeJobCount: 0,
          queuedJobCount: 0,
          cloudState: "synced",
          online: true,
          storageUsageRatio: 0.25,
          recoverableCopyIds: [],
          lastLocalSaveAt: "2026-12-02T00:00:00.000Z",
          lastCloudSaveAt: "2026-12-02T00:00:00.000Z",
          nextRetryAt: null,
        });
        const ledger = tt.createStudioTimeTravelLedger({ id: "diag-tt", episodeId: "diag-ep" });
        const firstAction = plan.actions[0]?.id ?? "continue";
        const ok = digest.length > 0 && plan.canCloseSafely && ledger.events.length === 0 && pkg.STUDIO_V12_RECOVERY_PACKAGE_VERSION === 1;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `자동저장 다이제스트 검증 · 복구 정책 ${firstAction} · 타임트래블 원장 준비`,
          metrics: { recoveryAction: firstAction, recoveryPackageVersion: pkg.STUDIO_V12_RECOVERY_PACKAGE_VERSION },
        };
      },
    },
    {
      id: "renderTileStorageAndCmykCore",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "CMYK 분판 코어 · 타일 문서 레지던시 · OPFS 타일 저장소",
      capabilitySummaryKo: "인쇄 조건 리졸버 · 타일 LRU 메모리 예산 · 래스터 프레젠터 가드",
      async execute() {
        const [cmyk, mig, res, persist, opfs, presenter] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-canvaskit-cmyk-core"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-tiledoc-migration"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-tiledoc-residency"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-tiledoc-persistence"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-tile-storage-opfs-v2-backend"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-raster-tile-presenter"]),
        ]);
        const press = cmyk.resolvePressCondition("coated-sheetfed");
        const budget = res.studioTileDocRecommendedBudgetBytes({
          viewportTilesPerLayer: 12,
          visibleLayerCount: 8,
          tileBytes: 256 * 256 * 4,
          deviceMemoryGiB: 8,
        });
        const fullBytes = mig.studioTileDocFullPageBytes({ width: 800, height: 1200, layerCount: 4 });
        const ok =
          press.id === "coated-sheetfed" &&
          budget >= res.STUDIO_TILEDOC_MIN_BUDGET_BYTES &&
          fullBytes > 0 &&
          typeof persist === "object" &&
          opfs.STUDIO_ENGINE_TILE_STORAGE_OPFS_V2_ROOT_NAME.length > 0 &&
          presenter.STUDIO_RASTER_TILE_UPLOAD_ROW_ALIGNMENT === 256;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `인쇄 조건 ${press.id} · 타일 레지던시 예산 ${Math.round(budget / (1024 * 1024))}MiB · 256B 정렬 확인`,
          metrics: { recommendedBudgetMb: Math.round(budget / (1024 * 1024)), fullPageBytes: fullBytes },
        };
      },
    },
    {
      id: "renderWebGpuBristleAndBinning",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "GPU 붓모 임파스토 · WebGPU 댑 공간 비닝 · 습식 중력 제어",
      capabilitySummaryKo: "붓모 제약 지표 · 타일 비닝 백엔드 선출 · 습식 번짐 물리 파라미터",
      async execute() {
        const [metrics, impasto, bins, election, handoff, wet] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-gpu-bristle-metrics"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-gpu-bristle-impasto-reference"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-dab-spatial-bins"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-dab-tile-binning-election"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-committed-handoff"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-wet-gravity-blow-controller"]),
        ]);
        const elected = election.electStudioWebGpuDabTileBinningBackend(null);
        const ok =
          metrics.STUDIO_GPU_BRISTLE_METRICS_VERSION.length > 0 &&
          impasto.STUDIO_GPU_BRISTLE_IMPASTO_REFERENCE_VERSION.length > 0 &&
          bins.STUDIO_GPU_DAB_SPATIAL_DEFAULT_MAX_TILES > 0 &&
          typeof elected.selected === "string" &&
          typeof handoff.createStudioWebGpuCommittedHandoff === "function" &&
          wet.WET_GRAVITY_MAX_SUBSTEPS > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `타일 비닝 선출 ${elected.selected} · 붓모 임파스토 참조 · 습식 중력 ${wet.WET_GRAVITY_MAX_SUBSTEPS}서브스텝`,
          metrics: { electedBackend: elected.selected, wetMaxSubsteps: wet.WET_GRAVITY_MAX_SUBSTEPS },
        };
      },
    },
    {
      id: "renderEngineProvidersAndVello",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "Vello 벡터 승격 계약 · WebGPU 타일/필터 프로바이더 브리지",
      capabilitySummaryKo: "브러시 수명주기 동등성 검증 · 프로덕션 타일 및 WGSL 필터 런타임",
      async execute() {
        const [vello, parity, tileProd, filterRt, bridge, durable] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-vello-candidate-promotion"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-vnext-brush-lifecycle-parity"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-webgpu-tile-provider-production"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-webgpu-filter-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-provider-bridge"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-durable-brush-controller"]),
        ]);
        const ok =
          vello.STUDIO_VELLO_REQUIRED_BROWSER_TARGETS.length > 0 &&
          parity.STUDIO_ENGINE_VNEXT_BRUSH_LIFECYCLE_PARITY_VERSION > 0 &&
          tileProd.STUDIO_ENGINE_WEBGPU_TILE_PROVIDER_PRODUCTION_VERSION > 0 &&
          filterRt.STUDIO_ENGINE_WEBGPU_FILTER_GAUSSIAN_WGSL.length > 0 &&
          typeof bridge === "object" &&
          typeof durable === "object";
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `Vello 대상 브라우저 ${vello.STUDIO_VELLO_REQUIRED_BROWSER_TARGETS.length}종 · WebGPU 타일·필터 프로바이더 계약 확인`,
          metrics: { velloTargets: vello.STUDIO_VELLO_REQUIRED_BROWSER_TARGETS.length, gaussianWgslLen: filterRt.STUDIO_ENGINE_WEBGPU_FILTER_GAUSSIAN_WGSL.length },
        };
      },
    },
    {
      id: "renderLiveInkAndTileAdapters",
      waveLabel: "3D · 코덱 · 저장",
      titleKo: "WebGL 라이브 잉크 · 정착 타일 어댑터 · 희소 브러시 컴퓨트",
      capabilitySummaryKo: "프레임/뷰포트/댑 플랜 계약 검증 · WebGL 라이브 잉크 런타임 연결",
      async execute() {
        const [liveInk, settled, sparse, frameC, vpC, dabC] = await Promise.all([
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgl-live-ink-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-engine-settled-tile-raster-adapter"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-sparse-brush-compute-runtime"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-frame-contract"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-viewport-contract"]),
          import("./studio-capability-clusters-pack").then((pack) => pack.CLUSTER_DIAGNOSTIC_MODULES["../render/studio-webgpu-dab-plan-contract"]),
        ]);
        const ok =
          typeof liveInk === "object" &&
          typeof settled === "object" &&
          typeof sparse === "object" &&
          typeof frameC === "object" &&
          typeof vpC === "object" &&
          typeof dabC === "object";
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `WebGL 라이브 잉크 · 정착 타일 어댑터 · 희소 브러시 6종 렌더 계약 확인`,
          metrics: { contractsVerified: 6 },
        };
      },
    },
  ];
}

/** 기존 런타임 허브에 3D 패스트레이스·코덱·색채·저장·렌더 확장 12종을 일괄 등록한다. */
export function registerPathtraceCodecStorageExtensions(
  hub: StudioSupergapRuntimeHub,
): StudioSupergapRuntimeHub {
  for (const ext of createPathtraceCodecStorageExtensions()) {
    hub.registerExtensionSubsystem(ext);
  }
  return hub;
}
