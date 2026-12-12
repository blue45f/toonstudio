import { CirclePlay, Play, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";

import { PRODUCT_TOUR_ASSET } from "../product-tour-asset.generated";
import "./home-tour-dialog.css";

// 한국어와 영어 자막의 같은 문장이 끝난 뒤 멈춘다. 원본을 하나만 열어 재탐색에서도 버퍼를 공유한다.
const TAKES = [
  { start: 59, end: 69, ko: "인물과 세계관", en: "Story & cast" },
  { start: 119, end: 130, ko: "펜과 레이어", en: "Pens & layers" },
  { start: 190, end: 199, ko: "컷과 말풍선", en: "Panels & dialogue" },
  { start: 247, end: 257, ko: "3D 구도", en: "3D camera" },
  { start: 449, end: 458, ko: "수정 요청", en: "Review notes" },
  { start: 535, end: 545, ko: "내보내기", en: "Export" },
] as const;

export function HomeTourDialog() {
  const bi = useBilingualLocalizer("domains.marketing.HomeBands");
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);
  const [take, setTake] = useState<(typeof TAKES)[number] | null>(null);
  const [missing, setMissing] = useState(false);
  const [needsPlay, setNeedsPlay] = useState(false);
  const play = (clip: (typeof TAKES)[number]) => {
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
        ref={trigger}
        className="hb-tour-trigger"
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setVisible(true);
          dialog.current?.showModal();
        }}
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
          trigger.current?.focus({ preventScroll: true });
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
              onError={(event) => { if (event.target === event.currentTarget) setMissing(true); }}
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
