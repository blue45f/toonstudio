import { applyStudioBg3dMaterialUvTransform } from "./studio-bg3d-material-uv-runtime";
/** 재질 교체 → 표면 페인트 → 선화 순서와 역순 정리를 viewport·캡처의 동일 메시에서 보장한다. */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import type { BgCustomModelInstance, StudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { applyStudioBg3dMissingTextureOverridesToClone, type StudioBg3dInstanceMissingTextureState } from "./studio-bg3d-glb-missing-textures";
import { collectStudioBg3dGlbTexturePaintTargets, applyStudioBg3dGlbTexturePaint } from "./studio-bg3d-glb-texture-paint-three";
import { createStudioBg3dPrimitiveEditLineArtAdapter } from "./studio-bg3d-primitive-edit-material-runtime";
import type { StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import { installStudioBg3dAlphaShadows } from "./studio-bg3d-alpha-shadows";
import { attachStageConeStand, shouldShowStageConeStand } from "./studio-stage-cone-stand";
import { attachStageDisplayDetails } from "./studio-stage-display-details";

export function useStudioBg3dModelSurfaceMaterials(input: {
  readonly clone: StudioBg3dEditableThreeClone | null;
  readonly sourceRoot: THREE.Object3D | undefined;
  readonly instance: BgCustomModelInstance;
  readonly coneStandWorld?: THREE.Matrix4 | null;
  readonly rendering?: StudioBg3dMaterialRendering;
  readonly missingTextures?: StudioBg3dInstanceMissingTextureState;
  readonly lineArt?: boolean;
  readonly renderer?: THREE.WebGLRenderer;
}): "pending" | "ready" | "failed" {
  const { clone, sourceRoot, rendering, missingTextures, lineArt, renderer } = input;
  const { id, modelId, materialOverride, materialSlots, modelTexturePaint } = input.instance;
  const hash = rendering?.attachmentHashes.get(modelId);
  const showConeStand = shouldShowStageConeStand(hash, input.instance, input.coneStandWorld);
  const status = rendering?.status, editing = rendering?.editing;
  // 연결할 표면이 없는 모델은 다른 모델의 원본 목록이나 이미지의 교체에 의존하지 않는다.
  const sources = editing || materialSlots ? rendering?.sources : undefined;
  const images = editing || materialSlots ? rendering?.images : undefined;
  const materialToken = useMemo(() => ({
    clone, sourceRoot, id, modelId, materialOverride, materialSlots, hash, status, editing, sources, images, missingTextures, lineArt, renderer,
    showConeStand,
  }), [clone, sourceRoot, id, modelId, materialOverride, materialSlots, hash, status, editing, sources, images, missingTextures, lineArt, renderer,
    showConeStand]);
  const token = useMemo(() => ({ materialToken, modelTexturePaint }), [materialToken, modelTexturePaint]);
  const active = useRef<{
    materialToken: typeof materialToken;
    paint?: ReturnType<typeof applyStudioBg3dGlbTexturePaint>;
    dispose: () => void;
  } | null>(null);
  // 같은 복제본의 그림을 교체하는 동안에는 직전 표면을 보여 준다. 새 그림이 준비되기 전에는
  // 아래의 token이 달라져 캡처는 대기한다. 원본·세션·렌더러가 바뀌면 즉시 정리한다.
  useLayoutEffect(() => () => {
    active.current?.dispose();
    active.current = null;
  }, [clone, sourceRoot, id, modelId, hash, renderer]);
  const [receipt, setReceipt] = useState<{ token: object; status: "ready" | "failed" } | null>(null);
  useLayoutEffect(() => {
    const { materialToken, modelTexturePaint } = token;
    const { clone, sourceRoot, id, materialOverride, materialSlots, hash, status, editing, sources, images, missingTextures, lineArt, renderer } = materialToken;
    if (!clone || !sourceRoot) return;
    if (status === "pending") {
      const previous = active.current;
      if (previous?.materialToken.sources && previous.materialToken.sources !== sources) {
        previous.dispose();
        active.current = null;
      }
      return;
    }
    const cleanup: (() => void)[] = [];
    const dispose = () => { for (const release of cleanup.splice(0).reverse()) release(); };
    try {
      const current = active.current;
      if (current) {
        if (current.materialToken === materialToken && current.paint?.update?.(modelTexturePaint)) {
          setReceipt({ token, status: "ready" });
          return;
        }
        current.dispose();
        active.current = null;
      }
      if (status === "failed") throw new Error("재질 이미지 준비 실패");
      clone.applyMaterialOverride(materialOverride);
      applyStudioBg3dMissingTextureOverridesToClone(clone.root, missingTextures);
      let editedSurface = false;
      if (editing || materialSlots) {
        if (!sources || !images || !hash) throw new Error("재질 원본 연결 누락");
        const application = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot, attachmentHash: hash, instance: { id, materialOverride },
          bindings: materialSlots, editing, sources, images });
        editedSurface = application.appliedSlots > 0;
        cleanup.push(() => application.dispose());
      }
      cleanup.push(applyStudioBg3dMaterialUvTransform(clone.root, materialOverride?.uvTransform));
      let paint: ReturnType<typeof applyStudioBg3dGlbTexturePaint> | undefined;
      if (modelTexturePaint) {
        const collection = collectStudioBg3dGlbTexturePaintTargets(clone.root);
        const application = applyStudioBg3dGlbTexturePaint(collection.targets, modelTexturePaint, { renderer });
        paint = application;
        cleanup.push(() => application.dispose());
        if (modelTexturePaint.targets.some((target) => !application.appliedTargetKeys.includes(target.targetKey))) throw new Error("표면 페인트를 모두 적용하지 못했어요.");
      }
      // 사용자 재질 슬롯과 채색 대상은 원본 GLB에만 연결한다.
      if (materialToken.showConeStand) cleanup.push(attachStageConeStand(clone.root));
      const release = attachStageDisplayDetails(clone.root, hash,
        materialOverride || modelTexturePaint ? "whole" : editedSurface ? "surfaces" : "none");
      if (release) cleanup.push(release);
      const lineAdapter = createStudioBg3dPrimitiveEditLineArtAdapter(clone.root);
      cleanup.push(() => lineAdapter.dispose());
      lineAdapter.setEnabled(lineArt === true);
      cleanup.push(installStudioBg3dAlphaShadows(clone.root));
      active.current = { materialToken, paint, dispose };
      setReceipt({ token, status: "ready" });
    } catch {
      active.current?.dispose();
      active.current = null;
      dispose();
      setReceipt({ token, status: "failed" });
    }
  }, [token]);
  return receipt?.token === token ? receipt.status : "pending";
}
