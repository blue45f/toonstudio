import { ArrowRight, BookmarkCheck, BookmarkPlus, FolderOpen, Images, LoaderCircle, LogIn } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInRouterContext } from "react-router-dom";

import { useMarketCart } from "../hooks/use-market-cart";
import { useMarketGuestLoginNoticeState } from "../hooks/use-market-guest-login-notice";
import { useMarketLibrary } from "../hooks/use-market-library";
import { shouldInterceptMarketAcquireAsLogin } from "../models/market-guest-login-notice";
import {
  marketProductionFitReasonLine,
} from "../models/market-production-fit";
import {
  filterPreviewData,
  marketFilterCss,
  marketPreviewEntryIds,
} from "../models/market-preview";
import {
  marketProjectAssetShelfHref,
  marketStudioHandoff,
  marketStudioResourceHref,
} from "../models/market-studio-handoff";

import type { MarketProductionFitEvaluation } from "../models/market-production-fit";

import { MarketInteractivePreviewStage } from "./MarketInteractivePreviewStage";
import { MarketResourceCover } from "./MarketResourceCover";
import { useMarketCardPrice } from "./use-market-card-price";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

/**
 * 올려보기 배경으로 쓰는 실제 Studio 배경 이미지. 전부 저장소에 있는 파일을
 * 그대로 참조하며, 없는 장면을 만들지 않는다.
 */
const FIT_LAB_SCENES = [
  { id: "creator-room", src: "/assets/studio/backgrounds/webtoon_creator_room.png", ko: "창작자의 방", en: "Creator room" },
  { id: "moonlit-forest", src: "/assets/studio/backgrounds/webtoon_moonlit_forest.png", ko: "달빛 숲", en: "Moonlit forest" },
  { id: "neon-alley", src: "/assets/studio/backgrounds/webtoon_neon_alley.png", ko: "네온 골목", en: "Neon alley" },
  { id: "palace", src: "/assets/studio/backgrounds/webtoon_palace.png", ko: "궁궐", en: "Palace" },
  { id: "rooftop-sunset", src: "/assets/studio/backgrounds/webtoon_rooftop_sunset.png", ko: "옥상 노을", en: "Rooftop sunset" },
] as const;

type FitLabSceneId = (typeof FIT_LAB_SCENES)[number]["id"];

interface MarketFitScenePreviewProps {
  readonly record: CreatorMarketplaceResourceRecord;
  readonly evaluation: MarketProductionFitEvaluation;
  readonly activeProjectId?: string | null;
  readonly activeProjectTitle?: string | null;
  readonly studioTargetHref?: string | null;
  readonly returnPath?: string;
}

function SafeFitLink({
  href,
  className,
  testId,
  children,
}: {
  readonly href: string;
  readonly className: string;
  readonly testId?: string;
  readonly children: ReactNode;
}) {
  return useInRouterContext() ? (
    <Link href={href} data-testid={testId} className={className}>
      {children}
    </Link>
  ) : (
    <a href={href} data-testid={testId} className={className}>
      {children}
    </a>
  );
}

/**
 * 핏 랩 "장면에 올려보기" 합성 미리보기.
 *
 * 배경은 실제 Studio 배경 이미지만 쓰고, 오버레이는 선택한 리소스의 실데이터만으로
 * 만든다. 필터는 manifest 파라미터를 CSS로 근사해 장면 자체에 적용하고, 그 외
 * 종류는 마켓 표지 레이어(MarketResourceCover)를 투명도·크기를 조절해 겹친다.
 * 어느 쪽도 실제 Studio 렌더가 아니므로 그 사실을 화면에 명시한다.
 */
export function MarketFitScenePreview({
  record,
  evaluation,
  activeProjectId,
  activeProjectTitle,
  studioTargetHref,
  returnPath = "/market/fit-lab",
}: MarketFitScenePreviewProps) {
  const t = useBilingual("MarketFitScenePreview");
  const { isAcquired, acquireResourceWithOutcome } = useMarketLibrary();
  const { removeFromCart } = useMarketCart();
  const price = useMarketCardPrice(record);
  const guestLoginState = useMarketGuestLoginNoticeState();
  const guestMustLogin = shouldInterceptMarketAcquireAsLogin(guestLoginState);
  const [sceneId, setSceneId] = useState<FitLabSceneId>(FIT_LAB_SCENES[0].id);
  const [opacity, setOpacity] = useState(65);
  const [scale, setScale] = useState(80);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "confirmed" | "rejected" | "unknown">("idle");
  const [selectedEntryIndex, setSelectedEntryIndex] = useState(0);

  useEffect(() => {
    setSaveState("idle");
    setSaving(false);
    setSelectedEntryIndex(0);
  }, [record.id]);

  const acquired = isAcquired(record.id);
  const pricePending = price.kind === "pending";
  const requiresPurchase = (price.kind === "paid" || price.kind === "paid-unknown") && !acquired;
  const canOpenInStudio = !pricePending && !requiresPurchase;
  const scene = FIT_LAB_SCENES.find((candidate) => candidate.id === sceneId) ?? FIT_LAB_SCENES[0];
  const filter = record.kind === "filter" ? filterPreviewData(record)?.[0] : undefined;
  const reason = marketProductionFitReasonLine(evaluation);
  const sceneLabel = t(scene.ko, scene.en);
  const previewEntryIds = useMemo(() => marketPreviewEntryIds(record), [record]);
  const safeEntryIndex = Math.min(selectedEntryIndex, Math.max(0, previewEntryIds.length - 1));
  const selectedEntryId = previewEntryIds.length > 1 ? previewEntryIds[safeEntryIndex] : undefined;
  const fitReturnHref = `${returnPath}?slug=${encodeURIComponent(record.id)}`;
  const handoff = marketStudioHandoff(record, "no-verified-receipt", studioTargetHref, {
    activeProjectId,
    returnTo: fitReturnHref,
    entryId: selectedEntryId,
  });
  const buildStudioColorHref = canOpenInStudio
    ? (hex: string) =>
        marketStudioResourceHref(record.id, studioTargetHref, {
          activeProjectId,
          returnTo: fitReturnHref,
          entryId: selectedEntryId,
          colorHex: hex,
        })
    : undefined;
  const shelfHref = marketProjectAssetShelfHref(record.id, activeProjectId);
  const detailHref = `/market/resource/${encodeURIComponent(record.id)}`;
  const checkoutHref = `/market/checkout/${encodeURIComponent(record.id)}`;
  const stageCover = (
    <div
      data-testid="fit-scene-stage-cover"
      className="ink-sheen relative aspect-[16/9] max-h-52 w-full overflow-hidden bg-panel"
    >
      <MarketResourceCover record={record} />
    </div>
  );

  const handleSaveToLibrary = async () => {
    if (saving || acquired || requiresPurchase || pricePending) return;
    if (guestMustLogin) {
      requestAuthModalOpen({
        reason: "protected-action",
        source: "market-resource-library",
        mode: "login",
      });
      return;
    }
    setSaving(true);
    setSaveState("idle");
    try {
      const outcome = await acquireResourceWithOutcome(record);
      if (outcome.state === "confirmed" && outcome.current) {
        removeFromCart(record.id);
      }
      setSaveState(outcome.state);
    } catch {
      setSaveState("unknown");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="market-fit-scene-preview-title"
      className="rounded-[16px] border border-line bg-panel p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-accent">
            {t("장면 합성 미리보기", "On-scene composite")}
          </p>
          <h3
            id="market-fit-scene-preview-title"
            className="mt-1 text-base font-semibold text-fg"
          >
            {t("장면에 올려보기", "Preview on a scene")}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-fg-3">
            {t(
              "결과 카드에서 고른 리소스를 실제 배경 이미지 위에 겹쳐 제작 장면과 어울리는지 먼저 확인하세요.",
              "Layer the resource picked from the results over a real background image to check it against your scene before acquiring it.",
            )}
          </p>
        </div>
        <div className="min-w-0 max-w-md text-right">
          <p className="truncate text-sm font-semibold text-fg" title={record.name}>
            {record.name}
          </p>
          <p className="mt-0.5 text-xs font-medium text-fg-2 tabular-nums">
            {evaluation.headline}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{reason.text}</p>
        </div>
      </div>

      <div
        role="img"
        aria-label={t(
          `${sceneLabel} 배경에 ${record.name} 리소스를 겹친 합성 미리보기`,
          `Composite preview of ${record.name} layered over the ${sceneLabel} background`,
        )}
        className="ink-sheen relative mt-4 aspect-[16/9] w-full select-none overflow-hidden rounded-[12px] border border-line bg-canvas"
      >
        <img
          src={scene.src}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-0 size-full object-cover"
        />
        {filter ? (
          <img
            data-testid="fit-scene-filter-layer"
            src={scene.src}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover"
            style={{ filter: marketFilterCss(filter.values), opacity: opacity / 100 }}
          />
        ) : (
          <div
            data-testid="fit-scene-cover-layer"
            className="absolute inset-0 flex items-center justify-center"
            style={{ opacity: opacity / 100 }}
          >
            <div
              className="group relative aspect-[16/9] overflow-hidden rounded-lg shadow-lg ring-1 ring-scrim/25"
              style={{ width: `${scale}%` }}
            >
              <MarketResourceCover record={record} />
            </div>
          </div>
        )}
        <span className="absolute left-3 top-3 inline-flex min-h-6 items-center gap-1 rounded border border-line bg-canvas/95 px-2 text-xs font-semibold text-fg shadow-sm">
          <Images className="size-3" aria-hidden="true" />
          {sceneLabel}
        </span>
        <span className="numeral tnum absolute bottom-3 right-3 inline-flex min-h-6 items-center rounded border border-line bg-canvas/95 px-2 text-xs font-semibold text-fg shadow-sm">
          {t(`투명도 ${opacity}%`, `Opacity ${opacity}%`)}
        </span>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        <div>
          <p id="market-fit-scene-picker-label" className="text-xs font-semibold text-fg-2">
            {t("배경 장면", "Background scene")}
          </p>
          <div
            role="group"
            aria-labelledby="market-fit-scene-picker-label"
            className="mt-2 flex max-w-full gap-2 overflow-x-auto pb-1"
          >
            {FIT_LAB_SCENES.map((candidate) => {
              const active = candidate.id === sceneId;
              const label = t(candidate.ko, candidate.en);
              return (
                <button
                  key={candidate.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSceneId(candidate.id)}
                  className={cn(
                    "w-24 shrink-0 overflow-hidden rounded-lg border text-left transition-colors duration-150",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                    active
                      ? "border-accent ring-1 ring-accent/60"
                      : "border-line hover:border-line-strong",
                  )}
                >
                  <img
                    src={candidate.src}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="aspect-[16/9] w-full object-cover"
                  />
                  <span
                    className={cn(
                      "block truncate px-1.5 py-1 text-xs font-semibold",
                      active ? "bg-accent/10 text-fg" : "bg-card text-fg-2",
                    )}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid content-start gap-3">
          <div>
            <label
              htmlFor="market-fit-scene-opacity"
              className="flex items-center justify-between text-xs font-semibold text-fg-2"
            >
              {t("소재 투명도", "Asset opacity")}
              <span className="numeral tnum text-fg-3">{opacity}%</span>
            </label>
            <input
              id="market-fit-scene-opacity"
              type="range"
              min={0}
              max={100}
              step={1}
              value={opacity}
              onChange={(event) => setOpacity(Number(event.target.value))}
              aria-valuetext={t(`소재 투명도 ${opacity}%`, `Asset opacity ${opacity}%`)}
              className="mt-1.5 h-11 w-full cursor-pointer accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            />
          </div>
          {filter ? null : (
            <div>
              <label
                htmlFor="market-fit-scene-scale"
                className="flex items-center justify-between text-xs font-semibold text-fg-2"
              >
                {t("레이어 크기", "Layer size")}
                <span className="numeral tnum text-fg-3">{scale}%</span>
              </label>
              <input
                id="market-fit-scene-scale"
                type="range"
                min={30}
                max={100}
                step={1}
                value={scale}
                onChange={(event) => setScale(Number(event.target.value))}
                aria-valuetext={t(`레이어 크기 ${scale}%`, `Layer size ${scale}%`)}
                className="mt-1.5 h-11 w-full cursor-pointer accent-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              />
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-[12px] border border-line bg-card empty:hidden">
        <MarketInteractivePreviewStage
          record={record}
          cover={stageCover}
          compact
          selectedEntryIndex={safeEntryIndex}
          onSelectEntryIndex={setSelectedEntryIndex}
          buildStudioColorHref={buildStudioColorHref}
        />
      </div>

      <div
        data-testid="market-fit-scene-handoff-bar"
        className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3.5 [word-break:keep-all]"
      >
        <div className="min-w-0 space-y-0.5">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
            <FolderOpen className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              {activeProjectId
                ? t(
                    `연결된 작품: ${activeProjectTitle || activeProjectId}`,
                    `Linked work: ${activeProjectTitle || activeProjectId}`,
                  )
                : t(handoff.destinationLabel, "Studio destination")}
            </span>
          </p>
          <p className="text-xs leading-relaxed text-fg-2">
            {evaluation.status === "blocked"
              ? t(
                  "일부 제작 조건이 맞지 않아 적용 전에 상세 사양과 호환 조건을 먼저 확인하세요.",
                  "Some production conditions are blocked; check details before applying.",
                )
              : t(
                  "어울리는지 확인했다면 지금 바로 원고에 적용하거나 내 소재함에 담아 이어서 쓸 수 있어요.",
                  "Apply directly to your manuscript or save to your materials to use next.",
                )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {pricePending ? (
            <button
              type="button"
              disabled
              data-testid="fit-scene-apply-studio-cta"
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 gap-1.5 rounded-[10px] px-4 text-xs font-semibold",
              })}
            >
              <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              <span>{t("가격 확인 중…", "Checking price…")}</span>
            </button>
          ) : (
            <SafeFitLink
              href={requiresPurchase ? detailHref : handoff.href}
              testId="fit-scene-apply-studio-cta"
              className={buttonClass({
                variant: evaluation.status === "blocked" ? "outline" : "solid",
                size: "sm",
                className: "min-h-11 gap-1.5 rounded-[10px] px-4 text-xs font-semibold",
              })}
            >
              <span>
                {requiresPurchase
                  ? t("상세에서 구매·적용", "Buy & apply on detail")
                  : t("내 원고에 바로 적용", "Apply to my manuscript")}
              </span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </SafeFitLink>
          )}
          {acquired || saveState === "confirmed" ? (
            <SafeFitLink
              href={shelfHref}
              testId="fit-scene-save-library-cta"
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 gap-1.5 rounded-[10px] border-good/40 px-3.5 text-xs font-semibold text-good",
              })}
            >
              <BookmarkCheck className="size-3.5" aria-hidden="true" />
              <span>{t("내 소재함에서 보기", "View in my materials")}</span>
            </SafeFitLink>
          ) : requiresPurchase ? (
            <SafeFitLink
              href={checkoutHref}
              testId="fit-scene-checkout-cta"
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 gap-1.5 rounded-[10px] px-3.5 text-xs font-semibold",
              })}
            >
              <span>{t("결제로 이동", "Go to checkout")}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </SafeFitLink>
          ) : pricePending ? null : (
            <button
              type="button"
              data-testid="fit-scene-save-library-cta"
              disabled={saving}
              onClick={() => void handleSaveToLibrary()}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: "min-h-11 gap-1.5 rounded-[10px] px-3.5 text-xs font-semibold",
              })}
            >
              {saving ? (
                <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : guestMustLogin ? (
                <LogIn className="size-3.5" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="size-3.5" aria-hidden="true" />
              )}
              <span>
                {saving
                  ? t("담는 중…", "Saving…")
                  : guestMustLogin
                    ? t("로그인하고 소재함에 담기", "Sign in to save")
                    : t("내 소재함에 담기", "Save to my materials")}
              </span>
            </button>
          )}
          <SafeFitLink
            href={shelfHref}
            testId="fit-scene-open-shelf-link"
            className={buttonClass({
              variant: "ghost",
              size: "sm",
              className: "min-h-11 gap-1.5 rounded-[10px] px-3 text-xs font-semibold text-fg-2",
            })}
          >
            <FolderOpen className="size-3.5" aria-hidden="true" />
            <span>{t("보관함 열기", "Open shelf")}</span>
          </SafeFitLink>
        </div>
        {saveState === "confirmed" ? (
          <p role="status" className="w-full text-xs font-medium text-good [word-break:keep-all]">
            {t("내 소재함에 담았어요. 보관함에서 바로 확인하거나 원고에 이어서 쓸 수 있어요.", "Saved to your materials. Open your shelf or continue in your manuscript.")}
          </p>
        ) : saveState === "rejected" ? (
          <p role="alert" className="w-full text-xs font-medium text-bad [word-break:keep-all]">
            {t("지금 바로 담지 못했어요. 결제나 사용권 조건을 소재 상세에서 확인해 주세요.", "Could not save right now. Check payment or license terms on the resource detail page.")}
          </p>
        ) : saveState === "unknown" ? (
          <p role="status" className="w-full text-xs font-medium text-warn [word-break:keep-all]">
            {t("보관 결과를 아직 확인하지 못했어요. 내 소재함에서 다시 확인해 주세요.", "Could not confirm the save yet. Check your materials shelf.")}
          </p>
        ) : guestMustLogin ? (
          <p className="w-full text-xs text-fg-3 [word-break:keep-all]">
            {t("계정 소재함에 담으려면 로그인이 필요해요. 장면 미리보기는 계속 이용할 수 있어요.", "Sign in to save to your account shelf. You can still preview on scenes freely.")}
          </p>
        ) : null}
      </div>

      <p className="mt-3 text-xs leading-relaxed text-fg-3">
        {filter
          ? t(
              "필터 설정값을 브라우저 CSS로 근사해 선택한 장면에 적용한 참고 합성이에요. 실제 Studio 렌더와 다를 수 있어요.",
              "A reference composite that approximates the filter settings with browser CSS on the selected scene. It may differ from the actual Studio render.",
            )
          : t(
              "마켓 표지 레이어를 실제 배경 이미지 위에 겹친 참고 합성이에요. 실제 Studio 렌더와 다를 수 있어요.",
              "A reference composite of the marketplace cover layer over a real background image. It may differ from the actual Studio render.",
            )}
      </p>
    </section>
  );
}
