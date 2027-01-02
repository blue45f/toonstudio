import { Component, Suspense, useEffect, useState, type ReactNode } from "react";
import { Brush, Check, Compass, Copy, Link2, UsersRound } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";

import { FanCafePanel } from "./components/fan-cafe-panel";
import { PencafeSessionVisualStage } from "./PencafeSessionVisualStage";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { compactPublicShareDescription } from "@/shared/lib/public-share-policy";
import {
  defineBilingualText,
  formatI18nTemplate,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useDocumentTitle, useMetaDescription, usePageSocialMeta } from "@/shared/seo/use-document-title";
import { copyText } from "@/shared/lib/copy-text";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const SharePageButton = lazyRetry(async () => {
  const module = await import("@/shared/components/share-page-button");
  return { default: module.SharePageButton };
}, "PencafeSharePageButton");

const COPY = {
  eyebrow: defineBilingualText("pencafePage", "eyebrow", "팬카페", "FAN CAFE"),
  feedRegion: defineBilingualText("pencafePage", "feedRegion", "팬카페 피드", "Fan cafe feed"),
  titleTemplate: defineBilingualText("pencafePage", "titleTemplate", "{v0} 팬카페", "{v0} Fan Cafe"),
  fallbackTitle: defineBilingualText("pencafePage", "fallbackTitle", "팬카페", "Fan Cafe"),
  lede: defineBilingualText(
    "pencafePage",
    "lede",
    "대화·번역 소식·창작 노하우를 나누는 공개 팬카페예요.",
    "Public fan cafe for discussions, translation updates, and creator tips.",
  ),
  shareDescriptionTemplate: defineBilingualText(
    "pencafePage",
    "shareDescriptionTemplate",
    "{v0} 독자와 창작자가 대화, 번역 소식과 창작 노하우를 나누는 공개 팬카페예요.",
    "A public fan cafe where {v0} readers and creators talk, share translation news, and exchange creation know-how.",
  ),
  shareDescriptionFallback: defineBilingualText(
    "pencafePage",
    "shareDescriptionFallback",
    "웹툰 독자와 창작자가 함께 이야기하는 공개 팬카페예요.",
    "A public fan cafe where webtoon readers and creators talk together.",
  ),
  shareLabel: defineBilingualText("pencafePage", "shareLabel", "팬카페 공유", "Share fan cafe"),
  shareActionLabel: defineBilingualText("pencafePage", "shareActionLabel", "팬카페 보기", "View fan cafe"),
  feedErrorTitle: defineBilingualText(
    "pencafePage",
    "feedErrorTitle",
    "팬카페 피드를 불러오지 못했어요.",
    "Couldn't load the fan cafe feed.",
  ),
  feedErrorMessage: defineBilingualText(
    "pencafePage",
    "feedErrorMessage",
    "일시적인 문제일 수 있어요. 다시 시도해 보세요.",
    "This might be temporary — please try again.",
  ),
  feedErrorRetry: defineBilingualText("pencafePage", "feedErrorRetry", "다시 시도", "Retry"),
} as const;

interface PencafeFeedBoundaryProps {
  title: string;
  message: string;
  retryLabel: string;
  onRetry: () => void;
  children: ReactNode;
}

interface PencafeFeedBoundaryState {
  hasError: boolean;
}

class PencafeFeedBoundary extends Component<PencafeFeedBoundaryProps, PencafeFeedBoundaryState> {
  state: PencafeFeedBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PencafeFeedBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: unknown): void {
    console.error("[PencafePage] pencafe feed crashed", error);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/50 px-5 py-4" role="alert">
          <div>
            <p className="text-sm font-medium text-fg">{this.props.title}</p>
            <p className="mt-1 text-xs text-fg-3">{this.props.message}</p>
          </div>
          <button
            type="button"
            onClick={this.props.onRetry}
            className="inline-flex min-h-11 items-center rounded-lg border border-line bg-raised px-3.5 py-2 text-xs font-medium text-fg hover:border-accent/50"
          >
            {this.props.retryLabel}
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

type FandomTierId = "rookie-reader" | "verified-binge-fan" | "patron-inner-circle";
type LiveModeId = "episode-watch-party" | "live-sketch-ama" | "goods-group-order";

const FANDOM_TIER_OPTIONS: readonly {
  readonly id: FandomTierId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "rookie-reader",
    ko: "신입 독자 라운지",
    en: "Rookie Reader Lounge",
    detailKo: "처음 온 독자가 스포일러 걱정 없이 둘러볼 환영 게시판과 세계관 입문 가이드를 열어요.",
    detailEn: "Opens spoiler-safe welcome boards and worldbuilding primers for new readers.",
  },
  {
    id: "verified-binge-fan",
    ko: "정주행 인증 팬 등급",
    en: "Verified Binge Fan",
    detailKo: "최신화 열람 인증 독자에게 복선 해독 스레드와 팬아트 투고 권한을 부여해요.",
    detailEn: "Unlocks theorycrafting threads and fan-art submission for verified caught-up readers.",
  },
  {
    id: "patron-inner-circle",
    ko: "후원 멤버십 이너서클",
    en: "Patron Inner Circle",
    detailKo: "후원 멤버 전용 비공개 작업일지·보이스 스테이지·투표 게시판을 활성화해요.",
    detailEn: "Activates patron-only worklogs, voice stages, and poll boards for inner-circle members.",
  },
];

const LIVE_MODE_OPTIONS: readonly {
  readonly id: LiveModeId;
  readonly ko: string;
  readonly en: string;
  readonly detailKo: string;
  readonly detailEn: string;
}[] = [
  {
    id: "episode-watch-party",
    ko: "신작 동시감상 워치파티",
    en: "Episode Watch Party",
    detailKo: "신규 회차 공개 시각에 맞춰 스크롤 타임코드 반응과 실시간 채팅을 동기화해요.",
    detailEn: "Synchronizes scroll timecode reactions and live chat during new episode drops.",
  },
  {
    id: "live-sketch-ama",
    ko: "작가 라이브 드로잉 AMA",
    en: "Live Sketch AMA",
    detailKo: "작가의 캔버스 드로잉 화면 공유와 음성 Q&A 스테이지 세션을 진행해요.",
    detailEn: "Hosts live canvas drawing streams paired with moderated voice Q&A stages.",
  },
  {
    id: "goods-group-order",
    ko: "단행본·굿즈 공동구매",
    en: "Goods Group Order",
    detailKo: "아크릴 스탠드·단행본 특전 수요조사와 팬카페 공동구매 수량 집계를 관리해요.",
    detailEn: "Coordinates demand surveys and group-order tallies for print volumes and acrylic goods.",
  },
];

function parseFandomTier(raw: string | null): FandomTierId {
  return raw === "verified-binge-fan" || raw === "patron-inner-circle" ? raw : "rookie-reader";
}

function parseLiveMode(raw: string | null): LiveModeId {
  return raw === "live-sketch-ama" || raw === "goods-group-order" ? raw : "episode-watch-party";
}

export function PencafePage() {
  useBilingualI18nRevision();
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const locale: "ko" | "en" = isKo ? "ko" : "en";
  const pencafeHero = resolveAtelierUltraHeroLocale("pencafe-salon-lounge", locale);
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const { name } = useParams();
  const targetLabel = name ?? "";
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTier = parseFandomTier(searchParams.get("tier"));
  const urlLive = parseLiveMode(searchParams.get("live"));

  const [feedRetryTick, setFeedRetryTick] = useState(0);
  const [fandomTier, setFandomTier] = useState<FandomTierId>(() => urlTier);
  const [liveMode, setLiveMode] = useState<LiveModeId>(() => urlLive);
  const [copiedDeepLink, setCopiedDeepLink] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  useEffect(() => {
    setFandomTier(urlTier);
  }, [urlTier]);
  useEffect(() => {
    setLiveMode(urlLive);
  }, [urlLive]);

  const syncWatchPartyParams = (patch: { readonly tier?: FandomTierId; readonly live?: LiveModeId }) => {
    if (patch.tier !== undefined) setFandomTier(patch.tier);
    if (patch.live !== undefined) setLiveMode(patch.live);
    setCopiedDeepLink(false);
    setCopiedInvite(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (patch.tier !== undefined) {
          if (patch.tier !== "rookie-reader") next.set("tier", patch.tier);
          else next.delete("tier");
        }
        if (patch.live !== undefined) {
          if (patch.live !== "episode-watch-party") next.set("live", patch.live);
          else next.delete("live");
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const activeTier = FANDOM_TIER_OPTIONS.find((item) => item.id === fandomTier) ?? FANDOM_TIER_OPTIONS[0];
  const activeLive = LIVE_MODE_OPTIONS.find((item) => item.id === liveMode) ?? LIVE_MODE_OPTIONS[0];
  const sharePath = targetLabel
    ? `/pencafe/${encodeURIComponent(targetLabel)}`
    : "/community/pencafe";
  const shareTitle = targetLabel
    ? formatI18nTemplate(t(COPY.titleTemplate), { v0: targetLabel })
    : t(COPY.fallbackTitle);
  const shareDescription = compactPublicShareDescription(
    targetLabel
      ? formatI18nTemplate(t(COPY.shareDescriptionTemplate), { v0: targetLabel })
      : null,
    t(COPY.shareDescriptionFallback),
  );

  const buildConfiguredUrl = () => {
    const qs = searchParams.toString();
    return `${window.location.origin}${sharePath}${qs ? `?${qs}` : ""}`;
  };

  const handleCopyDeepLink = async () => {
    setCopiedDeepLink(await copyText(buildConfiguredUrl()));
  };

  const handleCopyInvite = async () => {
    const url = buildConfiguredUrl();
    const inviteText = pickLang(
      `[${shareTitle}] ${activeTier.ko} · ${activeLive.ko} 세션 초대: ${activeLive.detailKo} (${url})`,
      `[${shareTitle}] ${activeTier.en} · ${activeLive.en} Invite: ${activeLive.detailEn} (${url})`,
    );
    setCopiedInvite(await copyText(inviteText));
  };

  useDocumentTitle(shareTitle);
  useMetaDescription(shareDescription);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: shareTitle,
    description: shareDescription,
    type: "website",
  });

  return (
    <Container size="wide" className="relative py-4 sm:py-6">
      <SceneHead
        scene="rooftop"
        size="strip"
        title={shareTitle}
        corner={<SiteContextualSubNav pathnameOverride="/community/pencafe" />}
        moreLabel={pickLang("더보기", "More")}
        more={[
          { id: "showcase", label: pickLang("창작 쇼케이스", "Creator Showcase"), icon: Compass, to: "/showcase" },
          { id: "collaborate", label: pickLang("번역·어시 협업", "Collaborate"), icon: UsersRound, to: "/collaborate" },
          { id: "create", label: pickLang("새 작품 시작", "Start Creating"), icon: Brush, to: "/create" },
        ]}
      />
      <AtelierPageVisualHero
        {...pencafeHero}
        testId="pencafe-visual-hero"
        actions={
          <AtelierDockedMediaDeck
            ko={locale !== "en"}
            heroPreview={{ src: pencafeHero.imageSrc, alt: pencafeHero.imageAlt }}
            reel={FLOW_ATELIER_SHOWCASE_REELS_10[7]}
            audioGuide={NOTEBOOKLM_ATLAS_AUDIO_GUIDES_4[3]}
            visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[6]}
            testIdPrefix="pencafe-media"
          />
        }
      />
      <PageExtra><p className="text-sm text-fg-2">{t(COPY.lede)}</p></PageExtra>

      <section aria-label={t(COPY.feedRegion)} className="mt-4">
        <PencafeFeedBoundary
          key={feedRetryTick}
          title={t(COPY.feedErrorTitle)}
          message={t(COPY.feedErrorMessage)}
          retryLabel={t(COPY.feedErrorRetry)}
          onRetry={() => setFeedRetryTick((tick) => tick + 1)}
        >
          <FanCafePanel scope="pencafe" targetId={targetLabel} targetLabel={targetLabel} compact feedFirst collapseFilters
            emptyGuide={{ scene: "harbor", title: pickLang("첫 글을 기다리고 있어요", "Waiting for the first post") }} />
        </PencafeFeedBoundary>
      </section>
      <SiteDisclosure title={pickLang("공유 · 함께 보기", "Share and watch together")} className="mt-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {targetLabel ? (
            <Suspense fallback={null}>
              <SharePageButton
                path={sharePath}
                text={shareTitle}
                description={shareDescription}
                label={t(COPY.shareLabel)}
                actionLabel={t(COPY.shareActionLabel)}
              />
            </Suspense>
          ) : null}
        </div>

      <section
        data-testid="pencafe-rea-watchparty-bar"
        aria-label={pickLang("팬카페 팬덤 등급·워치파티 워크벤치", "Fan cafe fandom tier and watch-party workbench")}
        className="mb-5 rounded-xl border border-line bg-panel/45 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-md border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent">
            {pickLang("팬덤 등급 · 라이브 워치파티 구성", "Fandom Tier & Live Watch-Party Setup")}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="pencafe-copy-deeplink-btn"
              onClick={() => void handleCopyDeepLink()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:border-accent/45 hover:text-fg"
            >
              {copiedDeepLink ? <Check size={13} className="text-good" aria-hidden="true" /> : <Link2 size={13} aria-hidden="true" />}
              <span>{copiedDeepLink ? pickLang("링크 복사됨", "Link copied") : pickLang("설정 링크 복사", "Copy setup link")}</span>
            </button>
            <button
              type="button"
              data-testid="pencafe-copy-invite-btn"
              onClick={() => void handleCopyInvite()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:border-accent/45 hover:text-fg"
            >
              {copiedInvite ? <Check size={13} className="text-good" aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copiedInvite ? pickLang("초대문 복사됨", "Invite copied") : pickLang("워치파티 초대문 복사", "Copy watch-party invite")}</span>
            </button>
          </div>
        </div>
        <div
          className="mt-3.5 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("팬덤 커뮤니티 등급", "Fandom community tier")}
        >
          <span className="text-xs font-medium text-fg-2">
            {pickLang("팬덤 등급", "Fandom Tier")}
          </span>
          {FANDOM_TIER_OPTIONS.map((item) => {
            const active = item.id === fandomTier;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`pencafe-rea-tier-${item.id}`}
                aria-pressed={active}
                onClick={() => syncWatchPartyParams({ tier: item.id })}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-lg border border-accent/55 bg-accent-soft px-3 text-xs font-medium text-accent"
                    : "inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:border-accent/45 hover:text-fg"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <div
          className="mt-2 flex flex-wrap items-center gap-2"
          role="group"
          aria-label={pickLang("라이브 커뮤니티 모드", "Live community mode")}
        >
          <span className="text-xs font-medium text-fg-2">
            {pickLang("라이브 모드", "Live Mode")}
          </span>
          {LIVE_MODE_OPTIONS.map((item) => {
            const active = item.id === liveMode;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`pencafe-rea-live-${item.id}`}
                aria-pressed={active}
                onClick={() => syncWatchPartyParams({ live: item.id })}
                className={
                  active
                    ? "inline-flex min-h-11 items-center rounded-lg border border-accent/55 bg-accent-soft px-3 text-xs font-medium text-accent"
                    : "inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 hover:border-accent/45 hover:text-fg"
                }
              >
                {pickLang(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        <PencafeSessionVisualStage
          tierLabel={pickLang(activeTier.ko, activeTier.en)}
          liveLabel={pickLang(activeLive.ko, activeLive.en)}
          isPatron={fandomTier === "patron-inner-circle"}
        />
        <p
          data-testid="pencafe-rea-status"
          aria-live="polite"
          className="mt-2.5 rounded-lg border border-line bg-canvas/55 px-3 py-2 text-xs text-fg-2"
        >
          {pickLang(
            `${activeTier.ko} + ${activeLive.ko} · ${activeTier.detailKo}`,
            `${activeTier.en} + ${activeLive.en} · ${activeTier.detailEn}`,
          )}
        </p>
      </section>

      </SiteDisclosure>
    </Container>
  );
}
