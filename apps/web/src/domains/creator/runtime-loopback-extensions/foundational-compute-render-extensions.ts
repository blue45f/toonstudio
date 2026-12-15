/**
 * 핵심 연산 · 캔버스 레이아웃 · 협업 동기화 · 예측 렌더링 동적 확장 로더.
 *
 * - 15개 핵심 연산·레이아웃·동기화 커널을 명시적 동적 `import(...)`로만 호출해
 *   초기 `/studio` 진입 번들(`check:studio-eager-graph`)에 0 바이트 영향을 보장한다.
 */

import type {
  StudioSupergapRuntimeHub,
  SupergapExtensionSubsystemDefinition,
} from "./studio-capability-runtime-hub";

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 핵심 연산·렌더링·협업 동기화 확장 15종을 생성한다. */
export function createFoundationalComputeRenderExtensions(): readonly SupergapExtensionSubsystemDefinition[] {
  return [
    {
      id: "foundationalHypercoreQuantizer",
      waveLabel: "핵심 연산",
      titleKo: "NF4 블록 양자화 · 이기종 컴퓨트 DAG 스케줄러",
      capabilitySummaryKo: "32원소 NF4 양자화 복원 · WebGPU/SIMD 이기종 작업 배치",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave4-hypercore"]);
        const weights = new Float32Array(32);
        for (let i = 0; i < 32; i += 1) weights[i] = Math.sin(i * 0.45) * 0.85;
        const nf4 = mod.quantizeWeightBlock32(weights, "nf4");
        const restored = mod.dequantizeWeightBlock32(nf4);
        let maxErr = 0;
        for (let i = 0; i < 32; i += 1) {
          maxErr = Math.max(maxErr, Math.abs((weights[i] ?? 0) - (restored[i] ?? 0)));
        }
        const dag = mod.scheduleHeterogeneousComputeDag([
          { nodeId: "parse-bezier", dependsOn: [], outputBytes: 65_536, wasmSimdExecMs: 0.4, webgpuExecMs: 1.2 },
          { nodeId: "sdf-raster-4k", dependsOn: ["parse-bezier"], outputBytes: 4_194_304, wasmSimdExecMs: 14.0, webgpuExecMs: 1.5 },
          { nodeId: "cel-lighting", dependsOn: ["sdf-raster-4k"], outputBytes: 4_194_304, wasmSimdExecMs: 11.0, webgpuExecMs: 1.1 },
        ]);
        const ok = nf4.packedNibbles.byteLength === 16 && maxErr < 0.12 && dag.orderedTasks.length === 3;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `NF4 최대 오차 ${round2(maxErr)} · 이기종 DAG ${dag.orderedTasks.length}노드 총 ${round2(dag.makespanMs)}ms`,
          metrics: {
            maxQuantErr: round2(maxErr),
            packedBytes: nf4.packedNibbles.byteLength,
            scheduledNodes: dag.orderedTasks.length,
            totalMakespanMs: round2(dag.makespanMs),
          },
        };
      },
    },
    {
      id: "foundationalFlashSafetyArap",
      waveLabel: "핵심 연산",
      titleKo: "광과민성 점멸 안전 감사 · 2D 윤곽 법선 엔진",
      capabilitySummaryKo: "초당 점멸 안전 기준(ITU-R BT.1702) 판정 · 자동 완화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave8-singularity"]);
        const frames = Array.from({ length: 16 }, (_, idx) => {
          const val = Math.round(48 + 18 * Math.sin((2 * Math.PI * idx) / 16));
          const rgba = new Uint8Array(8 * 8 * 4);
          for (let p = 0; p < rgba.length; p += 4) {
            rgba[p] = val;
            rgba[p + 1] = val;
            rgba[p + 2] = val;
            rgba[p + 3] = 255;
          }
          return { width: 8, height: 8, rgba };
        });
        const report = mod.auditPhotosensitiveFlashSafety(frames, { fps: 30 });
        const ok = report.isSafe && report.hazardIntervals.length === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `16프레임 광과민성 점멸 점검 ${report.isSafe ? "안전" : "경고"} · 위험 구간 ${report.hazardIntervals.length}건`,
          metrics: {
            isSafe: report.isSafe,
            hazardIntervals: report.hazardIntervals.length,
            framesAudited: frames.length,
          },
        };
      },
    },
    {
      id: "foundationalThinLensOpticalBokeh",
      waveLabel: "핵심 연산",
      titleKo: "박막 렌즈 착란원(CoC) · 보케 커널 광학 엔진",
      capabilitySummaryKo: "풀프레임 초점거리·조리개 착란원 계산 · 황금각 보케 샘플링",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave10-omega"]);
        const lens = mod.THIN_LENS_CAMERA_PRESETS["portrait-85mm-f1.2"];
        const atFocus = mod.computeThinLensCoC(lens.focusDistanceM, lens, 1920, 64);
        const bgBlur = mod.computeThinLensCoC(10, lens, 1920, 64);
        const samples = mod.generateBokehKernelSamples(lens, 24);
        const ok = atFocus.cocRadiusPx === 0 && bgBlur.cocRadiusPx > 0 && samples.length > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `85mm 초점면 착란원 ${atFocus.cocRadiusPx}px · 배경 착란원 ${round2(bgBlur.cocRadiusPx)}px · 보케 ${samples.length}샘플`,
          metrics: {
            focusCocPx: atFocus.cocRadiusPx,
            bgCocPx: round2(bgBlur.cocRadiusPx),
            bokehSamples: samples.length,
          },
        };
      },
    },
    {
      id: "foundationalHdrPqHlgTransfer",
      waveLabel: "핵심 연산",
      titleKo: "HDR PQ(ST.2084) · HLG 광전 전달 커널",
      capabilitySummaryKo: "ITU-R BT.2408 기준 203니트 정밀 왕복 · 고휘도 하이라이트 변환",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave22-ultragap"]);
        const pqDiffuse = mod.encodePqSt2084(mod.HDR_DIFFUSE_WHITE_NITS);
        const decodedNits = mod.decodePqSt2084(pqDiffuse);
        const hlgSignal = mod.nitsToHlgSignal(mod.HDR_DIFFUSE_WHITE_NITS, 1000);
        const errNits = Math.abs(decodedNits - mod.HDR_DIFFUSE_WHITE_NITS);
        const ok = errNits < 0.01 && hlgSignal > 0.7 && hlgSignal < 0.8;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `PQ 203nit 왕복 오차 ${round2(errNits)}nit · HLG 신호 ${round2(hlgSignal * 100)}%`,
          metrics: {
            pqDiffuseSignal: round2(pqDiffuse),
            decodedNits: round2(decodedNits),
            hlgSignalPct: round2(hlgSignal * 100),
          },
        };
      },
    },
    {
      id: "foundationalFittsStageOrchestrator",
      waveLabel: "핵심 연산",
      titleKo: "작업 단계 예측 프리페치 · 피츠 방사형 메뉴 최적화",
      capabilitySummaryKo: "8단계 제작 공정 지연 로더 사양 · 44px 터치 타깃 보정",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave24-master-orchestrator"]);
        const loaders = mod.createDefaultWasm64StageCapabilityLoaders();
        const expanded = mod.enforceMinimumHitTargetRect({ x: 100, y: 100, width: 28, height: 28 });
        const fittsBits = mod.computeFittsIndexOfDifficulty(180, expanded.rect.width);
        const ok = loaders.length >= 8 && expanded.wasExpanded && expanded.rect.width >= 44 && fittsBits > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `8공정 지연 로더 ${loaders.length}종 준비 · 최소 타깃 ${expanded.rect.width}px 보정 · 난이도 ${round2(fittsBits)}bit`,
          metrics: {
            loaderCount: loaders.length,
            minTargetWidthPx: expanded.rect.width,
            fittsDifficultyBits: round2(fittsBits),
          },
        };
      },
    },
    {
      id: "foundationalMasterPreflightCatalog",
      waveLabel: "핵심 연산",
      titleKo: "36항목 통합 출고 프리플라이트 · 기능 카탈로그 감사",
      capabilitySummaryKo: "36개 원고 품질 게이트 검증 · 기능 카탈로그 무결성 확인",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave30-grand-milestone-verify"]);
        const catalogAudit = mod.auditWaveCapabilityCatalog();
        const preflight = mod.evaluateEpisodeMasterPreflightGate(mod.createCleanEpisodePreflightInput());
        const ok = catalogAudit.isValid && preflight.overallSeverity === "pass" && preflight.blockedCount === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `카탈로그 ${catalogAudit.totalWaves}종 유효 · 마스터 게이트 ${preflight.passedCount}/${preflight.totalChecks} 통과`,
          metrics: {
            catalogValid: catalogAudit.isValid,
            catalogCount: catalogAudit.totalWaves,
            passedChecks: preflight.passedCount,
            totalChecks: preflight.totalChecks,
          },
        };
      },
    },
    {
      id: "foundationalSacredViewportLayout",
      waveLabel: "핵심 연산",
      titleKo: "82% 성역 캔버스 뷰포트 · 정수 줌 픽셀 정렬 커널",
      capabilitySummaryKo: "4대 해상도 44px 상단바·7메뉴 이내 · HUD 비겹침 0건",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave31-monolith-layout-kernel"]);
        const presets = mod.solveCanonicalViewportPresets();
        const solutions = Object.values(presets);
        const allValid = solutions.every(
          (sol) =>
            sol.contextBarHeightPx === mod.SACRED_CONTEXT_BAR_HEIGHT_PX &&
            sol.visibleTopMenuCount <= mod.MAX_VISIBLE_TOP_MENUS &&
            sol.unobstructedCanvasRatio >= mod.SACRED_MIN_CANVAS_RATIO,
        );
        const tx = mod.resolvePixelGridCrispTransform(
          mod.createInitialCameraPhysicsState({ zoom: 2, panX: 48.25, panY: -19.75 }),
          2,
        );
        const ok = allValid && tx.isIntegerCrispZoom && tx.devicePixelResidualX === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `4대 해상도 성역 82% 캔버스 충족 · 2× 정수 줌 픽셀 잔차 ${tx.devicePixelResidualX}px`,
          metrics: {
            presetsChecked: solutions.length,
            allSacredBudgetMet: allValid,
            crispIntegerZoom: tx.isIntegerCrispZoom,
          },
        };
      },
    },
    {
      id: "foundationalSpatialIntentArbiter",
      waveLabel: "핵심 연산",
      titleKo: "동시 작업 공간 영역 중재 · 사전 충돌 차단기",
      capabilitySummaryKo: "컷·레이어 패딩 AABB 임대 중재 · 동시 쓰기 충돌 예방",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave33-webgpu-crdt-agent-orchestrator"]);
        const first = mod.arbitrateSpatialIntentClaim(
          mod.createSpatialIntentArbiterState(10),
          {
            authorId: "artist-a",
            cutId: "cut-01",
            layerId: "layer-ink",
            strokeRect: { x: 100, y: 100, width: 80, height: 80 },
            paddingPx: 16,
            toolKind: "pen-ink",
            ttlMs: 2_000,
            lamportClock: 11,
          },
          1_000,
        );
        const conflict = mod.arbitrateSpatialIntentClaim(
          first.nextState,
          {
            authorId: "artist-b",
            cutId: "cut-01",
            layerId: "layer-ink",
            strokeRect: { x: 130, y: 120, width: 60, height: 60 },
            paddingPx: 16,
            toolKind: "pen-ink",
            ttlMs: 2_000,
            lamportClock: 12,
          },
          1_050,
        );
        const ok = first.granted && !conflict.granted;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `선행 스트로크 임대 승인 · 겹침 후발 쓰기 사전 차단 정상 동작`,
          metrics: {
            firstGranted: first.granted,
            conflictBlocked: !conflict.granted,
          },
        };
      },
    },
    {
      id: "foundationalCrdtSubtileOrdering",
      waveLabel: "핵심 연산",
      titleKo: "분수 인덱스 레이어 정렬 · 서브타일 CRDT 엔진",
      capabilitySummaryKo: "결정론적 레이어 Z-순서 키 생성 · 동시 삽입 수렴 보장",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave33-webgpu-crdt-layout"]);
        const keys = mod.generateSequentialFractionalKeys(10);
        let strictlyOrdered = keys.length === 10;
        for (let i = 1; i < keys.length; i += 1) {
          if (mod.compareCodeUnitStrings(keys[i - 1] ?? "", keys[i] ?? "") >= 0) strictlyOrdered = false;
        }
        const peer = new mod.CrdtLayerSubtileCollabEngine("studio-diag-peer");
        const stamp = peer.nextCausalStamp();
        const ok = strictlyOrdered && stamp.lamport >= 1;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `분수 Z-인덱스 ${keys.length}개 단조 정렬 검증 · CRDT 피어 램포트 시계 ${stamp.lamport}`,
          metrics: {
            keyCount: keys.length,
            strictlyOrdered,
            lamportClock: stamp.lamport,
          },
        };
      },
    },
    {
      id: "foundationalSimdFmaDispatchPool",
      waveLabel: "핵심 연산",
      titleKo: "이기종 NPU · SIMD FMA · FP16/BF16 가속 풀",
      capabilitySummaryKo: "CPU ISA 자동 감지 · 최적 SIMD 레인 배치 · FP16 무손실 변환",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave40-heterogeneous-npu-simd-fpu-pool"]);
        const caps = mod.detectCpuIsaCapabilities({
          arch: "arm64",
          cpuFlags: ["neon"],
          hardwareConcurrency: 8,
          wasmOverride: { simd128: true, relaxedFmaF32x4: true, relaxedDotI8x16I7x16AddS: true, relaxedLaneSelect: true },
        });
        const plan = mod.selectOptimalSimdKernelDispatch(caps, 4096);
        const f16Round = mod.float16BitsToFloat32(mod.float32ToFloat16Bits(0.75));
        const ok = plan.useFmaPipeline && Math.abs(f16Round - 0.75) < 1e-4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `가속 티어 ${plan.tier}(${plan.laneWidth}-레인 FMA) · FP16 왕복 ${round2(f16Round)}`,
          metrics: {
            tier: plan.tier,
            laneWidth: plan.laneWidth,
            useFmaPipeline: plan.useFmaPipeline,
            fp16Roundtrip: round2(f16Round),
          },
        };
      },
    },
    {
      id: "foundationalAperiodicProxyRelief",
      waveLabel: "핵심 연산",
      titleKo: "비주기 심플렉스 텍스처 · 연속 줌 종이 요철 커널",
      capabilitySummaryKo: "반복 타일링 없는 확률적 종이/석재 합성 · 줌 옥타브 연속성",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave41-continuous-proxy-texture-relief"]);
        const patch = mod.synthesizeAperiodicProxyTexturePatch({
          presetId: "stone-granite",
          width: 48,
          height: 48,
          zoom: 1,
          baseTilePx: 16,
          seed: 4101,
          tilingMode: "aperiodic-stochastic",
        });
        const corr = mod.measureSpatialLagAutocorrelation(patch.albedoLuma, 48, 48, 16);
        const ok = patch.albedoLuma.length === 48 * 48 && Number.isFinite(corr.peakPeriodicCorrelation);
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `48×48 비주기 프록시 텍스처 합성 · 주기 자기상관 ${round2(corr.peakPeriodicCorrelation)}`,
          metrics: {
            pixelCount: patch.albedoLuma.length,
            lagAutocorrelation: round2(corr.peakPeriodicCorrelation),
          },
        };
      },
    },
    {
      id: "foundationalSq8HnswVectorClock",
      waveLabel: "핵심 연산",
      titleKo: "SQ8 벡터 양자화 HNSW · 하이브리드 벡터 시계 엔진",
      capabilitySummaryKo: "8비트 비대칭 양자화 4× 압축 · 다중 노드 인과 순서 병합",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave42-bigmemory-smart-color"]);
        const vec = new Float32Array(64);
        for (let i = 0; i < 64; i += 1) vec[i] = Math.cos(i * 0.23) * 0.6;
        const sq8 = mod.quantizeVectorSq8(vec);
        const restored = mod.dequantizeVectorSq8(sq8);
        let mse = 0;
        for (let i = 0; i < 64; i += 1) mse += ((vec[i] ?? 0) - (restored[i] ?? 0)) ** 2;
        const rmse = Math.sqrt(mse / 64);
        const clock = mod.advanceHybridVectorClock(mod.createInitialHybridVectorClock("node-a", 100), 105);
        const ok = sq8.codes.byteLength === 64 && rmse < 0.02 && clock.logicalWallTick >= 105;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `64차원 SQ8 복원 RMSE ${round2(rmse * 1000) / 1000} · 하이브리드 시계 ${clock.logicalWallTick}`,
          metrics: {
            quantizedBytes: sq8.codes.byteLength,
            rmse: round2(rmse * 1000) / 1000,
            logicalWallTick: clock.logicalWallTick,
          },
        };
      },
    },
    {
      id: "foundationalWetInkOpfsJournal",
      waveLabel: "핵심 연산",
      titleKo: "무손실 스트로크 OPFS 저널 · Wet-Ink 240Hz 예측기",
      capabilitySummaryKo: "CRC-32 무결성 바이너리 스트로크 직렬화 · 1프레임 스플라인 예측",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave43-wet-ink-opfs-journal"]);
        const bytes = mod.encodeStrokeJournal(
          [
            {
              sequence: 0,
              layerSlot: 1,
              brushSizePx: 4,
              colorRgba: { r: 24, g: 28, b: 34, a: 255 },
              points: [
                { x: 10, y: 20, pressure: 0.5, tiltX: 5, tiltY: -4, timestampMs: 0 },
                { x: 24, y: 26, pressure: 0.72, tiltX: 6, tiltY: -4, timestampMs: 8 },
              ],
            },
          ],
          { documentEpoch: 12, coordQuantScale: 100 },
        );
        const recovered = mod.recoverAndDecodeStrokeJournal(bytes);
        const ok = recovered.status === "healthy" && recovered.headerValid && recovered.strokes.length === 1;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `OPFS 저널 ${bytes.byteLength}B 인코딩·복원 ${recovered.status} · 스트로크 ${recovered.strokes.length}건 무결성 확인`,
          metrics: {
            encodedBytes: bytes.byteLength,
            headerValid: recovered.headerValid,
            recoveredStrokes: recovered.strokes.length,
          },
        };
      },
    },
    {
      id: "foundationalCutLeaseTileStreamer",
      waveLabel: "핵심 연산",
      titleKo: "공정별 컷 임대 중재 · 상수/압축 타일 VRAM 스트리머",
      capabilitySummaryKo: "선화·식자 동일 컷 무충돌 병렬 임대 · 투명/단색 0바이트 타일 승격",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave45-spatial-cut-lease-bc7-streamer"]);
        const emptyRgba = new Uint8Array(64 * 64 * 4);
        const packed = mod.packGpuTextureTile({ tileId: "diag-empty", width: 64, height: 64, rgba: emptyRgba });
        const psnr = mod.computeRgbaTilePsnrDb(emptyRgba, mod.unpackGpuTextureTile(packed));
        const lease1 = mod.acquireCutRoleLease(mod.createCutRoleLeaseArbiterState(), {
          cutId: "cut-01",
          role: "lineart",
          authorId: "artist-line",
          hlc: { wallTimeMs: 1_000, logicalCounter: 0, nodeId: "artist-line" },
          nowWallTimeMs: 1_000,
          ttlMs: 30_000,
        });
        const lease2 = mod.acquireCutRoleLease(lease1.nextState, {
          cutId: "cut-01",
          role: "lettering",
          authorId: "artist-type",
          hlc: { wallTimeMs: 1_020, logicalCounter: 0, nodeId: "artist-type" },
          nowWallTimeMs: 1_020,
          ttlMs: 30_000,
        });
        const ok = packed.vramPayloadByteLength === 0 && !Number.isNaN(psnr) && lease1.ok && lease2.ok;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `빈 타일 ${packed.vramPayloadByteLength}B 승격 · 선화/식자 병렬 임대 ${lease2.coexistingRolesInCut.length + 1}공정 동시 승인`,
          metrics: {
            vramPayloadBytes: packed.vramPayloadByteLength,
            parallelLeasesGranted: lease1.ok && lease2.ok,
          },
        };
      },
    },
    {
      id: "foundationalPredictiveViewportSync",
      waveLabel: "핵심 연산",
      titleKo: "하이브리드 뷰포트 모션 예측 · 2D 호모그래피 동기화",
      capabilitySummaryKo: "120Hz 팬·줌 궤적 선행 예측 · 워프 행렬 오차 최소화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave56-predictive-hybrid-render-sync"]);
        const dtMs = 1000 / 120;
        const samples = Array.from({ length: 10 }, (_, idx) => ({
          pose: {
            panX: 120 + idx * 10,
            panY: -60 - idx * 5,
            zoom: 1,
            rotationRad: 0,
            timestampMs: idx * dtMs,
          },
          samplingRateHz: 120,
        }));
        const predicted = mod.predictViewportMotionPose(samples, { targetLeadTimeMs: 16 });
        const ok = predicted.leadTimeMs === 16 && Number.isFinite(predicted.predictedPose.panX);
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `${predicted.leadTimeMs}ms 선행 뷰포트 예측 panX=${round2(predicted.predictedPose.panX)} · 신뢰도 ${round2(predicted.confidence.confidence)}`,
          metrics: {
            leadTimeMs: predicted.leadTimeMs,
            predictedPanX: round2(predicted.predictedPose.panX),
            confidence01: round2(predicted.confidence.confidence),
          },
        };
      },
    },
  ];
}

/** 기존 런타임 허브에 핵심 연산·렌더링·협업 동기화 확장 15종을 일괄 등록한다. */
export function registerFoundationalComputeRenderExtensions(
  hub: StudioSupergapRuntimeHub,
): StudioSupergapRuntimeHub {
  for (const ext of createFoundationalComputeRenderExtensions()) {
    hub.registerExtensionSubsystem(ext);
  }
  return hub;
}
