import { useEffect, useEffectEvent, useRef, type MutableRefObject } from "react";

import type { DrawMode, Tool } from "../workspace/editor-tool-model";
import {
  readStudioExactResumeContext,
  type StudioExactResumeContextV1,
  type StudioExactResumeStorage,
} from "../workspace/exact-resume-context";
import type { StudioRememberedPrimaryTool } from "../workspace/initial-primary-tool";

export interface StudioDocumentScopedInitialToolInput {
  readonly projectId: string | null;
  readonly documentId: string | null;
  readonly focus: string | null;
  readonly hasAutosave: boolean;
  readonly rememberedPrimaryTool: StudioRememberedPrimaryTool | null;
  readonly requestedPrimaryTool: StudioRememberedPrimaryTool | null;
  readonly storage: StudioExactResumeStorage | null;
}

export interface StudioDocumentScopedInitialToolDecision {
  readonly savedDocumentContext: StudioExactResumeContextV1 | null;
  readonly rememberedPrimaryTool: StudioRememberedPrimaryTool | null;
  readonly requestedPrimaryTool: StudioRememberedPrimaryTool | null;
  /**
   * Feeds `resolveStudioInitialPrimaryTool` only: `true` opens on the selection tool. Content on the
   * page is not a reason to — a first drag with an un-chosen selection tool moves a whole layer and
   * autosaves it. It is `true` only while restoring this document's own saved context.
   */
  readonly hasExistingContent: boolean;
}

function defaultBrowserStorage(): StudioExactResumeStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Distinguishes returning to an existing canonical document from starting a brand-new document:
 * - Existing document with saved exact-resume context (and no focus override): preserves its own
 *   per-document tool/drawMode instead of letting another project's global `rememberedPrimaryTool`
 *   or initial creation `?startTool=` query clobber it during boot.
 * - Brand-new canonical document (no saved exact-resume context and no autosave): isolates it from
 *   any previous project's global `rememberedPrimaryTool` so new documents never inherit stale tools.
 * - Anything else (an existing document without its own saved context): the user's remembered
 *   primary tool decides; with no memory it opens with the pen, never an un-chosen selection tool.
 */
export function resolveStudioDocumentScopedInitialToolDecision(
  input: StudioDocumentScopedInitialToolInput,
): StudioDocumentScopedInitialToolDecision {
  const {
    projectId,
    documentId,
    focus,
    hasAutosave,
    rememberedPrimaryTool,
    requestedPrimaryTool,
    storage,
  } = input;

  if (projectId && documentId) {
    const saved = storage
      ? readStudioExactResumeContext(storage, projectId, documentId)
      : null;
    if (saved && !focus) {
      return {
        savedDocumentContext: saved,
        rememberedPrimaryTool: null,
        requestedPrimaryTool: null,
        hasExistingContent: true,
      };
    }
    if (!saved && !hasAutosave) {
      return {
        savedDocumentContext: null,
        rememberedPrimaryTool: null,
        requestedPrimaryTool,
        hasExistingContent: false,
      };
    }
  }

  // Reopening a document with content but no tool memory (no per-document context, no tool the
  // user picked by hand) opens with the pen, like a new page. A remembered `select` still wins
  // inside `resolveStudioInitialPrimaryTool`, so a deliberate choice is kept.
  return {
    savedDocumentContext: null,
    rememberedPrimaryTool,
    requestedPrimaryTool,
    hasExistingContent: false,
  };
}

function markPrimaryToolActivated(ref: MutableRefObject<boolean>): void {
  ref.current = true;
}

export function useStudioDocumentScopedInitialToolSync(input: {
  readonly projectId: string | null;
  readonly documentId: string | null;
  readonly focus: string | null;
  readonly autosaveChecked: boolean;
  readonly hasAutosave: boolean;
  /** Accepted for the editor host's call shape; page content no longer picks the first tool. */
  readonly hasElements: boolean;
  readonly workHydrated: boolean;
  readonly rememberedPrimaryTool: StudioRememberedPrimaryTool | null;
  readonly requestedPrimaryTool: StudioRememberedPrimaryTool | null;
  readonly primaryToolActivatedRef: MutableRefObject<boolean>;
  readonly activateRequestedTool: (tool: StudioRememberedPrimaryTool) => void;
  readonly setTool: (tool: Tool) => void;
  readonly setDrawMode: (mode: DrawMode) => void;
}): StudioDocumentScopedInitialToolDecision {
  const {
    projectId,
    documentId,
    focus,
    hasAutosave,
    autosaveChecked,
    workHydrated,
    rememberedPrimaryTool,
    requestedPrimaryTool,
    primaryToolActivatedRef,
    setTool,
    setDrawMode,
  } = input;

  const decision = resolveStudioDocumentScopedInitialToolDecision({
    projectId,
    documentId,
    focus,
    hasAutosave,
    rememberedPrimaryTool,
    requestedPrimaryTool,
    storage: defaultBrowserStorage(),
  });

  useEffect(() => {
    if (!autosaveChecked || !workHydrated) return;
    if (primaryToolActivatedRef.current) return;
    const saved = decision.savedDocumentContext;
    if (!saved) return;
    markPrimaryToolActivated(primaryToolActivatedRef);
    setTool(saved.tool);
    setDrawMode(saved.drawMode);
  }, [
    autosaveChecked,
    decision.savedDocumentContext,
    primaryToolActivatedRef,
    setDrawMode,
    setTool,
    workHydrated,
  ]);

  // 같은 원고의 모드 전환은 새 도구 명령이다. 최초 복원이나 room 갱신은 수동 선택을 덮지 않는다.
  const lastRequested = useRef(requestedPrimaryTool);
  const activate = useEffectEvent((tool: StudioRememberedPrimaryTool) => input.activateRequestedTool(tool));
  useEffect(() => {
    if (requestedPrimaryTool === lastRequested.current) return;
    lastRequested.current = requestedPrimaryTool;
    if (requestedPrimaryTool) activate(requestedPrimaryTool);
  }, [requestedPrimaryTool]);
  return decision;
}
