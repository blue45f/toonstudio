import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { StudioBrushR8GrainHydrator } from "../../brush/studio-brush-r8-grain-hydrator";
import { StudioLazyFilterMaskSurfaceHydrator } from "../../filter/studio-filter-mask-surface-hydrator-lazy";
import { StudioWorkAssetAdmissionCoordinator } from "../../project/work-asset-admission";
import { StudioWorkAssetHydrator } from "../../project/work-asset-hydrator";

import type { StudioWorkAssetSceneReference } from "../../project/work-asset-render-projection";

/** Resource hydration owners and their low-frequency observable revisions. */
export function useStudioHydrationRuntime() {
  const [studioBrushR8GrainHydrator] = useState(
    () => new StudioBrushR8GrainHydrator(),
  );
  const studioBrushR8GrainHydrationRevision = useSyncExternalStore(
    studioBrushR8GrainHydrator.subscribe,
    studioBrushR8GrainHydrator.getVersion,
    studioBrushR8GrainHydrator.getVersion,
  );
  const [studioWorkAssetHydrator] = useState(
    () => new StudioWorkAssetHydrator(null),
  );
  const [studioFilterMaskSurfaceHydrator] = useState(
    () => new StudioLazyFilterMaskSurfaceHydrator(),
  );
  const [studioWorkAssetAdmissionCoordinator] = useState(
    () => new StudioWorkAssetAdmissionCoordinator(),
  );
  const studioWorkAssetHydrationRevision = useSyncExternalStore(
    studioWorkAssetHydrator.subscribe,
    studioWorkAssetHydrator.getVersion,
    studioWorkAssetHydrator.getVersion,
  );
  const studioFilterMaskHydrationRevision = useSyncExternalStore(
    studioFilterMaskSurfaceHydrator.subscribe,
    studioFilterMaskSurfaceHydrator.getVersion,
    studioFilterMaskSurfaceHydrator.getVersion,
  );
  const [studioWorkAssetReferences, setStudioWorkAssetReferences] =
    useState<StudioWorkAssetSceneReference[]>([]);
  const [studioWorkAssetLimitExceeded, setStudioWorkAssetLimitExceeded] = useState(false);

  const lifetime = useRef({ generation: 0 });
  useLayoutEffect(() => {
    const owner = lifetime.current;
    const mounted = ++owner.generation;
    return () => queueMicrotask(() => {
      // 같은 인스턴스에서 효과만 재설정한 경우 기존 작품의 승인된 리소스를 계속 사용한다.
      if (owner.generation !== mounted) return;
      studioBrushR8GrainHydrator.dispose();
      studioFilterMaskSurfaceHydrator.dispose();
      studioWorkAssetAdmissionCoordinator.dispose();
      studioWorkAssetHydrator.dispose();
    });
  }, [
    studioBrushR8GrainHydrator,
    studioFilterMaskSurfaceHydrator,
    studioWorkAssetAdmissionCoordinator,
    studioWorkAssetHydrator,
  ]);

  return {
    setStudioWorkAssetLimitExceeded,
    setStudioWorkAssetReferences,
    studioBrushR8GrainHydrationRevision,
    studioBrushR8GrainHydrator,
    studioFilterMaskHydrationRevision,
    studioFilterMaskSurfaceHydrator,
    studioWorkAssetAdmissionCoordinator,
    studioWorkAssetHydrationRevision,
    studioWorkAssetHydrator,
    studioWorkAssetLimitExceeded,
    studioWorkAssetReferences,
  } as const;
}
