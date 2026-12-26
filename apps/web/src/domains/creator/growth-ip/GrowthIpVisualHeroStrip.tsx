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

export type GrowthIpVisualVariant = "growth-ip" | "environment";

export interface GrowthIpVisualHeroStripProps {
  readonly variant?: GrowthIpVisualVariant;
}

const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const COLLAB_BRIEF_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-market-collab-brief",
);
const DEVICE_FOCUS_PRESET = STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find(
  (preset) => preset.id === "preset-ink-lineart-focus",
);
const MULTIDEVICE_ART = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-multidevice-pen-display",
);
const MARKET_FIT_ART = GEMINI_ULTRA_STUDIO_CRAFT_8.find(
  (item) => item.id === "craft-market-fit-atelier",
);

const ACTION_BTN_BASE =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 작가 성장·IP 작업대와 사용 환경 안내 페이지용 16:9 시각 히어로 스트립.
 * `CreatorGrowthIpPage`의 단일 `region` 계약을 보존하기 위해 일반 `<div>`로 감싸고
 * 어떠한 `<section>`에도 `aria-label`이나 `aria-labelledby`를 부여하지 않는다.
 */
export function GrowthIpVisualHeroStrip({
  variant = "growth-ip",
}: GrowthIpVisualHeroStripProps) {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const [audioOpen, setAudioOpen] = useState(false);

  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const isEnvironment = variant === "environment";
  const preset = isEnvironment ? DEVICE_FOCUS_PRESET : COLLAB_BRIEF_PRESET;
  const craftArt = isEnvironment ? MULTIDEVICE_ART : MARKET_FIT_ART;

  const audioTitle = preset
    ? ko
      ? preset.audioLabelKo
      : preset.audioLabelEn
    : isEnvironment
      ? t("작화 집중 로파이 오디오", "Inking Focus Lo-Fi Audio")
      : t("협업·판권 운영 브리핑", "Collaboration & Rights Audio Briefing");

  return (
    <div
      data-testid={`growth-ip-visual-hero-strip-${variant}`}
      className="space-y-2.5 [word-break:keep-all]"
    >
      <AtelierPageVisualHero
        testId={`growth-ip-visual-hero-${variant}`}
        imageSrc="/brand/atelier-page-heroes/creator-growth-ip-hero.webp"
        jewelIconSrc="/brand/toonstudio-premium-icons/learn.webp"
        imageAlt={
          isEnvironment
            ? t(
                "액정 태블릿과 브라우저 환경 점검을 준비하는 웹툰 작업실 데스크 일러스트",
                "Webtoon studio desk prepared for pen display calibration and browser readiness checks",
              )
            : t(
                "신인 지원부터 원작 각색, 협업, 판권 확장으로 이어지는 창작 성장 아틀리에 일러스트",
                "Creator growth atelier illustration linking debut support, story adaptation, collaboration, and IP rights",
              )
        }
        eyebrow={
          isEnvironment
            ? t("기기 · 브라우저 점검", "Device & Browser Check")
            : t("작가 성장 · IP 로드맵", "Creator Growth & IP Map")
        }
        title={
          isEnvironment
            ? t("작업 기기 호환성을 실행 전 바로 확인해요", "Verify your studio device readiness before drawing")
            : t("보호·발굴·제작·판권 9단계를 차근차근 정리해요", "Organize protection, support, production, and rights in 9 steps")
        }
        subtitle={
          isEnvironment
            ? t(
                "필압 입력, 3D 가속, 오프라인 앱 설치, 권한 상태를 기기에서 직접 진단하고 CSV로 남길 수 있어요.",
                "Inspect pen input, 3D graphics, offline install status, and permissions locally and export a CSV report.",
              )
            : t(
                "모든 기록은 현재 브라우저에 로컬 저장되며, 외부 공개·계약·결제는 직접 승인하기 전 실행되지 않아요.",
                "Every draft stays in local browser storage, and external publishing, contracts, or payments never run automatically.",
              )
        }
        chips={
          isEnvironment
            ? [
                { label: t("진단 방식", "Method"), value: t("실시간 점검", "Live Probe") },
                { label: t("내보내기", "Export"), value: t("진단 CSV", "CSV Report") },
                { label: t("오프라인", "Offline"), value: t("PWA 지원", "PWA Ready") },
              ]
            : [
                { label: t("작업 단계", "Stages"), value: t("9단계", "9 Steps") },
                { label: t("저장 위치", "Storage"), value: t("브라우저 로컬", "Local Browser") },
                { label: t("계약·결제", "Contracts"), value: t("직접 승인", "Explicit Only") },
              ]
        }
        actions={
          preset ? (
            <button
              type="button"
              data-testid={`growth-ip-audio-btn-${variant}`}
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
              ) : isEnvironment ? (
                <Music2 size={15} aria-hidden="true" className="shrink-0" />
              ) : (
                <Headphones size={15} aria-hidden="true" className="shrink-0" />
              )}
              <span>
                {audioOpen
                  ? isEnvironment
                    ? t("사운드 점검 닫기", "Close audio check")
                    : t("협업 브리핑 닫기", "Close collab briefing")
                  : isEnvironment
                    ? t("오디오 출력 점검 트랙 열기", "Open audio output check track")
                    : t("협업·IP 운영 브리핑 듣기", "Listen to collab & IP briefing")}
              </span>
            </button>
          ) : undefined
        }
        disclosureLabel={
          isEnvironment
            ? t("멀티디바이스 참고 · 미디어 보기", "Multi-device reference & media")
            : t("협업·권리 참고 · 미디어 보기", "Collaboration & rights reference & media")
        }
        disclosureCount={2}
      >
        {craftArt ? (
          <figure className="m-0 grid items-center gap-3 rounded-xl border border-line bg-card p-2.5 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <img
              src={craftArt.src}
              alt={ko ? craftArt.titleKo : craftArt.titleEn}
              width={craftArt.width}
              height={craftArt.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full rounded-lg object-cover"
            />
            <figcaption className="grid gap-1 text-xs text-fg-2">
              <strong className="font-semibold text-fg">
                {ko ? craftArt.titleKo : craftArt.titleEn}
              </strong>
              <span>{ko ? craftArt.captionKo : craftArt.captionEn}</span>
            </figcaption>
          </figure>
        ) : null}
        <JewelStudioMediaDock heroId="creator-growth-ip" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {audioOpen && preset ? (
          <div
            data-testid={`growth-ip-audio-dock-${variant}`}
            className="grid gap-2 rounded-2xl border border-line bg-panel p-3 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
                <Play size={14} aria-hidden="true" className="text-accent" />
                {audioTitle}
              </span>
              <span className="rounded-full border border-line bg-card px-2.5 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                {ko ? preset.badgeKo : preset.badgeEn}
              </span>
            </div>
            <audio
              data-testid={`growth-ip-mounted-audio-${variant}`}
              controls
              preload="none"
              src={preset.audioSrc}
              aria-label={audioTitle}
              className="w-full"
            >
              <track
                kind="captions"
                src={preset.captionsSrc ?? EMPTY_CAPTIONS_VTT}
                srcLang={preset.captionsSrc ? "ko" : ko ? "ko" : "en"}
                label={
                  preset.captionsSrc
                    ? t("한국어 자막", "Korean captions")
                    : t("연주 트랙 자막", "Instrumental track captions")
                }
                default={Boolean(preset.captionsSrc)}
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
