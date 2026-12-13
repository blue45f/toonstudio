import { ChevronDown, PanelsTopLeft, RotateCcw } from "lucide-react";
import { Component, lazy, Suspense, useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function createWorkflowSurface() {
  // 선택형 도구 청크는 페이지 전체를 새로고침하지 않고 이 서랍에서만 복구한다.
  return lazy(
    () => import("./StudioIntuitiveWorkflowBar").then((module) => ({
      default: module.StudioIntuitiveWorkflowBar,
    })),
  );
}

/** 선택형 도구의 실패가 원고 목록과 현재 검색·선택 상태까지 닫지 않게 격리한다. */
class WorkflowBoundary extends Component<{ readonly children: ReactNode; readonly fallback: ReactNode }, { readonly failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** "도구 모음" 안의 단계별 도구 찾기. 처음 펼칠 때만 불러오고, 닫아도 선택한 단계와 검색어를 보존한다. */
export function StudioProjectLibraryWorkflowDrawer() {
  const bt = useBilingual("StudioProjectLibraryWorkflowDrawer");
  const [hasOpened, setHasOpened] = useState(false);
  const [surface, setSurface] = useState(() => ({ component: createWorkflowSurface(), attempt: 0 }));
  const Workflow = surface.component;

  return (
    <details
      className="studio-library-workflow-disclosure"
      data-studio-library-workflow-drawer="true"
      onToggle={(event) => {
        if (event.currentTarget.open) setHasOpened(true);
      }}
    >
      <summary>
        <span className="studio-library-workflow-icon" aria-hidden="true"><PanelsTopLeft size={20} strokeWidth={1.6} /></span>
        <span className="studio-library-workflow-copy">
          <span>{bt("제작 순서와 도구 찾기", "Production steps and tools")}</span>
          <span>{bt("기획부터 3D·작화·발행까지, 필요한 도구를 찾아요.", "Find tools for planning, 3D, drawing and publishing.")}</span>
        </span>
        <ChevronDown size={18} strokeWidth={1.6} className="studio-library-workflow-chevron" aria-hidden="true" />
      </summary>
      {hasOpened ? (
        <div className="studio-library-workflow-content">
          <WorkflowBoundary
            key={surface.attempt}
            fallback={(
              <div role="alert" className="studio-library-workflow-error">
                <p>{bt("제작 도구를 불러오지 못했어요. 원고는 위 목록에서 계속 열 수 있어요.", "Creation tools could not load. You can still open your work from the list above.")}</p>
                <button type="button" onClick={() => setSurface((current) => ({ component: createWorkflowSurface(), attempt: current.attempt + 1 }))}>
                  <RotateCcw size={16} aria-hidden="true" />
                  {bt("다시 시도", "Try again")}
                </button>
              </div>
            )}
          >
            <Suspense fallback={(
              <div role="status" aria-live="polite" className="studio-library-workflow-loading">
                <span>{bt("제작 도구를 불러오는 중이에요.", "Loading creation tools.")}</span>
                <div aria-hidden="true"><span /><span /><span /></div>
              </div>
            )}>
              <Workflow />
            </Suspense>
          </WorkflowBoundary>
        </div>
      ) : null}
    </details>
  );
}
