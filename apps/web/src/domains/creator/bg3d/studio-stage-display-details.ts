import type { Object3D } from "three";

import { lightArcadeDisplay } from "./studio-arcade-display";
import { STUDIO_ARCADE_CABINET } from "./studio-catalog-prop-surface";
import { attachStageCaseNote } from "./studio-stage-case-note";

/** 뷰포트와 표시 장면 내보내기에서 원본 복제본에만 붙인다. 직접 칠한 면은 그대로 남긴다. */
export function attachStageDisplayDetails(root: Object3D, hash: string | undefined, edited: boolean, target: "viewport" | "glb" = "viewport") {
  if (edited) return;
  return hash === "sha256:" + STUDIO_ARCADE_CABINET.sha256
    ? lightArcadeDisplay(root, target)
    : attachStageCaseNote(root, hash);
}
