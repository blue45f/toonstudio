/**
 * 장면 · 인체 리깅 · 광학 조명 · 색각 보정 동적 확장 로더.
 *
 * - 12개 장면·리깅·조명·색각 커널을 명시적 동적 `import(...)`로만 호출해
 *   초기 `/studio` 진입 번들(`check:studio-eager-graph`)에 0 바이트 영향을 보장한다.
 */

import type {
  StudioSupergapRuntimeHub,
  SupergapExtensionSubsystemDefinition,
} from "./studio-capability-runtime-hub";

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 장면·리깅·조명·색각 확장 12종을 생성한다. */
export function createSceneRigLightingExtensions(): readonly SupergapExtensionSubsystemDefinition[] {
  return [
    {
      id: "sceneBiomechJointGuard",
      waveLabel: "장면 · 리깅",
      titleKo: "생체역학 관절 가동범위 가드 · 스윙-트위스트 분해",
      capabilitySummaryKo: "무릎·팔꿈치 역방향 과신전 차단 · 쿼터니언 정규화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave7-sovereign"]);
        const rad = (-50 * Math.PI) / 180;
        const half = rad / 2;
        const hyperKnee: readonly [number, number, number, number] = [Math.sin(half), 0, 0, Math.cos(half)];
        const guarded = mod.guardJointPoseQuaternion("knee", hyperKnee);
        const canon = mod.normalizeCanonicalQuaternion(guarded.guardedQuat);
        const ok = guarded.swingClamped && Number.isFinite(canon.quat[3]);
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `무릎 -50° 역과신전 자동 제한(${guarded.swingClamped ? "차단됨" : "통과"}) · 각도 ${round2(guarded.clampedSwingAngleXRad)}rad`,
          metrics: {
            swingClamped: guarded.swingClamped,
            clampedAngleRad: round2(guarded.clampedSwingAngleXRad),
          },
        };
      },
    },
    {
      id: "sceneOledVelvetAndComposition",
      waveLabel: "장면 · 리깅",
      titleKo: "OLED 블랙벨벳 톤매핑 · 시네마토그래피 구도 코치",
      capabilitySummaryKo: "야간 컷 OLED 전력 절감 · 황금나선 구도 기울기 진단",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave9-zenith"]);
        const w = 16;
        const h = 16;
        const nightCut = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < w * h; i += 1) {
          nightCut[i * 4] = 30;
          nightCut[i * 4 + 1] = 36;
          nightCut[i * 4 + 2] = 58;
          nightCut[i * 4 + 3] = 255;
        }
        const power = mod.computeOledPanelPowerMetrics(nightCut);
        const mapped = mod.toneMapOledBlackVelvet(nightCut, { width: w, height: h, targetPowerReductionRatio: 0.3 });
        const ok = mapped.isNightCut && mapped.powerReductionRatio > 0 && power.blueChannelMw >= 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `야간 컷 OLED 전력 ${round2(mapped.powerReductionRatio * 100)}% 절감 · 트루블랙 비율 ${round2(mapped.powerAfter.trueBlackPixelRatio * 100)}%`,
          metrics: {
            isNightCut: mapped.isNightCut,
            powerReductionPct: round2(mapped.powerReductionRatio * 100),
            trueBlackPct: round2(mapped.powerAfter.trueBlackPixelRatio * 100),
          },
        };
      },
    },
    {
      id: "sceneSpectralPigmentAndReading",
      waveLabel: "장면 · 리깅",
      titleKo: "쿠벨카-뭉크 분광 혼색 · 안구 시선 부하 추정기",
      capabilitySummaryKo: "황+청=회화풍 녹색 물리 혼색 · 컷별 시선 이동 부하 산출",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave11-apex"]);
        const mix = mod.mixKubelkaMunkSpectralPigments([
          { srgb: [255, 228, 0], concentration: 0.5 },
          { srgb: [0, 72, 232], concentration: 0.5 },
        ]);
        const [r, g, b] = mix.srgb;
        const ok = g > r && g > b && mix.serverCostKrw === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `황+청 분광 혼색 RGB(${r},${g},${b}) 녹색 우세 재현 · 온디바이스 0원`,
          metrics: {
            mixedR: r,
            mixedG: g,
            mixedB: b,
            greenDominant: g > r && g > b,
          },
        };
      },
    },
    {
      id: "sceneBspLayoutAndDualQuat",
      waveLabel: "장면 · 리깅",
      titleKo: "BSP 출판 컷 분할 · 이중 쿼터니언(DQS) 부피 보존",
      capabilitySummaryKo: "A4 도련·안전여백 컷 배치 · 관절 비틀림 단면 붕괴 0%",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave13-continuum"]);
        const layout = mod.solvePanelBspPageLayout(
          {
            kind: "split",
            id: "root",
            axis: "horizontal",
            ratio: 0.45,
            primary: { kind: "leaf", panelId: "p1", labelKo: "도입 컷" },
            secondary: { kind: "leaf", panelId: "p2", labelKo: "대응 컷" },
          },
          { preset: "A4", bleedMm: 3, safeMarginMm: 5, defaultGutterMm: 4 },
        );
        const ok = layout.panels.length === 2 && layout.bleedBoxMm.width === 216;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `A4 도련(${layout.bleedBoxMm.width}×${layout.bleedBoxMm.height}mm) BSP 컷 ${layout.panels.length}개 분할 완료`,
          metrics: {
            panelCount: layout.panels.length,
            bleedWidthMm: layout.bleedBoxMm.width,
            bleedHeightMm: layout.bleedBoxMm.height,
          },
        };
      },
    },
    {
      id: "sceneCatenaryClothAndPrintSpec",
      waveLabel: "장면 · 리깅",
      titleKo: "현수선 의복 주름 가이드 · 단행본 인쇄 판형 프리플라이트",
      capabilitySummaryKo: "실크·데님 직물 현수선 주름 생성 · 책등 두께 및 도련 검수",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave17-finalcraft"]);
        const cloth = mod.solveCatenaryClothFoldGuides({
          anchors: [
            { id: "shoulder-l", role: "shoulder", position: { x: 80, y: 20 }, pinchIntensity: 0.8 },
            { id: "shoulder-r", role: "shoulder", position: { x: 180, y: 22 }, pinchIntensity: 0.8 },
            { id: "waist", role: "waist", position: { x: 130, y: 92 }, pinchIntensity: 0.7 },
          ],
          fabricPreset: "silk",
          sampleCount: 25,
        });
        const ok = cloth.catenaryCurves.length >= 2 && cloth.serverCostKrw === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `실크 의복 현수선 주름 가이드 ${cloth.catenaryCurves.length}본 생성 완료`,
          metrics: {
            catenaryCurves: cloth.catenaryCurves.length,
            serverCostKrw: cloth.serverCostKrw,
          },
        };
      },
    },
    {
      id: "sceneAnalogManuscriptAndPrism",
      waveLabel: "장면 · 리깅",
      titleKo: "아날로그 B4 원고지 톰보 · 코시 분광 프리즘 광학",
      capabilitySummaryKo: "상업지 B4 재단선·도련선 생성 · 청/적 파장 굴절률 분산 계산",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave19-atelier-perfection"]);
        const b4 = mod.generateAnalogManuscriptTemplate({ presetId: "b4-commercial", dpi: 300 });
        const preset = mod.PRISM_MATERIAL_PRESETS.diamond;
        const nRed = mod.evaluateCauchyRefractiveIndex(mod.SPECTRAL_WAVELENGTHS_NM.red, preset.cauchyA, preset.cauchyB);
        const nBlue = mod.evaluateCauchyRefractiveIndex(mod.SPECTRAL_WAVELENGTHS_NM.blue, preset.cauchyA, preset.cauchyB);
        const ok = b4.canvasWidthPx > 0 && nBlue > nRed;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `B4 300DPI 원고지(${b4.canvasWidthPx}×${b4.canvasHeightPx}px) · 프리즘 색분산 Δn=${round2((nBlue - nRed) * 1000) / 1000}`,
          metrics: {
            canvasWidthPx: b4.canvasWidthPx,
            canvasHeightPx: b4.canvasHeightPx,
            dispersionDeltaN: round2((nBlue - nRed) * 1000) / 1000,
          },
        };
      },
    },
    {
      id: "sceneWotsProvenanceSeal",
      waveLabel: "장면 · 리깅",
      titleKo: "WOTS+ 포스트양자 출처 봉인 · 시차 비폐색 복원 엔진",
      capabilitySummaryKo: "창작자 인간 작업 비율 암호 봉인 검증 · 3D 손 파지 SDF",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave20-grand-finale"]);
        const seal = mod.createWotsPlusProvenanceSeal({
          contentDigestHex: "a9f401bc88317720e4d1cc90112233445566778899aabbccddeeff0011223344",
          secretSeedHex: "studio-diag-provenance-seed",
          humanAuthoredRatio: 0.98,
        });
        const valid = mod.verifyWotsPlusProvenanceSeal(seal);
        const ok = valid && seal.humanAuthoredRatio === 0.98;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `WOTS+ 출처 봉인 검증 ${valid ? "유효" : "실패"} · 인간 작화 비율 ${Math.round(seal.humanAuthoredRatio * 100)}%`,
          metrics: {
            sealValid: valid,
            humanAuthoredPct: Math.round(seal.humanAuthoredRatio * 100),
          },
        };
      },
    },
    {
      id: "sceneOklchWarmthColorScript",
      waveLabel: "장면 · 리깅",
      titleKo: "OKLCH 회차 감정 컬러 스크립트 · 지각 온냉도 분석기",
      capabilitySummaryKo: "sRGB↔OKLCH 무손실 왕복 · 난색/한색 감정 곡선 정량화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave23-autonomous-cadence"]);
        const sunset = { r: 244, g: 148, b: 78 };
        const moon = { r: 64, g: 126, b: 214 };
        const roundtrip = mod.oklchToSrgb(mod.srgbToOklch(sunset));
        const warmScore = mod.computePerceptualWarmth(mod.srgbToOklab(sunset));
        const coolScore = mod.computePerceptualWarmth(mod.srgbToOklab(moon));
        const maxDiff = Math.max(Math.abs(roundtrip.r - sunset.r), Math.abs(roundtrip.g - sunset.g), Math.abs(roundtrip.b - sunset.b));
        const ok = maxDiff <= 1 && warmScore > 0 && coolScore < 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `OKLCH 왕복 오차 ${maxDiff}/255 · 석양 온기 ${round2(warmScore)} vs 월광 냉기 ${round2(coolScore)}`,
          metrics: {
            maxRoundtripDiff: maxDiff,
            warmthScore: round2(warmScore),
            coolnessScore: round2(coolScore),
          },
        };
      },
    },
    {
      id: "sceneDaltonizedCvdPalette",
      waveLabel: "장면 · 리깅",
      titleKo: "색각이상(CVD) 팔레트 충돌 검출 · OKLCH 자동 교정기",
      capabilitySummaryKo: "적·녹·청황 3종 색각 혼동 쌍 탐지 · 구분 가능한 팔레트 자동 보정",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave26-color-blindness-subsurface-qa"]);
        const solved = mod.solveOklchDaltonizedPalette(
          [
            { id: "fire", labelKo: "화염 스킬", role: "faction", srgb: { r: 214, g: 68, b: 56 } },
            { id: "forest", labelKo: "숲 방어막", role: "faction", srgb: { r: 78, g: 156, b: 64 } },
            { id: "ice", labelKo: "빙결 말풍선", role: "balloon", srgb: { r: 58, g: 132, b: 216 } },
          ],
          { minDistinguishableDeltaE: 0.095 },
        );
        const ok = solved.allPairsDistinguishable && solved.afterAudit.confusionPairs.length === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `색각 충돌 ${solved.beforeAudit.confusionPairs.length}쌍→${solved.afterAudit.confusionPairs.length}쌍 해소 · 전 유형 구분 가능`,
          metrics: {
            beforeConfusions: solved.beforeAudit.confusionPairs.length,
            afterConfusions: solved.afterAudit.confusionPairs.length,
            allDistinguishable: solved.allPairsDistinguishable,
          },
        };
      },
    },
    {
      id: "sceneProportionCanonInvariant",
      waveLabel: "장면 · 리깅",
      titleKo: "원근 등신비 캐논 잠금 · 캐릭터 비율 이탈 검증기",
      capabilitySummaryKo: "로판 7.5등신·액션 8.5등신·SD 3등신 불변식 검증 · 지면 접지",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave48-perspective-proportion-lock"]);
        const presets = ["rofan-modern-7.5-head", "action-8.5-head", "sd-3-head"] as const;
        const reports = presets.map((id) => mod.verifyProportionCanonInvariants(mod.createProportionCanonFromPreset(id)));
        const validCount = reports.filter((r) => r.valid).length;
        const ok = validCount === presets.length;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `3종 등신비 캐논(7.5/8.5/3등신) 불변식 ${validCount}/${presets.length} 통과`,
          metrics: {
            validCanons: validCount,
            totalCanons: presets.length,
          },
        };
      },
    },
    {
      id: "sceneKinematicThreePointLight",
      waveLabel: "장면 · 리깅",
      titleKo: "필치 긴장도 기반 3점 조명 · 물리 색온도(K) 디렉터",
      capabilitySummaryKo: "스트로크 속도·필압 감정 분석 · 키/필/림 3점 조명 자동 배치",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave57-kinematic-tension-lighting-director"]);
        const analysis = mod.analyzeCreativeCadenceAndMood({
          strokes: [
            { speedPxPerSec: 880, pressure: 0.82, durationMs: 140, curvatureJitter: 0.45 },
            { speedPxPerSec: 1120, pressure: 0.9, durationMs: 110, curvatureJitter: 0.62 },
          ],
          narrative: { actionIntensity: 0.8, narrativeStakes: 0.85, emotionalWarmth: -0.35 },
        });
        const rig = mod.solveDynamicCutLightingRig(analysis);
        const ok = rig.key.kelvin >= mod.MIN_PHYSICAL_KELVIN && rig.key.kelvin <= mod.MAX_PHYSICAL_KELVIN;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `분위기 ${analysis.moodLabelKo} · 키라이트 ${Math.round(rig.key.kelvin)}K 3점 조명 산출`,
          metrics: {
            mood: analysis.mood,
            keyLightKelvin: Math.round(rig.key.kelvin),
            tensionIndex: round2(analysis.tensionIndex),
          },
        };
      },
    },
    {
      id: "sceneNarrativeCameraOptics",
      waveLabel: "장면 · 리깅",
      titleKo: "서사 비트 기반 가상 카메라 문법 · 렌즈 화각 디렉터",
      capabilitySummaryKo: "도입/대화/갈등 샷 자동 추천 · 풀프레임 초점거리별 화각 산출",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave58-virtual-narrative-camera-director"]);
        const plan = mod.recommendNarrativeShotPlan({
          cutId: "diag-cut-1",
          cutImportance: 0.5,
          dialogueCharCount: 24,
          emotion: "calm",
          emotionIntensity: 0.4,
          isSceneOpening: true,
          listener: { id: "mentor", position: { x: 4.2, y: 0, z: 0 } },
          speaker: { id: "hero", position: { x: 0, y: 0, z: 0 }, gazeDirection: { x: 1, y: 0, z: 0 } },
        });
        const fov = mod.computeCameraFovDegrees(plan.focalLengthMm, 16 / 9);
        const ok = plan.focalLengthMm > 0 && fov.verticalFovDeg > 0 && fov.horizontalFovDeg > fov.verticalFovDeg;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `추천 샷 ${plan.shotGrammar} · ${plan.focalLengthMm}mm(수평 화각 ${round2(fov.horizontalFovDeg)}°)`,
          metrics: {
            shotGrammar: plan.shotGrammar,
            focalLengthMm: plan.focalLengthMm,
            horizontalFovDeg: round2(fov.horizontalFovDeg),
          },
        };
      },
    },
  ];
}

/** 기존 런타임 허브에 장면·리깅·조명·색각 확장 12종을 일괄 등록한다. */
export function registerSceneRigLightingExtensions(
  hub: StudioSupergapRuntimeHub,
): StudioSupergapRuntimeHub {
  for (const ext of createSceneRigLightingExtensions()) {
    hub.registerExtensionSubsystem(ext);
  }
  return hub;
}
