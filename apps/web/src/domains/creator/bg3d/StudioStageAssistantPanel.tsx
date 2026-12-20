import { CircleUserRound, Compass, Hand, PersonStanding, ShoppingBag, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StageToolAnchors, type StageToolName } from "./useStageToolAnchor";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

const tools = [
  ["cast", CircleUserRound, "배역", "Cast"],
  ["pose", PersonStanding, "포즈", "Pose"],
  ["hands", Hand, "손", "Hands"],
  ["props", ShoppingBag, "소품", "Props"],
] as const;
type Targets = Partial<Record<StageToolName, HTMLElement | null>>;

interface Props {
  readonly title?: string;
  readonly handle: ReactNode;
  readonly detail: string;
  readonly onDetail: () => void;
  readonly arrange: boolean;
  readonly children: ReactNode;
}

export function StudioStageAssistantPanel({ title, handle, detail, onDetail, arrange, children }: Props) {
  const bt = useBilingual("StudioStageAssistantPanel");
  const [targets, setTargets] = useState<Targets>({});
  const register = useCallback((tool: StageToolName, node: HTMLElement | null) => {
    setTargets(previous => previous[tool] === node ? previous : { ...previous, [tool]: node });
  }, []);
  const origin = useRef<StageToolName | null>(null);
  const available = tools.filter(([tool]) => targets[tool]);
  const showTools = arrange && available.length > 1;

  const aside = useRef<HTMLElement>(null);
  useEffect(() => {
    const panel = aside.current;
    if (!panel || !arrange) return;
    // 배역 검색에서 검색어를 지우거나 후보를 접는 동작을 먼저 처리한다.
    function returnToBar(event: KeyboardEvent) {
      const tool = origin.current;
      if (event.defaultPrevented || event.key !== "Escape" || event.isComposing || event.keyCode === 229
        || !tool || !(event.target instanceof Node)) return;
      // 배역 교체로 도구가 잠시 사라졌다가 다시 붙어도 현재 버튼과 연결된 영역으로 돌아간다.
      const button = panel?.querySelector<HTMLButtonElement>(`[data-stage-shortcut="${tool}"]`);
      const id = button?.getAttribute("aria-controls");
      if (!button || !id || !button.ownerDocument.getElementById(id)?.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      origin.current = null;
      button.focus({ preventScroll: true });
    }
    panel.addEventListener("keydown", returnToBar);
    return () => {
      panel.removeEventListener("keydown", returnToBar);
      origin.current = null;
    };
  }, [arrange]);

  function jump(tool: StageToolName, keyboard: boolean) {
    const target = targets[tool];
    const panel = target?.closest<HTMLElement>(".scene-assistant__panel-scroll");
    if (!target?.isConnected || !panel) return;
    const toggle = target.querySelector<HTMLButtonElement>("[data-stage-disclosure]");
    if (toggle?.disabled) return;
    if (keyboard) toggle?.focus({ preventScroll: true });
    if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
    origin.current = tool;
    // 시트 높이, 캔버스와 페이지 위치는 그대로 두고 해당 스크롤 영역만 움직인다.
    const top = target.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    panel.scrollTop += top - 2;
    const search = keyboard && tool === "cast" ? target.querySelector<HTMLInputElement>('input[type="search"]') : null;
    (search ?? toggle ?? target).focus({ preventScroll: true });
  }

  return <StageToolAnchors.Provider value={arrange ? register : null}>
    <aside ref={aside} className="scene-assistant__panel" aria-label={bt("장면 도우미", "Scene assistant")}>
      {handle}
      <div className="scene-assistant__panel-head">
        {showTools ? <>
          <h3 className="sr-only">{title}</h3>
          <div role="group" data-studio-shortcut-boundary="true" aria-label={bt("선택 인물 바로 가기", "Selected character shortcuts")}
            className="flex min-w-0 flex-1 gap-px rounded-xl bg-card sm:gap-1">
            {available.map(([tool, Icon, ko, en]) => {
              const name = bt(ko, en);
              return <button key={tool} type="button" aria-label={bt(ko + " 바로 가기", "Go to " + en)}
                data-stage-shortcut={tool} aria-controls={targets[tool]?.id} title={name}
                className={"flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-xs font-semibold leading-tight text-fg hover:bg-raised active:bg-accent-soft focus-visible:bg-accent-soft [word-break:keep-all] " + STUDIO_FOCUS_RING}
                onClick={event => jump(tool, event.detail === 0)}>
                <Icon size={16} aria-hidden className="text-accent" />{name}
              </button>;
            })}
          </div>
        </> : <div className="scene-assistant__panel-title">
          <span><Compass size={15} aria-hidden /></span>
          <div><h3>{title}</h3></div>
        </div>}
        <button type="button" className="scene-assistant__precision min-w-11" aria-label={detail}
          title={detail} onClick={onDetail}>
          <SlidersHorizontal size={15} aria-hidden /><span className={showTools ? "sr-only sm:not-sr-only" : undefined}>{detail}</span>
        </button>
      </div>
      {children}
    </aside>
  </StageToolAnchors.Provider>;
}
