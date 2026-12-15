import { useEffect, useMemo, useRef, useState } from "react";

import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import {
  STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT,
  buildCelFrameBeatPlanFromMotionSeed,
  buildCelFrameSoundtrackBeatPlan,
  peekPendingMotionTimelineSeed,
  type PendingMotionTimelineSeedPayload,
} from "../editorial-remix/storyboard/cel-soundtrack-beats";
import {
  createFrameSoundtrack,
  frameIndexForSoundtrackTime,
  type StudioFrameSoundtrack,
} from "./studio-frame-soundtrack";
import { sampleSoundtrackBeatDucking } from "./studio-soundtrack-ducking";

import type { StudioAnimFrame } from "../timeline/frame-animation";

function triggerMotionSfxLazy(
  cues: readonly { readonly kind: NonNullable<ReturnType<typeof sampleSoundtrackBeatDucking>["sfxKind"]>; readonly atSeconds: number }[],
  gain: number,
): void {
  void import("../motion-webtoon/motion-webtoon-sfx-player")
    .then((m) => m.playMotionSfxCues(cues, gain))
    .catch(() => undefined);
}

export function StudioFrameSoundtrackBar({
  frames,
  fps,
  loop,
  soundtrack,
  onSoundtrackChange,
  onActiveFrameChange,
  onApplyFrameDurations,
  storyboardPacket,
  audioFactory,
}: {
  frames: readonly StudioAnimFrame[];
  fps: number | undefined;
  loop: boolean;
  soundtrack: StudioFrameSoundtrack | null | undefined;
  onSoundtrackChange: (soundtrack: StudioFrameSoundtrack | null) => void;
  onActiveFrameChange: (frameId: string) => void;
  onApplyFrameDurations?: (durationsMs: readonly number[]) => void;
  storyboardPacket?: FreshIdeasThreeCutStoryboardPacket | null;
  audioFactory?: () => HTMLAudioElement;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const firedBeatSfxKeysRef = useRef<Set<string>>(new Set());
  const [notice, setNotice] = useState("");
  const [playing, setPlaying] = useState(false);
  const [liveDuckingDb, setLiveDuckingDb] = useState<number>(0);
  const [pendingMotionSeed, setPendingMotionSeed] =
    useState<PendingMotionTimelineSeedPayload | null>(() => peekPendingMotionTimelineSeed());

  useEffect(() => {
    setPendingMotionSeed(peekPendingMotionTimelineSeed());
    const handleSeedSync = () => setPendingMotionSeed(peekPendingMotionTimelineSeed());
    window.addEventListener(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, handleSeedSync);
    return () => {
      window.removeEventListener(STUDIO_PENDING_MOTION_TIMELINE_SEED_EVENT, handleSeedSync);
      audioRef.current?.pause();
    };
  }, []);

  const fiveLensBeatPlan = useMemo(() => {
    if (!soundtrack || frames.length === 0) return null;
    if (storyboardPacket) {
      return buildCelFrameSoundtrackBeatPlan(storyboardPacket, soundtrack.durationMs, frames.length);
    }
    if (pendingMotionSeed) {
      return buildCelFrameBeatPlanFromMotionSeed(
        pendingMotionSeed,
        soundtrack.durationMs,
        frames.length,
      );
    }
    return null;
  }, [frames.length, pendingMotionSeed, soundtrack, storyboardPacket]);

  function stop() {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.volume = 1;
    }
    firedBeatSfxKeysRef.current.clear();
    setLiveDuckingDb(0);
    setPlaying(false);
  }

  function playWithSound() {
    if (!soundtrack || soundtrack.muted) return;
    const audio = audioRef.current ?? (audioFactory ? audioFactory() : new Audio());
    audioRef.current = audio;
    if (audio.src !== soundtrack.dataUrl) audio.src = soundtrack.dataUrl;
    audio.loop = loop;
    audio.muted = false;
    firedBeatSfxKeysRef.current.clear();

    audio.ontimeupdate = () => {
      const elapsedMs = audio.currentTime * 1000;
      const index = frameIndexForSoundtrackTime(frames, fps, loop, soundtrack, elapsedMs);
      const frame = index === null ? undefined : frames[index];
      if (frame) onActiveFrameChange(frame.id);

      const duckSample = sampleSoundtrackBeatDucking(fiveLensBeatPlan, elapsedMs, loop, 1);
      audio.volume = duckSample.volume;
      setLiveDuckingDb(duckSample.activeDuckingDb);

      if (
        duckSample.triggerSfxKey &&
        duckSample.sfxKind &&
        !firedBeatSfxKeysRef.current.has(duckSample.triggerSfxKey)
      ) {
        firedBeatSfxKeysRef.current.add(duckSample.triggerSfxKey);
        triggerMotionSfxLazy([{ kind: duckSample.sfxKind, atSeconds: 0 }], 0.38);
      }
    };
    void audio.play().then(() => setPlaying(true)).catch(() => setNotice("이 브라우저에서 소리를 재생하지 못했어요."));
  }

  function onFile(file: File | undefined) {
    if (!file) return;
    setNotice("");
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const probe = new Audio(dataUrl);
      const finish = (durationMs: number) => {
        const created = createFrameSoundtrack({
          label: file.name,
          mimeType: file.type || "audio/mpeg",
          durationMs,
          dataUrl,
        });
        if (!created.ok) {
          setNotice(created.reason === "payload" ? "소리가 너무 커요. 1.5MB 이하만 붙일 수 있어요." : "소리 파일만 붙일 수 있어요.");
          return;
        }
        onSoundtrackChange(created.soundtrack);
      };
      probe.onloadedmetadata = () => finish(probe.duration * 1000);
      probe.onerror = () => finish(Number.NaN);
    };
    reader.readAsDataURL(file);
  }

  return (
    <section
      data-testid="frame-soundtrack-bar"
      aria-label="셀 애니메이션 소리"
      className="absolute bottom-24 right-3 z-40 w-[min(18rem,calc(100%-1.5rem))] rounded-xl border border-line bg-panel/95 p-2 shadow-xl backdrop-blur [word-break:keep-all]"
    >
      <div className="flex items-center justify-between gap-1 px-1">
        <p className="text-xs font-semibold text-fg">셀 소리</p>
        {fiveLensBeatPlan ? (
          <span
            data-testid="frame-soundtrack-live-duck-badge"
            className="font-mono text-xs tabular-nums text-accent"
          >
            {liveDuckingDb < 0 ? `실시간 덕킹 ${liveDuckingDb}dB` : "실시간 볼륨 100%"}
          </span>
        ) : null}
      </div>
      <p className="px-1 text-xs text-fg-2">{soundtrack ? soundtrack.label : "짧은 소리를 붙이면 셀이 소리에 맞춰 넘어가요."}</p>
      <div className="mt-1 grid grid-cols-2 gap-1">
        <label className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border border-line bg-card px-2 text-sm font-semibold text-fg">
          소리 붙이기
          <input
            data-testid="frame-soundtrack-file"
            className="sr-only"
            type="file"
            accept="audio/*"
            onChange={(event) => {
              onFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </label>
        <button
          type="button"
          data-testid="frame-soundtrack-play-btn"
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-sm font-semibold text-fg disabled:opacity-50"
          disabled={!soundtrack}
          aria-pressed={playing}
          onClick={() => (playing ? stop() : playWithSound())}
        >
          {playing ? "정지" : "소리와 재생"}
        </button>
        <button
          type="button"
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-sm font-semibold text-fg disabled:opacity-50"
          disabled={!soundtrack}
          aria-pressed={soundtrack?.muted === true}
          onClick={() => soundtrack && onSoundtrackChange({ ...soundtrack, muted: !soundtrack.muted })}
        >
          {soundtrack?.muted ? "소리 켜기" : "소리 끄기"}
        </button>
        <button
          type="button"
          className="min-h-11 rounded-lg border border-line bg-card px-2 text-sm font-semibold text-fg disabled:opacity-50"
          disabled={!soundtrack}
          onClick={() => {
            stop();
            onSoundtrackChange(null);
          }}
        >
          소리 빼기
        </button>
      </div>
      {fiveLensBeatPlan ? (
        <div
          data-testid="frame-soundtrack-5lens-beat-chip"
          className="mt-2 space-y-1.5 rounded-lg border border-accent/45 bg-card p-2 text-xs text-fg"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="font-semibold text-accent">5-Lens 오디오 박자 홀드</span>
            <span className="font-mono tabular-nums text-fg-2">
              {fiveLensBeatPlan.lensIndexTag}
            </span>
          </div>
          <p className="text-fg-2 tabular-nums">{fiveLensBeatPlan.summaryKo}</p>
          {fiveLensBeatPlan.transitionCueSummaryKo ? (
            <p
              data-testid="frame-soundtrack-transition-cues"
              className="font-mono text-xs tabular-nums text-accent"
            >
              {fiveLensBeatPlan.transitionCueSummaryKo}
            </p>
          ) : null}
          <p className="font-mono text-xs tabular-nums text-fg-3">
            {fiveLensBeatPlan.recommendedFrameDurationsMs
              .slice(0, 6)
              .map((ms) => `${ms}ms`)
              .join(" · ")}
            {fiveLensBeatPlan.recommendedFrameDurationsMs.length > 6 ? " …" : ""}
          </p>
          <button
            type="button"
            data-testid="frame-soundtrack-apply-beat-btn"
            onClick={() => {
              onApplyFrameDurations?.(fiveLensBeatPlan.recommendedFrameDurationsMs);
              const firstMarker = fiveLensBeatPlan.beatMarkers[0];
              const targetFrame = firstMarker ? frames[firstMarker.frameIndex] : frames[0];
              if (targetFrame) onActiveFrameChange(targetFrame.id);
              if (soundtrack && !soundtrack.muted) {
                const sfxCues = fiveLensBeatPlan.beatMarkers
                  .filter((m) => Boolean(m.sfxKind))
                  .map((m) => ({ kind: m.sfxKind!, atSeconds: m.atMs / 1000 }));
                if (sfxCues.length > 0) triggerMotionSfxLazy(sfxCues, 0.35);
              }
              setNotice(
                `5-Lens 박자 홀드 제안(${fiveLensBeatPlan.recommendedFrameDurationsMs.map((ms) => `${ms}ms`).join(", ")})을 준비했어요.`,
              );
            }}
            className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-accent/60 bg-raised px-2.5 text-xs font-semibold text-fg transition-[background-color,border-color,transform] duration-150 hover:bg-panel enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none"
          >
            박자 홀드 적용
          </button>
        </div>
      ) : null}
      {notice ? <p className="px-1 pt-1 text-xs text-fg-2">{notice}</p> : null}
    </section>
  );
}
