import { useCallback, useEffect, useRef } from "react";

import type { StudioUiDensityMode } from "../studio-ui-density";
import { resolveCoreActionProjection } from "./studio-core-action-spec";

export interface UseStudioProgressiveDisclosureOptions {
  readonly uiDensityMode: StudioUiDensityMode;
  readonly isDrawingStroke?: boolean;
  readonly disclosureShortcut?: "Backquote" | "Alt+Backquote";
  readonly onChangeDensity: (mode: StudioUiDensityMode) => void;
  readonly onOpenCommandSearch?: () => void;
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
}

/**
 * 1-클릭 전문가 모드(`full` <-> `simple`) 점진적 공개 훅.
 * 백틱(`) 단축키로 즉시 전환하며, 펜 스트로크 중에는 화면 점프를 막기 위해 획 종료 후 적용한다.
 */
export function useStudioProgressiveDisclosure(options: UseStudioProgressiveDisclosureOptions) {
  const pendingToggleRef = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const isProExpanded = options.uiDensityMode === "full";
  const projection = resolveCoreActionProjection(options.uiDensityMode);

  const toggleProDisclosure = useCallback(() => {
    const cur = optionsRef.current;
    if (cur.isDrawingStroke) {
      pendingToggleRef.current = true;
      return;
    }
    const next: StudioUiDensityMode = cur.uiDensityMode === "full" ? "simple" : "full";
    cur.onChangeDensity(next);
  }, []);

  useEffect(() => {
    if (!options.isDrawingStroke && pendingToggleRef.current) {
      pendingToggleRef.current = false;
      const next: StudioUiDensityMode = optionsRef.current.uiDensityMode === "full" ? "simple" : "full";
      optionsRef.current.onChangeDensity(next);
    }
  }, [options.isDrawingStroke]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditableKeyboardTarget(event.target)) return;
      const expectedAlt = (optionsRef.current.disclosureShortcut ?? "Backquote") === "Alt+Backquote";
      if (event.code === "Backquote" && !event.metaKey && !event.ctrlKey && event.altKey === expectedAlt) {
        event.preventDefault();
        toggleProDisclosure();
        return;
      }
      if ((event.key === "F1" || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) && optionsRef.current.onOpenCommandSearch) {
        event.preventDefault();
        optionsRef.current.onOpenCommandSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleProDisclosure]);

  return {
    isProExpanded,
    projection,
    toggleProDisclosure,
  };
}
