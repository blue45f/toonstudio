import { registerStudioBg3dEyeHighlight } from "./studio-bg3d-capture-exclusion";
import { bindCharacterCutIrisTint } from "../character-platform/sculpt-workspace/character-sculpt-iris-tint";
import { bindCharacterCutTone } from "../character-platform/sculpt-workspace/character-toon-material-uniforms";

import type { StudioVrmCharacterDrawing } from "../contracts/studio-vrm-character-drawing";
import type { VRM } from "@pixiv/three-vrm";

type State = "idle" | "loading" | "ready" | "unavailable";

function hasVisibleLayers(drawing: StudioVrmCharacterDrawing) {
  return drawing.eyeHighlight?.enabled || drawing.groom.groups.some(group => group.visible && group.guides.length)
    || drawing.ink.some(layer => layer.visible && layer.strokes.length);
}

/** 홍채색이나 톤만 바꾼 컷은 별도 지오메트리를 불러오지 않는다. */
export function studioActorVisibleDrawing(drawing?: StudioVrmCharacterDrawing) {
  return drawing && (drawing.irisColor || drawing.tone || hasVisibleLayers(drawing)) ? drawing : undefined;
}

/** 의상과 얼굴의 변형이 끝난 첫 프레임에만 시작한다. 그림이 없는 컷은 이 모듈 밖에서 바로 통과한다. */
export function createStudioActorDrawing(
  vrm: VRM, drawing: StudioVrmCharacterDrawing, webgpu: boolean, invalidate: () => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let state: State = "idle";
  let releaseTone: (() => void) | undefined;
  let releaseIris: (() => void) | undefined;

  function release() {
    releaseTone?.();
    releaseTone = undefined;
    releaseIris?.();
    releaseIris = undefined;
    controller.abort();
  }

  function invalidateSurface() {
    if (signal.aborted || state === "unavailable") return;
    state = "unavailable";
    release();
    invalidate();
  }

  async function render() {
    // 원본 색과 의상이 준비된 뒤 눈을 칠하고, 이 색을 기준으로 컷의 음영을 적용한다.
    if (drawing.irisColor) releaseIris = bindCharacterCutIrisTint(vrm, drawing.irisColor);
    if (!hasVisibleLayers(drawing)) {
      // 첫 확인 프레임에 바로 준비된다. 원본 VRM 파일이나 새 텍스처를 요청하지 않는다.
      if (drawing.tone) releaseTone = bindCharacterCutTone(vrm, drawing.tone);
      state = "ready";
      return;
    }
    if (webgpu && drawing.eyeHighlight?.enabled) throw new Error("눈 하이라이트가 있는 배우는 WebGL2에서 표시해 주세요.");
    const [{ projectCharacterDrawing }, node] = await Promise.all([
      import("../character-platform/runtime/character-drawing-projection"),
      webgpu && drawing.groom.groups.some(group => group.visible && group.guides.length)
        ? import("./studio-bg3d-three-webgpu-entry") : undefined,
    ]);
    if (signal.aborted) return;
    await projectCharacterDrawing(vrm, drawing, {
      signal, materialType: node?.MToonNodeMaterial, onInvalidated: invalidateSurface,
      registerEyeOverlay: registerStudioBg3dEyeHighlight, invalidate,
    });
    if (signal.aborted || state === "unavailable") return;
    if (drawing.tone) releaseTone = bindCharacterCutTone(vrm, drawing.tone);
    state = "ready";
    invalidate();
  }

  return {
    check(): State {
      if (state === "idle") {
        state = "loading";
        void render().catch(invalidateSurface);
      }
      return state;
    },
    dispose() {
      state = "unavailable";
      release();
    },
  };
}
