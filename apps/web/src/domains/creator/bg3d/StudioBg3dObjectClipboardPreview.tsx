import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import * as THREE from "three";
import { BgCustomModelMesh, BgPrimitiveMesh } from "./StudioBg3dSceneNodes";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { resolveStudioBg3dHierarchy } from "./studio-bg3d-hierarchy";
import { useStudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import type { StudioBg3dObjectClipboardPreview as Preview } from "./studio-bg3d-object-clipboard-ports";

const noop = () => {}, ignoredPick = () => false;
export function StudioBg3dObjectClipboardPreview({ preview, geometryPool }: {
  readonly preview: Preview;
  readonly geometryPool: ComponentProps<typeof BgPrimitiveMesh>["geometryPool"];
}) {
  const live = useRef(preview); live.current = preview;
  const [statuses, setStatuses] = useState<ReadonlyMap<string, string>>(new Map());
  const [cloneStatus] = useState(() => (ids: readonly string[], status: "pending" | "ready" | "failed") => {
    setStatuses((previous) => {
      if (ids.every((id) => previous.get(id) === status)) return previous;
      const next = new Map(previous); for (const id of ids) next.set(id, status); return next;
    });
  });
  const materials = useStudioBg3dMaterialRendering(preview.document.materialEditing, preview.sources, preview.attachmentHashes);
  const ready = materials.status === "ready" && preview.models.every((model) => statuses.get(model.id) === "ready");
  const error = materials.status === "failed" ? "복사한 재질 이미지를 읽지 못해 배치를 확정할 수 없어요."
    : preview.models.some((model) => statuses.get(model.id) === "failed") ? "복사한 모델의 미리보기를 만들지 못해 배치를 확정할 수 없어요." : undefined;
  useEffect(() => { live.current.ready(ready, error); return () => live.current.ready(false); }, [ready, error, preview.id]);
  const hierarchy = useMemo(() => resolveStudioBg3dHierarchy(preview.document.nodes), [preview.document]);
  const matrix = useMemo(() => new THREE.Matrix4().fromArray(preview.worldDelta), [preview.worldDelta]);
  const primitiveById = new Map(preview.primitives.map((node) => [node.id, node])), modelById = new Map(preview.models.map((node) => [node.id, node]));
  const render = (id: string): ReactNode => {
    const children = (hierarchy.childrenByParent.get(id) ?? []).map(render), primitive = primitiveById.get(id);
    if (primitive) return <BgPrimitiveMesh key={id} prim={primitive} geometryPool={geometryPool} lineArt={false} showEdges={false}
      selected={false} onSelect={noop} onSurfacePick={ignoredPick} registerRef={noop}>{children}</BgPrimitiveMesh>;
    const model = modelById.get(id); if (!model) return null;
    const entry = readStudioBg3dModelCacheEntry(preview.cache, model.modelId, preview.backend);
    return <BgCustomModelMesh key={id} instance={model} cachedRoot={entry?.root} animations={entry?.animations ?? []}
      selected={false} capturing={true} lineArt={false} targetFps={30} lodBias={1} materialRendering={materials}
      onSelect={noop} onSurfacePick={ignoredPick} registerRef={noop} registerAnimationTime={noop} registerRigBake={noop}
      onAnimationComplete={noop} onCloneStatus={cloneStatus}>{children}</BgCustomModelMesh>;
  };
  return <group ref={registerStudioBg3dCaptureExcludedObject} matrix={matrix} matrixAutoUpdate={false}>
    {hierarchy.roots.map(render)}
  </group>;
}
