import { Headphones, Music2, Play, Square } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";

type StoryAudioChoiceId = "ambient" | "briefing";

const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const AMBIENT_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-story-pacing-cue",
);
const LOCAL_WORKBENCH_ART = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-local-ai-workbench",
);

const AMBIENT_AUDIO_SRC = AMBIENT_PRESET?.audioSrc ?? "/audio/flow-radio/storyboard-rain-piano.mp3";
const BRIEFING_AUDIO_SRC = "/audio/notebooklm-guides/guide-storyboard-pacing.mp3";
const BRIEFING_CAPTIONS_SRC = "/audio/notebooklm-guides/guide-storyboard-pacing.vtt";

const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 집필 도구 상단 시각 히어로 및 클릭 시 마운트되는 콘티 호흡 오디오 바.
 * 자동 로드·자동 재생 없이 사용자가 버튼을 눌렀을 때만 `<audio preload="none">`을 마운트한다.
 */
export function StoryToolsPacingAudioStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const [activeAudio, setActiveAudio] = useState<StoryAudioChoiceId | null>(null);

  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const toggleAudio = (choice: StoryAudioChoiceId) => {
    setActiveAudio((current) => (current === choice ? null : choice));
  };

  const ambientOpen = activeAudio === "ambient";
  const briefingOpen = activeAudio === "briefing";
  const ambientTitle = AMBIENT_PRESET
    ? ko
      ? AMBIENT_PRESET.audioLabelKo
      : AMBIENT_PRESET.audioLabelEn
    : t("콘티 집중 레인 피아노", "Storyboard Rain Piano Focus");
  const briefingTitle = t(
    "세로 스크롤 컷 호흡 오디오 브리핑",
    "Vertical Scroll Storyboard Pacing Audio Briefing",
  );

  return (
    <div data-testid="story-tools-pacing-audio-strip" className="space-y-2.5 [word-break:keep-all]">
      <AtelierPageVisualHero
        testId="story-tools-visual-hero"
        imageSrc="/brand/atelier-page-heroes/story-tools-pacing-atelier-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/workflow.webp"
        imageAlt={t(
          "원고 노트와 콘티 컷 분할표가 놓인 따뜻한 집필 작업대 일러스트",
          "Warm writing atelier desk with manuscript notes and storyboard pacing cards",
        )}
        eyebrow={t("집필 · 콘티 호흡", "Story & Pacing Desk")}
        title={t("로그라인부터 컷 호흡까지 한 책상에서", "From logline to panel rhythm on one desk")}
        subtitle={t(
          "75개 집필 프리셋으로 대본을 다듬고, 원할 때만 집중 음원과 콘티 브리핑을 열어 들으세요.",
          "Shape scripts across 75 writing presets, and open focus piano or pacing notes only when you choose.",
        )}
        chips={[
          { label: t("집필 프리셋", "Presets"), value: t("75종", "75") },
          { label: t("출력 언어", "Languages"), value: t("17개", "17") },
          { label: t("오디오", "Audio"), value: t("클릭 시 로드", "Click-to-load") },
        ]}
        actions={
          <>
            <button
              type="button"
              data-testid="story-tools-ambient-audio-btn"
              aria-pressed={ambientOpen}
              onClick={() => toggleAudio("ambient")}
              className={`${ACTION_BTN_BASE} ${
                ambientOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              {ambientOpen ? (
                <Square size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <Music2 size={15} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {ambientOpen
                  ? t("집중 피아노 닫기", "Close focus piano")
                  : t("콘티 집중 피아노 (-14 LUFS)", "Focus piano (-14 LUFS)")}
              </span>
            </button>
            <button
              type="button"
              data-testid="story-tools-briefing-audio-btn"
              aria-pressed={briefingOpen}
              onClick={() => toggleAudio("briefing")}
              className={`${ACTION_BTN_BASE} ${
                briefingOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
              }`}
            >
              {briefingOpen ? (
                <Square size={14} aria-hidden="true" className="shrink-0" />
              ) : (
                <Headphones size={15} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {briefingOpen
                  ? t("호흡 브리핑 닫기", "Close pacing briefing")
                  : t("컷 호흡 오디오 가이드 (-16 LUFS)", "Pacing audio briefing (-16 LUFS)")}
              </span>
            </button>
          </>
        }
        disclosureLabel={t("집필·오디오 참고 자료 보기", "View pacing and local-desk notes")}
        disclosureCount={3}
      >
        <p className="m-0">
          {t(
            "생성한 초안은 이 기기의 계정별 기록에 보관되며, 대본을 다듬은 뒤 바로 코믹 제작 화면으로 넘길 수 있어요.",
            "Generated drafts stay in your per-account device history and can be sent straight to the comic composer after editing.",
          )}
        </p>
        {LOCAL_WORKBENCH_ART ? (
          <figure className="m-0 grid items-center gap-3 rounded-xl border border-line bg-card p-2.5 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <img
              src={LOCAL_WORKBENCH_ART.src}
              alt={ko ? LOCAL_WORKBENCH_ART.titleKo : LOCAL_WORKBENCH_ART.titleEn}
              width={LOCAL_WORKBENCH_ART.width}
              height={LOCAL_WORKBENCH_ART.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-lg object-cover"
            />
            <figcaption className="grid gap-1 text-xs text-fg-2">
              <strong className="font-semibold text-fg">
                {ko ? LOCAL_WORKBENCH_ART.titleKo : LOCAL_WORKBENCH_ART.titleEn}
              </strong>
              <span>{ko ? LOCAL_WORKBENCH_ART.captionKo : LOCAL_WORKBENCH_ART.captionEn}</span>
            </figcaption>
          </figure>
        ) : null}
        <JewelStudioMediaDock heroId="story-tools-pacing-atelier" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {activeAudio ? (
          <div
            data-testid="story-tools-audio-dock"
            className="grid gap-2 rounded-2xl border border-line bg-panel p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <Play size={14} aria-hidden="true" className="text-accent" />
                {ambientOpen ? ambientTitle : briefingTitle}
              </span>
              <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                {ambientOpen ? "-14 LUFS · MP3" : "-16 LUFS · MP3 + VTT"}
              </span>
            </div>
            {ambientOpen ? (
              <audio
                key="story-ambient"
                data-testid="story-tools-mounted-audio"
                controls
                preload="none"
                src={AMBIENT_AUDIO_SRC}
                aria-label={ambientTitle}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={EMPTY_CAPTIONS_VTT}
                  srcLang={ko ? "ko" : "en"}
                  label={t("연주 트랙 자막", "Instrumental track captions")}
                />
              </audio>
            ) : (
              <audio
                key="story-briefing"
                data-testid="story-tools-mounted-audio"
                controls
                preload="none"
                src={BRIEFING_AUDIO_SRC}
                aria-label={briefingTitle}
                className="w-full"
              >
                <track
                  kind="captions"
                  src={BRIEFING_CAPTIONS_SRC}
                  srcLang="ko"
                  label={t("한국어 자막", "Korean captions")}
                  default
                />
              </audio>
            )}
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
