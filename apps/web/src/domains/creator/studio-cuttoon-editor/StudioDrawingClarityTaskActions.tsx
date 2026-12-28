import { ArrowLeft, ArrowUpRight, ChevronDown, Search } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioDrawingToolDiagram } from "./StudioDrawingToolDiagram";
import { STUDIO_DRAWING_TASK_ICONS } from "./studio-drawing-task-icons";
import { StudioMobileQuickModeSlot } from "./StudioMobileQuickModeSlot";
import { splitStudioMainMenuSections } from "../workspace/main-menu-model";
import { normalizeStudioSearchText } from "../workspace/search-text";
import { CUT_COUNT_TERMS } from "../workspace/studio-cut-count-terms";
import type { StudioMainMenuItem } from "../workspace/main-menu-model";
import type { StudioDrawingClarityAction, StudioDrawingClarityQuickAction } from "./StudioDrawingClarityMore";

import "./StudioDrawingTaskActions.css";

const cutCountTerms = [...CUT_COUNT_TERMS.ko, ...CUT_COUNT_TERMS.en].map(normalizeStudioSearchText);

const TASKS = [
  { id: "document", ko: "원고와 레이어", en: "Draft and layers", ids: ["pages", "preview", "layers", "assets", "history"] },
  { id: "drawing", ko: "그리기 도구", en: "Drawing tools", ids: ["brush", "fill", "cut", "bubble", "character3d", "all", "expanded", "search"] },
  { id: "output", ko: "내보내기와 협업", en: "Export and collaboration", ids: ["export", "team"] },
  { id: "workspace", ko: "화면과 도움말", en: "Display and help", ids: ["windows", "view", "help", "device", "status"] },
] as const;

const DIRECT_TOOLS = [
  { id: "brush" },
  { id: "fill" },
  { id: "layers" },
  { id: "bubble" },
  { id: "cut" },
  { id: "assets" },
] as const;

/** 자주 쓰는 원래 행동은 한 번에 열고, 나머지는 목적이나 검색으로 찾는다. 실행 권위는 기존 native 종료 흐름에 둔다. */
export function StudioDrawingClarityTaskActions({ actions, filterItems, run, quick = [], quickNode, onQuickNode, quickModeSlot = false }: {
  readonly actions: readonly StudioDrawingClarityAction[];
  readonly filterItems?: readonly StudioMainMenuItem[];
  readonly run: (action: StudioDrawingClarityAction) => void;
  /** 분류를 고르기 전 맨 위 한 줄(검색·미리보기·공유·전체 화면). */
  readonly quick?: readonly StudioDrawingClarityQuickAction[];
  /** 같은 줄 끝에 그대로 두는 기존 단추(퀵 메뉴). 자기 동작이 끝나면 시트를 닫는다. */
  readonly quickNode?: ReactNode;
  readonly onQuickNode?: () => void;
  /** 문서 작업공간의 퀵모드 단추가 들어올 자리. 선택 작업 줄과 같은 id를 나눠 쓰므로 한 번에 한 곳만 그린다. */
  readonly quickModeSlot?: boolean;
}) {
  const bt = useBilingual("studio.drawingClarity");
  const [taskId, setTaskId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [allToolsOpen, setAllToolsOpen] = useState(false);
  const lastTask = useRef<string | null>(null), heading = useRef<HTMLHeadingElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const known = new Set<string>(TASKS.flatMap(task => [...task.ids]));
  const groups = TASKS.map(task => ({ ...task, actions: actions.filter(action => (task.ids as readonly string[]).includes(action.id) || (task.id === "workspace" && !known.has(action.id))) })).filter(task => task.actions.length > 0);
  const active = groups.find(task => task.id === taskId);
  const needle = query.trim().normalize("NFKC").toLocaleLowerCase();
  const matches = (name: string) => name.normalize("NFKC").toLocaleLowerCase().includes(needle);
  const term = normalizeStudioSearchText(needle);
  const wantsCutCount = term.length > 0 && cutCountTerms.some(alias => alias.includes(term));
  const found = needle ? actions.filter(action => matches(action.label) || (action.id === "cut" && wantsCutCount)) : [];
  const filters = needle ? filterItems?.filter(item => matches(item.label)) ?? [] : [];
  const directTools = DIRECT_TOOLS.flatMap(tool => {
    const action = actions.find(item => item.id === tool.id);
    return action ? [{ ...tool, action }] : [];
  });
  const actionRow = (action: StudioDrawingClarityAction) => {
    const Icon = STUDIO_DRAWING_TASK_ICONS[action.id];
    return <button key={action.id} type="button" data-studio-clarity-action={action.id}
      className="studio-drawing-task-action studio-drawing-task-action-visual" onClick={() => run(action)}>
      {Icon ? <Icon size={20} aria-hidden className="studio-drawing-task-icon" data-studio-task-icon={action.id} />
        : <StudioDrawingToolDiagram tool={action.id} compact />}<span>{action.label}</span><ArrowUpRight size={18} aria-hidden /></button>;
  };
  useLayoutEffect(() => {
    if (taskId) { lastTask.current = taskId; heading.current?.focus(); }
    else if (lastTask.current) root.current?.querySelector<HTMLButtonElement>(`[data-drawing-task-category="${lastTask.current}"]`)?.focus();
  }, [taskId]);
  // 칸 그림은 장식이라 강조색 대신 중립 선 한 색으로 그린다(강조색은 행동 하나에만).
  const diagramTone = { "--studio-diagram-accent": "var(--color-fg-2)", "--studio-diagram-soft": "var(--color-control-fill)" } as CSSProperties;
  return <div ref={root} data-studio-drawing-task-browser="true" style={diagramTone}>
    {!active && (quick.length > 0 || quickNode) ? <div role="group" aria-label={bt("자주 쓰는 작업", "Frequent actions")}
      className="studio-drawing-task-quick-row" data-studio-more-quick-row="true">
      {quick.map(({ icon: Icon, ...action }) => <button key={action.id} type="button" data-studio-more-quick={action.id}
        aria-pressed={action.pressed} {...action.dataAttributes} onClick={() => run(action)}>
        <Icon size={20} aria-hidden /><span>{action.label}</span>
      </button>)}
      {/* 단추의 자기 동작(휠 열기)이 끝난 다음 차례에 시트를 닫는다. 같은 누름 안에서 먼저 닫으면 단추가 사라져 자기 동작이 불리지 않는다. */}
      {quickNode ? <span data-studio-clarity-mobile-quick-actions="true"
        onClickCapture={() => { if (onQuickNode) window.setTimeout(onQuickNode, 0); }}>{quickNode}</span> : null}
      {quickModeSlot ? <span data-studio-more-quick-mode="true" onClickCapture={() => { if (onQuickNode) window.setTimeout(onQuickNode, 0); }}>
        <StudioMobileQuickModeSlot className="flex min-w-0 empty:hidden" /></span> : null}
    </div> : null}
    {!active && <label className="studio-drawing-task-search"><Search size={19} aria-hidden />
      <input type="search" aria-label={bt("원고 명령 검색", "Search draft commands")} style={{ minHeight: 44 }}
        placeholder={bt("도구 또는 필터 이름 검색", "Find a tool or filter")} value={query} onChange={event => setQuery(event.target.value)} />
    </label>}
    {active ? <>
      <header className="studio-drawing-task-category-heading">
        <button type="button" className="studio-drawing-clarity-button" onClick={() => setTaskId(null)} aria-label={bt("원고 도구 분류로 돌아가기", "Back to draft tool categories")}><ArrowLeft size={18} aria-hidden /></button>
        <StudioDrawingToolDiagram tool={active.id} compact /><h3 ref={heading} tabIndex={-1}>{bt(active.ko, active.en)}</h3>
      </header>
      {active.id === "drawing" && filterItems && filterItems.length > 0 && (
        <label className="studio-drawing-filter-choice">
          <span>{bt("필터", "Filters")}</span>
          <select value="" aria-label={bt("필터 선택", "Choose a filter")} onChange={(event) => {
            const item = filterItems.find(option => option.id === event.currentTarget.value);
            if (item && !item.disabled) run({ id: item.id, label: item.label, run: item.onSelect });
          }}>
            <option value="" disabled>{bt("필터 선택", "Choose a filter")}</option>
            {splitStudioMainMenuSections(filterItems).map(section => {
              const options = section.rows.map(({ item }) => <option key={item.id} value={item.id} disabled={item.disabled}>
                {item.disabled && item.unavailableReason ? `${item.label} — ${item.unavailableReason}` : item.label}
              </option>);
              return section.label ? <optgroup key={section.rows[0]?.index} label={section.label}>{options}</optgroup> : options;
            })}
          </select>
        </label>
      )}
      <div className="studio-drawing-task-list">{active.actions.map(actionRow)}</div>
    </> : needle ? <div className="studio-drawing-task-list">
      {found.map(actionRow)}
      {filters.map(item => <button type="button" key={item.id} disabled={item.disabled} className="studio-drawing-task-action"
        onClick={() => run({ id: item.id, label: item.label, run: item.onSelect })}>
        <span>{item.label}{item.disabled && item.unavailableReason ? ` — ${item.unavailableReason}` : ""}</span><ArrowUpRight size={18} aria-hidden />
      </button>)}
      {!found.length && !filters.length && <p role="status">{bt("일치하는 도구나 필터가 없어요.", "No matching tools or filters.")}</p>}
    </div> : <>
      {directTools.length > 0 ? <div role="group" aria-label={bt("바로 여는 그리기 도구", "Open drawing tools")}
        className="studio-drawing-direct-tools">
        {directTools.map(({ id, action }) => <button key={id} type="button"
          className="studio-drawing-direct-tool" data-studio-clarity-action={id} data-studio-drawing-shortcut={id}
          onClick={() => run(action)}>
          <StudioDrawingToolDiagram tool={id} />
          <span className="studio-drawing-direct-caption"><span>{action.label}</span><ArrowUpRight size={17} aria-hidden /></span>
        </button>)}
      </div> : null}
      <details className="studio-drawing-all-tools" open={allToolsOpen}
        onToggle={event => setAllToolsOpen(event.currentTarget.open)}>
        <summary><span>{bt("모든 원고 도구", "All draft tools")}</span><ChevronDown size={18} aria-hidden /></summary>
        <nav aria-label={bt("원고 도구 목적 고르기", "Choose a draft task")} className="studio-drawing-task-grid">
          {groups.map(task => <button key={task.id} type="button" className="studio-drawing-task-purpose"
            data-drawing-task-category={task.id} onClick={() => { setAllToolsOpen(true); setTaskId(task.id); }}>
            <StudioDrawingToolDiagram tool={task.id} compact /><strong>{bt(task.ko, task.en)}</strong>
          </button>)}
        </nav>
      </details>
    </>}
  </div>;
}
