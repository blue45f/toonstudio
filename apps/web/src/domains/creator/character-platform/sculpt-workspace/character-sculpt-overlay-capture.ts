/** 눈과 펜선의 실제 합성 참조를 따로 렌더한다. 서로의 색을 외곽선에 굽지 않으며 임시 상태는 호출자가 매 타일 복원한다. */
import { cropCharacterPsdLayer } from "./character-psd-eye-highlight";
import { captureCharacterInkLayers } from "./character-psd-ink-layer-capture";
import { holdOutCharacterDrawsExcept } from "./character-sculpt-holdout";
import { hideCharacterLines, type CharacterLineSources } from "./character-sculpt-line-scope";
import { compensateCharacterEyeRgb } from "./character-psd-overlay-color";

import type * as THREE from "three";

interface OverlayCaptureInput {
  readonly meshes: readonly THREE.Mesh[];
  readonly lines: CharacterLineSources;
  readonly dimensions: { readonly width: number; readonly height: number };
  readonly visibleEyes: boolean;
  readonly shaded: Uint8ClampedArray;
  readonly outlined: Uint8ClampedArray;
  readonly beauty: Uint8ClampedArray;
  readonly reserve: number;
  readonly render: (pass: "eye-highlight" | "eye-reference" | "line-ink" | "ink-reference", scope: () => () => void) => Promise<Uint8ClampedArray>;
}

/** Apply both scopes atomically; even a failing holdout setup restores line visibility. */
function isolateEye(meshes: readonly THREE.Mesh[], lines: CharacterLineSources): () => void {
  const restore = hideCharacterLines(lines);
  try {
    const held = holdOutCharacterDrawsExcept(meshes, () => false);
    return () => { try { held(); } finally { restore(); } };
  } catch (error) { restore(); throw error; }
}

export async function captureCharacterPsdOverlays(input: OverlayCaptureInput) {
  const { meshes, lines, dimensions, visibleEyes, shaded, outlined, beauty, render } = input;
  const { width, height } = dimensions;
  let eyeHighlight = visibleEyes ? cropCharacterPsdLayer(await render("eye-highlight", () => isolateEye(meshes, lines)), width, height) : null;
  if (eyeHighlight) {
    const reference = await render("eye-reference", () => hideCharacterLines(lines));
    eyeHighlight = compensateCharacterEyeRgb(eyeHighlight, shaded, reference, width, height);
  }
  // 눈 하이라이트도 실제 펜선의 아래에 보인다. 펜선만 숨긴 참조를 그대로 사용하며, 눈이 없으면 외곽선 참조를 재사용한다.
  const calibration = lines.inkRoots.length > 0 ? {
    before: visibleEyes ? await render("ink-reference", () => hideCharacterLines({ ...lines, outlines: [] })) : outlined,
    after: beauty,
    renderPrefix: (scope: () => () => void) => render("ink-reference", scope),
  } : undefined;
  const ink = await captureCharacterInkLayers(meshes, lines, dimensions, (scope) => render("line-ink", scope),
    (eyeHighlight?.rgba.byteLength ?? 0) + input.reserve, calibration);
  return { eyeHighlight, ink };
}
