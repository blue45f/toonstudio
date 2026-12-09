import { BufferGeometry, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioMannequinRestPose } from "../studio-mannequin-poses";
import type { StudioMannequinFigureId, StudioMannequinFigureMaterials, StudioMannequinSceneFigure } from "../studio-mannequin-scene-figure";
import { createStudioMannequinImportedCandidate } from "./studio-mannequin-imported-candidate";
import { createStudioMannequinImportedSceneFigure } from "./studio-mannequin-imported-figure";
import { admitStudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";
import { importedRigControlFixture, importedRigSkinFixture } from "./studio-mannequin-imported-rig-test-fixture";
import { createStudioMannequinImportedScene } from "./studio-mannequin-imported-scene";
import { parseStudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function candidate() {
  const skin = importedRigSkinFixture(), dispose = vi.fn(skin.dispose), rig = admitStudioMannequinImportedRig(skin.root, skin.mapping);
  const joints = Object.fromEntries([...skin.mapping].map(([id, bone]) => [id, rig.bonePaths.get(bone)]));
  const descriptor = parseStudioMannequinImportedActorState({ version: 1, calibration: "canonical-rest-v1", joints,
    model: { id: "model-1", name: "model.glb", mime: "model/gltf-binary", byteSize: 2000, hash: "sha256:" + "a".repeat(64),
      rights: { status: "unknown", commercialUse: false, attributionRequired: false }, source: "upload" } });
  if (!descriptor) throw new Error("Invalid fixture mapping");
  const value = createStudioMannequinImportedCandidate({ root: skin.root, model: descriptor.model, maximumModelBytes: 10000, dispose });
  cleanups.push(value.dispose); return { value, joints, dispose };
}
function setup() {
  const geometry = new BufferGeometry(), material = new MeshBasicMaterial(), spec = importedRigControlFixture().spec;
  const materials: StudioMannequinFigureMaterials = { palette: () => { throw new Error("Do not repaint imported material"); },
    selected: material, handle: material, handleGeometry: geometry, outline: material, outlineVisible: () => false };
  cleanups.push(() => { geometry.dispose(); material.dispose(); });
  const figures = new Map<StudioMannequinFigureId, StudioMannequinSceneFigure>();
  for (const id of ["lead", "partner"] as const) {
    const skin = importedRigSkinFixture();
    const figure = createStudioMannequinImportedSceneFigure({ id, rig: admitStudioMannequinImportedRig(skin.root, skin.mapping),
      spec, pose: createStudioMannequinRestPose(), materials, disposeAsset: skin.dispose });
    figures.set(id, figure); cleanups.push(figure.dispose);
  }
  const replaceFigure = vi.fn((id: StudioMannequinFigureId, next: StudioMannequinSceneFigure | null) => {
    if (next) { figures.set(id, next); cleanups.push(next.dispose); } else figures.delete(id);
  });
  const onChanged = vi.fn();
  const api = createStudioMannequinImportedScene({ getFigure: id => figures.get(id) ?? null, replaceFigure,
    createFigure() { throw new Error("Only candidate figures are restored in this test"); }, materials, onChanged,
    assertAvailable() {}, loadContext() { throw new Error("No renderer needed for this ownership test"); } });
  return { api, figures, spec, replaceFigure, onChanged };
}
describe("양쪽 실제 모델의 준비·교체·rollback", () => {
  it("두 번째 매핑 실패는 준비한 첫 자산만 해제하고 기존 두 figure와 history를 유지한다", () => {
    const s = setup(), original = [...s.figures], lead = candidate(), partner = candidate(), beforeCommit = vi.fn();
    expect(() => s.api.restore({ lead: { spec: s.spec, pose: createStudioMannequinRestPose(), candidate: lead.value, joints: lead.joints },
      partner: { spec: s.spec, pose: createStudioMannequinRestPose(), candidate: partner.value, joints: {} } }, beforeCommit)).toThrow();
    expect([...s.figures]).toEqual(original); expect(s.replaceFigure).not.toHaveBeenCalled(); expect(beforeCommit).not.toHaveBeenCalled();
    expect(lead.dispose).toHaveBeenCalledTimes(1); expect(partner.dispose).not.toHaveBeenCalled(); expect(s.api.getState()).toBeUndefined();
  });
  it("검증된 양쪽을 한 번에 교체하고 현재 figure와 다른 metadata는 지운다", () => {
    const s = setup(), lead = candidate(), partner = candidate(), beforeCommit = vi.fn();
    const previous = [...s.figures.values()].map(figure => vi.spyOn(figure, "dispose"));
    s.api.restore({ lead: { spec: s.spec, pose: createStudioMannequinRestPose(), candidate: lead.value, joints: lead.joints },
      partner: { spec: s.spec, pose: createStudioMannequinRestPose(), candidate: partner.value, joints: partner.joints, offset: [1, 0, 0], yawRad: 0.2 } }, beforeCommit);
    expect(beforeCommit).toHaveBeenCalledTimes(1); expect(s.replaceFigure).toHaveBeenCalledTimes(2);
    for (const dispose of previous) expect(dispose).toHaveBeenCalledTimes(1);
    expect(s.api.getState()?.lead?.model.hash).toBe(lead.value.model.hash); expect(s.api.getState()?.partner).toBeDefined();
    lead.value.dispose(); partner.value.dispose(); expect(lead.dispose).not.toHaveBeenCalled(); expect(partner.dispose).not.toHaveBeenCalled();
    s.figures.delete("partner"); expect(s.api.getState()?.partner).toBeUndefined(); expect(s.api.getState()?.lead).toBeDefined();
  });
});
