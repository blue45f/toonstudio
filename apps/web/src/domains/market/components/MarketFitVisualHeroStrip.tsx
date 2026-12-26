import { Headphones, Play, X } from "lucide-react";
import { useState } from "react";

import {
  GEMINI_ULTRA_STUDIO_CRAFT_8,
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6,
} from "@/shared/audio/studio-craft-visual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { JewelStudioMediaDock } from "@/shared/components/JewelStudioMediaDock";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";

export interface MarketFitVisualHeroStripProps {
  readonly variant?: "fit-lab" | "seller";
  readonly totalCount?: number;
  readonly readyCount?: number;
  readonly openCampaignCount?: number;
}

const FIT_CRAFT_ART =
  GEMINI_ULTRA_STUDIO_CRAFT_8.find((item) => item.id === "craft-market-fit-atelier") ??
  GEMINI_ULTRA_STUDIO_CRAFT_8[0]!;

const MARKET_AUDIO_PRESET =
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6.find((item) => item.id === "preset-market-collab-brief") ??
  STUDIO_CRAFT_AUDIOVISUAL_PRESETS_6[0]!;

const HERO_FIT_LAB_SRC = "/brand/atelier-page-heroes/market-fit-workbench-atelier-hero.webp";

const ACTION_BTN_BASE =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

export function MarketFitVisualHeroStrip({
  variant = "fit-lab",
  totalCount,
  readyCount,
  openCampaignCount,
}: MarketFitVisualHeroStripProps) {
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const pick = (k: string, e: string): string => (ko ? k : e);
  const [audioOpen, setAudioOpen] = useState(false);

  const isSeller = variant === "seller";
  const imageSrc = isSeller ? FIT_CRAFT_ART.src : HERO_FIT_LAB_SRC;
  const imageAlt = isSeller
    ? pick(
        "판매 등록용 소재 스와치와 3D 소품 질감을 정리하는 판매자 작업대 일러스트",
        "Illustration of a seller workbench organizing material swatches and 3D prop packs",
      )
    : pick(
        "웹툰 원고 사양과 마켓 리소스 호환성을 대조하는 제작 적합성 랩 일러스트",
        "Illustration of a production fit lab checking webtoon asset compatibility against studio specs",
      );

  const secondarySrc = isSeller ? HERO_FIT_LAB_SRC : FIT_CRAFT_ART.src;
  const secondaryAlt = isSeller
    ? pick(
        "판매 등록 전 원고 사양 호환 점검 화면 일러스트",
        "Pre-listing production compatibility check illustration",
      )
    : pick(FIT_CRAFT_ART.titleKo, FIT_CRAFT_ART.titleEn);

  const chips = isSeller
    ? [
        {
          label: pick("등록 소재", "Listings"),
          value:
            typeof totalCount === "number"
              ? ko
                ? `${totalCount}개`
                : `${totalCount}`
              : pick("포인트 판매대", "Point counter"),
        },
        {
          label: pick("공동구매", "Group buys"),
          value:
            typeof openCampaignCount === "number"
              ? ko
                ? `${openCampaignCount}건`
                : `${openCampaignCount}`
              : pick("목표 확정", "Target lock"),
        },
        {
          label: pick("거래 방식", "Settlement"),
          value: pick("활동 포인트", "Activity points"),
        },
      ]
    : [
        {
          label: pick("사전 점검", "Fit gates"),
          value: pick("6개 항목", "6 checks"),
        },
        {
          label: pick("일치 자산", "Matches"),
          value:
            typeof readyCount === "number"
              ? ko
                ? `${readyCount}건`
                : `${readyCount}`
              : pick("실시간 대조", "Live check"),
        },
        {
          label: pick("권리 표기", "Rights"),
          value: pick("사용권 점검", "License check"),
        },
      ];

  const audioTitle = pick(MARKET_AUDIO_PRESET.audioLabelKo, MARKET_AUDIO_PRESET.audioLabelEn);
  const audioBadge = pick(MARKET_AUDIO_PRESET.badgeKo, MARKET_AUDIO_PRESET.badgeEn);

  return (
    <div
      data-testid={isSeller ? "market-seller-visual-hero-strip" : "market-fit-visual-hero-strip"}
      className="mb-5 grid gap-3 [word-break:keep-all]"
    >
      <AtelierPageVisualHero
        testId={isSeller ? "hero-market-seller" : "hero-market-fit-lab"}
        imageSrc={imageSrc}
        jewelIconSrc="/brand/toonstudio-premium-icons/wallet.webp"
        imageAlt={imageAlt}
        eyebrow={
          isSeller
            ? pick("창작자 소재 판매대", "Creator Asset Counter")
            : pick("제작 적합성 아틀리에", "Production Fit Atelier")
        }
        title={
          isSeller
            ? pick("직접 만든 소재를 등록하고 함께 확정해요", "List your studio assets and confirm group buys")
            : pick("원고 환경에 맞는 소재만 먼저 걸러요", "Filter assets that match your manuscript first")
        }
        subtitle={
          isSeller
            ? pick(
                "활동 포인트 거래와 공동구매, 유료 전환 시 예상 정산을 한 화면에서 확인해요.",
                "Manage activity-point listings, group-buy targets, and payout previews in one desk.",
              )
            : pick(
                "Studio 버전·렌더러·사용권·출처를 캔버스 적용 전에 한눈에 대조해요.",
                "Verify Studio version, renderer, license, and provenance before importing to canvas.",
              )
        }
        chips={chips}
        actions={
          <button
            type="button"
            data-testid="market-fit-audio-toggle"
            aria-pressed={audioOpen}
            onClick={() => setAudioOpen((open) => !open)}
            className={`${ACTION_BTN_BASE} ${
              audioOpen
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
            }`}
          >
            {audioOpen ? (
              <X size={14} aria-hidden="true" className="shrink-0" />
            ) : (
              <Play size={14} aria-hidden="true" className="shrink-0" />
            )}
            <Headphones size={14} aria-hidden="true" className="shrink-0" />
            <span>
              {audioOpen
                ? pick("오디오 브리핑 닫기", "Close audio briefing")
                : pick("소재 핏·협업 오디오 브리핑 듣기", "Listen to fit & collab briefing")}
            </span>
          </button>
        }
        disclosureLabel={
          isSeller
            ? pick("판매 등록 전 적합성·정산 안내 보기", "View pre-listing fit & settlement notes")
            : pick("질감 대조 보드·적합성 점검 기준 보기", "View swatch board & fit-check criteria")
        }
        disclosureCount={3}
      >
        <div className="grid items-center gap-3 sm:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
          <div className="overflow-hidden rounded-lg border border-line bg-card">
            <img
              src={secondarySrc}
              alt={secondaryAlt}
              width={FIT_CRAFT_ART.width}
              height={FIT_CRAFT_ART.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full object-cover"
            />
          </div>
          <div className="grid gap-1.5">
            <p className="m-0 font-semibold text-fg">
              {pick(FIT_CRAFT_ART.titleKo, FIT_CRAFT_ART.titleEn)}
              <span className="ml-2 font-mono text-[11px] text-accent">
                {pick(FIT_CRAFT_ART.tagKo, FIT_CRAFT_ART.tagEn)}
              </span>
            </p>
            <p className="m-0">{pick(FIT_CRAFT_ART.captionKo, FIT_CRAFT_ART.captionEn)}</p>
            <p className="m-0">
              {isSeller
                ? pick(
                    "공동구매는 목표 인원이 모이면 자동 확정되고, 미달 시 예약 포인트가 100% 환불돼요.",
                    "Group buys confirm automatically at target and refund 100% of reserved points if unmet.",
                  )
                : pick(
                    "호환성 검수 결과는 장면 미리보기로 바로 겹쳐 보고 CSV 리포트로 저장할 수 있어요.",
                    "Preview matched assets on a sample panel and export the check report as CSV.",
                  )}
            </p>
          </div>
        </div>
        <JewelStudioMediaDock heroId="market-fit-workbench-atelier" ko={ko} />
      </AtelierPageVisualHero>

      <PageExtra>
        {audioOpen ? (
          <div
            data-testid="market-fit-audio-slot"
            className="grid gap-2 rounded-xl border border-accent/40 bg-panel p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-fg">{audioTitle}</span>
              <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent tabular-nums">
                {audioBadge}
              </span>
            </div>
            <audio
              data-testid="market-fit-audio-player"
              controls
              preload="none"
              src={MARKET_AUDIO_PRESET.audioSrc}
              aria-label={audioTitle}
              className="w-full"
            >
              <track
                kind="captions"
                src={
                  MARKET_AUDIO_PRESET.captionsSrc ??
                  "/audio/notebooklm-guides/guide-market-fit-collab.vtt"
                }
                srcLang="ko"
                label={pick("한국어 오디오 브리핑 자막", "Audio briefing captions")}
                default
              />
            </audio>
          </div>
        ) : null}
      </PageExtra>
    </div>
  );
}
