import { ArrowLeft, Check, Copy, Download, SearchX } from "lucide-react";
import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";

import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketProductionFitWorkbench } from "../components/MarketProductionFitWorkbench";
import { MarketResourceDetailArticle } from "../components/MarketResourceDetailArticle";
import { MarketSceneCompletionJourney } from "../components/MarketSceneCompletionJourney";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketResources } from "../hooks/use-market-resources";
import { marketResourceJsonLd } from "../models/market-jsonld";
import { formatMarketPriceKrw } from "../models/market-price";
import { resolveMarketReturn } from "../models/market-result-navigation";
import "../components/market-sheets.css";
import {
  buildMarketResourceDetailCsv,
  downloadMarketResourceDetailCsv,
  parseMarketDetailFocusParam,
  type MarketDetailFocusTab,
} from "./market-resource-detail-csv";

import { Container } from "@/shared/components/section";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { FriendlyQuickGuide } from "@/shared/components/purpose-experience-stage";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";

const Market3dTurntablePreviewCard = lazy(
  () => import("../components/Market3dTurntablePreviewCard"),
);

export function MarketResourceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const returnTo = resolveMarketReturn(location.state);
  const focusTab = parseMarketDetailFocusParam(searchParams.get("focus"));
  const [copiedLink, setCopiedLink] = useState(false);
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  const t = useBilingual("MarketResourceDetailPage");
  const { record, loading, notFound, error, staleSavedAt, reload } = useMarketResourceDetail(id);
  const showArticle = focusTab === "all" || focusTab === "detail";
  const termsParams = new URLSearchParams(searchParams);
  if (!showArticle) termsParams.set("focus", "detail");
  const termsQuery = termsParams.toString();
  const termsHref = `${termsQuery ? `?${termsQuery}` : ""}#market-trust-guarantee-heading`;
  const listedPrice = record?.catalog?.priceKrw;

  useEffect(() => {
    if (loading || !record?.id || !showArticle || location.hash !== "#market-trust-guarantee-heading") return;
    // 목록에서 링크를 누른 시점에는 비동기 본문이 없어 브라우저만으로는 대상까지 이동하지 못할 수 있다.
    const target = document.getElementById("market-trust-guarantee-heading");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "start" });
  }, [loading, location.hash, location.key, record?.id, showArticle]);

  const metaTitle = record?.name ?? (notFound ? t("리소스를 찾을 수 없어요", "Resource not found") : t("리소스 마켓", "Resource Market"));
  const metaDescription = record?.description?.trim()
    || (record
      ? t(
          `${record.name} 리소스의 구성, 사용권, 호환성과 Studio 적용 방법을 확인하세요.`,
          `Check the contents, license, compatibility, and Studio setup for the ${record.name} resource.`,
        )
      : t(
          "ToonStudio 리소스 마켓의 구성, 사용권, 호환성과 Studio 적용 방법을 확인하세요.",
          "Check the contents, license, compatibility, and Studio setup for resources on the ToonStudio resource market.",
        ));

  useDocumentTitle(metaTitle);
  useMetaDescription(metaDescription);
  usePageSocialMeta({
    canonicalPath: record ? `/market/resource/${encodeURIComponent(record.id)}` : "/market",
    title: `${metaTitle} · ${t("툰스튜디오", "ToonStudio")}`,
    description: metaDescription,
    type: record ? "article" : "website",
  });
  useJsonLd(record ? marketResourceJsonLd(record) : null);

  const related = useMarketResources(record ? { kind: record.kind, limit: 8, sort: "newest" } : null);
  const relatedItems = related.items.filter((item) => item.id !== record?.id);
  const publisherMore = useMarketResources(
    record ? { publisher: record.publisher.id, limit: 5, sort: "newest" } : null,
  );
  const publisherItems = publisherMore.items.filter((item) => item.id !== record?.id).slice(0, 4);
  const supports3dTurntable = Boolean(
    record &&
      (record.kind === "3d-asset" ||
        record.kind === "3d-preset" ||
        record.compatibility?.engines?.includes("three") ||
        record.compatibility?.engines?.includes("webgpu")),
  );

  const focusOptions: readonly { id: MarketDetailFocusTab; label: string }[] = [
    { id: "all", label: t("전체 보기", "All sections") },
    { id: "fit", label: t("적합성 점검", "Production fit") },
    { id: "detail", label: t("상세 사양", "Specifications") },
    { id: "journey", label: t("장면 완성 여정", "Scene journey") },
  ];

  function handleSelectFocus(nextFocus: MarketDetailFocusTab) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextFocus === "all") next.delete("focus");
      else next.set("focus", nextFocus);
      return next;
    }, { replace: true, state: location.state, preventScrollReset: true });
  }

  async function handleCopyDetailLink() {
    try {
      if (!navigator.clipboard?.writeText) return;
      await navigator.clipboard.writeText(
        `${window.location.origin}${location.pathname}${location.search}${location.hash}`,
      );
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleExportDetailCsv() {
    if (!record) return;
    const csv = buildMarketResourceDetailCsv(
      record,
      relatedItems.length,
      publisherItems.length,
      isKo,
    );
    downloadMarketResourceDetailCsv(`market-resource-${record.id}.csv`, csv);
  }

  return (
    <Container size="wide" className="market-sheet-detail py-7 sm:py-10">
      <MarketNavHeader />
      <Link
        href={returnTo}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {returnTo.split("?")[0] === "/market"
          ? t("선택한 소재 목록으로 돌아가기", "Back to selected materials")
          : t("탐색 결과로 돌아가기", "Back to browse results")}
      </Link>

      {loading ? (
        <div className="mt-6">
          <p role="status" className="sr-only">{t("마켓 리소스 상세 정보를 불러오는 중이에요.", "Loading market resource details.")}</p>
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]" aria-hidden="true">
            <div className="space-y-3">
              <div className="skeleton aspect-[16/9] w-full rounded-xl" />
              <div className="skeleton h-5 w-3/5" />
              <div className="skeleton h-4 w-2/5" />
            </div>
            <div className="space-y-2 rounded-xl border border-line bg-card p-5">
              {Array.from({ length: 6 }, (_, index) => <div key={index} className="skeleton h-4 w-full" />)}
            </div>
          </div>
        </div>
      ) : notFound ? (
        <ActionableEmptyState
          icon={SearchX}
          art="search"
          className="mt-8"
          title={t("리소스를 찾을 수 없어요", "This resource could not be found")}
          description={t("배포자가 비공개로 전환했거나 주소가 잘못되었을 수 있어요. 마켓에서 비슷한 리소스를 찾아보세요.", "The publisher may have made it private, or the link may be wrong. Try finding a similar resource in the market.")}
          primary={{ href: returnTo, label: t("다른 리소스 찾아보기", "Browse other resources") }}
        />
      ) : error || !record ? (
        <ErrorState
          className="mt-8"
          title={t("지금은 리소스 정보를 불러올 수 없어요", "Resource information is unavailable right now")}
          message={t("현재 작업이나 내 리소스에는 영향을 주지 않아요. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.", "This does not affect your current work or your resources. Please check your network connection and try again.")}
          onRetry={reload}
        />
      ) : (
        <div className="mt-6 space-y-6">
          <div className="market-detail-heading">
            <h1 id="market-detail-name">{record.name}</h1>
            {typeof listedPrice === "number" && Number.isSafeInteger(listedPrice) && listedPrice >= 0 ? (
              <span className="market-detail-list-price">
                <span>{t("표시 가격", "Listed price")}</span>
                <strong>{listedPrice === 0 ? t("무료", "Free")
                  : t(formatMarketPriceKrw(listedPrice), `KRW ${listedPrice.toLocaleString("en-US")}`)}</strong>
              </span>
            ) : null}
          </div>
          <div
            data-testid="market-detail-quick-actions"
            role="group"
            aria-label={t("리소스 빠른 실행 도구", "Resource quick actions")}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/60 px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-fg-2">
                {t("이 소재를 내 원고 환경에서 바로 점검하거나 비교해 보세요", "Test or compare this asset directly in your manuscript workflow")}
              </span>
              <Link
                {...{ href: termsHref, state: location.state }}
                className="inline-flex min-h-12 items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-fg"
              >
                {t("이용 조건 확인", "Check usage terms")}
              </Link>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/market/fit-lab?slug=${encodeURIComponent(record.id)}`}
                className="inline-flex min-h-11 items-center rounded-lg bg-accent px-3 py-1.5 text-xs font-bold text-on-accent transition-opacity hover:opacity-90"
              >
                {t("원고 위 시험 (Fit Lab)", "Test in Fit Lab")}
              </Link>
              <Link
                href="/studio/assets"
                className="inline-flex min-h-11 items-center rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-xs font-bold text-accent transition-colors hover:border-accent"
              >
                {t("Studio 소재 허브 열기", "Open Studio Asset Hub")}
              </Link>
              <Link
                href="/market/compare"
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/50"
              >
                {t("비교함 열기", "Open Compare")}
              </Link>
              <Link
                href={`/market/browse?kind=${encodeURIComponent(record.kind)}`}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
              >
                {t("같은 종류 소재 더 보기", "More of this kind")}
              </Link>
            </div>
          </div>

          <div
            data-testid="market-detail-focus-bar"
            role="group"
            aria-label={t("상세 섹션 보기 및 사양 공유", "Detail section focus and spec export")}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3.5 py-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {focusOptions.map((option) => {
                const active = focusTab === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`market-detail-focus-${option.id}`}
                    onClick={() => handleSelectFocus(option.id)}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70",
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="market-detail-copy-link"
                onClick={() => void handleCopyDetailLink()}
                className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                {copiedLink ? (
                  <Check className="size-3.5 text-good" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                {copiedLink ? t("주소 복사됨", "Link copied") : t("리소스 주소 복사", "Copy resource link")}
              </button>
              <button
                type="button"
                data-testid="market-detail-export-csv"
                onClick={handleExportDetailCsv}
                className="inline-flex min-h-11 min-w-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                <Download className="size-3.5" aria-hidden="true" />
                {t("사양 요약 CSV", "Export spec CSV")}
              </button>
            </div>
          </div>

          <FriendlyQuickGuide
            title={t("이 리소스를 쓰기 전에 3가지만 확인하세요", "Check these 3 things before using this resource")}
            description={t("좋아 보이는 리소스라도 프로젝트 조건과 사용권이 맞아야 안전하게 사용할 수 있어요.", "Even a great-looking resource is only safe to use when it fits your project conditions and license.")}
            steps={[
              t("제작 적합성에서 현재 프로젝트와 Studio 버전이 맞는지 확인해요.", "Check in Production Fit that it matches your current project and Studio version."),
              t("미리보기와 구성 파일을 보고 원하는 결과가 실제로 들어 있는지 확인해요.", "Look at the preview and included files to make sure the result you want is actually in there."),
              t("사용권을 확인한 뒤 내 리소스에 추가하고 Studio에서 설치·시험해요.", "Check the license, add it to your resources, then install and test it in Studio."),
            ]}
          />
          {supports3dTurntable ? (
            <Suspense
              fallback={
                <div
                  role="status"
                  className="rounded-2xl border border-line bg-card p-5 text-xs font-semibold text-fg-2"
                >
                  {t("3D 턴테이블 프리뷰를 불러오는 중이에요…", "Loading 3D turntable preview…")}
                </div>
              }
            >
              <Market3dTurntablePreviewCard record={record} />
            </Suspense>
          ) : null}
          {focusTab === "all" || focusTab === "fit" ? (
            <MarketProductionFitWorkbench record={record} />
          ) : null}
          {showArticle ? (
            <MarketResourceDetailArticle
              headingId="market-detail-name"
              record={record}
              relatedItems={relatedItems}
              publisherItems={publisherItems}
              staleSavedAt={staleSavedAt}
              onRetry={reload}
            />
          ) : null}
          {focusTab === "all" || focusTab === "journey" ? (
            <MarketSceneCompletionJourney record={record} />
          ) : null}
        </div>
      )}
    </Container>
  );
}
