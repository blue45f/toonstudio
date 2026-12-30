import { Eraser, Menu, MessageCircle, PenTool, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { focusToolIndicator } from "./studio-focus-tool-indicators";
import { getStudioFocusQuickControlsSnapshot, subscribeStudioFocusQuickControls } from "./studio-focus-quick-controls-bridge";

import {
  getStudioCommandExecutionBindings,
  subscribeStudioCommandExecutionBindings,
  type StudioCommandExecutionBinding,
} from "../hardware/command-execution-registry";
import {
  studioStrokeFocusActivitySnapshot,
  subscribeStudioStrokeFocusActivity,
} from "../studio-stroke-focus-activity";

type ThumbArcActionId = "pen" | "eraser" | "bubble" | "undo";

interface ThumbArcActionSpec {
  readonly id: ThumbArcActionId;
  readonly commandIds: readonly string[];
  readonly selectors: readonly string[];
}

const THUMB_ARC_SPECS: readonly ThumbArcActionSpec[] = [
  {
    id: "pen",
    commandIds: ["tool.pen"],
    selectors: [
      '[data-studio-rail-tool-id="pen"]',
      '[data-studio-primary-action="draw"]',
    ],
  },
  {
    id: "eraser",
    commandIds: ["tool.eraser"],
    selectors: ['[data-studio-rail-tool-id="eraser"]'],
  },
  {
    id: "bubble",
    commandIds: ["insert.balloon", "text.add-balloon"],
    selectors: [
      '[data-studio-rail-tool-id="bubble"]',
      '[data-studio-command-bar-command="bubbles"]',
      '[data-studio-menubar-primary="true"] button[aria-label="말풍선"]',
    ],
  },
  {
    id: "undo",
    commandIds: ["edit.undo"],
    selectors: [
      '[data-studio-command-bar-command="undo"]',
      'button[data-studio-primary-action="undo"]',
      'button[aria-label="실행취소"]',
    ],
  },
];

// 375px 모바일 하단 우측 엄지 반경(R=104px) 안에서 44px 원형 버튼 간격이 겹치지 않게 배치한다.
const ARC_OFFSETS_BY_COUNT: Readonly<Record<number, readonly { readonly right: number; readonly bottom: number }[]>> = {
  1: [{ right: 0, bottom: 60 }],
  2: [
    { right: 0, bottom: 72 },
    { right: 72, bottom: 0 },
  ],
  3: [
    { right: 0, bottom: 88 },
    { right: 62, bottom: 62 },
    { right: 88, bottom: 0 },
  ],
  4: [
    { right: 0, bottom: 104 },
    { right: 52, bottom: 90 },
    { right: 90, bottom: 52 },
    { right: 104, bottom: 0 },
  ],
};

function findEnabledButton(selectors: readonly string[]): HTMLButtonElement | null {
  if (typeof document === "undefined") return null;
  for (const selector of selectors) {
    const candidate = document.querySelector<HTMLButtonElement>(selector);
    if (candidate && !candidate.disabled) return candidate;
  }
  return null;
}

function findEnabledBinding(
  bindings: ReadonlyMap<string, StudioCommandExecutionBinding>,
  commandIds: readonly string[],
): StudioCommandExecutionBinding | null {
  for (const commandId of commandIds) {
    const binding = bindings.get(commandId);
    if (binding && !binding.disabled) return binding;
  }
  return null;
}

function readDomAvailabilitySignature(): string {
  if (typeof document === "undefined") return "";
  return THUMB_ARC_SPECS.map((spec) => (findEnabledButton(spec.selectors) ? "1" : "0")).join("");
}

function readHasMarketReturn(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(document.querySelector("[data-studio-market-return]"));
}

/**
 * 375px 모바일 하단 우측 엄지 반경에 접이식 원탭으로 핵심 도구 4종(펜·지우개·말풍선·되돌리기)을 제공한다.
 * 실제 명령 바인딩이나 활성 DOM 버튼이 없는 도구는 비활성으로 두지 않고 숨긴다.
 */
export function StudioMobileThumbArcBar() {
  const bt = useBilingual("studio.thumbArc");
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const bindings = useSyncExternalStore(
    subscribeStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
  );
  const strokeActivity = useSyncExternalStore(
    subscribeStudioStrokeFocusActivity,
    studioStrokeFocusActivitySnapshot,
    studioStrokeFocusActivitySnapshot,
  );
  const [expanded, setExpanded] = useState(false);
  const drawingTools = useSyncExternalStore(
    subscribeStudioFocusQuickControls, getStudioFocusQuickControlsSnapshot, () => null,
  )?.drawingTools;
  const indicator = focusToolIndicator(drawingTools?.activeTool);
  const vectorEraser = drawingTools?.activeTool === "eraser" && drawingTools.eraser?.intersection;
  const toolName = vectorEraser ? bt("교점 지우개", "Vector eraser") : indicator && bt(indicator[1], indicator[2]);
  const [domSignature, setDomSignature] = useState(() => readDomAvailabilitySignature());
  const [hasMarketReturn, setHasMarketReturn] = useState(() => readHasMarketReturn());

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const sync = () => {
      const nextSignature = readDomAvailabilitySignature();
      setDomSignature((prev) => (prev === nextSignature ? prev : nextSignature));
      const nextMarket = readHasMarketReturn();
      setHasMarketReturn((prev) => (prev === nextMarket ? prev : nextMarket));
    };
    sync();
    const observer = typeof MutationObserver === "function" ? new MutationObserver(sync) : null;
    observer?.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "data-studio-market-return"],
    });
    return () => observer?.disconnect();
  }, []);

  const drawing = strokeActivity === "drawing";

  useEffect(() => {
    if (drawing && expanded) setExpanded(false);
  }, [drawing, expanded]);

  useEffect(() => {
    if (!expanded || typeof window === "undefined") return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setExpanded(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [expanded]);

  const executeSpec = useCallback(
    (spec: ThumbArcActionSpec) => {
      const current = getStudioCommandExecutionBindings();
      const tools = getStudioFocusQuickControlsSnapshot()?.drawingTools;
      const liveBinding = findEnabledBinding(current, spec.commandIds);
      if (tools?.blocked && (spec.id === "pen" || spec.id === "eraser")) return;
      if (liveBinding) {
        liveBinding.execute();
        setExpanded(false);
        return;
      }
      if (spec.commandIds.some(id => current.has(id))) return;
      if (tools && (spec.id === "pen" || spec.id === "eraser")) {
        tools.select(spec.id);
        setExpanded(false);
        return;
      }
      const button = findEnabledButton(spec.selectors);
      if (!button) return;
      button.click();
      setExpanded(false);
    },
    [],
  );

  const labelFor = (id: ThumbArcActionId): string => {
    switch (id) {
      case "pen":
        return bt("펜", "Pen");
      case "eraser":
        return vectorEraser ? bt("교점 지우개", "Vector eraser") : bt("지우개", "Eraser");
      case "bubble":
        return bt("말풍선", "Bubble");
      case "undo":
        return bt("되돌리기", "Undo");
    }
  };

  const renderIcon = (id: ThumbArcActionId) => {
    switch (id) {
      case "pen":
        return <ActionIcon icon={PenTool} size={22} />;
      case "eraser":
        return <ActionIcon icon={Eraser} glyph={vectorEraser ? "scissors" : "eraser"} size={22} />;
      case "bubble":
        return <ActionIcon icon={MessageCircle} glyph="bubble" size={22} />;
      case "undo":
        return <ActionIcon icon={Undo2} size={22} />;
    }
  };

  const availableSpecs = THUMB_ARC_SPECS.filter((spec, index) => {
    const drawingAction = spec.id === "pen" || spec.id === "eraser";
    if (drawingAction && drawingTools?.blocked) return false;
    if (spec.commandIds.some(id => bindings.has(id))) return findEnabledBinding(bindings, spec.commandIds) !== null;
    return (drawingAction && drawingTools !== undefined) || domSignature[index] === "1";
  });

  if (availableSpecs.length === 0) return null;

  const arcOffsets = ARC_OFFSETS_BY_COUNT[availableSpecs.length] ?? ARC_OFFSETS_BY_COUNT[4];
  const toggleLabel = expanded
    ? bt("빠른 도구 닫기", "Close quick tools")
    : bt("빠른 도구 열기", "Open quick tools");

  return (
    <nav
      aria-label={bt("모바일 한 손 빠른 도구", "Mobile thumb quick tools")}
      data-studio-mobile-thumb-arc="true"
      data-studio-mobile-thumb-arc-expanded={expanded ? "true" : "false"}
      data-studio-mobile-thumb-arc-count={availableSpecs.length}
      aria-hidden={drawing ? true : undefined}
      className={cn(
        "fixed right-[calc(env(safe-area-inset-right,0px)+0.75rem)] z-[64] lg:hidden print:hidden",
        hasMarketReturn
          ? "bottom-[calc(max(var(--studio-canvas-bottom-inset,4.5rem),var(--studio-mobile-dock-measured-height,4rem))+env(safe-area-inset-bottom,0px)+4.25rem)]"
          : "bottom-[calc(max(var(--studio-canvas-bottom-inset,4.5rem),var(--studio-mobile-dock-measured-height,4rem))+env(safe-area-inset-bottom,0px)+0.5rem)]",
        "transition-opacity duration-150 motion-reduce:transition-none",
        drawing && "pointer-events-none opacity-0",
      )}
    >
      <div className="relative flex items-center justify-end">
        {expanded ? (
          <div
            id={menuId}
            role="toolbar"
            aria-label={bt("엄지 빠른 도구", "Thumb quick actions")}
            className="pointer-events-none absolute bottom-0 right-0 size-11"
          >
            {availableSpecs.map((spec, index) => {
              const offset = arcOffsets[index] ?? { right: 0, bottom: 60 };
              const label = labelFor(spec.id);
              const isSelected = drawingTools?.activeTool === spec.id;
              return (
                <button
                  key={spec.id}
                  type="button"
                  data-studio-thumb-arc-action={spec.id}
                  aria-label={label}
                  aria-pressed={spec.id === "pen" || spec.id === "eraser" ? isSelected : undefined}
                  title={label}
                  onClick={() => executeSpec(spec)}
                  style={{ right: `${offset.right}px`, bottom: `${offset.bottom}px` }}
                  className={cn(
                    "pointer-events-auto absolute inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border",
                    "shadow-[var(--elevation-2)] transition-colors duration-150 motion-reduce:transition-none",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    isSelected
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg hover:border-line-strong hover:bg-raised",
                  )}
                >
                  {renderIcon(spec.id)}
                </button>
              );
            })}
          </div>
        ) : null}

        <button
          ref={triggerRef}
          type="button"
          data-studio-thumb-arc-trigger="true"
          aria-label={!expanded && toolName ? `${toolName} · ${toggleLabel}` : toggleLabel}
          aria-expanded={expanded}
          aria-controls={expanded ? menuId : undefined}
          onClick={() => setExpanded((prev) => !prev)}
          className={cn(
            "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border",
            "text-xs font-semibold [word-break:keep-all] shadow-[var(--elevation-2)]",
            "transition-colors duration-150 motion-reduce:transition-none",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
            expanded
              ? "border-accent bg-accent px-0 text-on-accent"
              : "border-line bg-panel px-3 text-fg hover:border-line-strong hover:bg-raised",
          )}
        >
          {expanded ? <X size={18} aria-hidden="true" /> : <>
            <ActionIcon icon={Menu} glyph={vectorEraser ? "scissors" : indicator?.[0] ?? "all-menu"} size={22} />
            <span>{toolName ?? bt("도구", "Tools")}</span>
          </>}
        </button>
      </div>
    </nav>
  );
}
