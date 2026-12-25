import { CloudOff, LoaderCircle, RefreshCw, Search, X } from "lucide-react";
import type { FormEvent, ReactNode } from "react";

import type { CreatorMarketplaceCloudLibraryView } from "@/shared/lib/creator-marketplace-cloud-library-contract";
import {
  CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS,
  type CreatorMarketplaceResourceKind,
  type CreatorMarketplaceResourceLicense,
  type CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";
import { cx } from "@/shared/lib/cx";
import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import type { StudioMarketplaceRuntimeCompatibilityContext } from "../assets/marketplace-runtime-compatibility";
import type { StudioCommunityMarketplaceView } from "../workspace/community-marketplace-view";
import {
  CONTROL,
  FOCUS,
  KIND_OPTIONS,
  localizeText,
  PRIMARY,
  tText,
  type StudioCloudLibraryEntry,
  type StudioCommunityT,
} from "./marketplace-constants";

const BROWSE_LICENSE_FILTER_OPTIONS = [
  { id: "all", label: "전체" },
  { id: "toonstudio-standard", label: "ToonStudio 스탠다드" },
  { id: "cc0-1.0", label: "CC0 1.0" },
  { id: "cc-by-4.0", label: "CC BY 4.0" },
  { id: "cc-by-nc-4.0", label: "CC BY-NC 4.0" },
] as const satisfies readonly { readonly id: CreatorMarketplaceResourceLicense | "all"; readonly label: string }[];

export interface MarketplacePanelBrowseViewProps {
  readonly t: StudioCommunityT;
  readonly tabBaseId: string;
  readonly searchId: string;
  readonly view: Exclude<StudioCommunityMarketplaceView, "share">;
  readonly libraryView: CreatorMarketplaceCloudLibraryView;
  readonly queryDraft: string;
  readonly kind: CreatorMarketplaceResourceKind | "all";
  readonly license?: CreatorMarketplaceResourceLicense | "all";
  readonly loading: boolean;
  readonly loadingMore: boolean;
  readonly hasMore: boolean;
  readonly error: string | null;
  readonly libraryEntries: readonly StudioCloudLibraryEntry[];
  readonly records: readonly CreatorMarketplaceResourceRecord[];
  readonly compatibilityContext: StudioMarketplaceRuntimeCompatibilityContext | null;
  readonly compatibilityIssue: string | null;
  readonly setLibraryViewButtonRef: (
    id: CreatorMarketplaceCloudLibraryView,
    button: HTMLButtonElement | null,
  ) => void;
  readonly onSelectLibraryView: (libraryView: CreatorMarketplaceCloudLibraryView) => void;
  readonly onQueryDraftChange: (value: string) => void;
  readonly onClearSearch: () => void;
  readonly onApplySearch: (event: FormEvent) => void;
  readonly onSelectKind: (kind: CreatorMarketplaceResourceKind | "all") => void;
  readonly onSelectLicense?: (license: CreatorMarketplaceResourceLicense | "all") => void;
  readonly onReload: () => void;
  readonly onRetryCompatibility: () => void;
  readonly onLoadMore: () => void;
  readonly renderLibraryEntry: (entry: StudioCloudLibraryEntry) => ReactNode;
  readonly renderRecord: (record: CreatorMarketplaceResourceRecord) => ReactNode;
}

export function MarketplacePanelBrowseView({
  t,
  tabBaseId,
  searchId,
  view,
  libraryView,
  queryDraft,
  kind,
  license = "all",
  loading,
  loadingMore,
  hasMore,
  error,
  libraryEntries,
  records,
  compatibilityContext,
  compatibilityIssue,
  setLibraryViewButtonRef,
  onSelectLibraryView,
  onQueryDraftChange,
  onClearSearch,
  onApplySearch,
  onSelectKind,
  onSelectLicense,
  onReload,
  onRetryCompatibility,
  onLoadMore,
  renderLibraryEntry,
  renderRecord,
}: MarketplacePanelBrowseViewProps) {
  return (
    <div
      id={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-{v1}-panel"), { v0: String(tabBaseId), v1: String(view) })}
      role="tabpanel"
      aria-labelledby={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "{v0}-{v1}-tab"), { v0: String(tabBaseId), v1: String(view) })}
      className="mt-2"
    >
      {view === "library" ? (
        <div>
          <div
            role="group"
            aria-label={translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리 보기")}
            className="grid grid-cols-2 gap-1"
          >
            {([
              ["active", "활성 항목"],
              ["archived", "보관 항목"],
            ] as const).map(([id, label]) => (
              <button
                ref={(button) => setLibraryViewButtonRef(id, button)}
                key={id}
                type="button"
                aria-pressed={libraryView === id}
                onClick={() => onSelectLibraryView(id)}
                className={cx(
                  "min-h-11 rounded-lg border px-2 text-xs font-bold",
                  FOCUS,
                  libraryView === id
                    ? "border-cool bg-cool/10 text-cool"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-fg-3">
            {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 보관 상태는 이 기기의 로컬 설치나 제거와 따로 관리돼요. 설치 버튼은 이 기기의 실제 저장소를 다시 확인해요.")}
          </p>
        </div>
      ) : (
        <>
          <form onSubmit={onApplySearch} className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
            <label htmlFor={searchId} className="sr-only">{t("studio.community.panel.searchAria")}</label>
            <div className="relative">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
              <input
                id={searchId}
                type="search"
                value={queryDraft}
                onChange={(event) => onQueryDraftChange(event.target.value)}
                maxLength={CREATOR_MARKETPLACE_RESOURCE_QUERY_SEARCH_MAX_CHARACTERS}
                placeholder={t("studio.community.panel.searchPlaceholder")}
                className={cx("w-full pl-9 pr-11", CONTROL)}
              />
              {queryDraft ? (
                <button
                  type="button"
                  onClick={onClearSearch}
                  aria-label={t("studio.community.panel.searchClearAria")}
                  className={cx(
                    "absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-fg-3 hover:bg-raised",
                    FOCUS,
                  )}
                >
                  <X size={14} aria-hidden />
                </button>
              ) : null}
            </div>
            <button type="submit" className={PRIMARY}>
              {t("studio.community.panel.searchAction")}
            </button>
          </form>
          <div className="mt-2 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {KIND_OPTIONS.map(({ id, labelKey, labelFallback, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onSelectKind(id)}
                aria-pressed={kind === id}
                className={cx(
                  "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all]",
                  FOCUS,
                  kind === id
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                <Icon size={12} aria-hidden />
                {localizeText(t, labelFallback, labelKey)}
              </button>
            ))}
          </div>
          {onSelectLicense ? (
            <div
              role="group"
              aria-label="라이선스 필터"
              className="mt-1.5 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:thin]"
            >
              {BROWSE_LICENSE_FILTER_OPTIONS.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectLicense(id)}
                  aria-pressed={license === id}
                  className={cx(
                    "inline-flex min-h-11 shrink-0 items-center rounded-lg border px-2.5 text-xs font-semibold [word-break:keep-all]",
                    FOCUS,
                    license === id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : null}
        </>
      )}
      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-fg-3">
        <span>
          {loading
            ? t("studio.community.panel.loading")
            : tText(
              t,
              `${view === "library" ? libraryEntries.length : records.length}개 표시`,
              "studio.community.panel.recordCount",
              { count: view === "library" ? libraryEntries.length : records.length },
            )}
        </span>
        <button
          type="button"
          onClick={onReload}
          aria-label={t("studio.community.panel.reloadAria")}
          className={cx("grid size-11 place-items-center rounded-lg hover:bg-raised", FOCUS)}
        >
          <RefreshCw
            size={14}
            className={loading ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "en", "animate-spin") : ""}
            aria-hidden
          />
        </button>
      </div>
      {error ? (
        <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-bad/25 bg-bad/10 p-2.5 text-bad">
          <CloudOff size={15} className="mt-0.5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-relaxed">{error}</p>
            {view === "mine" || view === "library" ? (
              <p className="mt-1 text-xs text-fg-3">{t("studio.community.panel.loginHint")}</p>
            ) : null}
          </div>
        </div>
      ) : null}
      {compatibilityContext === null && !compatibilityIssue ? (
        <p role="status" className="mt-2 flex items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs leading-relaxed text-fg-2">
          <LoaderCircle size={14} className="shrink-0 animate-spin" aria-hidden />
          {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "Studio 버전과 기기 렌더링 엔진을 확인하고 있어요.")}
        </p>
      ) : null}
      {compatibilityIssue ? (
        <div role="alert" className="mt-2 flex items-start gap-2 rounded-lg border border-bad/25 bg-bad/10 p-2.5 text-bad">
          <CloudOff size={15} className="mt-0.5 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-xs leading-relaxed">{compatibilityIssue}</p>
            <button
              type="button"
              onClick={onRetryCompatibility}
              className={cx("mt-2 min-h-11 rounded-lg border border-current/30 px-3 text-xs font-bold hover:bg-bad/10", FOCUS)}
            >
              {translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "호환성 다시 확인")}
            </button>
          </div>
        </div>
      ) : null}
      <div className="mt-2 grid gap-2">
        {view === "library"
          ? libraryEntries.map(renderLibraryEntry)
          : records.map(renderRecord)}
      </div>
      {!loading
        && !error
        && (view === "library" ? libraryEntries.length === 0 : records.length === 0) ? (
          <p role="status" className="mt-2 rounded-lg border border-dashed border-line px-3 py-5 text-center text-xs text-fg-3">
            {view === "library"
              ? libraryView === "active"
                ? translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리에 활성 항목이 없어요. 공개 마켓 상세에서 먼저 추가하세요.")
                : translateCurrentStaticSourceText("domains.creator.StudioCommunityMarketplacePanel", "ko", "계정 라이브러리에 보관된 항목이 없어요.")
              : t("studio.community.panel.empty")}
          </p>
        ) : null}
      {hasMore && !loading ? (
        <button
          type="button"
          onClick={onLoadMore}
          disabled={loadingMore}
          className={cx("mt-2 w-full", CONTROL)}
        >
          {loadingMore ? <LoaderCircle size={14} className="mr-1 inline animate-spin" aria-hidden /> : null}
          {t("studio.community.panel.loadMore")}
        </button>
      ) : null}
    </div>
  );
}
