import { Film, Headphones, Play, Square } from "lucide-react";
import { useState, type JSX } from "react";

import {
  STUDIO_AUDIOVISUAL_PRESETS_6,
  findStudioAudiovisualArtwork,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

import type { MotionAspectRatioId } from "./motion-webtoon-aspect-safezone";

export interface MotionWebtoonVisualHeroStripProps {
  readonly aspectRatio: MotionAspectRatioId;
  readonly scrollRig:
    | "zdepth-5layer-parallax"
    | "spring-balloon-physics"
    | "camera-shake-haptic";
  readonly cutCount: number;
  readonly onSelectScrollRig: (
    next: "zdepth-5layer-parallax" | "spring-balloon-physics" | "camera-shake-haptic",
  ) => void;
}

const EMPTY_VTT_DATA_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const QUICK_RIGS = [
  {
    id: "zdepth-5layer-parallax",
    ko: "5층 패럴랙스",
    en: "5-Layer Parallax",
  },
  {
    id: "spring-balloon-physics",
    ko: "스프링 말풍선",
    en: "Spring Balloons",
  },
  {
    id: "camera-shake-haptic",
    ko: "카메라 셰이크",
    en: "Camera Shake",
  },
] as const;

const VEO_STUDY_ITEMS = [
  {
    id: "dolly",
    artworkId: "av-camera-dolly" as const,
    presetId: "preset-camera-dolly",
    fallbackPoster: "/brand/gemini-veo-studies/study-hanok-dolly.webp",
    cueSrc: "/audio/flow-cues/atelier-focus.mp3",
    cueLabelKo: "아틀리에 포커스 BGM 청음",
    cueLabelEn: "Audition Atelier Focus BGM",
  },
  {
    id: "lighting",
    artworkId: "av-lighting-shift" as const,
    presetId: "preset-lighting-dusk",
    fallbackPoster: "/brand/gemini-veo-studies/study-dusk-lighting.webp",
    cueSrc: "/audio/flow-cues/citypop-night.mp3",
    cueLabelKo: "심야 시티팝 BGM 청음",
    cueLabelEn: "Audition Midnight Citypop BGM",
  },
] as const;

/**
 * 모션 웹툰 페이지 시각 히어로 및 카메라·조명 Veo 모션 스터디 접이식 프리뷰 스트립.
 * - 단일 h1 계약을 지키기 위해 AtelierPageVisualHero의 h2를 에디터 h1 뒤에 배치한다.
 * - 초기 렌더에는 video/audio 요소를 마운트하지 않으며 클릭 시 preload="none"으로 마운트한다.
 */
export function MotionWebtoonVisualHeroStrip({
  aspectRatio,
  scrollRig,
  cutCount,
  onSelectScrollRig,
}: MotionWebtoonVisualHeroStripProps): JSX.Element {
  const lang = useI18n((state) => state.lang);
  const isKo = lang.toLowerCase().startsWith("ko");
  const pick = (ko: string, en: string): string => (isKo ? ko : en);

  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [activeAudioId, setActiveAudioId] = useState<string | null>(null);

  const activeRigMeta = QUICK_RIGS.find((item) => item.id === scrollRig) ?? QUICK_RIGS[0];

  return (
    <div
      data-testid="motion-webtoon-visual-hero-strip"
      className="mx-auto my-4 max-w-[80rem] px-4 [word-break:keep-all]"
    >
      <AtelierPageVisualHero
        testId="hero-motion-webtoon"
        imageSrc="/brand/atelier-page-heroes/motion-webtoon-stage-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/motion.webp"
        imageAlt={pick(
          "모션 웹툰 카메라 워킹과 사운드 연출 작업대 일러스트",
          "Motion webtoon camera rigging and audio staging workbench illustration",
        )}
        eyebrow={pick("모션 웹툰 연출 보드", "Motion Webtoon Direction")}
        title={pick("컷에 모션과 소리를 더해요", "Bring panels to life with motion and sound")}
        subtitle={pick(
          "웹툰 컷에 카메라·BGM·대사 음성을 입혀요.",
          "Layer camera moves, BGM, and voice cues onto webtoon panels.",
        )}
        chips={[
          { label: pick("화면 비율", "Aspect"), value: aspectRatio },
          {
            label: pick("스크롤 리그", "Scroll Rig"),
            value: pick(activeRigMeta.ko, activeRigMeta.en),
          },
          {
            label: pick("현재 컷", "Cuts"),
            value: isKo ? `${cutCount}컷` : `${cutCount}`,
          },
        ]}
        primaryAction={
          <div
            role="group"
            aria-label={pick("빠른 스크롤 리그 전환", "Quick scroll rig switch")}
            className="flex flex-wrap items-center gap-2"
          >
            {QUICK_RIGS.map((rig) => {
              const pressed = scrollRig === rig.id;
              return (
                <button
                  key={rig.id}
                  type="button"
                  data-testid={`motion-hero-rig-${rig.id}`}
                  aria-pressed={pressed}
                  onClick={() => onSelectScrollRig(rig.id)}
                  className={
                    pressed
                      ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      : "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  }
                >
                  <Film size={14} aria-hidden="true" />
                  <span>{pick(rig.ko, rig.en)}</span>
                </button>
              );
            })}
          </div>
        }
        disclosureLabel={pick(
          "카메라 달리·조명 전환 Veo 모션 스터디 미리보기",
          "Preview camera dolly & lighting Veo motion studies",
        )}
        disclosureCount={VEO_STUDY_ITEMS.length + 1}
      >
        <div
          data-testid="motion-veo-study-grid"
          className="grid gap-3 md:grid-cols-2"
        >
          {VEO_STUDY_ITEMS.map((item) => {
            const artwork = findStudioAudiovisualArtwork(item.artworkId);
            const preset = STUDIO_AUDIOVISUAL_PRESETS_6.find((p) => p.id === item.presetId);
            const videoOpen = activeVideoId === item.id;
            const audioOpen = activeAudioId === item.id;

            return (
              <article
                key={item.id}
                data-testid={`motion-veo-study-card-${item.id}`}
                className="flex flex-col gap-2.5 rounded-xl border border-line bg-card p-3"
              >
                <div className="overflow-hidden rounded-lg border border-line bg-panel">
                  {videoOpen && preset?.videoSrc ? (
                    <video
                      data-testid={`motion-veo-video-${item.id}`}
                      src={preset.videoSrc}
                      poster={preset.videoPoster ?? item.fallbackPoster}
                      controls
                      preload="none"
                      playsInline
                      className="aspect-video w-full object-cover"
                    >
                      <track
                        kind="captions"
                        src={EMPTY_VTT_DATA_URI}
                        srcLang={isKo ? "ko" : "en"}
                        label={pick(artwork.titleKo, artwork.titleEn)}
                      />
                    </video>
                  ) : (
                    <img
                      src={artwork.src}
                      alt={pick(artwork.titleKo, artwork.titleEn)}
                      width={artwork.width}
                      height={artwork.height}
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        const target = event.currentTarget;
                        if (!target.dataset.fallbackApplied) {
                          target.dataset.fallbackApplied = "1";
                          target.src = item.fallbackPoster;
                        } else {
                          target.style.display = "none";
                        }
                      }}
                      className="aspect-video w-full object-cover"
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-fg">
                      {pick(artwork.titleKo, artwork.titleEn)}
                    </div>
                    <div className="mt-0.5 text-xs text-fg-2 tabular-nums">
                      {pick(preset?.badgeKo ?? artwork.tagKo, preset?.badgeEn ?? artwork.tagEn)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid={`motion-veo-toggle-${item.id}`}
                    aria-pressed={videoOpen}
                    onClick={() => setActiveVideoId(videoOpen ? null : item.id)}
                    className={
                      videoOpen
                        ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        : "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    }
                  >
                    {videoOpen ? (
                      <Square size={13} aria-hidden="true" />
                    ) : (
                      <Play size={13} aria-hidden="true" />
                    )}
                    <span>
                      {videoOpen
                        ? pick("모션 클립 닫기", "Close clip")
                        : pick("16:9 Veo 클립 보기", "Preview 16:9 Veo clip")}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid={`motion-cue-toggle-${item.id}`}
                    aria-pressed={audioOpen}
                    onClick={() => setActiveAudioId(audioOpen ? null : item.id)}
                    className={
                      audioOpen
                        ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        : "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    }
                  >
                    <Headphones size={13} aria-hidden="true" />
                    <span>
                      {audioOpen
                        ? pick("청음 닫기", "Close audio")
                        : pick(item.cueLabelKo, item.cueLabelEn)}
                    </span>
                  </button>
                </div>

                {audioOpen ? (
                  <audio
                    data-testid={`motion-cue-audio-${item.id}`}
                    src={item.cueSrc}
                    controls
                    preload="none"
                    className="w-full"
                    aria-label={pick(item.cueLabelKo, item.cueLabelEn)}
                  >
                    <track
                      kind="captions"
                      src={EMPTY_VTT_DATA_URI}
                      srcLang={isKo ? "ko" : "en"}
                      label={pick(item.cueLabelKo, item.cueLabelEn)}
                    />
                  </audio>
                ) : null}
              </article>
            );
          })}
        </div>
        <JewelStudioMediaDock heroId="motion-webtoon-stage" ko={isKo} />
      </AtelierPageVisualHero>
    </div>
  );
}
