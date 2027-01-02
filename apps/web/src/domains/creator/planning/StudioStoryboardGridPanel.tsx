/**
 * Studio Storyboard Control Room — 전체 페이지를 시퀀스, 검토 상태, 제작 준비도 관점에서 보는 작업 공간.
 *
 * 기존 경량 SVG 썸네일과 공유 DnD 인스턴스를 그대로 사용한다. 검색/필터가 켜진 동안에는
 * 숨겨진 페이지를 건너뛴 재배열이 예측하기 어려우므로 DnD를 잠그고, 원본 순서를 보존한다.
 */
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  ChevronDown,
  Copy,
  Download,
  LayoutGrid,
  LayoutTemplate,
  ListChecks,
  Lock,
  MessageCircle,
  PersonStanding,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";

import { storyboardTeamReviewInUse } from "../page/studio-storyboard-team-review";
import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";
import { requestStudioCreationMode, type StudioCreationMode } from "../workspace/creation-mode";
import { confirmStudioDestructiveAction } from "../workspace/destructive-action-preview";
import { useStudioDialogFocus } from "../workspace/useStudioDialogFocus";
import { studioDeletePageRequest } from "../workspace/destructive-command-catalog";
import { hasCustomPageName, pageDisplayName } from "../studio-page-meta";
import {
  PAGE_REVIEW_STATUSES,
} from "../studio-page-review";
import { StudioPanelChip } from "../studio-panel-ui";
import { StudioCutPoseRecommendationPanel } from "../workspace/StudioCutPoseRecommendationPanel";
import { cutPoseName } from "../studio-cut-pose";
import { StudioPageThumbnail, type StudioPageDnd } from "../StudioPageThumbnails";
import { StudioStoryboardPacingCoachBar } from "../ai/StudioStoryboardPacingCoachBar";
import { CameraAngleDiagramSvg, ShotTypeFrameSvg, StudioShotAngleGuideModal } from "../components/StudioShotAngleVisualGuide";
import { MetricButton, PriorityBadge, ReviewBadge } from "../page/StudioStoryboardControlRoomWidgets";
import {
  CELL_SIZE_PRESETS, FILTER_LABELS, PRIORITY_ORDER, downloadStoryboardReviewCsv, type StoryboardGridPage,
} from "../page/studio-storyboard-control-room-constants";
import { shotTagPlainSummary } from "../canvas/panel-shot-tags";
import { StudioPanelShotTagFields } from "../canvas/StudioPanelShotTagFields";
import {
  STORYBOARD_CONTROL_FILTERS, STORYBOARD_READINESS_ISSUE_LABELS,
  buildStoryboardControlRoom, type StoryboardControlFilter, type StoryboardControlRoomRow,
} from "./storyboard-control-room";

import type { ShotTagPatch } from "../canvas/panel-shot-tags";
import type { PoseCatalogEntry } from "../scene-3d/studio-pose-suggestion";

import { cn } from "@/shared/lib/utils";

export type { StoryboardGridPage };
type CellSize = keyof typeof CELL_SIZE_PRESETS;
type StoryboardViewMode = "sequence" | "review" | "priority";

export interface StudioStoryboardGridPanelProps {
  open: boolean;
  onClose: () => void;
  pages: StoryboardGridPage[];
  currentPageId: string;
  dnd: StudioPageDnd;
  onSelectPage: (pageId: string) => void;
  onAddPage: () => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  canDelete: boolean;
  onShotTagChange?: (pageId: string, patch: ShotTagPatch) => void;
  /** 컷 단위 포즈 추천 카탈로그. onCutPoseChange 와 함께 있을 때만 포즈 진입점이 나타난다. */
  poseCatalog?: readonly PoseCatalogEntry[];
  /** 포즈 적용/되돌리기 콜백. presetId 가 null 이면 그 컷의 포즈를 지운다. */
  onCutPoseChange?: (pageId: string, presetId: string | null) => void;
}

export function StudioStoryboardGridPanel({
  open,
  onClose,
  pages,
  currentPageId,
  dnd,
  onSelectPage,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  canDelete,
  onShotTagChange,
  poseCatalog,
  onCutPoseChange,
}: StudioStoryboardGridPanelProps): ReactElement | null {
  const [cellSize, setCellSize] = useState<CellSize>("m");
  const [viewMode, setViewMode] = useState<StoryboardViewMode>("sequence");
  const [query, setQuery] = useState("");
  const [reviewFilter, setReviewFilter] = useState<StoryboardControlFilter>("all");
  const [teamMetricsOpen, setTeamMetricsOpen] = useState(false);
  const [poseOpen, setPoseOpen] = useState(false);
  const [shotGuideOpen, setShotGuideOpen] = useState(false);
  const poseEntryEnabled = poseCatalog !== undefined && onCutPoseChange !== undefined;
  const currentPageIndex = pages.findIndex((page) => page.id === currentPageId);
  const currentPosePage = currentPageIndex >= 0 ? pages[currentPageIndex] : undefined;
  const searchRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const focusAfterMove = useRef<HTMLButtonElement | null>(null);
  const [moveAnnouncement, setMoveAnnouncement] = useState("");

  useLayoutEffect(() => {
    if (focusAfterMove.current?.isConnected) focusAfterMove.current.focus();
    focusAfterMove.current = null;
  }, [pages]);

  const controlRoom = useMemo(
    () => buildStoryboardControlRoom(pages, query, reviewFilter),
    [pages, query, reviewFilter],
  );
  const { summary, visibleRows } = controlRoom;
  // 팀 검토를 쓰지 않은 1인 작업은 제작 지표를 한 줄 요약으로 접고 담당·차단 배지를 숨긴다.
  const teamReview = storyboardTeamReviewInUse(controlRoom.rows);
  const showTeamMetrics = teamReview || teamMetricsOpen;
  const reorderEnabled = viewMode === "sequence" && !controlRoom.filterActive;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTyping =
        target?.tagName === "INPUT"
        || target?.tagName === "TEXTAREA"
        || target?.tagName === "SELECT"
        || target?.isContentEditable === true;

      if (
        !isTyping
        && (event.key === "/" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f"))
      ) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }

    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useStudioDialogFocus({
    open,
    dialogRef,
    onDismiss: () => {
      if (dnd.dragIndex !== null) return;
      if (query) { setQuery(""); return; }
      if (reviewFilter !== "all") { setReviewFilter("all"); return; }
      onClose();
    },
  });

  if (!open) return null;

  const setOperationalFilter = (filter: StoryboardControlFilter) => {
    setReviewFilter((current) => (current === filter ? "all" : filter));
  };

  const focusPriorityQueue = (filter: StoryboardControlFilter = "all") => {
    setViewMode("priority");
    setReviewFilter(filter);
  };

  // 컨트롤 룸을 닫고 편집기의 해당 만들기 메뉴(템플릿의 컷 배치 · 말풍선)를 연다.
  const openEditorMode = (mode: StudioCreationMode) => {
    onClose();
    requestStudioCreationMode(mode);
  };

  const renderEmptyState = () => (
    <div className="grid min-h-60 place-items-center rounded-2xl border border-dashed border-line bg-card/30 p-8 text-center">
      <div>
        <Search className="mx-auto mb-3 text-fg-3" size={28} aria-hidden />
        <p className="text-sm font-semibold text-fg">{frozenStatus5Text("studio.frozenStatus5.storyboardGrid.pagesEmpty", "조건에 맞는 페이지가 없어요.")}</p>
        <button
          type="button"
          onClick={() => {
            setQuery("");
            setReviewFilter("all");
          }}
          className="mt-3 min-h-11 rounded-lg border border-line px-3 text-xs font-semibold text-fg-2 hover:bg-raised"
        >
          필터 초기화
        </button>
      </div>
    </div>
  );

  const renderSequenceGrid = () => {
    if (visibleRows.length === 0) return renderEmptyState();

    return (
      <div className={cn("grid gap-3", CELL_SIZE_PRESETS[cellSize])}>
        {visibleRows.map((row) => {
          const { page, originalIndex: index, label, review, metadataComplete } = row;
          const isActive = page.id === currentPageId;
          const dropIndicator = reorderEnabled ? dnd.indicatorFor(index) : null;
          const displayName = pageDisplayName(page, index);
          const dragProps = reorderEnabled ? dnd.itemProps(index) : {};
          return (
            <div
              key={page.id}
              {...dragProps}
              title={reorderEnabled ? "드래그하여 순서 변경" : undefined}
              className={cn(
                "group relative flex flex-col gap-1 rounded-xl border p-1.5 transition-colors",
                isActive ? "border-accent bg-accent-soft/40 shadow-[inset_2px_0_0_var(--color-accent)]" : "border-line bg-card hover:bg-raised/50",
                reorderEnabled && dnd.dragIndex === index && "opacity-50",
              )}
            >
              {dropIndicator ? (
                <span
                  aria-hidden
                  className={cn(
                    "pointer-events-none absolute inset-x-1 z-30 h-[3px] rounded-full bg-accent",
                    dropIndicator === "before" ? "top-0" : "bottom-0",
                  )}
                />
              ) : null}

              <button
                type="button"
                onClick={() => onSelectPage(page.id)}
                aria-label={`${displayName} 선택`}
                aria-pressed={isActive}
                className="absolute inset-0 z-10 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />

              {teamReview ? (
                <div className="pointer-events-none absolute left-2 top-2 z-20 max-w-[calc(100%-3rem)]">
                  <ReviewBadge status={review.status} locked={review.locked} />
                </div>
              ) : null}

              <StudioPageThumbnail page={page} className="aspect-[2/3] h-auto w-full" />

              <span
                className="truncate text-xs font-semibold text-fg-2"
                title={page.note ? `${displayName}\n${page.note}` : displayName}
              >
                {hasCustomPageName(page) ? `${index + 1}. ${displayName}` : displayName}
                {page.note ? " · 메모" : ""}
              </span>

              {teamReview ? (
                <>
                  <div className="flex min-w-0 items-center justify-between gap-1 text-xs text-fg-3">
                    <span className="truncate" title={review.assignee || "담당자 미지정"}>
                      {review.assignee ? `담당 ${review.assignee}` : "담당자 미지정"}
                    </span>
                    {!metadataComplete ? (
                      <span className="shrink-0 rounded-full border border-warn/35 bg-warn/12 px-1.5 py-0.5 font-semibold text-warn">
                        샷 정보 필요
                      </span>
                    ) : null}
                  </div>

                  <div className="flex min-w-0 items-center justify-between gap-1">
                    <PriorityBadge priority={row.priority} issues={row.issues} />
                    <span className="text-xs font-semibold tabular-nums text-fg-3">준비도 {row.readinessScore}%</span>
                  </div>
                </>
              ) : null}

              {onShotTagChange ? (
                <StudioPanelShotTagFields
                  shotType={page.shotType}
                  cameraAngle={page.cameraAngle}
                  onShotTypeChange={(value) => onShotTagChange(page.id, { shotType: value })}
                  onCameraAngleChange={(value) => onShotTagChange(page.id, { cameraAngle: value })}
                  size="compact"
                  layout={cellSize === "l" ? "row" : "stacked"} className="relative z-20"
                />
              ) : null}

              {poseEntryEnabled ? (
                <div className="relative z-20 flex min-w-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPage(page.id);
                      setPoseOpen(true);
                    }}
                    aria-label={`${displayName} 포즈 추천`}
                    title="이 컷의 장면에 맞는 포즈를 추천받아 바로 적용해요"
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-md border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:border-accent/50 hover:text-accent"
                  >
                    <PersonStanding size={12} aria-hidden /> 포즈 추천
                  </button>
                  {page.posePresetId ? (
                    <span className="truncate text-xs font-semibold text-accent" title={cutPoseName(page, poseCatalog) ?? page.posePresetId}>
                      {cutPoseName(page, poseCatalog) ?? page.posePresetId}
                    </span>
                  ) : null}
                </div>
              ) : null}

              {reorderEnabled && dnd.moveAdjacent && pages.length > 1 ? (
                <div className="relative z-20 flex items-center justify-center gap-1">
                  {([-1, 1] as const).map((offset) => {
                    const target = index + offset;
                    const unavailable = dnd.dragIndex !== null || target < 0 || target >= pages.length;
                    const direction = offset === -1 ? "앞으로 이동" : "뒤로 이동";
                    const Icon = offset === -1 ? ArrowLeft : ArrowRight;
                    return (
                      <button
                        key={offset}
                        type="button"
                        aria-label={`${displayName} ${direction}`}
                        aria-disabled={unavailable}
                        title={direction}
                        className="grid size-11 place-items-center rounded-md border border-line bg-panel text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
                        onClick={(event) => {
                          if (unavailable) return;
                          focusAfterMove.current = event.currentTarget;
                          if (dnd.moveAdjacent?.(index, offset)) {
                            setMoveAnnouncement(`${displayName}: ${target + 1}번째로 이동했어요.`);
                          } else {
                            focusAfterMove.current = null;
                          }
                        }}
                      >
                        <Icon size={16} aria-hidden />
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 pointer-coarse:gap-1.5 absolute right-1 top-1 z-20 flex flex-col items-center gap-0.5 pointer-events-none opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onDuplicatePage(page.id);
                  }}
                  className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel/90 p-1 text-fg hover:bg-raised"
                  title="페이지 복제"
                  aria-label={`${label} 복제`}
                >
                  <Copy size={12} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    if (!canDelete) return;
                    void (async () => {
                      if (
                        !(await confirmStudioDestructiveAction(
                          studioDeletePageRequest({
                            pageNumber: index + 1,
                            elementCount: page.elements.length,
                          }),
                        ))
                      ) return;
                      onDeletePage(page.id);
                    })();
                  }}
                  disabled={!canDelete}
                  aria-describedby={!canDelete ? "storyboard-last-page-note" : undefined}
                  data-unavailable-reason={!canDelete ? "마지막 남은 페이지는 삭제할 수 없어요." : undefined}
                  title={canDelete ? "페이지 삭제" : "마지막 남은 페이지는 삭제할 수 없어요."}
                  aria-label={`${label} 삭제`}
                  className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel/90 p-1 text-fg hover:bg-bad/80 hover:text-on-accent disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Trash2 size={12} aria-hidden />
                </button>
              </div>
            </div>
          );
        })}
        {reorderEnabled ? (
          <button
            type="button"
            onClick={onAddPage}
            data-studio-storyboard-add-page="true"
            aria-label="새 페이지 추가"
            className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-card/40 p-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:bg-accent-soft/30 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <span className="grid size-10 place-items-center rounded-full bg-accent-soft text-accent" aria-hidden>
              <Plus size={18} />
            </span>
            새 페이지
          </button>
        ) : null}
      </div>
    );
  };

  const renderQueueCard = (row: StoryboardControlRoomRow<StoryboardGridPage>) => {
    const { page, originalIndex, label, review, metadataComplete } = row;
    const issueLabel = row.issues.map((issue) => STORYBOARD_READINESS_ISSUE_LABELS[issue]).join(" · ");
    return (
      <button
        key={page.id}
        type="button"
        onClick={() => onSelectPage(page.id)}
        aria-current={page.id === currentPageId ? "page" : undefined}
        className={cn(
          "rounded-xl border p-2 text-left transition-colors hover:border-accent/60 hover:bg-raised/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          page.id === currentPageId ? "border-accent bg-accent-soft/40" : "border-line bg-panel/70",
        )}
      >
        <div className="flex gap-2">
          <StudioPageThumbnail page={page} className="h-20 w-[3.35rem] shrink-0 rounded-md" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-fg">{originalIndex + 1}. {label}</p>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-fg-3">
              {page.shotType ? (
                <ShotTypeFrameSvg shotId={page.shotType} className="h-4 w-[22px] shrink-0" />
              ) : null}
              {page.cameraAngle ? (
                <CameraAngleDiagramSvg angleId={page.cameraAngle} className="h-4 w-[22px] shrink-0" />
              ) : null}
              <span className="min-w-0 truncate">
                {shotTagPlainSummary(page) ?? "구도·각도 미지정"}
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fg-2">
              {issueLabel || review.note || page.note || "진단 이슈 없음"}
            </p>
          </div>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs tabular-nums text-fg-3">
          <span className="truncate">{review.assignee ? `담당 ${review.assignee}` : "담당자 미지정"}</span>
          <span className="inline-flex shrink-0 items-center gap-1">
            {review.locked ? <Lock size={10} aria-label="잠금" /> : null}
            {!metadataComplete ? "샷 정보 필요" : `준비도 ${row.readinessScore}%`}
          </span>
        </div>
      </button>
    );
  };

  const renderReviewBoard = () => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="검토 상태별 페이지 보드">
      {PAGE_REVIEW_STATUSES.map((status) => {
        const rows = visibleRows.filter((row) => row.review.status === status);
        return (
          <section key={status} className="min-w-0 rounded-2xl border border-line bg-card/40 p-2.5">
            <header className="mb-2 flex items-center justify-between gap-2">
              <ReviewBadge status={status} locked={false} />
              <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">{rows.length}</span>
            </header>
            <div className="flex max-h-[calc(100dvh-18rem)] flex-col gap-2 overflow-y-auto pr-0.5">
              {rows.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-2 py-6 text-center text-xs text-fg-3">
                  해당 페이지 없음
                </p>
              ) : rows.map(renderQueueCard)}
            </div>
          </section>
        );
      })}
    </div>
  );

  const renderPriorityBoard = () => (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="제작 준비도 우선순위 보드">
      {PRIORITY_ORDER.map((priority) => {
        const rows = visibleRows.filter((row) => row.priority === priority);
        return (
          <section key={priority} className="min-w-0 rounded-2xl border border-line bg-card/40 p-2.5">
            <header className="mb-2 flex items-center justify-between gap-2">
              <PriorityBadge priority={priority} issues={[]} />
              <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">{rows.length}</span>
            </header>
            <div className="flex max-h-[calc(100dvh-18rem)] flex-col gap-2 overflow-y-auto pr-0.5">
              {rows.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-2 py-6 text-center text-xs text-fg-3">
                  해당 페이지 없음
                </p>
              ) : rows.map(renderQueueCard)}
            </div>
          </section>
        );
      })}
    </div>
  );

  const modal = (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="스토리보드 컨트롤 룸"
      className="fixed inset-0 z-[80] bg-canvas/85 p-2 text-fg sm:p-4"
    >
      <div className="mx-auto flex h-full w-full max-w-[100rem] flex-col overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl">
        <div data-studio-storyboard-header="true" className="flex shrink-0 flex-col gap-2.5 border-b border-line px-4 py-3">
          <div data-studio-storyboard-title-row="true" className="flex min-w-0 items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <LayoutGrid size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h2 className="text-sm font-bold text-fg [word-break:keep-all]">스토리보드 컨트롤 룸</h2>
                  <span className="text-xs tabular-nums text-fg-3">총 {summary.total}페이지</span>
                </div>
                <p className="text-xs text-fg-3 [word-break:keep-all]">
                  {teamReview
                    ? "시퀀스, 샷 메타, 검토 상태, 제작 준비도를 한 화면에서 점검해요."
                    : "페이지 순서를 한 화면에서 보고 정리해요. 카드를 누르면 그 페이지로 이동해요."}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="닫기"
              title="닫기 (Esc)"
              onClick={onClose}
              className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-3 transition-colors hover:bg-accent-soft hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <X size={15} aria-hidden />
            </button>
          </div>

          <div data-studio-storyboard-toolbar="true" className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center justify-start gap-2">
              <div className="flex items-center gap-1 rounded-md border border-line bg-card/50 p-0.5">
                <StudioPanelChip className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-2.5" active={viewMode === "sequence"} onClick={() => setViewMode("sequence")} title="원본 순서와 샷 정보를 보는 시퀀스 뷰">
                  <LayoutGrid size={12} aria-hidden /> 시퀀스
                </StudioPanelChip>
                <StudioPanelChip className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-2.5" active={viewMode === "review"} onClick={() => setViewMode("review")} title="검토 상태별 작업 큐">
                  <ListChecks size={12} aria-hidden /> 검토 큐
                </StudioPanelChip>
                <StudioPanelChip className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-2.5" active={viewMode === "priority"} onClick={() => setViewMode("priority")} title="제작을 막는 문제부터 보는 준비도 큐">
                  <ListChecks size={12} aria-hidden /> 준비도 큐
                </StudioPanelChip>
              </div>

              {viewMode === "sequence" ? (
                <div className="flex items-center gap-1 rounded-md border border-line bg-card/50 p-0.5">
                  {(["s", "m", "l"] as const).map((size) => (
                    <StudioPanelChip key={size} className="inline-flex min-h-11 min-w-11 items-center justify-center" active={cellSize === size} onClick={() => setCellSize(size)} title={size === "s" ? "작게" : size === "m" ? "보통" : "크게"}>
                      {size === "s" ? "소" : size === "m" ? "중" : "대"}
                    </StudioPanelChip>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-start gap-2">
              <div className="flex items-center gap-1" role="group" aria-label="현재 페이지 만들기">
                <button
                  type="button"
                  data-studio-storyboard-editor-mode="assets"
                  onClick={() => openEditorMode("assets")}
                  title="컨트롤 룸을 닫고 템플릿의 컷 배치대로 현재 페이지를 나눠요"
                  className="flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <LayoutTemplate size={13} aria-hidden /> 컷 나누기
                </button>
                <button
                  type="button"
                  data-studio-storyboard-editor-mode="story"
                  onClick={() => openEditorMode("story")}
                  title="컨트롤 룸을 닫고 현재 페이지에 말풍선과 대사를 넣어요"
                  className="flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <MessageCircle size={13} aria-hidden /> 말풍선 추가
                </button>
              </div>

              {poseEntryEnabled ? (
                <StudioPanelChip className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-2.5" active={poseOpen} onClick={() => setPoseOpen((current) => !current)} title="선택한 컷의 장면에 맞는 포즈를 추천받아 그 컷에 바로 적용해요">
                  <PersonStanding size={12} aria-hidden /> 포즈 추천
                </StudioPanelChip>
              ) : null}

              <StudioPanelChip
                className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap px-2.5"
                active={shotGuideOpen}
                onClick={() => setShotGuideOpen(true)}
                title="인물 크기(샷) 11종과 카메라 각도 7종을 그림으로 보고 현재 컷에 바로 적용해요"
              >
                <BookOpen size={12} aria-hidden /> 구도·앵글 시각 가이드
              </StudioPanelChip>

              <button
                type="button"
                onClick={onAddPage}
                className="flex min-h-11 min-w-11 items-center gap-1 whitespace-nowrap rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent pointer-coarse:px-3"
              >
                <Plus size={12} aria-hidden /> 추가
              </button>
            </div>
          </div>
        </div>

        <div className="shrink-0 border-b border-line bg-card/30 px-4 py-3">
          {!showTeamMetrics ? (
            <div
              data-studio-storyboard-solo-summary="true"
              className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-2"
            >
              <p>
                <strong className="font-bold text-fg">진행 요약</strong>
                {` · ${summary.total}페이지 · 준비도 ${summary.readinessPercent}% · 샷 정보 미입력 ${summary.missingMetadata}`}
              </p>
              <button
                type="button"
                onClick={() => setTeamMetricsOpen(true)}
                aria-expanded={false}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-accent hover:bg-accent-soft/40"
              >
                제작 지표 모두 보기 <ChevronDown size={13} aria-hidden />
              </button>
            </div>
          ) : null}
          <div className={cn("flex gap-2 overflow-x-auto pb-2", !showTeamMetrics && "hidden")}>
            <MetricButton
              label="제작 준비도"
              value={`${summary.readinessPercent}%`}
              active={viewMode === "priority" && reviewFilter === "all"}
              onClick={() => focusPriorityQueue("all")}
              title="승인, 잠금, 샷 정보, 빈 페이지, 연속 구도 진단을 합쳐 낸 준비도"
            />
            <MetricButton label="즉시 확인" value={summary.attention} active={reviewFilter === "attention"} onClick={() => focusPriorityQueue("attention")} title="차단 또는 확인이 필요한 페이지만 보기" />
            <MetricButton label="연속 구도" value={summary.continuityRisks} active={reviewFilter === "continuity-risk"} onClick={() => focusPriorityQueue("continuity-risk")} title="동일한 샷 유형과 카메라 앵글이 3페이지 이상 이어지는 구간" />
            <MetricButton label="승인 진행률" value={`${summary.approvedPercent}%`} active={reviewFilter === "approved"} onClick={() => setOperationalFilter("approved")} title="승인 페이지만 보기" />
            <MetricButton label="검토 요청" value={summary.statusCounts["needs-review"]} active={reviewFilter === "needs-review"} onClick={() => setOperationalFilter("needs-review")} />
            <MetricButton label="수정 요청" value={summary.statusCounts["changes-requested"]} active={reviewFilter === "changes-requested"} onClick={() => setOperationalFilter("changes-requested")} />
            <MetricButton label="샷 정보 누락" value={summary.missingMetadata} active={reviewFilter === "missing-metadata"} onClick={() => setOperationalFilter("missing-metadata")} />
            <MetricButton label="잠금" value={summary.locked} active={reviewFilter === "locked"} onClick={() => setOperationalFilter("locked")} />
            <MetricButton label="담당 미지정" value={summary.total - summary.assigned} active={reviewFilter === "unassigned"} onClick={() => setOperationalFilter("unassigned")} title="담당자가 없는 페이지만 보기" />
            {!teamReview ? (
              <button
                type="button"
                onClick={() => setTeamMetricsOpen(false)}
                aria-expanded
                className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
              >
                간단히 보기
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-[14rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" size={14} aria-hidden />
              <input
                ref={searchRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="페이지·메모·샷·담당자·진단 검색  /"
                aria-label="스토리보드 검색"
                className="min-h-11 w-full rounded-lg border border-line bg-panel pl-9 pr-9 text-xs text-fg outline-none placeholder:text-fg-3 focus:border-accent"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="검색어 지우기"
                  className="absolute right-0 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-md text-fg-3 hover:bg-raised hover:text-fg"
                >
                  <X size={13} aria-hidden />
                </button>
              ) : null}
            </label>

            <label
              data-studio-storyboard-status-filter="true"
              className="relative flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-panel pl-2.5 pr-0 text-xs text-fg-2 transition-colors hover:border-accent/50 focus-within:border-accent"
            >
              <span className="shrink-0 font-semibold text-fg-3">상태</span>
              <select
                value={reviewFilter}
                onChange={(event) => setReviewFilter(event.target.value as StoryboardControlFilter)}
                aria-label="스토리보드 상태 필터"
                data-select-native="true"
                className="-my-px min-h-11 cursor-pointer appearance-none rounded-r-lg border-0! bg-transparent! pl-0.5 pr-7 text-xs font-semibold text-fg outline-none [&>option]:bg-panel [&>option]:text-fg"
              >
                {STORYBOARD_CONTROL_FILTERS.map((filter) => (
                  <option key={filter} value={filter}>{FILTER_LABELS[filter]}</option>
                ))}
              </select>
              <ChevronDown size={13} aria-hidden className="pointer-events-none absolute right-2.5 text-fg-3" />
            </label>

            <span className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3 text-xs text-fg-3" role="status" aria-live="polite">
              {summary.visible}/{summary.total} 표시
            </span>

            <button
              type="button" disabled={visibleRows.length === 0}
              aria-describedby={visibleRows.length === 0 ? "storyboard-csv-empty-note" : undefined}
              data-unavailable-reason={visibleRows.length === 0 ? "조건에 맞는 페이지가 없어서 CSV를 내보낼 수 없어요." : undefined}
              onClick={() => downloadStoryboardReviewCsv(visibleRows)}
              title={visibleRows.length === 0 ? "조건에 맞는 페이지가 없어서 CSV를 내보낼 수 없어요." : `지금 검색과 필터 결과 ${visibleRows.length}개, 준비도 진단을 CSV로 내보내요.`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/50 hover:bg-raised disabled:cursor-not-allowed disabled:opacity-40"
            ><Download size={13} aria-hidden /> 검토표 CSV</button>
            {visibleRows.length === 0 ? (
              <span id="storyboard-csv-empty-note" className="text-xs text-fg-3">조건에 맞는 페이지가 없어서 CSV를 내보낼 수 없어요.</span>
            ) : null}
            {!canDelete ? (
              <span id="storyboard-last-page-note" className="sr-only">마지막 남은 페이지는 삭제할 수 없어요.</span>
            ) : null}
          </div>
        </div>

        <div className={cn("min-h-0 flex-1 overflow-auto px-4 py-3", viewMode !== "sequence" && "bg-card/20")}>
          {poseOpen && poseEntryEnabled && currentPosePage ? (
            <div className="mb-3">
              <StudioCutPoseRecommendationPanel
                key={currentPosePage.id}
                page={currentPosePage}
                pageLabel={pageDisplayName(currentPosePage, currentPageIndex)}
                catalog={poseCatalog}
                onCutPoseChange={onCutPoseChange}
              />
            </div>
          ) : null}
          {viewMode === "sequence" ? (
            <div className="mb-3">
              <StudioStoryboardPacingCoachBar
                pages={pages}
                continuityRisks={summary.continuityRisks}
                onShotTagChange={onShotTagChange}
                onFocusContinuityFilter={() => focusPriorityQueue("continuity-risk")}
              />
            </div>
          ) : null}
          {viewMode === "sequence"
            ? renderSequenceGrid()
            : viewMode === "review"
              ? renderReviewBoard()
              : renderPriorityBoard()}
        </div>

        <span className="sr-only" role="status" aria-atomic="true">{moveAnnouncement}</span>
        <p className="shrink-0 border-t border-line px-4 py-2 text-xs text-fg-3" role="status">
          {viewMode === "priority"
            ? "준비도 큐는 빈 페이지와 수정 요청을 ‘차단’으로, 검토 요청과 메타 누락, 같은 구도가 이어지는 페이지를 ‘확인 필요’로 나눠요."
            : viewMode === "review"
              ? "검토 큐는 원본 페이지 순서를 그대로 둔 채 상태별로 묶어요. 카드를 클릭하면 해당 페이지로 이동해요."
              : reorderEnabled
                ? "카드를 드래그하거나 이동 버튼을 눌러 순서를 바꿔요. / 또는 Ctrl/⌘+F로 검색할 수 있어요."
                : "검색이나 필터 중에는 숨겨진 페이지를 건너뛰어 잘못 놓이지 않게 재배열이 잠겨요."}
        </p>
      </div>
    </div>
  );

  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      {modal}
      <StudioShotAngleGuideModal
        open={shotGuideOpen}
        onClose={() => setShotGuideOpen(false)}
        currentShotType={currentPosePage?.shotType}
        currentCameraAngle={currentPosePage?.cameraAngle}
        onApplyShotTag={
          onShotTagChange && currentPageId
            ? (patch) => onShotTagChange(currentPageId, patch)
            : undefined
        }
      />
    </>,
    document.body,
  );
}
