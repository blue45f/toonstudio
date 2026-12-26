import { isStudioVrmCustomPart } from "../../vrm/studio-vrm-authored-attachment";
import { measureStudioVrmHeadFit } from "../../vrm/studio-vrm-head-measure";
import { readCharacterDrawing } from "../document/character-drawing-snapshot";
import { characterGroomHeadMatrix } from "../groom/character-groom-head-matrix";
import {
  disposeCharacterSurfaceInkGroup, matchesCharacterSurfaceInkProjection, rebuildCharacterSurfaceInkGroup, reconcileCharacterSurfaceInkTopology,
} from "../surface-ink/character-surface-ink-three-mesh";

import { CharacterEyeHighlightRuntime } from "./character-eye-highlight-runtime";

import type { StudioVrmCharacterDrawing } from "../../contracts/studio-vrm-character-drawing";
import type { CharacterGroomThreeRuntime, CharacterGroomRenderOptions } from "../groom/character-groom-three-runtime";
import type { VRM } from "@pixiv/three-vrm";
import type { Group, Mesh, ShaderMaterial } from "three";

interface Options {
  readonly signal: AbortSignal;
  readonly onInvalidated: () => void;
  readonly registerEyeOverlay?: (mesh: Mesh, material: ShaderMaterial) => void;
  readonly invalidate?: () => void;
  readonly materialType?: CharacterGroomRenderOptions["materialType"];
  readonly execute?: ConstructorParameters<typeof CharacterGroomThreeRuntime>[2];
}

/** 배경이나 계정 보관함을 순회하지 않고 이 배우의 확정된 표면과 뼈대만 사용한다. */
export async function projectCharacterDrawing(vrm: VRM, drawing: StudioVrmCharacterDrawing, options: Options): Promise<void> {
  const { signal } = options;
  if (signal.aborted) return;
  const { groom, surfaceInk } = readCharacterDrawing(drawing);
  const root = vrm.scene;
  let hair: CharacterGroomThreeRuntime | undefined;
  let ink: Group | undefined;
  let eyes: CharacterEyeHighlightRuntime | undefined;
  const dispose = () => {
    signal.removeEventListener("abort", dispose);
    eyes?.dispose();
    eyes = undefined;
    if (ink) disposeCharacterSurfaceInkGroup(ink);
    hair?.dispose();
    ink = undefined;
    hair = undefined;
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const visible = groom.groups.filter(group => group.visible && group.guides.length > 0);
    if (visible.length) {
      const { CharacterGroomThreeRuntime } = await import("../groom/character-groom-three-runtime");
      if (signal.aborted) return;
      const head = vrm.humanoid?.getRawBoneNode("head");
      const normalized = vrm.humanoid?.getNormalizedBoneNode("head");
      const anatomical = visible.some(group => group.guides.some(guide => guide.coordinateSpace === "anatomical-head"));
      if (!head || (anatomical && !normalized)) throw new Error("헤어 가이드를 붙일 머리 본이 없어요.");
      const anatomicalToRawHead = anatomical && normalized ? characterGroomHeadMatrix(
        head, normalized, measureStudioVrmHeadFit(vrm, normalized, { skip: isStudioVrmCustomPart }).fit.frontSign,
      ) : undefined;
      hair = new CharacterGroomThreeRuntime(head, () => undefined, options.execute, root);
      const result = await hair.update(groom, groom.topologyRevision, drawing.hairBase ?? "#32251f", {
        anatomicalToRawHead, surface: { scene: root, modelKey: drawing.modelKey },
        materialType: options.materialType, materialOverrides: drawing.materials,
        originalHairMaterial: !drawing.hairBase && drawing.originalHair ? drawing.originalHair : undefined,
        onSurfaceInvalidated: options.onInvalidated,
      });
      if (signal.aborted) return;
      if (result.status !== "ready" || result.skippedGuideCount || !result.guideCount) {
        throw new Error("현재 배우의 머리와 일치하지 않는 헤어 가이드가 있어요.");
      }
    }
    if (surfaceInk.layers.some(layer => layer.visible && layer.strokes.length)) {
      const resolved = reconcileCharacterSurfaceInkTopology(surfaceInk, drawing.modelKey, root);
      if (resolved.layers.some(layer => layer.visible && layer.strokes.some(stroke => stroke.status !== "valid"))) {
        throw new Error("현재 배우의 표면과 일치하지 않는 펜선이 있어요.");
      }
      ink = rebuildCharacterSurfaceInkGroup(root, resolved, root, { outline: { outlineColorHex: drawing.outline } });
      // 배우 선택은 배경 편집기의 루트 프록시가 담당한다. 리본으로 소품 선택을 가리지 않는다.
      ink.traverse(object => { object.raycast = () => undefined; });
      if (!matchesCharacterSurfaceInkProjection(root, resolved, drawing.modelKey)) {
        throw new Error("일부 펜선을 다시 그릴 수 없어요.");
      }
    }
    if (drawing.eyeHighlight?.enabled) {
      if (signal.aborted) return;
      // 가닥과 펜선이 원래 표면을 찾은 뒤 눈에만 같은 스키닝과 모프를 따르는 오버레이를 붙인다.
      eyes = new CharacterEyeHighlightRuntime(vrm, () => {
        if (!eyes || signal.aborted) return;
        if (!eyes.status.overlayCount) {
          dispose();
          options.onInvalidated();
          return;
        }
        options.invalidate?.();
      }, options.registerEyeOverlay);
      eyes.update(drawing.eyeHighlight);
      if (!eyes.status.overlayCount) throw new Error("현재 배우의 눈에 하이라이트를 붙일 수 없어요.");
    }
    root.updateMatrixWorld(true);
  } catch (error) {
    dispose();
    throw error;
  }
}
