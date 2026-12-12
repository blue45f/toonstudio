import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { useTheme } from "@/shared/lib/theme";
import { cn } from "@/shared/lib/utils";

import { PrintSheet } from "../core/PrintSheet";
import type { Bi, PlateId } from "../core/print-types";
import { usePrintCopy } from "../core/use-print-copy";

import { FootageBeats } from "./FootageBeats";
import type { FootageClip, FootageFile, FootageMountPolicy, FootageVariantKey } from "./footage-types";
import { useFootagePlayback } from "./use-footage-playback";
import "./footage.css";

export interface FootageLoopProps {
  readonly clip: FootageClip;
  readonly label: Bi;
  readonly plate: PlateId;
  /** 기본 in-view. 첫 화면 칸은 after-input, 편집기 안·홈 조각은 press. */
  readonly mountPolicy?: FootageMountPolicy;
  readonly size?: "card" | "hero";
  /** 보이는 박자 띠. 읽는 사람용 `<ol>` 은 늘 있다. */
  readonly showBeats?: boolean;
  /** 첫 화면 큰 그림이면 포스터를 먼저 받는다. */
  readonly priority?: boolean;
  /** 포스터 자리에 대신 둘 정지 그림(안내 배너의 단계 정지 프레임). */
  readonly still?: ReactNode;
  /** 왼쪽 위 정직 표시(예: "안내 예시"). */
  readonly badge?: ReactNode;
  /** 이 시점으로 옮긴다(key 가 바뀔 때마다). */
  readonly seekTo?: { readonly at: number; readonly key: number } | null;
  readonly onTimeChange?: (seconds: number) => void;
  /** 화면 언어를 직접 정한다(언어를 props 로 받는 부모용). 없으면 앱 언어. */
  readonly lang?: "ko" | "en";
  readonly className?: string;
}

/** 폰 판(m)으로 바꾸는 그릇 폭. */
const NARROW_PX = 560;
/** 이보다 넓게 보이면 1440px 파일을 받는다. */
const WIDE_PX = 480;

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

function pickFile(clip: FootageClip, key: FootageVariantKey, narrow: boolean): FootageFile {
  const variant = clip.variants[key];
  return narrow && variant.m ? variant.m : variant.d;
}

/**
 * 제품 화면 녹화 한 편. 포스터(끝 프레임)가 먼저 보이고, 정책이 허락하면 `<video>` 를 붙여 한 번 재생한 뒤
 * 끝 프레임에 멈춘다. 반복·자동 재생 속성은 쓰지 않는다. 멈춤 단추는 재생 중 늘 보인다.
 */
export function FootageLoop({
  clip, label, plate, mountPolicy = "in-view", size = "card", showBeats = true, priority = false,
  still, badge, seekTo = null, onTimeChange, lang, className,
}: FootageLoopProps) {
  const copy = usePrintCopy();
  const korean = lang ? lang === "ko" : copy.korean;
  const text = (value: Bi) => (lang ? value[lang] : copy.text(value));
  const theme = useTheme((state) => state.theme);
  const [media, setMedia] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const pendingSeekRef = useRef<number | null>(null);
  const videoNodeRef = useRef<HTMLVideoElement | null>(null);
  const playback = useFootagePlayback(media, mountPolicy);

  useEffect(() => {
    if (!media) return undefined;
    setWidth(media.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(media);
    return () => observer.disconnect();
  }, [media]);

  useEffect(() => {
    if (!seekTo) return;
    const node = videoNodeRef.current;
    if (node && node.readyState >= 1) {
      try { node.currentTime = seekTo.at; } catch { pendingSeekRef.current = seekTo.at; }
    } else {
      pendingSeekRef.current = seekTo.at;
    }
  }, [seekTo]);

  const key: FootageVariantKey = `${theme === "dark" ? "ink" : "paper"}-${korean ? "ko" : "en"}`;
  const file = pickFile(clip, key, width > 0 && width < NARROW_PX);
  const src = width > WIDE_PX && file.src1440 ? file.src1440 : file.src720;
  const seconds = clip.durationSec.toFixed(1);
  const { mounted, playing, ended, reason } = playback;

  const state = playing ? "playing" : ended ? "ended" : mounted ? "paused" : reason ? "held" : "poster";
  const action = playing ? playback.pause : ended ? playback.replay : playback.play;
  const buttonLabel = playing
    ? text({ ko: "녹화 멈춤", en: "Pause recording" })
    : ended
      ? text({ ko: "녹화 다시 보기", en: "Replay recording" })
      : reason === "save-data" && file.bytes > 0
        ? text({ ko: `영상 보기 ${formatBytes(file.bytes)}`, en: `Watch ${formatBytes(file.bytes)}` })
        : text({ ko: `영상 보기 ${seconds}초`, en: `Watch ${seconds}s` });
  const heldText = reason === "save-data" && file.bytes > 0 ? formatBytes(file.bytes) : reason ? `${seconds}${korean ? "초" : "s"}` : null;

  const bindVideo = (node: HTMLVideoElement | null) => {
    videoNodeRef.current = node;
    playback.videoRef(node);
  };

  return (
    <PrintSheet variant="frame" plate={plate} as="figure" aria-label={text(label)}
      className={cn("footage", className)}
      style={{ "--footage-ratio": `${file.width} / ${file.height}` } as CSSProperties}>
      <div className="footage-stage">
        <span className="footage-plate" aria-hidden="true" />
        <div ref={setMedia} className="footage-media" data-footage-state={state} data-footage-size={size}>
          {still ? <div className="footage-still">{still}</div> : (
            <img className="footage-poster" src={file.poster} alt="" width={file.width} height={file.height}
              loading={priority ? "eager" : "lazy"} decoding="async"
              {...(priority ? { fetchPriority: "high" as const } : {})} />
          )}
          {mounted ? (
            <video ref={bindVideo} className="footage-video" src={src} poster={file.poster}
              width={file.width} height={file.height} muted playsInline preload="auto"
              aria-hidden="true" tabIndex={-1} disablePictureInPicture
              onLoadedMetadata={(event) => {
                const at = pendingSeekRef.current;
                pendingSeekRef.current = null;
                if (at !== null) { try { event.currentTarget.currentTime = at; } catch { /* 처음부터 보여도 된다. */ } }
              }}
              onTimeUpdate={(event) => { playback.onTimeUpdate(); onTimeChange?.(event.currentTarget.currentTime); }}
              onEnded={playback.onEnded} onError={playback.onError} />
          ) : null}
          {badge ? <span className="footage-badge">{badge}</span> : null}
          {reason === "failed" ? null : (
            <button type="button" className="footage-toggle min-h-11 min-w-11" onClick={action}
              aria-pressed={playing} aria-label={buttonLabel} data-footage-toggle="">
              {playing ? <Pause size={18} aria-hidden="true" /> : ended ? <RotateCcw size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
              {heldText && !playing && !ended ? <span aria-hidden="true">{heldText}</span> : null}
            </button>
          )}
        </div>
      </div>
      {showBeats ? <FootageBeats beats={clip.beats} durationSec={clip.durationSec} progress={playback.progress} lang={lang} /> : null}
      <figcaption className="sr-only">
        <span>{text(label)} · {korean ? `${seconds}초 녹화` : `${seconds}s recording`}</span>
        {reason === "failed" ? <span>{text({ ko: "그림으로 보여요", en: "Shown as a still" })}</span> : null}
        <ol>
          {clip.beats.map((beat) => <li key={beat.at}>{`${beat.at.toFixed(1)} ${text(beat.label)}`}</li>)}
        </ol>
      </figcaption>
    </PrintSheet>
  );
}
