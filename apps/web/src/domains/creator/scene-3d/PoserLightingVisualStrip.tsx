import { ChevronDown, Headphones, Square, Sun } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { GoogleVidsWalkthroughDock } from "@/shared/components/GoogleVidsWalkthroughDock";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

import type { LightingMoodId } from "./multi-actor-stage-types";

export interface PoserLightingVisualStripProps {
  readonly activeLensMm: number;
  readonly activeSolverLabel: string;
  readonly lightingMoodId: LightingMoodId;
  readonly onSelectLightingMood: (moodId: LightingMoodId) => void;
}

const LIGHTING_MOOD_BUTTONS: readonly {
  readonly id: LightingMoodId;
  readonly ko: string;
  readonly en: string;
}[] = [
  { id: "morning-sun", ko: "아침 햇살", en: "Morning Sun" },
  { id: "sunset-backlight", ko: "노을 역광", en: "Sunset Rim" },
  { id: "night-neon", ko: "야간 역광", en: "Night Backlight" },
] as const;

const POSER_CRAFT_ARTWORK = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-3d-poser-rig",
)!;

const POSER_AUDIO_GUIDE = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (item) => item.id === "guide-3d-poser-lift3d",
)!;

const POSER_AV_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (item) => item.id === "preset-3d-poser-lens",
)!;

/**
 * 3D 포저 상단 시각 히어로 및 조명 프리셋 · 원화 스터디 · 클릭 마운트 오디오 브리핑 스트립.
 * - 단일 h1 계약을 지키기 위해 AtelierPageVisualHero의 h2를 페이지 헤더 아래에 배치한다.
 * - 초기 렌더에는 audio 요소를 마운트하지 않으며, 사용자가 버튼을 누를 때만 preload="none"으로 마운트한다.
 */
export function PoserLightingVisualStrip({
  activeLensMm,
  activeSolverLabel,
  lightingMoodId,
  onSelectLightingMood,
}: PoserLightingVisualStripProps): ReactElement {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string): string => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const activeMood =
    LIGHTING_MOOD_BUTTONS.find((item) => item.id === lightingMoodId) ?? LIGHTING_MOOD_BUTTONS[0]!;

  return (
    <div data-testid="poser-lighting-visual-strip" className="w-full [word-break:keep-all]">
      <AtelierPageVisualHero
        testId="hero-studio-poser"
        imageSrc="/brand/atelier-page-heroes/poser-lighting-rig-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/poser.webp"
        imageAlt={pick(
          "3D 포저 관절 마네킹과 5렌즈 3점 림라이트 작업대 원화",
          "3D Poser articulated mannequin and five-lens three-point rim lighting workbench artwork",
        )}
        eyebrow={pick("3D 포저 · 5렌즈 조명", "3D Poser · 5-Lens Lighting")}
        title={pick(
          "관절 포즈와 3점 림라이트를 한 화면에서 맞춰요",
          "Compose articulated poses and rim lighting in one view",
        )}
        subtitle={pick(
          "18mm 과장 투시부터 85mm 인물 압축까지 렌즈 화각과 조명 각도를 바로 확인해 컷으로 넘겨요.",
          "Inspect 18mm foreshortening to 85mm telephoto compression and three-point lighting before staging cuts.",
        )}
        chips={[
          { label: pick("렌즈", "Lens"), value: `${activeLensMm}mm` },
          { label: pick("관절 보정", "Balance"), value: activeSolverLabel },
          { label: pick("조명 분위기", "Lighting"), value: pick(activeMood.ko, activeMood.en) },
        ]}
        primaryAction={
          <div
            role="group"
            aria-label={pick("빠른 조명 분위기 전환", "Quick lighting mood switch")}
            className="flex flex-wrap items-center gap-2"
          >
            {LIGHTING_MOOD_BUTTONS.map((mood) => {
              const active = lightingMoodId === mood.id;
              return (
                <button
                  key={mood.id}
                  type="button"
                  data-testid={`poser-hero-lighting-${mood.id}`}
                  aria-pressed={active}
                  onClick={() => onSelectLightingMood(mood.id)}
                  className={
                    active
                      ? "inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      : "inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  }
                >
                  <Sun size={14} aria-hidden="true" />
                  <span>{pick(mood.ko, mood.en)}</span>
                </button>
              );
            })}
          </div>
        }
        disclosureLabel={pick(
          "5렌즈 리깅 원화 스터디 · 오디오 브리핑",
          "5-Lens Rigging Craft Study & Audio Briefing",
        )}
        disclosureCount={4}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <article className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="overflow-hidden rounded-lg border border-line bg-panel">
              <img
                src={POSER_CRAFT_ARTWORK.src}
                alt={pick(POSER_CRAFT_ARTWORK.titleKo, POSER_CRAFT_ARTWORK.titleEn)}
                width={POSER_CRAFT_ARTWORK.width}
                height={POSER_CRAFT_ARTWORK.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(POSER_CRAFT_ARTWORK.titleKo, POSER_CRAFT_ARTWORK.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {pick(POSER_CRAFT_ARTWORK.tagKo, POSER_CRAFT_ARTWORK.tagEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(POSER_CRAFT_ARTWORK.captionKo, POSER_CRAFT_ARTWORK.captionEn)}
              </p>
            </div>
          </article>

          <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(POSER_AUDIO_GUIDE.titleKo, POSER_AUDIO_GUIDE.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {pick(POSER_AV_PRESET.badgeKo, POSER_AV_PRESET.badgeEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(
                  "렌즈 화각 전환과 림라이트 배치 요령을 2분 음성 브리핑으로 정리했어요. 버튼을 누를 때만 오디오를 불러와요.",
                  "A two-minute audio briefing covering lens framing and rim-light placement. Audio loads only after you click.",
                )}
              </p>
            </div>

            <div className="grid gap-2">
              <button
                type="button"
                data-testid="poser-audio-briefing-toggle"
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
                    : pick(POSER_AV_PRESET.audioLabelKo, POSER_AV_PRESET.audioLabelEn)}
                </span>
              </button>

              {audioOpen ? (
                <audio
                  data-testid="poser-audio-briefing-player"
                  src={POSER_AUDIO_GUIDE.src}
                  controls
                  preload="none"
                  className="w-full"
                  aria-label={pick(POSER_AUDIO_GUIDE.titleKo, POSER_AUDIO_GUIDE.titleEn)}
                >
                  <track
                    kind="captions"
                    src={POSER_AUDIO_GUIDE.captionsSrc}
                    srcLang={ko ? "ko" : "en"}
                    label={pick(POSER_AUDIO_GUIDE.titleKo, POSER_AUDIO_GUIDE.titleEn)}
                  />
                </audio>
              ) : null}
            </div>
          </article>
        </div>
        <JewelStudioMediaDock heroId="poser-lighting-rig-atelier" ko={ko} />
        <details
          data-testid="poser-vids-walkthrough-fold"
          className="group rounded-xl border border-line bg-card [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold text-fg transition-colors duration-150 hover:text-accent motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span>{pick("10초 3D 포즈→선화 흐름 · 집중음 보기", "10s 3D pose-to-ink preview & focus audio")}</span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className="shrink-0 text-accent transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="border-t border-line p-3">
            <GoogleVidsWalkthroughDock
              videoId="vids-3d-pose-to-ink"
              audioId="lyria-celadon-3d-atelier"
            />
          </div>
        </details>
      </AtelierPageVisualHero>
    </div>
  );
}
