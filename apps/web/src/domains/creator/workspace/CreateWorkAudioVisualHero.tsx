import { Film, Headphones, Play, X } from "lucide-react";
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

export interface CreateWorkAudioVisualHeroProps {
  readonly title: string;
  readonly pageCount: number;
  readonly hasMotionFx: boolean;
  readonly remixAllowed: boolean;
  readonly description?: string | null;
}

const WORK_PRESET_IDS = [
  "preset-camera-dolly",
  "preset-foley-turn",
  "preset-ducking-guide",
] as const;

const WORK_PRESETS: readonly StudioAudiovisualPreset[] = WORK_PRESET_IDS
  .map((id) => STUDIO_AUDIOVISUAL_PRESETS_6.find((preset) => preset.id === id))
  .filter((preset): preset is StudioAudiovisualPreset => Boolean(preset));

const PILL_BTN =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function buildWorkCaptionVtt(title: string, note: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:08.000\n${title} - ${note}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

export function CreateWorkAudioVisualHero({
  title,
  pageCount,
  hasMotionFx,
  remixAllowed,
  description,
}: CreateWorkAudioVisualHeroProps) {
  const t = useBilingual("CreateWorkPage");
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const [selectedId, setSelectedId] = useState<string>(
    WORK_PRESETS[0]?.id ?? "preset-foley-turn",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);

  const activePreset =
    WORK_PRESETS.find((item) => item.id === selectedId) ?? WORK_PRESETS[0]!;
  const activeArtwork = findStudioAudiovisualArtwork(activePreset.artworkId);
  const presetTitle = isKo ? activePreset.titleKo : activePreset.titleEn;
  const presetBadge = isKo ? activePreset.badgeKo : activePreset.badgeEn;
  const presetAudioLabel = isKo ? activePreset.audioLabelKo : activePreset.audioLabelEn;
  const artworkTag = isKo ? activeArtwork.tagKo : activeArtwork.tagEn;
  const artworkCaption = isKo ? activeArtwork.captionKo : activeArtwork.captionEn;

  const handleSelectPreset = (id: string) => {
    setSelectedId(id);
    setAudioOpen(false);
    setVideoOpen(false);
  };

  return (
    <div data-testid="create-work-audiovisual-hero" className="mb-5 space-y-3">
      <AtelierPageVisualHero
        testId="hero-create-work"
        imageSrc="/brand/atelier-page-heroes/hero-create-work.webp"
        imageAlt={t(
          `${title} 작품 감상과 오디오 연출 아틀리에 일러스트`,
          `${title} work viewing and audio staging atelier illustration`,
        )}
        eyebrow={t("작품 감상 · 오디오 연출", "Work reading & audio staging")}
        title={t("작품 감상과 오디오 연출", "Work viewing & audio staging")}
        subtitle={t(
          "원고 컷과 사운드 연출을 바로 확인해요.",
          "Preview manuscript cuts with matching sound and motion staging.",
        )}
        chips={[
          { label: t("컷 수", "Panels"), value: `${pageCount}` },
          { label: t("효과 연출", "Motion FX"), value: hasMotionFx ? t("적용됨", "Active") : t("기본", "Standard") },
          { label: t("리믹스", "Remix"), value: remixAllowed ? t("허용", "Open") : t("보호", "Protected") },
        ]}
        disclosureLabel={t("작품 소개 및 오디오 연출 안내", "Work description & staging notes")}
        disclosureCount={description ? 2 : 1}
      >
        {description ? <p className="m-0 whitespace-pre-wrap">{description}</p> : null}
        <p className="m-0">
          {t(
            "-14 LUFS 음량과 -9 dB 대사 더킹 기준으로 장면 사운드와 카메라 연출 스터디를 미리 들어볼 수 있어요.",
            "Audition scene audio and camera studies calibrated at -14 LUFS with -9 dB dialogue ducking.",
          )}
        </p>
      </AtelierPageVisualHero>

      <PageExtra>
        <section
          data-testid="create-work-audition-strip"
          aria-label={t("작품 분위기 OST 및 연출 미리듣기", "Work mood OST and motion preview audition")}
          className="rounded-2xl border border-line bg-card p-3.5 sm:p-4 [word-break:keep-all]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="text-xs font-bold text-fg">
                {t("장면 사운드 · 연출 미리듣기", "Scene sound & motion audition")}
              </span>
              <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-medium text-fg-2 tabular-nums">
                {artworkTag} · {presetBadge}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <AudioSpectrumMeter
                active={audioOpen || videoOpen}
                mode="ost"
                size="compact"
                bars={6}
                bpm={116}
              />
              <button
                type="button"
                data-testid="work-audition-audio-btn"
                aria-pressed={audioOpen}
                onClick={() => setAudioOpen((prev) => !prev)}
                className={cn(
                  PILL_BTN,
                  audioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent",
                )}
              >
                {audioOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                {audioOpen ? t("오디오 닫기", "Close audio") : t("사운드 미리듣기", "Audition audio")}
              </button>
              {activePreset.videoSrc ? (
                <button
                  type="button"
                  data-testid="work-audition-video-btn"
                  aria-pressed={videoOpen}
                  onClick={() => setVideoOpen((prev) => !prev)}
                  className={cn(
                    PILL_BTN,
                    videoOpen
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent",
                  )}
                >
                  {videoOpen ? <X size={13} aria-hidden="true" /> : <Film size={13} aria-hidden="true" />}
                  {videoOpen ? t("영상 닫기", "Close video") : t("카메라 스터디 보기", "Watch camera study")}
                </button>
              ) : null}
            </div>
          </div>

          <div
            role="group"
            aria-label={t("작품 사운드 연출 프리셋 선택", "Select work sound staging preset")}
            className="mt-2.5 flex flex-wrap gap-2"
          >
            {WORK_PRESETS.map((preset) => {
              const active = preset.id === activePreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`work-mood-preset-${preset.id}`}
                  aria-pressed={active}
                  onClick={() => handleSelectPreset(preset.id)}
                  className={cn(
                    PILL_BTN,
                    active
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
            <div data-testid="work-audition-audio-slot" className="mt-3 rounded-xl border border-accent/40 bg-panel p-3">
              <span className="mb-2 block text-xs font-semibold text-fg">
                {presetAudioLabel} · {activePreset.loudnessLufs} LUFS
              </span>
              <audio
                key={activePreset.id}
                data-testid="work-audition-audio"
                controls
                preload="none"
                src={activePreset.audioSrc}
                aria-label={presetAudioLabel}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={buildWorkCaptionVtt(presetTitle, artworkCaption)}
                  srcLang={isKo ? "ko" : "en"}
                  label={t("자막", "Captions")}
                  default
                />
              </audio>
            </div>
          ) : null}

          {videoOpen && activePreset.videoSrc ? (
            <div data-testid="work-audition-video-slot" className="mt-3 overflow-hidden rounded-xl border border-accent/40 bg-panel p-2">
              <video
                key={activePreset.id}
                data-testid="work-audition-video"
                controls
                preload="none"
                playsInline
                poster={activePreset.videoPoster}
                src={activePreset.videoSrc}
                aria-label={`${presetTitle} ${t("카메라 연출 스터디", "camera staging study")}`}
                className="aspect-video w-full rounded-lg object-cover"
              >
                <track
                  kind="captions"
                  src={buildWorkCaptionVtt(presetTitle, artworkCaption)}
                  srcLang={isKo ? "ko" : "en"}
                  label={t("자막", "Captions")}
                  default
                />
              </video>
            </div>
          ) : null}
        </section>
      </PageExtra>
    </div>
  );
}
