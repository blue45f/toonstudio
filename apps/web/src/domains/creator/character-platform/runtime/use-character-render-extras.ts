import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Object3D } from "three";

import { CharacterMaterialOverrideRuntime } from "./character-material-override-runtime";
import { CharacterGeometryStrokeThreeRuntime, type CharacterGeometryRuntimeResult } from "./character-geometry-stroke-three-runtime";

import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

export interface CharacterRenderExtrasState {
  readonly supported: boolean;
  readonly status: "idle" | "building" | "ready" | "error";
  readonly error: string | null;
  readonly warnings: readonly string[];
  readonly materialCount: number;
  readonly strokeCount: number;
  readonly retry: () => void;
}

function modelRoot(h: StudioVrmPoserHost): Object3D | null {
  const vrm: unknown = h.vrm;
  if (typeof vrm !== "object" || vrm === null) return null;
  const scene: unknown = Reflect.get(vrm, "scene");
  return scene instanceof Object3D ? scene : null;
}

export function useCharacterRenderExtras({ h, document, enabled = true }: {
  readonly h: StudioVrmPoserHost; readonly document: CharacterDocumentV3; readonly enabled?: boolean;
}): CharacterRenderExtrasState {
  const root = enabled && h.status === "ready" ? modelRoot(h) : null;
  const [retryRevision, setRetryRevision] = useState(0);
  const runtimeRef = useRef<{
    materials: CharacterMaterialOverrideRuntime;
    geometry: CharacterGeometryStrokeThreeRuntime;
    built?: { key: symbol; result: CharacterGeometryRuntimeResult };
    applied?: symbol;
  } | null>(null);
  const invalidateRef = h.texturePaintInvalidateRef;
  const captureOperationRef = h.captureOperationRef;
  // 세대 표시만 상태에 남긴다. 이전 모델 루트나 입체선 전체를 문자열로 보관하지 않는다.
  const geometry = useMemo(() => ({
    key: Symbol(), root, invalidateRef, captureOperationRef, retryRevision,
    model: document.model.assetId, strokes: document.geometryStrokes,
  }), [root, invalidateRef, captureOperationRef, retryRevision, document.model.assetId, document.geometryStrokes]);
  const appearance = useMemo(() => ({
    key: Symbol(), geometry: geometry.key, colors: document.look.colors, overrides: document.look.materialOverrides,
    groomMaterials: document.groom.groups.map((group) => group.materialId),
  }), [geometry.key, document.look.colors, document.look.materialOverrides, document.groom]);
  const [state, setState] = useState<Omit<CharacterRenderExtrasState, "retry" | "supported"> & { key: symbol } | null>(null);
  // 워커가 끝난 시점에 가장 최근에 확정된 렌더의 재질을 바로 입힌다. 색이 바뀌어도 입체선을 다시 요청하지 않는다.
  const applyMaterials = useEffectEvent(() => {
    const runtime = runtimeRef.current;
    if (!runtime?.built || runtime.built.key !== appearance.geometry || runtime.applied === appearance.key) return;
    const { result } = runtime.built;
    try {
      const applied = runtime.materials.update(appearance.overrides, appearance.groomMaterials);
      invalidateRef?.current?.();
      runtime.applied = appearance.key;
      setState({ key: appearance.key, status: "ready", error: null, warnings: [...result.warnings, ...applied.warnings],
        materialCount: applied.materialCount, strokeCount: result.strokeCount });
    } catch (error) {
      setState({ key: appearance.key, status: "error", warnings: [], materialCount: 0, strokeCount: 0,
        error: error instanceof Error ? error.message : "재질·입체선 표시를 복원하지 못했어요." });
    }
  });
  useEffect(() => {
    if (!root) return;
    const runtime = { materials: new CharacterMaterialOverrideRuntime(root, () => captureOperationRef?.current != null),
      geometry: new CharacterGeometryStrokeThreeRuntime(root, () => invalidateRef?.current?.()) };
    runtimeRef.current = runtime;
    return () => {
      runtime.materials.dispose();
      runtime.geometry.dispose();
      if (runtimeRef.current === runtime) runtimeRef.current = null;
    };
  }, [root, invalidateRef, captureOperationRef]);
  useEffect(() => {
    const runtime = runtimeRef.current;
    if (!runtime || !root) return;
    let current = true;
    void runtime.geometry.update(geometry.strokes).then((result) => {
      if (!current || result.status !== "ready") return;
      runtime.built = { key: geometry.key, result };
      applyMaterials();
    }).catch((error: unknown) => {
      if (current) setState({ key: geometry.key, status: "error", warnings: [], materialCount: 0, strokeCount: 0,
        error: error instanceof Error ? error.message : "재질·입체선 표시를 복원하지 못했어요." });
    });
    return () => { current = false; };
  }, [root, geometry]);
  useEffect(() => { applyMaterials(); }, [appearance]);
  const retry = useCallback(() => setRetryRevision((revision) => revision + 1), []);
  const current = state?.key === appearance.key || state?.key === geometry.key ? state : null;
  return { status: !root ? "idle" : current?.status ?? "building", error: current?.error ?? null,
    warnings: current?.warnings ?? [], materialCount: current?.materialCount ?? 0,
    strokeCount: current?.strokeCount ?? 0, supported: root !== null, retry };
}
