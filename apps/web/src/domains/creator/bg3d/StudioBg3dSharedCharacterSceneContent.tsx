import { Suspense, type RefObject } from "react";
import type { Group } from "three";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { registerStudioBg3dPreviewCharacterGroup } from "./studio-bg3d-capture-exclusion";

import type { StudioBg3dSharedCharacterGroundingResult } from "./studio-bg3d-shared-character-grounding";
import type { StageVrmHeldProp } from "./studio-stage-vrm-held-prop";
import type {
  StudioShared3dCharacterRuntimeStatus,
  StudioShared3dCharacterSource,
} from "../workspace/shared-3d-scene-bridge";

const LazyStudioBg3dSharedVrmCharacter = lazyRetry(() => import("./StudioBg3dSharedVrmCharacter"), "StudioBg3dSharedVrmCharacter");
const LazyStudioBg3dSharedCharacterContactShadow = lazyRetry(() => import("./StudioBg3dSharedCharacterContactShadow"), "StudioBg3dSharedCharacterContactShadow");

export function StudioBg3dSharedCharacterSceneContent({
  characters,
  heldProps,
  capturing,
  includeInCapture,
  contactShadows,
  groundingResults,
  onGrounding,
  onSelect,
  onStatus,
  selectedElementId,
  selectedGroupRef,
  painting,
  surfaceRevision,
}: {
  characters: readonly StudioShared3dCharacterSource[];
  heldProps?: ReadonlyMap<string, StageVrmHeldProp>;
  capturing?: boolean;
  includeInCapture: boolean;
  contactShadows: "all" | "background" | "off";
  groundingResults: Readonly<Record<string, StudioBg3dSharedCharacterGroundingResult>>;
  onGrounding: (
    runtimeKey: string,
    result: StudioBg3dSharedCharacterGroundingResult | null,
  ) => void;
  onSelect: (elementId: string) => void;
  onStatus: (runtimeKey: string, status: StudioShared3dCharacterRuntimeStatus) => void;
  selectedElementId: string | null;
  selectedGroupRef?: RefObject<Group | null>;
  painting?: boolean;
  surfaceRevision: string;
}) {
  function groupRef(source: StudioShared3dCharacterSource, exclude: boolean) {
    const register = exclude ? registerStudioBg3dPreviewCharacterGroup : undefined;
    if (!selectedGroupRef || source.elementId !== selectedElementId) return register;
    return (group: Group | null) => {
      if (!group) return;
      selectedGroupRef.current = group;
      const release = register?.(group);
      return () => {
        release?.();
        if (selectedGroupRef.current === group) selectedGroupRef.current = null;
      };
    };
  }
  return characters.map((source) => (
    <Suspense key={source.modelRuntimeKey} fallback={null}>
      <group
        ref={!includeInCapture || source.compatibility.previewOmissions.length > 0
          ? groupRef(source, true)
          : groupRef(source, false)}
      >
        {(contactShadows === "all" || (contactShadows === "background"
          && onBackground(groundingResults[source.runtimeKey]))) && (
          <Suspense fallback={null}>
            <LazyStudioBg3dSharedCharacterContactShadow
              source={source}
              grounding={groundingResults[source.runtimeKey]}
            />
          </Suspense>
        )}
        <LazyStudioBg3dSharedVrmCharacter
          source={source}
          heldProp={heldProps?.get(source.elementId)}
          capturing={capturing}
          surfaceRevision={surfaceRevision}
          selected={source.elementId === selectedElementId}
          onSelect={onSelect}
          painting={painting}
          onStatus={onStatus}
          onGrounding={onGrounding}
        />
      </group>
    </Suspense>
  ));
}

function onBackground(result: StudioBg3dSharedCharacterGroundingResult | undefined) {
  return result?.ok && result.receipt.surface.source === "background-surface";
}
