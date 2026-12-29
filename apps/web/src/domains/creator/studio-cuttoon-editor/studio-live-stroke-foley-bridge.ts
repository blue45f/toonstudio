/**
 * `/studio/canvas` 라이브 드로잉 포인터 루프와 물리 Foley 오디오(`studio-procedural-foley-audio`)·
 * 스테레오 바이노럴 캔버스 팬·Wave 60 경량 햅틱 브리지·필압 감도 커브·Coalesced Pointer 샘플을 연결한다.
 * - `studio-procedural-foley-audio`는 첫 포인터 제스처 시점 동적 `import()`로 지연 로드하며 브라우저 영속 저장소를 쓰지 않는다.
 * - 필기음은 처음엔 꺼져 있고(무음), 사용자가 고른 프리셋만 `input-settings/studio-stroke-sound-preference`로 기억한다.
 */
import { readStudioPenFeel, writeStudioPenFeel } from "../input-settings/studio-pen-feel-preference";
import { readStudioStrokeSoundPreset, writeStudioStrokeSoundPreset } from "../input-settings/studio-stroke-sound-preference";
import type { StudioWritingSubstrateId } from "../audio/foley-friction-profiles/studio-live-friction-voice";
import type { StudioPaperTextureId } from "../audio/foley-friction-profiles/studio-paper-and-pigment-physics";
import { LIVE_FOLEY_BRIDGE_SYMBOL } from "./studio-foley-tool-gesture";
import { dispatchLiveNibVfxSample, isLiveNibVfxActive } from "./studio-live-nib-vfx-bridge";
import type {
  StudioFoleyAudioEngine, StudioFoleyAudioEngineOptions, StudioFoleyPresetId,
  StudioFoleySoundId, StudioFoleyTriggerResult, StudioUiMicroFoleyKind, StudioUiMicroFoleyResult,
} from "../audio/foley-friction-profiles/studio-procedural-foley-audio";

export type { StudioFoleyPresetId, StudioFoleySoundId, StudioPaperTextureId, StudioUiMicroFoleyKind, StudioWritingSubstrateId };
export type StudioPressureCurvePreset = "soft" | "standard" | "firm";

export const STUDIO_PRESSURE_CURVE_ORDER: readonly StudioPressureCurvePreset[] = Object.freeze(["standard", "soft", "firm"]);
export const STUDIO_PRESSURE_CURVE_GAMMA: Readonly<Record<StudioPressureCurvePreset, number>> = Object.freeze({ soft: 0.68, standard: 1.0, firm: 1.48 });
export const STUDIO_LIVE_FOLEY_PRESET_ORDER: readonly StudioFoleyPresetId[] = Object.freeze(["quiet-atelier", "lively-asmr", "silent-focus"]);
export interface StudioFoleyBrushResolution { readonly soundId: StudioFoleySoundId; readonly paperTexture: StudioPaperTextureId; }
export interface StudioLiveHapticNavigatorLike { readonly vibrate?: (pattern: number | number[]) => boolean; }
export interface StudioLiveStrokeSampleInput {
  readonly x: number; readonly y: number; readonly pressure?: number; readonly tiltX?: number; readonly tiltY?: number;
  readonly timestampMs?: number; readonly brushId?: string | null; readonly drawMode?: string | null;
  readonly paperTexture?: StudioPaperTextureId | null; readonly canvasWidthPx?: number;
  readonly gyroTiltDeg?: number; readonly surfaceSubstrate?: StudioWritingSubstrateId | null;
}
export interface StudioLiveFoleyState {
  readonly preset: StudioFoleyPresetId; readonly muted: boolean; readonly activeSoundId: StudioFoleySoundId | null;
  readonly activePaperTexture: StudioPaperTextureId; readonly activeSubstrate: StudioWritingSubstrateId | null; readonly lastPanNorm: number;
}
export interface StudioCoalescedPointerSample {
  readonly clientX: number; readonly clientY: number; readonly pressure: number;
  readonly tiltX: number; readonly tiltY: number; readonly timeStamp: number; readonly pointerType: string;
}
interface ProceduralFoleyModule { readonly createStudioFoleyAudioEngine: (options?: StudioFoleyAudioEngineOptions) => StudioFoleyAudioEngine; }
export interface StudioLiveStrokeFoleyControllerOptions {
  readonly initialPreset?: StudioFoleyPresetId; readonly minMoveIntervalMs?: number; readonly minMoveDistancePx?: number;
  readonly nowMs?: () => number; readonly audioContextFactory?: () => AudioContext | null;
  readonly engineFactory?: (options: StudioFoleyAudioEngineOptions) => StudioFoleyAudioEngine;
  readonly moduleLoader?: () => Promise<ProceduralFoleyModule>;
  readonly hapticsEnabled?: boolean; readonly prefersReducedMotion?: boolean; readonly navigatorLike?: StudioLiveHapticNavigatorLike | null;
}

const DEFAULT_MIN_MOVE_INTERVAL_MS = 36;
const DEFAULT_MIN_MOVE_DISTANCE_PX = 2.5;
const MAX_STEREO_PAN_ABS = 0.65;
const SUBSTRATE_TO_PAPER: Readonly<Record<StudioWritingSubstrateId, StudioPaperTextureId>> = Object.freeze({ "arches-300g": "rough-cotton", "hanji-mulberry": "cold-press-watercolor", "manga-kent": "manga-kent", "cintiq-matte": "smooth-bristol", "wood-drawing-board": "linen-canvas" });
const SUBSTRATE_ROUGHNESS: Readonly<Record<StudioWritingSubstrateId, number>> = Object.freeze({ "arches-300g": 0.88, "hanji-mulberry": 0.68, "manga-kent": 0.38, "cintiq-matte": 0.24, "wood-drawing-board": 0.62 });
const SOUND_HAPTIC_SHARPNESS: Readonly<Record<StudioFoleySoundId, number>> = Object.freeze({ "gpen-ink": 0.88, "graphite-pencil": 0.68, "charcoal-pastel": 0.82, "oil-impasto": 0.64, "eraser-scrub": 0.54, "sumi-ink-brush": 0.32, "alcohol-marker": 0.26, "watercolor-sable": 0.14, airbrush: 0, "magnetic-detent": 0.7, "bubble-pop": 0.5, "panel-snap": 0.85, "page-turn": 0.25 });

const clamp01 = (v: unknown, fb = 0): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fb);
const finiteOr = (v: unknown, fb: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fb);
const computeTilt01 = (tx?: number, ty?: number): number => clamp01(Math.hypot(finiteOr(tx, 0), finiteOr(ty, 0)) / 70, 0);

/** 캔버스 X 좌표와 폭을 스테레오 바이노럴 팬(`-0.65 ~ +0.65`)으로 정규화한다. */
export function computeCanvasStereoPan(xPx: number, canvasWidthPx?: number): number {
  if (!Number.isFinite(xPx) || typeof canvasWidthPx !== "number" || !Number.isFinite(canvasWidthPx) || canvasWidthPx <= 0) return 0;
  const pan = (clamp01(xPx / canvasWidthPx, 0.5) * 2 - 1) * MAX_STEREO_PAN_ABS;
  return Math.round(Math.max(-MAX_STEREO_PAN_ABS, Math.min(MAX_STEREO_PAN_ABS, pan)) * 1000) / 1000;
}

/** Wave 60 마찰·섬유 요철 물리 파라미터 기반 경량 `navigator.vibrate` 펄스(ms)를 계산한다. */
export function computeWave60MicroHapticPulseMs(
  phase: "contact" | "drag", soundId: StudioFoleySoundId, speed01: number, pressure01: number, substrate?: StudioWritingSubstrateId | null,
): readonly number[] {
  const sharpness = SOUND_HAPTIC_SHARPNESS[soundId] ?? 0;
  const p = clamp01(pressure01, 0);
  const v = clamp01(speed01, 0);
  if (sharpness <= 0.05 || p <= 0.04) return [];
  const roughness = substrate ? (SUBSTRATE_ROUGHNESS[substrate] ?? 0.4) : 0.4;
  const carrierHz = 38 + (255 - 38) * clamp01(0.62 * v + 0.28 * roughness + 0.1 * sharpness, 0.2);
  const intervalMs = Math.max(4, Math.min(30, 1000 / carrierHz));
  const energy = clamp01((0.2 + 0.55 * p + 0.25 * v) * (0.55 + 0.45 * roughness) * sharpness, 0.1);
  const onMs = Math.max(2, Math.min(14, Math.round(intervalMs * (0.45 + 0.35 * energy))));
  if (phase === "contact") return [Math.max(3, Math.min(12, onMs + 1))];
  if (v < 0.08) return [];
  const offMs = Math.max(3, Math.min(18, Math.round(intervalMs * 0.55)));
  return roughness >= 0.6 ? [onMs, offMs, Math.max(2, onMs - 1)] : [onMs];
}

function isReducedMotionPreferred(explicit?: boolean): boolean {
  if (typeof explicit === "boolean") return explicit;
  try { return typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
}

function defaultCreateAudioContext(): AudioContext | null {
  if (typeof globalThis === "undefined") return null;
  const host = globalThis as typeof globalThis & { readonly webkitAudioContext?: typeof AudioContext };
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try { return new Ctor(); } catch { return null; }
}

/** 브러시 ID·드로잉 모드에서 물리 마찰음 모델과 기본 종이 결을 결정한다. */
export function resolveStudioFoleySoundForBrush(
  brushId?: string | null, drawMode?: string | null, paperTextureOverride?: StudioPaperTextureId | null,
): StudioFoleyBrushResolution {
  const normalized = (brushId ?? "").trim().toLowerCase();
  const mode = (drawMode ?? "").trim().toLowerCase();
  const pick = (soundId: StudioFoleySoundId, fallback: StudioPaperTextureId): StudioFoleyBrushResolution => ({
    soundId, paperTexture: paperTextureOverride ?? fallback,
  });
  if (mode === "eraser" || /(?:eraser|지우개)/u.test(normalized)) return pick("eraser-scrub", "manga-kent");
  if (/(?:airbrush|spray|mist|splatter|에어브러시|스프레이)/u.test(normalized)) return pick("airbrush", "smooth-bristol");
  if (/(?:marker|highlighter|felt-?tip|neon|마커|형광펜)/u.test(normalized)) return pick("alcohol-marker", "smooth-bristol");
  if (/(?:sumi|india-?ink|ink-?wash|ink-?brush|fude|calligraphy-?(?:brush|fude)|수묵|먹물|먹붓|캘리붓|캘리그래피-?붓|붓펜|서예)/u.test(normalized)) return pick("sumi-ink-brush", "cold-press-watercolor");
  if (/(?:watercolor|watery|(?:^|-)wc(?:-|$)|wash|수채)/u.test(normalized)) return pick("watercolor-sable", "cold-press-watercolor");
  if (/(?:crayon|charcoal|pastel|chalk|dry-?media|크레파스|크레용|목탄|파스텔|초크|분필)/u.test(normalized)) return pick("charcoal-pastel", "rough-cotton");
  if (/(?:pencil|graphite|연필|흑연)/u.test(normalized)) {
    return pick("graphite-pencil", /(?:color|6b|soft|grain|erodible|색연필)/u.test(normalized) ? "cold-press-watercolor" : "manga-kent");
  }
  if (/(?:oil|acrylic|impasto|bristle|knife|gouache|paint-?tube|유화|아크릴|과슈|나이프)/u.test(normalized)) return pick("oil-impasto", "linen-canvas");
  if (/(?:g-?pen|maru|calligraphy|liner|fountain|ballpoint|kabura|mapping|ink|pen|펜|잉크)/u.test(normalized)) return pick("gpen-ink", "manga-kent");
  return pick("gpen-ink", "manga-kent");
}

let activePressureCurvePreset: StudioPressureCurvePreset = readStudioPenFeel("pressure", STUDIO_PRESSURE_CURVE_ORDER) ?? "standard";
const pressureCurveListeners = new Set<(preset: StudioPressureCurvePreset) => void>();

/** 필압 감도 감마 커브(`soft` 0.68 / `standard` 1.0 / `firm` 1.48)를 단조 적용한다. */
export function applyStudioPressureCurve(pressure01: number, preset: StudioPressureCurvePreset = activePressureCurvePreset): number {
  const clamped = clamp01(pressure01, 0);
  if (clamped <= 0) return 0;
  if (clamped >= 1) return 1;
  return clamp01(clamped ** (STUDIO_PRESSURE_CURVE_GAMMA[preset] ?? 1.0), clamped);
}
export const getStudioPressureCurvePreset = (): StudioPressureCurvePreset => activePressureCurvePreset;
export const getStudioPressureCurveGamma = (preset: StudioPressureCurvePreset = activePressureCurvePreset): number =>
  STUDIO_PRESSURE_CURVE_GAMMA[preset] ?? 1.0;

export function setStudioPressureCurvePreset(preset: StudioPressureCurvePreset): StudioPressureCurvePreset {
  const next: StudioPressureCurvePreset = preset === "soft" || preset === "firm" || preset === "standard" ? preset : "standard";
  if (activePressureCurvePreset === next) return next;
  activePressureCurvePreset = next;
  writeStudioPenFeel("pressure", next);
  for (const listener of [...pressureCurveListeners]) listener(next);
  return next;
}
export function cycleStudioPressureCurvePreset(): StudioPressureCurvePreset {
  return setStudioPressureCurvePreset(STUDIO_PRESSURE_CURVE_ORDER[(STUDIO_PRESSURE_CURVE_ORDER.indexOf(activePressureCurvePreset) + 1) % STUDIO_PRESSURE_CURVE_ORDER.length] ?? "standard");
}
export function subscribeStudioPressureCurve(listener: (preset: StudioPressureCurvePreset) => void): () => void {
  pressureCurveListeners.add(listener); return () => { pressureCurveListeners.delete(listener); };
}

/** `getCoalescedEvents?.()` 지원 브라우저에서 고속 포인터 중간 샘플을 누락 없이 추출한다. */
export function extractCoalescedPointerSamples(nativeEvent: Partial<PointerEvent> | null | undefined): readonly StudioCoalescedPointerSample[] {
  if (!nativeEvent) return [];
  let rawEvents: readonly Partial<PointerEvent>[] = [];
  if (typeof nativeEvent.getCoalescedEvents === "function") {
    try {
      const coalesced = nativeEvent.getCoalescedEvents();
      if (Array.isArray(coalesced) && coalesced.length > 0) rawEvents = coalesced;
    } catch { rawEvents = []; }
  }
  const source = rawEvents.length > 0 ? rawEvents : [nativeEvent];
  const fallbackTime = finiteOr(nativeEvent.timeStamp, 0);
  const fallbackType = typeof nativeEvent.pointerType === "string" ? nativeEvent.pointerType : "mouse";
  return source
    .filter((sample) => sample !== null && typeof sample === "object")
    .map((sample) => ({
      clientX: finiteOr(sample.clientX, finiteOr(nativeEvent.clientX, 0)), clientY: finiteOr(sample.clientY, finiteOr(nativeEvent.clientY, 0)),
      pressure: clamp01(sample.pressure, clamp01(nativeEvent.pressure, 0.5)), tiltX: finiteOr(sample.tiltX, finiteOr(nativeEvent.tiltX, 0)),
      tiltY: finiteOr(sample.tiltY, finiteOr(nativeEvent.tiltY, 0)), timeStamp: finiteOr(sample.timeStamp, fallbackTime),
      pointerType: typeof sample.pointerType === "string" ? sample.pointerType : fallbackType,
    }));
}

const resolveBrushKey = (brushId: string, drawMode: string): string => `${brushId}\0${drawMode}`;
type MutableDragParams = {
  phase: "drag"; speed01: number; pressure01: number; tilt01: number; paperTexture: StudioPaperTextureId;
  panNorm: number; stepDistancePx: number; reversal01: number; gyroTiltDeg: number; surfaceSubstrate: StudioWritingSubstrateId | null;
};
type MutableVfxMove = {
  x: number; y: number; phase: "move"; pressure: number; tiltX: number; tiltY: number;
  speedPxPerMs: number; brushId: string | undefined; drawMode: string | undefined; timestampMs: number;
};

/** 실시간 포인터 스트로크를 물리 Foley 사운드(`StudioFoleyAudioEngine`)·스테레오 팬·경량 햅틱에 연결한다. */
export class StudioLiveStrokeFoleyController {
  private readonly minMoveIntervalMs: number; private readonly minMoveDistancePx: number;
  private readonly nowMs: () => number; private readonly audioContextFactory: () => AudioContext | null;
  private readonly engineFactory?: (options: StudioFoleyAudioEngineOptions) => StudioFoleyAudioEngine;
  private readonly moduleLoader: () => Promise<ProceduralFoleyModule>;
  private readonly hapticsEnabled: boolean; private readonly explicitReducedMotion?: boolean;
  private readonly navigatorLike?: StudioLiveHapticNavigatorLike | null;
  private readonly listeners = new Set<(state: StudioLiveFoleyState) => void>();
  private readonly brushCache = new Map<string, StudioFoleyBrushResolution>();
  // 동기 소비 전용 재사용 버퍼(호출자는 반환 이후 참조를 보관하지 않아야 함).
  private readonly scratchDragParams: MutableDragParams = { phase: "drag", speed01: 0, pressure01: 0.5, tilt01: 0, paperTexture: "manga-kent", panNorm: 0, stepDistancePx: 0, reversal01: 0, gyroTiltDeg: 0, surfaceSubstrate: null };
  private readonly scratchVfxMove: MutableVfxMove = { x: 0, y: 0, phase: "move", pressure: 0.52, tiltX: 0, tiltY: 0, speedPxPerMs: 0, brushId: undefined, drawMode: undefined, timestampMs: 0 };
  private preset: StudioFoleyPresetId; private lastUnmutedPreset: Exclude<StudioFoleyPresetId, "silent-focus">; private muted: boolean;
  private activeSoundId: StudioFoleySoundId | null = null; private activePaperTexture: StudioPaperTextureId = "manga-kent"; private activeSubstrate: StudioWritingSubstrateId | null = null;
  private cachedBrushId = ""; private cachedDrawMode = ""; private cachedPaperInput: StudioPaperTextureId | null = null;
  private engine: StudioFoleyAudioEngine | null = null; private engineLoadPromise: Promise<StudioFoleyAudioEngine | null> | null = null; private prewarmedContext: AudioContext | null = null;
  private disposed = false; private strokeActive = false; private strokeId = 0; private lastPanNorm = 0;
  private lastX = 0; private lastY = 0; private lastTriggerMs = -Infinity; private latestClockMs: number | null = null; private accumulatedDistPx = 0;
  private lastDirX = 0; private lastDirY = 0; private hasLastDir = false; private peakReversal01 = 0;
  private focusGuardAttached = false;
  private readonly handleWindowBlur = (): void => { if (this.strokeActive) this.onStrokeEnd(); };
  private readonly handleVisibilityChange = (): void => { if (typeof document !== "undefined" && document.hidden && this.strokeActive) this.onStrokeEnd(); };

  constructor(options: StudioLiveStrokeFoleyControllerOptions = {}) {
    this.minMoveIntervalMs = Math.max(0, options.minMoveIntervalMs ?? DEFAULT_MIN_MOVE_INTERVAL_MS);
    this.minMoveDistancePx = Math.max(0, options.minMoveDistancePx ?? DEFAULT_MIN_MOVE_DISTANCE_PX);
    this.nowMs = options.nowMs ?? (() => globalThis.performance?.now?.() ?? Date.now());
    this.audioContextFactory = options.audioContextFactory ?? defaultCreateAudioContext;
    this.engineFactory = options.engineFactory;
    this.moduleLoader = options.moduleLoader ?? (() => import("../audio/foley-friction-profiles/studio-procedural-foley-audio"));
    this.hapticsEnabled = options.hapticsEnabled ?? true; this.explicitReducedMotion = options.prefersReducedMotion; this.navigatorLike = options.navigatorLike;
    this.preset = options.initialPreset ?? "quiet-atelier"; this.muted = this.preset === "silent-focus";
    this.lastUnmutedPreset = this.preset === "lively-asmr" ? "lively-asmr" : "quiet-atelier";
  }

  getState(): StudioLiveFoleyState {
    return Object.freeze({ preset: this.preset, muted: this.muted, activeSoundId: this.activeSoundId, activePaperTexture: this.activePaperTexture, activeSubstrate: this.activeSubstrate, lastPanNorm: this.lastPanNorm });
  }
  subscribe(listener: (state: StudioLiveFoleyState) => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  setPreset(preset: StudioFoleyPresetId): StudioLiveFoleyState {
    const next: StudioFoleyPresetId = preset === "lively-asmr" || preset === "silent-focus" || preset === "quiet-atelier" ? preset : "quiet-atelier";
    this.preset = next; this.muted = next === "silent-focus";
    if (next !== "silent-focus") this.lastUnmutedPreset = next;
    this.engine?.applyPreset(next);
    const snapshot = this.getState();
    for (const listener of [...this.listeners]) listener(snapshot);
    return snapshot;
  }
  cyclePreset(): StudioLiveFoleyState {
    const index = STUDIO_LIVE_FOLEY_PRESET_ORDER.indexOf(this.preset);
    return this.setPreset(STUDIO_LIVE_FOLEY_PRESET_ORDER[(index + 1) % STUDIO_LIVE_FOLEY_PRESET_ORDER.length] ?? "quiet-atelier");
  }
  toggleMute(): StudioLiveFoleyState {
    return this.setPreset(this.muted || this.preset === "silent-focus" ? this.lastUnmutedPreset : "silent-focus");
  }

  isFoleyActive(): boolean { return !this.disposed && !this.muted && this.preset !== "silent-focus"; }
  private resolveCachedBrush(brushId: string, drawMode: string): StudioFoleyBrushResolution {
    const key = resolveBrushKey(brushId, drawMode); const hit = this.brushCache.get(key);
    if (hit) return hit;
    const resolved = resolveStudioFoleySoundForBrush(brushId, drawMode);
    if (this.brushCache.size >= 64) { const oldest = this.brushCache.keys().next().value; if (oldest !== undefined) this.brushCache.delete(oldest); }
    this.brushCache.set(key, resolved); return resolved;
  }
  onStrokeStart(input: StudioLiveStrokeSampleInput): StudioFoleyTriggerResult | null {
    if (this.disposed) return null;
    const strokeId = ++this.strokeId;
    this.engine?.endStroke();
    const b = input.brushId ?? ""; const m = input.drawMode ?? ""; const pIn = input.paperTexture ?? null;
    const base = this.resolveCachedBrush(b, m);
    const substratePaper = input.surfaceSubstrate ? SUBSTRATE_TO_PAPER[input.surfaceSubstrate] : null;
    const paperTexture = pIn ?? substratePaper ?? base.paperTexture;
    this.activeSoundId = base.soundId; this.activePaperTexture = paperTexture; this.activeSubstrate = input.surfaceSubstrate ?? null;
    this.cachedBrushId = b; this.cachedDrawMode = m; this.cachedPaperInput = pIn;
    const now = finiteOr(input.timestampMs, this.nowMs());
    this.latestClockMs = now; this.strokeActive = true; this.lastX = finiteOr(input.x, 0); this.lastY = finiteOr(input.y, 0);
    this.lastPanNorm = computeCanvasStereoPan(this.lastX, input.canvasWidthPx); this.lastTriggerMs = now;
    this.accumulatedDistPx = 0; this.hasLastDir = false; this.peakReversal01 = 0;
    this.setFocusSilenceGuards(true);
    if (isLiveNibVfxActive()) dispatchLiveNibVfxSample({ x: this.lastX, y: this.lastY, phase: "down", pressure: clamp01(input.pressure, 0.5), tiltX: finiteOr(input.tiltX, 0), tiltY: finiteOr(input.tiltY, 0), brushId: input.brushId ?? undefined, drawMode: input.drawMode ?? undefined, timestampMs: now });
    if (this.muted || this.preset === "silent-focus") return null;
    const pressure01 = clamp01(applyStudioPressureCurve(clamp01(input.pressure, 0.48)) * 0.72 + 0.14, 0.42);
    const contactParams = {
      phase: "contact" as const, speed01: 0.16, pressure01, tilt01: computeTilt01(input.tiltX, input.tiltY),
      paperTexture, panNorm: this.lastPanNorm, gyroTiltDeg: finiteOr(input.gyroTiltDeg, 0), surfaceSubstrate: this.activeSubstrate,
    };
    this.emitNonBlockingHaptic("contact", base.soundId, 0.16, pressure01, this.activeSubstrate);
    this.prewarmContextFromGesture();
    const ready = this.ensureEngineSyncOrLoad((loaded) => {
      if (!this.strokeActive || this.strokeId !== strokeId || this.disposed || this.muted) return;
      void loaded.unlock();
      loaded.triggerSound(base.soundId, contactParams);
    });
    if (!ready) return null;
    void ready.unlock();
    return ready.triggerSound(base.soundId, contactParams);
  }

  onStrokeMove(input: StudioLiveStrokeSampleInput): StudioFoleyTriggerResult | null {
    if (this.disposed) return null;
    const foleyOn = !this.muted && this.preset !== "silent-focus";
    const vfxOn = isLiveNibVfxActive();
    if (!foleyOn && !vfxOn) return null;
    const x = finiteOr(input.x, this.lastX); const y = finiteOr(input.y, this.lastY); const now = finiteOr(input.timestampMs, this.nowMs());
    const sampleDtMs = Math.max(1, now - (this.latestClockMs ?? now));
    this.latestClockMs = now;
    if (!this.strokeActive) {
      this.strokeActive = true; this.lastX = x; this.lastY = y; this.lastTriggerMs = now; this.accumulatedDistPx = 0;
      return null;
    }
    const dx = x - this.lastX; const dy = y - this.lastY; const stepDistPx = Math.hypot(dx, dy);
    if (foleyOn && stepDistPx >= 1.2) {
      const ux = dx / stepDistPx; const uy = dy / stepDistPx;
      if (this.hasLastDir) {
        const dot = ux * this.lastDirX + uy * this.lastDirY;
        if (dot < -0.15) this.peakReversal01 = Math.max(this.peakReversal01, clamp01((-dot - 0.15) / 0.85));
      }
      this.lastDirX = ux; this.lastDirY = uy; this.hasLastDir = true;
    }
    this.accumulatedDistPx += stepDistPx; this.lastX = x; this.lastY = y;
    const dtMs = now - this.lastTriggerMs;
    if (vfxOn) {
      const s = this.scratchVfxMove;
      s.x = x; s.y = y; s.pressure = clamp01(input.pressure, 0.52); s.tiltX = finiteOr(input.tiltX, 0); s.tiltY = finiteOr(input.tiltY, 0);
      s.speedPxPerMs = stepDistPx / sampleDtMs; s.brushId = input.brushId ?? undefined; s.drawMode = input.drawMode ?? undefined; s.timestampMs = now;
      dispatchLiveNibVfxSample(s);
    }
    if (!foleyOn || dtMs < this.minMoveIntervalMs || this.accumulatedDistPx < this.minMoveDistancePx) return null;
    const b = input.brushId ?? ""; const m = input.drawMode ?? ""; const pIn = input.paperTexture ?? null; const subIn = input.surfaceSubstrate ?? null;
    if (this.activeSoundId === null || b !== this.cachedBrushId || m !== this.cachedDrawMode || pIn !== this.cachedPaperInput || (subIn !== null && subIn !== this.activeSubstrate)) {
      const base = this.resolveCachedBrush(b, m);
      this.activeSubstrate = subIn ?? this.activeSubstrate;
      this.activeSoundId = base.soundId;
      this.activePaperTexture = pIn ?? (this.activeSubstrate ? SUBSTRATE_TO_PAPER[this.activeSubstrate] : null) ?? base.paperTexture;
      this.cachedBrushId = b; this.cachedDrawMode = m; this.cachedPaperInput = pIn;
    }
    const soundId = this.activeSoundId; const substrate = this.activeSubstrate;
    this.lastPanNorm = computeCanvasStereoPan(x, input.canvasWidthPx);
    const movedDist = this.accumulatedDistPx; const reversal01 = this.peakReversal01;
    const speed01 = clamp01(Math.pow(clamp01((movedDist / Math.max(1, dtMs)) / 2.2, 0), 0.78), 0.25);
    const pressure01 = clamp01(Math.max(0.18, applyStudioPressureCurve(clamp01(input.pressure, 0.52))), 0.5);
    this.lastTriggerMs = now; this.accumulatedDistPx = 0; this.peakReversal01 = 0;
    this.emitNonBlockingHaptic("drag", soundId, speed01, pressure01, substrate);
    const engine = this.ensureEngineSyncOrLoad();
    if (!engine) return null;
    const dp = this.scratchDragParams;
    dp.speed01 = speed01; dp.pressure01 = pressure01; dp.tilt01 = computeTilt01(input.tiltX, input.tiltY); dp.paperTexture = this.activePaperTexture;
    dp.panNorm = this.lastPanNorm; dp.stepDistancePx = movedDist; dp.reversal01 = reversal01; dp.gyroTiltDeg = finiteOr(input.gyroTiltDeg, 0); dp.surfaceSubstrate = substrate;
    return engine.triggerSound(soundId, dp);
  }

  onStrokeEnd(): void {
    const wasActive = this.strokeActive;
    this.engine?.endStroke({ emitLiftClick: wasActive, panNorm: this.lastPanNorm, substrate: this.activeSubstrate });
    if (wasActive && isLiveNibVfxActive()) dispatchLiveNibVfxSample({ x: this.lastX, y: this.lastY, phase: "up", timestampMs: this.latestClockMs ?? this.nowMs() });
    this.strokeActive = false; this.accumulatedDistPx = 0; this.lastTriggerMs = -Infinity; this.latestClockMs = null; this.hasLastDir = false; this.peakReversal01 = 0;
  }

  triggerUiMicroFoley(kind: StudioUiMicroFoleyKind, options?: { readonly panNorm?: number; readonly intensity01?: number }): StudioUiMicroFoleyResult | null {
    if (this.disposed || this.muted || this.preset === "silent-focus") return null;
    const engine = this.ensureEngineSyncOrLoad();
    return engine ? engine.triggerUiMicroFoley(kind, options) : null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.setFocusSilenceGuards(false); this.onStrokeEnd(); this.listeners.clear();
    this.engine?.dispose(); this.engine = null;
    if (this.prewarmedContext && typeof this.prewarmedContext.close === "function") void Promise.resolve(this.prewarmedContext.close()).catch(() => undefined);
    this.prewarmedContext = null; this.engineLoadPromise = null;
  }
  private setFocusSilenceGuards(attach: boolean): void {
    if (attach === this.focusGuardAttached) return;
    const fn = attach ? "addEventListener" : "removeEventListener";
    if (typeof globalThis[fn] === "function") globalThis[fn]("blur", this.handleWindowBlur);
    if (typeof document !== "undefined" && typeof document[fn] === "function") document[fn]("visibilitychange", this.handleVisibilityChange);
    this.focusGuardAttached = attach;
  }
  prewarmContextFromGesture(): void {
    if (this.disposed || this.muted || this.engine || this.prewarmedContext) return;
    const ctx = this.audioContextFactory();
    if (!ctx) return;
    this.prewarmedContext = ctx;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") void Promise.resolve(ctx.resume()).catch(() => undefined);
  }
  private emitNonBlockingHaptic(phase: "contact" | "drag", soundId: StudioFoleySoundId, speed01: number, pressure01: number, substrate: StudioWritingSubstrateId | null): void {
    if (!this.hapticsEnabled || this.muted || this.disposed || isReducedMotionPreferred(this.explicitReducedMotion)) return;
    const nav = this.navigatorLike !== undefined ? this.navigatorLike : (typeof globalThis.navigator !== "undefined" ? globalThis.navigator : null);
    if (!nav || typeof nav.vibrate !== "function") return;
    const pattern = computeWave60MicroHapticPulseMs(phase, soundId, speed01, pressure01, substrate);
    if (pattern.length > 0) { try { nav.vibrate([...pattern]); } catch { /* 미지원 환경 무시 */ } }
  }
  private buildEngineOptions(): StudioFoleyAudioEngineOptions {
    return {
      initialPreset: this.preset, minTriggerIntervalMs: Math.max(0, Math.min(20, this.minMoveIntervalMs)),
      nowMs: () => this.latestClockMs ?? this.nowMs(),
      audioContextFactory: () => { if (!this.prewarmedContext) return this.audioContextFactory(); const ctx = this.prewarmedContext; this.prewarmedContext = null; return ctx; },
    };
  }
  private ensureEngineSyncOrLoad(onLoaded?: (engine: StudioFoleyAudioEngine) => void): StudioFoleyAudioEngine | null {
    if (this.disposed) return null;
    if (this.engine) return this.engine;
    if (this.engineFactory) { this.engine = this.engineFactory(this.buildEngineOptions()); this.engine.applyPreset(this.preset); return this.engine; }
    if (!this.engineLoadPromise) {
      this.engineLoadPromise = this.moduleLoader().then((mod) => {
        if (this.disposed) return null;
        const created = mod.createStudioFoleyAudioEngine(this.buildEngineOptions());
        created.applyPreset(this.preset); this.engine = created; return created;
      }).catch(() => null);
    }
    if (onLoaded) void this.engineLoadPromise.then((loaded) => { if (loaded && !this.disposed) onLoaded(loaded); });
    return null;
  }
}

export const studioLiveStrokeFoley = new StudioLiveStrokeFoleyController({ initialPreset: readStudioStrokeSoundPreset() });
studioLiveStrokeFoley.subscribe((state) => writeStudioStrokeSoundPreset(state.preset));
export const getStudioLiveStrokeFoleyController = (): StudioLiveStrokeFoleyController => studioLiveStrokeFoley;
export const getLiveFoleyState = (): StudioLiveFoleyState => studioLiveStrokeFoley.getState();
export const isLiveFoleyOrNibVfxActive = (): boolean => studioLiveStrokeFoley.isFoleyActive() || isLiveNibVfxActive();
export const setLiveFoleyPreset = (preset: StudioFoleyPresetId): StudioLiveFoleyState => studioLiveStrokeFoley.setPreset(preset);
export const cycleLiveFoleyPreset = (): StudioLiveFoleyState => studioLiveStrokeFoley.cyclePreset();
export const toggleLiveFoleyMute = (): StudioLiveFoleyState => studioLiveStrokeFoley.toggleMute();
export const subscribeLiveFoleyState = (listener: (state: StudioLiveFoleyState) => void): (() => void) => studioLiveStrokeFoley.subscribe(listener);

export interface StudioLiveStrokeFoleyBridgeRuntime {
  readonly studioLiveStrokeFoley: StudioLiveStrokeFoleyController; readonly isLiveFoleyOrNibVfxActive: typeof isLiveFoleyOrNibVfxActive;
  readonly getStudioPressureCurveGamma: typeof getStudioPressureCurveGamma; readonly applyStudioPressureCurve: typeof applyStudioPressureCurve;
  readonly extractCoalescedPointerSamples: typeof extractCoalescedPointerSamples;
}
if (typeof globalThis !== "undefined") {
  (globalThis as Record<PropertyKey, unknown>)[LIVE_FOLEY_BRIDGE_SYMBOL] = Object.freeze({ studioLiveStrokeFoley, isLiveFoleyOrNibVfxActive, getStudioPressureCurveGamma, applyStudioPressureCurve, extractCoalescedPointerSamples } satisfies StudioLiveStrokeFoleyBridgeRuntime);
}
