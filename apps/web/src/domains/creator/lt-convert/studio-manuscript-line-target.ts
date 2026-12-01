import type { El } from "../studio-element-model";
import type { StudioLineExtractMaterial } from "./studio-manuscript-line-extract";

type StudioLineImage = Extract<El, { type: "image" }>;

export function resolveManuscriptLineMaterial(selected: StudioLineImage, elements: readonly El[]): StudioLineExtractMaterial {
  if (selected.bg3dScene) return { kind: "bg3d-lt", output: selected.bg3dScene.output };
  if (selected.vrmScene) return { kind: "scene-3d" };
  if (selected.bg3dLtBundleId) {
    for (const item of elements) {
      if (item.type === "image" && item.bg3dLtBundleId === selected.bg3dLtBundleId && item.bg3dScene) {
        return { kind: "bg3d-lt", output: item.bg3dScene.output };
      }
    }
    return { kind: "scene-3d" };
  }
  return { kind: "colorize-photo" };
}

/** 분리된 LT 패스 사이에 선화를 삽입하면 BG3D 재편집이 깨진다. 묶음의 마지막 패스 위에 둔다. */
export function buildManuscriptLineLayerInsertion(
  selected: StudioLineImage, elements: readonly El[], id: string, dataUrl: string,
): El[] | null {
  const index = elements.findIndex((item) => item.id === selected.id);
  if (index < 0) return null;
  let insertion = index + 1;
  if (selected.bg3dLtBundleId) {
    for (let i = insertion; i < elements.length; i++) {
      const item = elements[i];
      if (item?.type === "image" && item.bg3dLtBundleId === selected.bg3dLtBundleId) insertion = i + 1;
    }
  }
  const layer: El = {
    type: "image", id, name: "선화", src: dataUrl,
    x: selected.x, y: selected.y, width: selected.width, height: selected.height,
    rotation: selected.rotation, flipped: selected.flipped, flippedY: selected.flippedY,
    skewX: selected.skewX, skewY: selected.skewY, frameClipId: selected.frameClipId, groupId: selected.groupId,
    maskSrc: selected.maskSrc, maskEnabled: selected.maskEnabled,
    sourceRights: selected.sourceRights, stockImageCredit: selected.stockImageCredit,
    communityAssetCredit: selected.communityAssetCredit, aiProvenance: selected.aiProvenance,
  };
  return [...elements.slice(0, insertion), layer, ...elements.slice(insertion)];
}
