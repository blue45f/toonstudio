// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import {
  STUDIO_FOLEY_IDLE_SUSPEND_MS,
  STUDIO_FOLEY_SOUND_IDS,
  computeFoleySynthesisProfile,
  createStudioFoleyAudioEngine,
} from "../audio/foley-friction-profiles/studio-procedural-foley-audio";
import {
  STUDIO_WRITING_SUBSTRATE_IDS,
  computeTiltTimbreShift,
} from "../audio/foley-friction-profiles/studio-live-friction-voice";
import { setLiveNibVfxMode } from "./studio-live-nib-vfx-bridge";
import {
  prepareStudioFoleyOnToolClick,
  triggerStudioUiMicroFoleyIfLoaded,
} from "./studio-foley-tool-gesture";
import {
  StudioDrawingQuickErgonomicsBar,
  type StudioDrawingErgonomicsSession,
} from "./StudioDrawingQuickErgonomicsBar";
import { StudioLiveFoleyFeelControls } from "./StudioLiveFoleyFeelControls";
import {
  applyStudioPressureCurve,
  cycleLiveFoleyPreset,
  cycleStudioPressureCurvePreset,
  extractCoalescedPointerSamples,
  getLiveFoleyState,
  getStudioLiveStrokeFoleyController,
  getStudioPressureCurveGamma,
  getStudioPressureCurvePreset,
  isLiveFoleyOrNibVfxActive,
  resolveStudioFoleySoundForBrush,
  setLiveFoleyPreset,
  setStudioPressureCurvePreset,
  STUDIO_PRESSURE_CURVE_GAMMA,
  StudioLiveStrokeFoleyController,
  subscribeLiveFoleyState,
  subscribeStudioPressureCurve,
  toggleLiveFoleyMute,
} from "./studio-live-stroke-foley-bridge";

interface MockNodeRecord {
  connected: boolean;
  disconnected: boolean;
  endedCb: (() => void) | null;
}

function createMockAudioContext(initialState: AudioContextState = "running") {
  const nodes: MockNodeRecord[] = [];
  let state: AudioContextState = initialState;
  const resume = vi.fn(async () => {
    state = "running";
  });
  const suspend = vi.fn(async () => {
    state = "suspended";
  });
  const close = vi.fn(async () => {
    state = "closed";
  });

  const makeParam = () => ({
    value: 0,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });

  const makeNode = (extra: Record<string, unknown> = {}) => {
    const rec: MockNodeRecord = { connected: false, disconnected: false, endedCb: null };
    nodes.push(rec);
    const node = {
      connect: vi.fn(() => {
        rec.connected = true;
      }),
      disconnect: vi.fn(() => {
        rec.disconnected = true;
      }),
      ...extra,
    };
    Object.defineProperty(node, "onended", {
      get: () => rec.endedCb,
      set: (fn: (() => void) | null) => {
        rec.endedCb = fn;
      },
      enumerable: true,
      configurable: true,
    });
    return node;
  };

  const ctx = {
    get state() {
      return state;
    },
    currentTime: 0,
    sampleRate: 44100,
    destination: makeNode(),
    resume,
    suspend,
    close,
    createGain: vi.fn(() => makeNode({ gain: makeParam() })),
    createBiquadFilter: vi.fn(() =>
      makeNode({ type: "bandpass", frequency: makeParam(), Q: makeParam() }),
    ),
    createBuffer: vi.fn((_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() =>
      makeNode({ buffer: null, loop: false, start: vi.fn(), stop: vi.fn() }),
    ),
    createOscillator: vi.fn(() =>
      makeNode({ type: "triangle", frequency: makeParam(), start: vi.fn(), stop: vi.fn() }),
    ),
  };

  const flushEnded = () => {
    for (const rec of nodes) {
      if (rec.endedCb) {
        const cb = rec.endedCb;
        rec.endedCb = null;
        cb();
      }
    }
  };

  return {
    ctx: ctx as unknown as AudioContext,
    nodes,
    resume,
    suspend,
    close,
    flushEnded,
  };
}

function createErgonomicsSession(
  overrides: Partial<StudioDrawingErgonomicsSession> = {},
): StudioDrawingErgonomicsSession {
  return {
    activeSurfaceReviewLocked: false,
    pageEditLocked: false,
    canvasInteractionBlocked: false,
    scopedCanvasDrawingAvailable: false,
    tool: "draw",
    drawMode: "pen",
    activatePrimaryCanvasTool: vi.fn(),
    strokeWidth: 8,
    setStrokeWidth: vi.fn(),
    stabilizer: 0,
    setStabilizer: vi.fn(),
    showWebtoonGuides: false,
    setShowWebtoonGuides: vi.fn(),
    effScale: 1,
    setZoom: vi.fn(),
    zoomLocked: false,
    viewTransformSuppressed: false,
    bg3dOpen: false,
    studioLeftToolRailHandlers: { toggleBg3dEditor: vi.fn() },
    exportMenuOpen: false,
    setExportMenuOpen: vi.fn(),
    canvasFlipH: false,
    symmetryType: "none",
    changeStudioSymmetryType: vi.fn(),
    proDrawPrefs: { sizeLocked: false },
    studioOptionsBarsHandlers: {
      toggleSizeLock: vi.fn(),
      toggleCanvasFlip: vi.fn(),
      openBrushStudio: vi.fn(),
    },
    studioToolBeltContentHandlers: {
      setActualPixelView: vi.fn(),
    },
    ...overrides,
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  setLiveFoleyPreset("quiet-atelier");
  setLiveNibVfxMode("subtle");
  setStudioPressureCurvePreset("standard");
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLiveFoleyPreset("quiet-atelier");
  setLiveNibVfxMode("subtle");
  setStudioPressureCurvePreset("standard");
  useI18n.setState({ lang: "ko" });
});

describe("Studio live stroke Foley & feel bridge", () => {
  it("신뢰된 도구 선택 클릭만 이미 등록된 Foley에 전달한다", () => {
    const prepare = vi.spyOn(getStudioLiveStrokeFoleyController(), "prewarmContextFromGesture").mockImplementation(() => {});
    const activation = { isActive: false };
    vi.spyOn(window, "navigator", "get").mockReturnValue(Object.create(navigator, {
      userActivation: { value: activation },
    }) as Navigator);
    prepareStudioFoleyOnToolClick({ type: "click", isTrusted: true });
    activation.isActive = true;
    prepareStudioFoleyOnToolClick({ type: "click", isTrusted: false });
    prepareStudioFoleyOnToolClick({ type: "pointerenter", isTrusted: true });
    expect(prepare).not.toHaveBeenCalled();
    prepareStudioFoleyOnToolClick({ type: "click", isTrusted: true });
    expect(prepare).toHaveBeenCalledOnce();
  });

  it("도구 선택에서는 소리 없이 한 번 준비하고 첫 획은 같은 장치로 한 번 재생한다", () => {
    const audio = createMockAudioContext("suspended");
    const factory = vi.fn(() => audio.ctx);
    const engineFactory = vi.fn(createStudioFoleyAudioEngine);
    const controller = new StudioLiveStrokeFoleyController({ audioContextFactory: factory, engineFactory });

    controller.prewarmContextFromGesture();
    controller.prewarmContextFromGesture();
    expect(factory).toHaveBeenCalledOnce();
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(engineFactory).not.toHaveBeenCalled();
    expect(audio.ctx.createOscillator).not.toHaveBeenCalled();
    expect(audio.ctx.createBufferSource).not.toHaveBeenCalled();
    expect(controller.getState().activeSoundId).toBeNull();

    controller.toggleMute();
    const input = { x: 5, y: 10, pressure: 0.6, brushId: "gpen" };
    expect(controller.onStrokeStart(input)).toBeNull();
    expect(engineFactory).not.toHaveBeenCalled();
    controller.onStrokeEnd();
    controller.toggleMute();
    expect(controller.onStrokeStart(input)).toMatchObject({ played: true, soundId: "gpen-ink" });
    expect(factory).toHaveBeenCalledOnce();
    expect(engineFactory).toHaveBeenCalledOnce();
    controller.dispose();
    expect(audio.close).toHaveBeenCalledOnce();
  });

  it("무음과 종료 상태에서는 장치를 열지 않고, 도구 선택 때 장치가 없으면 첫 획에서 다시 준비한다", () => {
    const audio = createMockAudioContext();
    const factory = vi.fn<() => AudioContext | null>(() => audio.ctx).mockReturnValueOnce(null);
    const controller = new StudioLiveStrokeFoleyController({
      initialPreset: "silent-focus", audioContextFactory: factory, engineFactory: createStudioFoleyAudioEngine,
    });
    controller.prewarmContextFromGesture();
    expect(factory).not.toHaveBeenCalled();
    controller.toggleMute();
    controller.prewarmContextFromGesture();
    expect(factory).toHaveBeenCalledOnce();
    expect(controller.onStrokeStart({ x: 1, y: 2, brushId: "gpen" })?.played).toBe(true);
    controller.dispose();
    controller.prewarmContextFromGesture();
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it("전 브러시 계열(연필/색연필/크레파스/목탄/G펜/수채/마커/먹물·캘리붓/유화/에어브러시/지우개)을 물리 마찰음·종이 결에 정확히 매핑한다", () => {
    // 연필/색연필 -> graphite-pencil + 종이 결 차별화
    expect(resolveStudioFoleySoundForBrush("pencil")).toEqual({
      soundId: "graphite-pencil",
      paperTexture: "manga-kent",
    });
    expect(resolveStudioFoleySoundForBrush("graphite-2b")).toEqual({
      soundId: "graphite-pencil",
      paperTexture: "manga-kent",
    });
    expect(resolveStudioFoleySoundForBrush("colored-pencil")).toEqual({
      soundId: "graphite-pencil",
      paperTexture: "cold-press-watercolor",
    });
    expect(resolveStudioFoleySoundForBrush("pencil-6b")).toEqual({
      soundId: "graphite-pencil",
      paperTexture: "cold-press-watercolor",
    });
    // 목탄/파스텔/크레용/분필 -> 전용 charcoal-pastel + rough-cotton
    for (const roughDry of ["crayon", "charcoal", "pastel", "oil-pastel", "chalk", "csp-wax-crayon", "목탄", "파스텔", "크레용"]) {
      expect(resolveStudioFoleySoundForBrush(roughDry), roughDry).toEqual({
        soundId: "charcoal-pastel",
        paperTexture: "rough-cotton",
      });
    }

    // G펜/마루펜/만년필/금속 캘리펜/라이너 -> gpen-ink
    for (const inkBrush of ["gpen", "maru-pen", "fountain-pen", "calligraphy", "fineliner", "pen"]) {
      expect(resolveStudioFoleySoundForBrush(inkBrush), inkBrush).toEqual({
        soundId: "gpen-ink",
        paperTexture: "manga-kent",
      });
    }

    // 먹물/수묵/캘리붓/붓펜 -> 전용 sumi-ink-brush + cold-press-watercolor
    for (const sumiBrush of ["sumi", "ink-wash", "ink-brush", "csp-dry-sumi", "csp-calligraphy-fude", "먹물", "수묵", "캘리붓"]) {
      expect(resolveStudioFoleySoundForBrush(sumiBrush), sumiBrush).toEqual({
        soundId: "sumi-ink-brush",
        paperTexture: "cold-press-watercolor",
      });
    }

    // 수채/워시 -> watercolor-sable
    for (const wetBrush of ["watercolor", "wash-brush", "csp-transparent-wc", "수채"]) {
      expect(resolveStudioFoleySoundForBrush(wetBrush), wetBrush).toEqual({
        soundId: "watercolor-sable",
        paperTexture: "cold-press-watercolor",
      });
    }
    // 마커/형광펜(파스텔 형광펜 포함!) -> 전용 alcohol-marker + smooth-bristol
    for (const markerBrush of ["marker", "alcohol-marker", "highlighter", "pastel-highlighter", "마커", "형광펜"]) {
      expect(resolveStudioFoleySoundForBrush(markerBrush), markerBrush).toEqual({
        soundId: "alcohol-marker",
        paperTexture: "smooth-bristol",
      });
    }

    // 유화/아크릴/임파스토/나이프 -> oil-impasto
    for (const oilBrush of ["oil", "acrylic", "impasto", "bristle", "palette-knife"]) {
      expect(resolveStudioFoleySoundForBrush(oilBrush), oilBrush).toEqual({
        soundId: "oil-impasto",
        paperTexture: "linen-canvas",
      });
    }

    // 에어브러시/스프레이/미스트 -> airbrush
    for (const airBrush of ["airbrush", "hard-airbrush", "spray", "mist"]) {
      expect(resolveStudioFoleySoundForBrush(airBrush), airBrush).toEqual({
        soundId: "airbrush",
        paperTexture: "smooth-bristol",
      });
    }

    // 지우개 (drawMode 또는 brushId) -> eraser-scrub
    expect(resolveStudioFoleySoundForBrush("gpen", "eraser")).toEqual({
      soundId: "eraser-scrub",
      paperTexture: "manga-kent",
    });
    expect(resolveStudioFoleySoundForBrush("kneaded-eraser", "pen")).toEqual({
      soundId: "eraser-scrub",
      paperTexture: "manga-kent",
    });

    // 명시적 종이 질감 override 존중
    expect(resolveStudioFoleySoundForBrush("pencil", "pen", "rough-cotton")).toEqual({
      soundId: "graphite-pencil",
      paperTexture: "rough-cotton",
    });
  });

  it("속도·필압·기울기 연동 36ms/2.5px 스로틀링, 프리셋 전환(차분함/ASMR/무음), Web Audio 노드 누수 0건을 보장한다", () => {
    let clockMs = 1000;
    const mockAudio = createMockAudioContext("suspended");
    const controller = new StudioLiveStrokeFoleyController({
      nowMs: () => clockMs,
      audioContextFactory: () => mockAudio.ctx,
      engineFactory: (options) => createStudioFoleyAudioEngine(options),
    });

    const observedPresets: string[] = [];
    const unsubscribe = controller.subscribe((state) => observedPresets.push(state.preset));

    // 첫 제스처(onStrokeStart): 오토플레이 정책 resume 요청 + 착지 시도
    expect(controller.getState().preset).toBe("quiet-atelier");
    expect(controller.getState().muted).toBe(false);
    const startResult = controller.onStrokeStart({
      x: 100,
      y: 100,
      pressure: 0.6,
      tiltX: 20,
      tiltY: 10,
      timestampMs: clockMs,
      brushId: "crayon",
    });
    expect(mockAudio.resume).toHaveBeenCalled();
    expect(startResult?.soundId).toBe("charcoal-pastel");
    expect(startResult?.profile.paperTexture).toBe("rough-cotton");

    // 36ms 미만 간격은 스로틀링으로 무시
    clockMs = 1020;
    expect(
      controller.onStrokeMove({ x: 130, y: 100, pressure: 0.7, timestampMs: clockMs, brushId: "crayon" }),
    ).toBeNull();

    // 36ms 이상이지만 누적 이동 거리 < 2.5px -> 무시 (이전 누적 거리 테스트 위해 새 stroke 시작)
    controller.onStrokeEnd();
    clockMs = 1100;
    controller.onStrokeStart({ x: 50, y: 50, pressure: 0.5, timestampMs: clockMs, brushId: "colored-pencil" });
    clockMs = 1150;
    expect(
      controller.onStrokeMove({ x: 51, y: 51, pressure: 0.5, timestampMs: clockMs, brushId: "colored-pencil" }),
    ).toBeNull();

    // 36ms 이상 & 2.5px 이상 -> 연속 슥삭슥삭 재생!
    clockMs = 1200;
    const slowMove = controller.onStrokeMove({
      x: 62,
      y: 50,
      pressure: 0.4,
      tiltX: 0,
      tiltY: 0,
      timestampMs: clockMs,
      brushId: "colored-pencil",
    });
    expect(slowMove?.played).toBe(true);
    expect(slowMove?.soundId).toBe("graphite-pencil");
    expect(slowMove?.profile.paperTexture).toBe("cold-press-watercolor");

    // 고속 + 강한 필압 + 기울기 -> 주파수/게인 상승
    clockMs = 1245;
    const fastMove = controller.onStrokeMove({
      x: 180,
      y: 50,
      pressure: 0.92,
      tiltX: 45,
      tiltY: 15,
      timestampMs: clockMs,
      brushId: "gpen",
    });
    expect(fastMove?.played).toBe(true);
    expect(fastMove?.soundId).toBe("gpen-ink");
    expect(fastMove!.effectiveGain).toBeGreaterThan(0);

    // ASMR 전환 시 quiet-atelier보다 더 높은 실효 게인
    controller.setPreset("lively-asmr");
    clockMs = 1300;
    const asmrMove = controller.onStrokeMove({
      x: 240,
      y: 50,
      pressure: 0.92,
      tiltX: 0,
      tiltY: 0,
      timestampMs: clockMs,
      brushId: "gpen",
    });
    expect(asmrMove?.played).toBe(true);
    expect(asmrMove!.effectiveGain).toBeGreaterThan(fastMove!.effectiveGain);

    // silent-focus 전환 -> 즉시 무음, toggleMute로 이전 프리셋(lively-asmr) 복원
    controller.setPreset("silent-focus");
    expect(controller.getState().muted).toBe(true);
    clockMs = 1360;
    expect(
      controller.onStrokeMove({ x: 300, y: 50, pressure: 0.9, timestampMs: clockMs, brushId: "gpen" }),
    ).toBeNull();
    expect(controller.toggleMute().preset).toBe("lively-asmr");
    expect(observedPresets).toEqual(["lively-asmr", "silent-focus", "lively-asmr"]);

    // 모든 재생 종료 후 Web Audio 보이스 노드 정리 및 dispose 시 close 호출(노드 누수 0건)
    mockAudio.flushEnded();
    unsubscribe();
    controller.dispose();
    expect(mockAudio.close).toHaveBeenCalledTimes(1);
    const leakedVoiceNodes = mockAudio.nodes.filter((node) => node.connected && !node.disconnected);
    expect(leakedVoiceNodes).toHaveLength(0);
  });

  it("한 획의 25회 연속 이동은 같은 루핑 음원을 재사용하고 source.stop() 0회·노드 재생성 0회·endStroke 감쇠만 수행한다", () => {
    const audio = createMockAudioContext();
    let elapsed = 0;
    Object.defineProperty(audio.ctx, "currentTime", { get: () => elapsed / 1000 });
    const controller = new StudioLiveStrokeFoleyController({
      audioContextFactory: () => audio.ctx, engineFactory: createStudioFoleyAudioEngine, nowMs: () => elapsed,
    });
    const brush = { brushId: "pencil", pressure: 0.6, y: 0 };
    controller.onStrokeStart({ ...brush, x: 0 });
    elapsed = 40;
    const slow = controller.onStrokeMove({ ...brush, x: 3 });
    const sourceFactory = vi.mocked(audio.ctx.createBufferSource);
    const filterFactory = vi.mocked(audio.ctx.createBiquadFilter);
    const gainFactory = vi.mocked(audio.ctx.createGain);
    const result = sourceFactory.mock.results[1];
    if (result?.type !== "return") throw new Error("연속 마찰 음원이 생성되어야 합니다.");
    const drag = result.value;
    expect(drag.loop).toBe(true);
    const filtersAfterFirstDrag = filterFactory.mock.calls.length;
    const gainsAfterFirstDrag = gainFactory.mock.calls.length;

    elapsed = 80;
    const fast = controller.onStrokeMove({ ...brush, x: 88 });
    expect(fast?.effectiveGain).toBeGreaterThan(slow?.effectiveGain ?? Infinity);
    for (let i = 0; i < 24; i += 1) {
      elapsed += 40;
      const moveRes = controller.onStrokeMove({ ...brush, x: 88 + (i + 1) * 14 });
      expect(moveRes?.played).toBe(true);
    }
    expect(sourceFactory).toHaveBeenCalledTimes(2);
    expect(filterFactory).toHaveBeenCalledTimes(filtersAfterFirstDrag);
    expect(gainFactory).toHaveBeenCalledTimes(gainsAfterFirstDrag);
    expect(audio.ctx.createBuffer).toHaveBeenCalledOnce();
    expect(drag.stop).not.toHaveBeenCalled();

    // 펜 떼기 및 두 번째 획 재시작에서도 루핑 음원을 정지/재생성하지 않는다.
    elapsed += 40;
    controller.onStrokeEnd();
    expect(drag.stop).not.toHaveBeenCalled();
    elapsed += 40;
    controller.onStrokeStart({ ...brush, x: 10 });
    elapsed += 40;
    controller.onStrokeMove({ ...brush, x: 60 });
    expect(sourceFactory).toHaveBeenCalledTimes(3); // 2번째 획 contact 1회만 추가, 마찰 보이스는 재사용
    expect(filterFactory).toHaveBeenCalledTimes(filtersAfterFirstDrag + 2); // 2번째 획 contact 필터만 추가
    expect(drag.stop).not.toHaveBeenCalled();

    controller.dispose();
    expect(drag.stop).toHaveBeenCalledOnce();
    expect(audio.nodes.filter(node => node.connected && !node.disconnected)).toHaveLength(0);
  });

  it("유휴 타이머(5초) 후 ctx.suspend()를 호출해 ConvolverNode CPU를 0%로 낮추고 다음 획 시작에서 재개한다", async () => {
    vi.useFakeTimers();
    const audio = createMockAudioContext("running");
    let clockMs = 1000;
    const controller = new StudioLiveStrokeFoleyController({
      nowMs: () => clockMs,
      audioContextFactory: () => audio.ctx,
      engineFactory: (opts) => createStudioFoleyAudioEngine({ ...opts, idleSuspendDelayMs: STUDIO_FOLEY_IDLE_SUSPEND_MS }),
    });
    controller.onStrokeStart({ x: 10, y: 10, pressure: 0.6, timestampMs: clockMs, brushId: "gpen" });
    clockMs += 40;
    controller.onStrokeMove({ x: 50, y: 12, pressure: 0.6, timestampMs: clockMs, brushId: "gpen" });
    const dragSource = vi.mocked(audio.ctx.createBufferSource).mock.results[1]?.value;
    controller.onStrokeEnd();

    vi.advanceTimersByTime(STUDIO_FOLEY_IDLE_SUSPEND_MS - 1);
    expect(audio.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(audio.suspend).toHaveBeenCalledOnce();
    expect(audio.ctx.state).toBe("suspended");

    clockMs += 5100;
    const beforeContact = vi.mocked(audio.ctx.createBufferSource).mock.calls.length;
    controller.onStrokeStart({ x: 20, y: 20, pressure: 0.7, timestampMs: clockMs, brushId: "gpen" });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(audio.resume).toHaveBeenCalledOnce();
    expect(audio.ctx.state).toBe("running");
    expect(vi.mocked(audio.ctx.createBufferSource).mock.calls.length).toBeGreaterThan(beforeContact);
    clockMs += 40;
    const resumedMove = controller.onStrokeMove({ x: 80, y: 20, pressure: 0.7, timestampMs: clockMs, brushId: "gpen" });
    expect(resumedMove?.played).toBe(true);
    expect(dragSource.stop).not.toHaveBeenCalled();
    controller.dispose();
  });

  it("유휴 절전 후 단발 UI 효과음을 재생하고 다시 절전한다", async () => {
    vi.useFakeTimers();
    const audio = createMockAudioContext("running");
    const engine = createStudioFoleyAudioEngine({ initialPreset: "lively-asmr", audioContextFactory: () => audio.ctx });
    expect(await engine.unlock()).toBe(true);
    await vi.advanceTimersByTimeAsync(STUDIO_FOLEY_IDLE_SUSPEND_MS);
    expect(audio.ctx.state).toBe("suspended");
    const before = vi.mocked(audio.ctx.createBufferSource).mock.calls.length;
    engine.triggerUiMicroFoley("undo");
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(audio.ctx.state).toBe("running");
    expect(vi.mocked(audio.ctx.createBufferSource).mock.calls.length).toBeGreaterThan(before);
    await vi.advanceTimersByTimeAsync(STUDIO_FOLEY_IDLE_SUSPEND_MS);
    expect(audio.ctx.state).toBe("suspended");
    expect(audio.suspend).toHaveBeenCalledTimes(2);
    engine.dispose();
  });

  it("늦은 유휴 복귀에서 끝난 획과 음소거된 요청을 다시 재생하지 않는다", async () => {
    vi.useFakeTimers();
    const base = createMockAudioContext("running");
    let state: AudioContextState = "running";
    const gate = Promise.withResolvers<void>();
    const ctx = Object.assign({}, base.ctx, {
      suspend: vi.fn(async () => { state = "suspended"; }),
      resume: vi.fn(async () => { await gate.promise; state = "running"; }),
    });
    Object.defineProperty(ctx, "state", { get: () => state, configurable: true });
    const engine = createStudioFoleyAudioEngine({
      initialPreset: "lively-asmr", audioContextFactory: () => ctx as unknown as AudioContext,
    });
    expect(await engine.unlock()).toBe(true);
    await vi.advanceTimersByTimeAsync(STUDIO_FOLEY_IDLE_SUSPEND_MS);
    const before = vi.mocked(base.ctx.createBufferSource).mock.calls.length;
    engine.triggerSound("gpen-ink", { phase: "contact" });
    engine.endStroke();
    engine.triggerUiMicroFoley("undo");
    engine.setMuted(true);
    gate.resolve();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(state).toBe("running");
    expect(vi.mocked(base.ctx.createBufferSource).mock.calls.length).toBe(before);
    engine.dispose();
  });

  it("silent-focus + nib VFX off 시 즉시 단락되고, 브러시 정규식 매핑은 획당 1회·세션 캐시로 재사용되며, 9매체×5기판 모두 toFixed 없이 유한 파라미터를 만든다", () => {
    // 1) 무음 + VFX off 단락 검증
    setLiveFoleyPreset("silent-focus");
    setLiveNibVfxMode("off");
    expect(isLiveFoleyOrNibVfxActive()).toBe(false);
    setLiveNibVfxMode("subtle");
    expect(isLiveFoleyOrNibVfxActive()).toBe(true);
    setLiveNibVfxMode("off");

    const regexSpy = vi.spyOn(RegExp.prototype, "test");
    const silentCtrl = new StudioLiveStrokeFoleyController({ initialPreset: "silent-focus" });
    silentCtrl.onStrokeStart({ x: 0, y: 0, brushId: "gpen", drawMode: "pen", timestampMs: 10 });
    regexSpy.mockClear();
    for (let i = 1; i <= 20; i += 1) {
      expect(silentCtrl.onStrokeMove({ x: i * 10, y: 0, brushId: "gpen", drawMode: "pen", timestampMs: 10 + i * 40 })).toBeNull();
    }
    expect(regexSpy).not.toHaveBeenCalled();
    silentCtrl.dispose();

    // 2) 활성 상태에서도 onStrokeMove 20회 및 동일 브러시 2번째 획에서 정규식·toLowerCase 재실행 0회
    const lowerSpy = vi.spyOn(String.prototype, "toLowerCase");
    const activeCtrl = new StudioLiveStrokeFoleyController({
      initialPreset: "quiet-atelier", audioContextFactory: () => null, prefersReducedMotion: false,
    });
    regexSpy.mockClear();
    lowerSpy.mockClear();
    activeCtrl.onStrokeStart({ x: 0, y: 0, brushId: "csp-calligraphy-fude", drawMode: "pen", timestampMs: 100 });
    const startRegexCalls = regexSpy.mock.calls.length;
    expect(startRegexCalls).toBeGreaterThan(0);
    regexSpy.mockClear();
    lowerSpy.mockClear();
    for (let i = 1; i <= 20; i += 1) {
      activeCtrl.onStrokeMove({ x: i * 12, y: 4, brushId: "csp-calligraphy-fude", drawMode: "pen", timestampMs: 100 + i * 40 });
    }
    expect(regexSpy).not.toHaveBeenCalled();
    expect(lowerSpy).not.toHaveBeenCalled();
    activeCtrl.onStrokeEnd();
    activeCtrl.onStrokeStart({ x: 0, y: 0, brushId: "csp-calligraphy-fude", drawMode: "pen", timestampMs: 1200 });
    expect(regexSpy).not.toHaveBeenCalled();
    expect(lowerSpy).not.toHaveBeenCalled();
    activeCtrl.dispose();
    regexSpy.mockRestore();
    lowerSpy.mockRestore();

    // 3) 9개 드로잉 매체 × 5종 기판 모두 toFixed 문자열 할당 없이 유한 유효 파라미터 반환
    const toFixedSpy = vi.spyOn(Number.prototype, "toFixed");
    const mediaIds = STUDIO_FOLEY_SOUND_IDS.slice(0, 9);
    expect(mediaIds).toHaveLength(9);
    for (const mediaId of mediaIds) {
      for (const substrate of STUDIO_WRITING_SUBSTRATE_IDS) {
        const profile = computeFoleySynthesisProfile(mediaId, { phase: "drag", speed01: 0.62, pressure01: 0.71, tilt01: 0.33, surfaceSubstrate: substrate });
        const shift = computeTiltTimbreShift(0.33, 18, substrate);
        for (const val of [
          profile.baseFrequencyHz, profile.endFrequencyHz, profile.filterQ, profile.durationSec,
          profile.peakGain, profile.bodyGainRatio, profile.stickSlipRateHz, profile.stickSlipDepth01,
          profile.attackRatio, profile.releaseRatio,
          shift.combinedTilt01, shift.frequencyScale, shift.qScale, shift.bodyGainScale, shift.tineResonanceHz, shift.tineResonanceGainDb,
        ]) {
          expect(Number.isFinite(val)).toBe(true);
        }
        expect(profile.baseFrequencyHz).toBeGreaterThanOrEqual(80);
        expect(profile.peakGain).toBeGreaterThan(0);
        expect(profile.peakGain).toBeLessThanOrEqual(1);
      }
    }
    expect(toFixedSpy).not.toHaveBeenCalled();
    toFixedSpy.mockRestore();
  });

  it("비동기 ctx.suspend() 경합 복구, 단독 unlock 유휴 절전, result.profile 비에일리어싱, 텍스처:필터 풀 분리, 브러시 캐시 LRU·기판 유지를 검증한다", async () => {
    vi.useFakeTimers();
    let state: AudioContextState = "running";
    const suspendDeferred = Promise.withResolvers<void>();
    const suspend = vi.fn(async () => {
      await suspendDeferred.promise;
      state = "suspended";
    });
    const resume = vi.fn(async () => {
      state = "running";
    });
    const base = createMockAudioContext("running");
    const mockCtx = Object.assign({}, base.ctx, { suspend, resume });
    Object.defineProperty(mockCtx, "state", { get: () => state, configurable: true });
    const typedMockCtx = mockCtx as unknown as AudioContext;

    let clockMs = 1000;
    const engine = createStudioFoleyAudioEngine({
      initialPreset: "lively-asmr",
      audioContextFactory: () => typedMockCtx,
      minTriggerIntervalMs: 0,
      idleSuspendDelayMs: STUDIO_FOLEY_IDLE_SUSPEND_MS,
      nowMs: () => clockMs,
    });

    // 1) 단독 unlock() 후 5초 유휴 시 자동 suspend() 예약 (MINOR #4)
    expect(await engine.unlock()).toBe(true);
    vi.advanceTimersByTime(STUDIO_FOLEY_IDLE_SUSPEND_MS);
    expect(suspend).toHaveBeenCalledOnce();

    // 2) suspend() Promise 진행 중 startAmbience()가 호출되면 resume() 요청 및 suspend 완료 뒤에도 running 복구 (MAJOR #1)
    expect(engine.startAmbience()).toBe(true);
    expect(resume).toHaveBeenCalledTimes(1);
    suspendDeferred.resolve();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(state).toBe("running");
    expect(resume.mock.calls.length).toBeGreaterThanOrEqual(2);
    engine.stopAmbience();

    // 3) triggerSound() 반환 result.profile은 스냅샷이므로 이후 호출이 이전 결과를 변이시키지 않는다 (MAJOR #2)
    clockMs += 50;
    const r1 = engine.triggerSound("graphite-pencil", { phase: "drag", speed01: 0.3, pressure01: 0.4, paperTexture: "manga-kent" });
    const r1Copy = { ...r1.profile };
    clockMs += 50;
    const r2 = engine.triggerSound("gpen-ink", { phase: "drag", speed01: 0.9, pressure01: 0.95, paperTexture: "rough-cotton" });
    expect(r1.profile).toEqual(r1Copy);
    expect(r1.profile.soundId).toBe("graphite-pencil");
    expect(r2.profile.soundId).toBe("gpen-ink");

    // 4) frictionPool 키 `${texture}:${filterType}`: velvet의 lowpass/bandpass/highpass가 서로 별도 보이스로 풀링·재사용된다
    const sourceFactory = vi.mocked(base.ctx.createBufferSource);
    const sourcesBeforeVelvet = sourceFactory.mock.calls.length;
    clockMs += 50;
    engine.triggerSound("watercolor-sable", { phase: "drag", speed01: 0.5, pressure01: 0.6 });
    clockMs += 50;
    engine.triggerSound("alcohol-marker", { phase: "drag", speed01: 0.5, pressure01: 0.6 });
    clockMs += 50;
    engine.triggerSound("airbrush", { phase: "drag", speed01: 0.5, pressure01: 0.6 });
    expect(sourceFactory.mock.calls.length - sourcesBeforeVelvet).toBe(3);
    clockMs += 50;
    engine.triggerSound("watercolor-sable", { phase: "drag", speed01: 0.6, pressure01: 0.7 });
    expect(sourceFactory.mock.calls.length - sourcesBeforeVelvet).toBe(3);
    engine.dispose();

    // 5) 브러시 캐시 `\0` 구분자·가장 오래된 1건만 제거·획 중간 브러시 변경 시 기존 기판 종이결 보존
    const ctrl = new StudioLiveStrokeFoleyController({ initialPreset: "quiet-atelier", audioContextFactory: () => null, prefersReducedMotion: false });
    ctrl.onStrokeStart({ x: 0, y: 0, brushId: "a|b", drawMode: "pen", timestampMs: 10 });
    expect(ctrl.getState().activeSoundId).toBe("gpen-ink");
    ctrl.onStrokeStart({ x: 0, y: 0, brushId: "a", drawMode: "eraser", timestampMs: 20 });
    expect(ctrl.getState().activeSoundId).toBe("eraser-scrub");
    // 64개 초과 채우기 -> 가장 오래된 항목 1건만 제거(clear()라면 직전 항목까지 모두 지워져 정규식 재실행됨)
    for (let i = 0; i < 65; i += 1) {
      ctrl.onStrokeStart({ x: 0, y: 0, brushId: `pencil-${i}`, drawMode: "pen", timestampMs: 100 + i });
    }
    const regexSpy = vi.spyOn(RegExp.prototype, "test");
    ctrl.onStrokeStart({ x: 0, y: 0, brushId: "pencil-63", drawMode: "pen", timestampMs: 300 });
    expect(regexSpy).not.toHaveBeenCalled();
    regexSpy.mockRestore();

    // 획 중간 브러시 변경(surfaceSubstrate/paperTexture 미지정) 시 arches-300g -> rough-cotton 보존
    ctrl.onStrokeStart({ x: 10, y: 10, brushId: "colored-pencil", surfaceSubstrate: "arches-300g", timestampMs: 400 });
    expect(ctrl.getState().activePaperTexture).toBe("rough-cotton");
    ctrl.onStrokeMove({ x: 80, y: 12, brushId: "gpen", timestampMs: 460 });
    expect(ctrl.getState().activeSoundId).toBe("gpen-ink");
    expect(ctrl.getState().activePaperTexture).toBe("rough-cotton");
    ctrl.dispose();
  });

  it("엔진을 기다리는 동안 이미 끝난 획의 접촉음을 뒤늦게 재생하지 않는다", async () => {
    const pending = Promise.withResolvers<{ createStudioFoleyAudioEngine: typeof createStudioFoleyAudioEngine }>();
    const audio = createMockAudioContext();
    const controller = new StudioLiveStrokeFoleyController({
      moduleLoader: () => pending.promise, audioContextFactory: () => audio.ctx,
    });
    controller.onStrokeStart({ x: 0, y: 0, brushId: "gpen" });
    controller.onStrokeEnd();
    pending.resolve({ createStudioFoleyAudioEngine });
    await new Promise<void>(resolveLoad => setTimeout(resolveLoad, 0));
    expect(audio.ctx.createBufferSource).not.toHaveBeenCalled();
    expect(controller.onStrokeStart({ x: 0, y: 0, brushId: "pencil" })?.played).toBe(true);
    expect(audio.ctx.createBufferSource).toHaveBeenCalledOnce();
    controller.dispose();
  });

  it("동적 import 지연 로딩 경로 및 무오디오(jsdom/headless) 환경에서 예외 없이 graceful no-op으로 동작한다", async () => {
    const loaderSpy = vi.fn(async () => ({ createStudioFoleyAudioEngine }));
    const headlessController = new StudioLiveStrokeFoleyController({
      audioContextFactory: () => null,
      moduleLoader: loaderSpy,
    });

    expect(() =>
      headlessController.onStrokeStart({ x: 0, y: 0, pressure: 0.5, timestampMs: 10, brushId: "pencil" }),
    ).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(loaderSpy).toHaveBeenCalledTimes(1);

    const moveRes = headlessController.onStrokeMove({
      x: 40,
      y: 20,
      pressure: 0.6,
      timestampMs: 80,
      brushId: "pencil",
    });
    expect(moveRes?.played).toBe(false);
    expect(moveRes?.reason).toBe("no-audio-context");
    headlessController.onStrokeEnd();
    headlessController.dispose();
  });

  it("필압 커브 3프리셋(soft 0.68 / standard 1.0 / firm 1.48)의 단조성·경계값·싱글턴 구독과 coalesced pointer 추출을 검증한다", () => {
    expect(STUDIO_PRESSURE_CURVE_GAMMA).toEqual({ soft: 0.68, standard: 1.0, firm: 1.48 });

    // 경계값 & 단조 증가 & soft > standard > firm 부등식
    for (const preset of ["soft", "standard", "firm"] as const) {
      expect(applyStudioPressureCurve(0, preset)).toBe(0);
      expect(applyStudioPressureCurve(1, preset)).toBe(1);
      expect(applyStudioPressureCurve(-0.5, preset)).toBe(0);
      expect(applyStudioPressureCurve(1.8, preset)).toBe(1);
      expect(applyStudioPressureCurve(Number.NaN, preset)).toBe(0);

      let prev = -1;
      for (const sample of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
        const next = applyStudioPressureCurve(sample, preset);
        expect(next).toBeGreaterThan(prev);
        prev = next;
      }
    }

    const pMid = 0.5;
    expect(applyStudioPressureCurve(pMid, "soft")).toBeCloseTo(0.5 ** 0.68, 5);
    expect(applyStudioPressureCurve(pMid, "standard")).toBeCloseTo(0.5, 5);
    expect(applyStudioPressureCurve(pMid, "firm")).toBeCloseTo(0.5 ** 1.48, 5);
    expect(applyStudioPressureCurve(pMid, "soft")).toBeGreaterThan(applyStudioPressureCurve(pMid, "standard"));
    expect(applyStudioPressureCurve(pMid, "standard")).toBeGreaterThan(applyStudioPressureCurve(pMid, "firm"));

    // 싱글턴 상태 순환 및 구독
    const seen: string[] = [];
    const unsub = subscribeStudioPressureCurve((preset) => seen.push(preset));
    expect(getStudioPressureCurvePreset()).toBe("standard");
    expect(getStudioPressureCurveGamma()).toBe(1.0);
    expect(cycleStudioPressureCurvePreset()).toBe("soft");
    expect(getStudioPressureCurveGamma()).toBe(0.68);
    expect(cycleStudioPressureCurvePreset()).toBe("firm");
    expect(getStudioPressureCurveGamma()).toBe(1.48);
    expect(cycleStudioPressureCurvePreset()).toBe("standard");
    expect(seen).toEqual(["soft", "firm", "standard"]);
    unsub();

    // 싱글턴 Foley 제어 및 구독
    const singletonFoleyLog: string[] = [];
    const unsubFoley = subscribeLiveFoleyState((st) => singletonFoleyLog.push(st.preset));
    expect(getLiveFoleyState().preset).toBe("quiet-atelier");
    expect(cycleLiveFoleyPreset().preset).toBe("lively-asmr");
    expect(cycleLiveFoleyPreset().preset).toBe("silent-focus");
    expect(toggleLiveFoleyMute().preset).toBe("lively-asmr");
    expect(singletonFoleyLog).toEqual(["lively-asmr", "silent-focus", "lively-asmr"]);
    unsubFoley();

    // Coalesced Pointer 샘플 추출 (지원 / 미지원 / 예외 / null)
    const coalescedSamples = extractCoalescedPointerSamples({
      clientX: 30,
      clientY: 40,
      pressure: 0.7,
      tiltX: 12,
      tiltY: -8,
      timeStamp: 120,
      pointerType: "pen",
      getCoalescedEvents: () =>
        [
          { clientX: 10, clientY: 20, pressure: 0.4, tiltX: 10, tiltY: -5, timeStamp: 100, pointerType: "pen" },
          { clientX: 20, clientY: 30, pressure: 0.55, tiltX: 11, tiltY: -6, timeStamp: 110, pointerType: "pen" },
          { clientX: 30, clientY: 40, pressure: 0.7, tiltX: 12, tiltY: -8, timeStamp: 120, pointerType: "pen" },
        ] as unknown as PointerEvent[],
    });
    expect(coalescedSamples).toHaveLength(3);
    expect(coalescedSamples[1]).toEqual({
      clientX: 20,
      clientY: 30,
      pressure: 0.55,
      tiltX: 11,
      tiltY: -6,
      timeStamp: 110,
      pointerType: "pen",
    });

    const fallbackSamples = extractCoalescedPointerSamples({
      clientX: 55,
      clientY: 66,
      pressure: 0.5,
      timeStamp: 200,
      pointerType: "mouse",
      getCoalescedEvents: () => {
        throw new Error("unsupported");
      },
    });
    expect(fallbackSamples).toHaveLength(1);
    expect(fallbackSamples[0]?.clientX).toBe(55);
    expect(extractCoalescedPointerSamples(null)).toEqual([]);
  });

  it("StudioDrawingQuickErgonomicsBar에서 중복 필압 칩 단일화·필기음(차분함→ASMR→무음)·단독 StudioLiveFoleyFeelControls 호환·KO/EN·KV 금지 계약을 충족한다", () => {
    const session = createErgonomicsSession();
    const { rerender, unmount } = render(createElement(StudioDrawingQuickErgonomicsBar, { session }));

    // 상단 퀵 바에는 중복 필압 칩이 없으며 단일 필압 버튼 하나만 존재한다.
    const quickBarPressureButtons = document.querySelectorAll<HTMLButtonElement>("[data-studio-pressure-curve]");
    expect(quickBarPressureButtons).toHaveLength(1);
    const unifiedPressureBtn = quickBarPressureButtons[0]!;
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-preset")).toBe("standard");
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-curve")).toBe("standard");
    expect(getStudioPressureCurvePreset()).toBe("standard");

    // 단일 필압 버튼은 획과 소리가 함께 읽는 필압 값을 그대로 바꾼다.
    fireEvent.click(unifiedPressureBtn);
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-preset")).toBe("soft");
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-curve")).toBe("soft");
    expect(getStudioPressureCurvePreset()).toBe("soft");

    fireEvent.click(unifiedPressureBtn);
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-preset")).toBe("firm");
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-curve")).toBe("firm");
    expect(getStudioPressureCurvePreset()).toBe("firm");

    fireEvent.click(unifiedPressureBtn);
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-preset")).toBe("standard");
    expect(unifiedPressureBtn.getAttribute("data-studio-pressure-curve")).toBe("standard");
    expect(getStudioPressureCurvePreset()).toBe("standard");

    // 필기음 버튼 사이클(옵션 팝오버 내부): 차분함 -> ASMR -> 무음 -> 차분함
    const auxToggle = document.querySelector<HTMLButtonElement>('[data-studio-aux-tools-toggle="true"]')!;
    expect(auxToggle).toBeTruthy();
    fireEvent.click(auxToggle);
    const foleyBtn = document.querySelector<HTMLButtonElement>("[data-studio-foley-preset]")!;
    expect(foleyBtn).toBeTruthy();
    expect(foleyBtn.getAttribute("data-studio-foley-preset")).toBe("quiet-atelier");
    expect(foleyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(foleyBtn.textContent).toContain("차분함");

    fireEvent.click(foleyBtn);
    expect(foleyBtn.getAttribute("data-studio-foley-preset")).toBe("lively-asmr");
    expect(foleyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(foleyBtn.textContent).toContain("ASMR");

    fireEvent.click(foleyBtn);
    expect(foleyBtn.getAttribute("data-studio-foley-preset")).toBe("silent-focus");
    expect(foleyBtn.getAttribute("aria-pressed")).toBe("false");
    expect(foleyBtn.textContent).toContain("무음");

    fireEvent.click(foleyBtn);
    expect(foleyBtn.getAttribute("data-studio-foley-preset")).toBe("quiet-atelier");
    expect(foleyBtn.getAttribute("aria-pressed")).toBe("true");

    // 영문 로케일 검증 (퀵 바)
    useI18n.setState({ lang: "en" });
    rerender(createElement(StudioDrawingQuickErgonomicsBar, { session }));
    expect(foleyBtn.textContent).toContain("Quiet");
    expect(screen.getByRole("toolbar", { name: /Drawing options/ })).toBeTruthy();
    unmount();

    // 단독 StudioLiveFoleyFeelControls 기본(hidePressureChip=false) 100% 호환: 표준 -> 가볍게 -> 강하게 -> 표준
    useI18n.setState({ lang: "ko" });
    const standalone = render(
      createElement(StudioLiveFoleyFeelControls, { blocked: false, blockedReasonId: "test-blocked" }),
    );
    const pressureBtn = document.querySelector<HTMLButtonElement>("[data-studio-pressure-curve]")!;
    expect(pressureBtn).toBeTruthy();
    expect(pressureBtn.getAttribute("data-studio-pressure-curve")).toBe("standard");
    expect(pressureBtn.getAttribute("aria-pressed")).toBe("false");
    expect(pressureBtn.textContent).toContain("표준");

    fireEvent.click(pressureBtn);
    expect(pressureBtn.getAttribute("data-studio-pressure-curve")).toBe("soft");
    expect(pressureBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pressureBtn.textContent).toContain("가볍게");
    expect(getStudioPressureCurvePreset()).toBe("soft");

    fireEvent.click(pressureBtn);
    expect(pressureBtn.getAttribute("data-studio-pressure-curve")).toBe("firm");
    expect(pressureBtn.getAttribute("aria-pressed")).toBe("true");
    expect(pressureBtn.textContent).toContain("강하게");
    expect(getStudioPressureCurvePreset()).toBe("firm");

    useI18n.setState({ lang: "en" });
    standalone.rerender(
      createElement(StudioLiveFoleyFeelControls, { blocked: false, blockedReasonId: "test-blocked" }),
    );
    expect(pressureBtn.textContent).toContain("Firm");

    fireEvent.click(pressureBtn);
    expect(pressureBtn.getAttribute("data-studio-pressure-curve")).toBe("standard");
    expect(pressureBtn.textContent).toContain("Standard");

    // hidePressureChip=true 전달 시 중복 필압 칩은 렌더하지 않고 필기음·필기감 FX만 유지
    standalone.rerender(
      createElement(StudioLiveFoleyFeelControls, {
        blocked: false,
        blockedReasonId: "test-blocked",
        hidePressureChip: true,
      }),
    );
    expect(document.querySelector("[data-studio-pressure-curve]")).toBeNull();
    expect(document.querySelector("[data-studio-foley-preset]")).toBeTruthy();
    expect(document.querySelector("[data-studio-nib-vfx-mode]")).toBeTruthy();

    // 정적 위생 검증: localStorage/sessionStorage 0건, transition-all 0건, 원시 hex 0건
    const root = process.cwd();
    const bridgeSrc = readFileSync(
      resolve(root, "apps/web/src/domains/creator/studio-cuttoon-editor/studio-live-stroke-foley-bridge.ts"),
      "utf8",
    );
    const controlsSrc = readFileSync(
      resolve(root, "apps/web/src/domains/creator/studio-cuttoon-editor/StudioLiveFoleyFeelControls.tsx"),
      "utf8",
    );
    expect(bridgeSrc.split("\n").length).toBeLessThanOrEqual(420);
    expect(bridgeSrc).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB)\b/u);
    expect(controlsSrc).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB)\b/u);
    expect(controlsSrc).not.toContain("transition-all");
    expect(controlsSrc.match(/#[0-9a-fA-F]{3,8}\b/gu)).toBeNull();

    // 포인터 핸들러 지연 연결 검증: 정적 import 없이 onStrokeStart/onStrokeMove/onStrokeEnd·필압 감마 배선 확인
    const downSrc = readFileSync(
      resolve(root, "apps/web/src/domains/creator/studio-cuttoon-editor/studio-cuttoon-stage-pointers-down-draw.ts"),
      "utf8",
    );
    const publishSrc = readFileSync(
      resolve(root, "apps/web/src/domains/creator/studio-cuttoon-editor/studio-cuttoon-stage-pointers-publish.ts"),
      "utf8",
    );
    const moveSrc = readFileSync(
      resolve(root, "apps/web/src/domains/creator/studio-cuttoon-editor/studio-cuttoon-stage-pointers-move-handler.ts"),
      "utf8",
    );
    const finishSrc = readFileSync(
      resolve(root, "apps/web/src/domains/creator/studio-cuttoon-editor/studio-cuttoon-stage-pointers-finish-handler.ts"),
      "utf8",
    );
    expect(downSrc).toContain("onStrokeStart");
    expect(downSrc).toContain("getStudioPressureCurveGamma");
    expect(downSrc).toContain('import("./studio-live-stroke-foley-bridge")');
    expect(publishSrc).toContain("onStrokeMove");
    expect(publishSrc).toContain("onStrokeEnd");
    expect(moveSrc).toContain("onStrokeMove");
    expect(finishSrc).toContain("onStrokeEnd");
  });

  it("신규 전용 매체(alcohol-marker/charcoal-pastel/sumi-ink-brush) 라이브 스트로크 합성 및 노드 정리를 보장한다", () => {
    let clockMs = 5000;
    const mockAudio = createMockAudioContext("running");
    const controller = new StudioLiveStrokeFoleyController({
      nowMs: () => clockMs,
      audioContextFactory: () => mockAudio.ctx,
      engineFactory: (options) => createStudioFoleyAudioEngine(options),
    });

    const cases = [
      { brushId: "alcohol-marker", expectedSound: "alcohol-marker", expectedPaper: "smooth-bristol" },
      { brushId: "csp-charcoal", expectedSound: "charcoal-pastel", expectedPaper: "rough-cotton" },
      { brushId: "csp-calligraphy-fude", expectedSound: "sumi-ink-brush", expectedPaper: "cold-press-watercolor" },
    ] as const;

    for (const item of cases) {
      clockMs += 60;
      const start = controller.onStrokeStart({ x: 10, y: 10, pressure: 0.65, timestampMs: clockMs, brushId: item.brushId });
      expect(start?.played).toBe(true);
      expect(start?.soundId).toBe(item.expectedSound);
      expect(start?.profile.paperTexture).toBe(item.expectedPaper);
      clockMs += 45;
      const move = controller.onStrokeMove({ x: 64, y: 22, pressure: 0.72, timestampMs: clockMs, brushId: item.brushId });
      expect(move?.played).toBe(true);
      expect(move?.soundId).toBe(item.expectedSound);
      controller.onStrokeEnd();
    }

    mockAudio.flushEnded();
    controller.dispose();
    const leaked = mockAudio.nodes.filter((node) => node.connected && !node.disconnected);
    expect(leaked).toHaveLength(0);
  });

  it("창 blur 및 탭 숨김(visibilitychange) 시 진행 중인 필기음을 즉시 정지하고, 방향 반전(지우개 왕복)·UI 마이크로 Foley를 전달한다", () => {
    let clockMs = 8000;
    const mockAudio = createMockAudioContext("running");
    const triggeredMoves: Array<{ reversal01?: number; stepDistancePx?: number; panNorm?: number }> = [];
    const triggeredUi: string[] = [];
    let endCalls = 0;

    const controller = new StudioLiveStrokeFoleyController({
      nowMs: () => clockMs,
      audioContextFactory: () => mockAudio.ctx,
      engineFactory: (options) => {
        const real = createStudioFoleyAudioEngine(options);
        return new Proxy(real, {
          get(target, prop, receiver) {
            if (prop === "triggerSound") {
              return (soundId: Parameters<typeof target.triggerSound>[0], params?: Parameters<typeof target.triggerSound>[1]) => {
                if (params?.phase === "drag") {
                  triggeredMoves.push({
                    reversal01: params.reversal01,
                    stepDistancePx: params.stepDistancePx,
                    panNorm: params.panNorm,
                  });
                }
                return target.triggerSound(soundId, params);
              };
            }
            if (prop === "endStroke") {
              return (opts?: Parameters<typeof target.endStroke>[0]) => {
                endCalls += 1;
                return target.endStroke(opts);
              };
            }
            if (prop === "triggerUiMicroFoley") {
              return (kind: Parameters<typeof target.triggerUiMicroFoley>[0], opts?: Parameters<typeof target.triggerUiMicroFoley>[1]) => {
                triggeredUi.push(kind);
                return target.triggerUiMicroFoley(kind, opts);
              };
            }
            return Reflect.get(target, prop, receiver);
          },
        });
      },
    });

    // 1) 지우개 왕복 스트로크: 우측 이동 후 급격한 좌측 반전 시 reversal01 > 0 + canvasWidthPx 스테레오 팬 전달
    controller.onStrokeStart({ x: 100, y: 100, pressure: 0.7, timestampMs: clockMs, drawMode: "eraser", canvasWidthPx: 800 });
    clockMs += 45;
    controller.onStrokeMove({ x: 160, y: 100, pressure: 0.72, timestampMs: clockMs, drawMode: "eraser", canvasWidthPx: 800 });
    clockMs += 45;
    controller.onStrokeMove({ x: 105, y: 100, pressure: 0.75, timestampMs: clockMs, drawMode: "eraser", canvasWidthPx: 800 });
    expect(triggeredMoves.length).toBe(2);
    expect(triggeredMoves[0]?.reversal01).toBe(0);
    expect(triggeredMoves[1]?.reversal01).toBeGreaterThan(0.8);
    expect(triggeredMoves[1]?.stepDistancePx).toBeGreaterThan(40);
    expect(triggeredMoves[1]?.panNorm).toBeLessThan(0);

    // 2) 창 blur 발생 시 진행 중인 스트로크가 즉시 종료된다
    const endBeforeBlur = endCalls;
    window.dispatchEvent(new Event("blur"));
    expect(endCalls).toBe(endBeforeBlur + 1);

    // 3) 새 스트로크 중 document.hidden=true visibilitychange 시에도 즉시 종료된다
    clockMs += 60;
    controller.onStrokeStart({ x: 700, y: 120, pressure: 0.6, timestampMs: clockMs, brushId: "graphite-pencil", canvasWidthPx: 800 });
    const endBeforeHidden = endCalls;
    const origHidden = Object.getOwnPropertyDescriptor(Document.prototype, "hidden");
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    try {
      document.dispatchEvent(new Event("visibilitychange"));
      expect(endCalls).toBe(endBeforeHidden + 1);
    } finally {
      if (origHidden) Object.defineProperty(Document.prototype, "hidden", origHidden);
      else delete (document as unknown as Record<string, unknown>).hidden;
    }

    // 4) 5종 스튜디오 촉각 UI 마이크로 Foley 호출 검증
    for (const kind of ["undo", "redo", "panel-cut", "stamp", "tool-switch"] as const) {
      clockMs += 40;
      const res = controller.triggerUiMicroFoley(kind);
      expect(res?.played).toBe(true);
    }
    expect(triggeredUi).toEqual(["undo", "redo", "panel-cut", "stamp", "tool-switch"]);

    // 5) 전역 로드 헬퍼는 예외 없이 안전하게 동작한다
    expect(() => triggerStudioUiMicroFoleyIfLoaded("undo")).not.toThrow();

    mockAudio.flushEnded();
    controller.dispose();
    const endAfterDispose = endCalls;
    window.dispatchEvent(new Event("blur"));
    expect(endCalls).toBe(endAfterDispose);
  });
});
