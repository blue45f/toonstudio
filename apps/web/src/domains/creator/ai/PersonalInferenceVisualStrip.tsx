import { Music2, Play, Square } from "lucide-react";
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
const LOCAL_AI_ART = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-local-ai-workbench",
);
const FOCUS_AUDIO_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-story-pacing-cue",
);

const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * AI 창작 허브 상단 시각 히어로 스트립.
 * 로컬 우선 추론·개인 키 경계·비용 가드를 16:9 원화와 접이식 워크벤치 카드로 보여준다.
 */
export function PersonalInferenceVisualStrip() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const [audioOpen, setAudioOpen] = useState(false);

  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const focusLabel = FOCUS_AUDIO_PRESET
    ? ko
      ? FOCUS_AUDIO_PRESET.audioLabelKo
      : FOCUS_AUDIO_PRESET.audioLabelEn
    : t("집필·연출 집중 피아노", "Story & Direction Focus Piano");

  return (
    <div data-testid="personal-inference-visual-strip" className="space-y-2.5 [word-break:keep-all]">
      <AtelierPageVisualHero
        testId="personal-inference-visual-hero"
        imageSrc="/brand/atelier-page-heroes/personal-inference-deck-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/guide.webp"
        imageAlt={t(
          "개인 런타임과 암호화 키 보관함이 분리된 로컬 우선 AI 작업실 일러스트",
          "Local-first personal AI workbench illustration showing separated runtime and key storage",
        )}
        eyebrow={t("로컬 우선 · 키 경계", "Local-First · Key Boundary")}
        title={t("원고는 기기에 두고 필요한 보조만 연결해요", "Keep manuscripts local and attach assist only when needed")}
        subtitle={t(
          "공용 무료 풀, 개인 키, 기기 내 오프라인 모드의 조건을 먼저 비교하고 자동 수정 없이 제안만 받아요.",
          "Compare free server pools, your own API key, and offline local modes up front without automatic edits.",
        )}
        chips={[
          { label: t("기본 가드", "Default Guard"), value: t("오프라인 ₩0", "Offline $0") },
          { label: t("키 보관", "Key Vault"), value: t("세션 암호화", "Session Vault") },
          { label: t("반영 방식", "Apply Mode"), value: t("직접 승인", "Manual Approve") },
        ]}
        actions={
          FOCUS_AUDIO_PRESET ? (
            <button
              type="button"
              data-testid="personal-inference-audio-btn"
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
                <Music2 size={15} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {audioOpen
                  ? t("집중 배경음 닫기", "Close focus ambience")
                  : t("작업 집중 피아노 열기", "Open focus piano")}
              </span>
            </button>
          ) : undefined
        }
        disclosureLabel={t("로컬 AI 워크벤치 원화 · 미디어 보기", "Local AI workbench art & media")}
        disclosureCount={2}
      >
        {LOCAL_AI_ART ? (
          <figure className="m-0 grid items-center gap-3 rounded-xl border border-line bg-card p-2.5 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <img
              src={LOCAL_AI_ART.src}
              alt={ko ? LOCAL_AI_ART.titleKo : LOCAL_AI_ART.titleEn}
              width={LOCAL_AI_ART.width}
              height={LOCAL_AI_ART.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-lg object-cover"
            />
            <figcaption className="grid gap-1.5 text-xs text-fg-2">
              <span className="inline-flex w-fit rounded-full bg-accent-soft px-2 py-0.5 font-semibold text-accent">
                {ko ? LOCAL_AI_ART.tagKo : LOCAL_AI_ART.tagEn}
              </span>
              <strong className="font-semibold text-fg">
                {ko ? LOCAL_AI_ART.titleKo : LOCAL_AI_ART.titleEn}
              </strong>
              <span>{ko ? LOCAL_AI_ART.captionKo : LOCAL_AI_ART.captionEn}</span>
            </figcaption>
          </figure>
        ) : null}
        <JewelStudioMediaDock heroId="personal-inference-deck" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {audioOpen && FOCUS_AUDIO_PRESET ? (
          <div
            data-testid="personal-inference-audio-dock"
            className="grid gap-2 rounded-2xl border border-line bg-panel p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <Play size={14} aria-hidden="true" className="text-accent" />
                {focusLabel}
              </span>
              <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                {ko ? FOCUS_AUDIO_PRESET.badgeKo : FOCUS_AUDIO_PRESET.badgeEn}
              </span>
            </div>
            <audio
              data-testid="personal-inference-mounted-audio"
              controls
              preload="none"
              src={FOCUS_AUDIO_PRESET.audioSrc}
              aria-label={focusLabel}
              className="w-full"
            >
              <track
                kind="captions"
                src={EMPTY_CAPTIONS_VTT}
                srcLang={ko ? "ko" : "en"}
                label={t("연주 트랙 자막", "Instrumental track captions")}
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
