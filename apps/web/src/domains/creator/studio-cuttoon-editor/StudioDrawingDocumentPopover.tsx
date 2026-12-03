import { AlertTriangle, ChevronDown } from "lucide-react";
import { useContext, useId, useRef, useState } from "react";
import type { FormEvent, RefObject } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { renameStudioProjectDocument } from "../studio-project-document-store";
import { renameStudioProject } from "../studio-project-library-store";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import type { StudioUiDensityMode } from "../studio-ui-density";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { StudioRowPopoverPortal } from "./StudioDrawingOptionsRowControls";
import { studioRowPopoverAnchor, useStudioRowPopoverDismiss } from "./use-studio-row-popover";
import type { StudioRowPopoverAnchor } from "./use-studio-row-popover";
import { useStudioDrawingSaveDot } from "./use-studio-drawing-save-dot";
import type { StudioDrawingSaveDotState } from "./use-studio-drawing-save-dot";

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
  readonly run: (trigger: HTMLElement) => void;
}

/** 모양으로 상태를 구분하는 저장 점(찬 점·굵은 고리·가는 고리·경고 삼각형). 상태 문장은 둘레의 접근 이름이 읽는다. */
export function StudioDrawingSaveDot({ dot }: { readonly dot: StudioDrawingSaveDotState }) {
  return (
    <span className="studio-drawing-save-dot" data-state={dot} aria-hidden="true">
      {dot === "problem" ? <AlertTriangle size={12} strokeWidth={2.25} /> : null}
    </span>
  );
}

/**
 * 원고 정보 내용(이름 바꾸기 · 저장 상태 · 지금 저장 · 저장 기록 · 작업 단계 · 화면 구성).
 * 껍데기(데스크톱 팝오버·폰 반높이 시트)는 바깥에서 고르고, 닫기는 `onDone`으로 받는다.
 */
export function StudioDrawingDocumentPanelBody({ session: s, stages, stagesLabel, onTroubleshoot, densityFallback, triggerRef, onDone, extraItems = [], showDensity = true }: {
  readonly session: StudioDrawingDocumentPopoverSession;
  readonly stages: readonly StudioDrawingDocumentStageAction[];
  /** 단계 묶음 이름. 기본은 "작업 단계". */
  readonly stagesLabel?: string;
  readonly onTroubleshoot: (trigger: HTMLElement) => void;
  /** 밀도 설정기가 세션에 없을 때 메뉴의 같은 명령(집중·전체)으로 바꾼다. */
  readonly densityFallback?: Partial<Record<StudioUiDensityMode, () => void>>;
  /** 명령을 실행할 때 넘길 원래 트리거(제목 단추). */
  readonly triggerRef: RefObject<HTMLElement | null>;
  /** 껍데기를 닫는다. `focusTrigger`가 참이면 제목 단추로 초점을 돌린다. */
  readonly onDone: (focusTrigger?: boolean) => void;
  /** 저장 기록 다음에 붙는 추가 명령(폰의 파일로 저장 등). */
  readonly extraItems?: readonly StudioDrawingDocumentStageAction[];
  readonly showDensity?: boolean;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const layout = useContext(StudioDocumentLayoutContext);
  const { dot, dotLabel } = useStudioDrawingSaveDot(s);
  // 열 때마다 새로 마운트되므로 입력칸은 지금 제목에서 시작한다.
  const [draft, setDraft] = useState(s.title);
  const [nameError, setNameError] = useState(false);
  const nameId = useId(), errorId = useId(), statusId = useId();
  const rename = (event: FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (!next) { setNameError(true); return; }
    if (next !== s.title.trim()) {
      s.studioInspectorAsideHandlers.setTitle(next);
      // 작품 목록의 이름도 같이 바꾼다. 목록에 없는 초안·예제 원고는 원고 제목만 바뀐다.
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
  const item = (id: string, label: string, run: (trigger: HTMLElement) => void, keycap?: string, disabled?: boolean) => (
    <button key={id} type="button" className="studio-drawing-row-popover-item" data-studio-document-popover-item={id} disabled={disabled}
      onClick={(event) => { const trigger = triggerRef.current ?? event.currentTarget; onDone(); run(trigger); }}>
      <span>{label}</span>{keycap ? <kbd aria-hidden="true">{keycap}</kbd> : null}
    </button>
  );
  return (
    <>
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
      <p id={statusId} className="studio-drawing-document-status" data-state={dot}>
        <StudioDrawingSaveDot dot={dot} />
        <span>{dotLabel}</span>
      </p>
      {item("save-now", bt("지금 저장", "Save now"), () => { void s.studioMenubarContentHandlers.handleSave("draft"); }, "⌘S")}
      {item("save-history", bt("저장 기록", "Save history"), () => s.setHistoryPanelOpen(true))}
      {extraItems.map((extra) => item(extra.id, extra.label, extra.run, undefined, extra.disabled))}
      {dot === "problem" ? item("troubleshoot", bt("저장·화면 문제 해결", "Fix save and display problems"), onTroubleshoot) : null}
      <div role="group" aria-label={stagesLabel ?? bt("작업 단계", "Work stages")} className="studio-drawing-document-section" data-studio-document-stages="true">
        <p aria-hidden="true">{stagesLabel ?? bt("작업 단계", "Work stages")}</p>
        {stages.map((stage) => (
          <button key={stage.id} type="button" className="studio-drawing-row-popover-item" data-studio-workflow-stage={stage.id}
            aria-pressed={stage.pressed} disabled={stage.disabled}
            onClick={() => { const trigger = triggerRef.current; onDone(false); if (trigger) stage.run(trigger); }}>
            <span>{stage.label}</span>
          </button>
        ))}
      </div>
      {densities.length > 1 ? (
        <div role="group" aria-label={bt("화면 구성", "Layout")} className="studio-drawing-document-section" data-studio-document-density="true">
          <p aria-hidden="true">{bt("화면 구성", "Layout")}</p>
          <div className="studio-drawing-document-density">
            {densities.map(({ mode, label, run }) => (
              <button key={mode} type="button" aria-pressed={density === mode} data-studio-density-option={mode}
                onClick={() => { onDone(); run(); }}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/**
 * 행1 `제목·저장 점 ⌄`. 누르면 이름 바꾸기 · 저장 상태 · 지금 저장 · 저장 기록 · 작업 단계 · 화면 구성을 한 곳에 연다.
 * 저장 권위는 그대로 쓴다(지금 저장 = 메뉴의 초안 저장, 이름 = 원고 제목 설정기 + 작품 목록 이름).
 */
export function StudioDrawingDocumentPopover({ session: s, stages, onTroubleshoot, densityFallback }: {
  readonly session: StudioDrawingDocumentPopoverSession;
  readonly stages: readonly StudioDrawingDocumentStageAction[];
  readonly onTroubleshoot: (trigger: HTMLElement) => void;
  /** 밀도 설정기가 세션에 없을 때 메뉴의 같은 명령(집중·전체)으로 바꾼다. */
  readonly densityFallback?: Partial<Record<StudioUiDensityMode, () => void>>;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const { dot, dotLabel } = useStudioDrawingSaveDot(s);
  const [anchor, setAnchor] = useState<StudioRowPopoverAnchor | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const open = anchor !== null;
  const close = () => { setAnchor(null); };
  useStudioRowPopoverDismiss(open, close, [triggerRef, panelRef], () => triggerRef.current);
  const title = s.title.trim() || bt("제목 없는 원고", "Untitled draft");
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
        aria-label={`${title} · ${dotLabel} · ${bt("문서 메뉴", "Document menu")}`}
        onClick={(event) => {
          const trigger = event.currentTarget;
          setAnchor((current) => (current ? null : studioRowPopoverAnchor(trigger)));
        }}
      >
        <span className="studio-drawing-document-trigger-title">{title}</span>
        <StudioDrawingSaveDot dot={dot} />
        <ChevronDown size={14} aria-hidden />
      </button>
      {open ? (
        <StudioRowPopoverPortal panelRef={panelRef}><div
          ref={panelRef}
          id={panelId}
          role="group"
          aria-label={bt("문서", "Document")}
          className="studio-drawing-row-popover studio-drawing-document-popover"
          data-studio-document-popover="true"
          style={{ left: anchor.left, top: anchor.top }}
        >
          <StudioDrawingDocumentPanelBody session={s} stages={stages} onTroubleshoot={onTroubleshoot} densityFallback={densityFallback}
            triggerRef={triggerRef} onDone={finish} />
        </div></StudioRowPopoverPortal>
      ) : null}
    </>
  );
}
