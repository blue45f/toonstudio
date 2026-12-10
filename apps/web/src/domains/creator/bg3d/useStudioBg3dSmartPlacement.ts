import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import type { Object3D } from "three";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { createStudioBg3dSmartPlacementInput } from "./studio-bg3d-smart-placement-input";
import { StudioBg3dSmartPlacementController } from "./studio-bg3d-smart-placement-controller";
import { createStudioBg3dSmartPlacementPreview } from "./studio-bg3d-smart-placement-preview";
import { applyStudioBg3dSmartPlacementSelection, prepareStudioBg3dSmartPlacementSelection } from "./studio-bg3d-smart-placement-selection";
import type { StudioBg3dSelectedPlacementPreview } from "./StudioBg3dSmartPlacementPreview";
import type { StudioBg3dPlacementSessionState } from "./studio-bg3d-placement-session";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

interface StudioBg3dSmartPlacementInput {
  readonly open: boolean;
  readonly sessionKey: string;
  readonly blockedReason: string | null;
  /** 선택 배치 진입만 검사한다. 클립보드가 소유한 generic 확정의 busy와 분리한다. */
  selectionBlocked?(): boolean;
  readonly selectedIds: ReadonlySet<string>;
  readonly sessionRef: { current: StudioBg3dPlacementSessionState };
  readonly sourceRef: RefObject<StudioBg3dCanonicalDocumentSnapshot>;
  readonly viewportRef: RefObject<HTMLElement | null> & { subscribe?(listener: () => void): () => void };
  readonly scopeRef: RefObject<HTMLElement | null>;
  readonly objectsRef: RefObject<ReadonlyMap<string, Object3D>>;
  readonly canonicalRevision: number;
  readDocument(): StudioBg3dSceneDocument | null;
  publishSession(session: StudioBg3dPlacementSessionState): void;
  beforeBegin(): void;
  commit(before: StudioBg3dCanonicalDocumentSnapshot, after: Omit<StudioBg3dCanonicalDocumentSnapshot, "revision">): void;
  setError(message: string | null): void;
}

const emptyViewportCleanup = () => undefined;

export function useStudioBg3dSmartPlacement(input: StudioBg3dSmartPlacementInput) {
  const bt = useBilingual("StudioBg3dSmartPlacement");
  const live = useRef(input); live.current = input;
  const subscribeViewport = useCallback((listener: () => void) => input.viewportRef.subscribe?.(listener) ?? emptyViewportCleanup, [input.viewportRef]);
  const viewport = useSyncExternalStore(subscribeViewport, () => input.viewportRef.current, () => null);
  const [preview, setPreview] = useState<StudioBg3dSelectedPlacementPreview | null>(null);
  const [controller] = useState(() => new StudioBg3dSmartPlacementController({
    blocked: () => !live.current.open || live.current.blockedReason !== null,
    beforeBegin: () => live.current.beforeBegin(),
    readSession: () => live.current.sessionRef.current,
    publishSession: session => live.current.publishSession(session),
    reportError: message => live.current.setError(message),
  }));
  const beginSelection = (): boolean => {
    const h = live.current; if (!h.open || h.blockedReason || h.selectionBlocked?.() || controller.active || h.sessionRef.current.phase === "preview") return false;
    const before = h.sourceRef.current, document = h.readDocument(); if (!document) return false;
    let ownedSource = before;
    let source: ReturnType<typeof createStudioBg3dSmartPlacementPreview> | null = null;
    try {
      const selection = prepareStudioBg3dSmartPlacementSelection(document, h.selectedIds, h.objectsRef.current);
      const owned = createStudioBg3dSmartPlacementPreview(selection.sources, document.budgets.complexity); source = owned;
      const isCurrent = () => live.current.open && live.current.sessionKey === h.sessionKey && live.current.sourceRef.current === ownedSource
        && selection.rootIds.every((id, index) => live.current.objectsRef.current.get(id) === selection.sources[index]);
      const started = controller.begin({ placementId: `selection-${before.revision}`, sourceKind: "scene", label: `${selection.rootIds.length}개 선택 객체`,
        bounds: selection.bounds, excludedNodeIds: selection.subtreeIds, repeatable: false, isCurrent,
        preview(transform) {
          if (!selection.plan(transform)) { live.current.setError("부모의 배율 때문에 이 회전을 정본 변환으로 보존할 수 없어요. 다른 면이나 각도를 사용해 주세요."); return false; }
          setPreview({ source: owned, transform }); return true;
        },
        commit(transform, { signal }) {
          if (signal.aborted || !isCurrent()) return false;
          const transforms = selection.plan(transform), after = transforms && applyStudioBg3dSmartPlacementSelection(before, document, transforms);
          if (!after) { live.current.setError("선택한 객체를 원본 계층과 크기 그대로 저장할 수 없어 배치를 확정하지 않았어요."); return false; }
          live.current.commit({ ...before, document }, after); ownedSource = live.current.sourceRef.current;
          setPreview(null); live.current.setError(null); return true;
        },
        cancel() { setPreview(current => current?.source === owned ? null : current); },
      });
      if (!started) owned.dispose(); return started;
    } catch (error) {
      source?.dispose(); h.setError(error instanceof Error ? error.message : "스마트 배치 미리보기를 준비하지 못했어요."); return false;
    }
  };
  const beginRef = useRef(beginSelection); beginRef.current = beginSelection;
  useEffect(() => () => { controller.cancel(); }, [controller, input.open, input.sessionKey]);
  useEffect(() => { controller.reconcile(); }, [controller, input.canonicalRevision]);
  const previewSource = preview?.source;
  useEffect(() => () => previewSource?.dispose(), [previewSource]);
  useEffect(() => {
    const scope = input.scopeRef.current;
    if (!input.open || !viewport || !scope) return;
    const handlers = createStudioBg3dSmartPlacementInput({ viewport, scope, active: () => live.current.sessionRef.current.phase === "preview", begin: () => beginRef.current() });
    viewport.addEventListener("pointerenter", handlers.enter); viewport.addEventListener("pointerleave", handlers.leave);
    window.addEventListener("pointerdown", handlers.pointerdown, true); window.addEventListener("keydown", handlers.keydown, true);
    return () => { viewport.removeEventListener("pointerenter", handlers.enter); viewport.removeEventListener("pointerleave", handlers.leave);
      window.removeEventListener("pointerdown", handlers.pointerdown, true); window.removeEventListener("keydown", handlers.keydown, true); };
  }, [input.open, input.scopeRef, viewport]);
  return { controller, preview, beginSelection, viewportLabel: bt("3D 배경 조작 뷰포트", "3D background editing viewport"),
    disabledReason: input.blockedReason ?? (input.selectionBlocked?.()
      ? bt("현재 장면 작업이 끝난 뒤 스마트 배치를 시작해 주세요.", "Finish the current scene operation before starting smart placement.")
      : input.selectedIds.size === 0 ? bt("배치할 객체를 선택해 주세요.", "Select an object to place.") : null) };
}
