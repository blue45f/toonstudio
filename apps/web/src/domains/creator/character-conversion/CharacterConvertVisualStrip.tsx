import { Headphones, Square } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { useI18n } from "@/shared/lib/i18n";

import type { ConversionDirection } from "./character-conversion-csv";
import type { ShapeEngine } from "./conversion-contract";

export interface CharacterConvertVisualStripProps {
  readonly kind: ConversionDirection;
  readonly engine: ShapeEngine;
  readonly qualitySizePx: number;
}

const LOCAL_AI_CRAFT = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-local-ai-workbench",
)!;

const POSER_CRAFT = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-3d-poser-rig",
)!;

const GUIDE_3D_AUDIO = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (item) => item.id === "guide-3d-poser-lift3d",
)!;

/**
 * 캐릭터 2D ↔ 3D 변환 시각 히어로 및 로컬 키트 · 클릭 마운트 오디오 가이드 스트립.
 * - 라우터 훅을 호출하지 않아 독립 렌더에서도 안전하다.
 * - 초기 렌더에는 audio 요소를 마운트하지 않으며 버튼 클릭 시 preload="none"으로 마운트한다.
 */
export function CharacterConvertVisualStrip({
  kind,
  engine,
  qualitySizePx,
}: CharacterConvertVisualStripProps): ReactElement {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string): string => (ko ? koText : enText);
  const [audioOpen, setAudioOpen] = useState(false);

  const directionValue =
    kind === "shape"
      ? pick("2D → 3D 입력 준비", "2D → 3D Prep")
      : pick("3D → 2D 패스 렌더", "3D → 2D Passes");
  const modeValue =
    kind === "shape"
      ? engine === "triposr"
        ? "TripoSR"
        : "TRELLIS"
      : pick("6종 렌더 패스", "6 Render Passes");

  return (
    <div data-testid="character-convert-visual-strip" className="[word-break:keep-all]">
      <AtelierPageVisualHero
        testId="hero-character-convert"
        imageSrc="/brand/atelier-page-heroes/character-convert-prism-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/convert.webp"
        imageAlt={pick(
          "캐릭터 2D 시트와 3D 턴어라운드 렌더 패스를 나란히 점검하는 아틀리에 일러스트",
          "Atelier illustration comparing a 2D character sheet alongside 3D turnaround render passes",
        )}
        eyebrow={pick("캐릭터 2D ↔ 3D 변환 랩", "Character 2D ↔ 3D Conversion Lab")}
        title={pick(
          "2D 원화와 3D 캐릭터 패스를 기기 안에서 안전하게 변환해요",
          "Prepare 2D sheets and 3D character passes safely on your device",
        )}
        subtitle={pick(
          "여백 정규화부터 6종 렌더 패스 추출까지 로컬에서 정리해 ZIP 실행 키트로 묶어 드려요.",
          "Normalize margins or render six passes locally, then bundle everything into an offline ZIP kit.",
        )}
        chips={[
          { label: pick("작업 방향", "Direction"), value: directionValue },
          { label: pick("구성", "Pipeline"), value: modeValue },
          { label: pick("해상도", "Resolution"), value: `${qualitySizePx}px` },
        ]}
        disclosureLabel={pick(
          "로컬 AI 키트 · 3D 캐릭터 패스 참고 및 오디오 가이드",
          "Local AI Kit & 3D Pass Reference with Audio Guide",
        )}
        disclosureCount={3}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <article className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="overflow-hidden rounded-lg border border-line bg-panel">
              <img
                src={kind === "shape" ? LOCAL_AI_CRAFT.src : POSER_CRAFT.src}
                alt={
                  kind === "shape"
                    ? pick(LOCAL_AI_CRAFT.titleKo, LOCAL_AI_CRAFT.titleEn)
                    : pick(POSER_CRAFT.titleKo, POSER_CRAFT.titleEn)
                }
                width={LOCAL_AI_CRAFT.width}
                height={LOCAL_AI_CRAFT.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {kind === "shape"
                    ? pick(LOCAL_AI_CRAFT.titleKo, LOCAL_AI_CRAFT.titleEn)
                    : pick(POSER_CRAFT.titleKo, POSER_CRAFT.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {kind === "shape"
                    ? pick(LOCAL_AI_CRAFT.tagKo, LOCAL_AI_CRAFT.tagEn)
                    : pick(POSER_CRAFT.tagKo, POSER_CRAFT.tagEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {kind === "shape"
                  ? pick(LOCAL_AI_CRAFT.captionKo, LOCAL_AI_CRAFT.captionEn)
                  : pick(POSER_CRAFT.captionKo, POSER_CRAFT.captionEn)}
              </p>
            </div>
          </article>

          <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(GUIDE_3D_AUDIO.titleKo, GUIDE_3D_AUDIO.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {pick(GUIDE_3D_AUDIO.badgeKo, GUIDE_3D_AUDIO.badgeEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(
                  "원화 비율 보정과 3D 렌더 패스 활용 팁을 2분 음성 브리핑으로 들을 수 있어요.",
                  "Hear a two-minute briefing on reference framing and 3D character render passes.",
                )}
              </p>
            </div>

            <div className="grid gap-2">
              <button
                type="button"
                data-testid="character-convert-audio-toggle"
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
                    ? pick("오디오 닫기", "Close audio")
                    : pick("3D 캐릭터 오디오 브리핑 듣기", "Play 3D character audio briefing")}
                </span>
              </button>

              {audioOpen ? (
                <audio
                  data-testid="character-convert-audio-player"
                  src={GUIDE_3D_AUDIO.src}
                  controls
                  preload="none"
                  className="w-full"
                  aria-label={pick(GUIDE_3D_AUDIO.titleKo, GUIDE_3D_AUDIO.titleEn)}
                >
                  <track
                    kind="captions"
                    src={GUIDE_3D_AUDIO.captionsSrc}
                    srcLang={ko ? "ko" : "en"}
                    label={pick(GUIDE_3D_AUDIO.titleKo, GUIDE_3D_AUDIO.titleEn)}
                  />
                </audio>
              ) : null}
            </div>
          </article>
        </div>
        <JewelStudioMediaDock heroId="character-convert-prism-atelier" ko={ko} />
      </AtelierPageVisualHero>
    </div>
  );
}
