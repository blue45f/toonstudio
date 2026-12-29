/**
 * 외부 파일 없이 `AudioContext`로 실시간 물리 모델링 사운드를 합성하는 초사실 Foley 엔진.
 * - 13종(기존 10종 + `alcohol-marker`/`charcoal-pastel`/`sumi-ink-brush`), 2.6초 3종 텍스처(`velvet`/`pink`/`gritty`) 노이즈 버퍼.
 * - 그레인별 결정론적 황금비 랜덤 오프셋 & ±3.5% 미세 피치/포먼트 변조, 이중 대역 포먼트 + stick-slip AM + raised-cosine(클릭 0).
 * - 나무 책상 초기 반사 `ConvolverNode` + `DynamicsCompressorNode` 리미터(mock 폴백). 브라우저 영속 저장소 미사용.
 */
import {
  fillTextureNoiseBuffer, StudioLiveFrictionVoice,
  triggerDeskContactThump, triggerNibLiftClick, type StudioWritingSubstrateId,
} from "./studio-live-friction-voice";
import {
  STUDIO_UI_MICRO_FOLEY_SPECS, synthesizeStudioUiMicroFoley,
  type StudioUiMicroFoleyKind, type StudioUiMicroFoleyResult,
} from "./studio-foley-micro-transients";
import {
  buildRaisedCosineStickSlipEnvelope, computeFoleySynthesisProfile, createMutableFoleySynthesisProfile,
  fillFoleySynthesisProfile, STUDIO_FOLEY_SOUND_CHANNELS,
  STUDIO_FOLEY_SOUND_IDS, synthesizeAtelierRoomImpulseResponse,
  type StudioFoleyChannelId, type StudioFoleyNoiseTexture, type StudioFoleyPresetId,
  type StudioFoleySoundId, type StudioFoleyStrokeParams, type StudioFoleySynthesisProfile,
} from "./studio-foley-synthesis-profiles";

export {
  buildRaisedCosineStickSlipEnvelope, computeFoleySynthesisProfile, STUDIO_FOLEY_SOUND_CHANNELS,
  STUDIO_FOLEY_SOUND_IDS, synthesizeAtelierRoomImpulseResponse,
};
export type {
  StudioFoleyChannelId, StudioFoleyNoiseTexture, StudioFoleyPresetId, StudioFoleySoundId,
  StudioFoleyStrokeParams, StudioFoleySynthesisProfile, StudioUiMicroFoleyKind, StudioUiMicroFoleyResult,
};

/** 기계적 반복 주기를 제거하기 위한 절차적 노이즈 버퍼 길이(초). */
export const STUDIO_FOLEY_NOISE_BUFFER_SEC = 2.6 as const;
/** 마지막 획 종료 후 `ConvolverNode` 유휴 CPU를 0%로 낮추는 자동 `ctx.suspend()` 대기 시간(ms). */
export const STUDIO_FOLEY_IDLE_SUSPEND_MS = 5000 as const;

export interface StudioFoleyMixerPreset {
  readonly id: StudioFoleyPresetId;
  readonly labelKo: string;
  readonly descriptionKo: string;
  readonly foley: number;
  readonly ui: number;
  readonly ambience: number;
  readonly muted: boolean;
}

export const STUDIO_FOLEY_PRESETS: Readonly<Record<StudioFoleyPresetId, StudioFoleyMixerPreset>> = Object.freeze({
  "quiet-atelier": Object.freeze({ id: "quiet-atelier", labelKo: "차분한 아틀리에", descriptionKo: "작업 몰입을 돕는 절제된 종이 마찰음과 부드러운 도구 클릭", foley: 0.42, ui: 0.32, ambience: 0.14, muted: false }),
  "lively-asmr": Object.freeze({ id: "lively-asmr", labelKo: "생생한 ASMR", descriptionKo: "펜촉 스크래치·수채 물결·말풍선 톡 소리가 선명한 공방 음향", foley: 0.85, ui: 0.68, ambience: 0.32, muted: false }),
  "silent-focus": Object.freeze({ id: "silent-focus", labelKo: "무음 집중", descriptionKo: "모든 물리 Foley·UI 효과음·공간 잔향을 즉시 음소거", foley: 0, ui: 0, ambience: 0, muted: true }),
});

export interface StudioFoleyMixerState {
  readonly preset: StudioFoleyPresetId;
  readonly muted: boolean;
  readonly channels: Readonly<Record<StudioFoleyChannelId, number>>;
  readonly ambienceRunning: boolean;
}

export interface StudioFoleyTriggerResult {
  readonly played: boolean;
  readonly soundId: StudioFoleySoundId;
  readonly channel: StudioFoleyChannelId;
  readonly effectiveGain: number;
  readonly profile: StudioFoleySynthesisProfile;
  readonly reason: "played" | "muted" | "zero-gain" | "no-audio-context" | "rate-limited" | "suspended";
}

interface GrainVariation {
  readonly offsetSec: number;
  readonly pitchRate: number;
  readonly formantScale: number;
  readonly qScale: number;
  readonly gainJitter: number;
  readonly stickSlipPhaseRad: number;
}

const NOISE_SEEDS: Readonly<Record<StudioFoleyNoiseTexture, number>> = {
  velvet: 0x517cc1b7, pink: 0x9e3779b9, gritty: 0x85ebca6b,
};

const clamp = (v: number, min: number, max: number): number =>
  Number.isFinite(v) ? (v < min ? min : v > max ? max : v) : min;
const clamp01 = (v: number): number => clamp(v, 0, 1);

function setParamSafe(
  param: { value?: number; setValueAtTime?: (v: number, t: number) => void } | undefined,
  value: number,
  time: number,
): void {
  if (!param || !Number.isFinite(value)) return;
  try {
    if (typeof param.setValueAtTime === "function") param.setValueAtTime(value, time);
    else param.value = value;
  } catch { /* 부분 mock AudioParam 무시 */ }
}

function setParamSmooth(
  param: { value?: number; setTargetAtTime?: (v: number, t: number, tau: number) => void; setValueAtTime?: (v: number, t: number) => void } | undefined,
  value: number,
  time: number,
  tauSec = 0.012,
): void {
  if (!param || !Number.isFinite(value)) return;
  try {
    if (typeof param.setTargetAtTime === "function") param.setTargetAtTime(value, time, clamp(tauSec, 0.004, 0.08));
    else if (typeof param.setValueAtTime === "function") param.setValueAtTime(value, time);
    else param.value = value;
  } catch { /* 부분 mock AudioParam 무시 */ }
}

function perceptualVolumeCurve(volume01: number): number {
  const v = clamp01(volume01);
  return v <= 0 ? 0 : Math.pow(v, 1.25);
}

export interface StudioFoleyAudioEngineOptions {
  readonly initialPreset?: StudioFoleyPresetId;
  readonly audioContextFactory?: () => AudioContext | null;
  readonly minTriggerIntervalMs?: number;
  readonly idleSuspendDelayMs?: number;
  readonly nowMs?: () => number;
}

function defaultAudioContextFactory(): AudioContext | null {
  if (typeof globalThis === "undefined") return null;
  const host = globalThis as typeof globalThis & { readonly webkitAudioContext?: typeof AudioContext };
  const Ctor = host.AudioContext ?? host.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  try { return new Ctor(); } catch { return null; }
}

export class StudioFoleyAudioEngine {
  private readonly contextFactory: () => AudioContext | null;
  private readonly minTriggerIntervalMs: number;
  private readonly idleSuspendDelayMs: number;
  private readonly nowMs: () => number;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private roomSendGain: GainNode | null = null;
  private roomConvolver: ConvolverNode | null = null;
  private roomReturnFilter: BiquadFilterNode | null = null;
  private channelGains: Record<StudioFoleyChannelId, GainNode> | null = null;
  private readonly noiseBuffers = new Map<StudioFoleyNoiseTexture, AudioBuffer>();
  private readonly frictionPool = new Map<string, StudioLiveFrictionVoice>();
  private readonly scratchProfile = createMutableFoleySynthesisProfile();
  private readonly scratchFeel: {
    panNorm: number; substrate: StudioWritingSubstrateId | null; pressure01: number; tilt01: number;
    gyroTiltDeg: number; stepDistancePx: number | undefined; reversal01: number | undefined;
  } = { panNorm: 0, substrate: null, pressure01: 0.56, tilt01: 0.22, gyroTiltDeg: 0, stepDistancePx: undefined, reversal01: undefined };
  private readonly lastStrokeFeelSnapshot: {
    panNorm: number; substrate: StudioWritingSubstrateId | null; pressure01: number; tilt01: number; gyroTiltDeg: number;
  } = { panNorm: 0, substrate: null, pressure01: 0.56, tilt01: 0.22, gyroTiltDeg: 0 };
  private hasLastStrokeFeel = false;
  private friction: StudioLiveFrictionVoice | null = null;
  private idleSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  private ambienceSource: AudioBufferSourceNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private activeVoiceCleanups = new Set<() => void>();
  private resumePromise: Promise<void> | null = null;
  private suspendInFlight = false;
  private resumeAfterSuspend = false;
  private idleSuspended = false;
  private pendingUiWake: { kind: StudioUiMicroFoleyKind; options: { readonly panNorm?: number; readonly intensity01?: number } } | null = null;
  private pendingContactWake: { soundId: StudioFoleySoundId; params: StudioFoleyStrokeParams } | null = null;
  private pendingDragWake: { soundId: StudioFoleySoundId; params: StudioFoleyStrokeParams } | null = null;
  private disposed = false;
  private grainSequence = 0;

  private preset: StudioFoleyPresetId;
  private muted: boolean;
  private channels: Record<StudioFoleyChannelId, number>;
  private lastTriggerAtMs = new Map<StudioFoleySoundId, number>();
  private lastUiMicroTriggerAtMs = new Map<StudioUiMicroFoleyKind, number>();

  constructor(options: StudioFoleyAudioEngineOptions = {}) {
    this.contextFactory = options.audioContextFactory ?? defaultAudioContextFactory;
    this.minTriggerIntervalMs = Math.max(0, options.minTriggerIntervalMs ?? 16);
    this.idleSuspendDelayMs = Math.max(0, options.idleSuspendDelayMs ?? STUDIO_FOLEY_IDLE_SUSPEND_MS);
    this.nowMs = options.nowMs ?? (() => Date.now());
    const initial = STUDIO_FOLEY_PRESETS[options.initialPreset ?? "quiet-atelier"];
    this.preset = initial.id;
    this.muted = initial.muted;
    this.channels = { foley: initial.foley, ui: initial.ui, ambience: initial.ambience };
  }

  getPreset(): StudioFoleyPresetId { return this.preset; }

  getMixerState(): StudioFoleyMixerState {
    return { preset: this.preset, muted: this.muted, channels: { ...this.channels }, ambienceRunning: this.ambienceSource !== null };
  }

  applyPreset(presetId: StudioFoleyPresetId): StudioFoleyMixerState {
    const target = STUDIO_FOLEY_PRESETS[presetId];
    this.preset = target.id;
    this.muted = target.muted;
    this.channels = { foley: target.foley, ui: target.ui, ambience: target.ambience };
    this.syncGainNodes();
    if (this.muted) { this.pendingUiWake = null; this.endStroke(); this.stopAmbience(); }
    return this.getMixerState();
  }

  setChannelVolume(channel: StudioFoleyChannelId, volume01: number): StudioFoleyMixerState {
    this.channels[channel] = Math.round(clamp01(volume01) * 1000) / 1000;
    if (this.channels[channel] > 0 && this.preset === "silent-focus" && !this.muted) this.preset = "quiet-atelier";
    this.syncGainNodes();
    return this.getMixerState();
  }

  setMuted(muted: boolean): StudioFoleyMixerState {
    this.muted = muted;
    this.syncGainNodes();
    if (muted) { this.pendingUiWake = null; this.endStroke(); this.stopAmbience(); }
    return this.getMixerState();
  }

  async unlock(): Promise<boolean> {
    if (this.disposed) return false;
    this.clearIdleSuspendTimer();
    const ctx = this.ensureContext();
    if (!ctx) return false;
    if ((ctx.state === "suspended" || this.suspendInFlight) && typeof ctx.resume === "function") {
      try { await this.requestResume(ctx); } catch { return false; }
    }
    if (!this.disposed && ctx.state === "running" && this.friction === null && this.ambienceSource === null) {
      this.scheduleIdleSuspend();
    }
    return ctx.state === "running";
  }

  triggerSound(soundId: StudioFoleySoundId, params: StudioFoleyStrokeParams = {}): StudioFoleyTriggerResult {
    const profile = fillFoleySynthesisProfile(soundId, params, this.scratchProfile);
    const channel = profile.channel;
    if (this.disposed || this.muted) return { played: false, soundId, channel, effectiveGain: 0, profile: { ...profile }, reason: "muted" };
    const effectiveGain = profile.peakGain * this.channels[channel];
    if (effectiveGain <= 0.0005) return { played: false, soundId, channel, effectiveGain: 0, profile: { ...profile }, reason: "zero-gain" };
    const now = this.nowMs();
    const prevAt = this.lastTriggerAtMs.get(soundId);
    if (prevAt !== undefined && now - prevAt < this.minTriggerIntervalMs) {
      return { played: false, soundId, channel, effectiveGain, profile: { ...profile }, reason: "rate-limited" };
    }
    this.clearIdleSuspendTimer();
    const ctx = this.ensureContext();
    if (!ctx || !this.channelGains || ctx.state === "closed") {
      return { played: false, soundId, channel, effectiveGain, profile: { ...profile }, reason: "no-audio-context" };
    }
    if (ctx.state === "suspended" || this.suspendInFlight) {
      if (this.idleSuspended) {
        const pending = { soundId, params: { ...params } };
        if (params.phase === "drag") this.pendingDragWake = pending;
        else this.pendingContactWake = pending;
      }
      void this.requestResume(ctx);
      return { played: false, soundId, channel, effectiveGain: 0, profile: { ...profile }, reason: "suspended" };
    }
    this.lastTriggerAtMs.set(soundId, now);
    const feel = this.scratchFeel;
    feel.panNorm = params.panNorm ?? 0;
    feel.substrate = params.surfaceSubstrate ?? null;
    feel.pressure01 = clamp01(params.pressure01 ?? 0.56);
    feel.tilt01 = clamp01(params.tilt01 ?? 0.22);
    feel.gyroTiltDeg = params.gyroTiltDeg ?? 0;
    feel.stepDistancePx = params.stepDistancePx;
    feel.reversal01 = params.reversal01;
    try {
      if (params.phase === "drag" && profile.mode === "dual-formant-friction") {
        const texture = profile.noiseTexture;
        const poolKey = `${texture}:${profile.filterType}`;
        let voice = this.frictionPool.get(poolKey);
        if (this.friction && this.friction !== voice) this.friction.release();
        if (!voice || !voice.isLive()) {
          const buffer = this.ensureNoiseBuffer(ctx, texture);
          const variation = this.computeGrainVariation(soundId, STUDIO_FOLEY_NOISE_BUFFER_SEC, 0);
          const created = new StudioLiveFrictionVoice(ctx, this.channelGains[channel], buffer, profile, variation.offsetSec, () => {
            this.activeVoiceCleanups.delete(cleanup);
            if (this.frictionPool.get(poolKey) === created) this.frictionPool.delete(poolKey);
            if (this.friction === created) this.friction = null;
          }, feel.panNorm);
          const cleanup = () => created.dispose();
          this.activeVoiceCleanups.add(cleanup);
          this.frictionPool.set(poolKey, created);
          voice = created;
        }
        this.friction = voice;
        this.saveLastStrokeFeel(feel);
        voice.move(profile, clamp01(params.speed01 ?? 0.52), feel.panNorm, feel);
      } else {
        if (params.phase === "contact" && profile.mode === "dual-formant-friction") {
          this.saveLastStrokeFeel(feel);
          triggerDeskContactThump(ctx, this.channelGains[channel], { ...feel, registerCleanup: (fn) => this.trackCleanup(fn) });
        }
        this.synthesizeVoice(ctx, this.channelGains[channel], profile);
        if (this.friction === null) this.scheduleIdleSuspend();
      }
    } catch {
      return { played: false, soundId, channel, effectiveGain: 0, profile: { ...profile }, reason: "suspended" };
    }
    return { played: true, soundId, channel, effectiveGain, profile: { ...profile }, reason: "played" };
  }

  /** Undo/Redo/Panel Cut/Stamp/Tool Switch 전용 초단기(< 35ms) 종이 탭·펜 클릭 마이크로 Foley를 재생한다. */
  triggerUiMicroFoley(
    kind: StudioUiMicroFoleyKind,
    options: { readonly panNorm?: number; readonly intensity01?: number } = {},
  ): StudioUiMicroFoleyResult {
    const spec = STUDIO_UI_MICRO_FOLEY_SPECS[kind];
    if (this.disposed || this.muted) {
      return { played: false, kind, durationMs: spec.durationMs, effectiveGain: 0, reason: "muted" };
    }
    const uiGain = this.channels.ui;
    const effectiveGain = spec.peakGain * uiGain;
    if (effectiveGain <= 0.0005) {
      return { played: false, kind, durationMs: spec.durationMs, effectiveGain: 0, reason: "zero-gain" };
    }
    const now = this.nowMs();
    const prevAt = this.lastUiMicroTriggerAtMs.get(kind);
    if (prevAt !== undefined && now - prevAt < Math.max(24, this.minTriggerIntervalMs)) {
      return { played: false, kind, durationMs: spec.durationMs, effectiveGain, reason: "rate-limited" };
    }
    this.clearIdleSuspendTimer();
    const ctx = this.ensureContext();
    if (!ctx || !this.channelGains || ctx.state === "closed") {
      return { played: false, kind, durationMs: spec.durationMs, effectiveGain: 0, reason: "no-audio-context" };
    }
    if (ctx.state === "suspended" || this.suspendInFlight) {
      if (this.idleSuspended) this.pendingUiWake = { kind, options: { ...options } };
      void this.requestResume(ctx);
      return { played: false, kind, durationMs: spec.durationMs, effectiveGain: 0, reason: "suspended" };
    }
    this.lastUiMicroTriggerAtMs.set(kind, now);
    const buffer = this.ensureNoiseBuffer(ctx, "pink");
    const variation = this.computeGrainVariation("magnetic-detent", STUDIO_FOLEY_NOISE_BUFFER_SEC, spec.durationMs / 1000);
    const played = synthesizeStudioUiMicroFoley(ctx, this.channelGains.ui, buffer, kind, {
      panNorm: options.panNorm,
      intensity01: options.intensity01,
      bufferOffsetSec: variation.offsetSec,
      registerCleanup: (fn) => this.trackCleanup(fn),
    });
    if (played && this.friction === null) this.scheduleIdleSuspend();
    return {
      played,
      kind,
      durationMs: spec.durationMs,
      effectiveGain: played ? effectiveGain : 0,
      reason: played ? "played" : "suspended",
    };
  }

  endStroke(options?: { readonly emitLiftClick?: boolean; readonly panNorm?: number; readonly substrate?: StudioWritingSubstrateId | null }): void {
    this.pendingContactWake = null;
    this.pendingDragWake = null;
    const hadFeel = this.hasLastStrokeFeel;
    this.hasLastStrokeFeel = false;
    this.friction?.release();
    this.friction = null;
    if (options?.emitLiftClick && hadFeel && !this.disposed && !this.muted && this.ctx?.state === "running" && this.channelGains) {
      const snap = this.lastStrokeFeelSnapshot;
      triggerNibLiftClick(this.ctx, this.channelGains.foley, {
        ...snap, panNorm: options.panNorm ?? snap.panNorm, substrate: options.substrate ?? snap.substrate,
        registerCleanup: (fn) => this.trackCleanup(fn),
      });
    }
    this.scheduleIdleSuspend();
  }

  private saveLastStrokeFeel(feel: { panNorm: number; substrate: StudioWritingSubstrateId | null; pressure01: number; tilt01: number; gyroTiltDeg: number }): void {
    this.lastStrokeFeelSnapshot.panNorm = feel.panNorm;
    this.lastStrokeFeelSnapshot.substrate = feel.substrate;
    this.lastStrokeFeelSnapshot.pressure01 = feel.pressure01;
    this.lastStrokeFeelSnapshot.tilt01 = feel.tilt01;
    this.lastStrokeFeelSnapshot.gyroTiltDeg = feel.gyroTiltDeg;
    this.hasLastStrokeFeel = true;
  }

  private clearIdleSuspendTimer(): void {
    if (this.idleSuspendTimer !== null) {
      clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
  }

  private requestResume(ctx: AudioContext): Promise<void> {
    if (this.suspendInFlight) this.resumeAfterSuspend = true;
    if (this.resumePromise) return this.resumePromise;
    if (typeof ctx.resume !== "function") return Promise.resolve();
    const p = Promise.resolve(ctx.resume())
      .catch(() => undefined)
      .finally(() => {
        if (this.ctx !== ctx || this.resumePromise !== p) return;
        this.resumePromise = null;
        if (!this.suspendInFlight) this.flushIdleWake(ctx);
      });
    this.resumePromise = p;
    return p;
  }

  private flushIdleWake(ctx: AudioContext): void {
    const ui = this.pendingUiWake, contact = this.pendingContactWake, drag = this.pendingDragWake;
    this.pendingUiWake = null; this.pendingContactWake = null; this.pendingDragWake = null;
    if (this.disposed || this.ctx !== ctx || ctx.state !== "running") return;
    this.idleSuspended = false;
    if (!this.muted) {
      if (contact) this.triggerSound(contact.soundId, contact.params);
      if (drag) this.triggerSound(drag.soundId, drag.params);
      if (ui) this.triggerUiMicroFoley(ui.kind, ui.options);
    }
    if (this.friction === null && this.ambienceSource === null) this.scheduleIdleSuspend();
  }

  private scheduleIdleSuspend(): void {
    this.clearIdleSuspendTimer();
    if (this.disposed || this.ambienceSource !== null) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running" || typeof ctx.suspend !== "function") return;
    this.idleSuspendTimer = setTimeout(() => {
      this.idleSuspendTimer = null;
      if (this.disposed || this.friction !== null || this.ambienceSource !== null || this.suspendInFlight) return;
      const activeCtx = this.ctx;
      if (activeCtx && activeCtx.state === "running" && typeof activeCtx.suspend === "function") {
        this.suspendInFlight = true;
        this.idleSuspended = true;
        this.resumeAfterSuspend = false;
        void Promise.resolve(activeCtx.suspend())
          .catch(() => undefined)
          .finally(() => {
            if (this.ctx !== activeCtx) return;
            this.suspendInFlight = false;
            const shouldWake = !this.disposed && (this.resumeAfterSuspend || this.friction !== null || this.ambienceSource !== null);
            this.resumeAfterSuspend = false;
            if (shouldWake && activeCtx.state === "suspended" && typeof activeCtx.resume === "function") {
              void this.requestResume(activeCtx);
            } else if (shouldWake && activeCtx.state === "running" && !this.resumePromise) {
              this.flushIdleWake(activeCtx);
            }
          });
      }
    }, this.idleSuspendDelayMs);
  }

  private trackCleanup(fn: () => void): () => void {
    this.activeVoiceCleanups.add(fn);
    return () => { this.activeVoiceCleanups.delete(fn); };
  }

  startAmbience(): boolean {
    if (this.disposed || this.muted || this.channels.ambience <= 0) return false;
    this.clearIdleSuspendTimer();
    if (this.ambienceSource) {
      if (this.ctx && (this.ctx.state === "suspended" || this.suspendInFlight)) this.requestResume(this.ctx);
      return true;
    }
    const ctx = this.ensureContext();
    if (!ctx || !this.channelGains) return false;
    if (ctx.state === "suspended" || this.suspendInFlight) this.requestResume(ctx);
    const src = ctx.createBufferSource();
    src.buffer = this.ensureNoiseBuffer(ctx, "velvet");
    src.loopStart = 256 / ctx.sampleRate;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(320, ctx.currentTime);
    filter.Q.setValueAtTime(0.65, ctx.currentTime);
    src.connect(filter);
    filter.connect(this.channelGains.ambience);
    src.start(ctx.currentTime);
    this.ambienceSource = src;
    this.ambienceFilter = filter;
    return true;
  }

  stopAmbience(): void {
    for (const node of [this.ambienceSource, this.ambienceFilter]) {
      if (!node) continue;
      if ("stop" in node) { try { node.stop(); } catch { /* 이미 정지됨 */ } }
      try { node.disconnect(); } catch { /* 이미 해제됨 */ }
    }
    this.ambienceSource = null;
    this.ambienceFilter = null;
    if (this.friction === null) this.scheduleIdleSuspend();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearIdleSuspendTimer();
    this.resumePromise = null;
    this.suspendInFlight = false;
    this.resumeAfterSuspend = false;
    this.idleSuspended = false;
    this.pendingUiWake = null; this.pendingContactWake = null; this.pendingDragWake = null;
    this.stopAmbience();
    this.frictionPool.clear();
    for (const cleanupVoice of [...this.activeVoiceCleanups]) cleanupVoice();
    this.activeVoiceCleanups.clear();
    this.lastTriggerAtMs.clear();
    this.lastUiMicroTriggerAtMs.clear();
    const busNodes: readonly (AudioNode | null)[] = [
      ...(this.channelGains ? Object.values(this.channelGains) : []),
      this.roomSendGain, this.roomConvolver, this.roomReturnFilter, this.masterGain, this.limiterNode,
    ];
    for (const node of busNodes) {
      if (!node) continue;
      try { node.disconnect(); } catch { /* 이미 해제됨 */ }
    }
    this.channelGains = null;
    this.roomSendGain = null;
    this.roomConvolver = null;
    this.roomReturnFilter = null;
    this.masterGain = null;
    this.limiterNode = null;
    if (this.ctx && typeof this.ctx.close === "function") void Promise.resolve(this.ctx.close()).catch(() => undefined);
    this.ctx = null;
    this.noiseBuffers.clear();
    this.friction = null;
    this.hasLastStrokeFeel = false;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const created = this.contextFactory();
    if (!created) return null;
    this.ctx = created;

    const master = created.createGain();
    const foley = created.createGain();
    const ui = created.createGain();
    const ambience = created.createGain();
    foley.connect(master);
    ui.connect(master);
    ambience.connect(master);

    if (typeof created.createConvolver === "function") {
      try {
        const convolver = created.createConvolver();
        const sr = Math.max(8000, created.sampleRate || 44100);
        const irSamples = synthesizeAtelierRoomImpulseResponse(sr);
        const irBuffer = created.createBuffer(1, irSamples.length, sr);
        irBuffer.getChannelData(0).set(irSamples);
        convolver.buffer = irBuffer;
        const roomSend = created.createGain();
        setParamSafe(roomSend.gain, 0.18, created.currentTime);
        const roomReturn = created.createBiquadFilter();
        roomReturn.type = "lowpass";
        setParamSafe(roomReturn.frequency, 3600, created.currentTime);
        setParamSafe(roomReturn.Q, 0.7, created.currentTime);
        foley.connect(roomSend);
        ui.connect(roomSend);
        roomSend.connect(convolver);
        convolver.connect(roomReturn);
        roomReturn.connect(master);
        this.roomSendGain = roomSend;
        this.roomConvolver = convolver;
        this.roomReturnFilter = roomReturn;
      } catch { /* mock/제한 환경 드라이 버스 유지 */ }
    }

    let wiredLimiter = false;
    if (typeof created.createDynamicsCompressor === "function") {
      try {
        const limiter = created.createDynamicsCompressor();
        const t = created.currentTime;
        setParamSafe(limiter.threshold, -12, t);
        setParamSafe(limiter.knee, 18, t);
        setParamSafe(limiter.ratio, 8, t);
        setParamSafe(limiter.attack, 0.003, t);
        setParamSafe(limiter.release, 0.12, t);
        master.connect(limiter);
        limiter.connect(created.destination);
        this.limiterNode = limiter;
        wiredLimiter = true;
      } catch { wiredLimiter = false; }
    }
    if (!wiredLimiter) master.connect(created.destination);

    this.masterGain = master;
    this.channelGains = { foley, ui, ambience };
    this.syncGainNodes();
    return created;
  }

  private syncGainNodes(): void {
    if (!this.ctx || !this.masterGain || !this.channelGains) return;
    const t = Number.isFinite(this.ctx.currentTime) ? this.ctx.currentTime : 0;
    setParamSmooth(this.masterGain.gain, this.muted ? 0 : 1, t, 0.01);
    setParamSmooth(this.channelGains.foley.gain, perceptualVolumeCurve(this.channels.foley), t, 0.014);
    setParamSmooth(this.channelGains.ui.gain, perceptualVolumeCurve(this.channels.ui), t, 0.014);
    setParamSmooth(this.channelGains.ambience.gain, perceptualVolumeCurve(this.channels.ambience) * 0.25, t, 0.024);
  }

  private ensureNoiseBuffer(ctx: AudioContext, texture: StudioFoleyNoiseTexture): AudioBuffer {
    const cached = this.noiseBuffers.get(texture);
    if (cached) return cached;
    const sampleRate = Math.max(8000, ctx.sampleRate || 44100);
    const length = Math.round(sampleRate * STUDIO_FOLEY_NOISE_BUFFER_SEC);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    fillTextureNoiseBuffer(buffer.getChannelData(0), texture, NOISE_SEEDS[texture], sampleRate);
    this.noiseBuffers.set(texture, buffer);
    return buffer;
  }

  private computeGrainVariation(soundId: StudioFoleySoundId, bufferDurSec: number, grainDurSec: number): GrainVariation {
    this.grainSequence = (this.grainSequence + 1) >>> 0;
    let h = (Math.imul(this.grainSequence, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
    for (let i = 0; i < soundId.length; i += 1) h = Math.imul(h ^ soundId.charCodeAt(i), 0x27d4eb2d) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;

    // 황금비 라운드-로빈 + 결정론적 해시 섭동으로 연속 그레인 간 오프셋 겹침·offset=0 반복 제거
    const usableSpan = Math.max(0, bufferDurSec - grainDurSec - 0.08);
    const goldenPos = (this.grainSequence * 0.6180339887498949 + (h & 0xffff) / 655360) % 1;
    const offsetSec = usableSpan > 0 ? goldenPos * usableSpan : 0;
    const u1 = (h & 0xff) / 127.5 - 1;
    const u2 = ((h >>> 8) & 0xff) / 127.5 - 1;
    const u3 = ((h >>> 16) & 0xff) / 127.5 - 1;
    const u4 = ((h >>> 24) & 0xff) / 127.5 - 1;
    return {
      offsetSec,
      pitchRate: 1 + u1 * 0.032,
      formantScale: 1 + u2 * 0.035,
      qScale: 1 + u3 * 0.04,
      gainJitter: 1 + u4 * 0.045,
      stickSlipPhaseRad: ((h >>> 24) / 256) * Math.PI * 2,
    };
  }

  private scheduleGrainEnvelope(env: GainNode, startTime: number, profile: StudioFoleySynthesisProfile, variation: GrainVariation): void {
    const dur = profile.durationSec;
    const peak = clamp(profile.peakGain * variation.gainJitter, 0.001, 1);
    const curve = buildRaisedCosineStickSlipEnvelope(
      peak, dur, profile.attackRatio, profile.releaseRatio,
      profile.stickSlipRateHz, profile.stickSlipDepth01, variation.stickSlipPhaseRad,
    );
    if (typeof env.gain.setValueCurveAtTime === "function") {
      try { env.gain.setValueCurveAtTime(curve, startTime, dur); return; } catch { /* 선형 폴백 */ }
    }
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + dur * profile.attackRatio);
    const midIdx = Math.min(curve.length - 2, Math.max(1, Math.round(curve.length * 0.56)));
    env.gain.linearRampToValueAtTime(Math.max(0.0002, curve[midIdx] ?? peak * 0.85), startTime + dur * 0.56);
    env.gain.linearRampToValueAtTime(Math.max(0.0002, peak * 0.72), startTime + dur * (1 - profile.releaseRatio));
    env.gain.linearRampToValueAtTime(0.0001, startTime + dur);
  }

  private synthesizeVoice(ctx: AudioContext, destination: GainNode, profile: StudioFoleySynthesisProfile): void {
    const startTime = ctx.currentTime;
    const endTime = startTime + profile.durationSec;
    const buffer = profile.mode !== "tone-sweep" ? this.ensureNoiseBuffer(ctx, profile.noiseTexture) : null;
    const variation = this.computeGrainVariation(profile.soundId, STUDIO_FOLEY_NOISE_BUFFER_SEC, profile.durationSec);

    const env = ctx.createGain();
    this.scheduleGrainEnvelope(env, startTime, profile, variation);
    env.connect(destination);

    const ownedNodes = new Set<AudioNode>([env]);
    const safeDisconnect = (node: AudioNode | null | undefined): void => {
      if (!node || !ownedNodes.has(node)) return;
      ownedNodes.delete(node);
      try { node.disconnect(); } catch { /* 이미 해제됨 */ }
    };

    let pendingSources = 0;
    let voiceCleaned = false;
    const cleanupVoice = (): void => {
      if (voiceCleaned) return;
      voiceCleaned = true;
      this.activeVoiceCleanups.delete(cleanupVoice);
      for (const node of [...ownedNodes]) safeDisconnect(node);
    };
    const onSourceEnded = (sourceNodes: readonly AudioNode[]): void => {
      for (const node of sourceNodes) safeDisconnect(node);
      pendingSources = Math.max(0, pendingSources - 1);
      if (pendingSources === 0) cleanupVoice();
    };
    this.activeVoiceCleanups.add(cleanupVoice);

    if (buffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      setParamSafe(noise.playbackRate, variation.pitchRate, startTime);

      const primaryFilter = ctx.createBiquadFilter();
      primaryFilter.type = profile.filterType;
      primaryFilter.frequency.setValueAtTime(clamp(profile.baseFrequencyHz * variation.formantScale, 60, 12000), startTime);
      primaryFilter.frequency.exponentialRampToValueAtTime(clamp(profile.endFrequencyHz * variation.formantScale, 60, 12000), endTime);
      primaryFilter.Q.setValueAtTime(clamp(profile.filterQ * variation.qScale, 0.5, 9), startTime);

      noise.connect(primaryFilter);
      primaryFilter.connect(env);
      const voiceChain: AudioNode[] = [noise, primaryFilter];
      ownedNodes.add(noise);
      ownedNodes.add(primaryFilter);

      if (profile.mode === "dual-formant-friction" && profile.bodyFrequencyHz !== null && profile.bodyFilterQ !== null && profile.bodyGainRatio > 0.01) {
        const bodyFilter = ctx.createBiquadFilter();
        bodyFilter.type = "bandpass";
        const bodyHz = clamp(profile.bodyFrequencyHz * variation.formantScale, 80, 6000);
        bodyFilter.frequency.setValueAtTime(bodyHz, startTime);
        bodyFilter.frequency.exponentialRampToValueAtTime(Math.max(70, bodyHz * 0.9), endTime);
        bodyFilter.Q.setValueAtTime(clamp(profile.bodyFilterQ * variation.qScale, 0.6, 8), startTime);
        const bodyGain = ctx.createGain();
        bodyGain.gain.setValueAtTime(profile.bodyGainRatio, startTime);
        noise.connect(bodyFilter);
        bodyFilter.connect(bodyGain);
        bodyGain.connect(env);
        voiceChain.push(bodyFilter, bodyGain);
        ownedNodes.add(bodyFilter);
        ownedNodes.add(bodyGain);
      }

      pendingSources += 1;
      noise.onended = () => { noise.onended = null; onSourceEnded(voiceChain); };
      noise.start(startTime, variation.offsetSec);
      noise.stop(endTime + 0.012);
    }

    // 오실레이터는 UI 촉각음에만 순수 sine 감쇠파로 사용(드로잉 매체 raw triangle 버즈 0)
    if (profile.mode === "tone-sweep" || profile.mode === "latch-transient" || profile.mode === "dual-noise-tone") {
      const osc = ctx.createOscillator();
      const toneGain = ctx.createGain();
      osc.type = "sine";
      const startHz = Math.max(60, profile.harmonicHz ?? profile.baseFrequencyHz);
      const stopHz = Math.max(60, profile.mode === "tone-sweep" ? profile.endFrequencyHz : startHz * 0.72);
      osc.frequency.setValueAtTime(startHz, startTime);
      osc.frequency.exponentialRampToValueAtTime(stopHz, endTime);
      toneGain.gain.setValueAtTime(profile.mode === "tone-sweep" ? 1 : 0.34, startTime);
      osc.connect(toneGain);
      toneGain.connect(env);
      ownedNodes.add(osc);
      ownedNodes.add(toneGain);
      pendingSources += 1;
      osc.onended = () => { osc.onended = null; onSourceEnded([osc, toneGain]); };
      osc.start(startTime);
      osc.stop(endTime + 0.012);
    }

    if (pendingSources === 0) cleanupVoice();
  }
}

export function createStudioFoleyAudioEngine(options: StudioFoleyAudioEngineOptions = {}): StudioFoleyAudioEngine {
  return new StudioFoleyAudioEngine(options);
}
