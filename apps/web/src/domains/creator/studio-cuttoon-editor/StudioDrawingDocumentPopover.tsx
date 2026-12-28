import { Check, ChevronDown, Clock3, Save, X } from "lucide-react";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { registerEditorStatusSlot } from "@/shared/lib/modal-status-slot";
import { renameStudioProjectDocument } from "../project/project-document-store";
import { renameStudioProject } from "../project/project-library-store";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import type { StudioUiDensityMode } from "../studio-ui-density";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { StudioRowPopoverPortal } from "./StudioDrawingOptionsRowControls";
import { studioRowPopoverAnchor, useStudioRowPopoverDismiss } from "./use-studio-row-popover";
import type { StudioRowPopoverAnchor } from "./use-studio-row-popover";
import { useStudioDrawingSaveDot } from "./use-studio-drawing-save-dot";
import { StudioDrawingDocumentIdentity, StudioDrawingSaveDot } from "./StudioDrawingDocumentIdentity";

export type { StudioDrawingSaveDotState } from "./use-studio-drawing-save-dot";

export type StudioDrawingDocumentPopoverSession = Pick<StudioCuttoonEditorViewSession,
  "title" | "saving" | "saveSyncStore" | "activePageIndex" | "studioMenubarActivePageLabel" | "setHistoryPanelOpen" | "uiDensityMode"> & {
  readonly studioInspectorAsideHandlers: Pick<StudioCuttoonEditorViewSession["studioInspectorAsideHandlers"], "setTitle">;
  readonly studioMenubarContentHandlers: Pick<StudioCuttoonEditorViewSession["studioMenubarContentHandlers"], "handleSave" | "setStudioUiDensity">;
};

export interface StudioDrawingDocumentStageAction {
  readonly id: string;
  readonly label: string;
  readonly pressed?: boolean;
  readonly disabled?: boolean;
  readonly unavailableReason?: string;
  readonly run: (trigger: HTMLElement) => void;
}

/** 데스크톱 메뉴와 모바일 시트에서 같은 원고·저장 상태·작업 명령을 제공한다. */
export function StudioDrawingDocumentPanelBody({ session: s, stages, stagesLabel, onTroubleshoot, densityFallback, triggerRef, onDone, extraItems = [], showDensity = true }: {
  readonly session: StudioDrawingDocumentPopoverSession;
  readonly stages: readonly StudioDrawingDocumentStageAction[];
  readonly stagesLabel?: string;
  readonly onTroubleshoot: (trigger: HTMLElement) => void;
  readonly densityFallback?: Partial<Record<StudioUiDensityMode, () => void>>;
  readonly triggerRef: RefObject<HTMLElement | null>;
  readonly onDone: (focusTrigger?: boolean) => void;
  readonly extraItems?: readonly StudioDrawingDocumentStageAction[];
  readonly showDensity?: boolean;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const layout = useContext(StudioDocumentLayoutContext);
  const { dot, dotLabel, detail, canSave, lastSavedAtMs } = useStudioDrawingSaveDot(s);
  const [draft, setDraft] = useState(s.title);
  const [nameError, setNameError] = useState(false);
  const nameId = useId(), errorId = useId(), statusId = useId(), detailId = useId();
  const offlineContentRef = useRef<HTMLDivElement>(null);
  const offlineSummaryRef = useRef<HTMLElement>(null);
  // In the simplified drawing shell the old save status center may be hidden or absent.
  // Give the existing offline service a real, scoped destination inside the document menu,
  // and restore the previous editor slot when the menu closes.
  useEffect(() => {
    const content = offlineContentRef.current, summary = offlineSummaryRef.current;
    return content && summary ? registerEditorStatusSlot(content, summary) : undefined;
  }, []);
  const savedDate = lastSavedAtMs === null ? null : new Date(lastSavedAtMs);
  const validSavedDate = savedDate && Number.isFinite(savedDate.getTime()) ? savedDate : null;
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/iu.test(navigator.platform || navigator.userAgent);
  const rename = (event: FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (!next) { setNameError(true); return; }
    if (next !== s.title.trim()) {
      s.studioInspectorAsideHandlers.setTitle(next);
      // 목록에 없는 초안·예제는 원고 이름만 바뀐다.
      if (typeof window !== "undefined" && layout?.projectId) {
        try { renameStudioProject(window.localStorage, layout.projectId, next, { target: window }); } catch { /* 목록에 없는 작품 */ }
        if (layout.documentId) {
          try { renameStudioProjectDocument(window.localStorage, layout.projectId, layout.documentId, next, { target: window }); } catch { /* 목록에 없는 원고 */ }
        }
      }
    }
    onDone();
  };
  const density = s.uiDensityMode ?? "simple";
  const setDensity = s.studioMenubarContentHandlers.setStudioUiDensity;
  const densities = !showDensity ? [] : ([
    { mode: "simple", label: bt("간단히", "Simple") },
    { mode: "focus", label: bt("집중", "Focus") },
    { mode: "full", label: bt("전체", "Full") },
  ] as const).flatMap(({ mode, label }) => {
    const run = setDensity ? () => setDensity(mode) : densityFallback?.[mode];
    return run ? [{ mode, label, run }] : [];
  });
  const item = (id: string, label: string, run: (trigger: HTMLElement) => void, disabled?: boolean, reason?: string) => (
    <button key={id} type="button" className="studio-drawing-row-popover-item" data-studio-document-popover-item={id} disabled={disabled}
      title={disabled ? reason : undefined}
      onClick={(event) => { const trigger = triggerRef.current ?? event.currentTarget; onDone(); run(trigger); }}>
      <span>{label}</span>
    </button>
  );
  return (
    <>
      <section className="studio-drawing-document-save" data-state={dot} aria-labelledby={statusId} aria-busy={s.saving || undefined}>
        <p id={statusId} className="studio-drawing-document-status" data-state={dot}>
          <StudioDrawingSaveDot dot={dot} />
          <strong>{dotLabel}</strong>
        </p>
        <p id={detailId} className="studio-drawing-document-detail">{detail}</p>
        {/* 첫 자동 저장이 끝나도 누르고 있는 저장 버튼의 위치를 지킨다. */}
        <p className="studio-drawing-document-saved-time">
          <Clock3 size={13} aria-hidden="true" />
          <span>{bt("마지막 기기 저장", "Last device save")}</span>
          {validSavedDate ? (
            <time dateTime={validSavedDate.toISOString()}>
              {new Intl.DateTimeFormat(bt("ko-KR", "en-US"), { hour: "numeric", minute: "2-digit" }).format(validSavedDate)}
            </time>
          ) : <span>{bt("기록 없음", "No record")}</span>}
        </p>
        <div className="studio-drawing-document-save-actions">
          <button type="button" className="studio-drawing-document-save-now" data-studio-document-popover-item="save-now"
            disabled={!canSave} aria-describedby={detailId} title={!canSave ? detail : undefined}
            onClick={() => { onDone(); void s.studioMenubarContentHandlers.handleSave("draft"); }}>
            <Save size={16} aria-hidden="true" />
            <span>{bt("지금 저장", "Save now")}</span>
            <kbd aria-hidden="true">{isMac ? "⌘S" : "Ctrl S"}</kbd>
          </button>
          <button type="button" className="studio-drawing-document-history" data-studio-document-popover-item="save-history"
            onClick={() => { onDone(); s.setHistoryPanelOpen(true); }}>
            <Clock3 size={16} aria-hidden="true" /><span>{bt("저장 기록", "Save history")}</span>
          </button>
        </div>
        {extraItems.map((extra) => item(extra.id, extra.label, extra.run, extra.disabled, extra.unavailableReason))}
        <details data-studio-document-offline-details="true" className="rounded-lg border border-line/70 px-3">
          <summary className="min-h-11 cursor-pointer content-center font-medium">
            {bt("오프라인 도구 준비", "Prepare offline tools")}
            <span ref={offlineSummaryRef} data-studio-document-offline-summary="true" className="block text-xs font-normal empty:hidden" />
          </summary>
          <div ref={offlineContentRef} data-studio-document-offline-content="true" />
        </details>
        {dot === "problem" ? item("troubleshoot", bt("저장·화면 문제 해결", "Fix save and display problems"), onTroubleshoot) : null}
      </section>
      <form className="studio-drawing-document-name" onSubmit={rename} noValidate>
        <label htmlFor={nameId}>{bt("작품 이름", "Title")}</label>
        <div className="studio-drawing-document-name-row">
          <input
            id={nameId}
            type="text"
            value={draft}
            maxLength={120}
            autoComplete="off"
            aria-invalid={nameError || undefined}
            aria-describedby={nameError ? errorId : undefined}
            onChange={(event) => { setDraft(event.currentTarget.value); if (nameError) setNameError(false); }}
          />
          <button type="submit" className="studio-drawing-document-name-submit">{bt("이름 바꾸기", "Rename")}</button>
        </div>
        {nameError ? <p id={errorId} role="alert" className="studio-drawing-document-name-error">{bt("이름을 입력하세요", "Enter a title")}</p> : null}
      </form>
      {stages.length > 0 ? (
        <div role="group" aria-label={stagesLabel ?? bt("작업 단계", "Work stages")} className="studio-drawing-document-section" data-studio-document-stages="true">
          <p aria-hidden="true">{stagesLabel ?? bt("작업 단계", "Work stages")}</p>
          <div className="studio-drawing-document-stages">
            {stages.map((stage) => (
              <button key={stage.id} type="button" className="studio-drawing-row-popover-item" data-studio-workflow-stage={stage.id}
                aria-pressed={stage.pressed} disabled={stage.disabled}
                title={stage.disabled ? stage.unavailableReason ?? bt("현재 작업에서는 사용할 수 없어요", "Unavailable for the current task") : undefined}
                onClick={() => { const trigger = triggerRef.current; onDone(false); if (trigger) stage.run(trigger); }}>
                <span>{stage.label}</span>{stage.pressed ? <Check size={15} aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {densities.length > 1 ? (
        <div role="group" aria-label={bt("화면 구성", "Layout")} className="studio-drawing-document-section" data-studio-document-density="true">
          <p aria-hidden="true">{bt("화면 구성", "Layout")}</p>
          <div className="studio-drawing-document-density">
            {densities.map(({ mode, label, run }) => (
              <button key={mode} type="button" aria-pressed={density === mode} data-studio-density-option={mode}
                onClick={() => { onDone(); run(); }}>
                {density === mode ? <Check size={14} aria-hidden="true" /> : null}{label}
              </button>
            ))}
          </div>
          <p className="studio-drawing-document-density-hint">
            {density === "focus" ? bt("원고에 집중하고, 필요한 도구만 다시 열어요.", "Focus on your draft and reopen tools as needed.")
              : density === "full" ? bt("전문 도구와 작업 단계를 함께 펼쳐 둬요.", "Keep professional tools and workflow stages in view.")
                : bt("기본 도구부터 시작하고, 더 필요할 때 펼쳐요.", "Start with the essentials and reveal more as needed.")}
          </p>
        </div>
      ) : null}
    </>
  );
}

/** 제목과 저장 상태를 한 버튼에 모아 캔버스 면적을 유지한다. */
export function StudioDrawingDocumentPopover({ session: s, stages, onTroubleshoot, densityFallback }: {
  readonly session: StudioDrawingDocumentPopoverSession;
  readonly stages: readonly StudioDrawingDocumentStageAction[];
  readonly onTroubleshoot: (trigger: HTMLElement) => void;
  readonly densityFallback?: Partial<Record<StudioUiDensityMode, () => void>>;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const { dot, dotLabel, summary } = useStudioDrawingSaveDot(s);
  const [anchor, setAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = anchor !== null;
  const saveDotProblem = dot === "problem";
  useLayoutEffect(() => {
    const header = triggerRef.current?.closest<HTMLElement>(".studio-drawing-clarity-header");
    if (!header || !saveDotProblem) return;
    header.setAttribute("data-studio-save-dot-problem", "true");
    return () => { header.removeAttribute("data-studio-save-dot-problem"); };
  }, [saveDotProblem]);
  const close = () => { setAnchor(null); };
  useStudioRowPopoverDismiss(open, close, [triggerRef, panelRef], () => triggerRef.current, { escapeWithinSurface: true });
  const title = s.title.trim() || bt("제목 없는 원고", "Untitled draft");
  const pageLabel = s.studioMenubarActivePageLabel.trim() && s.studioMenubarActivePageLabel.trim() !== s.title.trim()
    ? s.studioMenubarActivePageLabel : `${bt("페이지", "Page")} ${s.activePageIndex + 1}`;
  const finish = (focusTrigger = true) => {
    close();
    if (focusTrigger) triggerRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="studio-drawing-document-trigger"
        data-studio-document-popover-trigger="true"
        data-studio-save-dot-state={dot}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-labelledby={`${panelId}-action ${panelId}-identity`}
        aria-describedby={summary !== dotLabel ? `${panelId}-status-detail` : undefined}
        onClick={(event) => {
          const trigger = event.currentTarget;
          setAnchor((current) => (current ? null : studioRowPopoverAnchor(trigger)));
        }}
      >
        <span id={`${panelId}-action`} className="sr-only">{bt("문서 메뉴:", "Document menu:")}</span>
        <StudioDrawingDocumentIdentity id={`${panelId}-identity`} title={title} dot={dot} summary={summary} />
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {summary !== dotLabel ? <span id={`${panelId}-status-detail`} className="sr-only">{dotLabel}</span> : null}
      {open ? (
        <StudioRowPopoverPortal panelRef={panelRef}><div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={bt("문서", "Document")}
          className="studio-drawing-row-popover studio-drawing-document-popover"
          data-studio-document-popover="true"
          style={{ left: anchor.left, top: anchor.top, maxHeight: `calc(100dvh - ${anchor.top}px - 8px)` }}
        >
          <header className="studio-drawing-document-heading">
            <div><strong>{bt("원고 정보", "Draft info")}</strong><span title={pageLabel}>{pageLabel}</span></div>
            <button type="button" aria-label={bt("원고 정보 닫기", "Close draft info")} onClick={() => finish()}>
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <StudioDrawingDocumentPanelBody session={s} stages={stages} onTroubleshoot={onTroubleshoot} densityFallback={densityFallback}
            triggerRef={triggerRef} onDone={finish} />
        </div></StudioRowPopoverPortal>
      ) : null}
    </>
  );
}
