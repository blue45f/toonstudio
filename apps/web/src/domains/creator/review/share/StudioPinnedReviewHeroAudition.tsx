import { Film, Headphones, Layers, Play, ShieldCheck, X } from "lucide-react";
import { useState } from "react";

import {
  findStudioAudiovisualArtwork,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  type StudioAudiovisualPreset,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { PinnedDiffModeId, WatermarkPolicyId } from "./pinned-review-showcase-csv";

export interface StudioPinnedReviewHeroAuditionProps {
  readonly itemCount: number;
  readonly diffMode: PinnedDiffModeId;
  readonly watermarkPolicy: WatermarkPolicyId;
  readonly onChangeDiffMode: (mode: PinnedDiffModeId) => void;
  readonly onChangeWatermarkPolicy: (policy: WatermarkPolicyId) => void;
}

const REVIEW_PRESET_IDS = [
  "preset-camera-dolly",
  "preset-foley-turn",
  "preset-ducking-guide",
] as const;

const DIFF_MODES: readonly { readonly id: PinnedDiffModeId; readonly ko: string; readonly en: string }[] = [
  { id: "side-by-side-sync", ko: "나란히 비교", en: "Side-by-side" },
  { id: "onion-skin-50pct", ko: "어니언 스킨 50%", en: "Onion skin 50%" },
  { id: "pixel-delta-heatmap", ko: "픽셀 변화 맵", en: "Pixel delta map" },
];

const WATERMARK_POLICIES: readonly { readonly id: WatermarkPolicyId; readonly ko: string; readonly en: string }[] = [
  { id: "c2pa-public-verified", ko: "C2PA 공개 검증", en: "C2PA public verified" },
  { id: "reviewer-id-trace", ko: "검수자 식별 표기", en: "Reviewer ID trace" },
  { id: "clean-press-kit", ko: "보도자료 클린본", en: "Clean press kit" },
];

const REVIEW_PRESETS: readonly StudioAudiovisualPreset[] = REVIEW_PRESET_IDS
  .map((id) => STUDIO_AUDIOVISUAL_PRESETS_6.find((preset) => preset.id === id))
  .filter((preset): preset is StudioAudiovisualPreset => Boolean(preset));

const CHIP_BTN =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function buildReviewCaptionVtt(title: string, note: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:08.000\n${title} - ${note}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

export function StudioPinnedReviewHeroAudition({
  itemCount,
  diffMode,
  watermarkPolicy,
  onChangeDiffMode,
  onChangeWatermarkPolicy,
}: StudioPinnedReviewHeroAuditionProps) {
  const bt = useBilingual("StudioPinnedReviewShowcasePage");
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    REVIEW_PRESETS[0]?.id ?? "preset-foley-turn",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);

  const activePreset =
    REVIEW_PRESETS.find((item) => item.id === selectedPresetId) ?? REVIEW_PRESETS[0]!;
  const activeArtwork = findStudioAudiovisualArtwork(activePreset.artworkId);
  const presetTitle = isKo ? activePreset.titleKo : activePreset.titleEn;
  const presetBadge = isKo ? activePreset.badgeKo : activePreset.badgeEn;
  const presetAudioLabel = isKo ? activePreset.audioLabelKo : activePreset.audioLabelEn;
  const artworkCaption = isKo ? activeArtwork.captionKo : activeArtwork.captionEn;

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    setAudioOpen(false);
    setVideoOpen(false);
  };

  return (
    <div data-testid="pinned-review-hero-audition" className="mt-6 space-y-4">
      <AtelierPageVisualHero
        testId="hero-pinned-review"
        imageSrc="/brand/atelier-page-heroes/hero-pinned-review.webp"
        imageAlt={bt(
          "승인된 고정 검수본 공개 전시 아틀리에 일러스트",
          "Approved pinned review showcase atelier illustration",
        )}
        eyebrow={bt("검수 아틀리에 · 오디오 가이드", "Review atelier & audio guide")}
        title={bt("공개 승인된 고정 검수본", "Publicly approved pinned snapshots")}
        subtitle={bt(
          "작가가 공개 승인한 확정 검수본만 모았어요.",
          "Curated immutable snapshots creators approved for public viewing.",
        )}
        chips={[
          { label: bt("표시 승인본", "Snapshots"), value: `${itemCount}` },
          { label: bt("음량 기준", "Loudness"), value: `${activePreset.loudnessLufs} LUFS` },
          { label: bt("대사 더킹", "Ducking"), value: `${activePreset.duckingDb} dB` },
        ]}
        disclosureLabel={bt("공개 승인 기준과 비노출 범위 보기", "Public approval policy & privacy scope")}
        disclosureCount={2}
      >
        <p className="m-0">
          {bt(
            "일반 작품 공개와 별도로, 승인된 고정 검수본 중 제작자가 공개 전시에 명시적으로 동의한 이미지만 표시해요. 원고의 최신 편집본이나 내부 검수 메모는 노출하지 않아요.",
            "Separate from regular publishing, this shows only images from approved, pinned review snapshots whose creators explicitly agreed to show them. Latest drafts and internal review notes are never exposed.",
          )}
        </p>
        <p className="m-0">
          {bt(
            "아래 비교 모드와 워터마크 정책은 주소 쿼리(?diff, ?watermark)와 승인본 목록 CSV 내보내기에 함께 반영돼요.",
            "The comparison mode and watermark policy below stay synced to the URL query (?diff, ?watermark) and exported CSV.",
          )}
        </p>
      </AtelierPageVisualHero>

      <section
        data-testid="pinned-review-preset-audition-strip"
        aria-label={bt("검수 보기 프리셋 및 시청각 미리듣기", "Review view presets and audio-visual audition")}
        className="rounded-2xl border border-line bg-card p-4 [word-break:keep-all]"
      >
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              {bt("비교 보기 프리셋", "Comparison preset")}
            </span>
            <div
              role="group"
              aria-label={bt("비교 모드 선택", "Choose comparison mode")}
              className="flex flex-wrap gap-2"
            >
              {DIFF_MODES.map((option) => {
                const active = diffMode === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`pinned-diff-preset-${option.id}`}
                    aria-pressed={active}
                    onClick={() => onChangeDiffMode(option.id)}
                    className={cn(
                      CHIP_BTN,
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
                    )}
                  >
                    {isKo ? option.ko : option.en}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-2">
              <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
              {bt("워터마크 정책 프리셋", "Watermark policy preset")}
            </span>
            <div
              role="group"
              aria-label={bt("워터마크 정책 선택", "Choose watermark policy")}
              className="flex flex-wrap gap-2"
            >
              {WATERMARK_POLICIES.map((option) => {
                const active = watermarkPolicy === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    data-testid={`pinned-watermark-preset-${option.id}`}
                    aria-pressed={active}
                    onClick={() => onChangeWatermarkPolicy(option.id)}
                    className={cn(
                      CHIP_BTN,
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
                    )}
                  >
                    {isKo ? option.ko : option.en}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <PageExtra>
          <div className="mt-4 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Headphones className="size-4 shrink-0 text-accent" aria-hidden="true" />
                <span className="text-xs font-bold text-fg">
                  {bt("검수 브리핑 · 사운드 연출 미리듣기", "Review briefing & sound audition")}
                </span>
                <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                  {presetBadge}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <AudioSpectrumMeter
                  active={audioOpen || videoOpen}
                  mode="speech"
                  size="compact"
                  bars={6}
                  bpm={112}
                />
                <button
                  type="button"
                  data-testid="pinned-review-audio-toggle"
                  aria-pressed={audioOpen}
                  onClick={() => setAudioOpen((prev) => !prev)}
                  className={cn(
                    CHIP_BTN,
                    audioOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent",
                  )}
                >
                  {audioOpen ? <X className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}
                  {audioOpen ? bt("오디오 닫기", "Close audio") : bt("오디오 미리듣기", "Audition audio")}
                </button>
                {activePreset.videoSrc ? (
                  <button
                    type="button"
                    data-testid="pinned-review-video-toggle"
                    aria-pressed={videoOpen}
                    onClick={() => setVideoOpen((prev) => !prev)}
                    className={cn(
                      CHIP_BTN,
                      videoOpen
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent",
                    )}
                  >
                    {videoOpen ? <X className="size-3.5" aria-hidden="true" /> : <Film className="size-3.5" aria-hidden="true" />}
                    {videoOpen ? bt("영상 닫기", "Close study") : bt("카메라 스터디 보기", "Watch camera study")}
                  </button>
                ) : null}
              </div>
            </div>

            <div
              role="group"
              aria-label={bt("시청각 오디션 프리셋", "Audio-visual audition presets")}
              className="mt-3 flex flex-wrap gap-2"
            >
              {REVIEW_PRESETS.map((preset) => {
                const selected = preset.id === activePreset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`pinned-review-av-preset-${preset.id}`}
                    aria-pressed={selected}
                    onClick={() => handleSelectPreset(preset.id)}
                    className={cn(
                      CHIP_BTN,
                      selected
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:border-accent/50 hover:text-fg",
                    )}
                  >
                    {isKo ? preset.titleKo : preset.titleEn}
                  </button>
                );
              })}
            </div>

            {audioOpen ? (
              <div data-testid="pinned-review-audio-slot" className="mt-3 rounded-xl border border-accent/40 bg-panel p-3">
                <span className="mb-2 block text-xs font-semibold text-fg">
                  {presetAudioLabel}
                </span>
                <audio
                  key={activePreset.id}
                  data-testid="pinned-review-audio-player"
                  controls
                  preload="none"
                  src={activePreset.audioSrc}
                  aria-label={presetAudioLabel}
                  className="w-full"
                >
                  <track
                    kind="captions"
                    src={buildReviewCaptionVtt(presetTitle, artworkCaption)}
                    srcLang={isKo ? "ko" : "en"}
                    label={bt("자막", "Captions")}
                    default
                  />
                </audio>
              </div>
            ) : null}

            {videoOpen && activePreset.videoSrc ? (
              <div data-testid="pinned-review-video-slot" className="mt-3 overflow-hidden rounded-xl border border-accent/40 bg-panel p-2">
                <video
                  key={activePreset.id}
                  data-testid="pinned-review-video-player"
                  controls
                  preload="none"
                  playsInline
                  poster={activePreset.videoPoster}
                  src={activePreset.videoSrc}
                  aria-label={`${presetTitle} ${bt("미리보기 영상", "preview video")}`}
                  className="aspect-video w-full rounded-lg object-cover"
                >
                  <track
                    kind="captions"
                    src={buildReviewCaptionVtt(presetTitle, artworkCaption)}
                    srcLang={isKo ? "ko" : "en"}
                    label={bt("자막", "Captions")}
                    default
                  />
                </video>
              </div>
            ) : null}
          </div>
        </PageExtra>
      </section>
    </div>
  );
}
