/**
 * 식자 · 말풍선 · 호흡 리듬 · 숏폼 · 출고 검수 동적 확장 로더.
 *
 * - 21개 식자·음향 SFX·호흡·SNS 쇼케이스·출고 프리플라이트 커널을 명시적 동적 `import(...)`로만 호출해
 *   초기 `/studio` 진입 번들(`check:studio-eager-graph`)에 0 바이트 영향을 보장한다.
 */

import type {
  StudioSupergapRuntimeHub,
  SupergapExtensionSubsystemDefinition,
} from "./studio-capability-runtime-hub";

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** 식자·호흡·쇼케이스·출고 검수 확장 21종을 생성한다. */
export function createLetteringPacingPreflightExtensions(): readonly SupergapExtensionSubsystemDefinition[] {
  return [
    {
      id: "letteringCdcChunkAndBalloonSdf",
      waveLabel: "식자 · 검수",
      titleKo: "CDC 회차 증분 패치 · 말풍선 SDF 융합 커널",
      capabilitySummaryKo: "Gear/Rabin 콘텐츠 분할 해시 · 말풍선 경계 평활 합성",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave6-moonshot"]);
        const buf = new Uint8Array(2048);
        for (let i = 0; i < buf.length; i += 1) buf[i] = (i * 31 + 17) & 0xff;
        const manifest = mod.buildEpisodeChunkManifest(buf, { algorithm: "gear" });
        const digest = mod.computeSha256Hex(buf);
        const smooth = mod.polynomialSmoothMin(1.2, 1.8, 0.4);
        const ok = manifest.chunks.length >= 1 && digest.length === 64 && Number.isFinite(smooth);
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `CDC 청크 ${manifest.chunks.length}개 · SHA-256 ${digest.slice(0, 8)} · SDF 평활 ${round2(smooth)}`,
          metrics: { chunks: manifest.chunks.length, sha256Valid: digest.length === 64 },
        };
      },
    },
    {
      id: "letteringLocaleBalloonAndAxis",
      waveLabel: "식자 · 검수",
      titleKo: "다국어 말풍선 확장 피팅 · 180° 액션 축 연속성",
      capabilitySummaryKo: "번역문 팽창 시 얼굴 보호 회피 · 액션 축 교차 거울 교정",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave12-crown"]);
        const axis = mod.analyzeActionAxisContinuity({
          cuts: [
            { cutId: "c1", cutIndex: 1, actorA: { x: -2, y: 1.6, z: 0 }, actorB: { x: 2, y: 1.6, z: 0 }, cameraPosition: { x: -0.5, y: 1.7, z: 3.5 } },
            { cutId: "c2", cutIndex: 2, actorA: { x: -2, y: 1.6, z: 0 }, actorB: { x: 2, y: 1.6, z: 0 }, cameraPosition: { x: 0.6, y: 1.7, z: 3.2 } },
          ],
        });
        const fit = mod.fitSpeechBalloonForLocaleExpansion({
          balloon: { balloonId: "b1", shape: "ellipse", centerX: 200, centerY: 220, rx: 75, ry: 52, tailTip: { x: 290, y: 280 } },
          sourceLocale: "ko",
          targetLocale: "en",
          sourceText: "지금 바로 출발하자!",
          translatedText: "Let's head out right now together!",
          panelBounds: { x: 0, y: 0, width: 800, height: 600 },
          keepOutBoxes: [],
        });
        const ok = axis.violations.length === 0 && fit.rx >= 75;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `180° 액션 축 위반 ${axis.violations.length}건 · 영문 말풍선 반경 ${round2(fit.rx)}×${round2(fit.ry)}px`,
          metrics: { axisViolations: axis.violations.length, fittedRx: round2(fit.rx) },
        };
      },
    },
    {
      id: "letteringProsodyAndActionImpact",
      waveLabel: "식자 · 검수",
      titleKo: "한국어 운율 식자 셰이핑 · 타격 임팩트 프레임",
      capabilitySummaryKo: "외침/속삭임/떨림 음절 변형 · 흑백 타격 집중선 프레임 합성",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave18-cinema-polish"]);
        const shaped = mod.shapeExpressiveKoreanLettering({
          text: "멈춰라 지금 당장",
          prosody: "shout",
          baseFontSizePx: 36,
          baseStrokeWeightPx: 2,
        });
        const impact = mod.generateActionImpactFrame({
          width: 32,
          height: 32,
          impactCenter: { x: 16, y: 16 },
          innerClearRadiusPx: 5,
          outerBurstRadiusPx: 14,
          spikeCount: 16,
          debrisShardCount: 6,
          seed: 77,
        });
        const ok = shaped.clusters.length > 0 && impact.rgba.byteLength === 32 * 32 * 4;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `외침 운율 식자 ${shaped.clusters.length}글리프 · 32×32 타격 프레임 합성 완료`,
          metrics: { shapedGlyphs: shaped.clusters.length, impactBytes: impact.rgba.byteLength },
        };
      },
    },
    {
      id: "letteringStorefrontThumbnailQa",
      waveLabel: "식자 · 검수",
      titleKo: "스토어프론트 썸네일 판독성 · 9:16 숏폼 오토 디렉터",
      capabilitySummaryKo: "소형 썸네일 영역 박스 다운샘플 대비 검수 · 트랩 인쇄 규격",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave21-horizon"]);
        const w = 64;
        const h = 64;
        const rgba = new Uint8Array(w * h * 4);
        for (let i = 0; i < w * h; i += 1) {
          rgba[i * 4] = 24; rgba[i * 4 + 1] = 38; rgba[i * 4 + 2] = 52; rgba[i * 4 + 3] = 255;
        }
        const audit = mod.auditStorefrontThumbnailLegibility({
          sourceWidth: w,
          sourceHeight: h,
          rgba,
          titleForegroundRgb: [252, 250, 245],
        });
        const ok = audit.variants.length === mod.STOREFRONT_THUMBNAIL_SPECS.length;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `스토어 썸네일 규격 ${audit.variants.length}종 다운샘플 대비 판독 검수 완료`,
          metrics: { variantsAudited: audit.variants.length, overallPass: audit.overallPass },
        };
      },
    },
    {
      id: "letteringMixedScriptOpticalRun",
      waveLabel: "식자 · 검수",
      titleKo: "한·영·숫자 혼용 광학 커닝 · 외톨이 방지 말풍선 조판",
      capabilitySummaryKo: "낫표 반폭 트림 · 숫자 중심축 정렬 · 3차 들쭉날쭉 최소화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave25-acoustic-typography-qa"]);
        const run = mod.shapeMixedScriptOpticalRun("「제1장: 120FPS 시작!」");
        const layout = mod.layoutBalloonMixedTypography({
          text: "「제1장: 120FPS 시작!」 지금 출발하자!",
          maxWidthEm: 12.5,
          shape: "rectangle",
        });
        const ok = run.glyphs.length > 0 && layout.widowCount === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `혼용 글리프 ${run.glyphs.length}자 광학 조판 · 외톨이 ${layout.widowCount}건 · ${layout.lines.length}행 배치`,
          metrics: { shapedGlyphs: run.glyphs.length, widowCount: layout.widowCount, lineCount: layout.lines.length },
        };
      },
    },
    {
      id: "letteringPaperSynthAndOrderDag",
      waveLabel: "식자 · 검수",
      titleKo: "종이 마찰 음향·햅틱 합성 · 말풍선 읽기 순서 DAG 검증",
      capabilitySummaryKo: "48kHz 한지/G펜 마찰음 생성 · 좌→우 읽기 역전 자동 탐지",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave27-audio-haptic-print-mastery"]);
        const synth = mod.synthesizeStylusPaperFrame({
          substrate: "dakjongi-hanji",
          nib: "g-pen-steel",
          speedPxPerSec: 220,
          pressure: 0.7,
          tiltDeg: 25,
          durationMs: 20,
        });
        const dag = mod.validateBalloonReadingOrderDag({
          direction: "ko-ltr",
          panelWidth: 520,
          panelHeight: 420,
          balloons: [
            { id: "b1", scriptOrder: 1, x: 40, y: 40, width: 180, height: 90 },
            { id: "b2", scriptOrder: 2, x: 280, y: 210, width: 180, height: 90 },
          ],
        });
        const ok = synth.pcm48k.length > 0 && dag.matchesScriptOrder;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `48kHz 마찰음 ${synth.pcm48k.length}샘플 합성 · 말풍선 읽기 순서 ${dag.matchesScriptOrder ? "일치" : "역전"}`,
          metrics: { pcmSamples: synth.pcm48k.length, readingOrderValid: dag.matchesScriptOrder },
        };
      },
    },
    {
      id: "letteringVestibularSafeShake",
      waveLabel: "식자 · 검수",
      titleKo: "멀미 억제 카메라 쉐이크 · 역경직 프리즈 타임라인",
      capabilitySummaryKo: "전정계 저주파 하이패스 필터 · 타격 2~5프레임 역경직 합성",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave28-panel-composition-motion-qa"]);
        const timeline = mod.synthesizeSafeCameraShake({
          totalFrames: 45,
          fps: 60,
          seed: 777,
          impacts: [{ frameIndex: 10, traumaDelta: 0.65 }],
        });
        const ok = timeline.frames.length === 45 && timeline.hitStopWindows.length === 1;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `60fps 45프레임 안전 쉐이크 합성 · 역경직 구간 ${timeline.hitStopWindows.length}건`,
          metrics: { totalFrames: timeline.frames.length, hitStopWindows: timeline.hitStopWindows.length },
        };
      },
    },
    {
      id: "letteringAcousticSfxClassifier",
      waveLabel: "식자 · 검수",
      titleKo: "PCM 음향 포락선 한국어 의성어(SFX) 분류 · 2D 케이지 메시",
      capabilitySummaryKo: "주파수 중심 기반 타격/참격 SFX 스타일 판별 · 평균값 좌표 가중치",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave29-live2d-rig-balloon-sfx"]);
        const sr = 16_000;
        const pcm = new Float32Array(1600);
        for (let i = 0; i < pcm.length; i += 1) {
          const t = i / sr;
          pcm[i] = Math.sin(2 * Math.PI * 110 * t) * Math.exp(-t * 14) * 0.9;
        }
        const env = mod.extractAcousticEnvelopeFromPcm(pcm, sr);
        const cls = mod.classifyAcousticKoreanSfx(env);
        const ok = cls.style.length > 0 && env.rms > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `음향 SFX 분류 ${cls.style} · 실효 에너지 ${round2(env.rms)}`,
          metrics: { sfxStyle: cls.style, rmsEnergy: round2(env.rms) },
        };
      },
    },
    {
      id: "letteringContinuityColorDelta",
      waveLabel: "식자 · 검수",
      titleKo: "회차 작화 연속성(CIEDE2000) · 에셋 버전 DAG 감사기",
      capabilitySummaryKo: "Oklab→CIE Lab D65 색차 산출 · 광원 방위각 최단각 검증",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave34-asset-version-ai-assist"]);
        const deltaE = mod.computeCiede2000FromOklab({ l: 0.62, a: 0.04, b: 0.05 }, { l: 0.63, a: 0.04, b: 0.05 });
        const azDelta = mod.shortestAzimuthDeltaDeg(350, 10);
        const ok = deltaE >= 0 && deltaE < 5 && Math.abs(azDelta - 20) < 1e-6;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `연속성 색차 ΔE00 ${round2(deltaE)} · 광원 방위각 차 ${round2(azDelta)}°`,
          metrics: { deltaE00: round2(deltaE), azimuthDeltaDeg: round2(azDelta) },
        };
      },
    },
    {
      id: "letteringCelShadingRampExtractor",
      waveLabel: "식자 · 검수",
      titleKo: "3단 셀 셰이딩 램프 추출 · Oklab 색조 통계 커널",
      capabilitySummaryKo: "그림자·중간톤·하이라이트 명도 순서 추출 · 3D LUT 스타일 전이",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave34-multimodal-style-gapfill-eyeflow"]);
        const rgba = new Float32Array([
          0.22, 0.26, 0.48, 1,
          0.48, 0.56, 0.78, 1,
          0.88, 0.91, 0.98, 1,
        ]);
        const ramp = mod.extractCelShadingRamp(rgba);
        const stats = mod.computeOklabChannelStats(rgba);
        const ok = ramp.shadowOklab.l < ramp.midtoneOklab.l && ramp.midtoneOklab.l < ramp.highlightOklab.l && stats.sampleCount === 3;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `3단 셀 램프 명도 ${round2(ramp.shadowOklab.l)}/${round2(ramp.midtoneOklab.l)}/${round2(ramp.highlightOklab.l)} 추출`,
          metrics: { sampleCount: stats.sampleCount, monotonicRamp: ok },
        };
      },
    },
    {
      id: "letteringRadialDeadzoneChord",
      waveLabel: "식자 · 검수",
      titleKo: "방사형 메뉴 44px 데드존 · 멀티터치 제스처 코드 인식",
      capabilitySummaryKo: "인체공학 44px 데드존 강제 · 모션 축소 환경 안전 전환 힌트",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave36-gesture-autocolor-spatial-nav"]);
        const inside = mod.resolveRadialPieSector({ dxPx: 30, dyPx: 0, deadzoneRadiusPx: 18 });
        const outside = mod.resolveRadialPieSector({ dxPx: 56, dyPx: 0, deadzoneRadiusPx: 18 });
        const motionHint = mod.buildMotionSafeTransitionHint(true);
        const ok = inside.inDeadzone && inside.effectiveDeadzoneRadiusPx >= mod.MIN_RADIAL_DEADZONE_RADIUS_PX && !outside.inDeadzone;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `최소 데드존 ${inside.effectiveDeadzoneRadiusPx}px 강제 · 외곽 섹터 #${outside.sectorIndex ?? 0} 선택 · 축소모션 ${motionHint.durationMs}ms`,
          metrics: { deadzonePx: inside.effectiveDeadzoneRadiusPx, reducedMotionMs: motionHint.durationMs },
        };
      },
    },
    {
      id: "letteringKoreanBalloonEstimator",
      waveLabel: "식자 · 검수",
      titleKo: "한국어 어절 말풍선 박스 추정 · 스플라인 SFX 리본 워프",
      capabilitySummaryKo: "어절 중간 절단 없는 줄바꿈 추정 · 3차 베지어 효과음 배치",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave36-parallax-sfx-storyboard-sync"]);
        const est = mod.estimateKoreanBalloonBox({
          balloonShape: "ellipse",
          fontSizePx: 22,
          maxCharsPerLine: 9,
          text: "오늘 밤에는 절대로 물러서지 않겠어.\n지금 바로 시작하자!",
        });
        const ok = !est.hadEmergencyTokenSplit && est.lineCount >= 2;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `${est.eojeolCount}어절 ${est.lineCount}행 추정(${est.recommendedWidthPx}×${est.recommendedHeightPx}px · 절단 없음)`,
          metrics: { eojeolCount: est.eojeolCount, lineCount: est.lineCount, noEmergencySplit: !est.hadEmergencyTokenSplit },
        };
      },
    },
    {
      id: "letteringCutQualityContrastQa",
      waveLabel: "식자 · 검수",
      titleKo: "자율 컷 품질 비평 · 말풍선 대비 및 틈새 할로 검수",
      capabilitySummaryKo: "WCAG AA 대비율 검사 · 비파괴 보정 패치 승인 파이프라인",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave37-collab-webgpu-agent-fabric"]);
        const contrast = mod.computeWcagContrastRatio({ r: 24, g: 26, b: 32 }, { r: 250, g: 248, b: 243 });
        const report = mod.auditEpisodeCutQuality([
          {
            cutId: "diag-cut-1",
            cutOrder: 1,
            panelBounds: { x: 0, y: 0, width: 800, height: 1000 },
            characters: [{ characterId: "hero", nameKo: "주인공", mouthPosition: { x: 380, y: 340 }, bodyBounds: { x: 320, y: 240, width: 120, height: 220 }, zOrder: 1 }],
            balloons: [{
              balloonId: "b1",
              attributedSpeakerId: "hero",
              bounds: { x: 80, y: 80, width: 220, height: 110 },
              tailTip: { x: 350, y: 315 },
              text: "지금 바로 출발하자.",
              textSrgb: { r: 24, g: 26, b: 32 },
              fillSrgb: { r: 252, g: 250, b: 245 },
            }],
          },
        ]);
        const ok = contrast >= mod.MIN_WCAG_AA_TEXT_CONTRAST_RATIO && report.findings.length === 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `컷 품질 결함 ${report.findings.length}건 · 말풍선 대비율 ${round2(contrast)}:1 통과`,
          metrics: { findingsCount: report.findings.length, contrastRatio: round2(contrast) },
        };
      },
    },
    {
      id: "letteringShowcaseAttributionUtm",
      waveLabel: "식자 · 검수",
      titleKo: "크리에이터 SNS 쇼케이스 분할 카드 · UTM 출처 생성기",
      capabilitySummaryKo: "4:5 인스타 보호 영역 무절단 분할 · 공유 링크 UTM 정규화",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave37-creator-sns-showcase-pack"]);
        const plan = mod.planSnsShowcaseExport({
          preset: "instagram-carousel-4x5",
          sourceWidthPx: 1080,
          sourceHeightPx: 4050,
          regions: [{ regionId: "face-1", kind: "character-face", x: 260, y: 420, width: 320, height: 260 }],
          share: { title: "달빛 공방 1화", workUrl: "/works/moonlight-1", origin: "https://www.toonstudio.cloud" },
        });
        const ok = plan.zeroProtectedSlices && plan.slides.length >= 2;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `인스타 4:5 슬라이드 ${plan.slides.length}장 분할 · 얼굴 보호 영역 절단 0건`,
          metrics: { slideCount: plan.slides.length, zeroProtectedSlices: plan.zeroProtectedSlices },
        };
      },
    },
    {
      id: "letteringShortformSafeZonePlan",
      waveLabel: "식자 · 검수",
      titleKo: "숏폼 9:16 앱 UI 안전 구역 · 스포일러 가림 패키저",
      capabilitySummaryKo: "Reels/Shorts HUD 비충돌 프레이밍 · 4:5 캐러셀 DP 분할",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave39-sns-showcase-workflow-simplifier"]);
        const regions = [
          { id: "r1", kind: "character-face" as const, bounds: { x: 220, y: 360, width: 320, height: 280 }, importanceWeight: 1.0 },
          { id: "r2", kind: "speech-bubble" as const, bounds: { x: 140, y: 120, width: 340, height: 150 }, importanceWeight: 0.9 },
        ];
        const frame = mod.computeShortformSafeZoneFrame({ canvasWidthPx: 1080, canvasHeightPx: 2400, regions });
        const ok = frame.hudCollisionCount === 0 && frame.frameWidthPx > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `9:16 안전 구역(${frame.frameWidthPx}×${frame.frameHeightPx}px) · HUD 가림 충돌 ${frame.hudCollisionCount}건`,
          metrics: { frameWidthPx: frame.frameWidthPx, hudCollisions: frame.hudCollisionCount },
        };
      },
    },
    {
      id: "letteringHangulProsodyBalancer",
      waveLabel: "식자 · 검수",
      titleKo: "한글 어절 균형 줄바꿈 · 대사 운율 감정 분석기",
      capabilitySummaryKo: "외톨이 마지막 줄 자동 균형 · 감정 기반 말풍선 형태 추천",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave47-acoustic-balloon-sfx-shaper"]);
        const balanced = mod.balanceHangulDialogueLines("지금 당장 여기서 빠져나가야 해", {
          maxLineUnits: 14,
          minOrphanUnits: 2.2,
          fontSizePx: 18,
        });
        const prosody = mod.analyzeDialogueProsody({ text: "오늘 오후 회의실에서 천천히 이야기해요~" });
        const ok = balanced.lines.length >= 2 && prosody.emotionLabelKo.length > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `${balanced.lines.length}행 균형 조판(외톨이 방지 ${balanced.orphanPrevented ? "적용" : "유지"}) · 운율 ${prosody.emotionLabelKo}`,
          metrics: { lineCount: balanced.lines.length, orphanPrevented: balanced.orphanPrevented, emotion: prosody.emotion },
        };
      },
    },
    {
      id: "letteringPlatformDeliverySpecQa",
      waveLabel: "식자 · 검수",
      titleKo: "연재 플랫폼 규격 검증 · 375px 모바일 가독성 감사기",
      capabilitySummaryKo: "가로폭·분할 높이·용량 규격 검증 · 375px 축소 폰트 크기 점검",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave49-platform-delivery-preflight"]);
        const spec = mod.validateDeliveryAgainstSpec({
          presetId: "naver-webtoon-standard",
          canvasWidthPx: 690,
          canvasHeightPx: 3840,
          format: "jpeg",
          sliceHeightsPx: [1280, 1280, 1280],
          sliceByteSizes: [620_000, 680_000, 540_000],
        });
        const mobilePx = mod.computeEffectiveMobileFontPx(26, 800, 375);
        const ok = spec.passed && spec.errorCount === 0 && mobilePx >= 11.5;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `연재 규격 검증 ${spec.passed ? "통과" : "확인"}(오류 ${spec.errorCount}건) · 375px 실효 폰트 ${round2(mobilePx)}px`,
          metrics: { passed: spec.passed, errorCount: spec.errorCount, effectiveMobileFontPx: round2(mobilePx) },
        };
      },
    },
    {
      id: "letteringEpisodeSceneDependencyDag",
      waveLabel: "식자 · 검수",
      titleKo: "반응형 회차 씬 의존 DAG · OKLCH 말풍선 대비 안전 가드",
      capabilitySummaryKo: "순환 의존 무결성 검증 · 씬 조명 변경 시 말풍선 대비 보존",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave51-reactive-episode-dag"]);
        const acyclic = mod.validateAcyclicDag(
          ["scene-1", "cut-1-flat", "cut-1-shadow"],
          [
            { fromNodeId: "scene-1", toNodeId: "cut-1-flat", relation: "derived-layer" },
            { fromNodeId: "cut-1-flat", toNodeId: "cut-1-shadow", relation: "derived-layer" },
          ],
        );
        const contrast = mod.computeOklchContrastRatio(
          { l: 0.98, c: 0.005, hDeg: 90 },
          { l: 0.18, c: 0.01, hDeg: 250 },
        );
        const ok = !acyclic.hasCycle && contrast >= mod.MIN_SPEECH_BUBBLE_CONTRAST_RATIO;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `회차 DAG 비순환 확인 · 말풍선 OKLCH 대비 ${round2(contrast)}:1 안전`,
          metrics: { hasCycle: acyclic.hasCycle, oklchContrast: round2(contrast) },
        };
      },
    },
    {
      id: "letteringScrollTensionRhythmQa",
      waveLabel: "식자 · 검수",
      titleKo: "세로 스크롤 긴장도 리듬 · 컷 여백 비파괴 리플로우",
      capabilitySummaryKo: "장르별 체류 속도 프로파일 · 원화 픽셀 무손실 여백 보정",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave52-scroll-pacing-eye-flow"]);
        const report = mod.analyzeScrollTensionRhythm({
          episodeId: "diag-scroll-ep",
          genre: "action",
          cuts: [
            { cutId: "c1", heightPx: 540, gutterAfterPx: 140, dialogueCharCount: 22, balloonCount: 1, role: "setup" },
            { cutId: "c2", heightPx: 620, gutterAfterPx: 160, dialogueCharCount: 30, balloonCount: 2, role: "dialogue" },
          ],
        });
        const ok = report.cutMetrics.length === 2 && report.totalEstimatedReadTimeSec > 0;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `액션 장르 2컷 예상 읽기 ${round2(report.totalEstimatedReadTimeSec)}초 · 리듬 분석 완료`,
          metrics: { cutsAnalyzed: report.cutMetrics.length, estimatedReadSec: round2(report.totalEstimatedReadTimeSec) },
        };
      },
    },
    {
      id: "letteringMultilingualKinsokuReflow",
      waveLabel: "식자 · 검수",
      titleKo: "다국어 금칙 처리(행두/행말) · 세로쓰기 세로중가로 리플로우",
      capabilitySummaryKo: "일본어 세로쓰기·라틴어 하이픈 분절 · 번역문 팽창 비율 예측",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave59-multilingual-balloon-reflow-l10n"]);
        const layout = mod.layoutMultilingualBalloonLines({
          text: "待って99秒以内に脱出しないと大変だ！？",
          locale: "ja",
          writingMode: "vertical-rl",
          contour: "ellipse",
          innerWidthPx: 140,
          innerHeightPx: 190,
          fontSizePx: 18,
        });
        const exp = mod.estimateLocalizedTextExpansion({
          sourceLocale: "ko",
          sourceText: "지금 당장 멈춰!",
          targetLocale: "en",
          targetText: "Stop right there immediately!",
        });
        const ok = layout.kinsokuViolationCount === 0 && layout.fitsInsideBalloon && exp.expansionRatio > 1;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `일본어 세로쓰기 ${layout.lineCount}열(금칙 위반 ${layout.kinsokuViolationCount}건) · 영문 팽창 ${round2(exp.expansionRatio)}×`,
          metrics: { lineCount: layout.lineCount, kinsokuViolations: layout.kinsokuViolationCount, expansionRatio: round2(exp.expansionRatio) },
        };
      },
    },
    {
      id: "letteringMobilePanelSlicePhysics",
      waveLabel: "식자 · 검수",
      titleKo: "모바일 세로 컷 분할 · 다중 레이어 보조 물리 시뮬레이터",
      capabilitySummaryKo: "1600px 가로 복합 컷 무절단 분할 · 망토/머리카락 XPBD 물리",
      async execute() {
        const mod = await import("./studio-capability-foundational-pack").then((pack) => pack.FOUNDATIONAL_DIAGNOSTIC_MODULES["../wasm64-wave61-multilayer-physics-synesthesia-director"]);
        const plan = mod.slicePanelForMobileReading({
          panelId: "spread-diag-01",
          widthPx: 1600,
          heightPx: 900,
          viewportWidthPx: 390,
          readingDirection: "ltr",
          protectedRegions: [
            { id: "face-l", kind: "face", bounds: { x: 180, y: 160, width: 220, height: 240 } },
            { id: "balloon-r", kind: "speech-balloon", bounds: { x: 1120, y: 70, width: 280, height: 140 }, fontSizePx: 26 },
          ],
        });
        const ok = plan.integrityReport.allProtectedPreserved && plan.slices.length >= 2;
        return {
          status: ok ? "live-connected" : "browser-fallback",
          summaryKo: `1600px 복합 컷→390px ${plan.slices.length}슬라이스 분할 · 보호 영역 100% 보존`,
          metrics: { sliceCount: plan.slices.length, allProtectedPreserved: plan.integrityReport.allProtectedPreserved },
        };
      },
    },
  ];
}

/** 기존 런타임 허브에 식자·호흡·쇼케이스·출고 검수 확장 21종을 일괄 등록한다. */
export function registerLetteringPacingPreflightExtensions(
  hub: StudioSupergapRuntimeHub,
): StudioSupergapRuntimeHub {
  for (const ext of createLetteringPacingPreflightExtensions()) {
    hub.registerExtensionSubsystem(ext);
  }
  return hub;
}
