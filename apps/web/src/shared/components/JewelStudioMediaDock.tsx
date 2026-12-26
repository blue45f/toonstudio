import { Film, Headphones, Music2, Play, X } from "lucide-react";
import { useState } from "react";

import {
  findAtelierJewelHero,
  findFlowJewelReel,
  findFlowMusicJewelBgm,
  findNotebookLmJewelGuide,
  findNotebookLmJewelVideo,
  type AtelierJewelHeroAsset,
} from "@/shared/audio/atelier-jewel-studio-media-pack";

export interface JewelStudioMediaDockProps {
  readonly heroId: AtelierJewelHeroAsset["id"];
  readonly ko: boolean;
}

const EMPTY_VIDEO_VTT =
  "data:text/vtt;charset=utf-8,WEBVTT%0A%0A00:00.000%20-->%2000:08.000%0AAtelier%20ambient%20study";

const DOCK_BTN_BASE =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 아틀리에 히어로 접이식 패널 내부에 도킹되는 클릭 후 마운트(preload="none") 미디어 덱.
 * 초기 렌더에서는 DOM에 <video>/<audio>를 두지 않는다.
 */
export function JewelStudioMediaDock({ heroId, ko }: JewelStudioMediaDockProps) {
  const [openKey, setOpenKey] = useState<"reel" | "bgm" | "guide" | "video" | null>(null);
  const hero = findAtelierJewelHero(heroId);
  const reel = hero.reelId ? findFlowJewelReel(hero.reelId) : undefined;
  const bgm = hero.bgmId ? findFlowMusicJewelBgm(hero.bgmId) : undefined;
  const guide = hero.guideId ? findNotebookLmJewelGuide(hero.guideId) : undefined;
  const video = hero.videoId ? findNotebookLmJewelVideo(hero.videoId) : undefined;

  if (!reel && !bgm && !guide && !video) return null;

  const toggle = (key: "reel" | "bgm" | "guide" | "video") =>
    setOpenKey((prev) => (prev === key ? null : key));

  const btnCls = (active: boolean) =>
    `${DOCK_BTN_BASE} ${
      active
        ? "border-accent bg-accent text-on-accent"
        : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
    }`;

  return (
    <div className="grid min-w-0 gap-2 border-t border-line pt-2.5" data-testid={`jewel-media-dock-${heroId}`}>
      <div className="flex flex-wrap gap-2">
        {reel ? (
          <button type="button" aria-pressed={openKey === "reel"} onClick={() => toggle("reel")} className={btnCls(openKey === "reel")}>
            {openKey === "reel" ? <X size={14} aria-hidden="true" /> : <Film size={14} aria-hidden="true" />}
            <span>{ko ? `${reel.titleKo} (${reel.durationLabel})` : `${reel.titleEn} (${reel.durationLabel})`}</span>
          </button>
        ) : null}
        {bgm ? (
          <button type="button" aria-pressed={openKey === "bgm"} onClick={() => toggle("bgm")} className={btnCls(openKey === "bgm")}>
            {openKey === "bgm" ? <X size={14} aria-hidden="true" /> : <Music2 size={14} aria-hidden="true" />}
            <span>{ko ? `${bgm.titleKo} (${bgm.durationLabel})` : `${bgm.titleEn} (${bgm.durationLabel})`}</span>
          </button>
        ) : null}
        {guide ? (
          <button type="button" aria-pressed={openKey === "guide"} onClick={() => toggle("guide")} className={btnCls(openKey === "guide")}>
            {openKey === "guide" ? <X size={14} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
            <span>{ko ? `${guide.titleKo} (2:00)` : `${guide.titleEn} (2:00)`}</span>
          </button>
        ) : null}
        {video ? (
          <button type="button" aria-pressed={openKey === "video"} onClick={() => toggle("video")} className={btnCls(openKey === "video")}>
            {openKey === "video" ? <X size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            <span>{ko ? video.titleKo : video.titleEn}</span>
          </button>
        ) : null}
      </div>

      {openKey === "reel" && reel ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <video controls muted playsInline preload="none" poster={reel.posterSrc} src={reel.videoSrc} aria-label={ko ? reel.titleKo : reel.titleEn} className="aspect-video w-full rounded-lg bg-panel object-cover">
            <track kind="captions" src={EMPTY_VIDEO_VTT} srcLang={ko ? "ko" : "en"} label={ko ? "자막" : "Captions"} />
          </video>
        </div>
      ) : null}
      {openKey === "bgm" && bgm ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <audio controls preload="none" src={bgm.src} aria-label={ko ? bgm.titleKo : bgm.titleEn} className="w-full">
            <track kind="captions" src={EMPTY_VIDEO_VTT} srcLang={ko ? "ko" : "en"} label={ko ? "음원 정보" : "Track info"} />
          </audio>
        </div>
      ) : null}
      {openKey === "guide" && guide ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <audio controls preload="none" src={guide.src} aria-label={ko ? guide.titleKo : guide.titleEn} className="w-full">
            <track kind="captions" src={guide.captionsSrc} srcLang="ko" label={ko ? "한국어 자막" : "Korean captions"} default />
          </audio>
        </div>
      ) : null}
      {openKey === "video" && video ? (
        <div className="rounded-xl border border-line bg-card p-2.5">
          <video controls playsInline preload="none" poster={video.posterSrc} src={video.videoSrc} aria-label={ko ? video.titleKo : video.titleEn} className="aspect-video w-full rounded-lg bg-panel object-cover">
            <track kind="captions" src={video.captionsSrc ?? EMPTY_VIDEO_VTT} srcLang="ko" label={ko ? "한국어 자막" : "Korean captions"} default />
          </video>
        </div>
      ) : null}
    </div>
  );
}
