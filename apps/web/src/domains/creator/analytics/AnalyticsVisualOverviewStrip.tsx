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
const MARKET_BRIEF_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-market-collab-brief",
);
const MARKET_ATELIER_ART = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-market-fit-atelier",
);

const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 창작자 애널리틱스 상단 시각 개요 스트립.
 * 집계 연결 전(404/미연결) 상태에서 임의 수치나 KPI 아티클을 노출하지 않고 분석 구조와 확인 절차만 안내한다.
 */
export function AnalyticsVisualOverviewStrip() {
  const lang = useI18n((state) => state.lang);
  const ko = (lang ?? "ko").startsWith("ko");
  const [audioOpen, setAudioOpen] = useState(false);

  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const briefingLabel = MARKET_BRIEF_PRESET
    ? ko
      ? MARKET_BRIEF_PRESET.audioLabelKo
      : MARKET_BRIEF_PRESET.audioLabelEn
    : t("연재·협업 운영 오디오 브리핑", "Publishing & Collab Operations Briefing");

  return (
    <div data-testid="analytics-visual-overview-strip" className="space-y-2.5 [word-break:keep-all]">
      <AtelierPageVisualHero
        testId="analytics-visual-overview-hero"
        imageSrc="/brand/atelier-page-heroes/creator-analytics-folio-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/analytics.webp"
        imageAlt={t(
          "회차별 독자 이탈 곡선과 유입 흐름을 정리한 창작자 분석 작업실 일러스트",
          "Creator analytics atelier desk illustrating episode retention curves and reader traffic flow",
        )}
        eyebrow={t("독자 흐름 진단", "Reader Flow Overview")}
        title={t("회차별 리텐션과 유입 경로를 한 흐름으로 읽어요", "Read episode retention and reader sources in one flow")}
        subtitle={t(
          "실제 집계가 연결되기 전에는 숫자를 임의로 채우지 않으며, 원할 때만 예시 구성으로 화면을 미리 살펴볼 수 있어요.",
          "Live numbers appear only after server telemetry connects; preview layouts remain opt-in until you request them.",
        )}
        chips={[
          { label: t("기간 창", "Windows"), value: t("7 · 30 · 90일", "7 · 30 · 90d") },
          { label: t("핵심 축", "Core Axes"), value: t("이탈 · 유입", "Retention · Sources") },
          { label: t("리포트", "Reports"), value: "CSV" },
        ]}
        actions={
          MARKET_BRIEF_PRESET ? (
            <button
              type="button"
              data-testid="analytics-briefing-audio-btn"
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
                  ? t("운영 브리핑 닫기", "Close operations briefing")
                  : t("연재·협업 오디오 브리핑", "Serial ops audio briefing")}
              </span>
            </button>
          ) : undefined
        }
        disclosureLabel={t("지표 해석 순서 · 미디어 보기", "How to read metrics & media")}
        disclosureCount={3}
      >
        <p className="m-0">
          {t(
            "1) 급락 회차의 도입 3컷과 말풍선 밀도를 먼저 점검하고, 2) 유입 경로 비중이 높은 채널에 맞춰 썸네일·예고편 실험으로 이어 가세요.",
            "1) Inspect opening cuts and balloon density on steep drop-off episodes, then 2) align thumbnails and promo clips with your top acquisition channels.",
          )}
        </p>
        {MARKET_ATELIER_ART ? (
          <figure className="m-0 grid items-center gap-3 rounded-xl border border-line bg-card p-2.5 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <img
              src={MARKET_ATELIER_ART.src}
              alt={ko ? MARKET_ATELIER_ART.titleKo : MARKET_ATELIER_ART.titleEn}
              width={MARKET_ATELIER_ART.width}
              height={MARKET_ATELIER_ART.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-lg object-cover"
            />
            <figcaption className="grid gap-1 text-xs text-fg-2">
              <strong className="font-semibold text-fg">
                {ko ? MARKET_ATELIER_ART.titleKo : MARKET_ATELIER_ART.titleEn}
              </strong>
              <span>{ko ? MARKET_ATELIER_ART.captionKo : MARKET_ATELIER_ART.captionEn}</span>
            </figcaption>
          </figure>
        ) : null}
        <JewelStudioMediaDock heroId="creator-analytics-folio" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {audioOpen && MARKET_BRIEF_PRESET ? (
          <div
            data-testid="analytics-audio-dock"
            className="grid gap-2 rounded-2xl border border-line bg-panel p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <Play size={14} aria-hidden="true" className="text-accent" />
                {briefingLabel}
              </span>
              <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                {ko ? MARKET_BRIEF_PRESET.badgeKo : MARKET_BRIEF_PRESET.badgeEn}
              </span>
            </div>
            <audio
              data-testid="analytics-mounted-audio"
              controls
              preload="none"
              src={MARKET_BRIEF_PRESET.audioSrc}
              aria-label={briefingLabel}
              className="w-full"
            >
              <track
                kind="captions"
                src={MARKET_BRIEF_PRESET.captionsSrc ?? EMPTY_CAPTIONS_VTT}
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
