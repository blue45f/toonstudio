import { useEffect, useRef, useState } from "react";

import {
  createFrameSoundtrack,
  frameIndexForSoundtrackTime,
  type StudioFrameSoundtrack,
} from "./studio-frame-soundtrack";

import type { StudioAnimFrame } from "../studio-frame-animation";

export function StudioFrameSoundtrackBar({
  frames,
  fps,
  loop,
  soundtrack,
  onSoundtrackChange,
  onActiveFrameChange,
}: {
  frames: readonly StudioAnimFrame[];
  fps: number | undefined;
  loop: boolean;
  soundtrack: StudioFrameSoundtrack | null | undefined;
  onSoundtrackChange: (soundtrack: StudioFrameSoundtrack | null) => void;
  onActiveFrameChange: (frameId: string) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [notice, setNotice] = useState("");
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  function stop() {
    audioRef.current?.pause();
    setPlaying(false);
  }

  function playWithSound() {
    if (!soundtrack || soundtrack.muted) return;
    const audio = audioRef.current ?? new Audio();
    audioRef.current = audio;
    if (audio.src !== soundtrack.dataUrl) audio.src = soundtrack.dataUrl;
    audio.loop = loop;
    audio.muted = false;
    audio.ontimeupdate = () => {
      const index = frameIndexForSoundtrackTime(frames, fps, loop, soundtrack, audio.currentTime * 1000);
      const frame = index === null ? undefined : frames[index];
      if (frame) onActiveFrameChange(frame.id);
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
      <p className="px-1 text-xs font-semibold text-fg">셀 소리</p>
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
      {notice ? <p className="px-1 pt-1 text-xs text-fg-2">{notice}</p> : null}
    </section>
  );
}
