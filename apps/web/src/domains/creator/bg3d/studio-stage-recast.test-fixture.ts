import { createHash } from "node:crypto";
import { MeshBasicMaterial, SphereGeometry } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../scene-3d/studio-mannequin-model";
import { createStudioMannequinSceneFigure } from "../scene-3d/studio-mannequin-scene-figure";
import {
  createStudioMannequinMaterialPalette, createStudioMannequinToonGradientTexture, disposeStudioMannequinMaterialPalette,
} from "../scene-3d/studio-mannequin-scene-materials";
import { captureDrawingFigure, readDrawingFigure, type DrawingFigure } from "../scene-3d/studio-mannequin-stage-descriptor";
import { buildMannequinStageModel } from "../scene-3d/studio-mannequin-stage-model";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";

/** 포즈 도구의 실제 쓰기와 장면의 읽기 경계를 통과한 인형이다. 팔을 올려 외곽 높이와 신장을 다르게 한다. */
export async function loadStageDrawing(id: DrawingFigure["id"] = "lead", expression: DrawingFigure["expression"] = "smile") {
  const gradient = createStudioMannequinToonGradientTexture();
  const palette = createStudioMannequinMaterialPalette("wood", gradient);
  const material = new MeshBasicMaterial(), handleGeometry = new SphereGeometry();
  const figure = createStudioMannequinSceneFigure({
    id, initialEcorcheState: { expression },
    spec: buildStudioMannequinSpec({ ...STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS, heightCm: 164 }),
    pose: {
      joints: { leftUpperArm: [-1.5, 0, 0.6], leftLowerArm: [-1.25, 0, 0], rightUpperLeg: [-0.32, 0, 0], rightLowerLeg: [0.38, 0, 0] },
      pelvisOffset: [0.12, 0.04, -0.09],
    },
    materials: { palette: () => palette, selected: material, handle: material, handleGeometry, outline: material, outlineVisible: () => false },
  });
  try {
    figure.setPlacement([0.34, 0, -0.23], id === "lead" ? 0.68 : -0.56);
    figure.root.updateMatrixWorld(true);
    const world = captureDrawingFigure(figure);
    const { bytes, min, max } = await buildMannequinStageModel(figure.bodyMeshes(), palette, world);
    const { scene: root } = await new GLTFLoader().parseAsync(bytes, "");
    const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
    root.scale.setScalar(normalizationScale);
    root.updateMatrixWorld(true);
    const drawing = readDrawingFigure(root);
    if (!drawing) throw new Error("장면 인형의 포즈가 없습니다.");
    const contentHash = `sha256:${createHash("sha256").update(new Uint8Array(bytes)).digest("hex")}` as const;
    const record = { id: "drawing-" + id, contentHash, byteSize: bytes.byteLength };
    const cached = { root, normalizationScale, record, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"), joints: [] };
    const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(record.id, 0), cached, undefined, {
      classification: "character", heightMeters: max[1] - min[1], position: [(min[0] + max[0]) / 2, 0.18, (min[2] + max[2]) / 2],
    });
    model.name = id === "lead" ? "포즈 인형 1" : "상대 인형 1";
    const selection = {
      selectedModelCacheEntry: cached, selectedIds: new Set([model.id]), selectedCustomModel: model,
      genericModelClassifications: new Map([[model.modelId, "character" as const]]),
      attachmentByStorageModelIdRef: { current: new Map([[model.modelId, { hash: contentHash, byteSize: record.byteSize }]]) },
    };
    return { selection, cached, model, drawing, world, bytes, min, max };
  } finally {
    figure.dispose();
    disposeStudioMannequinMaterialPalette(palette);
    for (const asset of [material, handleGeometry, gradient]) asset.dispose();
  }
}
