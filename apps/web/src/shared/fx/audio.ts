import { createAudioBgmEngine, type BgmPlaylistEntry, type BgmTrackMeta } from "./audio-bgm-engine";
import { BGM_PRESETS } from "./audio-bgm-presets";
import { createBgmBusNode, createSfxBusNode } from "./audio-buses";
import { createColdAudioUnlockCoordinator } from "./audio-cold-unlock";
import {
  BGM_KEY,
  BGM_VOL_KEY,
  MUTE_KEY,
  SFX_KEY,
  VOL_KEY,
  clamp01,
  hasWindow,
  readStoredBool,
  readStoredNumber,
  writeStoredBool,
  writeStoredNumber,
} from "./audio-persistence";
import { renderUiSfxRecipe, type SfxName } from "./audio-sfx-recipes";

export { BGM_PRESETS } from "./audio-bgm-presets";
export type { BgmPreset } from "./audio-bgm-synth";
export type { BgmPlaylistEntry } from "./audio-bgm-engine";
export {
  SFX_NAMES,
  isSfxName,
  nextUiSfxVariation,
  renderUiSfxRecipe,
  resetUiSfxVariationState,
  type SfxName,
  type UiSfxVariation,
} from "./audio-sfx-recipes";

/**
 * @/shared/fx/audio — 브라우저용 isomorphic 오디오 엔진.
 *
 * 설계 원칙
 * - 하이브리드 오디오: SFX와 폴백 BGM은 Web Audio로 합성하고, 앱이 등록한 라이선스 음원은
 *   호스티드 플레이리스트로 재생한다.
 * - 단일 lazy AudioContext + graceful no-op(SSR·비브라우저·autoplay 정책 준수).
 */

type AudioContextCtor = typeof AudioContext;

let cachedContext: AudioContext | null = null;
let contextUnavailable = false;

const resolveAudioContextCtor = (): AudioContextCtor | null => {
  if (typeof window === "undefined") return null;
  const candidate =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return typeof candidate === "function" ? candidate : null;
};

const getAudioContext = (): AudioContext | null => {
  if (cachedContext) return cachedContext;
  if (contextUnavailable) return null;
  const Ctor = resolveAudioContextCtor();
  if (!Ctor) {
    contextUnavailable = true;
    return null;
  }
  try {
    cachedContext = new Ctor();
    return cachedContext;
  } catch {
    contextUnavailable = true;
    return null;
  }
};

const audioNow = (): number => {
  const ctx = getAudioContext();
  return ctx ? ctx.currentTime : 0;
};

const coldUnlock = createColdAudioUnlockCoordinator();

export const resumeAudio = (): Promise<void> =>
  coldUnlock.resumeAsync(
    () => cachedContext,
    () => contextUnavailable,
    getAudioContext,
  );

const MASTER_CEILING = 0.55;
const DEFAULT_VOLUME = 0.55;
const DEFAULT_BGM_VOLUME = 0.48;

let masterGain: GainNode | null = null;
let sfxBus: GainNode | null = null;
let bgmBus: GainNode | null = null;
let userVolume = 1;
let bgmUserVolume = DEFAULT_BGM_VOLUME;
let muted = false;

const targetMasterGain = (): number => (muted ? 0 : MASTER_CEILING * userVolume);
const targetBgmGain = (): number => bgmUserVolume;

const ensureMasterGain = (ctx: AudioContext): GainNode => {
  if (masterGain) return masterGain;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(targetMasterGain(), ctx.currentTime);
  gain.connect(ctx.destination);
  masterGain = gain;
  return gain;
};

const ensureSfxBus = (ctx: AudioContext): GainNode => {
  if (sfxBus) return sfxBus;
  sfxBus = createSfxBusNode(ctx, ensureMasterGain(ctx));
  return sfxBus;
};

const ensureBgmBus = (ctx: AudioContext): GainNode => {
  if (bgmBus) return bgmBus;
  bgmBus = createBgmBusNode(ctx, ensureMasterGain(ctx), targetBgmGain());
  return bgmBus;
};

const applyMasterGain = (): void => {
  const ctx = getAudioContext();
  if (!ctx || !masterGain) return;
  try {
    const now = ctx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
    masterGain.gain.linearRampToValueAtTime(targetMasterGain(), now + 0.08);
  } catch {
    // 무시.
  }
};

const applyBgmGain = (): void => {
  const ctx = getAudioContext();
  if (!ctx || !bgmBus) return;
  try {
    const now = ctx.currentTime;
    bgmBus.gain.cancelScheduledValues(now);
    bgmBus.gain.setValueAtTime(Math.max(0.0001, bgmBus.gain.value), now);
    bgmBus.gain.linearRampToValueAtTime(targetBgmGain(), now + 0.12);
  } catch {
    // 무시.
  }
};

const playSfxNow = (ctx: AudioContext, name: SfxName, volume: number): void => {
  try {
    const master = ensureSfxBus(ctx);
    const now = Math.max(ctx.currentTime, 0) + 0.001;
    if (volume >= 1) {
      renderUiSfxRecipe(name, ctx, master, now);
    } else {
      const scaled = ctx.createGain();
      scaled.gain.setValueAtTime(clamp01(volume), ctx.currentTime);
      scaled.connect(master);
      renderUiSfxRecipe(name, ctx, scaled, now);
    }
  } catch {
    // 합성 실패는 조용히 무시 — UI 흐름을 막지 않아요.
  }
};

export const playSfx = (name: SfxName, volume = 1): void => {
  coldUnlock.scheduleOrPlaySfx(
    () => cachedContext,
    () => contextUnavailable,
    () => state.sfxEnabled && !muted,
    getAudioContext,
    (ctx) => playSfxNow(ctx, name, volume),
  );
};

export interface AudioState {
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  muted: boolean;
  volume: number;
  bgmVolume: number;
  currentMood: string;
  currentMoodId: string;
  currentTrackArtist: string;
  currentTrackCreditUrl: string;
}

export type AudioStateListener = (state: AudioState) => void;

const initialMuted = readStoredBool(MUTE_KEY) ?? false;
const initialVolume = clamp01(readStoredNumber(VOL_KEY) ?? DEFAULT_VOLUME);
const initialBgmVolume = clamp01(readStoredNumber(BGM_VOL_KEY) ?? DEFAULT_BGM_VOLUME);
muted = initialMuted;
userVolume = initialVolume;
bgmUserVolume = initialBgmVolume;

const state: AudioState = {
  sfxEnabled: readStoredBool(SFX_KEY) ?? false,
  bgmEnabled: readStoredBool(BGM_KEY) ?? false,
  muted: initialMuted,
  volume: initialVolume,
  bgmVolume: initialBgmVolume,
  currentMood: BGM_PRESETS[0]?.name ?? "",
  currentMoodId: BGM_PRESETS[0]?.id ?? "",
  currentTrackArtist: "",
  currentTrackCreditUrl: "",
};

const listeners = new Set<AudioStateListener>();
let pausedByVisibility = false;
let wired = false;
let cachedSnapshot: AudioState = { ...state };

const snapshot = (): AudioState => cachedSnapshot;

const emit = (): void => {
  const snap: AudioState = { ...state };
  cachedSnapshot = snap;
  listeners.forEach((listener) => {
    try {
      listener(snap);
    } catch {
      // 한 구독자 오류가 다른 구독자/엔진을 막지 않도록.
    }
  });
};

const syncTrackMeta = (meta: BgmTrackMeta): void => {
  if (
    state.currentMood !== meta.currentMood ||
    state.currentMoodId !== meta.currentMoodId ||
    state.currentTrackArtist !== meta.currentTrackArtist ||
    state.currentTrackCreditUrl !== meta.currentTrackCreditUrl
  ) {
    state.currentMood = meta.currentMood;
    state.currentMoodId = meta.currentMoodId;
    state.currentTrackArtist = meta.currentTrackArtist;
    state.currentTrackCreditUrl = meta.currentTrackCreditUrl;
    emit();
  }
};

const bgmEngine = createAudioBgmEngine({
  getAudioContext,
  audioNow,
  resumeAudio,
  ensureMasterGain,
  ensureBgmBus,
  syncTrackMeta,
});

const ensureWired = (): void => {
  if (wired || !hasWindow()) return;
  wired = true;
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        if (state.bgmEnabled && bgmEngine.anyBgmPlaying()) {
          pausedByVisibility = true;
          bgmEngine.stop();
        }
      } else if (document.visibilityState === "visible") {
        if (pausedByVisibility && state.bgmEnabled) {
          pausedByVisibility = false;
          bgmEngine.start();
        }
        pausedByVisibility = false;
      }
    });
  }
};

export const getAudioState = (): AudioState => snapshot();

export const onAudioStateChange = (listener: AudioStateListener): (() => void) => {
  ensureWired();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const isSfxEnabled = (): boolean => state.sfxEnabled;
export const isBgmEnabled = (): boolean => state.bgmEnabled;

export const setSfxEnabled = (enabled: boolean): void => {
  ensureWired();
  if (state.sfxEnabled === enabled) return;
  state.sfxEnabled = enabled;
  writeStoredBool(SFX_KEY, enabled);
  emit();
};

export const setBgmEnabled = (enabled: boolean): void => {
  ensureWired();
  if (state.bgmEnabled === enabled) {
    if (enabled && !bgmEngine.anyBgmPlaying()) bgmEngine.start();
    if (!enabled && bgmEngine.anyBgmPlaying()) bgmEngine.stop();
    return;
  }
  state.bgmEnabled = enabled;
  writeStoredBool(BGM_KEY, enabled);
  pausedByVisibility = false;
  if (enabled) bgmEngine.start();
  else bgmEngine.stop();
  emit();
};

export const bgmPlay = (): void => setBgmEnabled(true);
export const bgmPause = (): void => setBgmEnabled(false);

export const bgmToggle = (): boolean => {
  setBgmEnabled(!state.bgmEnabled);
  return state.bgmEnabled;
};

export const bgmNext = (): void => {
  ensureWired();
  bgmEngine.next();
};

export const bgmSetMood = (moodId: string): void => {
  ensureWired();
  bgmEngine.setMood(moodId);
};

export const getCurrentMoodName = (): string => state.currentMood;
export const isBgmPlaying = (): boolean => bgmEngine.anyBgmPlaying();

export const suspendBgmForContext = (reason: string): void => {
  bgmEngine.suspend(reason);
};

export const resumeBgmForContext = (reason: string): void => {
  const visible = typeof document === "undefined" || document.visibilityState !== "hidden";
  bgmEngine.resume(reason, visible && state.bgmEnabled);
};

export const isBgmSuspended = (): boolean => !bgmEngine.isAllowed();

export const registerBgmPlaylist = (tracks: ReadonlyArray<string | BgmPlaylistEntry>): void => {
  ensureWired();
  bgmEngine.registerPlaylist(tracks, state.bgmEnabled);
};

export const getBgmPlaylistSize = (): number => bgmEngine.getPlaylistSize();

export const setMuted = (value: boolean): void => {
  ensureWired();
  if (muted === value) return;
  muted = value;
  state.muted = value;
  writeStoredBool(MUTE_KEY, value);
  applyMasterGain();
  emit();
};

export const toggleMuted = (): boolean => {
  setMuted(!muted);
  return muted;
};

export const isMuted = (): boolean => muted;

export const setMasterVolume = (volume: number): void => {
  ensureWired();
  const next = clamp01(volume);
  if (userVolume === next) return;
  userVolume = next;
  state.volume = next;
  writeStoredNumber(VOL_KEY, next);
  applyMasterGain();
  emit();
};

export const getMasterVolume = (): number => userVolume;

export const setBgmVolume = (volume: number): void => {
  ensureWired();
  const next = clamp01(volume);
  if (bgmUserVolume === next) return;
  bgmUserVolume = next;
  state.bgmVolume = next;
  writeStoredNumber(BGM_VOL_KEY, next);
  applyBgmGain();
  emit();
};

export const getBgmVolume = (): number => bgmUserVolume;

let pausedForAd = false;
let bgmWasPlayingBeforeAd = false;

export const pauseAudioForAd = (): void => {
  if (pausedForAd) return;
  pausedForAd = true;
  ensureWired();

  bgmWasPlayingBeforeAd = state.bgmEnabled && bgmEngine.anyBgmPlaying();
  if (bgmWasPlayingBeforeAd) bgmEngine.stop();
  bgmEngine.pausePlaylistElement();

  const ctx = getAudioContext();
  if (ctx && ctx.state === "running") {
    void ctx.suspend().catch(() => {});
  }
};

export const resumeAudioAfterAd = (): void => {
  if (!pausedForAd) return;
  pausedForAd = false;

  const ctx = getAudioContext();
  if (ctx && ctx.state === "suspended") {
    void ctx.resume()
      .then(() => {
        if (pausedForAd) return;
        if (bgmWasPlayingBeforeAd && state.bgmEnabled) {
          bgmEngine.start();
          bgmEngine.resumePlaylistElement();
        }
      })
      .catch(() => {
        if (pausedForAd) return;
        if (bgmWasPlayingBeforeAd && state.bgmEnabled) bgmEngine.start();
      });
  } else if (!pausedForAd && bgmWasPlayingBeforeAd && state.bgmEnabled) {
    bgmEngine.start();
    bgmEngine.resumePlaylistElement();
  }
};
