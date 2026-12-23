import { BookOpenText, CheckCircle2, Clapperboard, ExternalLink, LayoutGrid, Smartphone, Video, X } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioMainMenu } from "../workspace/StudioMainMenu";
import { isStudioWorkMode, STUDIO_WORK_MODES, STUDIO_WORK_MODE_META } from "../project/work-mode";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { studioDrawingCommandDestination, studioDrawingCommandItem } from "./StudioDrawingClarityCommands";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";
import { useStudioDrawingCommandPresentation } from "./useStudioDrawingCommandPresentation";
import "./StudioDrawingProjectTools.css";

export function StudioDrawingProjectTools({ session: s, children }: {
  readonly session: StudioCuttoonEditorViewSession;
  readonly children?: ReactNode;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const stackViewTools = useMediaQuery("(width < 48rem)");
  const close = useStudioDrawingClarity()?.close;
  const presentation = useStudioDrawingCommandPresentation(s, s.isMobile);
  const groups = useMemo(() => s.studioMainMenuGroups.map((group) => ({
    ...group,
    items: group.items.map((item) => {
      if (!presentation || item.disabled || item.keepOpenOnSelect) return item;
      const reveal = studioDrawingCommandDestination(item.commandId, presentation);
      return { ...studioDrawingCommandItem(item), onSelect: () => { (reveal ?? close)?.(); item.onSelect(); } };
    }),
  })), [s.studioMainMenuGroups, presentation, close]);

  const handlers = s.studioMenubarContentHandlers;
  const directPreviews = [
    { id: "scroll", label: bt("세로 스크롤 미리보기", "Scroll preview"), icon: Smartphone, run: handlers?.openScrollPreview },
    { id: "reader", label: bt("독자 뷰 미리보기", "Reader preview"), icon: BookOpenText, run: handlers?.openReaderPreview },
    { id: "storyboard", label: bt("스토리보드 그리드", "Storyboard grid"), icon: LayoutGrid, run: handlers?.openStoryboardGrid },
    { id: "continuity", label: bt("마감·품질 검사", "Continuity QA"), icon: CheckCircle2, run: handlers?.openContinuityCheck },
    { id: "timelapse", label: bt("타임랩스", "Timelapse"), icon: Video, run: handlers?.openTimelapse },
    { id: "timeline", label: bt("애니메이션 타임라인", "Animation timeline"), icon: Clapperboard, run: handlers?.toggleAnimationTimeline },
  ].filter((item): item is typeof item & { readonly run: () => void } => typeof item.run === "function");

  return (
    <section id="studio-drawing-clarity-panel-commands" data-studio-drawing-project-tools="true"
      data-studio-shortcut-boundary="true" aria-labelledby="studio-project-tools-heading" className="studio-drawing-project-tools">
      <header className="studio-drawing-clarity-pane-heading">
        <h2 id="studio-project-tools-heading" tabIndex={-1} data-clarity-pane-heading>{bt("프로젝트·창 도구", "Project and window tools")}</h2>
        <button type="button" aria-label={bt("프로젝트 도구 닫기", "Close project tools")} onClick={() => close?.()}><X size={18} aria-hidden /></button>
      </header>
      {stackViewTools && <div id="studio-project-view-tools-slot" />}
      <label className="studio-project-tools-stage">
        {bt("작업 단계", "Production stage")}
        <select value={s.workMode ?? "all"} onChange={(event) => { if (isStudioWorkMode(event.target.value)) s.setWorkMode(event.target.value); }}>
          {STUDIO_WORK_MODES.map((mode) => <option key={mode} value={mode}>{bt(STUDIO_WORK_MODE_META[mode].labelKo, STUDIO_WORK_MODE_META[mode].labelEn)}</option>)}
        </select>
      </label>
      {directPreviews.length > 0 ? (
        <div data-studio-project-tools-previews="true" className="studio-project-tools-previews">
          <p className="studio-project-tools-previews-title">{bt("검수·미리보기", "Previews & QA")}</p>
          <div className="studio-project-tools-previews-grid">
            {directPreviews.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-studio-project-preview={item.id}
                  onClick={() => {
                    close?.();
                    item.run();
                  }}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <a href="/studio/toolchain?tab=visual-qa-lighting-rhythm" className="studio-project-tools-toolchain-link">
              <ExternalLink size={14} aria-hidden="true" />
              <span>{bt("7대 비교 검수·조명 작업대", "Visual QA & Lighting workbench")}</span>
            </a>
          </div>
        </div>
      ) : null}
      <StudioMainMenu groups={groups} presentation="panel" className="studio-project-tools-menus" ariaLabel={bt("프로젝트 메뉴", "Project menus")} />
      {children}
    </section>
  );
}
