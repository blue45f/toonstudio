import { Headphones, Play, Square } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";

const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const POSER_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-3d-poser-lens",
);
const STAGE_CRAFT_CARDS = GEMINI_ULTRA_STUDIO_CRAFT_8.filter(
  (item) => item.id === "craft-3d-poser-rig" || item.id === "craft-lift3d-maquette",
);

const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 생성 실험실 상단 시각 히어로 스트립.
 * 레이어 작화·이미지 제작·3D 구도 변환·영상 제작 흐름을 16:9 일러스트와 접이식 안내로 정리한다.
 */
export function GenerativeStageVisualStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const [audioOpen, setAudioOpen] = useState(false);

  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const briefingLabel = POSER_PRESET
    ? ko
      ? POSER_PRESET.audioLabelKo
      : POSER_PRESET.audioLabelEn
    : t("3D 포저·Lift3D 오디오 브리핑", "3D Poser & Lift3D Audio Briefing");

  return (
    <div data-testid="generative-stage-visual-strip" className="space-y-2.5 [word-break:keep-all]">
      <AtelierPageVisualHero
        testId="generative-stage-visual-hero"
        imageSrc="/brand/atelier-page-heroes/studio-generative-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/discover.webp"
        imageAlt={t(
          "레이어 작화와 3D 구도, 영상 타임라인이 한 작업대 위에서 연결되는 생성 실험실 일러스트",
          "Generative lab desk connecting layered artwork, 3D framing, and motion timeline previews",
        )}
        eyebrow={t("생성 실험실 안내", "Generative Lab Overview")}
        title={t("레이어에서 3D·영상까지, 필요한 탭만 열어요", "Move from layers to 3D and motion on demand")}
        subtitle={t(
          "방문한 작업 탭만 지연 로드해 원고 입력을 보존하고, 서버 준비 상태를 먼저 확인한 뒤 실행해요.",
          "Each creation tab mounts only when visited, keeping your drafts intact and checking server readiness first.",
        )}
        chips={[
          { label: t("작업 탭", "Workspaces"), value: t("5개", "5") },
          { label: t("추론 확인", "Probe"), value: t("미디어 탭 지연", "Lazy on Media") },
          { label: t("출력", "Outputs"), value: t("2D · 3D · 영상", "2D · 3D · Video") },
        ]}
        actions={
          POSER_PRESET ? (
            <button
              type="button"
              data-testid="generative-stage-audio-btn"
              aria-pressed={audioOpen}
              onClick={() => setAudioOpen((open) => !open)}
              className={`${ACTION_BTN_BASE} ${
                audioOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              {audioOpen ? (
                <Square size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <Headphones size={15} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {audioOpen
                  ? t("3D 구도 브리핑 닫기", "Close 3D framing briefing")
                  : t("3D·공간 연출 브리핑 듣기", "Listen to 3D staging briefing")}
              </span>
            </button>
          ) : undefined
        }
        disclosureLabel={t("3D·2D 연계 참고 화보 보기", "View 3D-to-2D craft reference")}
        disclosureCount={STAGE_CRAFT_CARDS.length + 1}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {STAGE_CRAFT_CARDS.map((art) => {
            const artTitle = ko ? art.titleKo : art.titleEn;
            const artCaption = ko ? art.captionKo : art.captionEn;
            return (
              <figure
                key={art.id}
                className="m-0 flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-card"
              >
                <img
                  src={art.src}
                  alt={artTitle}
                  width={art.width}
                  height={art.height}
                  loading="lazy"
                  decoding="async"
                  className="aspect-video w-full object-cover"
                />
                <figcaption className="grid gap-1 p-2.5 text-xs text-fg-2">
                  <strong className="font-semibold text-fg">{artTitle}</strong>
                  <span>{artCaption}</span>
                </figcaption>
              </figure>
            );
          })}
        </div>
        <JewelStudioMediaDock heroId="studio-generative-atelier" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {audioOpen && POSER_PRESET ? (
          <div
            data-testid="generative-stage-audio-dock"
            className="grid gap-2 rounded-2xl border border-line bg-panel p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <Play size={14} aria-hidden="true" className="text-accent" />
                {briefingLabel}
              </span>
              <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                {ko ? POSER_PRESET.badgeKo : POSER_PRESET.badgeEn}
              </span>
            </div>
            <audio
              data-testid="generative-stage-mounted-audio"
              controls
              preload="none"
              src={POSER_PRESET.audioSrc}
              aria-label={briefingLabel}
              className="w-full"
            >
              <track
                kind="captions"
                src={POSER_PRESET.captionsSrc ?? EMPTY_CAPTIONS_VTT}
                srcLang="ko"
                label={t("한국어 자막", "Korean captions")}
                default
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
