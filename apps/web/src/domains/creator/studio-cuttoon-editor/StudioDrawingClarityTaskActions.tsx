import { ArrowLeft, ArrowUpRight, Check, ChevronDown, ChevronRight, Search } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { matchDrawingPanel } from "@/shared/navigation/drawing-intent";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { findDrawingPixelTools } from "./studio-drawing-pixel-tools";
import { StudioDrawingToolDiagram } from "./StudioDrawingToolDiagram";
import { STUDIO_DRAWING_TASK_ICONS, STUDIO_DRAWING_TASK_ART } from "./studio-drawing-task-icons";
import { StudioMobileQuickModeSlot } from "./StudioMobileQuickModeSlot";
import { splitStudioMainMenuSections } from "../workspace/main-menu-model";
import { normalizeStudioSearchText } from "../workspace/search-text";
import { CUT_COUNT_TERMS } from "../workspace/studio-cut-count-terms";
import type { StudioMainMenuItem } from "../workspace/main-menu-model";
import type { StudioDrawingClarityAction, StudioDrawingClarityQuickAction } from "./StudioDrawingClarityMore";

import "./StudioDrawingTaskActions.css";
import "./studio-drawing-mobile-shelf.css";

const cutCountTerms = [...CUT_COUNT_TERMS.ko, ...CUT_COUNT_TERMS.en].map(normalizeStudioSearchText);

const TASKS = [
  { id: "document", ko: "원고 관리", en: "Manage draft", ids: ["pages", "preview", "history"] },
  { id: "drawing", ko: "그리기 도구", en: "Drawing tools", ids: ["layers", "character3d", "all", "expanded", "search"] },
  { id: "output", ko: "내보내기와 협업", en: "Export and collaboration", ids: ["export", "team"] },
  { id: "workspace", ko: "화면과 도움말", en: "Display and help", ids: ["windows", "view", "help", "device", "status"] },
] as const;

const categoryByAction = new Map<string, string>(TASKS.flatMap(task => task.ids.map(id => [id, task.id] as const)));

const DIRECT_TOOLS = [
  { id: "brush", ko: "브러시", en: "Brush" },
  { id: "fill" },
  { id: "shape", ko: "도형", en: "Shapes" },
  { id: "layers", ko: "레이어", en: "Layers" },
  { id: "cut", ko: "컷", en: "Cut" },
  { id: "bubble", ko: "말풍선", en: "Speech bubbles" },
  { id: "assets", ko: "소재", en: "Assets" },
] as const;

/** 자주 쓰는 원래 행동은 한 번에 열고, 나머지는 목적이나 검색으로 찾는다. 실행 권위는 기존 native 종료 흐름에 둔다. */
export function StudioDrawingClarityTaskActions({ actions, filterItems, selectionItems = [], run, quick = [], quickNode, onQuickNode, quickModeSlot = false }: {
  readonly actions: readonly StudioDrawingClarityAction[];
  readonly filterItems?: readonly StudioMainMenuItem[];
  readonly selectionItems?: readonly StudioMainMenuItem[];
  readonly run: (action: StudioDrawingClarityAction) => void;
  /** 원고 도구 아래에 둘 미리보기·공유·화면 설정. */
  readonly quick?: readonly StudioDrawingClarityQuickAction[];
  /** 엄지 메뉴가 열린 뒤에만 시트를 닫는다. */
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
  const search = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const directTools = DIRECT_TOOLS.flatMap(tool => {
    // 레이어 단추는 하단에 고정돼 있다. 도형 작업이 가능하면 이 한 칸을 도형에 쓴다.
    if (tool.id === "layers" && actions.some(item => item.id === "shape")) return [];
    const action = actions.find(item => item.id === tool.id);
    if (!action) return [];
    // 켜고 끄는 명령과 기기별 이름은 그대로 읽어 준다.
    const short = tool.id === "fill" ? action.label : bt(tool.ko, tool.en);
    const label = action.label.toLowerCase().includes(short.toLowerCase()) ? short : action.label;
    return [{ action, label }];
  });
  const remaining = actions.filter(action => !directTools.some(tool => tool.action.id === action.id));
  const reasonId = useId();
  const pixelTools = findDrawingPixelTools(selectionItems, query);
  const groups = TASKS.map(task => ({
    ...task,
    actions: remaining.filter(action => (categoryByAction.get(action.id) ?? "workspace") === task.id),
    hasPixelTools: task.id === "drawing" && pixelTools.length > 0,
    hasFilters: task.id === "drawing" && Boolean(filterItems?.length),
  })).filter(task => task.actions.length || task.hasFilters || task.hasPixelTools);
  const active = groups.find(task => task.id === taskId);
  const needle = normalizeStudioSearchText(query);
  const matches = (name: string) => normalizeStudioSearchText(name).includes(needle);
  const wantsCutCount = needle.length > 0 && cutCountTerms.some(alias => alias.includes(needle));
  const requested = matchDrawingPanel(query);
  const found = needle ? actions.filter(action => action.id === requested || matches(action.label) || (action.id === "cut" && wantsCutCount)) : [];
  const filters = needle ? filterItems?.filter(item => matches(item.label)) ?? [] : [];
  const quickMatches = needle ? quick.filter(item => matches(item.label) && !found.some(action => action.id === item.id)) : [];
  const resultCount = pixelTools.length + found.length + filters.length + quickMatches.length;

  const onSearchKey = (event: KeyboardEvent<HTMLElement>) => {
    if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
      event.stopPropagation();
      return;
    }
    const input = search.current;
    if (!input || !query || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
      input.focus();
      return;
    }
    const enter = event.key === "Enter" && event.target === input;
    if (!enter && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (enter && event.repeat) return;
    const buttons = Array.from(root.current?.querySelectorAll<HTMLButtonElement>(".studio-drawing-task-list button:enabled") ?? []);
    if (enter && resultCount === 1) return buttons[0]?.click();
    const index = buttons.findIndex(button => button === event.target);
    const next = event.key === "ArrowUp" ? (index === -1 ? buttons.length : index) - 1 : index + 1;
    (buttons[next] ?? input).focus();
  };
  const quickButton = ({ icon: Icon, ...action }: StudioDrawingClarityQuickAction) => (
    <button key={action.id} type="button" data-studio-more-quick={action.id} {...action.dataAttributes}
      className={needle ? "studio-drawing-task-action studio-drawing-task-action-visual" : undefined}
      aria-pressed={action.pressed} onKeyDown={needle ? onSearchKey : undefined} onClick={() => run(action)}>
      <ActionIcon icon={Icon} glyph={action.id === "handedness" ? "hand" : undefined} size={24} />
      <span>{action.label}</span>
      {needle && <ArrowUpRight size={18} aria-hidden />}
    </button>
  );
  const actionRow = (action: StudioDrawingClarityAction) => {
    const Icon = STUDIO_DRAWING_TASK_ICONS[action.id];
    return <button key={action.id} type="button" data-studio-clarity-action={action.id}
      className="studio-drawing-task-action studio-drawing-task-action-visual" onKeyDown={needle ? onSearchKey : undefined} onClick={() => run(action)}>
      {Icon ? <ActionIcon icon={Icon} glyph={STUDIO_DRAWING_TASK_ART[action.id]} size={23} className="studio-drawing-task-icon" data-studio-task-icon={action.id} />
        : <StudioDrawingToolDiagram tool={action.id} />}<span>{action.label}</span><ArrowUpRight size={18} aria-hidden /></button>;
  };
  useLayoutEffect(() => {
    if (taskId) { lastTask.current = taskId; heading.current?.focus(); }
    else if (lastTask.current) root.current?.querySelector<HTMLButtonElement>(`[data-drawing-task-category="${lastTask.current}"]`)?.focus();
  }, [taskId]);
  const filterChoice = () => filterItems?.length ? (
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
  ) : null;
  const pixelChoices = () => {
    if (!pixelTools.length) return null;
    const reasons = [...new Set(pixelTools.flatMap(({ item }) =>
      item.disabled && item.unavailableReason ? [item.unavailableReason] : []))];
    return <section className="studio-drawing-pixel-tools" aria-labelledby={reasonId + "-label"}>
      <h4 id={reasonId + "-label"}>{bt("그린 부분 선택", "Select pixels")}</h4>
      <div className="studio-drawing-direct-tools">
        {pixelTools.map(({ id, glyph, item }) => {
          const label = item.labelEn ? bt(item.label, item.labelEn) : item.label;
          return <button type="button" key={id} data-studio-pixel-tool={id} className="studio-drawing-direct-tool"
            aria-pressed={item.checked} disabled={item.disabled} onKeyDown={needle ? onSearchKey : undefined}
            aria-describedby={item.disabled && item.unavailableReason ? reasonId + reasons.indexOf(item.unavailableReason) : undefined}
            onClick={() => run({ id, label, run: item.onSelect })}>
            {item.icon && <ActionIcon icon={item.icon} glyph={glyph} size={26} />}
            <span>{label}</span>{item.checked && <Check className="absolute right-1 top-1" size={16} aria-hidden />}
          </button>;
        })}
      </div>
      {reasons.map((reason, index) => <p key={reason} id={reasonId + index}>{reason}</p>)}
    </section>;
  };
  const choices = !active && !needle && <nav aria-label={bt("원고 도구 목적 고르기", "Choose a draft task")} className="studio-drawing-task-grid">
    {groups.map(task => {
      const [only] = task.actions;
      if (!only && !task.hasPixelTools) return <div key={task.id}>{filterChoice()}</div>;
      if (only && task.actions.length === 1 && !task.hasFilters && !task.hasPixelTools) return actionRow(only);
      return <button key={task.id} type="button" className="studio-drawing-task-purpose"
        data-drawing-task-category={task.id} onClick={() => { setAllToolsOpen(true); setTaskId(task.id); }}>
        <StudioDrawingToolDiagram tool={task.id} /><strong>{bt(task.ko, task.en)}</strong><ChevronRight size={16} aria-hidden />
      </button>;
    })}
  </nav>;
  return <div ref={root} data-studio-drawing-task-browser="true">
    {!active && <label className="studio-drawing-task-search"><ActionIcon icon={Search} />
      <input ref={search} type="search" aria-label={bt("원고 명령 검색", "Search draft commands")} style={{ minHeight: 44 }}
        onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
        onBlur={() => { composing.current = false; }} onKeyDown={onSearchKey}
        placeholder={quick.length ? bt("도구·필터·설정 검색", "Tools, filters, settings") : bt("도구 또는 필터 이름 검색", "Find a tool or filter")}
        value={query} onChange={event => setQuery(event.target.value)} />
    </label>}
    {active ? <>
      <header className="studio-drawing-task-category-heading">
        <button type="button" className="studio-drawing-clarity-button" onClick={() => setTaskId(null)} aria-label={bt("원고 도구 분류로 돌아가기", "Back to draft tool categories")}><ArrowLeft size={18} aria-hidden /></button>
        <StudioDrawingToolDiagram tool={active.id} /><h3 ref={heading} tabIndex={-1}>{bt(active.ko, active.en)}</h3>
      </header>
      {active.hasFilters && filterChoice()}
      {active.hasPixelTools && pixelChoices()}
      <div className="studio-drawing-task-list">{active.actions.map(actionRow)}</div>
    </> : needle ? <div className="studio-drawing-task-list">
      {found.map(actionRow)}
      {pixelChoices()}
      {filters.map(item => <button type="button" key={item.id} disabled={item.disabled} className="studio-drawing-task-action" onKeyDown={onSearchKey}
        onClick={() => run({ id: item.id, label: item.label, run: item.onSelect })}>
        <span>{item.label}{item.disabled && item.unavailableReason ? ` — ${item.unavailableReason}` : ""}</span><ArrowUpRight size={18} aria-hidden />
      </button>)}
      {quickMatches.map(quickButton)}
      {resultCount === 0 && <p role="status">{bt("일치하는 도구나 필터가 없어요.", "No matching tools or filters.")}</p>}
    </div> : <>
      {directTools.length > 0 ? <div role="group" aria-label={bt("바로 여는 그리기 도구", "Open drawing tools")}
        className="studio-drawing-direct-tools">
        {directTools.map(({ action, label }) => <button key={action.id} type="button" aria-label={action.label} title={action.label}
          className="studio-drawing-direct-tool" data-studio-clarity-action={action.id} data-studio-drawing-shortcut={action.id}
          onClick={() => run(action)}>
          <StudioDrawingToolDiagram tool={action.id} /><span>{label}</span>
        </button>)}
      </div> : null}
      {groups.length > 1 ? <details className="studio-drawing-all-tools" open={allToolsOpen}
        onToggle={event => setAllToolsOpen(event.currentTarget.open)}>
        <summary><span>{bt("모든 원고 도구", "All draft tools")}</span><ChevronDown size={18} aria-hidden /></summary>
        {choices}
      </details> : groups.length === 1 && choices}
    </>}
    {/* 검색 중에도 퀵모드가 선택 작업 줄로 옮겨 가지 않도록 포털 자리를 유지한다. */}
    {!active && (quick.length > 0 || quickNode) ? <div role="group" hidden={Boolean(needle)} aria-label={bt("자주 쓰는 작업", "Frequent actions")}
      className="studio-drawing-task-quick-row" data-studio-more-quick-row="true">
      {!needle && quick.map(quickButton)}
      {/* 단추의 자기 동작(휠 열기)이 끝난 다음 차례에 시트를 닫는다. 같은 누름 안에서 먼저 닫으면 단추가 사라져 자기 동작이 불리지 않는다. */}
      {quickNode ? <span data-studio-clarity-mobile-quick-actions="true"
        onClickCapture={() => { if (onQuickNode) window.setTimeout(onQuickNode, 0); }}>{quickNode}</span> : null}
      {quickModeSlot ? <span data-studio-more-quick-mode="true" onClickCapture={() => { if (onQuickNode) window.setTimeout(onQuickNode, 0); }}>
        <StudioMobileQuickModeSlot className="flex min-w-0 empty:hidden" /></span> : null}
    </div> : null}
  </div>;
}
