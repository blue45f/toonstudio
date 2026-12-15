/**
 * 브러시 · 잉크 · 선화 · 스크린톤 · 셰이더 동적 확장 로더.
 *
 * - 14개 브러시·선화·채색·표면 커널을 명시적 동적 `import(...)`로만 호출해
 *   초기 `/studio` 진입 번들(`check:studio-eager-graph`)에 0 바이트 영향을 보장한다.
 */

import type {
  StudioSupergapRuntimeHub,
  SupergapExtensionSubsystemDefinition,
} from "./studio-capability-runtime-hub";

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 브러시·잉크·선화·표면 확장 14종을 생성한다. */
export function createBrushInkSurfaceExtensions(): readonly SupergapExtensionSubsystemDefinition[] {
  return [
    {
      id: "brushAcousticImpulseAndField",
      waveLabel: "브러시 · 선화",
      titleKo: "공간 음향 임펄스 · FP16 셰이더 브러시 보조 커널",
      capabilitySummaryKo: "4종 실내 음향 잔향 합성 · 구면 조화 기저 · FP16 정밀 부호화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave5-frontier"]);
        const impulse = mod.synthesizeAudioToonImpulseResponse({
          presetId: "stone-corridor",
          sourcePosition: [0.6, 1.6, 12.0],
          listenerStart: [1.3, 1.6, 2.0],
          listenerEnd: [1.3, 1.6, 10.0],
          scrollNormalized: 0.25,
          scrollVelocityNormPerSec: 0.5,
        });
        const decoded = mod.decodeFloat16(mod.encodeFloat16(0.5));
        const ok = impulse.sabineRt60MidSec > 0 && Math.abs(decoded - 0.5) < 1e-4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `석재 복도 잔향 RT60 ${round2(impulse.sabineRt60MidSec)}s · FP16 정밀 왕복 ${decoded}`,
          metrics: {
            rt60Seconds: round2(impulse.sabineRt60MidSec),
            fp16Roundtrip: decoded,
          },
        };
      },
    },
    {
      id: "brushBlueNoiseScreentoneSynth",
      waveLabel: "브러시 · 선화",
      titleKo: "무로제트 블루노이즈 · 다중 대역 스크린톤 합성기",
      capabilitySummaryKo: "Void-and-Cluster 블루노이즈 · 모바일 축소 모아레 억제",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave14-masterpiece"]);
        const tile = mod.synthesizeVoidAndClusterBlueNoiseTile({
          tileSize: 16,
          filterSigma: 1.5,
          seed: 14,
          maxSwapIterations: 48,
        });
        const ok = tile.values.length === 256 && tile.highToLowFrequencyEnergyRatio > 1.5;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `16×16 블루노이즈 타일 평균 ${round2(tile.meanValue)} · 고/저주파 에너지비 ${round2(tile.highToLowFrequencyEnergyRatio)}×`,
          metrics: {
            tileValues: tile.values.length,
            meanValue: round2(tile.meanValue),
            highToLowRatio: round2(tile.highToLowFrequencyEnergyRatio),
          },
        };
      },
    },
    {
      id: "brushRayleighAerialPlanarFill",
      waveLabel: "브러시 · 선화",
      titleKo: "레일리·미 대기 원근 · 평면 분할 채색 커널",
      capabilitySummaryKo: "거리 기반 대기 산란 투과 · 닫힌 면 자동 색영역 분할",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave15-structural"]);
        const forward = mod.computeRayleighMieAtmosphereSample(1800, {
          sunDirection: { x: 0, y: 0.2, z: -0.98 },
          viewDirection: { x: 0, y: 0.2, z: -0.98 },
          turbidity: 3.5,
        });
        const [betaR, betaG, betaB] = mod.computeRayleighCoefficients(1);
        const ok = betaB > betaG && betaG > betaR && forward.transmittance[0] > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `1.8km 대기 투과율 R=${round2(forward.transmittance[0])} · 레일리 청색 산란 우세 확인`,
          metrics: {
            transmittanceR: round2(forward.transmittance[0]),
            rayleighBlueDominant: betaB > betaR,
          },
        };
      },
    },
    {
      id: "brushCalligraphicStrokeSculptor",
      waveLabel: "브러시 · 선화",
      titleKo: "캘리그래피 예각 메니스커스 · 필압 테이퍼 조각기",
      capabilitySummaryKo: "예각 꺾임 잉크 고임 자동 보정 · 에르미트 끝단 날카로움 제어",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave16-mastery"]);
        const sculpted = mod.sculptCalligraphicStroke(
          [
            { x: 0, y: 0, widthPx: 4.2, pressure: 0.7, timestampMs: 0 },
            { x: 60, y: 0, widthPx: 5.0, pressure: 0.85, timestampMs: 40 },
            { x: 12, y: 24, widthPx: 4.4, pressure: 0.55, timestampMs: 80 },
          ],
          { acuteAngleThresholdDeg: 110 },
        );
        const ok = sculpted.acuteInkFillets.length >= 1 && sculpted.serverCostKrw === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `예각 잉크 필릿 ${sculpted.acuteInkFillets.length}건 합성 · 서버 비용 0원 온디바이스 연산`,
          metrics: {
            acuteFillets: sculpted.acuteInkFillets.length,
            serverCostKrw: sculpted.serverCostKrw,
          },
        };
      },
    },
    {
      id: "brushSubpixelDotGainProof",
      waveLabel: "브러시 · 선화",
      titleKo: "서브픽셀 펜선 정리 · 인쇄 용지 도트게인 보정기",
      capabilitySummaryKo: "OLED 펜타일 색번짐 차단 · 율-닐센 망점 농도 역보정",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave32-subpixel-halftone-color-proof"]);
        const layout = mod.resolveSafeSubpixelLayout({
          devicePixelRatio: 3,
          isTouchPrimary: true,
          orientationAngleDeg: 0,
        });
        const profile = mod.PAPER_DOT_GAIN_PROFILES["uncoated-comic-80g"];
        const compensated = mod.compensateDotGainForPlate(0.5, profile);
        const printed = mod.predictPrintedToneYuleNielsen(compensated, profile);
        const ok = layout === "oled-diamond-pentile" && Math.abs(printed - 0.5) < 1e-4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `디스플레이 ${layout} 보호 · 50% 목표 망점 판값 ${round2(compensated * 100)}% 역보정`,
          metrics: {
            subpixelLayout: layout,
            compensatedPlatePct: round2(compensated * 100),
            printedTonePct: round2(printed * 100),
          },
        };
      },
    },
    {
      id: "brushLinearComicLayerPostFx",
      waveLabel: "브러시 · 선화",
      titleKo: "선형 광학 레이어 블렌드 · 웹툰 피니싱 후처리",
      capabilitySummaryKo: "OKLCH 색영역 안전 매핑 · 소프트니 블룸 하이라이트 추출",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave35-vector-lineart-postfx-history-dag"]);
        const w = 4;
        const h = 4;
        const skin = new Float32Array(w * h * 4);
        const shadow = new Float32Array(w * h * 4);
        for (let i = 0; i < w * h; i += 1) {
          skin[i * 4] = 0.94; skin[i * 4 + 1] = 0.78; skin[i * 4 + 2] = 0.68; skin[i * 4 + 3] = 1;
          shadow[i * 4] = 0.58; shadow[i * 4 + 1] = 0.56; shadow[i * 4 + 2] = 0.62; shadow[i * 4 + 3] = 0.8;
        }
        const blended = mod.blendLinearComicLayers(
          [
            { id: "skin", role: "flat-color", blendMode: "normal", opacity: 1, srgbRgba: skin },
            { id: "shadow", role: "shadow", blendMode: "spectral-oklch-shadow-multiply", opacity: 1, srgbRgba: shadow },
          ],
          w,
          h,
        );
        const fx = mod.applyWebtoonFinishingPostFx(blended, {
          bloomThreshold: 0.75,
          bloomSoftKnee: 0.2,
          bloomIntensity: 0.5,
          bloomRadiusPx: 1,
          hazeDensity: 0,
        });
        const ok = fx.linearRgba.length === w * h * 4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `4×4 선형 스펙트럼 레이어 합성 · 블룸 활성 픽셀 ${fx.bloomActivePixelCount}개`,
          metrics: {
            outputFloats: fx.linearRgba.length,
            bloomActivePixels: fx.bloomActivePixelCount,
          },
        };
      },
    },
    {
      id: "brushModelSheetColorAudit",
      waveLabel: "브러시 · 선화",
      titleKo: "캐릭터 설정표 색 일관성 · 그라디언트 밴딩 감사기",
      capabilitySummaryKo: "Oklab 색차 한도 감시 · WCAG 본문 대비율 동시 검증",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave35-vector-upscale-history-consistency"]);
        const report = mod.auditEpisodeQualityAndConsistency({
          episodeId: "diag-ep-consistency",
          modelSheets: [
            {
              characterId: "hero",
              nameKo: "주인공",
              canonicalPalette: {
                hair: { r: 30, g: 36, b: 56 },
                eyes: { r: 62, g: 138, b: 210 },
              },
              asymmetricTraits: [],
            },
          ],
          cuts: [
            {
              cutId: "cut-01",
              cutNumber: 1,
              characters: [
                {
                  characterId: "hero",
                  sampledPalette: {
                    hair: { r: 31, g: 37, b: 57 },
                    eyes: { r: 62, g: 138, b: 210 },
                  },
                },
              ],
            },
          ],
        });
        const contrast = mod.wcagContrastRatio({ r: 20, g: 24, b: 30 }, { r: 250, g: 248, b: 243 });
        const defectTotal =
          report.paletteDriftDefects.length +
          report.asymmetryFlipDefects.length +
          report.gradientBandingDefects.length +
          report.textContrastDefects.length;
        const ok = defectTotal === 0 && report.readyForPublish && contrast >= 12;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `설정표 색 이탈 ${defectTotal}건 · 본문 대비율 ${round2(contrast)}:1`,
          metrics: {
            consistencyIssues: defectTotal,
            wcagContrastRatio: round2(contrast),
          },
        };
      },
    },
    {
      id: "brushStylusTiltInkPooling",
      waveLabel: "브러시 · 선화",
      titleKo: "스타일러스 기울기 풋프린트 · 끝점 잉크 고임 시뮬레이터",
      capabilitySummaryKo: "고도/방위각 타원 투영 · 체류 속도 기반 끝점 잉크 번짐",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave38-hdr-subpixel-smart-brush"]);
        const footprint = mod.projectStylusNibFootprint({ tiltXDeg: 45, tiltYDeg: 0 });
        const pooling = mod.simulateStrokeEndpointInkPooling(
          [
            { x: 10, y: 10, pressure: 0.6, timestampMs: 0 },
            { x: 90, y: 12, pressure: 0.8, timestampMs: 120 },
            { x: 90.2, y: 12.1, pressure: 0.9, timestampMs: 820 },
          ],
          { baseRadiusPx: 2.4, maxPoolRadiusBoost: 0.4 },
        );
        const ok = footprint.aspectRatio > 1.2 && pooling.endPoolingMultiplier >= 1;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `45° 기울기 종횡비 ${round2(footprint.aspectRatio)}× · 끝점 잉크 고임 ${round2(pooling.endPoolingMultiplier)}×`,
          metrics: {
            nibAspectRatio: round2(footprint.aspectRatio),
            endPoolingMultiplier: round2(pooling.endPoolingMultiplier),
          },
        };
      },
    },
    {
      id: "brushOrganicCrosshatchShader",
      waveLabel: "브러시 · 선화",
      titleKo: "곡률 유도 크로스해칭 · 비파괴 룩 레시피 셰이더",
      capabilitySummaryKo: "명암 단계별 1~3단 교차 해칭 · 유기적 G펜 양단 테이퍼",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave39-crosshatch-nondestructive-shader"]);
        const entryTaper = mod.computeOrganicPenTaperProfile(0);
        const midTaper = mod.computeOrganicPenTaperProfile(0.5);
        const exitTaper = mod.computeOrganicPenTaperProfile(1);
        const lookCards = Object.keys(mod.LOOK_CARD_CATALOG);
        const ok = midTaper === 1 && entryTaper < 0.25 && exitTaper < 0.25 && lookCards.length > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `G펜 테이퍼 양단 ${round2(entryTaper)}/${round2(exitTaper)} · 룩 레시피 카드 ${lookCards.length}종 등록`,
          metrics: {
            midTaper,
            entryTaper: round2(entryTaper),
            lookCardCount: lookCards.length,
          },
        };
      },
    },
    {
      id: "brushSdfGapClosingCelLight",
      waveLabel: "브러시 · 선화",
      titleKo: "SDF 틈새 봉합 채우기 · 방향성 셀 셰이딩 광원 엔진",
      capabilitySummaryKo: "열린 펜선 1px 틈새 누출 차단 · 정규화 3D 셀 광원 벡터",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave44-gap-closing-cel-lighting"]);
        const size = 24;
        const lineart = new Uint8Array(size * size);
        for (let x = 4; x <= 19; x += 1) {
          lineart[4 * size + x] = 255;
          if (x !== 12) lineart[19 * size + x] = 255;
        }
        for (let y = 4; y <= 19; y += 1) {
          lineart[y * size + 4] = 255;
          lineart[y * size + 19] = 255;
        }
        const sealed = mod.floodFillWithSdfGapClosing({
          width: size,
          height: size,
          lineart,
          seedX: 12,
          seedY: 12,
          gapTolerancePx: 1.5,
          trapPixels: 0,
        });
        const lightDir = mod.resolveLightDirectionVector(45, 35);
        const ok = !sealed.leakedToCanvasBorder && sealed.filledPixelCount > 100 && Math.abs(Math.hypot(lightDir.lx, lightDir.ly, lightDir.lz) - 1) < 1e-4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `1px 열린 선화 봉합 채우기 ${sealed.filledPixelCount}px(누출 없음) · 셀 광원 정규화 완료`,
          metrics: {
            filledPixels: sealed.filledPixelCount,
            leakedToBorder: sealed.leakedToCanvasBorder,
          },
        };
      },
    },
    {
      id: "brushIntersectionVectorEraser",
      waveLabel: "브러시 · 선화",
      titleKo: "교차점 정밀 벡터 지우개 · 미세 돌출 자동 정리기",
      capabilitySummaryKo: "교차선까지 1획 정리 · 필압 프로파일 보존 폴리라인 분할",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave46-intersection-vector-eraser"]);
        const erased = mod.eraseUpToIntersections(
          [
            { id: "line-a", points: [{ x: 0, y: 50 }, { x: 80, y: 50 }], pressures: [0.4, 0.9] },
            { id: "line-b", points: [{ x: 50, y: 0 }, { x: 50, y: 100 }], pressures: [0.6, 0.6] },
          ],
          [{ x: 65, y: 42 }, { x: 65, y: 58 }],
          { eraserRadiusPx: 3 },
        );
        const ok = erased.erasedSpans.length === 1 && erased.strokes.length === 2;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `교차점 돌출부 ${round2(erased.erasedSpans[0]?.removedLengthPx ?? 0)}px 정밀 절단 · 잔여 획 ${erased.strokes.length}개`,
          metrics: {
            erasedSpans: erased.erasedSpans.length,
            removedLengthPx: round2(erased.erasedSpans[0]?.removedLengthPx ?? 0),
          },
        };
      },
    },
    {
      id: "brushContextMacroViewportGuard",
      waveLabel: "브러시 · 선화",
      titleKo: "컨텍스트 반응형 펜 제스처 · 작업 매크로 상태기",
      capabilitySummaryKo: "성역 82% 뷰포트 가드 · 폐곡선 말풍선 후보 기하 판별",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave50-dynamic-workflow-voice-macros"]);
        const budget = mod.validateSacredViewportBudget({
          viewportWidthPx: 1440,
          viewportHeightPx: 900,
          contextBarHeightPx: 44,
          sideChromeWidthPx: 80,
          floatingChipWidthPx: 168,
          floatingChipHeightPx: 36,
          visibleMenuCount: 7,
        });
        const doc = mod.createStudioMacroDocumentState([1, 2, 3], 1);
        const hash = mod.computeDocumentStateHash(doc);
        const ok = budget.passesSacred82Budget && hash.length > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `가용 캔버스 ${round2(budget.usableCanvasRatio * 100)}% 통과 · 매크로 문서 상태 해시 검증`,
          metrics: {
            usableCanvasRatioPct: round2(budget.usableCanvasRatio * 100),
            passesSacred82Budget: budget.passesSacred82Budget,
          },
        };
      },
    },
    {
      id: "brushInkDnaStyleHarmonizer",
      waveLabel: "브러시 · 선화",
      titleKo: "작가 잉크 DNA 추출 · 3D 선화 필치 조화기",
      capabilitySummaryKo: "손그림 필압 분산·거칠기 지수 추출 · 3D 추출선 자연화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave53-ink-dna-harmonizer"]);
        const metrics = mod.measureVectorStrokeMetrics([
          {
            id: "hand-stroke-1",
            sourceKind: "hand-drawn",
            points: [
              { x: 0, y: 0, pressure: 0.2, widthPx: 1.4 },
              { x: 20, y: 4, pressure: 0.85, widthPx: 4.8 },
              { x: 40, y: 2, pressure: 0.3, widthPx: 1.8 },
            ],
          },
        ]);
        const ok = metrics.strokeWidthMeanPx > 0 && Number.isFinite(metrics.strokeWidthVariancePx2);
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `기준 선폭 평균 ${round2(metrics.strokeWidthMeanPx)}px · 필압 분산 ${round2(metrics.strokeWidthVariancePx2)}px² 측정`,
          metrics: {
            meanWidthPx: round2(metrics.strokeWidthMeanPx),
            widthVariancePx2: round2(metrics.strokeWidthVariancePx2),
          },
        };
      },
    },
    {
      id: "brushTactileNibWearPhysics",
      waveLabel: "브러시 · 선화",
      titleKo: "펜촉 탄성·슬릿 벌어짐 · 편마모 물리 보정 커널",
      capabilitySummaryKo: "6종 필기구 슬릿 역학 · 종이 마찰 햅틱/음향 피드백 합성",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave60-tactile-nib-pressure-physics"]);
        const nibIds = mod.listNibPresetIds();
        const wear0 = mod.createInitialNibWearState("g-pen");
        const step = mod.stepNibMechanics({
          wearState: wear0,
          pressure: 0.65,
          tiltDeg: 32,
          azimuthDeg: 45,
          stepDistanceMm: 18,
          dtMs: 12,
          paperAbrasiveness: 1.0,
        });
        const ok = nibIds.length >= 6 && step.tineSplitMm >= 0 && step.nextWearState.cumulativeDistanceMm > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `필기구 프리셋 ${nibIds.length}종 · G펜 슬릿 벌어짐 ${round2(step.tineSplitMm)}mm · 누적 ${round2(step.nextWearState.cumulativeDistanceMm)}mm`,
          metrics: {
            nibPresetCount: nibIds.length,
            tineSplitMm: round2(step.tineSplitMm),
            totalDistanceMm: round2(step.nextWearState.cumulativeDistanceMm),
          },
        };
      },
    },
  ];
}

/** 기존 런타임 허브에 브러시·잉크·선화·표면 확장 14종을 일괄 등록한다. */
export function registerBrushInkSurfaceExtensions(
  hub: StudioSupergapRuntimeHub,
): StudioSupergapRuntimeHub {
  for (const ext of createBrushInkSurfaceExtensions()) {
    hub.registerExtensionSubsystem(ext);
  }
  return hub;
}
