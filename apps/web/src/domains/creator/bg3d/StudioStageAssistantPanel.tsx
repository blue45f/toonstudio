import { CircleUserRound, Compass, Hand, PersonStanding, ShoppingBag, SlidersHorizontal, Smile, ZoomIn } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StageToolAnchors, type StageToolName } from "./useStageToolAnchor";
import { useBg3dLayoutFlag } from "./studio-bg3d-layout-flags";
import { stageToolScrollPanel } from "./useStageAssistantSheet";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

const tools = [
  ["cast", CircleUserRound, "배역", "Cast"],
  ["pose", PersonStanding, "포즈", "Pose"],
  ["face", Smile, "표정", "Face"],
  ["hands", Hand, "손", "Hands"],
  ["props", ShoppingBag, "소품", "Props"],
  ["detail", ZoomIn, "확대", "Zoom"],
] as const;
type Targets = Partial<Record<StageToolName, HTMLElement | null>>;

interface Props {
  readonly title?: string;
  readonly handle: ReactNode;
  readonly steps?: ReactNode;
  readonly detail: string;
  /** 없으면 세부 단추를 그리지 않는다. */
  readonly onDetail?: () => void;
  readonly action?: ReactNode;
  readonly arrange: boolean;
  readonly finish?: boolean;
  /** 작은 세로 화면에서는 단계 버튼을 스크롤 영역의 첫 줄로 옮긴다. */
  readonly children: (inlineSteps: ReactNode) => ReactNode;
}

export function StudioStageAssistantPanel({ title, handle, steps, detail, onDetail, action, arrange, finish = false, children }: Props) {
  const bt = useBilingual("StudioStageAssistantPanel");
  const [targets, setTargets] = useState<Targets>({});
  const register = useCallback((tool: StageToolName, node: HTMLElement | null) => {
    setTargets(previous => previous[tool] === node ? previous : { ...previous, [tool]: node });
  }, []);
  const available = tools.filter(([tool]) => targets[tool]);
  const showTools = arrange && available.length > 1;
  useBg3dLayoutFlag("stageShortcuts", showTools);

  // 폭이 좁아도 바로 가기 여섯 개를 한 줄에 두고 정밀 편집은 단계 버튼 옆에 배치한다.
  const compact = useMediaQuery("(max-width: 407px)");
  const shortPortrait = useMediaQuery("(orientation: portrait) and (max-height: 680px)");
  const besideSteps = Boolean(compact && steps && showTools && available.length === 6 && onDetail);
  const detailClass = available.length === 6 ? "sr-only" : showTools ? "sr-only sm:not-sr-only" : undefined;
  const precision = onDetail && (
    <button type="button" className="scene-assistant__precision min-w-11" aria-label={detail} title={detail} onClick={onDetail}>
      <SlidersHorizontal size={15} aria-hidden />
      <span className={detailClass}>{detail}</span>
    </button>
  );

  const scrollSteps = shortPortrait && (showTools || finish);
  const navigation = besideSteps ? <div className="scene-assistant__compact-steps">{steps}{precision}</div> : steps;
  const aside = useRef<HTMLElement>(null);
  const anchors = useMemo(() => arrange ? { register, showTools } : null, [arrange, register, showTools]);

  useEffect(() => {
    const panel = aside.current;
    if (!panel || !showTools) return;
    // 검색어 삭제와 목록 닫기를 마친 뒤에는 그 도구를 연 바로 가기로 복귀한다.
    function returnToBar(event: KeyboardEvent) {
      const node = event.target;
      if (event.defaultPrevented || event.key !== "Escape" || event.isComposing
        || event.keyCode === 229 || !(node instanceof Node) || node instanceof HTMLSelectElement) return;
      const tool = tools.find(([name]) => targets[name]?.contains(node))?.[0];
      if (!tool) return;
      const button = panel?.querySelector<HTMLButtonElement>(`[data-stage-shortcut="${tool}"]`);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      if (panel && panel.scrollTop > 0) panel.scrollTop = 0;
      button.focus({ preventScroll: true });
    }
    panel.addEventListener("keydown", returnToBar);
    return () => panel.removeEventListener("keydown", returnToBar);
  }, [showTools, targets]);

  function jump(tool: StageToolName, keyboard: boolean) {
    const target = targets[tool];
    const content = target?.closest<HTMLElement>(".scene-assistant__panel-scroll");
    if (!target?.isConnected || !content) return;
    const panel = stageToolScrollPanel(content);
    const toggle = target.querySelector<HTMLButtonElement>("[data-stage-disclosure]");
    if (toggle?.disabled) return;
    if (keyboard) toggle?.focus({ preventScroll: true });
    if (toggle?.getAttribute("aria-expanded") === "false") toggle.click();
    // 시트 높이, 캔버스와 페이지 위치는 그대로 두고 해당 스크롤 영역만 움직인다.
    const top = target.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    panel.scrollTop += top - 2;
    const search = keyboard && tool === "cast" ? target.querySelector<HTMLInputElement>('input[type="search"]') : null;
    (search ?? toggle ?? target).focus({ preventScroll: true });
  }

  return <StageToolAnchors.Provider value={anchors}>
    <aside ref={aside} className="scene-assistant__panel" aria-label={bt("장면 도우미", "Scene assistant")}
      data-stage-shortcuts-count={showTools ? available.length : undefined}>
      {handle}
      <div className="scene-assistant__panel-head" data-stage-shortcuts={showTools ? available.length : undefined}>
        {showTools ? <>
          <h3 className="sr-only">{title}</h3>
          <div role="group" data-studio-shortcut-boundary="true" aria-label={bt("선택 인물 바로 가기", "Selected character shortcuts")}
            className="flex min-w-0 flex-1 flex-wrap gap-px rounded-xl bg-card sm:gap-1">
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
        {action}
        {!besideSteps && precision}
      </div>
      {!scrollSteps && navigation}
      {children(scrollSteps ? navigation : null)}
    </aside>
  </StageToolAnchors.Provider>;
}
