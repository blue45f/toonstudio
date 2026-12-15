/// <reference types="node" />
// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MAX_FLIPBOOK_CUT_BYTES,
  MIN_READABLE_SFX_FONT_PX,
  StudioSfxHarmonizerFlipbookPanel,
  computeHarmonizationMismatch,
  computeHorizontalGlyphRotationDeg,
  computeOklabDeltaE,
  computeOnionSkinWeights,
  computeTransformedGlyphAabb,
  computeVerticalGlyphRotationDeg,
  createDemoCharacter2DDescriptor,
  createDemoCleanPlateSfxLayer,
  createFlipbookPresetCut,
  estimateFlipbookCutMemoryBytes,
  harmonize3dBackgroundTo2dCharacter,
  localizeCleanPlateSfxLayer,
  normalizeAzimuthDeg,
  oklchToOklab,
  resolveFlipbookPlaybackState,
  sampleCubicBezierPath,
  segmentIntersectsRect,
  sphericalAnglesToUnitDir,
  splitSfxGraphemes,
  validateFlipbookCutSpec,
  type CleanPlateSfxLayer,
  type MiniFlipbookCutSpec,
} from "./index";

const ORIGINAL_MATCH_MEDIA = window.matchMedia;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: ORIGINAL_MATCH_MEDIA,
  });
});

describe("Fable 5.2 감사 하드닝 — A. Clean-Plate SFX (P1-1~P2-10)", () => {
  it("P1-1: 기본 데모 쿵!이 말풍선을 양끝 벌려 걸치지 않고 중앙 정렬·선분/유니온 충돌 0건으로 회피한다", () => {
    const layer = createDemoCleanPlateSfxLayer("쿵!");
    const balloon = { x: 156, y: 74, width: 124, height: 54 };

    const plain = localizeCleanPlateSfxLayer({ layer, targetLocale: "ko", obstacleRects: [] });
    expect(plain.ok).toBe(true);
    // 2글자 효과음이 280px 이상 양끝으로 찢어지지 않고 실제 전진폭 기준으로 중앙 응집된다.
    const glyphSpan = Math.hypot(
      plain.glyphs[1].x - plain.glyphs[0].x,
      plain.glyphs[1].y - plain.glyphs[0].y,
    );
    expect(glyphSpan).toBeLessThan(90);

    const avoided = localizeCleanPlateSfxLayer({ layer, targetLocale: "ko", obstacleRects: [balloon] });
    expect(avoided.ok).toBe(true);
    expect(avoided.obstacleAvoidanceApplied).toBe(true);
    expect(avoided.obstacleOverlapsRemaining).toBe(0);
    expect(segmentIntersectsRect(avoided.glyphs[0], avoided.glyphs[1], balloon, 4)).toBe(false);
  });

  it("P1-2·P1-3: 회전·skewX·stroke 확장 4꼭짓점 AABB가 정확하고 SVG가 translate/rotate/skewX + x=0,y=0을 사용한다", () => {
    const baseBox = computeTransformedGlyphAabb({
      cx: 100,
      cy: 100,
      width: 40,
      height: 40,
      rotationDeg: 0,
      slantDeg: 0,
      strokeWidthPx: 0,
    });
    const transformedBox = computeTransformedGlyphAabb({
      cx: 100,
      cy: 100,
      width: 40,
      height: 40,
      rotationDeg: 45,
      slantDeg: -20,
      strokeWidthPx: 6,
    });
    expect(transformedBox.width).toBeGreaterThan(baseBox.width + 12);
    expect(transformedBox.height).toBeGreaterThan(baseBox.height + 12);

    render(<StudioSfxHarmonizerFlipbookPanel />);
    const glyphEl = screen.getByTestId("sfx-glyph-0");
    expect(glyphEl.getAttribute("x")).toBe("0");
    expect(glyphEl.getAttribute("y")).toBe("0");
    expect(glyphEl.getAttribute("transform")).toMatch(/^translate\(.+\) rotate\(.+\) skewX\(.+\)$/u);
  });

  it("P1-4: 세로쓰기(90°=정립0°)·가로쓰기 ±180° 연속성·우→좌 곡선 정방향 정렬을 보장한다", () => {
    expect(computeVerticalGlyphRotationDeg(90)).toBe(0);
    expect(Math.abs(computeVerticalGlyphRotationDeg(179) - computeVerticalGlyphRotationDeg(-179))).toBeLessThan(2);
    expect(Math.abs(computeHorizontalGlyphRotationDeg(175) - computeHorizontalGlyphRotationDeg(-175))).toBeLessThan(12);

    const rtlLayer: CleanPlateSfxLayer = {
      ...createDemoCleanPlateSfxLayer("쿵!"),
      trajectory: {
        p0: { x: 360, y: 120 },
        p1: { x: 260, y: 100 },
        p2: { x: 160, y: 100 },
        p3: { x: 60, y: 120 },
      },
    };
    const res = localizeCleanPlateSfxLayer({ layer: rtlLayer, targetLocale: "en" });
    expect(res.ok).toBe(true);
    expect(res.glyphs[0].x).toBeLessThan(res.glyphs[res.glyphs.length - 1].x);
  });

  it("P1-5·P2-6·P2-7·P2-8·P2-9: 짧은 궤적 fail-closed, 전역 최소 비용, NFC/Bidi 그래핌, 256자 초과 코드, 닫힌 루프 법선을 검증한다", () => {
    // P1-5: 너무 짧은 곡선 -> TRAJECTORY_TOO_SHORT fail-closed
    const tinyLayer: CleanPlateSfxLayer = {
      ...createDemoCleanPlateSfxLayer("콰앙!"),
      trajectory: {
        p0: { x: 100, y: 100 },
        p1: { x: 110, y: 100 },
        p2: { x: 120, y: 100 },
        p3: { x: 130, y: 100 },
      },
    };
    const tooShort = localizeCleanPlateSfxLayer({ layer: tinyLayer, targetLocale: "en" });
    expect(tooShort.ok).toBe(false);
    expect(tooShort.errorCode).toBe("TRAJECTORY_TOO_SHORT");
    expect(tooShort.artworkPixelsMutated).toBe(0);

    // P2-6: 1x 대폭 이동보다 0.9x 소폭 이동이 전역 최소 비용일 때 조기 break 없이 최적해 선택
    const tightLayer: CleanPlateSfxLayer = {
      ...createDemoCleanPlateSfxLayer("쿵!"),
      baseFontSizePx: 26,
      safeBox: { x: 16, y: 14, width: 428, height: 196 },
    };
    const globalBest = localizeCleanPlateSfxLayer({
      layer: tightLayer,
      targetLocale: "en",
      obstacleRects: [{ x: 160, y: 92, width: 120, height: 42 }],
    });
    expect(globalBest.ok).toBe(true);
    expect(globalBest.effectiveFontSizePx).toBeGreaterThanOrEqual(MIN_READABLE_SFX_FONT_PX);

    // P2-7: NFC 정규화, Bidi/제어문자 제거, 선행 결합문자 보존
    expect(splitSfxGraphemes("e\u0301\u202E\u200B\u0007!", "es")).toEqual(["é", "!"]);
    expect(splitSfxGraphemes("\u0301a", "en").length).toBeGreaterThanOrEqual(2);

    // P2-8: 256자 초과 커스텀 텍스트 -> INVALID_SAMPLE_COUNT
    const overLimit = localizeCleanPlateSfxLayer({
      layer: createDemoCleanPlateSfxLayer("쿵!"),
      targetLocale: "en",
      customLocalizedText: "A".repeat(260),
    });
    expect(overLimit.ok).toBe(false);
    expect(overLimit.errorCode).toBe("INVALID_SAMPLE_COUNT");

    // P2-9: 닫힌 루프/첨점(p0 == p3, p1 == p0)에서도 비영 단위 법선 복구
    const closedLoop = sampleCubicBezierPath(
      {
        p0: { x: 100, y: 100 },
        p1: { x: 100, y: 100 },
        p2: { x: 220, y: 40 },
        p3: { x: 100, y: 100 },
      },
      4,
      { marginFraction: 0 },
    );
    expect(closedLoop.ok).toBe(true);
    for (const s of closedLoop.samples) {
      expect(Math.hypot(s.normalX, s.normalY)).toBeCloseTo(1, 3);
    }
  });

  it("P2-10: SFX 치환 실패 시 성공 체크 대신 role=status 오류 배너와 실패 프리뷰를 표시한다", () => {
    render(
      <StudioSfxHarmonizerFlipbookPanel
        obstacleRectsOverride={[{ x: 0, y: 0, width: 460, height: 224 }]}
      />,
    );
    expect(screen.getByTestId("sfx-error-banner").getAttribute("role")).toBe("status");
    expect(screen.getByTestId("sfx-preview-error-state")).toBeTruthy();
    expect(screen.queryByTestId("sfx-success-status")).toBeNull();
  });
});

describe("Fable 5.2 감사 하드닝 — B. 3D↔2D 조화기 (P2-11~P2-14)", () => {
  it("P2-11·P2-12: 방위각 359.99996°/-1e-6 → 0 정규화와 NaN 색차·이질감 fail-closed를 보장한다", () => {
    expect(normalizeAzimuthDeg(359.99996)).toBe(0);
    expect(normalizeAzimuthDeg(-1e-6)).toBe(0);
    expect(normalizeAzimuthDeg(360)).toBe(0);

    const nanLab = oklchToOklab({ l: Number.NaN, c: 0.1, h: 40 });
    expect(Number.isNaN(nanLab.l)).toBe(true);
    expect(
      computeOklabDeltaE({ l: Number.NaN, c: 0.1, h: 40 }, { l: Number.NaN, c: 0.1, h: 40 }),
    ).toBe(1);

    const char2d = createDemoCharacter2DDescriptor();
    const mismatch = computeHarmonizationMismatch(
      { ...char2d, shadowColorOklch: { l: Number.NaN, c: 0.1, h: 200 } },
      {
        keyLightAzimuthDeg: char2d.keyLightAzimuthDeg,
        keyLightElevationDeg: char2d.keyLightElevationDeg,
        ambientShadowTintOklch: char2d.shadowColorOklch,
        outlineWidthNearPx: char2d.avgInkLineWidthPx,
        outlineWidthFarPx: 1,
        handJitterAmplitudePx: 0.5,
        celBandCount: char2d.celBandCount,
      },
    );
    expect(mismatch.score).toBe(100);
    expect(mismatch.shadowDeltaEOk).toBe(1);
  });

  it("P2-13·P2-14: 이미 일치한 배경 보존·부호 있는 변화량 노출 및 천정 90° 단위 벡터 규약을 검증한다", () => {
    const char2d = createDemoCharacter2DDescriptor();
    const alreadyAligned = harmonize3dBackgroundTo2dCharacter({
      character2d: char2d,
      currentBg3d: {
        keyLightAzimuthDeg: char2d.keyLightAzimuthDeg,
        keyLightElevationDeg: char2d.keyLightElevationDeg,
        ambientShadowTintOklch: char2d.shadowColorOklch,
        outlineWidthNearPx: char2d.avgInkLineWidthPx,
        outlineWidthFarPx: 1.0,
        handJitterAmplitudePx: char2d.strokeJitterAmplitudePx,
        celBandCount: char2d.celBandCount,
      },
    });
    expect(alreadyAligned.ok).toBe(true);
    expect(alreadyAligned.preservedExistingAlignment).toBe(true);
    expect(alreadyAligned.harmonizationMismatchScoreBefore).toBe(0);
    expect(alreadyAligned.harmonizationMismatchScoreAfter).toBe(0);
    expect(alreadyAligned.mismatchDeltaPoints).toBe(0);

    // 오른손 Y-up, to-light 규약: azimuth 0°=+Z, 90°=+X, zenith 90°=+Y (89° 클램핑 금지)
    expect(sphericalAnglesToUnitDir(0, 0)).toEqual([0, 0, 1]);
    expect(sphericalAnglesToUnitDir(90, 0)).toEqual([1, 0, 0]);
    expect(sphericalAnglesToUnitDir(0, 90)).toEqual([0, 1, 0]);
  });
});

describe("Fable 5.2 감사 하드닝 — C. 미니 플립북 엔진 & 패널 (P1-15~P2-25)", () => {
  it("P1-15·P2-16: 문자열 바이트 512 KiB 우회 차단과 null/비정형/중복 ID/비OKLCH fail-closed를 검증한다", () => {
    const base = createFlipbookPresetCut("hair-breeze");
    const giantTitleSpec: MiniFlipbookCutSpec = {
      ...base,
      titleKo: "가".repeat(200_000),
    };
    expect(estimateFlipbookCutMemoryBytes(giantTitleSpec)).toBeGreaterThan(MAX_FLIPBOOK_CUT_BYTES);
    expect(validateFlipbookCutSpec(giantTitleSpec).errorCode).toBe("MEMORY_BUDGET_EXCEEDED");

    const longIdSpec: MiniFlipbookCutSpec = { ...base, cutId: "c".repeat(200) };
    expect(validateFlipbookCutSpec(longIdSpec).errorCode).toBe("STRING_LIMIT_EXCEEDED");

    // null / frames: "abc" 비정형 입력에서 예외 없이 fail-closed
    expect(validateFlipbookCutSpec(null as unknown as MiniFlipbookCutSpec).errorCode).toBe(
      "NON_FINITE_FRAME_DATA",
    );
    expect(
      validateFlipbookCutSpec({ ...base, frames: "abc" as unknown as MiniFlipbookCutSpec["frames"] })
        .errorCode,
    ).toBe("NON_FINITE_FRAME_DATA");

    // frameIndex 불일치 · stroke.id 중복 · 비OKLCH 색상 · 두께 초과 · opacity 초과
    const badSeq = validateFlipbookCutSpec({
      ...base,
      frames: base.frames.map((f, idx) => (idx === 1 ? { ...f, frameIndex: 9 } : f)),
    });
    expect(badSeq.errorCode).toBe("INVALID_FRAME_INDEX_SEQUENCE");

    const dupId = validateFlipbookCutSpec({
      ...base,
      frames: base.frames.map((f, idx) =>
        idx === 1 ? { ...f, deltaStrokes: [{ ...f.deltaStrokes[0], id: base.frames[0].deltaStrokes[0].id }] } : f,
      ),
    });
    expect(dupId.errorCode).toBe("DUPLICATE_STROKE_ID");

    const badColor = validateFlipbookCutSpec({
      ...base,
      frames: base.frames.map((f, idx) =>
        idx === 0 ? { ...f, deltaStrokes: [{ ...f.deltaStrokes[0], colorOklch: "url(javascript:alert(1))" }] } : f,
      ),
    });
    expect(badColor.errorCode).toBe("INVALID_STROKE_COLOR");
  });

  it("P2-17·P2-18: once-on-stop 정지 시점 앵커와 ping-pong 역방향 어니언 스킨 매핑을 검증한다", () => {
    const blade = createFlipbookPresetCut("blade-glint");
    const atStop = resolveFlipbookPlaybackState({
      spec: blade,
      elapsedMs: 5000,
      scrollStoppedAtMs: 5000,
      isPlaying: true,
      scrollVelocityPxPerSec: 0,
      prefersReducedMotion: false,
      lowPowerDevice: false,
    });
    expect(atStop.activeFrameIndex).toBe(0);
    expect(atStop.onceCycleCompleted).toBe(false);

    const afterStop = resolveFlipbookPlaybackState({
      spec: blade,
      elapsedMs: 5800,
      scrollStoppedAtMs: 5000,
      isPlaying: true,
      scrollVelocityPxPerSec: 0,
      prefersReducedMotion: false,
      lowPowerDevice: false,
    });
    expect(afterStop.activeFrameIndex).toBe(3);
    expect(afterStop.onceCycleCompleted).toBe(true);

    // 4프레임 ping-pong: step 4 = 역방향(3→2→1→0)의 프레임 2 → 이전(따뜻한)=3, 다음(차가운)=1
    const reverseSkins = computeOnionSkinWeights({
      activeFrameIndex: 2,
      frameCount: 4,
      loopMode: "ping-pong",
      currentStepIndex: 4,
      enabled: true,
      maxPreviousFrames: 1,
      maxNextFrames: 1,
    });
    expect(reverseSkins.find((s) => s.role === "previous")?.frameIndex).toBe(3);
    expect(reverseSkins.find((s) => s.role === "next")?.frameIndex).toBe(1);
  });

  it("P1-19·P1-20·P1-21: 실시간 prefers-reduced-motion 구독, 저전력 잠금, WAI-ARIA 키보드 탭, 강제 색상 포커스를 검증한다", () => {
    let mediaMatches = false;
    const listeners = new Set<() => void>();
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation(() => ({
        get matches() {
          return mediaMatches;
        },
        media: "(prefers-reduced-motion: reduce)",
        addEventListener: (_evt: string, cb: () => void) => listeners.add(cb),
        removeEventListener: (_evt: string, cb: () => void) => listeners.delete(cb),
      })),
    });

    const addSpy = vi.spyOn(window, "addEventListener");
    const removeSpy = vi.spyOn(window, "removeEventListener");

    const { unmount } = render(<StudioSfxHarmonizerFlipbookPanel />);

    // P1-21: WAI-ARIA 키보드 내비게이션(ArrowRight, End, Home) + 로빙 tabIndex + hidden 패널 유지
    const sfxTab = screen.getByRole("tab", { name: /비파괴 SFX/ });
    const harmTab = screen.getByRole("tab", { name: /3D↔2D 조화기/ });
    const flipTab = screen.getByRole("tab", { name: /미니 플립북/ });
    expect(sfxTab.getAttribute("tabindex")).toBe("0");
    expect(harmTab.getAttribute("tabindex")).toBe("-1");

    fireEvent.keyDown(sfxTab, { key: "ArrowRight" });
    expect(harmTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(harmTab);

    fireEvent.keyDown(harmTab, { key: "End" });
    expect(flipTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(flipTab);
    expect(addSpy).toHaveBeenCalledWith("scroll", expect.any(Function), { passive: true });

    // P1-19: 실시간 matchMedia reduced-motion 변경 시 즉시 정지 잠금
    fireEvent.click(screen.getByRole("button", { name: "재생" }));
    expect(screen.getByRole("button", { name: "일시 정지" })).toBeTruthy();

    act(() => {
      mediaMatches = true;
      for (const cb of listeners) cb();
    });
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("모션 줄이기 활성");
    expect(screen.getByRole("button", { name: "재생" }).hasAttribute("disabled")).toBe(true);

    unmount();
    expect(removeSpy).toHaveBeenCalledWith("scroll", expect.any(Function));

    // P1-19 보강: 저전력 기기(initialLowPowerDevice) 시 대표 정지 프레임 잠금 확인
    mediaMatches = false;
    const lowPowerView = render(
      <StudioSfxHarmonizerFlipbookPanel initialTab="flipbook" initialLowPowerDevice={true} />,
    );
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("저사양 기기 보호");
    expect(screen.getByRole("button", { name: "재생" }).hasAttribute("disabled")).toBe(true);
    lowPowerView.unmount();

    // P1-20: 강제 색상 포커스 안전성(focus-visible:outline-none 0건)
    const packDir = dirname(fileURLToPath(import.meta.url));
    const prodFiles = readdirSync(packDir).filter(
      (f) => /\.(?:ts|tsx)$/u.test(f) && !f.includes(".test."),
    );
    for (const file of prodFiles) {
      const src = readFileSync(resolve(packDir, file), "utf8");
      expect(src.includes("focus-visible:outline-none"), `${file} outline-none`).toBe(false);
    }
  });

  it("P2-22~P2-25: 일시정지 프레임 보존, 프리셋 루프 동기화, once-on-stop 자동 정지, 9fps 무드리프트를 검증한다", () => {
    vi.useFakeTimers();
    render(<StudioSfxHarmonizerFlipbookPanel initialTab="flipbook" />);

    // P2-22: 재생 중 350ms 경과 후 일시정지 시 현재 프레임(#3)이 그대로 보존된다.
    fireEvent.click(screen.getByRole("button", { name: "재생" }));
    act(() => {
      vi.advanceTimersByTime(350);
    });
    fireEvent.click(screen.getByRole("button", { name: "일시 정지" }));
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("일시 정지 · 프레임 #3");

    // P2-23: eye-blink 프리셋 선택 시 루프 모드가 ping-pong(왕복)으로 동기화된다.
    const presetSelect = screen.getByLabelText("모션 컷 프리셋 선택");
    fireEvent.change(presetSelect, { target: { value: "eye-blink" } });
    expect(screen.getByRole("button", { name: "왕복" }).getAttribute("aria-pressed")).toBe("true");

    // P2-23·P2-24·P2-25: blade-glint(9fps, once-on-stop) 재생 → 마지막 프레임(#4) 도달 시 자동 정지
    fireEvent.change(presetSelect, { target: { value: "blade-glint" } });
    expect(screen.getByRole("button", { name: "1회 정지" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "재생" }));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByRole("button", { name: "재생" })).toBeTruthy();
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("프레임 #4");

    // P2-25: 9fps 반복 모드에서 1000ms 경과 시 정확히 9스텝(9 % 4 = 1 → #2)으로 무드리프트 진행
    fireEvent.click(screen.getByRole("button", { name: "반복" }));
    fireEvent.click(screen.getByRole("button", { name: "#1" }));
    fireEvent.click(screen.getByRole("button", { name: "재생" }));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByTestId("flipbook-playback-status").textContent).toContain("프레임 #2 / 4 (9fps)");
  });
});
