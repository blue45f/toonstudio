import { Music2, Play, X } from "lucide-react";
import { useEffect, useRef, useState, type JSX } from "react";

import {
  GOOGLE_VIDS_LYRIA_TRACKS,
  GOOGLE_VIDS_WALKTHROUGH_CLIPS,
  type GoogleVidsLyriaTrackId,
  type GoogleVidsWalkthroughId,
} from "@/shared/audio/google-vids-atelier-pack";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface GoogleVidsWalkthroughDockProps {
  readonly videoId: GoogleVidsWalkthroughId;
  readonly audioId?: GoogleVidsLyriaTrackId;
  readonly className?: string;
}

const ACTION_BTN_BASE =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * Google Vids 10초 미리보기와 Lyria 3 연주 배경음을 클릭 시에만 마운트(preload="none")하는 경량 도크.
 * 초기 렌더에는 포스터 <img>와 토글 단추만 두어 <video>/<audio> 네트워크 요청을 일으키지 않는다.
 */
export function GoogleVidsWalkthroughDock({
  videoId,
  audioId,
  className,
}: GoogleVidsWalkthroughDockProps): JSX.Element {
  const bt = useBilingual("GoogleVidsWalkthroughDock");
  const isKorean = useI18n((state) => state.lang).toLowerCase().startsWith("ko");
  const [showVideo, setShowVideo] = useState(false);
  const [showAudio, setShowAudio] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const fold = root?.closest("details");
    if (!root || !fold) return;
    const pauseHiddenMedia = () => {
      if (fold.open) return;
      for (const media of root.querySelectorAll("audio, video")) {
        if (media instanceof HTMLMediaElement) media.pause();
      }
    };
    fold.addEventListener("toggle", pauseHiddenMedia);
    return () => fold.removeEventListener("toggle", pauseHiddenMedia);
  }, [showVideo, showAudio]);

  const clip = GOOGLE_VIDS_WALKTHROUGH_CLIPS[videoId];
  const track = audioId ? GOOGLE_VIDS_LYRIA_TRACKS[audioId] : undefined;

  const buttonClass = (active: boolean) =>
    `${ACTION_BTN_BASE} ${
      active
        ? "border-accent bg-accent text-on-accent"
        : "border-border bg-raised text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
    }`;

  return (
    <div
      ref={rootRef}
      data-testid={`google-vids-walkthrough-dock-${videoId}`}
      className={`grid min-w-0 gap-3 rounded-2xl border border-border bg-card p-3 text-fg [word-break:keep-all]${className ? ` ${className}` : ""}`}
    >
      {showVideo ? (
        <video
          controls
          muted
          playsInline
          preload="none"
          poster={clip.posterSrc}
          src={clip.videoSrc}
          aria-label={bt(clip.titleKo, clip.titleEn)}
          className="aspect-video w-full rounded-lg border border-border bg-raised object-cover"
        >
          <track kind="captions" src={clip.captionsKoSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default={isKorean} />
          <track kind="captions" src={clip.captionsEnSrc} srcLang="en" label={bt("영어 자막", "English captions")} default={!isKorean} />
        </video>
      ) : (
        <img
          src={clip.posterSrc}
          alt={bt(clip.altKo, clip.altEn)}
          width={clip.width}
          height={clip.height}
          loading="lazy"
          decoding="async"
          className="aspect-video w-full rounded-lg border border-border bg-raised object-cover"
        />
      )}

      <div className="grid gap-1 text-xs leading-relaxed">
        <strong className="font-semibold text-fg">{bt(clip.titleKo, clip.titleEn)}</strong>
        <p className="m-0 text-fg-2">{bt(clip.summaryKo, clip.summaryEn)}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={showVideo} onClick={() => setShowVideo((prev) => !prev)} className={buttonClass(showVideo)}>
          {showVideo ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          <span>{showVideo ? bt("10초 미리보기 닫기", "Close 10s preview") : bt("10초 미리보기 재생", "Play 10s preview")}</span>
        </button>

        {track ? (
          <button type="button" aria-pressed={showAudio} onClick={() => setShowAudio((prev) => !prev)} className={buttonClass(showAudio)}>
            {showAudio ? <X size={14} aria-hidden="true" /> : <Music2 size={14} aria-hidden="true" />}
            <span>{showAudio ? bt("작업 집중 배경음 닫기", "Close studio focus audio") : bt("작업 집중 배경음 열기", "Open studio focus audio")}</span>
          </button>
        ) : null}
      </div>

      {showAudio && track ? (
        <div className="grid gap-1.5 rounded-lg border border-border bg-raised p-2.5 text-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong className="font-semibold text-fg">{bt(track.titleKo, track.titleEn)}</strong>
            <span className="text-fg-2">{bt(track.moodKo, track.moodEn)}</span>
          </div>
          <audio controls preload="none" src={track.audioSrc} aria-label={bt(track.titleKo, track.titleEn)} className="w-full">
            <track
              kind="captions"
              src={`data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:04.000\n${isKorean ? track.titleKo : track.titleEn}`)}`}
              srcLang={isKorean ? "ko" : "en"}
              label={bt("연주곡 안내", "Instrumental track")}
            />
          </audio>
        </div>
      ) : null}
    </div>
  );
}
