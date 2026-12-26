import { Pause, Volume2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { STUDIO_AUDIOVISUAL_PRESETS_6 } from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function buildCaptionDataUrl(title: string, note: string): string {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(`WEBVTT\n\n00:00.000 --> 00:12.000\n${title} — ${note}\n`)}`;
}

export function StudioAssetHubHeroStrip({
  disclosureContent,
}: {
  readonly disclosureContent: ReactNode;
}) {
  const bt = useBilingual("StudioAssetHubHeroStrip");
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const [selectedPresetIndex, setSelectedPresetIndex] = useState(0);
  const [audioOpen, setAudioOpen] = useState(false);

  const auditionPresets = STUDIO_AUDIOVISUAL_PRESETS_6.slice(0, 3);
  const activePreset = auditionPresets[selectedPresetIndex] ?? auditionPresets[0]!;
  const activeTitle = bt(activePreset.titleKo, activePreset.titleEn);
  const activeAudioLabel = bt(activePreset.audioLabelKo, activePreset.audioLabelEn);

  return (
    <div className="[word-break:keep-all]" data-testid="studio-asset-hub-hero-strip">
        <AtelierPageVisualHero
          testId="hero-studio-asset-hub"
          imageSrc="/brand/atelier-page-heroes/studio-asset-drawer-atelier-hero.webp"
          jewelIconSrc="/brand/toonstudio-premium-icons/market.webp"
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
            { label: bt("권리 확인", "Rights"), value: bt("BOM 검증", "BOM check") },
            { label: bt("음원 기준", "Audio"), value: "-14 LUFS" },
          ]}
          disclosureLabel={bt("소재 선택 가이드와 활용 예시", "Material selection guide and examples")}
          disclosureCount={4}
        >
          {disclosureContent}
          <JewelStudioMediaDock heroId="studio-asset-drawer-atelier" ko={isKo} />
        </AtelierPageVisualHero>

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
    </div>
  );
}
