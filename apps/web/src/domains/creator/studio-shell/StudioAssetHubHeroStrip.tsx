import { ArrowRight, Pause, Volume2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import {
  STUDIO_AUDIOVISUAL_PRESETS_6,
  findStudioAudiovisualArtwork,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

interface AssetHubLaneTile {
  readonly id: string;
  readonly href: string;
  readonly imageSrc: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
}

function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:12.000\n${title} — ${note}\n`)}`;
}

export function StudioAssetHubHeroStrip({
  projectId,
  disclosureContent,
}: {
  readonly projectId: string | null;
  readonly disclosureContent: ReactNode;
}) {
  const bt = useBilingual("StudioAssetHubHeroStrip");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [selectedPresetIndex, setSelectedPresetIndex] = useState(0);
  const [audioOpen, setAudioOpen] = useState(false);

  const brushArt = findStudioAudiovisualArtwork("av-brush-pigment");
  const foleyArt = findStudioAudiovisualArtwork("av-foley-desk");
  const projectSuffix = projectId ? `?project=${encodeURIComponent(projectId)}` : "";

  const lanes: readonly AssetHubLaneTile[] = [
    {
      id: "brushes",
      href: `/studio/assets/brushes/new${projectSuffix}`,
      imageSrc: brushArt.src,
      labelKo: "브러시 · 질감 팩",
      labelEn: "Brushes & Grain",
      tagKo: "필압 · 스크린톤",
      tagEn: "Nib & screentone",
    },
    {
      id: "bg3d",
      href: `/studio/bg3d${projectSuffix}`,
      imageSrc: "/brand/atelier-editorial/start-bg3d-stage.webp",
      labelKo: "3D 배경 스테이지",
      labelEn: "3D Background Stage",
      tagKo: "투시 · 선화 추출",
      tagEn: "Perspective & ink",
    },
    {
      id: "essentials",
      href: `/studio/assets?view=essentials${projectId ? `&project=${encodeURIComponent(projectId)}` : ""}`,
      imageSrc: "/brand/atelier-editorial/hero-sunlit-atelier.webp",
      labelKo: "CC0 기본 제작 소재",
      labelEn: "CC0 Starter Pack",
      tagKo: "무료 상업 이용",
      tagEn: "Commercial ready",
    },
    {
      id: "audio",
      href: `/studio/music${projectSuffix}`,
      imageSrc: foleyArt.src,
      labelKo: "장면 BGM · 폴리음",
      labelEn: "Scene BGM & Foley",
      tagKo: "-14 LUFS · 더킹",
      tagEn: "-14 LUFS · Ducking",
    },
  ];

  const auditionPresets = STUDIO_AUDIOVISUAL_PRESETS_6.slice(0, 3);
  const activePreset = auditionPresets[selectedPresetIndex] ?? auditionPresets[0]!;
  const activeTitle = bt(activePreset.titleKo, activePreset.titleEn);
  const activeAudioLabel = bt(activePreset.audioLabelKo, activePreset.audioLabelEn);

  return (
    <Container size="wide" className="pt-5">
      <div className="grid gap-3 [word-break:keep-all]" data-testid="studio-asset-hub-hero-strip">
        <AtelierPageVisualHero
          testId="hero-studio-asset-hub"
          imageSrc="/brand/atelier-page-heroes/hero-studio-asset-hub.webp"
          imageAlt={bt(
            "브러시와 3D 건축 모델, 캐릭터 시트와 음원 큐 카드가 정돈된 창작 소재 보관함 일러스트",
            "Illustration of a creator materials hub organizing brushes, 3D architectural models, character sheets, and sound cues",
          )}
          eyebrow={bt("창작 소재 허브", "Creator Materials Hub")}
          title={bt("한곳에서 고르는 창작 소재", "Pick every creative asset in one hub")}
          subtitle={bt(
            "브러시·3D·음원 소재를 프로젝트에 바로 연결해요.",
            "Connect brushes, 3D scenes, and audio cues straight to your project.",
          )}
          chips={[
            { label: bt("연결 영역", "Lanes"), value: bt("4종", "4") },
            { label: bt("권리 확인", "Rights"), value: bt("BOM 검증", "BOM check") },
            { label: bt("음원 기준", "Audio"), value: "-14 LUFS" },
          ]}
          disclosureLabel={bt("소재 선택 가이드와 활용 예시", "Material selection guide and examples")}
          disclosureCount={3}
        >
          {disclosureContent}
        </AtelierPageVisualHero>

        <section
          aria-label={bt("소재 빠른 분류와 오디오 큐 미리 듣기", "Quick material lanes and audio cue audition")}
          className="grid gap-3 rounded-2xl border border-line bg-card p-3 sm:p-4"
        >
          <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
            {lanes.map((lane) => (
              <Link
                key={lane.id}
                href={lane.href}
                data-testid={`asset-hub-lane-${lane.id}`}
                className="group flex min-h-11 flex-col overflow-hidden rounded-xl border border-line bg-panel text-left transition-colors hover:border-accent/55 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="block aspect-video w-full overflow-hidden border-b border-line/70 bg-canvas">
                  <img
                    src={lane.imageSrc}
                    alt=""
                    aria-hidden="true"
                    width={480}
                    height={270}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </span>
                <span className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="min-w-0">
                    <strong className="block truncate text-xs font-bold text-fg">
                      {bt(lane.labelKo, lane.labelEn)}
                    </strong>
                    <span className="block truncate text-xs text-fg-3">
                      {bt(lane.tagKo, lane.tagEn)}
                    </span>
                  </span>
                  <ArrowRight size={14} aria-hidden="true" className="shrink-0 text-fg-3 group-hover:text-accent" />
                </span>
              </Link>
            ))}
          </div>

          <PageExtra>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {auditionPresets.map((preset, index) => {
                  const selected = index === selectedPresetIndex;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`asset-hub-audio-preset-${preset.id}`}
                      aria-pressed={selected}
                      onClick={() => setSelectedPresetIndex(index)}
                      className={`min-h-11 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                        selected
                          ? "border-accent bg-accent-soft/45 text-accent"
                          : "border-line bg-panel text-fg-2 hover:border-accent/45 hover:text-fg"
                      }`}
                    >
                      {bt(preset.titleKo, preset.titleEn)}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="asset-hub-audio-toggle"
                  aria-pressed={audioOpen}
                  onClick={() => setAudioOpen((prev) => !prev)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {audioOpen ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                  <span>{audioOpen ? bt("큐 닫기", "Hide cue") : activeAudioLabel}</span>
                </button>
                <AudioSpectrumMeter active={audioOpen} bpm={112} bars={7} mode="sfx" size="compact" />
              </div>
            </div>

            {audioOpen ? (
              <div className="rounded-xl border border-accent/40 bg-panel p-2.5">
                <audio
                  key={activePreset.id}
                  data-testid="asset-hub-audition-audio"
                  controls
                  preload="none"
                  src={activePreset.audioSrc}
                  aria-label={`${activeTitle} ${bt("소재 오디오 미리 듣기", "audio asset preview")}`}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={buildCaptionDataUrl(activeTitle, bt(activePreset.badgeKo, activePreset.badgeEn))}
                    srcLang={isKo ? "ko" : "en"}
                    label={bt("소재 큐 자막", "Asset cue captions")}
                    default
                  />
                </audio>
              </div>
            ) : null}
          </PageExtra>
        </section>
      </div>
    </Container>
  );
}
