import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { Archive, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, type ChangeEvent, type KeyboardEvent } from "react";

import Link from "@/shared/navigation/router-link";
import { OpenSearchButton } from "@/shared/components/open-search-button";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { cn } from "@/shared/lib/utils";

import { STUDIO_START_GATEWAY_HREF } from "../workspace/start-entry";
import { STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS, studioLibraryRecentWork } from "./studio-library-recent-work";
import { STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS, STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS, studioProjectLibraryManagementViewHref, type StudioProjectLibrarySortMode } from "./studio-project-library-management-model";
import type { StudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

/** 내 작업 목록 영역(머리)의 id. */
const STUDIO_LIBRARY_SECTION_ID = "studio-my-work";


const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioProjectLibraryManagementHeader", ko, en);

export function StudioProjectLibraryManagementHeader({
  controller,
}: {
  readonly controller: StudioProjectLibraryManagementController;
}) {
  useBilingualI18nRevision();
  const {
    view, library, profiles, query,
    setSelectedIds, notice, setNotice, setDeleteRequest, listedProjects,
    selectedProjects, archiveProjects, trashProjects, restoreProjects,
    projectResumeTarget, recentOwnerWork,
  } = controller;
  const hasSearchQuery = query.trim().length > 0;
  const recentProject = view === "active" && !hasSearchQuery
    ? studioLibraryRecentWork(listedProjects, projectResumeTarget)[0] ?? null
    : null;
  // 이어 갈 작품이 없는 첫 방문: 맨 위는 본문의 '바로 그리기' 블록 하나다. 머리의 새 작업 단추와 안내 문장은 겹치므로 그리지 않는다.
  const firstVisit = view === "active" && !hasSearchQuery && !recentProject && !recentOwnerWork;
  const entryActions = (
    <div className="studio-library-entry-actions" data-studio-primary-entry-actions="true">
      <Link
        href={STUDIO_START_GATEWAY_HREF}
        data-studio-library-primary-action={recentProject || recentOwnerWork ? undefined : "new"}
        className={buttonClass({
          variant: recentProject || recentOwnerWork ? "outline" : "solid",
          className: "min-h-11 min-w-0 gap-2 whitespace-normal rounded-lg px-4 font-semibold",
        })}
      >
        <Plus size={16} strokeWidth={1.7} aria-hidden="true" />
        {bi("새 작업", "New work")}
      </Link>
      {view === "active" && !recentProject && !recentOwnerWork ? (
        <Link
          href="/studio/import"
          className={buttonClass({
            variant: "outline",
            className: "min-h-11 min-w-0 whitespace-normal rounded-lg border-line bg-panel px-3.5 font-medium text-fg-2 hover:border-line-strong hover:text-fg",
          })}
        >
          {bi("파일 가져오기", "Import files")}
        </Link>
      ) : null}
    </div>
  );
  return (
    <section
      id={STUDIO_LIBRARY_SECTION_ID}
      tabIndex={-1}
      data-studio-library-toolbar="true"
      aria-label={bi("프로젝트 라이브러리 도구", "Project library tools")}
      className="studio-library-mobile-home scroll-mt-4 focus:outline-none"
    >
      <header className="studio-library-heading">
        <div className="studio-library-heading-title flex items-start gap-3">
          <span
            aria-hidden="true"
            data-spectrum-domain={view === "active" ? "draw" : view === "archived" ? "collab" : "market"}
            className="atelier-emblem-stage mt-0.5 size-11 p-1.5 sm:size-12"
          >
            <img
              src={view === "active" ? "/assets/studio/vibrant-sprites/emblem-studio.webp" : "/brand/toonstudio-premium-icons/projects.webp"}
              alt=""
              width={40}
              height={40}
              loading="eager"
              decoding="async"
              className="size-full object-contain"
            />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-[-0.025em] text-fg [word-break:keep-all] sm:text-3xl">
              {bi((STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[view]).ko, (STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[view]).en)}
            </h1>
            {!recentProject && !recentOwnerWork && !firstVisit ? <p className="mt-1.5 text-sm leading-5 text-fg-2 [word-break:keep-all]">
              {view === "active"
                ? listedProjects.length > 0
                  ? bi("작업을 이어 하거나 목록에서 원고를 찾으세요.", "Continue your work or find a manuscript below.")
                  : bi("새 작업을 시작하거나 원고 파일을 가져오세요.", "Start new work or import a manuscript file.")
                : bi((STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS[view]).ko, (STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS[view]).en)}
            </p> : null}
          </div>
        </div>
        <div className="studio-library-header-tools">
          <OpenSearchButton
            aria-label={bi("작품·도구 검색", "Search works & tools")}
            className="studio-library-global-search"
          >
            <Search size={17} strokeWidth={1.7} aria-hidden="true" />
            <span>{bi("검색", "Search")}</span>
          </OpenSearchButton>
          {firstVisit ? null : entryActions}
        </div>
      </header>

      {notice ? (
        <div role="status" aria-live="polite" tabIndex={-1} data-studio-library-notice="true" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft/20 px-3 py-2 text-sm font-semibold text-fg">
          <span>{notice.message}</span>
          <span className="flex items-center gap-3">
            {notice.action ? (
              <button type="button" onClick={notice.action} className="inline-flex min-h-12 items-center text-xs font-semibold text-accent underline underline-offset-4">
                {notice.actionLabel}
              </button>
            ) : null}
            {notice.actionHref && notice.actionLabel ? (
              <Link href={notice.actionHref} className="inline-flex min-h-12 items-center text-xs font-semibold text-accent underline underline-offset-4">
                {notice.actionLabel}
              </Link>
            ) : null}
            <button type="button" onClick={() => setNotice(null)} className="min-h-12 text-xs underline underline-offset-4">
              {bi("닫기", "Dismiss")}
            </button>
          </span>
        </div>
      ) : null}

      {library.error || profiles.error ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/35 bg-danger-soft/15 px-3 py-2 text-sm font-semibold text-danger">
          <span className="min-w-0 break-words">{library.error ?? profiles.error}</span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                library.reload();
                profiles.reload();
              }}
              className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-lg border border-danger/40 px-3 text-xs font-semibold text-danger hover:bg-danger-soft/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <RotateCcw size={14} aria-hidden="true" />
              {bi("다시 시도", "Try again")}
            </button>
            <Link
              href="/studio/import"
              className="inline-flex min-h-12 shrink-0 items-center rounded-lg border border-danger/30 px-3 text-xs font-bold text-danger hover:bg-danger-soft/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bi("파일에서 열기", "Open from file")}
            </Link>
            <Link
              href={STUDIO_START_GATEWAY_HREF}
              className="inline-flex min-h-12 shrink-0 items-center rounded-lg border border-danger/30 px-3 text-xs font-bold text-danger hover:bg-danger-soft/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {bi("새 작업 시작", "Start new work")}
            </Link>
          </div>
        </div>
      ) : null}

      {selectedProjects.length > 0 ? (
        <section className="sticky top-3 z-30 mt-3 rounded-xl border border-accent/35 bg-card p-3" aria-label={bi("선택 작업", "Selection actions")}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-semibold tabular-nums text-fg">
                {formatI18nTemplate(String(bi("{value0}개 선택", "{value0} selected")), { value0: selectedProjects.length })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {view === "active" ? (
                <>
                  <button type="button" onClick={() => archiveProjects(selectedProjects.map((project) => project.id))} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12 gap-1.5" })}>
                    <Archive size={14} aria-hidden="true" />{bi("선택 보관", "Archive selected")}
                  </button>
                  <button type="button" onClick={() => trashProjects(selectedProjects.map((project) => project.id))} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-12 gap-1.5 text-danger" })}>
                    <Trash2 size={14} aria-hidden="true" />{bi("선택 휴지통으로 이동", "Move selected to Trash")}
                  </button>
                </>
              ) : view === "archived" ? (
                <>
                  <button type="button" onClick={() => restoreProjects(selectedProjects.map((project) => project.id))} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12 gap-1.5" })}>
                    <RotateCcw size={14} aria-hidden="true" />{bi("선택 복원", "Restore selected")}
                  </button>
                  <button type="button" onClick={() => trashProjects(selectedProjects.map((project) => project.id))} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-12 gap-1.5 text-danger" })}>
                    <Trash2 size={14} aria-hidden="true" />{bi("선택 휴지통으로 이동", "Move selected to Trash")}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => restoreProjects(selectedProjects.map((project) => project.id))} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12 gap-1.5" })}>
                    <RotateCcw size={14} aria-hidden="true" />{bi("선택 복원", "Restore selected")}
                  </button>
                  <button type="button" onClick={() => setDeleteRequest({ ids: selectedProjects.map((project) => project.id), source: "selected" })} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-12 gap-1.5 text-danger" })}>
                    <Trash2 size={14} aria-hidden="true" />{bi("선택 완전 삭제", "Delete selected")}
                  </button>
                </>
              )}
              <button type="button" onClick={() => setSelectedIds(new Set())} className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-12" })}>
                {bi("선택 해제", "Clear")}
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {view !== "active" && listedProjects.length > 0 ? (
        <section className="mt-3 flex flex-wrap justify-end gap-2" aria-label={bi("전체 작업", "All-project actions")}>
          <button
            type="button"
            onClick={() => restoreProjects(listedProjects.map((project) => project.id))}
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12 gap-1.5" })}
          >
            <RotateCcw size={14} aria-hidden="true" />
            {formatI18nTemplate(
              String(view === "trash"
                ? bi("휴지통 전체 {value0}개 복원", "Restore all {value0} in Trash")
                : bi("보관함 전체 {value0}개 복원", "Restore all {value0} archived")),
              { value0: listedProjects.length },
            )}
          </button>
          {view === "trash" ? (
            <button
              type="button"
              onClick={() => setDeleteRequest({ ids: listedProjects.map((project) => project.id), source: "all" })}
              className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-12 gap-1.5 text-danger" })}
            >
              <Trash2 size={14} aria-hidden="true" />
              {formatI18nTemplate(String(bi("휴지통 전체 {value0}개 비우기", "Empty Trash ({value0})")), { value0: listedProjects.length })}
            </button>
          ) : null}
        </section>
      ) : null}
    </section>
  );
}

/**
 * 찾기·정렬·선택 줄. 작품이 모였을 때(또는 보관함·휴지통, 검색 중)만 보인다.
 * 본문이 '가장 최근 작품' 카드 바로 다음에 놓는다: 맨 위는 이어서 할 작품이고, 찾기는 나머지 목록의 도구다.
 * 검색 중에도 같은 자리에 남아 입력이 다시 그려지지 않는다(조합 입력·초점 유지).
 */
export function StudioProjectLibrarySearchRow({
  controller,
}: {
  readonly controller: StudioProjectLibraryManagementController;
}) {
  useBilingualI18nRevision();
  const {
    view, query, setQuery, sort, setSort, viewCounts, visibleProjects, allVisibleSelected, toggleVisibleSelection,
  } = controller;
  const searchInputRef = useRef<HTMLInputElement>(null);
  const viewOptionsRef = useRef<HTMLDetailsElement>(null);
  const hasSearchQuery = query.trim().length > 0;
  const listToolsVisible = view !== "active" || hasSearchQuery || viewCounts.active >= STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS;
  const showViewOptions = listToolsVisible || viewCounts.archived > 0 || viewCounts.trash > 0;
  useEffect(() => {
    const details = viewOptionsRef.current;
    if (!showViewOptions || !details) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.key !== "Escape" || !details.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    };
    details.addEventListener("keydown", onKeyDown);
    return () => details.removeEventListener("keydown", onKeyDown);
  }, [showViewOptions]);
  const viewNavigation = (
    <nav className="studio-library-view-tabs" aria-label={bi("내 작업 보기", "My work views")} data-studio-library-views="true">
      {(["active", "archived", "trash"] as const).map((candidate) => (
        <Link
          key={candidate}
          href={studioProjectLibraryManagementViewHref(candidate)}
          aria-current={candidate === view ? "page" : undefined}
          className={cn("studio-library-view-tab", candidate === view && "studio-library-view-tab-current")}
        >
          <span>{bi(STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[candidate].ko, STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[candidate].en)}</span>
          <span className="studio-library-view-count tabular-nums">{viewCounts[candidate]}</span>
        </Link>
      ))}
    </nav>
  );
  const selectionTools = (
    <div className="flex flex-wrap items-center gap-2">
      <label className="text-xs font-medium text-fg-3">
        <span className="sr-only">{bi("정렬", "Sort")}</span>
        <select
          value={sort}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => setSort(event.target.value as StudioProjectLibrarySortMode)}
          className="min-h-[44px] rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg outline-none focus:border-accent"
        >
          <option value="recent">{bi("최근 연 순", "Recently opened")}</option>
          <option value="name">{bi("이름순", "Name")}</option>
          <option value="created">{bi("최근 생성순", "Recently created")}</option>
        </select>
      </label>
      <button
        type="button"
        disabled={visibleProjects.length === 0}
        title={visibleProjects.length === 0 ? bi("선택할 작품이 없어요.", "No work available to select.") : undefined}
        data-unavailable-reason={visibleProjects.length === 0 ? bi("선택할 작품이 없어요.", "No work available to select.") : undefined}
        onClick={toggleVisibleSelection}
        className={buttonClass({ variant: "outline", size: "sm", className: "min-h-[44px] rounded-lg tabular-nums" })}
      >
        {allVisibleSelected
          ? bi("선택 해제", "Clear selection")
          : formatI18nTemplate(String(bi("전체 선택 ({value0})", "Select all ({value0})")), { value0: visibleProjects.length })}
      </button>
    </div>
  );
  const viewLabel = view !== "active"
    ? bi(STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[view].ko, STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[view].en)
    : sort === "name" ? bi("이름순", "Name") : sort === "created" ? bi("생성순", "Created") : null;
  return showViewOptions ? (
    <section data-studio-project-search-row="true" className="studio-library-search-row" aria-label={bi("프로젝트 찾기와 선택", "Find and select projects")}>
      <div className="studio-library-search-controls">
        {listToolsVisible ? (
          <div className="studio-library-search-field">
            <label className="relative block min-w-0 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" size={16} strokeWidth={1.6} aria-hidden="true" />
              <span className="sr-only">{bi("프로젝트 검색", "Search projects")}</span>
              <input
                ref={searchInputRef}
                value={query}
                data-studio-library-search-input="true"
                onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Escape" && query.length > 0) {
                    event.stopPropagation();
                    setQuery("");
                    return;
                  }
                  if (event.key === "Enter" && visibleProjects.length > 0) {
                    event.preventDefault();
                    document
                      .querySelector<HTMLElement>('[data-studio-project-card="true"] a[data-studio-card-continue="true"]')
                      ?.focus();
                  }
                }}
                placeholder={bi("내 작품 찾기", "Find my work")}
                className="min-h-11 w-full rounded-lg border border-line bg-panel pl-9 pr-3 text-sm text-fg outline-none focus:border-accent"
              />
            </label>
            {hasSearchQuery ? (
              <button
                type="button"
                aria-label={bi("검색어 지우기", "Clear search")}
                onClick={() => { setQuery(""); searchInputRef.current?.focus(); }}
                className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 shrink-0 rounded-lg" })}
              >
                {bi("지우기", "Clear")}
              </button>
            ) : null}
          </div>
        ) : null}
        <details ref={viewOptionsRef} className="studio-library-list-options">
          <summary><span>{bi("보기", "View")}</span>{viewLabel ? <span className="studio-library-current-view">{viewLabel}</span> : null}</summary>
          <div className="studio-library-view-options">
            {viewNavigation}
            {listToolsVisible ? selectionTools : null}
          </div>
        </details>
      </div>
      {hasSearchQuery ? (
        <p role="status" aria-live="polite" className="studio-library-search-result-count">
          {formatI18nTemplate(String(bi("{value0}개의 검색 결과", "{value0} matching works")), { value0: visibleProjects.length })}
        </p>
      ) : null}
    </section>
  ) : null;
}
