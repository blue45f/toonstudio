import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { r5CreatorStatusText } from "./r5-cat1-status-i18n";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Columns2,
  FileText,
  GitCompareArrows,
  Layers3,
  LoaderCircle,
  MapPin,
  PanelsTopLeft,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { LoadingState } from "@/shared/components/LoadingState";
import { formatI18nTemplate, getActiveI18nLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  CHECKPOINT_PREVIEW_H,
  CHECKPOINT_PREVIEW_W,
  type CheckpointVisualComparePair,
  type CheckpointVisualPreview,
} from "./checkpoint/checkpoint-visual-compare";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import {
  studioRevisionCurrentLocation,
  type StudioRevisionCompareLocation,
} from "./workspace/revision-compare-location";
import {
  STUDIO_REVISION_CHANGE_KINDS,
  type StudioRevisionChange,
  type StudioRevisionChangeKind,
  type StudioRevisionDiff,
} from "./workspace/revision-diff";

import { StudioTextDiffView } from "./workspace/StudioTextDiffView";

import type { StudioServerRevisionComparison } from "./workspace/server-revision-comparison";

/**
 * One dialogue/script text pair resolved from the two snapshots by the caller. The semantic
 * diff never carries text, so hosts that can resolve an element's before/after text pass it
 * here and the compare surface renders a line/character highlighted diff for it.
 */
export interface StudioRevisionTextDiffEntry {
  id: string;
  label: string;
  beforeText: string;
  afterText: string;
}

export interface StudioRevisionCompareViewProps {
  targetRevision: number;
  baseRevision: number;
  comparison: StudioServerRevisionComparison | null;
  loading: boolean;
  error: string | null;
  restoring: boolean;
  confirmingRestore: boolean;
  compareMode?: "server" | "checkpoint";
  headerSubtitle?: string;
  backButtonLabel?: string;
  restoreButtonLabel?: string;
  restoreFooterNote?: string;
  allowRestoreWithoutDiff?: boolean;
  visualCompare?: CheckpointVisualComparePair;
  pageLabels?: Readonly<Record<string, string>>;
  textDiffEntries?: readonly StudioRevisionTextDiffEntry[];
  canNavigateChange?: (change: StudioRevisionChange) => boolean;
  onBack: () => void;
  onRetry: () => void;
  onRequestRestore: () => void;
  onCancelRestore: () => void;
  onConfirmRestore: () => void;
  onNavigateChange?: (location: StudioRevisionCompareLocation) => void;
}

const CHANGE_KIND_LABELS: Readonly<Record<StudioRevisionChangeKind, string>> = {
  "document-metadata-changed": "작품 정보 변경",
  "document-content-changed": "기획·제작 문서 변경",
  "document-review-changed": "검수·댓글 변경",
  "publication-metadata-changed": "게시 설정 변경",
  "document-extension-changed": "문서 설정 변경",
  "page-added": "복원 후 페이지 추가",
  "page-removed": "복원 후 페이지 삭제",
  "page-order-changed": "페이지 순서 변경",
  "page-resized": "페이지 크기 변경",
  "page-style-changed": "페이지 배경·스타일 변경",
  "page-groups-changed": "페이지 그룹 변경",
  "page-animation-changed": "페이지 애니메이션 변경",
  "page-metadata-changed": "페이지 메모·연출 변경",
  "page-properties-changed": "페이지 속성 변경",
  "element-added": "복원 후 요소 추가",
  "element-removed": "복원 후 요소 삭제",
  "element-reparented": "요소 페이지 이동",
  "element-order-changed": "레이어 순서 변경",
  "element-type-changed": "요소 종류 변경",
  "element-moved": "요소 위치 변경",
  "element-resized": "요소 크기 변경",
  "element-rotated": "요소 회전 변경",
  "element-geometry-changed": "선·도형 변경",
  "element-text-changed": "텍스트·대사 변경",
  "element-source-changed": "이미지·3D 소스 변경",
  "element-group-changed": "요소 그룹 변경",
  "element-style-changed": "요소 스타일 변경",
  "element-metadata-changed": "레이어 설정 변경",
};

const FIELD_LABELS: Readonly<Record<string, string>> = {
  aiProvenance: "AI 이력",
  animTimeline: "타임라인",
  bg: "배경색",
  bgGrad: "배경 그라데이션",
  canvasHeight: "캔버스 높이",
  canvasWidth: "캔버스 너비",
  comments: "댓글",
  description: "설명",
  groupId: "그룹",
  height: "높이",
  master: "마스터",
  name: "이름",
  note: "메모",
  opacity: "불투명도",
  panelGutter: "컷 간격",
  points: "선 좌표",
  printFrames: "재단선",
  publishPack: "게시 패키지",
  releaseSchedule: "연재 일정",
  rotation: "회전",
  src: "소스",
  tagsText: "태그",
  text: "텍스트",
  title: "제목",
  type: "종류",
  webtoonTheme: "테마",
  width: "너비",
  writerRoom: "작가실",
  x: "가로 위치",
  y: "세로 위치",
};

const DOCUMENT_KINDS = new Set<StudioRevisionChangeKind>(STUDIO_REVISION_CHANGE_KINDS.slice(0, 5));
const PAGE_KINDS = new Set<StudioRevisionChangeKind>(STUDIO_REVISION_CHANGE_KINDS.slice(5, 14));

function scopeTotals(diff: StudioRevisionDiff): { document: number; page: number; element: number } {
  let document = 0;
  let page = 0;
  let element = 0;
  for (const kind of STUDIO_REVISION_CHANGE_KINDS) {
    const count = diff.summary[kind];
    if (DOCUMENT_KINDS.has(kind)) document += count;
    else if (PAGE_KINDS.has(kind)) page += count;
    else element += count;
  }
  return { document, page, element };
}

function compactId(value: string): string {
  return value.length > 18 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value;
}

function displayRevisionElementType(value: string | undefined): string {
  return value && value !== "unknown" ? value : "요소";
}

function changeContext(
  change: StudioRevisionChange,
  pageLabels: Readonly<Record<string, string>>
): string {
  const parts: string[] = [];
  const pageId = change.pageId ?? change.previousPageId;
  if (pageId) parts.push(pageLabels[pageId] || `페이지 ${compactId(pageId)}`);
  if (change.elementId) {
    parts.push(`${displayRevisionElementType(change.elementType)} ${compactId(change.elementId)}`);
  }
  const fields = change.fields ?? (change.field ? [change.field] : []);
  if (fields.length > 0) {
    const labels = fields.slice(0, 3).map((field) => {
      if (field === "type" && change.kind === "element-type-changed" && change.previousElementType) {
        const label = FIELD_LABELS[field] ?? field;
        return `${label} ${displayRevisionElementType(change.previousElementType)} → ${displayRevisionElementType(change.elementType)}`;
      }
      const label = FIELD_LABELS[field] ?? field;
      const before = change.before?.[field];
      const after = change.after?.[field];
      return before !== undefined && after !== undefined && (before !== null || after !== null)
        ? `${label} ${before ?? "—"} → ${after ?? "—"}`
        : label;
    });
    const fieldCount = change.fieldCount ?? fields.length;
    parts.push(`${labels.join(" · ")}${fieldCount > 3 ? ` 외 ${fieldCount - 3}개` : ""}`);
  }
  if (change.elementCount) parts.push(`요소 ${change.elementCount.toLocaleString("ko-KR")}개`);
  if (change.commonElementCount) {
    parts.push(`공통 요소 ${change.commonElementCount.toLocaleString("ko-KR")}개 순서 변경`);
  }
  if (change.beforePageIds && change.afterPageIds) {
    parts.push(`공통 페이지 ${change.afterPageIds.length.toLocaleString("ko-KR")}개 순서 변경`);
  }
  return parts.join(" · ") || "문서 전체";
}

function publicationStatusLabel(value: "draft" | "published" | null): string {
  if (value === "published") return "공개";
  if (value === "draft") return "초안";
  return "미설정";
}

const PUBLICATION_RELATION_LABELS: Readonly<Record<string, string>> = {
  titleId: "타이틀 연결",
  seriesId: "시리즈 연결",
  challengeId: "도전만화 연결",
  episodeNo: "회차 번호",
  remixFromId: "리믹스 원본",
};

function formatSnapshotStamp(value: string, locale: string): string {
  const time = Date.parse(value);
  const intlLocale = locale.startsWith("ko") ? "ko-KR" : locale;
  return Number.isFinite(time)
    ? new Intl.DateTimeFormat(intlLocale, { dateStyle: "short", timeStyle: "short" }).format(time)
    : value;
}

function VisualSnapshotSvg({
  preview,
  label,
}: {
  readonly preview: CheckpointVisualPreview;
  readonly label: string;
}) {
  const bt = useBilingual("studio.revisionCompare");
  return (
    <svg
      viewBox={`0 0 ${CHECKPOINT_PREVIEW_W} ${CHECKPOINT_PREVIEW_H}`}
      role="img"
      aria-label={formatI18nTemplate(bt("{label} 구조 도식", "{label} layout schematic"), { label })}
      className="h-full w-full"
      style={{ backgroundColor: preview.bg }}
    >
      {preview.shapes.length === 0 ? (
        <>
          <rect x="6" y="7" width="32" height="42" rx="3" fill="var(--color-panel)" opacity="0.45" stroke="var(--color-line-strong)" strokeWidth="1" strokeDasharray="3 2" />
          <text x={CHECKPOINT_PREVIEW_W / 2} y={CHECKPOINT_PREVIEW_H / 2 + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--color-fg-2)">
            {preview.pageCount > 0 ? `${preview.pageCount}p` : "—"}
          </text>
        </>
      ) : (
        preview.shapes.map((shape, index) => {
          if (shape.kind === "stroke" && shape.points) {
            return (
              <polyline
                key={index}
                points={shape.points}
                fill="none"
                stroke="var(--color-fg-2)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          }
          if (shape.kind === "frame") {
            return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx="1.5" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.3" />;
          }
          if (shape.kind === "bubble") {
            return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={Math.min(shape.w, shape.h) / 2} fill="var(--color-panel)" stroke="var(--color-fg-2)" strokeWidth="1" />;
          }
          if (shape.kind === "text") {
            return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={Math.min(4, shape.h)} rx="1" fill="var(--color-accent)" opacity="0.78" />;
          }
          if (shape.kind === "lines") {
            return <line key={index} x1={shape.x} y1={shape.y} x2={shape.x + shape.w} y2={shape.y + shape.h} stroke="var(--color-fg-3)" strokeWidth="1" />;
          }
          return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx="1.5" fill="var(--color-raised)" opacity="0.88" />;
        })
      )}
    </svg>
  );
}

function StudioVisualCompareSection({
  visualCompare,
}: {
  readonly visualCompare: CheckpointVisualComparePair;
}) {
  const bt = useBilingual("studio.revisionCompare");
  const [visualMode, setVisualMode] = useState<"side-by-side" | "slider">("side-by-side");
  const [splitPercent, setSplitPercent] = useState(50);
  const sliderId = useId();
  const { before, after } = visualCompare;
  const baseTag = bt("기준", "Base");
  const selectedTag = bt("선택", "Selected");
  const activeLocale = getActiveI18nLocale();
  const handleModeKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setVisualMode((current) => (current === "side-by-side" ? "slider" : "side-by-side"));
  };

  return (
    <section
      aria-label={bt("스냅샷 구조 비교", "Snapshot layout comparison")}
      data-testid="studio-revision-visual-compare"
      className="space-y-3 rounded-xl border border-line bg-card/30 p-3 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-bold text-fg">{bt("구조 비교", "Layout comparison")}</h3>
          <p className="mt-0.5 text-xs text-fg-3">
            {bt("각 저장 시점의 선택된 페이지(없으면 첫 페이지)에서 최대 18개 요소의 배치와 대표 획을 도식으로 표시해요. 실제 작화를 렌더링하거나 모든 페이지를 표시하지는 않아요.", "A schematic shows up to 18 elements and sampled strokes from each checkpoint's selected page (or its first page). It does not render the artwork or show every page.")}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-fg-3">
            {formatI18nTemplate(
              bt(
                "페이지 {beforePages} → {afterPages} · 요소 {beforeElements} → {afterElements}",
                "Pages {beforePages} → {afterPages} · Elements {beforeElements} → {afterElements}",
              ),
              {
                beforePages: before.preview.pageCount,
                afterPages: after.preview.pageCount,
                beforeElements: before.preview.elementCount,
                afterElements: after.preview.elementCount,
              },
            )}
          </p>
        </div>
        <div role="radiogroup" aria-label={bt("구조 비교 방식", "Layout comparison mode")} className="inline-flex rounded-xl border border-line bg-panel p-0.5">
          <button
            type="button"
            role="radio"
            aria-checked={visualMode === "side-by-side"}
            onClick={() => setVisualMode("side-by-side")}
            onKeyDown={handleModeKeyDown}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] ${visualMode === "side-by-side" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg"}`}
          >
            <Columns2 size={13} aria-hidden /> {bt("나란히", "Side by side")}
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={visualMode === "slider"}
            onClick={() => setVisualMode("slider")}
            onKeyDown={handleModeKeyDown}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] ${visualMode === "slider" ? "bg-accent text-on-accent" : "text-fg-2 hover:bg-raised hover:text-fg"}`}
          >
            <SlidersHorizontal size={13} aria-hidden /> {bt("슬라이더", "Slider")}
          </button>
        </div>
      </div>

      {visualMode === "side-by-side" ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="studio-revision-visual-side-by-side">
          {[
            { tag: baseTag, side: before },
            { tag: selectedTag, side: after },
          ].map(({ tag, side }) => (
            <figure key={`${tag}:${side.id}`} className="space-y-1.5">
              <figcaption className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-semibold text-fg">{tag} · {side.label}</span>
                <time dateTime={side.createdAt} className="shrink-0 tabular-nums text-fg-3">{formatSnapshotStamp(side.createdAt, activeLocale)}</time>
              </figcaption>
              <div className="mx-auto aspect-[44/56] max-h-56 overflow-hidden rounded-lg border border-line bg-panel">
                <VisualSnapshotSvg preview={side.preview} label={`${tag} ${side.label}`} />
              </div>
            </figure>
          ))}
        </div>
      ) : (
        <div className="space-y-2" data-testid="studio-revision-visual-slider-stage">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-fg-2">{baseTag} · {before.label}</span>
            <span className="truncate font-semibold text-accent">{selectedTag} · {after.label}</span>
          </div>
          <div className="relative mx-auto aspect-[44/56] max-h-60 overflow-hidden rounded-lg border border-line bg-panel">
            <div className="absolute inset-0">
              <VisualSnapshotSvg preview={after.preview} label={`${selectedTag} ${after.label}`} />
            </div>
            <div
              className="absolute inset-0"
              data-testid="studio-revision-visual-slider-before"
              style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
            >
              <VisualSnapshotSvg preview={before.preview} label={`${baseTag} ${before.label}`} />
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent"
              style={{ left: `${splitPercent}%` }}
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor={sliderId} className="shrink-0 text-xs font-semibold text-fg-2">
              {bt("전후 위치", "Split position")}
            </label>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={splitPercent}
              onChange={(event) => setSplitPercent(Number(event.target.value))}
              aria-label={bt("전후 구조 비교 슬라이더", "Before and after layout comparison slider")}
              aria-valuetext={formatI18nTemplate(bt("기준 {basePct}% · 선택 {selectedPct}%", "Base {basePct}% · Selected {selectedPct}%"), { basePct: splitPercent, selectedPct: 100 - splitPercent })}
              className="min-h-11 flex-1 cursor-pointer accent-[var(--color-accent)]"
            />
            <span className="shrink-0 text-xs font-semibold tabular-nums text-fg-2">
              {splitPercent}%
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

export function StudioRevisionCompareView({
  targetRevision,
  baseRevision,
  comparison,
  loading,
  error,
  restoring,
  confirmingRestore,
  compareMode = "server",
  headerSubtitle,
  backButtonLabel,
  restoreButtonLabel,
  restoreFooterNote,
  allowRestoreWithoutDiff = false,
  visualCompare,
  pageLabels = {},
  textDiffEntries = [],
  canNavigateChange,
  onBack,
  onRetry,
  onRequestRestore,
  onCancelRestore,
  onConfirmRestore,
  onNavigateChange,
}: StudioRevisionCompareViewProps) {
  const bt = useBilingual("studio.revisionCompare");
  const cancelRestoreRef = useRef<HTMLButtonElement | null>(null);
  const requestRestoreRef = useRef<HTMLButtonElement | null>(null);
  const previousConfirmingRef = useRef(false);
  const restoreStatusRef = useRef<HTMLDivElement | null>(null);
  const diff = comparison?.localToTarget ?? null;
  const unsavedDiff = comparison?.serverToLocal ?? null;
  const totals = diff ? scopeTotals(diff) : null;
  const restoreMeaningful = Boolean(allowRestoreWithoutDiff || diff?.hasChanges || unsavedDiff?.hasChanges);
  const publicationImpact = comparison?.publicationImpact;
  const isCheckpointMode = compareMode === "checkpoint";

  useEffect(() => {
    if (restoring) restoreStatusRef.current?.focus();
    else if (confirmingRestore) cancelRestoreRef.current?.focus();
    else if (previousConfirmingRef.current && !restoring) requestRestoreRef.current?.focus();
    previousConfirmingRef.current = confirmingRestore;
  }, [confirmingRestore, restoring]);

  return (
    <section
      aria-label={isCheckpointMode ? bt("저장 기록 구조 비교 및 변경 검토", "Checkpoint layout comparison and change review") : resolveJosa`서버 저장 #${targetRevision}(으)로 복원할 때의 변경 검토`}
      aria-busy={loading || restoring}
      className="flex min-h-0 flex-1 flex-col"
      data-testid="studio-revision-compare"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-card/25 px-3 py-2 sm:px-4">
        <button
          type="button"
          onClick={onBack}
          disabled={restoring}
          aria-label={backButtonLabel ?? bt("서버 버전 목록으로 돌아가기", "Back to server version list")}
          className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-panel text-fg-2 hover:bg-raised disabled:cursor-wait disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ArrowLeft size={16} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-bold text-fg">
            <GitCompareArrows size={15} className="text-accent" aria-hidden /> {bt("변경 검토", "Review changes")}
          </p>
          <p className="mt-0.5 truncate text-xs text-fg-3">
            {headerSubtitle ?? resolveJosa`현재 편집본 → 서버 저장 #${targetRevision}(으)로 복원하면 · 현재 서버 기준 #${baseRevision}`}
          </p>
        </div>
        <span className="hidden rounded-full border border-accent/25 bg-accent-soft/20 px-2.5 py-1 text-xs font-semibold text-accent sm:inline-flex">
          {bt("복원 전 안전 확인", "Safety check before restore")}
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-4">
        {loading ? (
          <div className="min-h-64 rounded-2xl border border-line bg-card/30 px-6 py-6">
            <LoadingState variant="rows" rowCount={4} label="두 버전을 안전하게 비교하는 중" />
            <p className="mt-4 text-xs leading-relaxed text-fg-3">
              선택한 버전과 현재 서버 기준만 불러와요. 이미지 원문과 비공개 AI 프롬프트는 비교 결과에 표시하지 않아요.
            </p>
          </div>
        ) : error ? (
          <div className="grid min-h-64 place-items-center rounded-2xl border border-bad/30 bg-bad/10 px-6 text-center">
            <div>
              <AlertTriangle size={26} className="mx-auto text-bad" aria-hidden />
              <p className="mt-3 text-sm font-semibold text-fg">{r3c07StatusText("studio.panelStatus.r3c07.revisionCompare.loadFailed", "변경 내용을 확인하지 못했어요")}</p>
              <p role="alert" className="mt-1 max-w-md text-xs leading-relaxed text-bad">{error}</p>
              <button
                type="button"
                onClick={onRetry}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-panel px-4 text-xs font-semibold text-fg-2 hover:bg-raised"
              >
                <RefreshCw size={14} aria-hidden /> 다시 비교
              </button>
            </div>
          </div>
        ) : diff && unsavedDiff && totals ? (
          <div className="space-y-3">
            {visualCompare ? <StudioVisualCompareSection visualCompare={visualCompare} /> : null}
            {publicationImpact?.statusChange || publicationImpact?.changedRelations.length ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-bad/35 bg-bad/10 px-3 py-3 text-bad">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
                <div>
                  <p className="text-xs font-bold">복원하면 게시 연결 정보도 바뀌어요</p>
                  {publicationImpact.statusChange ? (
                    <p className="mt-1 text-xs leading-relaxed text-fg-2">
                      공개 상태: {publicationStatusLabel(publicationImpact.statusChange.before)} → {publicationStatusLabel(publicationImpact.statusChange.after)}
                      {publicationImpact.statusChange.before === "published" && publicationImpact.statusChange.after !== "published"
                        ? " · 지금 공개 중인 작품이 비공개 초안으로 바뀌어요."
                        : ""}
                    </p>
                  ) : null}
                  {publicationImpact.changedRelations.length > 0 ? (
                    <p className="mt-1 text-xs leading-relaxed text-fg-2">
                      연결 변경: {publicationImpact.changedRelations.map((field) => PUBLICATION_RELATION_LABELS[field] ?? field).join(" · ")}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            {isCheckpointMode ? null : unsavedDiff.hasChanges ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-warn/35 bg-warn/10 px-3 py-3 text-warn">
                <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
                <div>
                  <p className="text-xs font-bold">서버 저장 #{baseRevision} 이후 이 기기에서 바꾼 내용 {unsavedDiff.totalChanges.toLocaleString("ko-KR")}건</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-2">
                    복원 직전에 지금 편집본을 이 기기의 저장 기록으로 자동 보관해요. 보관하지 못하면 복원도 시작하지 않아요.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-xl border border-good/25 bg-good-soft/30 px-3 py-3 text-good">
                <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden />
                <div>
                  <p className="text-xs font-bold">{resolveJosa`현재 편집본이 서버 저장 #${baseRevision}과(와) 같아요`}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-3">서버에 저장되지 않은 변경은 감지되지 않았어요.</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2" aria-label="변경 범위 요약">
              {[
                { label: "문서", count: totals.document, icon: FileText },
                { label: "페이지", count: totals.page, icon: PanelsTopLeft },
                { label: "요소", count: totals.element, icon: Layers3 },
              ].map(({ label, count, icon: Icon }) => (
                <div key={label} className="rounded-xl border border-line bg-card/45 px-2.5 py-3 text-center">
                  <Icon size={15} className="mx-auto text-fg-3" aria-hidden />
                  <p className="mt-1.5 text-lg font-bold tabular-nums text-fg">{count.toLocaleString("ko-KR")}</p>
                  <p className="text-xs font-semibold text-fg-3">{label}</p>
                </div>
              ))}
            </div>

            {!diff.hasChanges ? (
              <div className="grid min-h-40 place-items-center rounded-xl border border-dashed border-line bg-card/25 px-4 text-center">
                <div>
                  <CheckCircle2 size={24} className="mx-auto text-good" aria-hidden />
                  <p className="mt-2 text-sm font-semibold text-fg">편집 내용이 같은 버전이에요</p>
                  <p className="mt-1 text-xs text-fg-3">현재 페이지 위치나 저장 시각처럼 작업 내용이 아닌 차이는 제외했어요.</p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-line bg-card/30">
                <div className="flex items-center justify-between gap-3 border-b border-line px-3 py-2.5">
                  <div>
                    <h3 className="text-xs font-bold text-fg">의미 있는 변경 {diff.totalChanges.toLocaleString("ko-KR")}건</h3>
                    <p className="mt-0.5 text-xs text-fg-3">복원했을 때 생기는 추가·삭제·이동·내용 변경을 구분했어요.</p>
                  </div>
                  <ShieldCheck size={17} className="shrink-0 text-good" aria-label="민감 데이터 비노출 비교" />
                </div>
                <ol className="divide-y divide-line/70" aria-label="서버 버전 변경 항목">
                  {diff.changes.map((change, index) => {
                    const pageId = change.pageId ?? change.previousPageId;
                    const navigationLocation = studioRevisionCurrentLocation(change);
                    const navigable = Boolean(
                      !restoring &&
                      navigationLocation &&
                      onNavigateChange &&
                      (canNavigateChange?.(change) ?? true)
                    );
                    return (
                      <li key={`${change.kind}:${pageId ?? "document"}:${change.elementId ?? ""}:${index}`} className="flex min-h-14 items-center gap-2 px-3 py-2">
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-panel text-fg-3">
                          {change.scope === "document" ? <FileText size={14} aria-hidden /> : change.scope === "page" ? <PanelsTopLeft size={14} aria-hidden /> : <Layers3 size={14} aria-hidden />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-fg">{CHANGE_KIND_LABELS[change.kind]}</p>
                          <p className="mt-0.5 truncate text-xs text-fg-3">{changeContext(change, pageLabels)}</p>
                        </div>
                        {navigable && navigationLocation ? (
                          <button
                            type="button"
                            onClick={() => onNavigateChange?.(navigationLocation)}
                            disabled={restoring}
                            aria-label={`${changeContext(change, pageLabels)} 위치로 이동`}
                            className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-accent hover:bg-accent-soft/35 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          >
                            <MapPin size={13} aria-hidden /> 이동 <ChevronRight size={12} aria-hidden />
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ol>
                {diff.truncated ? (
                  <p className="border-t border-line px-3 py-2 text-xs leading-relaxed text-fg-3">
                    화면 성능을 위해 대표 변경만 보여 줘요. 위 합계에는 모든 변경이 들어 있어요.
                  </p>
                ) : null}
              </div>
            )}

            {textDiffEntries.length > 0 ? (
              <div className="space-y-2" aria-label={bt("대사·텍스트 비교 목록", "Dialogue and text diff list")}>
                {textDiffEntries.map((entry) => (
                  <StudioTextDiffView
                    key={entry.id}
                    title={entry.label}
                    beforeText={entry.beforeText}
                    afterText={entry.afterText}
                    beforeLabel={isCheckpointMode && visualCompare ? visualCompare.before.label : formatI18nTemplate(bt("기준 r{revision}", "Base r{revision}"), { revision: baseRevision })}
                    afterLabel={isCheckpointMode && visualCompare ? visualCompare.after.label : formatI18nTemplate(bt("서버 r{revision}", "Server r{revision}"), { revision: targetRevision })}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {diff && unsavedDiff && !loading && !error ? (
        <div className="shrink-0 border-t border-line bg-panel px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4">
          {confirmingRestore ? (
            <div
              ref={restoreStatusRef}
              role={restoring ? "status" : "alert"}
              aria-live={restoring ? "polite" : undefined}
              tabIndex={restoring ? 0 : -1}
              className="rounded-xl border border-bad/30 bg-bad/10 p-3 outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <p className="text-xs font-bold text-fg">{resolveJosa`정말 서버 버전 r${targetRevision}을(를) 현재 버전으로 복원할까요?`}</p>
              <p className="mt-1 text-xs leading-relaxed text-fg-3">
                기준 버전이 r{baseRevision}에서 바뀌면 서버가 복원을 거부해요. 성공하면 복원 기록도 새 버전으로 남아요.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  ref={cancelRestoreRef}
                  type="button"
                  onClick={onCancelRestore}
                  disabled={restoring}
                  className="min-h-11 rounded-xl border border-line bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised disabled:opacity-50"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={onConfirmRestore}
                  disabled={restoring}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-bad px-3 text-xs font-bold text-on-bad hover:brightness-105 disabled:cursor-wait disabled:opacity-55"
                >
                  {restoring ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <RotateCcw size={14} aria-hidden />}
                  {restoring ? "복원 중…" : `r${targetRevision} 복원 확정`}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-3">
                {restoreFooterNote ?? (restoreMeaningful ? `복원하면 지금 서버와 편집 상태와는 다른 버전이 새 기록으로 남아요.` : r5CreatorStatusText("r5cat1.creator.revisionCompare.noChangeOnRestore", "복원해도 서버와 편집 내용은 달라지지 않아요."))}
              </p>
              <button
                ref={requestRestoreRef}
                type="button"
                onClick={onRequestRestore}
                disabled={!restoreMeaningful || restoring}
                className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-accent px-4 text-xs font-bold text-on-accent hover:bg-accent-2 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw size={14} aria-hidden /> {restoreButtonLabel ?? bt("이 버전 복원", "Restore this version")}
              </button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
