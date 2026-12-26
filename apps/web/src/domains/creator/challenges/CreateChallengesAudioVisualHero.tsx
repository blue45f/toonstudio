import { Film, Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  findStudioAudiovisualArtwork,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  type StudioAudiovisualPreset,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn, formatCount } from "@/shared/lib/utils";

export interface CreateChallengesAudioVisualHeroProps {
  readonly ongoingCount: number;
  readonly totalEntries: number;
  readonly activeChallengeTitle?: string | null;
}

const CHALLENGE_PRESET_IDS = [
  "preset-shortform-hook",
  "preset-lighting-dusk",
  "preset-foley-turn",
] as const;

const CHALLENGE_PRESETS: readonly StudioAudiovisualPreset[] = CHALLENGE_PRESET_IDS
  .map((id) => STUDIO_AUDIOVISUAL_PRESETS_6.find((preset) => preset.id === id))
  .filter((preset): preset is StudioAudiovisualPreset => Boolean(preset));

const PILL_BTN =
  "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none";

function buildChallengeCaptionVtt(title: string, note: string): string {
  const vtt = `WEBVTT\n\n00:00.000 --> 00:08.000\n${title} - ${note}\n`;
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(vtt)}`;
}

export function CreateChallengesAudioVisualHero({
  ongoingCount,
  totalEntries,
  activeChallengeTitle,
}: CreateChallengesAudioVisualHeroProps) {
  const bt = useBilingual("CreateChallengesPage");
  const isKo = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const [selectedId, setSelectedId] = useState<string>(
    CHALLENGE_PRESETS[0]?.id ?? "preset-shortform-hook",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);

  const activePreset =
    CHALLENGE_PRESETS.find((item) => item.id === selectedId) ?? CHALLENGE_PRESETS[0]!;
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
    <div data-testid="challenges-audiovisual-hero" className="mb-6 space-y-3">
      <AtelierPageVisualHero
        testId="hero-create-challenges"
        imageSrc="/brand/atelier-page-heroes/create-challenges-stage-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/ranking.webp"
        imageAlt={bt(
          "이번 주 창작 챌린지 작업실 일러스트",
          "Weekly creator challenges studio illustration",
        )}
        eyebrow={bt("주간 창작 주제", "Weekly theme")}
        title={bt("이번 주 창작 챌린지", "This week's creator challenge")}
        subtitle={bt(
          "매주 새 주제로 함께 그리고 바로 참여해요.",
          "Draw together on a fresh weekly theme and join from Studio.",
        )}
        chips={[
          { label: bt("열린 주제", "Open"), value: `${ongoingCount}` },
          { label: bt("참여작", "Entries"), value: formatCount(totalEntries) },
          { label: bt("오디션 큐", "Mood cues"), value: `${CHALLENGE_PRESETS.length}` },
        ]}
        disclosureLabel={bt("챌린지 진행 방식 · 미디어 안내", "How weekly challenges work & media")}
        disclosureCount={3}
      >
        <p className="m-0">
          {bt(
            "매주 새 주제로 선정·상금 없이 함께 그리는 이벤트예요. 스튜디오에서 바로 참여해 보세요.",
            "A shared weekly drawing theme with no judging or prizes — jump straight in from Studio.",
          )}
        </p>
        <p className="m-0">
          {bt(
            "아래 분위기 프리셋으로 OST와 9:16 훅 영상을 미리 확인한 뒤, 마음에 드는 리듬에 맞춰 3컷·4컷을 바로 그려 보세요.",
            "Preview OST and 9:16 hook moods below, then sketch your 3- or 4-cut entry to match the pace.",
          )}
        </p>
        <JewelStudioMediaDock heroId="create-challenges-stage" ko={isKo} />
      </AtelierPageVisualHero>

      <PageExtra>
        <section
          data-testid="challenges-mood-audition-strip"
          aria-label={bt("챌린지 분위기별 OST 및 숏폼 오디션", "Challenge mood OST and short-form audition")}
          className="rounded-2xl border border-line bg-card p-3.5 sm:p-4 [word-break:keep-all]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Headphones size={15} className="shrink-0 text-accent" aria-hidden="true" />
              <span className="text-xs font-bold text-fg">
                {activeChallengeTitle
                  ? bt(`${activeChallengeTitle} · 분위기 OST 오디션`, `${activeChallengeTitle} · Mood OST audition`)
                  : bt("챌린지 분위기별 OST · 영상 미리보기", "Challenge mood OST & clip audition")}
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
                bpm={124}
              />
              <button
                type="button"
                data-testid="challenges-audition-audio-btn"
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
                {audioOpen ? bt("오디오 닫기", "Close audio") : bt("OST 미리듣기", "Audition OST")}
              </button>
              {activePreset.videoSrc ? (
                <button
                  type="button"
                  data-testid="challenges-audition-video-btn"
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
                  {videoOpen ? bt("영상 닫기", "Close clip") : bt("연출 클립 보기", "Watch clip")}
                </button>
              ) : null}
            </div>
          </div>

          <div
            role="group"
            aria-label={bt("챌린지 사운드 분위기 선택", "Select challenge sound mood")}
            className="mt-2.5 flex flex-wrap gap-2"
          >
            {CHALLENGE_PRESETS.map((preset) => {
              const active = preset.id === activePreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`challenges-mood-preset-${preset.id}`}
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
            <div data-testid="challenges-audition-audio-slot" className="mt-3 rounded-xl border border-accent/40 bg-panel p-3">
              <span className="mb-2 block text-xs font-semibold text-fg">
                {presetAudioLabel} · {activePreset.loudnessLufs} LUFS
              </span>
              <audio
                key={activePreset.id}
                data-testid="challenges-audition-audio"
                controls
                preload="none"
                src={activePreset.audioSrc}
                aria-label={presetAudioLabel}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={buildChallengeCaptionVtt(presetTitle, artworkCaption)}
                  srcLang={isKo ? "ko" : "en"}
                  label={bt("자막", "Captions")}
                  default
                />
              </audio>
            </div>
          ) : null}

          {videoOpen && activePreset.videoSrc ? (
            <div data-testid="challenges-audition-video-slot" className="mt-3 overflow-hidden rounded-xl border border-accent/40 bg-panel p-2">
              <video
                key={activePreset.id}
                data-testid="challenges-audition-video"
                controls
                preload="none"
                playsInline
                poster={activePreset.videoPoster}
                src={activePreset.videoSrc}
                aria-label={`${presetTitle} ${bt("연출 클립", "preview clip")}`}
                className="aspect-video w-full rounded-lg object-cover"
              >
                <track
                  kind="captions"
                  src={buildChallengeCaptionVtt(presetTitle, artworkCaption)}
                  srcLang={isKo ? "ko" : "en"}
                  label={bt("자막", "Captions")}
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
