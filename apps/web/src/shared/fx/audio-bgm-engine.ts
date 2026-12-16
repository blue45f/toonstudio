import { BGM_PRESETS } from "./audio-bgm-presets";
import { barDuration, type BgmPreset } from "./audio-bgm-synth";
import { labelFromUrl } from "./audio-persistence";
import { releasePlaylistMedia } from "./playlist-media-release";

/** registerBgmPlaylist 입력 항목 — URL 문자열 또는 크레딧 메타 포함 객체. */
export interface BgmPlaylistEntry {
  url: string;
  label?: string;
  /** (선택) 아티스트명 — UI 크레딧 표기용. */
  artist?: string;
  /** (선택) 원본 출처/크레딧 링크. */
  creditUrl?: string;
}

export interface BgmTrackMeta {
  currentMood: string;
  currentMoodId: string;
  currentTrackArtist: string;
  currentTrackCreditUrl: string;
}

export interface AudioBgmEngineHost {
  readonly getAudioContext: () => AudioContext | null;
  readonly audioNow: () => number;
  readonly resumeAudio: () => Promise<void>;
  readonly ensureMasterGain: (ctx: AudioContext) => GainNode;
  readonly ensureBgmBus: (ctx: AudioContext) => GainNode;
  readonly syncTrackMeta: (meta: BgmTrackMeta) => void;
}

interface ActivePreset {
  preset: BgmPreset;
  out: GainNode;
  nextBarAt: number;
  bar: number;
}

interface PlaylistTrack {
  url: string;
  label: string;
  artist?: string;
  creditUrl?: string;
}

interface PlaylistVoice {
  el: HTMLAudioElement;
  node: GainNode;
  src: MediaElementAudioSourceNode | null;
}

const PRESET_DURATION_S = 75;
const FADE_S = 2.5;
const SCHEDULE_AHEAD_S = 1.5;
const SCHEDULER_INTERVAL_MS = 250;

export function createAudioBgmEngine(host: AudioBgmEngineHost) {
  let active: ActivePreset | null = null;
  let schedulerTimer: ReturnType<typeof setInterval> | null = null;
  let rotationTimer: ReturnType<typeof setTimeout> | null = null;
  let presetIndex = 0;
  let bgmPlaying = false;
  let playlist: PlaylistTrack[] = [];
  let playlistIndex = 0;
  let playlistVoice: PlaylistVoice | null = null;
  let playlistPlaying = false;
  const bgmSuspensionReasons = new Set<string>();

  const usingPlaylist = (): boolean => playlist.length > 0;
  const isBgmContextAllowed = (): boolean => bgmSuspensionReasons.size === 0;
  const normalizeIndex = (index: number): number =>
    ((index % BGM_PRESETS.length) + BGM_PRESETS.length) % BGM_PRESETS.length;

  const getTrackMeta = (nameOverride?: string): BgmTrackMeta => {
    const usingList = usingPlaylist();
    const currentMood = nameOverride ?? (usingList ? (playlist[playlistIndex]?.label ?? "") : (BGM_PRESETS[presetIndex]?.name ?? ""));
    return {
      currentMood,
      currentMoodId: usingList ? `playlist:${playlistIndex}` : (BGM_PRESETS[presetIndex]?.id ?? ""),
      currentTrackArtist: usingList ? (playlist[playlistIndex]?.artist ?? "") : "",
      currentTrackCreditUrl: usingList ? (playlist[playlistIndex]?.creditUrl ?? "") : "",
    };
  };

  const emitTrackName = (name: string): void => host.syncTrackMeta(getTrackMeta(name));

  const createPresetOut = (ctx: AudioContext): GainNode => {
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, ctx.currentTime);
    out.connect(host.ensureBgmBus(ctx));
    return out;
  };

  const runScheduler = (): void => {
    const ctx = host.getAudioContext();
    if (!ctx || !active) return;
    const horizon = ctx.currentTime + SCHEDULE_AHEAD_S;
    let guard = 0;
    while (active.nextBarAt < horizon && guard < 16) {
      const { preset, out, nextBarAt, bar } = active;
      try {
        preset.schedule({ ctx, out, startAt: nextBarAt, beatDuration: preset.beatDuration, beats: preset.beatsPerBar, bar });
      } catch {
        // 한 묶음 합성 실패는 무시.
      }
      active.nextBarAt = nextBarAt + barDuration(preset);
      active.bar = bar + 1;
      guard += 1;
    }
  };

  const fadeOutAndDispose = (entry: ActivePreset): void => {
    const ctx = host.getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    try {
      entry.out.gain.cancelScheduledValues(now);
      entry.out.gain.setValueAtTime(Math.max(0.0002, entry.out.gain.value), now);
      entry.out.gain.exponentialRampToValueAtTime(0.0001, now + FADE_S);
    } catch {
      // 무시.
    }
    setTimeout(() => {
      try {
        entry.out.disconnect();
      } catch {
        // 무시.
      }
    }, (FADE_S + 4) * 1000);
  };

  const startPreset = (index: number): void => {
    const ctx = host.getAudioContext();
    if (!ctx) return;
    presetIndex = normalizeIndex(index);
    const preset = BGM_PRESETS[presetIndex];
    if (!preset) return;

    const out = createPresetOut(ctx);
    const startAt = Math.max(host.audioNow(), ctx.currentTime) + 0.05;
    try {
      out.gain.setValueAtTime(0.0001, startAt);
      out.gain.exponentialRampToValueAtTime(1, startAt + FADE_S);
    } catch {
      // 무시.
    }
    active = { preset, out, nextBarAt: startAt, bar: 0 };
    emitTrackName(preset.name);
    runScheduler();
    if (!schedulerTimer) schedulerTimer = setInterval(runScheduler, SCHEDULER_INTERVAL_MS);
    if (rotationTimer) clearTimeout(rotationTimer);
    rotationTimer = setTimeout(() => {
      if (bgmPlaying) advance(1);
    }, PRESET_DURATION_S * 1000);
  };

  const advance = (delta: number): void => {
    if (!host.getAudioContext()) return;
    const previous = active;
    startPreset(presetIndex + delta);
    if (previous) fadeOutAndDispose(previous);
  };

  const engineStart = (): void => {
    if (!isBgmContextAllowed()) return;
    const ctx = host.getAudioContext();
    if (!ctx) return;
    void host.resumeAudio();
    host.ensureMasterGain(ctx);
    if (bgmPlaying) return;
    bgmPlaying = true;
    startPreset(presetIndex);
  };

  const engineStop = (): void => {
    bgmPlaying = false;
    if (schedulerTimer) { clearInterval(schedulerTimer); schedulerTimer = null; }
    if (rotationTimer) { clearTimeout(rotationTimer); rotationTimer = null; }
    if (active) { fadeOutAndDispose(active); active = null; }
  };

  const disposePlaylistVoice = (voice: PlaylistVoice): void => {
    const ctx = host.getAudioContext();
    try {
      if (ctx) {
        const now = ctx.currentTime;
        voice.node.gain.cancelScheduledValues(now);
        voice.node.gain.setValueAtTime(Math.max(0.0002, voice.node.gain.value), now);
        voice.node.gain.exponentialRampToValueAtTime(0.0001, now + FADE_S);
      }
    } catch {
      // 무시.
    }
    setTimeout(() => {
      try {
        releasePlaylistMedia(voice.el);
        voice.src?.disconnect();
        voice.node.disconnect();
      } catch {
        // 무시.
      }
    }, (FADE_S + 1) * 1000);
  };

  const startPlaylistTrack = (index: number): void => {
    const ctx = host.getAudioContext();
    if (!ctx || playlist.length === 0) return;
    playlistIndex = ((index % playlist.length) + playlist.length) % playlist.length;
    const track = playlist[playlistIndex];
    if (!track) return;

    let el: HTMLAudioElement;
    try { el = new Audio(track.url); } catch { return; }
    el.crossOrigin = "anonymous";
    el.preload = "auto";
    el.loop = false;

    const node = ctx.createGain();
    node.gain.setValueAtTime(0.0001, ctx.currentTime);
    node.connect(host.ensureBgmBus(ctx));

    const src = ((): MediaElementAudioSourceNode | null => {
      try {
        const created = ctx.createMediaElementSource(el);
        created.connect(node);
        return created;
      } catch {
        return null;
      }
    })();

    const voice: PlaylistVoice = { el, node, src };
    playlistVoice = voice;
    emitTrackName(track.label);

    const fallbackToProcedural = () => {
      if (!playlistPlaying || playlistVoice !== voice) return;
      playlistPlaying = false;
      playlistVoice = null;
      disposePlaylistVoice(voice);
      engineStart();
    };

    try {
      node.gain.setValueAtTime(0.0001, ctx.currentTime);
      node.gain.exponentialRampToValueAtTime(1, ctx.currentTime + FADE_S);
    } catch {
      // 무시.
    }
    el.addEventListener("ended", () => {
      if (playlistPlaying && playlistVoice === voice) advancePlaylist(1);
    }, { once: true });
    el.addEventListener("error", fallbackToProcedural, { once: true });
    void el.play().catch((error: unknown) => {
      if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError")) return;
      fallbackToProcedural();
    });
  };

  const advancePlaylist = (delta: number): void => {
    if (!host.getAudioContext() || playlist.length === 0) return;
    const previous = playlistVoice;
    startPlaylistTrack(playlistIndex + delta);
    if (previous) disposePlaylistVoice(previous);
  };

  const playlistStart = (): void => {
    if (!isBgmContextAllowed()) return;
    const ctx = host.getAudioContext();
    if (!ctx || playlist.length === 0) return;
    void host.resumeAudio();
    host.ensureMasterGain(ctx);
    if (playlistPlaying) return;
    playlistPlaying = true;
    startPlaylistTrack(playlistIndex);
  };

  const playlistStop = (): void => {
    playlistPlaying = false;
    if (playlistVoice) {
      disposePlaylistVoice(playlistVoice);
      playlistVoice = null;
    }
  };

  const start = (): void => {
    if (!isBgmContextAllowed()) return;
    if (usingPlaylist()) playlistStart();
    else engineStart();
  };

  const stop = (): void => {
    if (playlistPlaying) playlistStop();
    if (bgmPlaying) engineStop();
  };

  const anyBgmPlaying = (): boolean => bgmPlaying || playlistPlaying;

  return {
    getTrackMeta,
    start,
    stop,
    anyBgmPlaying,
    isAllowed: isBgmContextAllowed,
    suspend: (reason: string): boolean => {
      const normalized = reason.trim();
      if (!normalized || bgmSuspensionReasons.has(normalized)) return false;
      const wasAllowed = isBgmContextAllowed();
      bgmSuspensionReasons.add(normalized);
      if (wasAllowed && anyBgmPlaying()) stop();
      return true;
    },
    resume: (reason: string, shouldRestart: boolean): boolean => {
      const normalized = reason.trim();
      if (!normalized || !bgmSuspensionReasons.delete(normalized)) return false;
      if (isBgmContextAllowed() && shouldRestart) start();
      return true;
    },
    next: (): void => {
      if (usingPlaylist()) {
        if (!playlistPlaying) {
          playlistIndex = (playlistIndex + 1) % playlist.length;
          emitTrackName(playlist[playlistIndex]?.label ?? "");
          return;
        }
        advancePlaylist(1);
        return;
      }
      if (!bgmPlaying) {
        presetIndex = normalizeIndex(presetIndex + 1);
        emitTrackName(BGM_PRESETS[presetIndex]?.name ?? "");
        return;
      }
      advance(1);
    },
    setMood: (moodId: string): void => {
      if (usingPlaylist()) {
        const raw = moodId.startsWith("playlist:") ? moodId.slice("playlist:".length) : moodId;
        const index = Number.parseInt(raw, 10);
        if (!Number.isInteger(index) || index < 0 || index >= playlist.length) return;
        if (!playlistPlaying) {
          playlistIndex = index;
          emitTrackName(playlist[index]?.label ?? "");
          return;
        }
        advancePlaylist(index - playlistIndex);
        return;
      }
      const index = BGM_PRESETS.findIndex((p) => p.id === moodId);
      if (index < 0) return;
      if (!bgmPlaying) {
        presetIndex = index;
        emitTrackName(BGM_PRESETS[index]?.name ?? "");
        return;
      }
      advance(index - presetIndex);
    },
    registerPlaylist: (tracks: ReadonlyArray<string | BgmPlaylistEntry>, bgmEnabled: boolean): void => {
      const wasPlaying = anyBgmPlaying();
      if (wasPlaying) stop();
      playlist = tracks
        .map((t) => (typeof t === "string" ? ({ url: t } as BgmPlaylistEntry) : t))
        .filter((t): t is BgmPlaylistEntry => Boolean(t?.url))
        .map((t) => ({
          url: t.url,
          label: t.label?.trim() || labelFromUrl(t.url),
          artist: t.artist?.trim() || undefined,
          creditUrl: t.creditUrl?.trim() || undefined,
        }));
      playlistIndex = 0;
      emitTrackName(playlist.length > 0 ? (playlist[0]?.label ?? "") : (BGM_PRESETS[presetIndex]?.name ?? ""));
      if (wasPlaying && bgmEnabled) start();
    },
    getPlaylistSize: (): number => playlist.length,
    pausePlaylistElement: (): void => {
      if (!playlistVoice?.el) return;
      try { playlistVoice.el.pause(); } catch { /* no-op */ }
    },
    resumePlaylistElement: (): void => {
      if (playlistVoice?.el) void playlistVoice.el.play().catch(() => {});
    },
  };
}
