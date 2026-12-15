/// <reference types="node" />
// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  CANONICAL_KOREAN_SFX_TOKENS,
  HARMONIZER_SAFE_BOUNDS,
  MAX_FLIPBOOK_CUT_BYTES,
  ONION_SKIN_TINTS_OKLCH,
  SUPPORTED_SFX_LOCALES,
  StudioSfxHarmonizerFlipbookPanel,
  computeCircularAzimuthDeltaDeg,
  computeHarmonizationMismatch,
  computeOklabDeltaE,
  computeOnionSkinWeights,
  createDefaultUnharmonizedBg3D,
  createDemoCharacter2DDescriptor,
  createDemoCleanPlateSfxLayer,
  createFlipbookPresetCut,
  harmonize3dBackgroundTo2dCharacter,
  localizeCleanPlateSfxLayer,
  resolveFlipbookFrameIndex,
  resolveFlipbookPlaybackState,
  runSfxHarmonizerFlipbookSelfCheck,
  sampleCubicBezierPath,
  sphericalAnglesToUnitDir,
  splitSfxGraphemes,
  validateFlipbookCutSpec,
  type CleanPlateSfxLayer,
  type MiniFlipbookCutSpec,
} from "./index";

describe("Clean-Plate 비파괴 SFX 다국어 궤적 치환 엔진", () => {
  it("비대칭 3차 베지어 곡선을 호장(arc-length) 기준으로 균등 샘플링한다", () => {
    const asymmetricCurve = {
      p0: { x: 0, y: 0 },
      p1: { x: 2, y: 0 },
      p2: { x: 4, y: 0 },
      p3: { x: 300, y: 0 },
    };
    const result = sampleCubicBezierPath(asymmetricCurve, 5, { marginFraction: 0 });
    expect(result.ok).toBe(true);
    expect(result.totalArcLength).toBeCloseTo(300, 0);

    const stepDistances: number[] = [];
    for (let i = 1; i < result.samples.length; i += 1) {
      const prev = result.samples[i - 1];
      const curr = result.samples[i];
      stepDistances.push(Math.hypot(curr.x - prev.x, curr.y - prev.y));
    }
    for (const dist of stepDistances) {
      expect(dist).toBeGreaterThan(72);
      expect(dist).toBeLessThan(78);
    }
  });

  it("5개 언어(ko·en·ja·es·th) 치환과 일본어 세로쓰기·태국어 결합문자 보존·원본 손상 0px를 보장한다", () => {
    const layer = createDemoCleanPlateSfxLayer("쿵!");
    const expectedTexts: Record<(typeof SUPPORTED_SFX_LOCALES)[number], string> = {
      ko: "쿵!",
      en: "BOOM!",
      ja: "ドン!",
      es: "¡BUM!",
      th: "ตูม!",
    };

    for (const locale of SUPPORTED_SFX_LOCALES) {
      const res = localizeCleanPlateSfxLayer({ layer, targetLocale: locale });
      expect(res.ok).toBe(true);
      expect(res.localizedText).toBe(expectedTexts[locale]);
      expect(res.cleanPlatePreserved).toBe(true);
      expect(res.artworkPixelsMutated).toBe(0);
      expect(res.orientation).toBe(locale === "ja" ? "vertical" : "horizontal");
      expect(res.safeBoxContained).toBe(true);
      expect(res.glyphs.length).toBe(splitSfxGraphemes(expectedTexts[locale]).length);
    }

    // 태국어 모음/성조 결합 문자(ตูม!)가 분리되지 않고 3개 그래핌으로 유지된다.
    expect(splitSfxGraphemes("ตูม!")).toEqual(["ตู", "ม", "!"]);
    expect(CANONICAL_KOREAN_SFX_TOKENS).toHaveLength(8);

    // 8개 기준 한국어 효과음 × 5개 언어 = 40개 전 조합이 비파괴(0px)로 정상 치환된다.
    for (const token of CANONICAL_KOREAN_SFX_TOKENS) {
      const tokenLayer = createDemoCleanPlateSfxLayer(token);
      for (const locale of SUPPORTED_SFX_LOCALES) {
        const localized = localizeCleanPlateSfxLayer({ layer: tokenLayer, targetLocale: locale });
        expect(localized.ok, `${token}/${locale}`).toBe(true);
        expect(localized.cleanPlatePreserved).toBe(true);
        expect(localized.artworkPixelsMutated).toBe(0);
        expect(localized.glyphs.length).toBeGreaterThan(0);
      }
    }
  });

  it("인접 말풍선 장애물 사각형을 자동 회피하고 충돌 0건·안전 영역 내부 배치를 보장한다", () => {
    const layer = createDemoCleanPlateSfxLayer("콰앙!");
    const obstacle = { x: 150, y: 74, width: 132, height: 58 };
    const res = localizeCleanPlateSfxLayer({
      layer,
      targetLocale: "en",
      obstacleRects: [obstacle],
    });

    expect(res.ok).toBe(true);
    expect(res.obstacleAvoidanceApplied).toBe(true);
    expect(res.obstacleOverlapsRemaining).toBe(0);
    expect(res.safeBoxContained).toBe(true);
    expect(res.cleanPlatePreserved).toBe(true);
    expect(res.artworkPixelsMutated).toBe(0);
  });

  it("미지원 로캘·비유한 궤적·빈 텍스트·해결 불가 충돌을 fail-closed로 거부한다", () => {
    const layer = createDemoCleanPlateSfxLayer("두근");

    const badLocale = localizeCleanPlateSfxLayer({ layer, targetLocale: "fr" });
    expect(badLocale.ok).toBe(false);
    expect(badLocale.errorCode).toBe("UNSUPPORTED_LOCALE");
    expect(badLocale.cleanPlatePreserved).toBe(true);
    expect(badLocale.artworkPixelsMutated).toBe(0);

    const emptyText = localizeCleanPlateSfxLayer({
      layer,
      targetLocale: "ko",
      customLocalizedText: "   ",
    });
    expect(emptyText.ok).toBe(false);
    expect(emptyText.errorCode).toBe("EMPTY_OR_UNKNOWN_TOKEN");

    const nanTrajectoryLayer: CleanPlateSfxLayer = {
      ...layer,
      trajectory: {
        ...layer.trajectory,
        p2: { x: Number.NaN, y: 90 },
      },
    };
    const badCurve = localizeCleanPlateSfxLayer({ layer: nanTrajectoryLayer, targetLocale: "ko" });
    expect(badCurve.ok).toBe(false);
    expect(badCurve.errorCode).toBe("INVALID_TRAJECTORY");

    const blockedRes = localizeCleanPlateSfxLayer({
      layer,
      targetLocale: "ko",
      obstacleRects: [{ x: 0, y: 0, width: 500, height: 300 }],
    });
    expect(blockedRes.ok).toBe(false);
    expect(blockedRes.errorCode).toBe("SAFE_BOX_COLLISION_UNRESOLVABLE");
    expect(blockedRes.artworkPixelsMutated).toBe(0);
  });
});

describe("3D-to-2D 조명·그림자·선굵기 심리스 조화기", () => {
  it("원형 방위각 최단 거리(355° ↔ 4° = 9°)와 단위 광원 벡터를 정확히 계산한다", () => {
    expect(computeCircularAzimuthDeltaDeg(355, 4)).toBe(9);
    expect(computeCircularAzimuthDeltaDeg(4, 355)).toBe(9);
    expect(computeCircularAzimuthDeltaDeg(-5, 4)).toBe(9);
    expect(computeCircularAzimuthDeltaDeg(0, 360)).toBe(0);
    expect(computeCircularAzimuthDeltaDeg(180, 0)).toBe(180);

    const dir = sphericalAnglesToUnitDir(355, 34);
    const length = Math.hypot(dir[0], dir[1], dir[2]);
    expect(length).toBeCloseTo(1, 4);
  });

  it("OKLab 그림자 ΔE와 선굵기 동기화로 조화 전 대비 이질감 점수를 크게 낮춘다", () => {
    const identicalDeltaE = computeOklabDeltaE(
      { l: 0.44, c: 0.08, h: 245 },
      { l: 0.44, c: 0.08, h: 245 },
    );
    expect(identicalDeltaE).toBe(0);

    const farDeltaE = computeOklabDeltaE(
      { l: 0.44, c: 0.14, h: 245 },
      { l: 0.72, c: 0.14, h: 65 },
    );
    expect(farDeltaE).toBeGreaterThan(0.3);

    const character2d = createDemoCharacter2DDescriptor();
    const bgBefore = createDefaultUnharmonizedBg3D();
    const result = harmonize3dBackgroundTo2dCharacter({ character2d, currentBg3d: bgBefore });

    expect(result.ok).toBe(true);
    expect(result.status).toBe("harmonized");
    expect(result.harmonizationMismatchScoreBefore).toBeGreaterThan(55);
    expect(result.harmonizationMismatchScoreAfter).toBeLessThan(12);
    expect(result.mismatchReductionPoints).toBeGreaterThan(45);
    expect(result.mismatchAfter.azimuthDeltaDeg).toBe(0);
    expect(result.uniforms.outlineWidthFarPx).toBeLessThan(result.uniforms.outlineWidthNearPx);
    expect(result.uniforms.toonRampStops).toHaveLength(2);

    const threeBand = harmonize3dBackgroundTo2dCharacter({
      character2d: { ...character2d, celBandCount: 3 },
      currentBg3d: bgBefore,
    });
    expect(threeBand.uniforms.toonRampStops).toHaveLength(3);

    // 355° ↔ 4° 경계에서 이질감이 351° 오계산으로 폭증하지 않음을 확인한다.
    const nearWrapMismatch = computeHarmonizationMismatch(
      { ...character2d, keyLightAzimuthDeg: 355 },
      {
        ...bgBefore,
        keyLightAzimuthDeg: 4,
        keyLightElevationDeg: character2d.keyLightElevationDeg,
        ambientShadowTintOklch: character2d.shadowColorOklch,
        outlineWidthNearPx: character2d.avgInkLineWidthPx,
        celBandCount: character2d.celBandCount,
      },
    );
    expect(nearWrapMismatch.azimuthDeltaDeg).toBe(9);
    expect(nearWrapMismatch.score).toBeLessThanOrEqual(6);
  });

  it("NaN/Infinity 비유한 입력을 fail-closed로 감지하고 모든 셰이더 유니폼을 유한 안전 경계로 고정한다", () => {
    const corrupted = harmonize3dBackgroundTo2dCharacter({
      character2d: {
        keyLightAzimuthDeg: Number.NaN,
        keyLightElevationDeg: Number.POSITIVE_INFINITY,
        shadowColorOklch: { l: Number.NEGATIVE_INFINITY, c: 9.5, h: Number.NaN },
        avgInkLineWidthPx: Number.POSITIVE_INFINITY,
        strokeJitterAmplitudePx: -5,
        celBandCount: 2,
      },
      currentBg3d: createDefaultUnharmonizedBg3D(),
    });

    expect(corrupted.ok).toBe(false);
    expect(corrupted.status).toBe("clamped-fallback");
    expect(corrupted.sanitizedFields.length).toBeGreaterThanOrEqual(5);

    const { uniforms } = corrupted;
    expect(Number.isFinite(uniforms.outlineWidthNearPx)).toBe(true);
    expect(uniforms.outlineWidthNearPx).toBeGreaterThanOrEqual(HARMONIZER_SAFE_BOUNDS.minOutlinePx);
    expect(uniforms.outlineWidthNearPx).toBeLessThanOrEqual(HARMONIZER_SAFE_BOUNDS.maxOutlinePx);
    expect(Number.isFinite(uniforms.handJitterAmplitudePx)).toBe(true);
    expect(uniforms.handJitterAmplitudePx).toBeGreaterThanOrEqual(0);
    expect(uniforms.keyLightDirNormalized.every(Number.isFinite)).toBe(true);
    expect(uniforms.ambientShadowTintCss).toMatch(/^oklch\(/);
  });
});

describe("도킹 미니 플립북 및 2.5D 스크롤 모션 컷 엔진", () => {
  it("loop·ping-pong·once-on-stop 모드와 음수/NaN/Infinity 시간값에서 결정론적 프레임을 계산한다", () => {
    const loopSeq = [0, 250, 500, 750, 1000, 1250].map((elapsedMs) =>
      resolveFlipbookFrameIndex({ frameCount: 4, fps: 4, loopMode: "loop", elapsedMs }),
    );
    expect(loopSeq).toEqual([0, 1, 2, 3, 0, 1]);

    const pingPongSeq = [0, 250, 500, 750, 1000, 1250, 1500, 1750].map((elapsedMs) =>
      resolveFlipbookFrameIndex({ frameCount: 4, fps: 4, loopMode: "ping-pong", elapsedMs }),
    );
    expect(pingPongSeq).toEqual([0, 1, 2, 3, 2, 1, 0, 1]);

    const onceSeq = [0, 250, 500, 750, 1000, 4000].map((elapsedMs) =>
      resolveFlipbookFrameIndex({ frameCount: 4, fps: 4, loopMode: "once-on-stop", elapsedMs }),
    );
    expect(onceSeq).toEqual([0, 1, 2, 3, 3, 3]);

    expect(resolveFlipbookFrameIndex({ frameCount: 4, fps: 6, loopMode: "loop", elapsedMs: -300 })).toBe(0);
    expect(resolveFlipbookFrameIndex({ frameCount: 4, fps: 6, loopMode: "loop", elapsedMs: Number.NaN })).toBe(0);
    expect(resolveFlipbookFrameIndex({ frameCount: 4, fps: 6, loopMode: "loop", elapsedMs: Number.POSITIVE_INFINITY })).toBe(0);

    // 6fps 경계 시간(1000/6ms의 올림)에서 프레임 인덱스가 어긋나지 않는다.
    for (let idx = 0; idx < 5; idx += 1) {
      const boundaryMs = Math.ceil((idx * 1000) / 6);
      expect(
        resolveFlipbookFrameIndex({ frameCount: 5, fps: 6, loopMode: "loop", elapsedMs: boundaryMs }),
      ).toBe(idx);
    }

    // 내장 4종 프리셋 모두가 512 KiB 예산 및 스펙 계약을 충족한다.
    for (const presetId of ["hair-breeze", "eye-blink", "rain-fall", "blade-glint"] as const) {
      const presetSpec = createFlipbookPresetCut(presetId);
      const checked = validateFlipbookCutSpec(presetSpec);
      expect(checked.ok, presetId).toBe(true);
      expect(checked.totalBytes).toBeLessThanOrEqual(MAX_FLIPBOOK_CUT_BYTES);
    }
  });

  it("512 KiB 메모리 예산, 프레임 개수(2..6), FPS(4..12) 제약을 엄격히 검증한다", () => {
    const preset = createFlipbookPresetCut("hair-breeze");
    const valid = validateFlipbookCutSpec(preset);
    expect(valid.ok).toBe(true);
    expect(valid.totalBytes).toBeLessThanOrEqual(MAX_FLIPBOOK_CUT_BYTES);

    const oversized: MiniFlipbookCutSpec = {
      ...preset,
      frames: preset.frames.map((frame, index) =>
        index === 0 ? { ...frame, extraPayloadBytes: MAX_FLIPBOOK_CUT_BYTES + 1024 } : frame,
      ),
    };
    const overRes = validateFlipbookCutSpec(oversized);
    expect(overRes.ok).toBe(false);
    expect(overRes.errorCode).toBe("MEMORY_BUDGET_EXCEEDED");

    const blockedPlayback = resolveFlipbookPlaybackState({
      spec: oversized,
      elapsedMs: 600,
      isPlaying: true,
      scrollVelocityPxPerSec: 0,
      prefersReducedMotion: false,
      lowPowerDevice: false,
    });
    expect(blockedPlayback.playbackActive).toBe(false);
    expect(blockedPlayback.staticFallbackReason).toBe("invalid-spec-budget-exceeded");

    const tooManyFrames = validateFlipbookCutSpec({
      ...preset,
      frames: [...preset.frames, ...preset.frames.slice(0, 2)],
    });
    expect(tooManyFrames.ok).toBe(false);
    expect(tooManyFrames.errorCode).toBe("INVALID_FRAME_COUNT");

    const invalidFps = validateFlipbookCutSpec({ ...preset, fps: 24 });
    expect(invalidFps.ok).toBe(false);
    expect(invalidFps.errorCode).toBe("INVALID_FPS");
  });

  it("모션 줄이기·저사양 기기·고속 스크롤 시 대표 정지 키프레임으로 잠그고 어니언 스킨을 계산한다", () => {
    const cut = createFlipbookPresetCut("blade-glint");
    expect(cut.heroStaticFrameIndex).toBe(2);

    const reduced = resolveFlipbookPlaybackState({
      spec: cut,
      elapsedMs: 500,
      isPlaying: true,
      scrollVelocityPxPerSec: 0,
      prefersReducedMotion: true,
      lowPowerDevice: false,
    });
    expect(reduced.playbackActive).toBe(false);
    expect(reduced.activeFrameIndex).toBe(2);
    expect(reduced.staticFallbackReason).toBe("prefers-reduced-motion");

    const lowPower = resolveFlipbookPlaybackState({
      spec: cut,
      elapsedMs: 500,
      isPlaying: true,
      scrollVelocityPxPerSec: 0,
      prefersReducedMotion: false,
      lowPowerDevice: true,
    });
    expect(lowPower.playbackActive).toBe(false);
    expect(lowPower.activeFrameIndex).toBe(2);
    expect(lowPower.staticFallbackReason).toBe("low-power-device");

    const fastScroll = resolveFlipbookPlaybackState({
      spec: cut,
      elapsedMs: 500,
      isPlaying: true,
      scrollVelocityPxPerSec: 85,
      prefersReducedMotion: false,
      lowPowerDevice: false,
    });
    expect(fastScroll.playbackActive).toBe(false);
    expect(fastScroll.staticFallbackReason).toBe("scrolling-above-threshold");

    const active = resolveFlipbookPlaybackState({
      spec: cut,
      elapsedMs: 120,
      isPlaying: true,
      scrollVelocityPxPerSec: 18,
      prefersReducedMotion: false,
      lowPowerDevice: false,
    });
    expect(active.playbackActive).toBe(true);
    expect(active.staticFallbackReason).toBeNull();

    const skins = computeOnionSkinWeights({
      activeFrameIndex: 2,
      frameCount: 5,
      loopMode: "loop",
      enabled: true,
    });
    const prevSkins = skins.filter((s) => s.role === "previous");
    const nextSkins = skins.filter((s) => s.role === "next");
    expect(prevSkins.map((s) => s.frameIndex)).toEqual([1, 0]);
    expect(nextSkins.map((s) => s.frameIndex)).toEqual([3, 4]);
    expect(prevSkins[0].tintOklch).toBe(ONION_SKIN_TINTS_OKLCH.previousWarm);
    expect(nextSkins[0].tintOklch).toBe(ONION_SKIN_TINTS_OKLCH.nextCool);
    expect(prevSkins[0].opacity).toBeGreaterThan(prevSkins[1].opacity);
    expect(
      computeOnionSkinWeights({ activeFrameIndex: 2, frameCount: 5, loopMode: "loop", enabled: false }),
    ).toEqual([]);
  });
});

describe("통합 자가 점검 및 Calm Atelier React 패널 UI 인터랙션", () => {
  it("runSfxHarmonizerFlipbookSelfCheck()가 모든 불변식을 통과한다", () => {
    const report = runSfxHarmonizerFlipbookSelfCheck();
    expect(report.ok).toBe(true);
    expect(report.checks).toHaveLength(4);
    expect(report.checks.every((check) => check.passed)).toBe(true);
  });

  it("3개 탭(비파괴 SFX·3D↔2D 조화기·미니 플립북)의 핵심 인터랙션이 정상 동작한다", () => {
    render(<StudioSfxHarmonizerFlipbookPanel />);

    // Tab 1: SFX 5개 언어 전환 및 원본 손상 0px 확인
    expect(screen.getByTestId("clean-plate-status-badge").textContent).toContain("원본 그림 손상 0px");
    expect(screen.getByTestId("sfx-result-summary").textContent).toContain("쿵!");

    fireEvent.click(screen.getByRole("button", { name: "日本語" }));
    expect(screen.getByTestId("sfx-result-summary").textContent).toContain("ドン!");
    expect(screen.getByTestId("sfx-result-summary").textContent).toContain("세로쓰기");

    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByTestId("sfx-result-summary").textContent).toContain("BOOM!");

    fireEvent.click(screen.getByRole("button", { name: "ไทย" }));
    expect(screen.getByTestId("sfx-result-summary").textContent).toContain("ตูม!");

    // Tab 2: 3D↔2D 조화기 전환 및 방위각·셀 단수 조작
    fireEvent.click(screen.getByRole("tab", { name: /3D↔2D 조화기/ }));
    expect(screen.getByTestId("harmonizer-compass-svg")).toBeTruthy();
    expect(screen.getByTestId("harmonizer-azimuth-readout").textContent).toBe("355°");
    const azimuthSlider = screen.getByLabelText("2D 캐릭터 주광 방위각");
    fireEvent.change(azimuthSlider, { target: { value: "210" } });
    expect(screen.getByTestId("harmonizer-azimuth-readout").textContent).toBe("210°");

    // Tab 3: 미니 플립북 프레임 선택·모션 줄이기 정지 잠금
    fireEvent.click(screen.getByRole("tab", { name: /미니 플립북/ }));
    expect(screen.getByTestId("flipbook-stage-svg")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "#3" }));
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("#3");

    const reducedSwitch = screen.getByRole("switch", { name: "모션 줄이기 대표 정지 프레임 잠금" });
    fireEvent.click(reducedSwitch);
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("모션 줄이기 활성");
    expect(screen.getByRole("button", { name: "재생" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("정적 위생·토큰·파일 크기 계약 검증", () => {
  const packDir = dirname(fileURLToPath(import.meta.url));
  const productionFiles = readdirSync(packDir)
    .filter((name) => /\.(?:ts|tsx)$/u.test(name) && !name.includes(".test."))
    .sort();

  it("모든 프로덕션 파일이 680줄 이하이고 테스트 파일이 650줄 이하이며 금지 패턴이 0건이다", () => {
    expect(productionFiles.length).toBeGreaterThanOrEqual(5);
    const rawColorRegex = /#[0-9a-fA-F]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\(/u;
    const rawTailwindColorRegex =
      /\b(?:bg|text|border)-(?:white|black|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)(?:-\d{2,3})?\b/u;
    const forbiddenTransitionRegex = /\btransition-all\b/u;
    const forbiddenSparkleRegex = /\bSparkles\b|\u2728/u;
    const forbiddenStorageRegex = /\b(?:localStorage|sessionStorage)\b/u;

    for (const fileName of productionFiles) {
      const source = readFileSync(resolve(packDir, fileName), "utf8");
      const lineCount = source.split("\n").length;
      expect(lineCount, `${fileName} line count`).toBeLessThanOrEqual(680);
      expect(rawColorRegex.test(source), `${fileName} raw hex/rgb/hsl`).toBe(false);
      expect(rawTailwindColorRegex.test(source), `${fileName} raw tailwind color`).toBe(false);
      expect(forbiddenTransitionRegex.test(source), `${fileName} transition-all`).toBe(false);
      expect(forbiddenSparkleRegex.test(source), `${fileName} Sparkles icon/emoji`).toBe(false);
      expect(forbiddenStorageRegex.test(source), `${fileName} web storage`).toBe(false);
    }

    const testSource = readFileSync(resolve(packDir, "studio-sfx-harmonizer-flipbook-pack.test.tsx"), "utf8");
    expect(testSource.split("\n").length).toBeLessThanOrEqual(650);
  });
});
