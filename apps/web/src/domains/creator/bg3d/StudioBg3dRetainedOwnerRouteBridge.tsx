import { cloneElement, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from "react";

import { StudioGeneratedModelContext, type StudioGeneratedModelBridge } from "../ai/studio-generated-3d-product-bridge";
import {
  StudioDocumentLayoutContext,
  type StudioDocumentLayoutRuntime,
} from "../studio-router/studio-document-layout-context";
import {
  StudioDocumentRuntimeContext,
  type StudioDocumentRuntimeLifecycle,
} from "../studio-router/studio-document-runtime-context";
import {
  StudioLocalToolImportAuthorityContext,
  type StudioLocalToolImportAuthority,
} from "../toolchain/studio-local-tool-import-authority";

import { setStudioBg3dRoutedStartupYielded } from "../studio-cuttoon-editor/runtime/useStudioBg3dRoutedEntry";
import { StudioBg3dFloorDraftOwnerContext, type StudioBg3dFloorDraftOwner } from "./studio-bg3d-floor-draft-owner";
import {
  detachStudioBg3dRetainedOwnerRoute,
  publishStudioBg3dRetainedOwnerLease,
  studioBg3dRetainedOwnerSource,
  updateStudioBg3dRetainedOwnerLease,
  type StudioBg3dRetainedElement,
  type StudioBg3dRetainedElementProps,
} from "./studio-bg3d-retained-owner";

const BG3D_RETAINED_OWNER_NEEDED_KEY = Symbol.for("toonstudio.bg3dRetainedOwnerNeeded");

interface StudioBg3dRetainedRouteContextProps extends StudioBg3dRetainedElementProps {
  readonly element: StudioBg3dRetainedElement;
  readonly floorDraft: RefObject<StudioBg3dFloorDraftOwner | null>;
  readonly modelBridge: StudioGeneratedModelBridge | null;
  readonly authority: StudioLocalToolImportAuthority | null;
  readonly layout: StudioDocumentLayoutRuntime | null;
  readonly runtime: StudioDocumentRuntimeLifecycle | null;
}

function StudioBg3dRetainedRouteContext({
  element,
  floorDraft,
  modelBridge,
  authority,
  layout,
  runtime,
  open,
  onWebXrCleanupPendingChange,
}: StudioBg3dRetainedRouteContextProps) {
  return (
    <StudioDocumentRuntimeContext.Provider value={runtime}>
      <StudioDocumentLayoutContext.Provider value={layout}>
        <StudioLocalToolImportAuthorityContext.Provider value={authority}>
          <StudioGeneratedModelContext.Provider value={open ? modelBridge : null}>
            <StudioBg3dFloorDraftOwnerContext.Provider value={floorDraft}>
              {cloneElement(element, { open, onWebXrCleanupPendingChange })}
            </StudioBg3dFloorDraftOwnerContext.Provider>
          </StudioGeneratedModelContext.Provider>
        </StudioLocalToolImportAuthorityContext.Provider>
      </StudioDocumentLayoutContext.Provider>
    </StudioDocumentRuntimeContext.Provider>
  );
}

/** AppShell의 다른 Provider 조상 경로에서도 원래 route의 문서·권한 값을 보존한다. */
function useStudioBg3dRetainedRouteElement(
  element: StudioBg3dRetainedElement | null,
  floorDraft: RefObject<StudioBg3dFloorDraftOwner | null>,
): StudioBg3dRetainedElement | null {
  const modelBridge = useContext(StudioGeneratedModelContext);
  const authority = useContext(StudioLocalToolImportAuthorityContext);
  const layout = useContext(StudioDocumentLayoutContext);
  const runtime = useContext(StudioDocumentRuntimeContext);

  return useMemo(() => element === null ? null : (
    <StudioBg3dRetainedRouteContext
      element={element}
      modelBridge={modelBridge}
      authority={authority}
      layout={layout}
      runtime={runtime}
      floorDraft={floorDraft}
      open={element.props.open}
      onWebXrCleanupPendingChange={element.props.onWebXrCleanupPendingChange}
    />
  ), [authority, element, floorDraft, layout, modelBridge, runtime]);
}

export interface StudioBg3dRetainedOwnerRouteBridgeProps {
  readonly element: StudioBg3dRetainedElement | null;
  readonly open: boolean;
}

/**
 * Route-side publisher. Its cleanup is synchronous: it detaches authority and asks the already
 * published element to close before React removes RouteStage. The element itself remains rendered
 * by AppShell until cleanupPending returns false.
 */
export function StudioBg3dRetainedOwnerRouteBridge({
  element,
  open,
}: StudioBg3dRetainedOwnerRouteBridgeProps) {
  const floorDraft = useRef<StudioBg3dFloorDraftOwner | null>(null);
  const ownerKey = element?.key;
  const previousOwnerKey = useRef(ownerKey);
  const retainedElement = useStudioBg3dRetainedRouteElement(element, floorDraft);
  const generationRef = useRef(0);
  const elementRef = useRef(retainedElement);
  const openRef = useRef(open);
  elementRef.current = retainedElement;
  openRef.current = open;
  const ownerSnapshot = useSyncExternalStore(
    studioBg3dRetainedOwnerSource.subscribe,
    studioBg3dRetainedOwnerSource.getSnapshot,
    studioBg3dRetainedOwnerSource.getSnapshot,
  );

  useLayoutEffect(() => {
    if (generationRef.current !== 0) return;
    if (typeof window !== "undefined") {
      (globalThis as Record<symbol, boolean>)[BG3D_RETAINED_OWNER_NEEDED_KEY] = true;
      window.dispatchEvent(new Event("toonstudio:bg3d-retained-owner-needed"));
    }
    const generation = publishStudioBg3dRetainedOwnerLease({
      element: elementRef.current,
      logicalOpen: openRef.current,
    });
    if (generation === null) return;
    generationRef.current = generation;
  }, [ownerSnapshot]);

  useLayoutEffect(() => () => {
    const generation = generationRef.current;
    generationRef.current = 0;
    if (generation !== 0) detachStudioBg3dRetainedOwnerRoute(generation);
  }, []);

  const wasOpenRef = useRef(open);
  useLayoutEffect(() => {
    // 열려 있는 동안 원고가 바뀌거나 원본이 사라진 경우에만 교체 전 편집기에 보관 기회를 준다.
    const previous = floorDraft.current;
    if (wasOpenRef.current && open && previous && previous.key === previousOwnerKey.current && previous.key !== ownerKey
      && generationRef.current === studioBg3dRetainedOwnerSource.getSnapshot().generation) {
      floorDraft.current = null;
      previous.preserve();
    }
    previousOwnerKey.current = ownerKey;
    if (wasOpenRef.current && !open) {
      setStudioBg3dRoutedStartupYielded(true);
    } else if (!wasOpenRef.current && open) {
      setStudioBg3dRoutedStartupYielded(false);
    }
    wasOpenRef.current = open;
    updateStudioBg3dRetainedOwnerLease(generationRef.current, {
      element: retainedElement,
      logicalOpen: open,
    });
  }, [retainedElement, open, ownerKey]);

  return null;
}
