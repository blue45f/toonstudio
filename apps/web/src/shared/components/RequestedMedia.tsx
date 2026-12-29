import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface RequestedMediaProps {
  readonly kind: "video" | "audio";
  readonly label: string;
  readonly src: string;
  readonly captionsKo: string;
  readonly captionsEn?: string;
  readonly className?: string;
  readonly muted?: boolean;
  readonly poster?: string;
}

/** 사용자가 재생을 요청한 뒤에만 마운트한다. 탭을 다시 열어도 소리가 저절로 나지 않는다. */
export function RequestedMedia({ kind, label, src, captionsKo, captionsEn, className, muted, poster }: RequestedMediaProps) {
  const bt = useBilingual("RequestedMedia");
  const korean = useI18n((state) => state.lang.startsWith("ko")) || !captionsEn;
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [notice, setNotice] = useState<"failed" | "blocked" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const player = video.current ?? audio.current;
    if (!player) return undefined;
    let active = true;
    const pauseHidden = () => {
      if (document.hidden) player.pause();
    };
    document.addEventListener("visibilitychange", pauseHidden);
    const start = async () => {
      try {
        await player.play();
      } catch {
        if (active && !document.hidden) setNotice(player.error ? "failed" : "blocked");
      }
    };
    if (attempt > 0) player.focus();
    if (!document.hidden) void start();
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", pauseHidden);
      player.pause();
    };
  }, [src, kind, attempt]);

  const controls = {
    "aria-label": label, className, src, controls: true, tabIndex: 0, preload: "none",
    onPlaying: () => setNotice(null),
    onError: () => setNotice("failed"),
  } as const;
  return (
    <>
      {kind === "audio" ? (
        <audio key={attempt} ref={audio} {...controls}>
          <track kind="captions" src={captionsKo} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default={korean} />
          {captionsEn && <track kind="captions" src={captionsEn} srcLang="en" label={bt("영어 자막", "English captions")} default={!korean} />}
        </audio>
      ) : (
        <video key={attempt} ref={video} {...controls} muted={muted} poster={poster} playsInline>
          <track kind="captions" src={captionsKo} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default={korean} />
          {captionsEn && <track kind="captions" src={captionsEn} srcLang="en" label={bt("영어 자막", "English captions")} default={!korean} />}
        </video>
      )}
      {notice === "failed" ? (
        <p role="alert" className="m-0 flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm text-fg">
          {kind === "video" ? bt("영상을 불러오지 못했어요.", "The video couldn’t load.") : bt("소리를 불러오지 못했어요.", "The audio couldn’t load.")}
          <button
            type="button"
            className="min-h-11 min-w-11 rounded-lg px-3 font-semibold text-accent hover:bg-raised"
            onClick={() => {
              setNotice(null);
              setAttempt((n) => n + 1);
            }}
          >
            {bt("다시 시도", "Try again")}
          </button>
        </p>
      ) : notice === "blocked" ? (
        <p role="status" className="m-0 px-4 py-2 text-sm text-fg">{bt("재생 버튼을 눌러 주세요.", "Press play to start.")}</p>
      ) : null}
    </>
  );
}
