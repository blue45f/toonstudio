import { CirclePlay, Play, X } from "lucide-react";
import { type Ref, useCallback, useId, useImperativeHandle, useRef, useState } from "react";

import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import { PRODUCT_TOUR_ASSET } from "../product-tour-asset.generated";
import { TAKES, type OpenHomeDemo, type TourScene } from "./home-tour-scenes";
import "./home-tour-dialog.css";

export function HomeTourDialog({ openerRef }: { readonly openerRef?: Ref<OpenHomeDemo> }) {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const returnTo = useRef<HTMLButtonElement | null>(null);
  const pending = useRef<TourScene | null>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [take, setTake] = useState<TourScene | null>(null);
  const [missing, setMissing] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);
  const open = useCallback((clip: TourScene | null, source: HTMLButtonElement) => {
    if (!dialog.current || dialog.current.open) return;
    returnTo.current = source;
    pending.current = clip;
    setTake(clip);
    setVisible(true);
    dialog.current.showModal();
  }, []);
  useImperativeHandle(openerRef, () => open, [open]);
  const play = (clip: TourScene) => {
    pending.current = null;
    const video = player.current;
    if (!video) return;
    setTake(clip);
    setNeedsPlay(false);
    video.currentTime = clip.start;
    void video.play().catch(() => {
      if (video === player.current && video.paused) setNeedsPlay(true);
    });
  };
  const koreanCaptions = useI18n((state) => normalizeLocaleCode(state.lang) === "ko");
  const title = bi("작업 장면 골라 보기", "Watch a workflow");
  return (
    <>
      <button
        className="hb-tour-trigger"
        type="button"
        aria-haspopup="dialog"
        onClick={(event) => open(null, event.currentTarget)}
      >
        <CirclePlay size={21} aria-hidden="true" />
        {bi("시연 영상 보기", "Watch demo")}
      </button>
      <dialog
        ref={dialog}
        className="hb-tour"
        aria-labelledby={titleId}
        onClose={() => {
          setVisible(false);
          setTake(null);
          setMissing(false);
          setNeedsPlay(false);
          pending.current = null;
          returnTo.current?.focus({ preventScroll: true });
          returnTo.current = null;
        }}
      >
        <header>
          <h3 id={titleId}>{title}</h3>
          <button type="button" onClick={() => dialog.current?.close()} aria-label={bi("영상 닫기", "Close video")}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        {visible && (
          <>
            <video
              ref={player}
              controls
              playsInline
              preload="metadata"
              width={1920}
              height={1080}
              poster="/brand/toonstudio-product-tour-poster.jpg"
              src={PRODUCT_TOUR_ASSET.src}
              aria-label={bi("툰스튜디오 제작 과정", "ToonStudio product tour")}
              onLoadedMetadata={(event) => {
                if (pending.current && event.currentTarget === player.current && dialog.current?.open) play(pending.current);
              }}
              onError={(event) => {
                if (event.target !== event.currentTarget) return;
                pending.current = null;
                setMissing(true);
              }}
              onPlay={() => setNeedsPlay(false)}
              onSeeking={(event) => {
                const time = event.currentTarget.currentTime;
                if (take && (time < take.start - 0.5 || time > take.end + 0.5)) setTake(null);
              }}
              onTimeUpdate={(event) => {
                const video = event.currentTarget;
                if (take && !video.seeking && video.currentTime >= take.end) {
                  video.pause();
                  setTake(null);
                }
              }}
            >
              <track kind="captions" label="한국어" srcLang="ko" src="/brand/toonstudio-product-tour.ko.vtt" default={koreanCaptions} />
              <track kind="captions" label="English" srcLang="en" src="/brand/toonstudio-product-tour.en.vtt" default={!koreanCaptions} />
            </video>
            {missing ? (
              <p role="alert">{bi("영상을 불러오지 못했어요. 창을 닫으면 편집기 예시를 볼 수 있어요.", "Video unavailable. Close to see the editor examples.")}</p>
            ) : (
              <div className="hb-tour-scenes" role="group" aria-label={bi("짧은 시연", "Short clips")}>
                {TAKES.map((clip) => (
                  <button key={clip.start} type="button" aria-pressed={clip === take} onClick={() => play(clip)}>
                    <Play size={15} aria-hidden="true" />
                    <span>{bi(clip.ko, clip.en)}</span>
                    <small>{clip.end - clip.start}{bi("초", "s")}</small>
                  </button>
                ))}
              </div>
            )}
            {needsPlay && !missing && <p role="status">{bi("영상의 재생 버튼을 눌러 주세요.", "Press play in the video.")}</p>}
            <p>{bi("전체 9분 18초 · 한국어 합성 음성 · 한·영 자막", "Full tour 9:18 · Synthesized Korean narration · English and Korean captions")}</p>
          </>
        )}
      </dialog>
    </>
  );
}
