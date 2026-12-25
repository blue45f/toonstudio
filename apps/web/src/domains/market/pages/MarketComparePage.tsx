import { QueryInput } from "@/shared/components/QueryInput";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Download, Eye, FlaskConical, Heart, Link2, Palette, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { MarketCompareReadinessVisualHud } from "../components/MarketCompareReadinessVisualHud";
import { MarketCompareEmptyState, MarketCompareSpecMatrix } from "../components/MarketCompareSpecMatrix";
import { MarketGuestStorageImportBanner } from "../components/MarketGuestStorageImportBanner";
import { MarketNavHeader } from "../components/MarketNavHeader";
import { MarketQuickPreviewDialog } from "../components/MarketQuickPreviewDialog";
import { MarketResourceCover } from "../components/MarketResourceCover";
import { useMarketCardPrice } from "../components/use-market-card-price";
import { MARKET_COMPARE_MAX_ITEMS, useMarketCompare } from "../hooks/use-market-compare";
import { useMarketLibrary } from "../hooks/use-market-library";
import { useMarketProductionProfile } from "../hooks/use-market-production-profile";
import { useMarketStudioHandoff } from "../hooks/use-market-studio-handoff";
import { useMarketWishlist } from "../hooks/use-market-wishlist";
import {
  createMarketComparisonRows,
  summarizeMarketComparison,
  type MarketComparisonRow,
} from "../models/market-comparison";
import { copyWithNotice } from "../models/market-copy-notice";
import { findMergedMarketResourceById } from "../models/market-custom-registry";
import { marketKindMeta, marketLicenseMeta } from "../models/market-kind";
import {
  evaluateMarketProductionFit,
  marketProductionFitReasonLine,
} from "../models/market-production-fit";
import { marketDetailLink } from "../models/market-result-navigation";
import { getCreatorMarketplaceResource } from "../remotes/market-resource-remote";
import {
  buildComparisonMarkdown,
  buildMarketCompareCsv,
  downloadMarketCompareCsv,
  filterMarketComparisonRows,
  parseMarketCompareDiffOnlyParam,
  parseMarketCompareRowQueryParam,
} from "./market-compare-csv";

import { MarketCompareSummaryDisclosure } from "./MarketCompareSummaryDisclosure";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { introItemProps } from "@/shared/components/page-intro/page-intro-utils";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import type { CreatorMarketplaceResourceRecord } from "@/shared/lib/creator-marketplace-resource-contract";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaDescription } from "@/shared/seo/use-document-title";

function parseCompareIdsParam(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    ids.push(cleaned);
    if (ids.length >= MARKET_COMPARE_MAX_ITEMS) break;
  }
  return ids;
}

function MarketCompareStudioLink({ record, returnTo }: { readonly record: CreatorMarketplaceResourceRecord; readonly returnTo: string }) {
  const t = useBilingual("MarketComparePage");
  const price = useMarketCardPrice(record);
  const { isAcquired } = useMarketLibrary();
  const handoff = useMarketStudioHandoff(record, "no-verified-receipt", { returnTo });
  const requiresPurchase =
    (price.kind === "paid" || price.kind === "paid-unknown") && !isAcquired(record.id);
  if (requiresPurchase) {
    return (
      <Link
        {...marketDetailLink(record.id, returnTo)}
        className={buttonClass({
          variant: "solid",
          size: "sm",
          className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] [word-break:keep-all]",
        })}
      >
        {t("구매·조건", "Buy / terms")}
        <ArrowUpRight className="size-3" aria-hidden="true" />
      </Link>
    );
  }
  return (
    <Link
      href={handoff.href}
      className={buttonClass({
        variant: "solid",
        size: "sm",
        className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] [word-break:keep-all]",
      })}
    >
      <Palette className="size-3" aria-hidden="true" />
      {t("스튜디오", "Studio")}
    </Link>
  );
}

export function MarketComparePage() {
  const t = useBilingual("MarketComparePage");
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const compareQuery = searchParams.toString();
  const compareReturnTo = compareQuery ? `/market/compare?${compareQuery}` : "/market/compare";
  const onlyDiffs = parseMarketCompareDiffOnlyParam(searchParams.get("diff"));
  const urlRowParam = searchParams.get("row") ?? "";
  const urlIdsParam = searchParams.get("ids");
  const sharedIds = useMemo(() => parseCompareIdsParam(urlIdsParam), [urlIdsParam]);
  const [rowDraft, setRowDraft] = useState(() => parseMarketCompareRowQueryParam(urlRowParam));
  useEffect(() => {
    setRowDraft(urlRowParam);
  }, [urlRowParam]);

  useDocumentTitle(t("소재 비교 · 소재 마켓", "Compare assets · Material Market"));
  useMetaDescription(
    t(
      "마켓 소재의 라이선스, Studio 호환성, 버전, 출처와 패키지 구성을 공개 명세서 기준으로 비교해요.",
      "Compare market assets' licenses, Studio compatibility, versions, provenance, and package contents against their published specifications.",
    ),
  );

  const compare = useMarketCompare();
  const { compareItems: storedCompareItems, removeCompare, clearCompare } = compare;
  const toggleCompare =
    "toggleCompare" in compare && typeof compare.toggleCompare === "function"
      ? compare.toggleCompare
      : null;
  const compareOwnerKey =
    "ownerKey" in compare && typeof compare.ownerKey === "string"
      ? compare.ownerKey
      : "guest";
  const guestCompareCount =
    "guestCompareCount" in compare && typeof compare.guestCompareCount === "number"
      ? compare.guestCompareCount
      : 0;
  const importGuestCompare =
    "importGuestCompare" in compare && typeof compare.importGuestCompare === "function"
      ? compare.importGuestCompare
      : null;
  const discardGuestCompare =
    "discardGuestCompare" in compare && typeof compare.discardGuestCompare === "function"
      ? compare.discardGuestCompare
      : null;
  const { wishlistIds, wishlistItems } = useMarketWishlist();
  const { profile: productionProfile } = useMarketProductionProfile();
  const [sharedResolvedItems, setSharedResolvedItems] = useState<readonly CreatorMarketplaceResourceRecord[]>([]);
  const [serverWishlistMap, setServerWishlistMap] = useState<Readonly<Record<string, CreatorMarketplaceResourceRecord>>>({});
  const [copiedMarkdown, setCopiedMarkdown] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [quickPreviewRecord, setQuickPreviewRecord] =
    useState<CreatorMarketplaceResourceRecord | null>(null);
  const tableViewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sharedIds.length === 0) {
      setSharedResolvedItems([]);
      return;
    }
    const controller = new AbortController();
    const localMap = new Map<string, CreatorMarketplaceResourceRecord>();
    const missing: string[] = [];
    for (const id of sharedIds) {
      const fromStore = storedCompareItems.find((item) => item.id === id) ?? findMergedMarketResourceById(id);
      if (fromStore) localMap.set(id, fromStore);
      else missing.push(id);
    }
    setSharedResolvedItems(sharedIds.map((id) => localMap.get(id)).filter((item): item is CreatorMarketplaceResourceRecord => Boolean(item)));
    if (missing.length === 0) return () => controller.abort();
    void Promise.allSettled(
      missing.map(async (id) => ({ id, record: await getCreatorMarketplaceResource(id, controller.signal) })),
    ).then((results) => {
      if (controller.signal.aborted) return;
      for (const result of results) {
        if (result.status === "fulfilled" && result.value.record) {
          localMap.set(result.value.id, result.value.record);
        }
      }
      setSharedResolvedItems(sharedIds.map((id) => localMap.get(id)).filter((item): item is CreatorMarketplaceResourceRecord => Boolean(item)));
    });
    return () => controller.abort();
  }, [sharedIds, storedCompareItems]);

  const compareItems = sharedIds.length > 0 ? sharedResolvedItems : storedCompareItems;
  const compareCount = compareItems.length;

  useEffect(() => {
    if (!toggleCompare || compareCount >= MARKET_COMPARE_MAX_ITEMS) return;
    const localWishlistIds = new Set(wishlistItems.map((item) => item.id));
    const unresolved = wishlistIds
      .filter((id) => !localWishlistIds.has(id) && !(id in serverWishlistMap) && !compareItems.some((c) => c.id === id))
      .slice(0, 6);
    if (unresolved.length === 0) return;
    const controller = new AbortController();
    void Promise.allSettled(
      unresolved.map(async (id) => ({ id, record: await getCreatorMarketplaceResource(id, controller.signal) })),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const additions: Record<string, CreatorMarketplaceResourceRecord> = {};
      for (const result of results) {
        if (result.status === "fulfilled" && result.value.record) {
          additions[result.value.id] = result.value.record;
        }
      }
      if (Object.keys(additions).length > 0) {
        setServerWishlistMap((prev) => ({ ...prev, ...additions }));
      }
    });
    return () => controller.abort();
  }, [compareCount, compareItems, serverWishlistMap, toggleCompare, wishlistIds, wishlistItems]);

  const evaluations = useMemo(
    () =>
      compareItems.map((record) => {
        const evaluation = evaluateMarketProductionFit(record, productionProfile);
        const reason = marketProductionFitReasonLine(evaluation);
        const total = Math.max(1, evaluation.checks.length);
        const ratioPercent = Math.round((evaluation.passCount / total) * 100);
        return { record, evaluation, reason, ratioPercent };
      }),
    [compareItems, productionProfile],
  );

  const rows = useMemo(() => {
    const baseRows = createMarketComparisonRows(compareItems);
    if (compareItems.length === 0) return baseRows;
    const fitValues = evaluations.map(({ evaluation, reason }) => {
      const statusBadge =
        evaluation.status === "ready"
          ? t("조건 일치", "Ready")
          : evaluation.status === "review"
            ? t("확인 필요", "Review")
            : t("적용 차단", "Blocked");
      return `${statusBadge} (${evaluation.passCount}/${evaluation.checks.length}) · ${reason.text}`;
    });
    const fitRow: MarketComparisonRow = {
      key: "production-fit",
      label: t("내 작업 프로필 적합성", "My production profile fit"),
      values: fitValues,
      different: new Set(fitValues).size > 1,
    };
    return [fitRow, ...baseRows];
  }, [compareItems, evaluations, t]);

  const visibleRows = useMemo(
    () => filterMarketComparisonRows(rows, onlyDiffs, rowDraft),
    [onlyDiffs, rowDraft, rows],
  );
  const summary = useMemo(
    () => summarizeMarketComparison(compareItems),
    [compareItems],
  );
  const wishlistCandidates = useMemo(() => {
    const merged: CreatorMarketplaceResourceRecord[] = [];
    const seen = new Set<string>();
    for (const item of wishlistItems) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
    }
    for (const id of wishlistIds) {
      const serverItem = serverWishlistMap[id];
      if (!serverItem || seen.has(id)) continue;
      seen.add(id);
      merged.push(serverItem);
    }
    return merged.filter((item) => !compareItems.some((compared) => compared.id === item.id));
  }, [compareItems, serverWishlistMap, wishlistIds, wishlistItems]);

  function handleRemoveItem(id: string) {
    if (sharedIds.length > 0) {
      const remaining = sharedIds.filter((candidate) => candidate !== id);
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        if (remaining.length > 0) next.set("ids", remaining.join(","));
        else next.delete("ids");
        return next;
      }, { replace: true });
    }
    removeCompare(id);
  }

  function handleClearAll() {
    if (sharedIds.length > 0) {
      setSearchParams((previous) => {
        const next = new URLSearchParams(previous);
        next.delete("ids");
        return next;
      }, { replace: true });
    }
    clearCompare();
  }

  function toggleOnlyDiffs() {
    setCopiedMarkdown(false);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (onlyDiffs) next.delete("diff");
      else next.set("diff", "1");
      return next;
    }, { replace: true });
  }

  function updateRowQuery(value: string) {
    setCopiedMarkdown(false);
    setRowDraft(value);
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value.trim()) next.set("row", value.slice(0, 60));
      else next.delete("row");
      return next;
    }, { replace: true });
  }

  async function handleCopyMarkdown(): Promise<void> {
    if (compareItems.length === 0) return;
    const md = buildComparisonMarkdown(
      compareItems,
      visibleRows,
      t("비교 항목", "Compared items"),
    );
    setCopiedMarkdown(await copyWithNotice(
      md,
      t("표를 복사했어요", "Table copied"),
      t("표를 복사하지 못했어요. CSV로 받아 주세요.", "Could not copy the table. Download the CSV instead."),
    ));
  }

  async function handleCopyCompareLink(): Promise<void> {
    const shareParams = new URLSearchParams(location.search);
    if (compareItems.length > 0) {
      shareParams.set("ids", compareItems.map((item) => item.id).join(","));
    }
    const qs = shareParams.toString();
    const copied = await copyWithNotice(
      `${window.location.origin}${location.pathname}${qs ? `?${qs}` : ""}${location.hash}`,
      t("주소를 복사했어요", "Link copied"),
      t("복사하지 못했어요. 주소창에서 직접 복사해 주세요.", "Could not copy. Copy the link from the address bar."),
    );
    setCopiedLink(copied);
    if (copied) window.setTimeout(() => setCopiedLink(false), 1800);
  }

  function handleExportCsv(): void {
    if (compareItems.length === 0) return;
    const csv = buildMarketCompareCsv(
      compareItems,
      visibleRows,
      t("비교 항목", "Compared items"),
    );
    downloadMarketCompareCsv("market-compare-matrix.csv", csv);
  }

  function scrollComparison(direction: -1 | 1): void {
    const viewport = tableViewportRef.current;
    if (!viewport) return;
    const distance = Math.max(240, Math.floor(viewport.clientWidth * 0.8));
    viewport.scrollLeft += direction * distance;
  }

  return (
    <div>
      <Container size="wide" className="py-4 sm:py-6">
        <SceneHead
          scene="weigh"
          size="strip"
          title={t("소재 비교", "Compare assets")}
          corner={<MarketNavHeader className="mb-0" />}
          action={compareCount === 0
            ? { label: t("소재 찾기", "Find assets"), icon: Search, to: "/market/browse" }
            : undefined}
          moreLabel={t("더보기", "More")}
          more={[
            { label: t("내 조건 맞추기", "Set my fit profile"), icon: FlaskConical, to: "/market/fit-lab" },
            ...(compareCount > 0 ? [
              { id: "copy-markdown", label: copiedMarkdown ? t("표 복사됨", "Table copied") : t("표 복사", "Copy table"), icon: copiedMarkdown ? Check : Copy, onSelect: () => void handleCopyMarkdown() },
              { id: "copy-link", label: copiedLink ? t("주소 복사됨", "Link copied") : t("주소 복사", "Copy link"), icon: copiedLink ? Check : Link2, onSelect: () => void handleCopyCompareLink() },
              { id: "export-csv", label: t("CSV 받기", "Download CSV"), icon: Download, onSelect: handleExportCsv },
              { label: t("전체 비우기", "Clear all"), icon: Trash2, onSelect: handleClearAll, danger: true },
            ] : []),
          ]}
        />
            <AtelierPageVisualHero
              imageSrc="/brand/atelier-page-heroes/hero-market-compare.webp"
              imageAlt={t(
                "브러시와 배경 소재의 사양표를 나란히 놓고 대조하는 비교 작업대 일러스트",
                "Illustration of a side-by-side comparison desk inspecting brush and background asset specs",
              )}
              eyebrow={t("사양 · 사용권 대조", "Spec comparison")}
              title={t("소재 사양 나란히 비교", "Compare asset specs side by side")}
              subtitle={t(
                "사용권·호환 엔진·작업 적합도를 한 표에서 비교해요.",
                "Compare licenses, compatible engines, and production fit in one table.",
              )}
              chips={
                compareCount > 0
                  ? [
                      { label: t("비교 수", "Compared"), value: `${compareCount}/${MARKET_COMPARE_MAX_ITEMS}` },
                      {
                        label: t("상업 가능", "Commercial"),
                        value: `${summary.commercialReadyCount}/${summary.itemCount}`,
                      },
                      {
                        label: "No-AI",
                        value: `${summary.noAiCount}/${summary.itemCount}`,
                      },
                    ]
                  : [
                      {
                        label: t("최대 비교", "Max items"),
                        value: `${MARKET_COMPARE_MAX_ITEMS}${t("개", "")}`,
                      },
                      { label: t("기준", "Source"), value: t("공개 명세서", "Public specs") },
                      { label: t("적합성", "Fit check"), value: t("프로필 연동", "Profile linked") },
                    ]
              }
              disclosureLabel={t("비교 기준·표 조작 안내", "Comparison guide & table tips")}
              disclosureCount={3}
            >
              <p className="m-0">
                {t(
                  "공개 명세서 검증 사양과 작업 프로필 적합성만 나란히 대조해요.",
                  "Side-by-side verified spec sheets and production profile fit.",
                )}
              </p>
              <p className="m-0">
                {t(
                  "표가 넓으면 이동 버튼으로 다른 열을 확인하세요.",
                  "If the table is wide, use the move buttons to see other columns.",
                )}
              </p>
              <p className="m-0">
                {t(
                  "공개 명세서 기준이며, 실제 프로젝트 영향은 Studio 적용 단계에서 최종 확인돼요.",
                  "Based on public specifications; final project impact is verified upon Studio apply.",
                )}
              </p>
            </AtelierPageVisualHero>
        {compareOwnerKey !== "guest" && guestCompareCount > 0 && importGuestCompare && discardGuestCompare ? (
          <MarketGuestStorageImportBanner
            kind="compare"
            guestCount={guestCompareCount}
            onImport={importGuestCompare}
            onDiscard={discardGuestCompare}
          />
        ) : null}
        {compareCount === 0 ? (
          <MarketCompareEmptyState />
        ) : (
          <>
            <ul
              data-ink-stagger="panel"
              className="mt-6 grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
            >
              {evaluations.map(({ record, evaluation, ratioPercent }, index) => {
                const kind = marketKindMeta(record.kind);
                const itemProps = introItemProps(index);
                const meterTone =
                  evaluation.status === "ready"
                    ? "bg-good"
                    : evaluation.status === "review"
                      ? "bg-warn"
                      : "bg-bad";
                return (
                  <li
                    key={record.id}
                    {...itemProps}
                    className="ink-frame group overflow-hidden rounded-[14px] border border-line bg-card"
                    style={
                      {
                        ...itemProps.style,
                        "--ink-radius": "14px",
                      } as CSSProperties
                    }
                  >
                    <div
                      className="ink-cover ink-sheen relative aspect-[2/1] border-b border-line bg-panel"
                      aria-hidden="true"
                    >
                      <MarketResourceCover record={record} />
                    </div>
                    <div className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="m-0 line-clamp-2 text-sm font-semibold leading-snug text-fg [word-break:keep-all]">
                            {record.name}
                          </h3>
                          <span className="mt-0.5 block truncate text-xs text-fg-3 tabular-nums">
                            {record.publisher.name} · v{record.resourceVersion}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(record.id)}
                          aria-label={t(
                            `${record.name} 비교 목록에서 제거`,
                            `Remove ${record.name} from the compare list`,
                          )}
                          className="flex min-h-11 min-w-11 items-center justify-center rounded-[8px] p-1.5 text-fg-3 transition-colors hover:bg-warn/10 hover:text-warn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                        <span className="rounded-[6px] border border-accent/35 bg-accent-soft px-2 py-0.5 font-medium text-accent">
                          {kind.label}
                        </span>
                        <span className="rounded-[6px] border border-line bg-panel px-2 py-0.5 text-fg-2">
                          {marketLicenseMeta(record.license).label}
                        </span>
                      </div>

                      <div className="mt-3 rounded-[8px] border border-line bg-panel px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-fg-2">
                            {t("적합성 통과", "Fit checks")}
                          </span>
                          <span className="numeral tnum font-medium text-fg tabular-nums">
                            {evaluation.passCount}/{evaluation.checks.length} ({ratioPercent}%)
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                          <div
                            className={cn("ink-bar-fill h-full rounded-full", meterTone)}
                            style={
                              {
                                width: `${ratioPercent}%`,
                                "--ink-i": index,
                              } as CSSProperties
                            }
                          />
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setQuickPreviewRecord(record)}
                          aria-label={t(`${record.name} 미리보기`, `Preview ${record.name}`)}
                          className={buttonClass({
                            variant: "outline",
                            size: "sm",
                            className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px] [word-break:keep-all]",
                          })}
                        >
                          <Eye className="size-3.5" aria-hidden="true" />
                          {t("미리보기", "Preview")}
                        </button>
                        <Link
                          {...marketDetailLink(record.id, compareReturnTo)}
                          className={buttonClass({
                            variant: "outline",
                            size: "sm",
                            className: "min-h-11 min-w-11 flex-1 gap-1 rounded-[8px]",
                          })}
                        >
                          {t("상세", "Details")}
                          <ArrowUpRight className="size-3" aria-hidden="true" />
                        </Link>
                        <MarketCompareStudioLink record={record} returnTo={compareReturnTo} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>

            <MarketCompareReadinessVisualHud evaluations={evaluations} summary={summary} />

            <MarketCompareSummaryDisclosure summary={summary} />

            {compareCount < MARKET_COMPARE_MAX_ITEMS &&
            toggleCompare &&
            wishlistCandidates.length > 0 ? (
              <section
                aria-label={t("찜한 소재를 비교에 추가", "Quick-add from wishlist")}
                className="mt-4 rounded-[12px] border border-line bg-panel p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-2">
                    <Heart className="size-3.5 text-accent" aria-hidden="true" />
                    {t("찜한 소재 바로 비교에 추가:", "Quick-add wishlisted assets:")}
                  </span>
                  {wishlistCandidates.slice(0, 6).map((candidate) => (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => {
                        setCopiedMarkdown(false);
                        toggleCompare(candidate);
                      }}
                      className={buttonClass({
                        variant: "outline",
                        size: "sm",
                        className: "min-h-11 min-w-11 gap-1 rounded-[8px] text-xs",
                      })}
                    >
                      <Plus className="size-3" aria-hidden="true" />
                      {candidate.name}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            <section className="@container/compare mt-5 overflow-hidden rounded-[14px] border border-line bg-card">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="market-compare-row-search">
                    {t("비교 항목 필터", "Filter comparison rows")}
                  </label>
                  <QueryInput
                    id="market-compare-row-search"
                    type="search"
                    data-testid="market-compare-row-search"
                    value={rowDraft}
                    onChange={(event) => updateRowQuery(event.target.value)}
                    placeholder={t("비교 항목 검색", "Filter rows")}
                    className="min-h-11 rounded-[8px] border border-line bg-panel px-3 text-base text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 sm:text-sm"
                  />
                  <button
                    type="button"
                    aria-pressed={onlyDiffs}
                    data-testid="market-compare-diff-toggle"
                    onClick={toggleOnlyDiffs}
                    className={buttonClass({
                      variant: onlyDiffs ? "solid" : "outline",
                      size: "sm",
                      className: "min-h-11 min-w-11 rounded-[8px] text-xs",
                    })}
                  >
                    {onlyDiffs
                      ? t("전체 항목 보기", "Show all rows")
                      : t("차이점만 강조 보기", "Show differences only")}
                  </button>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    aria-controls="market-compare-table-scroll"
                    onClick={() => scrollComparison(-1)}
                    className={buttonClass({
                      variant: "outline",
                      size: "sm",
                      className: "min-h-11 gap-1.5 rounded-[8px]",
                    })}
                  >
                    <ChevronLeft className="size-3.5" aria-hidden="true" />
                    {t("이전 열 보기", "View previous columns")}
                  </button>
                  <button
                    type="button"
                    aria-controls="market-compare-table-scroll"
                    onClick={() => scrollComparison(1)}
                    className={buttonClass({
                      variant: "outline",
                      size: "sm",
                      className: "min-h-11 gap-1.5 rounded-[8px]",
                    })}
                  >
                    {t("다음 열 보기", "View next columns")}
                    <ChevronRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div
                id="market-compare-table-scroll"
                ref={tableViewportRef}
                role="region"
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- 가로 스크롤 영역의 키보드 접근성(WCAG 2.1.1 / scrollable-region-focusable) 보장
                tabIndex={0}
                aria-label={t("소재 사양 비교표", "Asset specification comparison table")}
                className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <table
                  className="w-full border-collapse text-left text-xs tabular-nums"
                  style={{ minWidth: `${180 + compareCount * 220}px` }}
                >
                  <caption className="sr-only">
                    {t(
                      "선택한 소재의 종류, 버전, 라이선스, 호환성, 출처와 패키지 정보 비교",
                      "Comparing the kinds, versions, licenses, compatibility, provenance, and package info of the selected assets",
                    )}
                  </caption>
                  <thead>
                    <tr className="border-b border-line bg-panel">
                      <th
                        scope="col"
                        className="sticky left-0 top-0 z-20 w-36 bg-panel px-4 py-3 font-semibold text-fg @[42rem]/compare:w-48"
                      >
                        {t("비교 항목", "Compared items")}
                      </th>
                      {compareItems.map((record) => (
                        <th
                          key={record.id}
                          scope="col"
                          className="sticky top-0 z-10 min-w-52 bg-panel px-4 py-3 font-semibold text-fg"
                        >
                          {record.name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/70">
                    {visibleRows.map((comparisonRow) => (
                      <tr
                        key={comparisonRow.key}
                        className={comparisonRow.different ? "bg-accent/[0.04]" : undefined}
                      >
                        <th
                          scope="row"
                          className="sticky left-0 z-10 w-36 bg-card px-4 py-3 font-medium text-fg-2 @[42rem]/compare:w-48"
                        >
                          {comparisonRow.label}
                          {comparisonRow.different ? (
                            <span className="ml-1.5 rounded-[4px] bg-accent/15 px-1.5 py-0.5 text-xs font-medium text-accent">
                              {t("차이", "Differs")}
                            </span>
                          ) : null}
                        </th>
                        {comparisonRow.values.map((value, index) => {
                          const evalItem =
                            comparisonRow.key === "production-fit"
                              ? evaluations[index]
                              : undefined;
                          return (
                            <td
                              key={`${comparisonRow.key}-${compareItems[index]?.id ?? index}`}
                              className="whitespace-pre-wrap break-words px-4 py-3 leading-relaxed text-fg-2"
                            >
                              <span>{value}</span>
                              {evalItem ? (
                                <span
                                  aria-hidden="true"
                                  className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-panel"
                                >
                                  <span
                                    className={cn(
                                      "ink-bar-fill block h-full rounded-full",
                                      evalItem.evaluation.status === "ready"
                                        ? "bg-good"
                                        : evalItem.evaluation.status === "review"
                                          ? "bg-warn"
                                          : "bg-bad",
                                    )}
                                    style={
                                      {
                                        width: `${evalItem.ratioPercent}%`,
                                        "--ink-i": index + 2,
                                      } as CSSProperties
                                    }
                                  />
                                </span>
                              ) : null}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <MarketCompareSpecMatrix compareCount={compareCount} />
      </Container>
      <MarketQuickPreviewDialog
        record={quickPreviewRecord}
        items={compareItems}
        onPreview={setQuickPreviewRecord}
        returnTo={compareReturnTo}
        onClose={() => setQuickPreviewRecord(null)}
      />
    </div>
  );
}
