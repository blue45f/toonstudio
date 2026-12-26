import { Headphones, Square } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

import type {
  StudioLift3dGeometryMode,
  StudioLift3dSubject,
} from "./studio-lift3d-contract";

export interface Lift3dMaquetteHeroStripProps {
  readonly subject: StudioLift3dSubject;
  readonly resolution: number;
  readonly geometryMode: StudioLift3dGeometryMode;
}

const SUBJECT_DISPLAY: Readonly<
  Record<StudioLift3dSubject, { readonly ko: string; readonly en: string }>
> = {
  character: { ko: "캐릭터", en: "Character" },
  prop: { ko: "소품", en: "Prop" },
  background: { ko: "배경 부조", en: "Backdrop Relief" },
};

const LIFT3D_CRAFT_ARTWORK = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-lift3d-maquette",
)!;

const LIFT3D_AUDIO_GUIDE = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (item) => item.id === "guide-3d-poser-lift3d",
)!;

const LIFT3D_AV_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (item) => item.id === "preset-3d-poser-lens",
)!;

/**
 * Lift3D 2D → 3D 마케트 변환 시각 히어로 및 원화 스터디 · 클릭 마운트 오디오 가이드 스트립.
 * - 초기 마운트에는 role="status"와 audio 요소를 생성하지 않는다.
 */
export function Lift3dMaquetteHeroStrip({
  subject,
  resolution,
  geometryMode,
}: Lift3dMaquetteHeroStripProps): ReactElement {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string): string => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const subjectLabel = SUBJECT_DISPLAY[subject];
  const modeLabel =
    geometryMode === "parallax"
      ? pick("시차 카드", "Parallax Cards")
      : geometryMode === "relief"
        ? pick("부조 깊이", "Relief Depth")
        : pick("입체 팽창", "Solid Inflate");

  return (
    <div data-testid="lift3d-maquette-hero-strip" className="mt-4 [word-break:keep-all]">
      <AtelierPageVisualHero
        testId="hero-studio-lift3d"
        imageSrc="/brand/atelier-page-heroes/lift3d-sculpt-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/library.webp"
        imageAlt={pick(
          "2D 평면 스케치를 3D 배경 마케트와 GLB 메쉬로 세우는 작업대 일러스트",
          "Workbench artwork lifting a 2D sketch into a 3D room maquette and GLB mesh",
        )}
        eyebrow={pick("로컬 2D → 3D 마케트", "Local 2D to 3D Maquette")}
        title={pick(
          "원화 한 장으로 바로 쓰는 GLB 입체 모델을 만들어요",
          "Turn a single 2D drawing into a ready-to-stage GLB mesh",
        )}
        subtitle={pick(
          "실루엣 분리, 깊이 추정, 메쉬 생성까지 모두 기기 안에서 처리해 3D 배경 씬으로 곧장 옮겨요.",
          "Extract silhouettes, estimate depth, and export closed GLB meshes directly on your device.",
        )}
        chips={[
          { label: pick("피사체", "Subject"), value: pick(subjectLabel.ko, subjectLabel.en) },
          { label: pick("격자 해상도", "Grid"), value: `${resolution}px` },
          { label: pick("조형 방식", "Geometry"), value: modeLabel },
        ]}
        disclosureLabel={pick(
          "2D 평면도 → 3D 마케트 스터디 · 오디오 브리핑",
          "2D Plan to 3D Maquette Study & Audio Briefing",
        )}
        disclosureCount={2}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <article className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="overflow-hidden rounded-lg border border-line bg-panel">
              <img
                src={LIFT3D_CRAFT_ARTWORK.src}
                alt={pick(LIFT3D_CRAFT_ARTWORK.titleKo, LIFT3D_CRAFT_ARTWORK.titleEn)}
                width={LIFT3D_CRAFT_ARTWORK.width}
                height={LIFT3D_CRAFT_ARTWORK.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(LIFT3D_CRAFT_ARTWORK.titleKo, LIFT3D_CRAFT_ARTWORK.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {pick(LIFT3D_CRAFT_ARTWORK.tagKo, LIFT3D_CRAFT_ARTWORK.tagEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(LIFT3D_CRAFT_ARTWORK.captionKo, LIFT3D_CRAFT_ARTWORK.captionEn)}
              </p>
            </div>
          </article>

          <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(LIFT3D_AUDIO_GUIDE.titleKo, LIFT3D_AUDIO_GUIDE.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {pick(LIFT3D_AV_PRESET.badgeKo, LIFT3D_AV_PRESET.badgeEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(
                  "배경 투명 PNG 정리, 두께·깊이 조절, 3D 배경 편집기 연계 순서를 2분 오디오로 안내해요.",
                  "Listen to a two-minute briefing on transparent PNG prep, depth tuning, and 3D scene handoff.",
                )}
              </p>
            </div>

            <div className="grid gap-2">
              <button
                type="button"
                data-testid="lift3d-audio-briefing-toggle"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((prev) => !prev)}
                className={
                  audioOpen
                    ? "inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    : "inline-flex min-h-11 w-fit cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                }
              >
                {audioOpen ? (
                  <Square size={14} aria-hidden="true" />
                ) : (
                  <Headphones size={14} aria-hidden="true" />
                )}
                <span>
                  {audioOpen
                    ? pick("브리핑 플레이어 닫기", "Close briefing player")
                    : pick("3D 변환 오디오 브리핑 듣기", "Listen to 3D lift audio briefing")}
                </span>
              </button>

              {audioOpen ? (
                <audio
                  data-testid="lift3d-audio-briefing-player"
                  src={LIFT3D_AUDIO_GUIDE.src}
                  controls
                  preload="none"
                  className="w-full"
                  aria-label={pick(LIFT3D_AUDIO_GUIDE.titleKo, LIFT3D_AUDIO_GUIDE.titleEn)}
                >
                  <track
                    kind="captions"
                    src={LIFT3D_AUDIO_GUIDE.captionsSrc}
                    srcLang={ko ? "ko" : "en"}
                    label={pick(LIFT3D_AUDIO_GUIDE.titleKo, LIFT3D_AUDIO_GUIDE.titleEn)}
                  />
                </audio>
              ) : null}
            </div>
          </article>
        </div>
        <JewelStudioMediaDock heroId="lift3d-sculpt" ko={ko} />
      </AtelierPageVisualHero>
    </div>
  );
}
