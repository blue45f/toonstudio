import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import Link from "@/shared/navigation/router-link";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { readStudioProjectLibrary, type StudioProjectLibraryEntry } from "../project/project-library-reader";
import { studioProjectSectionHref } from "../studio-project-views";
import { searchWorkspaceProjects, WORKSPACE_PROJECT_PAGE_SIZE, type WorkspaceProjectOrder } from "./studio-workspace-project-search";
import { STUDIO_START_GATEWAY_HREF } from "./start-entry";

type Props = {
  readonly openScript?: boolean;
  readonly projects: readonly StudioProjectLibraryEntry[];
  readonly selectedId: string | null;
  readonly personal: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly locale: string;
  readonly searchRef: RefObject<HTMLInputElement | null>;
  readonly onSelect: (id: string) => void;
  readonly onRetry: () => void;
};

export function StudioWorkspaceProjectPicker({ openScript, projects, selectedId, personal, loading, error, locale, searchRef, onSelect, onRetry }: Props) {
  const bt = useBilingual("StudioWorkspaceProjectPicker");
  const navigate = useNavigate();
  const [selectionError, setSelectionError] = useState("");
  const id = useId();
  const resultsRef = useRef<HTMLDivElement>(null);
  const pendingFrame = useRef<number | null>(null);
  const pendingMove = useRef<{ field: HTMLInputElement; value: string; resultId: string; text: string | null } | null>(null);
  const firstResult = useCallback(() => resultsRef.current?.querySelector<HTMLButtonElement>("button[data-workspace-project]"), []);
  const cancelMove = useCallback(() => {
    if (pendingFrame.current !== null) cancelAnimationFrame(pendingFrame.current);
    pendingFrame.current = null;
    pendingMove.current = null;
  }, []);
  useEffect(() => cancelMove, [cancelMove]);
  const restoreResultFocus = useCallback(() => {
    if (!pendingMove.current || pendingFrame.current !== null) return;
    pendingFrame.current = requestAnimationFrame(() => {
      pendingFrame.current = null;
      const intent = pendingMove.current;
      const first = firstResult();
      if (!intent || !intent.field.isConnected || intent.field.value !== intent.value
        || first?.dataset.workspaceProject !== intent.resultId || first.textContent !== intent.text) {
        cancelMove();
        return;
      }
      if (intent.field.ownerDocument.activeElement === intent.field) first.focus();
    });
  }, [cancelMove, firstResult]);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<WorkspaceProjectOrder>("recent");
  const [limit, setLimit] = useState(WORKSPACE_PROJECT_PAGE_SIZE);
  const results = useMemo(() => searchWorkspaceProjects(projects, query, order, locale), [projects, query, order, locale]);
  const blocked = loading || Boolean(error);
  const choose = (project: StudioProjectLibraryEntry) => {
    if (!openScript) { onSelect(project.id); return; }
    // 검색 결과를 띄워 둔 사이 다른 탭에서 작품을 옮기거나 이름을 바꿀 수 있다.
    let current: StudioProjectLibraryEntry | undefined;
    try {
      current = readStudioProjectLibrary(window.localStorage).projects.find(item => item.id === project.id);
    } catch {
      setSelectionError(bt("작품 목록을 읽지 못했어요. 저장 공간을 확인해 주세요.", "Could not read your works. Check device storage."));
      onRetry();
      return;
    }
    if (current?.status !== "active" || current.createdAt !== project.createdAt || current.title !== project.title) {
      setSelectionError(bt("작품 목록이 바뀌었어요. 제목을 확인하고 다시 골라 주세요.", "Your work list changed. Check the title and choose again."));
      onRetry();
      return;
    }
    navigate(studioProjectSectionHref(current.id, "story", "script", "uiMode=focus"));
  };
  const resetQuery = () => { setQuery(""); setLimit(WORKSPACE_PROJECT_PAGE_SIZE); searchRef.current?.focus(); };
  const enterResults = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowDown" || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const first = firstResult();
    const resultId = first?.dataset.workspaceProject;
    if (!first || !resultId) return;
    event.preventDefault();
    const field = event.currentTarget;
    pendingMove.current = { field, value: field.value, resultId, text: first.textContent };
    first.focus();
    // 초기 렌더나 모달의 늦은 초점 복원에도 같은 검색 결과를 유지한다.
    // 다른 키·포인터·입력·조합 동작이나 다른 요소 초점은 의도를 즉시 취소한다.
    restoreResultFocus();
  };
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const buttons = Array.from(resultsRef.current?.querySelectorAll<HTMLButtonElement>("button[data-workspace-project]") ?? []);
    const index = buttons.indexOf(event.currentTarget);
    if (index < 0) return;
    const next = event.key === "ArrowDown" ? Math.min(index + 1, buttons.length - 1)
      : event.key === "ArrowUp" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    if (next < 0) searchRef.current?.focus(); else buttons[next]?.focus();
  };
  return <div className="workspace-project-picker" aria-busy={loading} onKeyDownCapture={cancelMove}
    onPointerDownCapture={cancelMove} onCompositionStartCapture={cancelMove} onInputCapture={cancelMove}
    onFocusCapture={event => {
      const intent = pendingMove.current;
      if (!intent) return;
      if (event.target.isSameNode(intent.field)) restoreResultFocus();
      else if (!event.target.isSameNode(firstResult() ?? null)) cancelMove();
    }}
    onBlurCapture={event => {
      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) cancelMove();
    }}>
    <p id={`${id}-hint`}>{openScript
      ? bt("작품을 고르면 ‘내 대본’이 열려요. 다음 화를 이어 쓰거나 여러 화의 전개와 컷 수를 정하세요.", "Choose a work to open My script. Draft the next episode or plan scripts and panel counts for several episodes.")
      : bt("이 기기에 있는 작품을 제목으로 찾아요. 선택해도 원고가 열리거나 공유 권한이 바뀌지 않아요.", "Find device works by title. Selecting a work does not open artwork or change sharing permissions.")}</p>
    {openScript && !blocked && selectionError && <p role="alert">{selectionError}</p>}
    <form role="search" aria-label={bt("작품 찾기", "Find a work")} onSubmit={(event) => event.preventDefault()}>
      <label htmlFor={`${id}-search`}>{bt("작품 제목 검색", "Search work titles")}</label>
      <div className="workspace-project-search-field">
        <input ref={searchRef} id={`${id}-search`} type="search" value={query} disabled={blocked} maxLength={200}
          autoComplete="off" aria-describedby={`${id}-hint`} placeholder={bt("찾을 작품의 제목", "Work title")}
          onChange={(event) => { setQuery(event.target.value); setLimit(WORKSPACE_PROJECT_PAGE_SIZE); }}
          onKeyDown={enterResults} />
        {query ? <button type="button" disabled={blocked} onClick={resetQuery}>{bt("지우기", "Clear")}</button> : null}
      </div>
      <label className="workspace-project-sort" htmlFor={`${id}-sort`}><span>{bt("정렬", "Sort")}</span>
        <select id={`${id}-sort`} value={order} disabled={blocked} onChange={(event) => {
          setOrder(event.target.value === "title" ? "title" : "recent"); setLimit(WORKSPACE_PROJECT_PAGE_SIZE);
        }}><option value="recent">{bt("최근 작업순", "Recently used")}</option><option value="title">{bt("제목순", "Title")}</option></select>
      </label>
    </form>
    {blocked ? <div className="workspace-project-picker-state" role={error ? "alert" : "status"}>
      <p>{error ?? bt("작품 목록을 확인하고 있어요…", "Checking your work library…")}</p>
      {error ? <><button type="button" onClick={onRetry}>{bt("다시 확인", "Retry")}</button><Link href="/studio?view=storage">{bt("저장 공간 확인", "Check storage")}</Link></> : null}
    </div> : <>
      <button type="button" className="workspace-personal-choice" aria-pressed={personal} onClick={() => onSelect("")}>
        <strong>{bt("개인 작업실", "Personal studio")}</strong><small>{bt("작품을 선택하지 않고 둘러보기", "Continue without selecting a work")}</small>
      </button>
      <p className="workspace-project-count" role="status" aria-atomic="true">{bt(`작품 ${results.length}개 · ${Math.min(limit, results.length)}개 표시`, `${results.length} works · ${Math.min(limit, results.length)} shown`)}</p>
      <div ref={resultsRef} className="workspace-project-results">
        {results.slice(0, limit).map((project) => <button type="button" key={project.id} data-workspace-project={project.id} onKeyDown={moveFocus}
          aria-pressed={openScript ? undefined : selectedId === project.id} onClick={() => choose(project)}>
          <span><strong>{project.title}</strong><small>{bt("작품 ID", "Work ID")}: {project.id}</small></span>
          {selectedId === project.id ? <span className="workspace-project-selected">{bt("현재 작품", "Current")}</span> : null}
        </button>)}
      </div>
      {!results.length ? <p>{query.trim() ? bt("검색 결과가 없어요. 다른 제목으로 찾아보세요.", "No matching works. Try another title.") : bt("아직 이 기기에 등록된 작품이 없어요.", "No works are registered on this device yet.")}</p> : null}
      {results.length > limit ? <button type="button" className="workspace-project-more" onClick={() => setLimit((value) => value + WORKSPACE_PROJECT_PAGE_SIZE)}>{bt("작품 더 보기", "Show more works")}</button> : null}
      <div className="workspace-project-picker-actions"><Link href="/studio">{bt("작품 전체 관리", "Manage all works")}</Link><Link href={STUDIO_START_GATEWAY_HREF}>{bt("새 작품 만들기", "Create a work")}</Link></div>
      {openScript && !projects.length && <div className="workspace-project-picker-actions">
        <Link href="/studio/manual/episode-flow#episode-sequence">{bt("회차 기획 방법 보기", "How to plan episodes")}</Link>
      </div>}
    </>}
  </div>;
}
