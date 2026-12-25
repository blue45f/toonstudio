import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  BookOpen,
  Box,
  Boxes,
  CheckCircle2,
  Cpu,
  Download,
  Heart,
  History,
  Info,
  LogIn,
  ShieldCheck,
  Sliders,
  Compass,
  Star,
  Store,
  Upload,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { Suspense, useEffect, useState, type ReactNode } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { useMarketDeviceInstall } from "../hooks/use-market-device-install";
import { useMarketFollowedCreators } from "../hooks/use-market-followed-creators";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketRecentlyViewed } from "../hooks/use-market-recently-viewed";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import {
  formatMarketDate,
  marketKindMeta,
  marketLicenseMeta,
} from "../models/market-kind";
import {
  brushPreviewData,
  filterPreviewData,
  marketPreviewEntryIds,
  palettePreviewData,
  recipePreviewData,
  templatePreviewData,
} from "../models/market-preview";
import { canBypassMarketPurchaseForStudio } from "../models/market-price";
import {
  useMarketStudioHandoff,
  useMarketStudioHrefBuilder,
} from "../hooks/use-market-studio-handoff";

import { CreatorMarketplaceCloudLibraryAction } from "./CreatorMarketplaceCloudLibraryAction";
import { useMarketGuestLoginNoticeState } from "../hooks/use-market-guest-login-notice";

import { MarketGuestLoginNotice } from "./MarketGuestLoginNotice";
import { CreatorMarketplaceReportAction } from "./CreatorMarketplaceReportAction";
import { Market3dAssetPreview } from "./Market3dAssetPreview";
import { MarketAcquisitionModal } from "./MarketAcquisitionModal";
import { MarketAssetRecipePreview } from "./MarketAssetRecipePreview";
import { MarketBrushPreview } from "./MarketBrushPreview";
import { MarketCartButton } from "./MarketCartButton";
import { MarketCommentsSection } from "./MarketCommentsSection";
import { MarketCompareToggle } from "./MarketCompareToggle";
import { MarketDetailFold } from "./MarketDetailFold";
import { MarketDetailLicenseAdvisor } from "./MarketDetailLicenseAdvisor";
import { MarketDetailPackageInspector } from "./MarketDetailPackageInspector";
import { MarketDetailRelatedShelves } from "./MarketDetailRelatedShelves";
import { MarketDetailStickyBar } from "./MarketDetailStickyBar";
import { MarketDetailUsageGuide } from "./MarketDetailUsageGuide";
import { MarketDeviceInstallStatus } from "./MarketDeviceInstallStatus";
import { MarketEditResourceModal } from "./MarketEditResourceModal";
import { MarketFilterPreview } from "./MarketFilterPreview";
import { MarketInstallJourney } from "./MarketInstallJourney";
import { MarketPalettePreview } from "./MarketPalettePreview";
import { MarketResourceReleaseHistory } from "./MarketResourceReleaseHistory";
import { MarketResourceVisualPassport } from "./MarketResourceVisualPassport";
import { MarketReviewsSection } from "./MarketReviewsSection";
import { MarketScene3dPreview } from "./MarketScene3dPreview";
import { MarketSellerMessageButton } from "./MarketSellerMessageButton";
import { MarketSocialProofBar } from "./MarketSocialProofBar";
import { MarketTemplatePreview } from "./MarketTemplatePreview";
import { MarketWebtoon3dViewerModal } from "./MarketWebtoon3dViewerModal";
import { MarketWebtoonSpecBadge } from "./MarketWebtoonSpecBadge";
import { StaleNoticeBar } from "./StaleNoticeBar";
import { useMarketCardPrice } from "./use-market-card-price";

import {
  MARKET_GUEST_LOGIN_NOTICE_ID,
  marketGuestLoginNoticeDescribedBy,
  shouldInterceptMarketAcquireAsLogin,
} from "../models/market-guest-login-notice";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useSession } from "@/domains/auth/public/session/auth-session-store";

import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { SharePageButton } from "@/shared/components/share-page-button";
import { compactPublicShareDescription } from "@/shared/lib/public-share-policy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const LazyMarketCc0AssetPreview = lazyRetry(
  () => import("./MarketCc0AssetPreview").then((m) => ({ default: m.MarketCc0AssetPreview })),
  "MarketCc0AssetPreview",
);

function MetaRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5">
      <dt className="shrink-0 text-xs text-fg-3">{label}</dt>
      <dd className="min-w-0 max-w-full text-right text-xs font-medium text-fg">{children}</dd>
    </div>
  );
}

function downloadMetadataSnapshot(record: CreatorMarketplaceResourceRecord): void {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${record.packageId.replace(/[^a-z0-9._-]+/giu, "-")}-${record.resourceVersion}-metadata-snapshot.json`;
  document.body.append(link);
  link.click();
  link.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export interface MarketResourceDetailArticleProps {
  record: CreatorMarketplaceResourceRecord;
  /** 페이지 머리말에 작품명이 있는 경우 그 요소를 본문의 접근성 이름으로도 쓴다. */
  headingId?: string;
  relatedItems: readonly CreatorMarketplaceResourceRecord[];
  publisherItems?: readonly CreatorMarketplaceResourceRecord[];
  staleSavedAt: string | null;
  onRetry: () => void;
  /** 소개·숫자 줄 안에 이어 붙일 쪽 단위 정보. */
  about?: ReactNode;
  /** 같은 줄 목록에 이어질 쪽 단위 접기. */
  children?: ReactNode;
  /** 상위 화면에서 획득 모달을 공유할 때 전달한다. */
  onOpenAcquisition?: () => void;
  /** 페이지 머리말에 동일한 장바구니 알림이 있을 때만 실시간 중복 낭독을 생략한다. */
  announceCartStorageError?: boolean;
  /** 상위 상세 페이지와 다중 항목 미리보기 선택을 동기화할 때 전달한다. */
  selectedPreviewIndex?: number;
  onSelectedPreviewIndexChange?: (index: number) => void;
  /** 새 서버 릴리스 게시 후 상위 상세 페이지의 주소·머리말을 갱신할 때 전달한다. */
  onRecordUpdated?: (updated: CreatorMarketplaceResourceRecord) => void;
}

/** 로딩이 끝난 단건 리소스 본문 — 상태 분기는 페이지가, 렌더는 이 컴포넌트가 맡는다. */
export function MarketResourceDetailArticle({
  record,
  headingId,
  relatedItems,
  publisherItems = [],
  staleSavedAt,
  onRetry,
  about,
  children,
  onOpenAcquisition,
  announceCartStorageError = true,
  selectedPreviewIndex: controlledPreviewIndex,
  onSelectedPreviewIndexChange,
  onRecordUpdated,
}: MarketResourceDetailArticleProps) {
  const bt = useBilingual("MarketResourceDetailArticle");
  const session = useSession();
  const viewerUserId = session.ready && session.status === "authenticated"
    ? (session.data.user.id ?? null)
    : null;
  const [currentRecord, setCurrentRecord] = useState(record);
  const kind = marketKindMeta(currentRecord.kind);
  const license = marketLicenseMeta(currentRecord.license);
  const palettePreviews = palettePreviewData(currentRecord);
  const brushPreviews = brushPreviewData(currentRecord);
  const filterPreviews = filterPreviewData(currentRecord);
  const templatePreviews = templatePreviewData(currentRecord);
  const recipePreviews = recipePreviewData(currentRecord);
  const previewItems: readonly { readonly name: string }[] | null = currentRecord.kind === "palette"
    ? palettePreviews : currentRecord.kind === "brush"
      ? brushPreviews : currentRecord.kind === "filter"
        ? filterPreviews : currentRecord.kind === "template"
          ? templatePreviews : recipePreviews;
  const [localPreviewIndex, setLocalPreviewIndex] = useState(0);
  const activePreviewIndex = controlledPreviewIndex ?? localPreviewIndex;
  const selectPreviewIndex = (index: number) => {
    setLocalPreviewIndex(index);
    onSelectedPreviewIndexChange?.(index);
  };
  const safePreviewIndex = Math.min(activePreviewIndex, Math.max(0, (previewItems?.length ?? 1) - 1));
  const selectedPalette = palettePreviews?.[safePreviewIndex];
  const selectedBrush = brushPreviews?.[safePreviewIndex];
  const selectedFilter = filterPreviews?.[safePreviewIndex];
  const selectedTemplate = templatePreviews?.[safePreviewIndex];
  const selectedRecipe = recipePreviews?.[safePreviewIndex];
  const previewEntryIds = marketPreviewEntryIds(currentRecord);
  const selectedEntryId = previewEntryIds.length > 1 ? previewEntryIds[safePreviewIndex] : undefined;
  const deviceInstall = useMarketDeviceInstall(currentRecord);
  const studioHandoff = useMarketStudioHandoff(currentRecord, deviceInstall.state, selectedEntryId ? { entryId: selectedEntryId } : undefined);
  const buildStudioHref = useMarketStudioHrefBuilder(currentRecord.id);
  const [viewer3dOpen, setViewer3dOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [acquisitionModalOpen, setAcquisitionModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const { isAcquired } = useMarketLibrary();
  const { isWishlisted, toggleWishlist } = useMarketWishlist();
  const { recordRecentlyViewed } = useMarketRecentlyViewed();
  const { isFollowingCreator, toggleFollowCreator } = useMarketFollowedCreators();
  const acquired = isAcquired(currentRecord.id);
  const price = useMarketCardPrice(currentRecord);
  const pricePending = price.kind === "pending" && !acquired;
  const canOpenInStudio = canBypassMarketPurchaseForStudio(price.kind, acquired);
  const requiresPurchase = !pricePending && !canOpenInStudio;
  const isOwner = Boolean(
    currentRecord.isOwner
    || (viewerUserId && viewerUserId === currentRecord.publisher.id),
  );
  const buildStudioColorHref = canOpenInStudio
    ? (hex: string) => buildStudioHref({ entryId: selectedEntryId, colorHex: hex })
    : undefined;
  const buildEntryStudioHref = canOpenInStudio && currentRecord.entries.length > 1
    ? (entryId: string) => buildStudioHref({ entryId })
    : undefined;
  const wishlisted = isWishlisted(currentRecord.id);
  const followingPublisher = isFollowingCreator(currentRecord.publisher.id);
  // 게스트 획득 사전 고지(P-3): 획득 버튼 근처 고지와 같은 판정을 공유한다.
  // 게스트의 획득 클릭은 실패할 획득 모달 대신 로그인 절차로 연결한다.
  const guestLoginState = useMarketGuestLoginNoticeState();
  const guestMustLogin = shouldInterceptMarketAcquireAsLogin(guestLoginState);
  const handleAcquireClick = () => {
    if (onOpenAcquisition) { onOpenAcquisition(); return; }
    if (guestMustLogin) {
      requestAuthModalOpen({ reason: "protected-action", source: "market-resource-library", mode: "login" });
      return;
    }
    setAcquisitionModalOpen(true);
  };

  useEffect(() => {
    setCurrentRecord(record);
    setAvatarFailed(false);
  }, [record]);
  useEffect(() => {
    setLocalPreviewIndex(0);
  }, [currentRecord.id]);
  useEffect(() => {
    recordRecentlyViewed(currentRecord);
  }, [currentRecord, recordRecentlyViewed]);
  const studioActionLabel = studioHandoff.actionLabel;
  const studioActionSummary = studioHandoff.summary;

  return (
    <article className="market-sheet-article" aria-labelledby={headingId}>
      {staleSavedAt ? (
        <StaleNoticeBar
          savedAt={staleSavedAt}
          onRetry={onRetry}
          className="mb-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2 [&>button]:ml-auto"
        />
      ) : null}
      {!headingId && (
        <h1 className="text-pretty text-2xl font-bold leading-tight text-fg sm:text-3xl">{currentRecord.name}</h1>
      )}

      {/* 필수 권리와 출처는 접지 않는다. 세부 조건만 접힌다. */}
      <MarketDetailLicenseAdvisor record={currentRecord}>
        <dl className="divide-y divide-line">
            <MetaRow label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "라이선스")}>
              <span className="flex max-w-full flex-col items-end gap-1">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-good" aria-hidden="true" />
                  {license.url ? (
                    <a
                      href={license.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center underline decoration-line-strong underline-offset-2 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80"
                    >
                      {license.label}
                    </a>
                  ) : (
                    <Link
                      href="/terms"
                      className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center underline decoration-line-strong underline-offset-2 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80"
                    >
                      {license.label}
                    </Link>
                  )}
                </span>
                <span className="font-normal leading-relaxed text-fg-2">{license.summary}</span>
              </span>
            </MetaRow>
            {currentRecord.attributionText ? (
              <MetaRow label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "출처 표기")}>
                <span className="block max-w-full whitespace-normal break-words text-fg-2">
                  {currentRecord.attributionText}
                </span>
              </MetaRow>
            ) : null}
        </dl>
        {currentRecord.provenance.origin === "permissive" ? (
            <div className="flex flex-wrap items-center gap-x-2 text-sm text-fg-2 [&>p]:mb-0">
              <p className="mb-1 inline-flex items-center gap-1 font-medium text-fg">
                <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "외부 허용 리소스")}</p>
              {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "출처: ")}{currentRecord.provenance.sourceName}
              <br />
              <a
                href={currentRecord.provenance.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center break-all text-cool underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80"
              >
                {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "원본 소스 ↗")}</a>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-2 text-sm text-fg-2 [&>p]:mb-0">
              <p className="mb-1 inline-flex items-center gap-1 font-medium text-fg">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "오리지널 창작")}</p>
              {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "배급자가 직접 만든 리소스예요.")}</div>
          )}
      </MarketDetailLicenseAdvisor>

      <div className="market-detail-folds">
        <MarketDetailFold title={bt("받기·보관", "Get and keep")} icon={Download} id="market-get"
          value={acquired ? bt("보관됨", "Saved") : undefined}>
          <div className="grid gap-2 sm:grid-cols-2 sm:items-start">
            {pricePending ? (
              <button
                type="button"
                disabled
                data-testid="market-detail-article-price-pending"
                className={buttonClass({ variant: "outline", size: "md", className: "w-full min-h-12 [--site-control-size:48px] whitespace-normal opacity-60 [word-break:keep-all]" })}
              >
                {bt("가격 확인 중…", "Checking price…")}
              </button>
            ) : requiresPurchase ? (
              <button
                type="button"
                onClick={handleAcquireClick}
                aria-describedby={marketGuestLoginNoticeDescribedBy(guestLoginState, MARKET_GUEST_LOGIN_NOTICE_ID)}
                className={buttonClass({ variant: "outline", size: "md", className: "w-full min-h-12 [--site-control-size:48px] whitespace-normal [word-break:keep-all]" })}
              >
                {guestMustLogin ? <LogIn className="h-4 w-4" aria-hidden="true" /> : <Download className="h-4 w-4" aria-hidden="true" />}
                {guestMustLogin ? bt("로그인하고 구매하기", "Sign in to buy") : bt("구매하고 스튜디오에서 열기", "Buy & open in Studio")}
              </button>
            ) : (
              <Link
                href={studioHandoff.href}
                className={buttonClass({ variant: "outline", size: "md", className: "w-full min-h-12 [--site-control-size:48px]" })}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {studioActionLabel}
              </Link>
            )}
            {!acquired ? (
              <MarketGuestLoginNotice id={MARKET_GUEST_LOGIN_NOTICE_ID} />
            ) : null}
            {acquired ? (
              <Link
                href={`/market/library?resource=${encodeURIComponent(currentRecord.id)}`}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 w-full gap-1.5 border-good/40 text-good hover:bg-good/10 whitespace-normal [word-break:keep-all]",
                })}
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" />
                <span>{translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "내 소재에 보관됨 (내 소재로 이동)")}</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleAcquireClick}
                aria-describedby={marketGuestLoginNoticeDescribedBy(
                  guestLoginState,
                  MARKET_GUEST_LOGIN_NOTICE_ID,
                )}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 w-full gap-1.5 border-accent text-accent hover:bg-accent/10 whitespace-normal [word-break:keep-all]",
                })}
              >
                {guestMustLogin ? (
                  <LogIn className="size-3.5" aria-hidden="true" />
                ) : (
                  <Download className="size-3.5" aria-hidden="true" />
                )}
                <span>내 소재에 추가하기</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => toggleWishlist(currentRecord)}
              className={buttonClass({
                variant: "outline",
                size: "sm",
                className: cn(
                  "min-h-11 w-full gap-1.5 whitespace-normal [word-break:keep-all]",
                  wishlisted && "border-warn/40 bg-warn/10 text-warn hover:bg-warn/20",
                ),
              })}
            >
              <Heart
                className={cn("size-3.5", wishlisted && "fill-warn text-warn")}
                aria-hidden="true"
              />
              <span>{wishlisted ? translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "찜 해제") : translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "찜하기")}</span>
            </button>
            <MarketCompareToggle record={currentRecord} className="w-full" />
            {!acquired ? (
              <MarketCartButton resourceId={currentRecord.id} resourceName={currentRecord.name} announceStorageError={announceCartStorageError} />
            ) : null}
            {/* 추가 버튼 중복을 피하고, 이미 소장한 로그인 계정에서만 보관·복원 관리를 보여준다. */}
            {!guestMustLogin && acquired ? <CreatorMarketplaceCloudLibraryAction record={currentRecord} /> : null}
            <MarketSellerMessageButton record={currentRecord} />
            <Link
              href="/support#support-chat"
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 w-full whitespace-normal [word-break:keep-all]" })}
            >
              {bt("비공개 고객지원", "Private customer support")}
            </Link>
            <MarketDeviceInstallStatus record={currentRecord} snapshot={deviceInstall} />
            <MarketInstallJourney acquired={acquired} handoff={studioHandoff} record={currentRecord} snapshot={deviceInstall} />
            {isOwner ? (
              <button
                type="button"
                onClick={() => setEditModalOpen(true)}
                className={buttonClass({
                  variant: "outline",
                  size: "sm",
                  className: "min-h-11 w-full gap-1.5 border-accent/60 text-accent hover:bg-accent/10",
                })}
              >
                <Sliders className="size-3.5" aria-hidden="true" />
                <span>{translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "소재 정보 수정 / 판올림")}</span>
              </button>
            ) : null}
            <Link
              href={`/market/browse?kind=${encodeURIComponent(currentRecord.kind)}`}
              className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 w-full" })}
            >
              같은 종류의 리소스 더 보기
            </Link>
            <SharePageButton
              path={`/market/resource/${encodeURIComponent(currentRecord.id)}`}
              text={currentRecord.name}
              description={compactPublicShareDescription(
                currentRecord.description,
                `${kind.label} 리소스의 구성과 사용권, Studio 적용 방법을 확인해 보세요.`,
              )}
              label="리소스 공유"
              actionLabel="리소스 보기"
              className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 w-full" })}
            />
            <CreatorMarketplaceReportAction record={currentRecord} />
            <p className="text-center text-xs leading-relaxed text-fg-3">
              {studioActionSummary}
            </p>
          </div>
        </MarketDetailFold>

        <MarketDetailFold title={bt("미리보기와 구성", "Preview and contents")} icon={Boxes} id="market-contents"
          defaultOpen={!currentRecord.kind.startsWith("3d")} value={currentRecord.entries.length}>
          <Suspense fallback={null}>
            <LazyMarketCc0AssetPreview record={currentRecord} entryIndex={safePreviewIndex} />
          </Suspense>
          {previewItems && previewItems.length > 0 ? (
            <section aria-label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "패키지 미리보기")}>
              {previewItems.length > 1 ? (
                <div className="mb-2.5 rounded-xl border border-line bg-panel/60 p-2.5">
                  <div
                    role="tablist"
                    aria-label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "미리볼 패키지 항목")}
                    data-scroll-chips
                    className="flex max-w-full gap-1.5 overflow-x-auto pb-1"
                  >
                    {previewItems.map((item, index) => (
                      <button
                        key={`${item.name}-${index}`}
                        id={`market-preview-tab-${index}`}
                        type="button"
                        role="tab"
                        aria-controls="market-preview-panel"
                        aria-selected={safePreviewIndex === index}
                        tabIndex={safePreviewIndex === index ? 0 : -1}
                        onClick={() => selectPreviewIndex(index)}
                        onKeyDown={(event) => {
                          let nextIndex: number | null = null;
                          if (event.key === "ArrowRight") {
                            nextIndex = (index + 1) % previewItems.length;
                          } else if (event.key === "ArrowLeft") {
                            nextIndex = (index - 1 + previewItems.length) % previewItems.length;
                          } else if (event.key === "Home") {
                            nextIndex = 0;
                          } else if (event.key === "End") {
                            nextIndex = previewItems.length - 1;
                          }
                          if (nextIndex === null) return;
                          event.preventDefault();
                          selectPreviewIndex(nextIndex);
                          const tabList = event.currentTarget.closest('[role="tablist"]');
                          const tabs = tabList?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                          tabs?.[nextIndex]?.focus();
                        }}
                        className={cn(
                          "min-h-11 shrink-0 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none",
                          safePreviewIndex === index
                            ? "border-accent bg-accent text-on-accent"
                            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                        )}
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                    {bt(
                      "선택한 항목이 Studio에서 바로 열려요. 아래 구성 목록에서도 원하는 항목을 골라 적용할 수 있어요.",
                      "The selected item opens directly in Studio. You can also apply any entry from the included items list below.",
                    )}
                  </p>
                </div>
              ) : null}

              <div
                id="market-preview-panel"
                role={previewItems.length > 1 ? "tabpanel" : undefined}
                aria-labelledby={previewItems.length > 1 ? `market-preview-tab-${safePreviewIndex}` : undefined}
                tabIndex={previewItems.length > 1 ? 0 : undefined}
              >
                {selectedPalette ? (
                  <MarketPalettePreview
                    key={`palette-${safePreviewIndex}`}
                    colors={selectedPalette.colors}
                    paletteName={selectedPalette.name}
                    buildStudioColorHref={buildStudioColorHref}
                  />
                ) : null}

                {selectedBrush ? (
                  <MarketBrushPreview key={`brush-${safePreviewIndex}`} brush={selectedBrush} />
                ) : null}

                {selectedFilter ? (
                  <MarketFilterPreview key={`filter-${safePreviewIndex}`} filter={selectedFilter} />
                ) : null}

                {selectedTemplate ? (
                  <MarketTemplatePreview key={`template-${safePreviewIndex}`} template={selectedTemplate} />
                ) : null}

                {currentRecord.kind === "asset" && selectedRecipe ? (
                  <MarketAssetRecipePreview key={`asset-${safePreviewIndex}`} recipe={selectedRecipe} />
                ) : null}

                {currentRecord.kind === "3d-preset" && selectedRecipe ? (
                  <MarketScene3dPreview key={`3d-${safePreviewIndex}`} recipe={selectedRecipe} />
                ) : null}

                {currentRecord.kind === "3d-asset" && selectedRecipe ? (
                  <Market3dAssetPreview key={`3d-asset-${safePreviewIndex}`} recipe={selectedRecipe} />
                ) : null}
              </div>
            </section>
          ) : (
            <section className="rounded-xl border border-line bg-card p-5" aria-labelledby="market-preview-unavailable-heading">
              <h2 id="market-preview-unavailable-heading" className="text-sm font-semibold text-fg">
                {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "웹 미리보기 없음")}</h2>
              <p className="mt-1 text-xs leading-relaxed text-fg-2">
                {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "이 패키지는 웹에서 재현할 수 있는 미리보기 데이터가 없어요. 실제 결과는 Studio에서 확인해 주세요.")}</p>
            </section>
          )}
          {currentRecord.kind.startsWith("3d") ? (
            <button
              type="button"
              onClick={() => setViewer3dOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-accent/20 border border-accent/40 px-3 text-xs font-bold text-accent hover:bg-accent/30 transition-colors motion-reduce:transition-none"
            >
              <Box className="size-3.5" aria-hidden="true" />
              <span>{translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "3D 렌더 모드 예시 보기")}</span>
            </button>
          ) : null}
          <MarketDetailPackageInspector
            record={currentRecord}
            onDownloadMetadata={() => downloadMetadataSnapshot(currentRecord)}
            buildEntryStudioHref={buildEntryStudioHref}
          />
        </MarketDetailFold>

        <MarketDetailFold title={bt("쓰는 법", "How to use")} icon={BookOpen}>
          <MarketDetailUsageGuide kind={currentRecord.kind} />
        </MarketDetailFold>

        <MarketDetailFold title={bt("후기·질문", "Reviews and questions")} icon={Star} id="market-voices">
          <MarketSocialProofBar resourceId={currentRecord.id} />
          <MarketReviewsSection resourceId={currentRecord.id} record={currentRecord} onOpenAcquisition={handleAcquireClick} />
          <MarketCommentsSection resourceId={currentRecord.id} publisherId={currentRecord.publisher.id} />
        </MarketDetailFold>

        <MarketDetailFold title={bt("버전", "Versions")} icon={History} value={`v${currentRecord.resourceVersion}`}>
          {currentRecord.releaseNotes ? (
            <p className="mb-3 rounded-lg border border-line bg-panel px-3 py-2 text-xs leading-relaxed text-fg-2 whitespace-pre-wrap [word-break:keep-all]">
              <strong className="mr-1.5 font-semibold text-fg">v{currentRecord.resourceVersion}</strong>
              {currentRecord.releaseNotes}
            </p>
          ) : null}
          <MarketResourceReleaseHistory resourceId={currentRecord.id} />
        </MarketDetailFold>

        <MarketDetailFold title={bt("만든 곳", "Made by")} icon={Store} value={currentRecord.publisher.name}>
          <dl className="divide-y divide-line">
            <MetaRow label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "배급자")}>
              <span className="flex max-w-full flex-col items-end gap-1">
                <span className="inline-flex max-w-full items-center">
                  {currentRecord.publisher.avatar && /^(?:https?:\/\/|\/|data:image\/)/iu.test(currentRecord.publisher.avatar) && !avatarFailed ? (
                    <img
                      src={currentRecord.publisher.avatar}
                      alt=""
                      onError={() => setAvatarFailed(true)}
                      className="mr-1.5 inline-block h-4 w-4 rounded-full object-cover"
                      loading="lazy"
                    />
                  ) : currentRecord.publisher.avatar && /^#[0-9a-f]{3,8}$/iu.test(currentRecord.publisher.avatar) ? (
                    <span
                      aria-hidden="true"
                      className="mr-1.5 inline-block h-4 w-4 shrink-0 rounded-full border border-line"
                      style={{ backgroundColor: currentRecord.publisher.avatar }}
                    />
                  ) : null}
                  <Link
                    href={`/u/${encodeURIComponent(currentRecord.publisher.id)}`}
                    className="inline-flex min-h-11 max-w-full items-center break-all underline decoration-line-strong underline-offset-2 transition-colors duration-150 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none"
                  >
                    {currentRecord.publisher.name}
                  </Link>
                </span>
                <span className="flex flex-wrap items-center justify-end gap-1.5">
                  <Link
                    href={`/market/creator/${encodeURIComponent(currentRecord.publisher.id)}`}
                    className="inline-flex min-h-11 items-center gap-1 rounded border border-line bg-panel px-3 py-1 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent motion-reduce:transition-none"
                  >
                    <Store className="size-3 text-accent" aria-hidden="true" />
                    {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "배급자 스토어 열기")}
                  </Link>
                  <button
                    type="button"
                    aria-pressed={followingPublisher}
                    onClick={() => toggleFollowCreator(currentRecord.publisher)}
                    className={cn(
                      "inline-flex min-h-11 items-center gap-1 rounded border px-3 py-1 text-xs font-semibold transition-colors motion-reduce:transition-none",
                      followingPublisher
                        ? "border-accent/50 bg-accent/15 text-accent"
                        : "border-line bg-panel text-fg-2 hover:border-accent/40 hover:text-fg",
                    )}
                  >
                    {followingPublisher ? (
                      <UserCheck className="size-3" aria-hidden="true" />
                    ) : (
                      <UserPlus className="size-3" aria-hidden="true" />
                    )}
                    {followingPublisher
                      ? translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "배급자 팔로우 중")
                      : translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "배급자 팔로우")}
                  </button>
                </span>
                <Link
                  href={`/market/browse?publisher=${encodeURIComponent(currentRecord.publisher.id)}`}
                  className="inline-flex min-h-11 items-center text-xs font-normal text-fg-3 underline decoration-line-strong underline-offset-2 transition-colors duration-150 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none"
                >
                  {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "이 배급자의 마켓 리소스")}</Link>
              </span>
            </MetaRow>
            <MetaRow label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "AI 사용")}>
              <span className="inline-flex items-center gap-1">
                <Compass className={`h-3.5 w-3.5 ${currentRecord.containsAi ? "text-warn" : "text-good"}`} aria-hidden="true" />
                {currentRecord.containsAi ? translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "포함") : translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "미포함")}
              </span>
            </MetaRow>
            <MetaRow label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "업데이트")}>
              <time dateTime={currentRecord.updatedAt}>{formatMarketDate(currentRecord.updatedAt)}</time>
            </MetaRow>
          </dl>
        </MarketDetailFold>

        <MarketDetailFold title={bt("소개·숫자", "About and numbers")} icon={Info}>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center rounded-md bg-raised px-2 text-xs font-bold text-fg"
          >
            {kind.label}
          </span>
          <span className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center rounded-md bg-raised px-2 text-xs font-semibold text-fg">
            v{currentRecord.resourceVersion}
          </span>
          {currentRecord.containsAi ? (
            <span className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center rounded-md border border-warn/40 bg-raised px-2 text-xs font-semibold text-fg">
              {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "AI 포함")}</span>
          ) : (
            <span className="inline-flex min-h-6 pointer-coarse:min-h-11 items-center rounded-md border border-good/40 bg-raised px-2 text-xs font-semibold text-fg">
              {translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "AI 미포함으로 공개")}</span>
          )}
        </div>
        {currentRecord.description ? <p className="text-pretty text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{currentRecord.description}</p> : null}
          <MarketWebtoonSpecBadge
            format={currentRecord.entries.length > 0 && currentRecord.entries.every((entry) => entry.delivery.mode === "portable-json") ? "portable-json" : undefined}
          />
          <MarketResourceVisualPassport
            record={currentRecord}
            installState={deviceInstall.state}
            kindLabel={kind.label}
            licenseLabel={license.label}
          />
          {currentRecord.tags.length > 0 ? (
            <section aria-label={translateCurrentStaticSourceText("domains.market.components.MarketResourceDetailArticle", "ko", "태그")}>
              <ul className="flex flex-wrap gap-1.5">
                {currentRecord.tags.map((tag) => (
                  <li key={tag}>
                    <Link
                      href={`/market/browse?tag=${encodeURIComponent(tag)}`}
                      className="inline-flex min-h-11 items-center rounded bg-raised px-3 text-xs text-fg-2 transition-colors duration-150 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/80 motion-reduce:transition-none"
                    >
                      #{tag}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {about}
        </MarketDetailFold>
        {children}
      </div>

      <MarketDetailRelatedShelves record={currentRecord} relatedItems={relatedItems} publisherItems={publisherItems} />

      <MarketWebtoon3dViewerModal
        open={viewer3dOpen}
        onClose={() => setViewer3dOpen(false)}
        assetTitle={currentRecord.name}
        studioResourceId={currentRecord.id}
      />

      <MarketDetailStickyBar
        record={currentRecord}
        studioHandoff={studioHandoff}
        onOpenAcquisition={handleAcquireClick}
      />

      {!onOpenAcquisition ? (
        <MarketAcquisitionModal
          open={acquisitionModalOpen}
          onClose={() => setAcquisitionModalOpen(false)}
          record={currentRecord}
          studioHandoff={studioHandoff}
        />
      ) : null}

      <MarketEditResourceModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        record={currentRecord}
        mode="server"
        onSaved={(updated) => {
          setCurrentRecord(updated);
          onRecordUpdated?.(updated);
        }}
      />
    </article>
  );
}
