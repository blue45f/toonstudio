import { Headphones, Square, Volume2 } from "lucide-react";
import { useState, type ReactElement } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";

export interface SpatialReaderAmbientStripProps {
  readonly curvatureLabel: string;
  readonly gazeLabel: string;
  readonly panelCount: number;
}

const EMPTY_VTT_DATA_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const SPATIAL_CRAFT_ARTWORK = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-spatial-depth-scroll",
)!;

const SPATIAL_AMBIENT_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (item) => item.id === "preset-spatial-parallax",
)!;

const SPATIAL_AUDIO_GUIDE = NOTEBOOKLM_WAVE8_AUDIO_GUIDES_6.find(
  (item) => item.id === "guide-3d-poser-lift3d",
)!;

type SpatialAudioTrackId = "ambient" | "guide";

/**
 * 공간 리더 시차 깊이 시각 히어로 및 클릭 마운트 공간음·오디오 브리핑 스트립.
 * - 초기 마운트에는 role="status"와 audio 요소를 생성하지 않는다.
 * - 모든 버튼은 44px(min-h-11) 터치 영역을 준수하며 클릭 시에만 preload="none"으로 마운트한다.
 */
export function SpatialReaderAmbientStrip({
  curvatureLabel,
  gazeLabel,
  panelCount,
}: SpatialReaderAmbientStripProps): ReactElement {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const pick = (koText: string, enText: string): string => (ko ? koText : enText);
  const [activeAudioId, setActiveAudioId] = useState<SpatialAudioTrackId | null>(null);

  const toggleTrack = (trackId: SpatialAudioTrackId) => {
    setActiveAudioId((prev) => (prev === trackId ? null : trackId));
  };

  return (
    <div data-testid="spatial-reader-ambient-strip" className="[word-break:keep-all]">
      <AtelierPageVisualHero
        testId="hero-spatial-reader"
        imageSrc="/brand/atelier-page-heroes/spatial-reader-stage-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/spatial.webp"
        imageAlt={pick(
          "웹툰 컷이 3단 시차 평면과 곡면 캐노피 위에 펼쳐진 공간 리더 일러스트",
          "Spatial reader illustration with webtoon panels arranged across three parallax planes and a curved canopy",
        )}
        eyebrow={pick("공간 리더 · 시차 깊이 & 사운드", "Spatial Reader · Depth & Ambience")}
        title={pick(
          "전경·인물·배경을 3단 깊이와 공간음으로 감상해요",
          "Experience foreground, characters, and backdrops in 3-plane depth",
        )}
        subtitle={pick(
          "곡률 캐노피와 시선 포커스를 고르고, 필요할 때만 3D 공간 앰비언스와 음성 브리핑을 함께 재생해요.",
          "Tune canopy curvature and gaze focus, then audition spatial ambience or the guided briefing on demand.",
        )}
        chips={[
          { label: pick("곡률", "Curvature"), value: curvatureLabel },
          { label: pick("시선", "Focus"), value: gazeLabel },
          {
            label: pick("열린 컷", "Panels"),
            value: panelCount > 0 ? (ko ? `${panelCount}컷` : `${panelCount}`) : pick("대기", "Idle"),
          },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="spatial-ambient-audio-toggle"
              aria-pressed={activeAudioId === "ambient"}
              onClick={() => toggleTrack("ambient")}
              className={
                activeAudioId === "ambient"
                  ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {activeAudioId === "ambient" ? (
                <Square size={14} aria-hidden="true" />
              ) : (
                <Volume2 size={14} aria-hidden="true" />
              )}
              <span>
                {activeAudioId === "ambient"
                  ? pick("공간음 닫기", "Close ambience")
                  : pick(SPATIAL_AMBIENT_PRESET.audioLabelKo, SPATIAL_AMBIENT_PRESET.audioLabelEn)}
              </span>
            </button>

            <button
              type="button"
              data-testid="spatial-guide-audio-toggle"
              aria-pressed={activeAudioId === "guide"}
              onClick={() => toggleTrack("guide")}
              className={
                activeAudioId === "guide"
                  ? "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {activeAudioId === "guide" ? (
                <Square size={14} aria-hidden="true" />
              ) : (
                <Headphones size={14} aria-hidden="true" />
              )}
              <span>
                {activeAudioId === "guide"
                  ? pick("브리핑 닫기", "Close briefing")
                  : pick("3D·공간 연출 브리핑 듣기", "Play 3D & spatial briefing")}
              </span>
            </button>
          </div>
        }
        disclosureLabel={pick(
          "3단 시차 깊이 구조 원화 · 공간음 트랙 상세",
          "3-Plane Parallax Depth Artwork & Spatial Audio Tracks",
        )}
        disclosureCount={3}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <article className="grid gap-2.5 rounded-xl border border-line bg-card p-3">
            <div className="overflow-hidden rounded-lg border border-line bg-panel">
              <img
                src={SPATIAL_CRAFT_ARTWORK.src}
                alt={pick(SPATIAL_CRAFT_ARTWORK.titleKo, SPATIAL_CRAFT_ARTWORK.titleEn)}
                width={SPATIAL_CRAFT_ARTWORK.width}
                height={SPATIAL_CRAFT_ARTWORK.height}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <div className="grid gap-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(SPATIAL_CRAFT_ARTWORK.titleKo, SPATIAL_CRAFT_ARTWORK.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-accent">
                  {pick(SPATIAL_CRAFT_ARTWORK.tagKo, SPATIAL_CRAFT_ARTWORK.tagEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(SPATIAL_CRAFT_ARTWORK.captionKo, SPATIAL_CRAFT_ARTWORK.captionEn)}
              </p>
            </div>
          </article>

          <article className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-card p-3">
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-fg">
                  {pick(SPATIAL_AMBIENT_PRESET.titleKo, SPATIAL_AMBIENT_PRESET.titleEn)}
                </span>
                <span className="rounded-md border border-line bg-panel px-2 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {pick(SPATIAL_AMBIENT_PRESET.badgeKo, SPATIAL_AMBIENT_PRESET.badgeEn)}
                </span>
              </div>
              <p className="m-0 text-xs leading-relaxed text-fg-2">
                {pick(
                  "위 버튼을 눌러 공간 배경음(-14 LUFS) 또는 3D 포저·공간 리더 연출 브리핑(-16 LUFS, 자막 포함)을 필요할 때만 열어 청음할 수 있어요.",
                  "Use the buttons above to open the spatial backdrop ambience (-14 LUFS) or the 3D and spatial briefing (-16 LUFS, captioned) on demand.",
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2 tabular-nums">
              <span className="rounded-md border border-line bg-panel px-2 py-1">
                {pick("공간 배경음: background-3d-ambient.mp3", "Ambience: background-3d-ambient.mp3")}
              </span>
              <span className="rounded-md border border-line bg-panel px-2 py-1">
                {pick("자막 브리핑: guide-3d-poser-lift3d.vtt", "Captions: guide-3d-poser-lift3d.vtt")}
              </span>
            </div>
          </article>
        </div>
        <JewelStudioMediaDock heroId="spatial-reader-stage-atelier" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {activeAudioId === "ambient" ? (
          <div
            data-testid="spatial-ambient-audio-deck"
            className="mt-3 rounded-2xl border border-line bg-card p-3"
          >
            <p className="mb-2 text-xs font-semibold text-fg">
              {pick(SPATIAL_AMBIENT_PRESET.audioLabelKo, SPATIAL_AMBIENT_PRESET.audioLabelEn)}
            </p>
            <audio
              data-testid="spatial-ambient-audio-player"
              src={SPATIAL_AMBIENT_PRESET.audioSrc}
              controls
              preload="none"
              className="w-full"
              aria-label={pick(
                SPATIAL_AMBIENT_PRESET.audioLabelKo,
                SPATIAL_AMBIENT_PRESET.audioLabelEn,
              )}
            >
              <track
                kind="captions"
                src={EMPTY_VTT_DATA_URI}
                srcLang={ko ? "ko" : "en"}
                label={pick(
                  SPATIAL_AMBIENT_PRESET.audioLabelKo,
                  SPATIAL_AMBIENT_PRESET.audioLabelEn,
                )}
              />
            </audio>
          </div>
        ) : null}

        {activeAudioId === "guide" ? (
          <div
            data-testid="spatial-guide-audio-deck"
            className="mt-3 rounded-2xl border border-line bg-card p-3"
          >
            <p className="mb-2 text-xs font-semibold text-fg">
              {pick(SPATIAL_AUDIO_GUIDE.titleKo, SPATIAL_AUDIO_GUIDE.titleEn)}
            </p>
            <audio
              data-testid="spatial-guide-audio-player"
              src={SPATIAL_AUDIO_GUIDE.src}
              controls
              preload="none"
              className="w-full"
              aria-label={pick(SPATIAL_AUDIO_GUIDE.titleKo, SPATIAL_AUDIO_GUIDE.titleEn)}
            >
              <track
                kind="captions"
                src={SPATIAL_AUDIO_GUIDE.captionsSrc}
                srcLang={ko ? "ko" : "en"}
                label={pick(SPATIAL_AUDIO_GUIDE.titleKo, SPATIAL_AUDIO_GUIDE.titleEn)}
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
