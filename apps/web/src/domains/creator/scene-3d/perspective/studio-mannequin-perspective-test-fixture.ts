import { BufferGeometry, MeshBasicMaterial } from "three";

import { createStudioMannequinImportedSceneFigure } from "../imported-rig/studio-mannequin-imported-figure";
import { admitStudioMannequinImportedRig } from "../imported-rig/studio-mannequin-imported-rig-map";
import { importedRigControlFixture, importedRigSkinFixture } from "../imported-rig/studio-mannequin-imported-rig-test-fixture";
import { buildStudioMannequinSpec, STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS } from "../studio-mannequin-model";
import { createStudioMannequinRestPose } from "../studio-mannequin-poses";
import { createStudioMannequinSceneFigure, type StudioMannequinFigureMaterials } from "../studio-mannequin-scene-figure";
import { createStudioMannequinMaterialPalette, createStudioMannequinToonGradientTexture, disposeStudioMannequinMaterialPalette } from "../studio-mannequin-scene-materials";

/** WebGL 대신 실제 Three 관절·몸통 skin·소유 자산을 만드는 단위 fixture다. */
export function proceduralPerspectiveFixture() {
  const gradient = createStudioMannequinToonGradientTexture();
  const palette = createStudioMannequinMaterialPalette("wood", gradient);
  const material = new MeshBasicMaterial(), geometry = new BufferGeometry();
  const materials: StudioMannequinFigureMaterials = {
    palette: () => palette, selected: material, handle: material, handleGeometry: geometry,
    outline: material, outlineVisible: () => false,
  };
  const figure = createStudioMannequinSceneFigure({ id: "lead", spec: buildStudioMannequinSpec(STUDIO_MANNEQUIN_DEFAULT_BODY_PARAMS),
    pose: createStudioMannequinRestPose(), materials, initialEcorcheState: { surfaceMode: "ecorche" } });
  return { figure, dispose: () => { figure.dispose(); disposeStudioMannequinMaterialPalette(palette); gradient.dispose(); material.dispose(); geometry.dispose(); } };
}

export function importedPerspectiveFixture(shoulders = true) {
  const skin = importedRigSkinFixture({ rest: "t", axes: true, shoulders });
  const canonical = importedRigControlFixture();
  const material = new MeshBasicMaterial(), geometry = new BufferGeometry();
  const materials: StudioMannequinFigureMaterials = {
    palette: () => { throw new Error("Imported materials must be preserved"); },
    selected: material, handle: material, handleGeometry: geometry, outline: material, outlineVisible: () => false,
  };
  const figure = createStudioMannequinImportedSceneFigure({ id: "lead", rig: admitStudioMannequinImportedRig(skin.root, skin.mapping),
    spec: canonical.spec, pose: createStudioMannequinRestPose(), materials, disposeAsset: skin.dispose });
  return { figure, skin, dispose: () => { figure.dispose(); material.dispose(); geometry.dispose(); } };
}
