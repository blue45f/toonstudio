import { Download, Eraser, MessageCircle, PenTool, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  getStudioCommandExecutionBindings,
  subscribeStudioCommandExecutionBindings,
  type StudioCommandExecutionBinding,
} from "../hardware/command-execution-registry";

type HoldRibbonActionId = "pen" | "eraser" | "bubble" | "undo" | "export";

interface HoldRibbonActionSpec {
  readonly id: HoldRibbonActionId;
  readonly commandIds: readonly string[];
  readonly selectors: readonly string[];
}

const HOLD_RIBBON_SPECS: readonly HoldRibbonActionSpec[] = [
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
  {
    id: "export",
    commandIds: ["file.export"],
    selectors: [
      '[data-studio-clarity-export-btn="true"]',
      '[data-studio-command-bar-command="export-open"]',
      'button[aria-label="내보내기 옵션"]',
    ],
  },
];

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  if (tagName === "input" || tagName === "textarea" || tagName === "select") return true;
  if (target.isContentEditable) return true;
  const attr = target.getAttribute("contenteditable");
  if (attr === "" || attr === "true" || attr === "plaintext-only") return true;
  return Boolean(target.closest('[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]'));
}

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

/**
 * 데스크톱에서 Alt 키를 누르고 있는 동안 하단 중앙에 핵심 5종 그림 리본을 띄웠다가
 * 키를 떼거나 창 포커스가 벗어나면 즉시 닫는다. 입력칸 편집 중에는 열리지 않는다.
 */
export function StudioHoldShortcutRibbon() {
  const bt = useBilingual("studio.holdRibbon");
  const bindings = useSyncExternalStore(
    subscribeStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
  );
  const [holdingAlt, setHoldingAlt] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return undefined;

    const release = () => setHoldingAlt(false);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        release();
        return;
      }
      if (event.key !== "Alt") return;
      if (event.ctrlKey || event.metaKey) return;
      if (isEditableElement(event.target) || isEditableElement(document.activeElement)) {
        release();
        return;
      }
      setHoldingAlt(true);
    };

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Alt" || !event.altKey) {
        release();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      if (isEditableElement(event.target)) {
        release();
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) release();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const executeAction = useCallback(
    (spec: HoldRibbonActionSpec) => {
      setHoldingAlt(false);
      const liveBinding = findEnabledBinding(bindings, spec.commandIds);
      if (liveBinding) {
        liveBinding.execute();
        return;
      }
      findEnabledButton(spec.selectors)?.click();
    },
    [bindings],
  );

  if (!holdingAlt) return null;

  const availableSpecs = HOLD_RIBBON_SPECS.filter(
    (spec) => findEnabledBinding(bindings, spec.commandIds) !== null || findEnabledButton(spec.selectors) !== null,
  );

  if (availableSpecs.length === 0) return null;

  const labelFor = (id: HoldRibbonActionId): string => {
    switch (id) {
      case "pen":
        return bt("펜", "Pen");
      case "eraser":
        return bt("지우개", "Eraser");
      case "bubble":
        return bt("말풍선", "Bubble");
      case "undo":
        return bt("실행취소", "Undo");
      case "export":
        return bt("내보내기", "Export");
    }
  };

  const renderIcon = (id: HoldRibbonActionId) => {
    switch (id) {
      case "pen":
        return <PenTool size={16} aria-hidden="true" />;
      case "eraser":
        return <Eraser size={16} aria-hidden="true" />;
      case "bubble":
        return <MessageCircle size={16} aria-hidden="true" />;
      case "undo":
        return <Undo2 size={16} aria-hidden="true" />;
      case "export":
        return <Download size={16} aria-hidden="true" />;
    }
  };

  return (
    <div
      role="toolbar"
      aria-label={bt("Alt 단축키 빠른 리본", "Alt shortcut ribbon")}
      data-studio-hold-shortcut-ribbon="true"
      className={cn(
        "fixed bottom-16 left-1/2 z-[75] hidden -translate-x-1/2 items-center gap-1 lg:flex print:hidden",
        "rounded-xl border border-line bg-panel px-2 py-1.5 text-fg shadow-[var(--elevation-2)]",
        "transition-opacity duration-150 motion-reduce:transition-none",
      )}
    >
      <span className="px-2 text-xs font-semibold tabular-nums text-fg-3 whitespace-nowrap [word-break:keep-all]">
        Alt
      </span>
      <span className="h-5 w-px bg-line" aria-hidden="true" />
      {availableSpecs.map((spec) => {
        const label = labelFor(spec.id);
        const isExport = spec.id === "export";
        return (
          <button
            key={spec.id}
            type="button"
            data-studio-hold-ribbon-action={spec.id}
            aria-label={label}
            onClick={() => executeAction(spec)}
            className={cn(
              "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3",
              "text-xs font-semibold whitespace-nowrap [word-break:keep-all]",
              "transition-colors duration-150 motion-reduce:transition-none",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              isExport
                ? "bg-accent text-on-accent hover:bg-accent/90"
                : "text-fg hover:bg-raised",
            )}
          >
            {renderIcon(spec.id)}
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
