/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  STUDIO_LIVE_MAX_STEREO_PAN, STUDIO_WRITING_SUBSTRATE_IDS, StudioLiveFrictionVoice,
  buildHannTransientCurve, computeTiltTimbreShift, getWritingSubstrateAcousticProfile,
  normalizeCanvasStereoPan, triggerDeskContactThump, triggerNibLiftClick,
} from "../audio/foley-friction-profiles/studio-live-friction-voice";
import { computeFoleySynthesisProfile, createStudioFoleyAudioEngine } from "../audio/foley-friction-profiles/studio-procedural-foley-audio";
import { StudioLiveStrokeFoleyController, computeCanvasStereoPan, computeWave60MicroHapticPulseMs } from "../studio-cuttoon-editor/studio-live-stroke-foley-bridge";
import {
  DEFAULT_ORIENTATION_HYSTERESIS_DEG, OMNI_LLM_PROVIDER_CATALOG, PASEO_ACOUSTIC_SCHEMA_VERSION,
  REMOTION_TARGET_VERSION, SHORTS_PV_HEIGHT_PX, SHORTS_PV_WIDTH_PX, SPATIAL_LIGHT_PACKET_BYTES,
  TOONMESH_DEFAULT_SHARD_FRAMES, arrangeKoreanWebtoonSfxTimeline, buildToonMeshRenderShardManifest,
  compilePaseoAcousticProfile, compileVariableSpeedTimelapseComposition, compileVerticalShortsPvComposition,
  computeGravityPigmentFlow, computeGyroDepthParallaxLayers, computeVirtualLightDirection,
  createOmniLlmStudioOrchestrator, createOrientationAdaptiveCanvasState, decodeSpatialLightPacket16B,
  encodeSpatialLightPacket16B, eulerDegToUnitQuaternion, listPaseoStandardSubstratePresets,
  parseKoreanOnomatopoeiaToken, parsePaseoAcousticProfileJson, runTactileMotionAndOmniAiSelfCheck,
  selectOmniLlmRoute, serializePaseoAcousticProfileJson, stepOrientationAdaptiveCanvas, type OmniLlmLiveAdapter,
} from "./index";

interface TrackedAudioNode { connected: boolean; disconnected: boolean; endedCb: (() => void) | null; }

function createFullFoleyMockAudioContext(opts: { readonly withStereoPanner?: boolean } = {}) {
  const withStereoPanner = opts.withStereoPanner ?? true;
  const nodes: TrackedAudioNode[] = [];
  const panValues: number[] = [];
  const oscRecords: { type: string; freqStart: number[]; stopTimes: number[] }[] = [];
  const filterRecords: { type: string; freqValues: number[]; gainValues: number[] }[] = [];
  const gainCurves: Float32Array[] = [];
  let currentTime = 0;

  const makeParam = (sink?: number[], curveSink?: Float32Array[]) => ({
    value: 0,
    setValueAtTime: vi.fn((v: number) => { sink?.push(v); }),
    setTargetAtTime: vi.fn((v: number) => { sink?.push(v); }),
    linearRampToValueAtTime: vi.fn((v: number) => { sink?.push(v); }),
    exponentialRampToValueAtTime: vi.fn((v: number) => { sink?.push(v); }),
    cancelAndHoldAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setValueCurveAtTime: vi.fn((curve: Float32Array) => { curveSink?.push(curve); }),
  });

  const makeNode = (extra: Record<string, unknown> = {}) => {
    const rec: TrackedAudioNode = { connected: false, disconnected: false, endedCb: null };
    nodes.push(rec);
    const node: Record<string, unknown> = { connect: vi.fn(() => { rec.connected = true; }), disconnect: vi.fn(() => { rec.disconnected = true; }), ...extra };
    Object.defineProperty(node, "onended", { get: () => rec.endedCb, set: (fn: (() => void) | null) => { rec.endedCb = fn; }, enumerable: true, configurable: true });
    return node;
  };

  const ctxObj: Record<string, unknown> = {
    state: "running" as AudioContextState, get currentTime() { return currentTime; }, sampleRate: 44100, destination: makeNode(),
    resume: vi.fn(async () => undefined), close: vi.fn(async () => undefined),
    createGain: vi.fn(() => makeNode({ gain: makeParam(undefined, gainCurves) })),
    createBiquadFilter: vi.fn(() => {
      const rec = { type: "bandpass", freqValues: [] as number[], gainValues: [] as number[] };
      filterRecords.push(rec);
      const node = makeNode({ frequency: makeParam(rec.freqValues), Q: makeParam(), gain: makeParam(rec.gainValues) });
      Object.defineProperty(node, "type", { get: () => rec.type, set: (next: string) => { rec.type = next; }, enumerable: true, configurable: true });
      return node;
    }),
    createBuffer: vi.fn((_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) })),
    createBufferSource: vi.fn(() => makeNode({ buffer: null, loop: false, playbackRate: makeParam(), start: vi.fn(), stop: vi.fn() })),
    createOscillator: vi.fn(() => {
      const rec = { type: "sine", freqStart: [] as number[], stopTimes: [] as number[] };
      oscRecords.push(rec);
      const node = makeNode({ frequency: makeParam(rec.freqStart), start: vi.fn(), stop: vi.fn((when?: number) => { rec.stopTimes.push(when ?? 0); }) });
      Object.defineProperty(node, "type", { get: () => rec.type, set: (next: string) => { rec.type = next; }, enumerable: true, configurable: true });
      return node;
    }),
  };
  if (withStereoPanner) ctxObj.createStereoPanner = vi.fn(() => makeNode({ pan: makeParam(panValues) }));
  return {
    ctx: ctxObj as unknown as AudioContext, nodes, panValues, oscRecords, filterRecords, gainCurves,
    setTime: (sec: number) => { currentTime = sec; },
    flushEnded: () => { for (const rec of nodes) { if (rec.endedCb) { const cb = rec.endedCb; rec.endedCb = null; cb(); } } },
  };
}

describe("1. 라이브 필기감 물리 오디오 업그레이드(스테레오 팬 · 닙 공명 · 착지 텀프 · 떼기 클릭 · 5종 기판 · Wave 60 햅틱)", () => {
  it("StereoPannerNode 바이노럴 팬 글라이드(-0.65~+0.65), 미지원 폴백, 닙 갈라짐 peaking 필터를 검증한다", () => {
    expect(normalizeCanvasStereoPan(0, 1000)).toBe(-STUDIO_LIVE_MAX_STEREO_PAN);
    expect(normalizeCanvasStereoPan(500, 1000)).toBe(0);
    expect(normalizeCanvasStereoPan(1000, 1000)).toBe(STUDIO_LIVE_MAX_STEREO_PAN);
    expect(normalizeCanvasStereoPan(120, undefined)).toBe(0);

    const stereoMock = createFullFoleyMockAudioContext({ withStereoPanner: true });
    const dest = stereoMock.ctx.createGain();
    const buf = stereoMock.ctx.createBuffer(1, 2048, 44100);
    const profile = computeFoleySynthesisProfile("gpen-ink", { phase: "drag", speed01: 0.72, pressure01: 0.75 });
    const voice = new StudioLiveFrictionVoice(stereoMock.ctx, dest, buf, profile, 0.1, () => undefined, -0.5);
    expect(voice.hasStereoPanner()).toBe(true);

    voice.move(profile, 0.85, 0.92, { substrate: "manga-kent", tilt01: 0.12, gyroTiltDeg: 10, pressure01: 0.85 });
    expect(stereoMock.panValues[0]).toBe(-0.5);
    expect(stereoMock.panValues.at(-1)).toBe(STUDIO_LIVE_MAX_STEREO_PAN);
    const peaking = stereoMock.filterRecords.find((f) => f.type === "peaking");
    expect(peaking).toBeTruthy();
    expect(peaking!.gainValues.at(-1)).toBeGreaterThan(2.0);
    voice.dispose();
    dest.disconnect();
    expect(stereoMock.nodes.filter((n) => n.connected && !n.disconnected)).toHaveLength(0);

    // StereoPannerNode 미지원 환경 폴백 검증
    const legacyMock = createFullFoleyMockAudioContext({ withStereoPanner: false });
    const legacyDest = legacyMock.ctx.createGain();
    const legacyVoice = new StudioLiveFrictionVoice(legacyMock.ctx, legacyDest, legacyMock.ctx.createBuffer(1, 1024, 44100), profile, 0, () => undefined, 0.4);
    expect(legacyVoice.hasStereoPanner()).toBe(false);
    expect(() => legacyVoice.move(profile, 0.6, 0.4)).not.toThrow();
    legacyVoice.dispose();
    legacyDest.disconnect();
    expect(legacyMock.nodes.filter((n) => n.connected && !n.disconnected)).toHaveLength(0);
  });

  it("착지 2~6ms 목재 텀프(140~220Hz), 떼기 4ms 무클릭 Hann 클릭(1.6~2.4kHz), 5종 기판·자이로 기울기 연속 음색 전이를 검증한다", () => {
    const hannCurve = buildHannTransientCurve(0.2, 16, 0.24);
    expect(hannCurve[0]).toBe(0);
    expect(hannCurve[hannCurve.length - 1]).toBe(0);

    const mock = createFullFoleyMockAudioContext({ withStereoPanner: true });
    const dest = mock.ctx.createGain();
    for (const substrateId of STUDIO_WRITING_SUBSTRATE_IDS) {
      const thump = triggerDeskContactThump(mock.ctx, dest, { substrate: substrateId, pressure01: 0.7, panNorm: -0.4 });
      expect(thump.triggered).toBe(true);
      expect(thump.frequencyHz).toBeGreaterThanOrEqual(140);
      expect(thump.frequencyHz).toBeLessThanOrEqual(220);
      expect(thump.durationMs).toBeGreaterThanOrEqual(2);
      expect(thump.durationMs).toBeLessThanOrEqual(6);

      const lift = triggerNibLiftClick(mock.ctx, dest, { substrate: substrateId, pressure01: 0.6, tilt01: 0.2, gyroTiltDeg: 18, panNorm: 0.4 });
      expect(lift.triggered).toBe(true);
      expect(lift.frequencyHz).toBeGreaterThanOrEqual(1600);
      expect(lift.frequencyHz).toBeLessThanOrEqual(2400);
      expect(lift.durationMs).toBe(4);
    }

    expect(mock.gainCurves.every((c) => c[0] === 0 && c[c.length - 1] === 0)).toBe(true);
    expect(mock.oscRecords.every((o) => o.type === "sine")).toBe(true);
    expect(getWritingSubstrateAcousticProfile("cintiq-matte").deskThumpHz).toBeGreaterThan(
      getWritingSubstrateAcousticProfile("wood-drawing-board").deskThumpHz,
    );

    // 기울기·자이로 각도가 커질수록 고역이 연속적으로 따뜻하게 감쇠한다.
    const upright = computeTiltTimbreShift(0.05, 0, "arches-300g");
    const angled = computeTiltTimbreShift(0.82, 42, "arches-300g");
    expect(angled.combinedTilt01).toBeGreaterThan(upright.combinedTilt01);
    expect(angled.frequencyScale).toBeLessThan(upright.frequencyScale);
    expect(angled.bodyGainScale).toBeGreaterThan(upright.bodyGainScale);

    mock.flushEnded();
    dest.disconnect();
    expect(mock.nodes.filter((n) => n.connected && !n.disconnected)).toHaveLength(0);
  });

  it("라이브 스트로크 브리지의 스테레오 팬·기판 매핑·Wave 60 햅틱 연동·모션 감소 차단·노드 누수 0건을 검증한다", () => {
    expect(computeCanvasStereoPan(120, 1200)).toBe(-0.52);
    expect(computeWave60MicroHapticPulseMs("drag", "gpen-ink", 0.75, 0.8, "arches-300g").length).toBeGreaterThanOrEqual(1);
    expect(computeWave60MicroHapticPulseMs("drag", "airbrush", 0.75, 0.8, "cintiq-matte")).toEqual([]);

    const vibrate = vi.fn(() => true);
    const audio = createFullFoleyMockAudioContext({ withStereoPanner: true });
    let clockMs = 100;
    const controller = new StudioLiveStrokeFoleyController({
      nowMs: () => clockMs,
      audioContextFactory: () => audio.ctx,
      engineFactory: (opts) => createStudioFoleyAudioEngine(opts),
      navigatorLike: { vibrate },
      prefersReducedMotion: false,
    });

    const startRes = controller.onStrokeStart({
      x: 100, y: 200, pressure: 0.72, tiltX: 15, tiltY: 10, timestampMs: clockMs,
      brushId: "gpen", canvasWidthPx: 1000, gyroTiltDeg: 14, surfaceSubstrate: "arches-300g",
    });
    expect(startRes?.played).toBe(true);
    expect(startRes?.profile.paperTexture).toBe("rough-cotton");
    expect(controller.getState().lastPanNorm).toBeLessThan(0);
    expect(controller.getState().activeSubstrate).toBe("arches-300g");
    expect(vibrate).toHaveBeenCalledTimes(1);

    clockMs = 160;
    audio.setTime(0.06);
    const moveRes = controller.onStrokeMove({
      x: 900, y: 210, pressure: 0.84, tiltX: 28, tiltY: 12, timestampMs: clockMs,
      brushId: "gpen", canvasWidthPx: 1000, gyroTiltDeg: 25, surfaceSubstrate: "arches-300g",
    });
    expect(moveRes?.played).toBe(true);
    expect(controller.getState().lastPanNorm).toBeGreaterThan(0);
    expect(vibrate).toHaveBeenCalledTimes(2);
    expect(audio.panValues.some((p) => p < -0.4)).toBe(true);
    expect(audio.panValues.some((p) => p > 0.4)).toBe(true);

    const oscBeforeEnd = audio.oscRecords.length;
    clockMs = 200;
    audio.setTime(0.1);
    controller.onStrokeEnd();
    expect(audio.oscRecords.length).toBeGreaterThan(oscBeforeEnd);

    controller.dispose();
    expect(audio.nodes.filter((n) => n.connected && !n.disconnected)).toHaveLength(0);

    // prefers-reduced-motion 시 navigator.vibrate 차단 검증
    const reducedVibrate = vi.fn(() => true);
    const reducedCtrl = new StudioLiveStrokeFoleyController({
      audioContextFactory: () => null,
      navigatorLike: { vibrate: reducedVibrate },
      prefersReducedMotion: true,
    });
    reducedCtrl.onStrokeStart({ x: 400, y: 100, pressure: 0.8, brushId: "gpen", canvasWidthPx: 800, surfaceSubstrate: "arches-300g" });
    expect(reducedVibrate).not.toHaveBeenCalled();
    reducedCtrl.dispose();
  });
});

describe("2. Paseo 멀티-LLM 음향 위원회 프로파일 컴파일러 & 한국어 의성어 Wave 114 SFX 디렉터", () => {
  it("5종 필기 표면 기판 × 책상 재질 프리셋 컴파일·검증·JSON 왕복 직렬화 및 손상 입력 거부를 보장한다", () => {
    const presets = listPaseoStandardSubstratePresets("gpen-ink", "lively-asmr");
    expect(presets).toHaveLength(5);
    for (const preset of presets) {
      expect(preset.schemaVersion).toBe(PASEO_ACOUSTIC_SCHEMA_VERSION);
      expect(preset.validation.valid).toBe(true);
      expect(preset.committeeNotes).toHaveLength(3);
      expect(preset.dsp.deskThumpHz).toBeGreaterThanOrEqual(140);
      expect(preset.dsp.deskThumpHz).toBeLessThanOrEqual(220);
      const serialized = serializePaseoAcousticProfileJson(preset);
      const parsed = parsePaseoAcousticProfileJson(serialized);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) expect(parsed.profile.profileId).toBe(preset.profileId);
    }

    const mutedHaptic = compilePaseoAcousticProfile({
      brushSoundId: "graphite-pencil",
      substrateId: "hanji-mulberry",
      deskMaterialId: "felt-mat",
      prefersReducedMotion: true,
    });
    expect(mutedHaptic.haptics.enabled).toBe(false);
    expect(mutedHaptic.haptics.microPulseMs).toEqual([]);

    expect(parsePaseoAcousticProfileJson("{broken-json").ok).toBe(false);
    const tampered = JSON.stringify({ ...presets[0]!, dsp: { ...presets[0]!.dsp, deskThumpHz: 9999 } });
    expect(parsePaseoAcousticProfileJson(tampered).ok).toBe(false);
  });

  it("8종 한국어 의성어(콰앙·스윽·사각사각·뚝뚝·번쩍·두근·철컥·휘익) + 장면 분위기로 Wave 114 안전 SFX 타임라인을 편곡한다", () => {
    const tokens = [
      { text: "콰앙!", expectedId: "kwaang", expectedArchetype: "impact-boom" },
      { text: "스윽", expectedId: "seueuk", expectedArchetype: "whoosh-dash" },
      { text: "사각사각", expectedId: "sagaksagak", expectedArchetype: "whoosh-dash" },
      { text: "뚝뚝", expectedId: "ttukttuk", expectedArchetype: "rain-ambience" },
      { text: "번쩍!", expectedId: "beonjjeok", expectedArchetype: "glass-shatter" },
      { text: "두근", expectedId: "dugeun", expectedArchetype: "heartbeat-thump" },
      { text: "철컥", expectedId: "cheolkeok", expectedArchetype: "blade-clash" },
      { text: "휘익", expectedId: "hwiik", expectedArchetype: "whoosh-dash" },
    ] as const;

    for (const item of tokens) {
      const parsed = parseKoreanOnomatopoeiaToken(item.text, "action");
      expect(parsed.canonicalId).toBe(item.expectedId);
      expect(parsed.wave114Archetype).toBe(item.expectedArchetype);
      expect(parsed.webAudioLayers.length).toBeGreaterThanOrEqual(2);
      expect(parsed.accentOklch).toMatch(/^oklch\(/u);
    }

    const timeline = arrangeKoreanWebtoonSfxTimeline({
      episodeId: "ep-104",
      mood: "thriller",
      sampleRateHz: 16000,
      panels: [
        { panelId: "cut-1", startTimeMs: 0, sfxTextsKo: ["두근", "뚝뚝"], panelXNorm: 0.25 },
        { panelId: "cut-2", startTimeMs: 900, sfxTextsKo: ["철컥", "휘익"], panelXNorm: 0.72 },
        { panelId: "cut-3", startTimeMs: 1700, sfxTextsKo: ["콰앙", "번쩍"], panelXNorm: 0.5 },
      ],
    });
    expect(timeline.cues).toHaveLength(6);
    expect(timeline.beatMarkersMs.length).toBeGreaterThanOrEqual(6);
    expect(timeline.wave114Metrics.withinBroadcastCeiling).toBe(true);
    expect(timeline.wave114Metrics.clippedSampleCount).toBe(0);
    expect(timeline.wave114Metrics.captionCoverageRatio).toBe(1);
    expect(timeline.cues.every((c) => c.accessibleCaptionKo.length > 2)).toBe(true);

    const reducedTimeline = arrangeKoreanWebtoonSfxTimeline({
      episodeId: "ep-104-rm",
      mood: "action",
      prefersReducedMotion: true,
      sampleRateHz: 16000,
      panels: [{ panelId: "cut-1", startTimeMs: 0, sfxTextsKo: ["콰앙", "사각사각"], panelXNorm: 0.5 }],
    });
    expect(reducedTimeline.wave114Metrics.reducedMotionCompliant).toBe(true);
    expect(reducedTimeline.cues.every((c) => c.visualShakePx === 0 && c.hapticPatternMs.length === 0)).toBe(true);
  });
});

describe("3. 자이로·회전 어댑티브 캔버스(±12° 히스테리시스 · 2.5D 시차 · 중력 물감 · 16B 광원 패킷 코덱)", () => {
  it("±12° 히스테리시스로 45° 경계 깜빡임을 차단하고 세로 스크롤 ↔ 와이드 양면 스프레드를 안정 전환한다", () => {
    expect(DEFAULT_ORIENTATION_HYSTERESIS_DEG).toBe(12);
    let state = createOrientationAdaptiveCanvasState({ viewportWidthPx: 390, viewportHeightPx: 844, tiltAngleDeg: 5 });
    expect(state.layoutMode).toBe("vertical-scroll");
    expect(state.hysteresisBandDeg).toEqual([33, 57]);

    // 45° ± 11° 흔들림 구간(34°~56°)에서는 전환 0건!
    for (const jitterDeg of [35, 45, 52, 56, 41]) {
      state = stepOrientationAdaptiveCanvas(state, { viewportWidthPx: 390, viewportHeightPx: 844, tiltAngleDeg: jitterDeg });
      expect(state.layoutMode).toBe("vertical-scroll");
    }
    expect(state.transitionCount).toBe(0);

    // 57° 이상 회전 시 와이드 양면 클라이맥스 스프레드로 전환
    state = stepOrientationAdaptiveCanvas(state, { viewportWidthPx: 844, viewportHeightPx: 390, tiltAngleDeg: 62 });
    expect(state.layoutMode).toBe("wide-climax-spread");
    expect(state.columnCount).toBe(2);
    expect(state.transitionCount).toBe(1);

    // 가로 상태에서 34°~56°로 흔들려도 유지, 33° 이하에서만 세로 복귀
    state = stepOrientationAdaptiveCanvas(state, { viewportWidthPx: 844, viewportHeightPx: 390, tiltAngleDeg: 38 });
    expect(state.layoutMode).toBe("wide-climax-spread");
    state = stepOrientationAdaptiveCanvas(state, { viewportWidthPx: 390, viewportHeightPx: 844, tiltAngleDeg: 28 });
    expect(state.layoutMode).toBe("vertical-scroll");
    expect(state.transitionCount).toBe(2);

    // 수동 오버라이드 검증
    const forced = stepOrientationAdaptiveCanvas(state, {
      viewportWidthPx: 390, viewportHeightPx: 844, tiltAngleDeg: 0, userOverride: "wide-climax-spread",
    });
    expect(forced.layoutMode).toBe("wide-climax-spread");
    expect(forced.lockedByOverride).toBe(true);
  });

  it("단위 쿼터니언, 2.5D 패럴랙스, 모션 감소 0 감쇠, 중력 물감 흐름, 16바이트 패킷 왕복 및 CRC-8 오류 차단을 검증한다", () => {
    const q = eulerDegToUnitQuaternion({ pitchDeg: 22, rollDeg: -28, yawDeg: 35 });
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 5);

    const layers = [
      { layerId: "sky-bg", depthZ: -0.8 },
      { layerId: "hero-mid", depthZ: 0 },
      { layerId: "bubble-fg", depthZ: 0.9 },
    ];
    const activeFrame = computeGyroDepthParallaxLayers({ pitchDeg: 18, rollDeg: 20, yawDeg: 0 }, layers, { impactShakePx: 7 });
    expect(activeFrame.reducedMotionApplied).toBe(false);
    expect(activeFrame.layers[0]!.offsetXpx).toBeLessThan(0);
    expect(activeFrame.layers[1]!.offsetXpx).toBe(0);
    expect(activeFrame.layers[2]!.offsetXpx).toBeGreaterThan(0);
    expect(activeFrame.shakePx).toBe(7);

    const reducedFrame = computeGyroDepthParallaxLayers({ pitchDeg: 30, rollDeg: 30, yawDeg: 10 }, layers, {
      prefersReducedMotion: true, impactShakePx: 12,
    });
    expect(reducedFrame.reducedMotionApplied).toBe(true);
    expect(reducedFrame.shakePx).toBe(0);
    expect(reducedFrame.layers.every((l) => l.offsetXpx === 0 && l.offsetYpx === 0 && l.tiltSkewDeg === 0)).toBe(true);

    const wetFlow = computeGravityPigmentFlow({ pitchDeg: 35, rollDeg: 15, viscosity01: 0.12, paperAbsorbency01: 0.2 });
    const oilFlow = computeGravityPigmentFlow({ pitchDeg: 35, rollDeg: 15, viscosity01: 0.92, paperAbsorbency01: 0.65 });
    expect(wetFlow.speedMmPerSec).toBeGreaterThan(oilFlow.speedMmPerSec * 3);

    // 16바이트 WebRTC 공간 광원 패킷 왕복 및 CRC-8 변조 감지
    const light = computeVirtualLightDirection(q, { intensity01: 0.78 });
    const packet = encodeSpatialLightPacket16B({
      quaternion: q, lightDirection: light.direction, lightIntensity01: light.intensity01,
      reducedMotion: false, wideSpreadActive: true,
    });
    expect(packet.byteLength).toBe(SPATIAL_LIGHT_PACKET_BYTES);

    const decoded = decodeSpatialLightPacket16B(packet);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.payload.quaternion.x).toBeCloseTo(q.x, 3);
      expect(decoded.payload.quaternion.w).toBeCloseTo(q.w, 3);
      expect(decoded.payload.lightDirection.y).toBeCloseTo(light.direction.y, 3);
      expect(decoded.payload.wideSpreadActive).toBe(true);
      expect(decoded.payload.reducedMotion).toBe(false);
      expect(decoded.payload.lightIntensity01).toBeCloseTo(0.78, 1);
    }

    const corrupted = new Uint8Array(packet);
    corrupted[4] = (corrupted[4] ?? 0) ^ 0x04;
    expect(decodeSpatialLightPacket16B(corrupted).ok).toBe(false);
    expect(decodeSpatialLightPacket16B(new Uint8Array(12)).ok).toBe(false);
  });
});

describe("4. Remotion 4.0.545 모션툰 PV · 가변 배속 타임랩스 · ToonMesh P2P 120프레임 샤딩", () => {
  it("9:16 쇼츠 PV, 러프 고속→디테일 2× 슬로우 ASMR 타임랩스, 120프레임 P2P 샤딩(₩0)을 결정론적으로 컴파일한다", () => {
    const sfxTimeline = arrangeKoreanWebtoonSfxTimeline({
      episodeId: "ep-77",
      mood: "action",
      sampleRateHz: 16000,
      panels: [
        { panelId: "p1", startTimeMs: 0, sfxTextsKo: ["스윽"], panelXNorm: 0.3 },
        { panelId: "p2", startTimeMs: 1480, sfxTextsKo: ["콰앙"], panelXNorm: 0.7 },
      ],
    });

    const pv = compileVerticalShortsPvComposition({
      episodeId: "ep-77",
      titleKo: "77화 클라이맥스 쇼츠",
      fps: 60,
      sfxTimeline,
      panels: [
        { panelId: "p1", durationSec: 1.5, cameraMotion: "pan-up", depthLayers: [{ layerId: "bg", depthZ: -0.7, assetRef: "bg.webp" }], dialogueKo: "기다렸다." },
        { panelId: "p2", durationSec: 2.0, cameraMotion: "dolly-climax", depthLayers: [{ layerId: "fg", depthZ: 0.8, assetRef: "fg.webp" }], dialogueKo: "지금이야!" },
      ],
    });
    expect(pv.composition.remotionVersion).toBe(REMOTION_TARGET_VERSION);
    expect(pv.composition.width).toBe(SHORTS_PV_WIDTH_PX);
    expect(pv.composition.height).toBe(SHORTS_PV_HEIGHT_PX);
    expect(pv.composition.fps).toBe(60);
    expect(pv.sequences[1]?.beatSynced).toBe(true);
    expect(pv.audioTracks.some((a) => a.kind === "bgm-ducking")).toBe(true);
    expect(pv.subtitles).toHaveLength(2);

    const reducedPv = compileVerticalShortsPvComposition({
      episodeId: "ep-77",
      titleKo: "모션 감소 PV",
      fps: 30,
      prefersReducedMotion: true,
      panels: [{ panelId: "p1", durationSec: 2.0, cameraMotion: "dolly-climax", depthLayers: [{ layerId: "fg", depthZ: 0.8, assetRef: "fg.webp" }] }],
    });
    expect(reducedPv.sequences[0]!.cameraKeyframes.every((k) => k.shakePx === 0 && k.scale === 1)).toBe(true);
    expect(reducedPv.sequences[0]!.parallaxTracks[0]!.endOffsetPx).toBe(0);

    // 가변 배속 실드로잉 타임랩스: 러프 고속 압축 vs 눈 디테일 2× 슬로우(0.5x) + ASMR 강조
    const timelapse = compileVariableSpeedTimelapseComposition({
      episodeId: "ep-77",
      titleKo: "77화 드로잉 메이킹",
      fps: 30,
      strokes: [
        { strokeId: "st-1", startedAtMs: 0, endedAtMs: 12000, pointCount: 240, stage: "rough", brushId: "pencil", avgPressure01: 0.35, substrateId: "arches-300g" },
        { strokeId: "st-2", startedAtMs: 12500, endedAtMs: 18500, pointCount: 160, stage: "lineart", brushId: "gpen", avgPressure01: 0.65, substrateId: "manga-kent" },
        { strokeId: "st-3", startedAtMs: 19000, endedAtMs: 22000, pointCount: 90, stage: "detail-eye", brushId: "gpen", avgPressure01: 0.82, substrateId: "manga-kent" },
      ],
    });
    const roughSeg = timelapse.segments.find((s) => s.stage === "rough")!;
    const eyeSeg = timelapse.segments.find((s) => s.stage === "detail-eye")!;
    expect(roughSeg.playbackRate).toBeGreaterThanOrEqual(8);
    expect(eyeSeg.playbackRate).toBe(0.5);
    expect(eyeSeg.isHighlightSlowMo).toBe(true);
    expect(timelapse.highlightSlowMoFrames).toBe(eyeSeg.durationInFrames);
    const roughAsmr = timelapse.asmrFoleyTrack[roughSeg.segmentIndex]!;
    const eyeAsmr = timelapse.asmrFoleyTrack[eyeSeg.segmentIndex]!;
    expect(eyeAsmr.emphasisMode).toBe("vivid-slowmo-asmr");
    expect(eyeAsmr.asmrGain01).toBeGreaterThan(roughAsmr.asmrGain01);

    // ToonMesh P2P 120프레임 샤딩 검증
    const manifestA = buildToonMeshRenderShardManifest({
      composition: { ...pv.composition, durationInFrames: 385 },
      peers: [
        { peerId: "peer-m4-max", webGpuTier: "high" },
        { peerId: "peer-ipad-pro", webGpuTier: "medium" },
      ],
    });
    const manifestB = buildToonMeshRenderShardManifest({
      composition: { ...pv.composition, durationInFrames: 385 },
      peers: [
        { peerId: "peer-m4-max", webGpuTier: "high" },
        { peerId: "peer-ipad-pro", webGpuTier: "medium" },
      ],
    });
    expect(manifestA.shardSizeFrames).toBe(TOONMESH_DEFAULT_SHARD_FRAMES);
    expect(manifestA.shardCount).toBe(4);
    expect(manifestA.shards[0]!.frameCount).toBe(120);
    expect(manifestA.shards[3]!.startFrame).toBe(360);
    expect(manifestA.shards[3]!.endFrame).toBe(384);
    expect(manifestA.coverage).toEqual({ totalFramesCovered: 385, gapFrames: 0, overlapFrames: 0, verified: true });
    expect(manifestA.costSummary.estimatedLocalGpuCostKrw).toBe(0);
    expect(manifestA.shards.map((s) => s.deterministicChecksum)).toEqual(manifestB.shards.map((s) => s.deterministicChecksum));
  });
});

describe("5. 옴니-LLM 하이브리드 라우터(Tier 0 ₩0 · 3사 특기별 라우팅 · 3사 합의 · BYOK/캐시/예산 상한 방어)", () => {
  it("Tier 0 로컬 무료 라우팅, 3사 특기별 분기, 시맨틱/컨텍스트 캐시, 라이브 어댑터 및 BYOK 키 비노출을 검증한다", async () => {
    expect(selectOmniLlmRoute("stroke-classify").provider).toBe("local-wasm64-webgpu");
    expect(selectOmniLlmRoute("long-context-continuity").provider).toBe("gemini");
    expect(selectOmniLlmRoute("dialogue-adaptation").modelId).toBe(OMNI_LLM_PROVIDER_CATALOG.claude.modelId);
    expect(selectOmniLlmRoute("strict-json-voice-command").provider).toBe("gpt");
    expect(selectOmniLlmRoute("strict-json-voice-command").strictJsonRequired).toBe(true);

    const orch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 5000, hardCapEnabled: true },
    });

    const local = await orch.executeTask({ taskKind: "panel-layout-lint", prompt: "컷 간 여백 검사" });
    expect(local.executionMode).toBe("local-wasm64");
    expect(local.externalApiInvoked).toBe(false);
    expect(local.estimatedCostKrw).toBe(0);

    // 컨텍스트 캐시 워밍 후 동일 contextCacheKey 재호출 시 75% 입력 할인
    const firstCtx = await orch.executeTask({
      taskKind: "long-context-continuity",
      prompt: "12화 주인공 흉터 위치 연속성 검사",
      contextCacheKey: "series-bible-v1",
      estimatedInputTokens: 4000,
      estimatedOutputTokens: 400,
    });
    expect(firstCtx.externalApiInvoked).toBe(false);
    expect(firstCtx.cacheHit).toBe("none");

    const secondCtx = await orch.executeTask({
      taskKind: "long-context-continuity",
      prompt: "13화 주인공 검집 색상 연속성 검사",
      contextCacheKey: "series-bible-v1",
      estimatedInputTokens: 4000,
      estimatedOutputTokens: 400,
    });
    expect(secondCtx.cacheHit).toBe("context-cache");
    expect(secondCtx.contextCacheSavingsKrw).toBeGreaterThan(0);
    expect(secondCtx.estimatedCostKrw).toBeLessThan(firstCtx.estimatedCostKrw);

    // 시맨틱 캐시 적중 시 ₩0
    const semanticHit = await orch.executeTask({
      taskKind: "long-context-continuity",
      prompt: "  13화   주인공 검집 색상 연속성 검사 ",
      contextCacheKey: "series-bible-v1",
    });
    expect(semanticHit.cacheHit).toBe("semantic-cache");
    expect(semanticHit.estimatedCostKrw).toBe(0);
    expect(semanticHit.externalApiInvoked).toBe(false);

    // 라이브 어댑터 연결 시에만 externalApiInvoked === true, BYOK 키 원문은 ledger에 절대 미노출
    const invokeSpy = vi.fn(async () => ({
      text: "실제 GPT Strict JSON 파싱 완료",
      structuredJson: { commandId: "history.undo", confidence: 0.99 },
      actualInputTokens: 200,
      actualOutputTokens: 80,
    }));
    const liveAdapter: OmniLlmLiveAdapter = { invoke: invokeSpy };
    const secretStub = "test-byok-sentinel-never-leak";
    const liveOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 1000, hardCapEnabled: true },
      byokKeys: { gpt: secretStub },
      liveAdapter,
    });
    const liveRes = await liveOrch.executeTask({ taskKind: "strict-json-voice-command", prompt: "방금 그린 선 되돌려줘" });
    expect(liveRes.externalApiInvoked).toBe(true);
    expect(liveRes.executionMode).toBe("live-provider");
    expect(liveRes.billingMode).toBe("byok");
    expect(invokeSpy).toHaveBeenCalledOnce();
    const ledgerJson = JSON.stringify(liveOrch.getBudgetLedger());
    expect(ledgerJson).not.toContain(secretStub);
    expect(JSON.stringify(liveRes)).not.toContain(secretStub);
  });

  it("중요 회차 3사 교차 합의(승인·Rights BOM 차단) 및 월 예산 상한 강제 차단을 검증한다", async () => {
    const orch = createOmniLlmStudioOrchestrator({ budget: { monthlyBudgetCapKrw: 2000, hardCapEnabled: true } });

    const approved = await orch.runTriModelConsensusReview({
      episodeId: "ep-50",
      episodeTitleKo: "시즌1 최종화",
      milestoneKind: "season-finale",
      scriptSummaryKo: "주인공과 라이벌이 결전을 마무리하며 다음 시즌의 복선을 남기는 핵심 회차 대사 전체 요약",
      continuityDigest: "ep01-ep50-verified",
      rightsBomVerified: true,
    });
    expect(approved.panelVotes).toHaveLength(3);
    expect(approved.finalVerdict).toBe("approve");
    expect(approved.unanimous).toBe(true);
    expect(approved.externalApiInvoked).toBe(false);

    // Rights BOM 미검증 시 Claude Fable 5.2가 즉시 block 판정 및 합의 보류
    const blockedByRights = await orch.runTriModelConsensusReview({
      episodeId: "ep-51",
      episodeTitleKo: "유료 전환 51화",
      milestoneKind: "paid-conversion",
      scriptSummaryKo: "유료 전환 회차 핵심 대사 및 외주 3D 배경 삽입 구간 검토 요청",
      continuityDigest: "ep51-ok",
      rightsBomVerified: false,
      hasUnresolvedLicenseRisk: true,
    });
    expect(blockedByRights.finalVerdict).toBe("block");
    expect(blockedByRights.panelVotes.find((v) => v.provider === "claude")?.verdict).toBe("block");
    expect(blockedByRights.mergedActionItemsKo.length).toBeGreaterThan(0);

    // 월 예산 상한 초과 시 단일 호출과 3사 합의 모두 외부 호출 차단 + Tier 0 폴백
    const liveNeverCalled = vi.fn(async () => ({ text: "should-not-run" }));
    const tightOrch = createOmniLlmStudioOrchestrator({
      budget: { monthlyBudgetCapKrw: 2, hardCapEnabled: true },
      byokKeys: { claude: "byok-key-a", gemini: "byok-key-b", gpt: "byok-key-c" },
      liveAdapter: { invoke: liveNeverCalled },
    });
    const blockedTask = await tightOrch.executeTask({
      taskKind: "dialogue-adaptation",
      prompt: "장문 각색 요청",
      estimatedInputTokens: 3000,
      estimatedOutputTokens: 1200,
    });
    expect(blockedTask.blockedByBudgetCap).toBe(true);
    expect(blockedTask.externalApiInvoked).toBe(false);
    expect(blockedTask.executionMode).toBe("local-wasm64");

    const blockedConsensus = await tightOrch.runTriModelConsensusReview({
      episodeId: "ep-99",
      episodeTitleKo: "출고 검수",
      milestoneKind: "publish-final-gate",
      scriptSummaryKo: "최종 출고 대사 점검",
      continuityDigest: "ok",
      rightsBomVerified: true,
      estimatedInputTokensPerModel: 2000,
      estimatedOutputTokensPerModel: 800,
    });
    expect(blockedConsensus.blockedByBudgetCap).toBe(true);
    expect(blockedConsensus.externalApiInvoked).toBe(false);
    expect(liveNeverCalled).not.toHaveBeenCalled();
    expect(tightOrch.getBudgetLedger().budgetBlockedRequests).toBe(2);
  });
});

describe("6. 통합 자가 점검(runTactileMotionAndOmniAiSelfCheck) 및 정적 위생·줄 수 상한 검증", () => {
  it("통합 자가 점검 4대 항목이 모두 통과하고 신규 모듈이 줄 수(<=700)·저장소 금지·OKLCH 위생을 준수한다", async () => {
    const report = await runTactileMotionAndOmniAiSelfCheck();
    expect(report.ok).toBe(true);
    expect(report.externalApiInvoked).toBe(false);
    expect(report.checks).toHaveLength(4);
    expect(report.checks.every((c) => c.passed)).toBe(true);

    const dir = resolve(process.cwd(), "apps/web/src/domains/creator/gyro-canvas-acoustic-motion");
    const moduleFiles = [
      "paseo-acoustic-and-sfx-director.ts",
      "gyro-orientation-adaptive-canvas.ts",
      "remotion-webtoon-motion-compiler.ts",
      "omni-llm-studio-orchestrator.ts",
      "index.ts",
    ];
    for (const file of moduleFiles) {
      const src = readFileSync(resolve(dir, file), "utf8");
      expect(src.split("\n").length, `${file} 700줄 이하`).toBeLessThanOrEqual(700);
      expect(src, `${file} KV 금지`).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB)\b/u);
      expect(src, `${file} 원시 hex 금지`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, `${file} 원시 rgb 금지`).not.toMatch(/\brgba?\s*\(/u);
    }
  });
});
