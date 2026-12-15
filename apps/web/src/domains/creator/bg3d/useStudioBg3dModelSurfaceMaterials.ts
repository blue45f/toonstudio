import { applyStudioBg3dMaterialUvTransform } from "./studio-bg3d-material-uv-runtime";
/** 재질 교체 → 표면 페인트 → 선화 순서와 역순 정리를 viewport·캡처의 동일 메시에서 보장한다. */
import { useLayoutEffect, useMemo, useState } from "react";
import type * as THREE from "three";
import type { BgCustomModelInstance, StudioBg3dEditableThreeClone } from "../workspace/background-3d-model";
import { applyStudioBg3dSurfaceMaterials } from "./studio-bg3d-material-application";
import { applyStudioBg3dMissingTextureOverridesToClone, type StudioBg3dInstanceMissingTextureState } from "./studio-bg3d-glb-missing-textures";
import { collectStudioBg3dGlbTexturePaintTargets, applyStudioBg3dGlbTexturePaint } from "./studio-bg3d-glb-texture-paint-three";
import { createStudioBg3dPrimitiveEditLineArtAdapter } from "./studio-bg3d-primitive-edit-material-runtime";
import type { StudioBg3dMaterialRendering } from "./useStudioBg3dMaterialRendering";
import { installStudioBg3dAlphaShadows } from "./studio-bg3d-alpha-shadows";

export function useStudioBg3dModelSurfaceMaterials(input: {
  readonly clone: StudioBg3dEditableThreeClone | null;
  readonly sourceRoot: THREE.Object3D | undefined;
  readonly instance: BgCustomModelInstance;
  readonly rendering?: StudioBg3dMaterialRendering;
  readonly missingTextures?: StudioBg3dInstanceMissingTextureState;
  readonly lineArt?: boolean;
}): "pending" | "ready" | "failed" {
  const { clone, sourceRoot, rendering, missingTextures, lineArt } = input;
  const { id, modelId, materialOverride, materialSlots, modelTexturePaint } = input.instance;
  const token = useMemo(() => ({ clone, sourceRoot, id, modelId, materialOverride, materialSlots, modelTexturePaint, rendering, missingTextures, lineArt }),
    [clone, sourceRoot, id, modelId, materialOverride, materialSlots, modelTexturePaint, rendering, missingTextures, lineArt]);
  const [receipt, setReceipt] = useState<{ token: object; status: "ready" | "failed" } | null>(null);
  useLayoutEffect(() => {
    if (!clone || !sourceRoot || rendering?.status === "pending") return;
    const cleanup: (() => void)[] = [];
    const dispose = () => { for (const release of cleanup.splice(0).reverse()) release(); };
    try {
      if (rendering?.status === "failed") throw new Error("재질 이미지 준비 실패");
      clone.applyMaterialOverride(materialOverride);
      applyStudioBg3dMissingTextureOverridesToClone(clone.root, missingTextures);
      if (rendering?.editing || materialSlots) {
        const hash = rendering?.attachmentHashes.get(modelId);
        if (!rendering || !hash) throw new Error("재질 원본 연결 누락");
        const application = applyStudioBg3dSurfaceMaterials({ root: clone.root, sourceRoot, attachmentHash: hash, instance: { id, materialOverride },
          bindings: materialSlots, editing: rendering.editing, sources: rendering.sources, images: rendering.images });
        cleanup.push(() => application.dispose());
      }
      cleanup.push(applyStudioBg3dMaterialUvTransform(clone.root, materialOverride?.uvTransform));
      if (modelTexturePaint) {
        const collection = collectStudioBg3dGlbTexturePaintTargets(clone.root);
        const application = applyStudioBg3dGlbTexturePaint(collection.targets, modelTexturePaint);
        cleanup.push(() => application.dispose());
        if (modelTexturePaint.targets.some((target) => !application.appliedTargetKeys.includes(target.targetKey))) throw new Error("표면 페인트를 모두 적용하지 못했어요.");
      }
      const lineAdapter = createStudioBg3dPrimitiveEditLineArtAdapter(clone.root);
      cleanup.push(() => lineAdapter.dispose());
      lineAdapter.setEnabled(lineArt === true);
      cleanup.push(installStudioBg3dAlphaShadows(clone.root));
      setReceipt({ token, status: "ready" });
    } catch { dispose(); setReceipt({ token, status: "failed" }); }
    return dispose;
  }, [token, clone, sourceRoot, rendering, missingTextures, lineArt, id, modelId, materialOverride, materialSlots, modelTexturePaint]);
  return receipt?.token === token ? receipt.status : "pending";
}
