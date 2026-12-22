import { ArrowLeft, MonitorCheck, Route, SearchX } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";

import { MarketDetailFold } from "../components/MarketDetailFold";
import { MarketDetailHead } from "../components/MarketDetailHead";
import { MarketProductionFitWorkbench } from "../components/MarketProductionFitWorkbench";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { MarketResourceDetailArticle } from "../components/MarketResourceDetailArticle";
import { MarketSceneCompletionJourney } from "../components/MarketSceneCompletionJourney";
import { useMarketResourceDetail } from "../hooks/use-market-resource-detail";
import { useMarketResources } from "../hooks/use-market-resources";
import { copyWithNotice } from "../models/market-copy-notice";
import { marketResourceJsonLd } from "../models/market-jsonld";
import { resolveMarketTurntableSource } from "../models/market-turntable-source";
import { resolveMarketReturn } from "../models/market-result-navigation";
import "../components/market-sheets.css";
import {
  buildMarketResourceDetailCsv,
  downloadMarketResourceDetailCsv,
  parseMarketDetailFocusParam,
  type MarketDetailFocusTab,
} from "./market-resource-detail-csv";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
  const turntable = useMemo(() => record?.kind.startsWith("3d") ? resolveMarketTurntableSource(record) : null, [record]);

  const returnLabel = returnTo.split("?")[0] === "/market"
    ? t("선택한 소재 목록으로 돌아가기", "Back to selected materials")
    : t("탐색 결과로 돌아가기", "Back to browse results");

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
    const copied = await copyWithNotice(
      `${window.location.origin}${location.pathname}${location.search}${location.hash}`,
      t("주소를 복사했어요", "Link copied"),
      t("복사하지 못했어요. 주소창에서 직접 복사해 주세요.", "Could not copy. Copy the link from the address bar."),
    );
    setCopiedLink(copied);
    if (copied) window.setTimeout(() => setCopiedLink(false), 1800);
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

  const cover = record ? (
    <div className="market-detail-head__cover" role="img" aria-label={record.name}>
      <MarketResourceCover record={record} />
    </div>
  ) : null;
  const numbers = record ? (
    <SurfaceTelemetryAudioHud
      testId="market-resource-detail-telemetry-hud"
      locale={isKo ? "ko" : "en"}
      title={t("함께 볼 소재", "Related materials")}
      summaryBadge={record.license}
      segments={[
        { id: "tags", label: t("태그", "Tags"), value: record.tags?.length ?? 0, tone: "accent" },
        { id: "related", label: t("유사 소재", "Related"), value: relatedItems.length, tone: "good" },
        { id: "publisher", label: t("같은 배급자", "Same publisher"), value: publisherItems.length, tone: "cool" },
      ]}
    />
  ) : null;
  const fitFold = record ? (
    <MarketDetailFold title={t("내 기기에서 되나요", "Works on my device")} icon={MonitorCheck} defaultOpen={focusTab === "fit"}>
      <MarketProductionFitWorkbench record={record} />
    </MarketDetailFold>
  ) : null;
  const journeyFold = record ? (
    <MarketDetailFold title={t("다음 재료", "What to add next")} icon={Route} defaultOpen={focusTab === "journey"}>
      <MarketSceneCompletionJourney record={record} />
    </MarketDetailFold>
  ) : null;

  return (
    <Container size="wide" className="market-sheet-detail py-2 sm:py-5">
      {loading || notFound || error || !record ? (
        <Link
          href={returnTo}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-fg-2 transition-colors duration-150 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {returnLabel}
        </Link>
      ) : null}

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
        <div className="market-detail-page">
          <MarketDetailHead
            record={record}
            returnTo={returnTo}
            returnLabel={returnLabel}
            termsHref={termsHref}
            locationState={location.state as unknown}
            focusTab={focusTab}
            focusOptions={focusOptions}
            onFocus={handleSelectFocus}
            copied={copiedLink}
            onCopy={() => void handleCopyDetailLink()}
            onExport={handleExportDetailCsv}
          >
            {turntable ? (
              <Suspense fallback={cover}>
                <Market3dTurntablePreviewCard name={record.name} source={turntable} fallback={cover} />
              </Suspense>
            ) : cover}
          </MarketDetailHead>
          {showArticle ? (
            <MarketResourceDetailArticle
              headingId="market-detail-name"
              record={record}
              relatedItems={relatedItems}
              publisherItems={publisherItems}
              staleSavedAt={staleSavedAt}
              onRetry={reload}
              about={numbers}
            >
              {focusTab === "all" ? <>{fitFold}{journeyFold}</> : null}
            </MarketResourceDetailArticle>
          ) : (
            <div className="market-detail-folds">
              {focusTab === "fit" ? fitFold : journeyFold}
            </div>
          )}
        </div>
      )}
    </Container>
  );
}
