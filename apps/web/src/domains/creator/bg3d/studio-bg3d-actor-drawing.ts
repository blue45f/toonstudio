import type { StudioVrmCharacterDrawing } from "../contracts/studio-vrm-character-drawing";
import type { VRM } from "@pixiv/three-vrm";

type State = "idle" | "loading" | "ready" | "unavailable";

/** 의상과 얼굴의 변형이 끝난 첫 프레임에만 시작한다. 그림이 없는 컷은 이 모듈 밖에서 바로 통과한다. */
export function createStudioActorDrawing(
  vrm: VRM, drawing: StudioVrmCharacterDrawing, webgpu: boolean, invalidate: () => void,
) {
  const controller = new AbortController();
  const { signal } = controller;
  let state: State = "idle";

  function invalidateSurface() {
    if (signal.aborted || state === "unavailable") return;
    state = "unavailable";
    invalidate();
  }

  async function render() {
    const [{ projectCharacterDrawing }, node] = await Promise.all([
      import("../character-platform/runtime/character-drawing-projection"),
      webgpu && drawing.groom.groups.some(group => group.visible && group.guides.length)
        ? import("./studio-bg3d-three-webgpu-entry") : undefined,
    ]);
    if (signal.aborted) return;
    await projectCharacterDrawing(vrm, drawing, {
      signal, materialType: node?.MToonNodeMaterial, onInvalidated: invalidateSurface,
    });
    if (signal.aborted || state === "unavailable") return;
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
      controller.abort();
    },
  };
}
