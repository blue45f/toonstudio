import { Bone, BufferGeometry, Color, Float32BufferAttribute, Group, InterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshBasicMaterial, Scene, Skeleton, SkinnedMesh } from "three";
import { describe, expect, it, vi } from "vitest";
import {
  CHARACTER_SURFACE_INK_GROUP_NAME,
  CHARACTER_SURFACE_INK_RENDER_ORDER,
  applyCharacterSurfaceInkLayerOpacity,
  characterSurfaceInkLayerGroupInfo,
  characterSurfaceObjectPath,
  characterSurfaceTopologyRevision,
  disposeCharacterSurfaceInkGroup,
  hideCharacterSurfaceInkStrokes,
  rebuildCharacterSurfaceInkGroup,
  recolorCharacterSurfaceInkGroup,
  reconcileCharacterSurfaceInkTopology,
} from "./character-surface-ink-three-mesh";
import { createEmptyCharacterSurfaceInkDocument, addCharacterSurfaceInkStroke } from "./character-surface-ink";
import { validateCharacterSurfaceInkDocument } from "../../contracts/character-document/character-surface-ink-schema";

import type { CharacterSurfaceInkDocument, CharacterSurfaceInkStroke } from "../../contracts/character-document/character-surface-ink-schema";
import type { Object3D } from "three";

function fixture() {
  const scene = new Scene(); const root = new Group(); root.name = "model"; scene.add(root);
  const geometry = new BufferGeometry(); geometry.setAttribute("position", new Float32BufferAttribute([0,0,0, 1,0,0, 0,1,0], 3)); geometry.setIndex([0,1,2]);
  const mesh = new Mesh(geometry); mesh.name = "face"; root.add(mesh);
  const revision = characterSurfaceTopologyRevision("model-a", mesh);
  const anchor = { meshAssetId: characterSurfaceObjectPath(mesh), topologyRevision: revision, primitiveIndex: 0, triangleIndex: 0, barycentric: [1,0,0] as const, localNormal: [0,0,1] as const, localTangent: [1,0,0] as const, skinIndices: [0,0,0,0] as const, skinWeights: [1,0,0,0] as const, pressure: 0.5, width: 1 };
  const document = addCharacterSurfaceInkStroke(createEmptyCharacterSurfaceInkDocument(), "default", { strokeId: "ink", meshAssetId: anchor.meshAssetId, topologyRevision: revision, anchors: [anchor, { ...anchor, barycentric: [0,1,0] }], style: { color: "#111111", widthMode: "surface", baseWidth: 0.02, opacity: 1, taperStart: 0, taperEnd: 0, pressureWidth: 0, pressureOpacity: 0, smoothing: 0, surfaceOffset: 0.001, cap: "round", join: "round", frontFacesOnly: true }, status: "valid" });
  return { scene, root, mesh, geometry, revision, document };
}

/** 레이어 그룹 아래의 리본 메시(문서 순서). */
function ribbons(group: Object3D): Mesh[] {
  const found: Mesh[] = [];
  group.traverse((object) => { if (object instanceof Mesh) found.push(object); });
  return found;
}

function ribbonMaterial(ink: Mesh): MeshBasicMaterial {
  if (!(ink.material instanceof MeshBasicMaterial)) throw new Error("펜선 재질이 없습니다.");
  return ink.material;
}
describe("surface ink stable geometry identity", () => {
  it("빈 레이어 목록을 직접 요청해도 원본 모델 장면은 순회하지 않는다", () => {
    const f = fixture();
    const scan = vi.spyOn(f.scene, "traverse");
    const empty = createEmptyCharacterSurfaceInkDocument();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, empty, f.root);
    expect(group.children).toHaveLength(empty.layers.length);
    expect(ribbons(group)).toHaveLength(0);
    expect(scan).not.toHaveBeenCalled();
    disposeCharacterSurfaceInkGroup(group);
  });

  it.each(["positions", "indices"] as const)("marks equal-count %s changes for reprojection without deleting the saved anchors", (kind) => {
    const f = fixture();
    if (kind === "positions") { f.geometry.attributes.position.setXYZ(0, 4, 5, 6); f.geometry.attributes.position.needsUpdate = true; }
    else { f.geometry.index!.setX(0, 2); f.geometry.index!.setX(2, 0); f.geometry.index!.needsUpdate = true; }
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).not.toBe(f.revision);
    const after = reconcileCharacterSurfaceInkTopology(f.document, "model-a", f.scene);
    expect(after.layers[0].strokes[0].status).toBe("needs-reprojection");
    expect(after.layers[0].strokes[0].anchors).toBe(f.document.layers[0].strokes[0].anchors);
  });
  it("keeps identical geometry clones and model transforms compatible", () => {
    const f = fixture(); f.mesh.geometry = f.geometry.clone();
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).toBe(f.revision);
    f.mesh.position.set(3, 2, 1); f.root.rotation.y = 0.7; f.scene.updateMatrixWorld(true);
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).toBe(f.revision);
    expect(reconcileCharacterSurfaceInkTopology(f.document, "model-a", f.scene)).toBe(f.document);
  });
  it("detects replacement attributes even when their initial versions and counts match", () => {
    const f = fixture(); f.geometry.setAttribute("position", new Float32BufferAttribute([1,0,0, 0,1,0, 0,0,0], 3));
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).not.toBe(f.revision);
  });
  it("normalizes interleaved storage and detects its standard shared-buffer update version", () => {
    const f = fixture(); const data = new InterleavedBuffer(new Float32Array([0,0,0,9, 1,0,0,9, 0,1,0,9]), 4);
    f.geometry.setAttribute("position", new InterleavedBufferAttribute(data, 3, 0));
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).toBe(f.revision);
    data.array[0] = 7; data.needsUpdate = true;
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).not.toBe(f.revision);
  });
});


describe("geometry revision lifecycle", () => {
  it("retains legacy anchors as needing reprojection instead of guessing their geometry", () => {
    const f = fixture(); const old = `${"model-a"}:${characterSurfaceObjectPath(f.mesh)}:3:3`;
    const stroke = f.document.layers[0].strokes[0];
    const legacy = { ...f.document, layers: [{ ...f.document.layers[0], strokes: [{ ...stroke, topologyRevision: old, anchors: stroke.anchors.map(anchor => ({ ...anchor, topologyRevision: old })) }] }] };
    const result = reconcileCharacterSurfaceInkTopology(legacy, "model-a", f.scene);
    expect(result.layers[0].strokes[0]).toEqual({ ...legacy.layers[0].strokes[0], status: "needs-reprojection" });
  });
  it("reuses a geometry digest until its standard update version changes", () => {
    const f = fixture(); const attribute = f.geometry.attributes.position;
    const read = vi.spyOn(attribute, "getX");
    for (let index = 0; index < 100; index++) expect(characterSurfaceTopologyRevision("model-a", f.mesh)).toBe(f.revision);
    expect(read).not.toHaveBeenCalled();
    attribute.needsUpdate = true;
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).toBe(f.revision);
    expect(read).toHaveBeenCalledTimes(3); read.mockRestore();
  });
  it("supports empty geometry without inventing a triangle identity", () => {
    const mesh = new Mesh(new BufferGeometry()); mesh.name = "empty";
    expect(characterSurfaceTopologyRevision("model-a", mesh)).toBe(characterSurfaceTopologyRevision("model-a", mesh));
  });
});

describe("surface ink transform ownership", () => {
  it.each([false, true])("tracks root and source transforms after creation (skinned=%s)", (skinned) => {
    const f = fixture();
    let source = f.mesh;
    if (skinned) {
      source = new SkinnedMesh(f.geometry);
      source.name = f.mesh.name;
      f.mesh.removeFromParent();
      f.root.add(source);
      const bone = new Bone();
      source.add(bone);
      (source as SkinnedMesh).bind(new Skeleton([bone]));
    }
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document);
    const ink = ribbons(group)[0];
    expect(ink).toBeInstanceOf(skinned ? SkinnedMesh : Mesh);
    source.position.x = 0.4;
    ink.updateMatrixWorld();
    expect(ink.matrixWorld.elements[12]).toBeCloseTo(0.4);
    f.root.position.set(4, -2, 7);
    f.root.rotation.set(0.2, 0.7, -0.4);
    f.root.scale.set(1.5, 0.8, 2);
    source.position.set(-1, 0.5, 3);
    source.rotation.set(0.1, -0.2, 0.3);
    group.position.set(2, 3, 4);
    for (const offset of [0, 0.75]) {
      f.root.position.y += offset;
      f.scene.updateMatrixWorld(true);
      ink.matrixWorld.elements.forEach((value, index) => {
        expect(value).toBeCloseTo(source.matrixWorld.elements[index], 10);
      });
    }
    const dispose = vi.spyOn(ink.geometry, "dispose");
    disposeCharacterSurfaceInkGroup(group);
    expect(dispose).toHaveBeenCalledOnce();
    expect(group.parent).toBeNull();
    expect(source.parent).toBe(f.root);
  });
});

describe("표면 원본과 topology 안전성", () => {
  it("일치하는 revision이어도 존재하지 않는 삼각형은 표시하지 않고 앵커를 보존한다", () => {
    const f = fixture();
    const original = f.document.layers[0].strokes[0];
    const invalid = { ...f.document, layers: [{ ...f.document.layers[0], strokes: [{ ...original, anchors: original.anchors.map((anchor) => ({ ...anchor, triangleIndex: 50 })) }] }] };
    const reconciled = reconcileCharacterSurfaceInkTopology(invalid, "model-a", f.scene);
    expect(reconciled.layers[0].strokes[0].status).toBe("needs-reprojection");
    expect(reconciled.layers[0].strokes[0].anchors).toBe(invalid.layers[0].strokes[0].anchors);
    const group = rebuildCharacterSurfaceInkGroup(f.scene, reconciled);
    expect(ribbons(group)).toHaveLength(0);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("동일한 경로의 다른 메시가 붙으면 임의의 표면에 획을 투영하지 않는다", () => {
    const f = fixture();
    const duplicate = new Mesh(f.geometry.clone()); duplicate.name = f.mesh.name;
    f.root.add(duplicate);
    const reconciled = reconcileCharacterSurfaceInkTopology(f.document, "model-a", f.scene);
    expect(reconciled.layers[0].strokes[0].status).toBe("needs-reprojection");
    expect(reconciled.layers[0].strokes[0].anchors).toBe(f.document.layers[0].strokes[0].anchors);
    const group = rebuildCharacterSurfaceInkGroup(f.scene, reconciled);
    expect(ribbons(group)).toHaveLength(0);
    disposeCharacterSurfaceInkGroup(group);
    duplicate.removeFromParent();
    expect(reconcileCharacterSurfaceInkTopology(reconciled, "model-a", f.scene)).toEqual(f.document);
  });
});

describe("원본 앵커의 morph 표면 렌더링", () => {
  it("표정을 바꿨다가 되돌릴 때만 리본 버퍼를 갱신하고 위치 이동과 해제 때 원본을 건드리지 않는다", () => {
    const f = fixture();
    f.geometry.morphTargetsRelative = true;
    f.geometry.morphAttributes.position = [
      new Float32BufferAttribute([0, 0, 2, 0, 0, 2, 0, 0, 2], 3),
      new Float32BufferAttribute(new Float32Array(9), 3),
    ];
    f.mesh.updateMorphTargets();
    const weights = f.mesh.morphTargetInfluences;
    if (!weights) throw new Error("표정 가중치가 없습니다.");
    const before = JSON.stringify(f.document);
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document, f.root);
    const ink = ribbons(group)[0];
    const geometry = ink.geometry, material = ribbonMaterial(ink);
    const position = geometry.getAttribute("position");
    if (!(position instanceof Float32BufferAttribute)) throw new Error("펜선 좌표가 없습니다.");
    const initial = position.version;
    const releaseGeometry = vi.spyOn(geometry, "dispose"), releaseMaterial = vi.spyOn(material, "dispose");
    const releaseSource = vi.spyOn(f.geometry, "dispose");
    weights[1] = 1;
    f.scene.updateMatrixWorld(true);
    expect(position.version).toBe(initial);
    for (const [i, weight] of [0.5, 1, 0].entries()) {
      weights[0] = weight;
      f.scene.updateMatrixWorld(true);
      expect(position.getZ(0)).toBeCloseTo(2 * weight + 0.001);
      expect(geometry.boundingSphere?.center.z).toBeCloseTo(2 * weight + 0.001);
      f.root.rotation.z += 0.3;
      f.mesh.position.y += 0.1;
      f.scene.updateMatrixWorld(true);
      expect(position.version).toBe(initial + i + 1);
      expect(ink.geometry).toBe(geometry);
      expect(ink.geometry.getAttribute("position")).toBe(position);
      expect(ink.material).toBe(material);
    }
    expect(JSON.stringify(f.document)).toBe(before);
    expect(releaseGeometry).not.toHaveBeenCalled();
    expect(releaseMaterial).not.toHaveBeenCalled();
    disposeCharacterSurfaceInkGroup(group);
    expect(group.children).toHaveLength(0);
    disposeCharacterSurfaceInkGroup(group);
    expect(releaseGeometry).toHaveBeenCalledOnce();
    expect(releaseMaterial).toHaveBeenCalledOnce();
    expect(releaseSource).not.toHaveBeenCalled();
  });

  it("표정 변경과 동시에 삼각형 순서가 달라지면 이전 앵커를 다른 표면에 붙이지 않는다", () => {
    const f = fixture();
    f.geometry.morphAttributes.position = [new Float32BufferAttribute([0, 0, 1, 1, 0, 1, 0, 1, 1], 3)];
    f.mesh.updateMorphTargets();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document);
    const ink = ribbons(group)[0];
    if (!f.mesh.morphTargetInfluences) throw new Error("표정 가중치가 없습니다.");
    f.geometry.setIndex([2, 1, 0]);
    f.mesh.morphTargetInfluences[0] = 1;
    f.scene.updateMatrixWorld(true);
    expect(ink.visible).toBe(false);
    expect(ink.geometry.getAttribute("position").getZ(0)).toBeCloseTo(0.001);
    f.geometry.setIndex([0, 1, 2]);
    f.scene.updateMatrixWorld(true);
    expect(ink.visible).toBe(true);
    expect(ink.geometry.getAttribute("position").getZ(0)).toBeCloseTo(1.001);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("표정 수가 다른 메시로 교체할 때 가중치와 삼각형이 모두 호환돼야 새 표면에 획을 표시한다", () => {
    const f = fixture();
    f.geometry.morphTargetsRelative = true;
    f.geometry.morphAttributes.position = [new Float32BufferAttribute(new Float32Array(9), 3)];
    f.mesh.updateMorphTargets();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document);
    const ink = ribbons(group)[0];
    const replacement = f.geometry.clone();
    replacement.morphAttributes.position?.push(new Float32BufferAttribute([0, 0, 2, 0, 0, 2, 0, 0, 2], 3));
    f.mesh.geometry = replacement;
    f.scene.updateMatrixWorld(true);
    expect(ink.visible).toBe(false);
    replacement.setIndex([2, 1, 0]);
    f.mesh.updateMorphTargets();
    if (!f.mesh.morphTargetInfluences) throw new Error("표정 가중치가 없습니다.");
    f.mesh.morphTargetInfluences[1] = 0.5;
    f.scene.updateMatrixWorld(true);
    expect(ink.visible).toBe(false);
    replacement.setIndex([0, 1, 2]);
    f.scene.updateMatrixWorld(true);
    expect(ink.visible).toBe(true);
    expect(ink.geometry.getAttribute("position").getZ(0)).toBeCloseTo(1.001);
    f.mesh.geometry = f.geometry;
    f.mesh.updateMorphTargets();
    f.scene.updateMatrixWorld(true);
    expect(ink.geometry.getAttribute("position").getZ(0)).toBeCloseTo(0.001);
    disposeCharacterSurfaceInkGroup(group);
    replacement.dispose();
  });

  it("잘못된 표정과 지우개 미리보기가 어느 순서로 풀려도 두 사유가 모두 사라진 뒤에만 획을 복원한다", () => {
    const f = fixture();
    f.geometry.morphTargetsRelative = true;
    f.geometry.morphAttributes.position = [new Float32BufferAttribute([0, 0, 2, 0, 0, 2, 0, 0, 2], 3)];
    f.mesh.updateMorphTargets();
    const weights = f.mesh.morphTargetInfluences;
    if (!weights) throw new Error("표정 가중치가 없습니다.");
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document);
    const ink = ribbons(group)[0];
    const change = (weight: number) => {
      weights[0] = weight;
      f.scene.updateMatrixWorld(true);
    };
    change(Number.NaN);
    expect(ink.visible).toBe(false);
    const restore = hideCharacterSurfaceInkStrokes(group, new Set(["ink"]));
    change(0.5);
    expect(ink.visible).toBe(false);
    expect(ink.geometry.getAttribute("position").getZ(0)).toBeCloseTo(1.001);
    restore();
    expect(ink.visible).toBe(true);

    const undo = hideCharacterSurfaceInkStrokes(group, new Set(["ink"]));
    change(Number.NaN);
    undo();
    expect(ink.visible).toBe(false);
    change(0);
    expect(ink.visible).toBe(true);
    expect(ink.geometry.getAttribute("position").getZ(0)).toBeCloseTo(0.001);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("morph된 표면에 실제 ribbon 정점을 만들면서 저장 앵커와 topology를 유지한다", () => {
    const f = fixture();
    f.geometry.morphTargetsRelative = true;
    f.geometry.morphAttributes.position = [new Float32BufferAttribute([0, 0, 2, 0, 0, 2, 0, 0, 2], 3)];
    f.mesh.updateMorphTargets();
    if (!f.mesh.morphTargetInfluences) throw new Error("morph 가중치가 없습니다.");
    f.mesh.morphTargetInfluences[0] = 0.5;
    const before = JSON.stringify(f.document);
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document);
    const ink = ribbons(group)[0];
    if (!(ink instanceof Mesh)) throw new Error("펜선 메시가 없습니다.");
    const position = ink.geometry.getAttribute("position");
    for (let index = 0; index < position.count; index += 1) expect(position.getZ(index)).toBeCloseTo(1.001);
    expect(characterSurfaceTopologyRevision("model-a", f.mesh)).toBe(f.revision);
    expect(JSON.stringify(f.document)).toBe(before);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("생성된 Groom 메시를 원본 표면 목록에 섞지 않는다", () => {
    const f = fixture(); const derivative = new Mesh(f.geometry.clone());
    derivative.name = f.mesh.name; derivative.userData.characterAuthoringDerivative = "groom";
    f.root.add(derivative);
    expect(reconcileCharacterSurfaceInkTopology(f.document, "model-a", f.scene)).toBe(f.document);
    const group = rebuildCharacterSurfaceInkGroup(f.scene, f.document);
    expect(ribbons(group)).toHaveLength(1);
    disposeCharacterSurfaceInkGroup(group);
  });
});

/** 레이어 넷: 아래(불투명도 0.5) · 빈 레이어 · 위(불투명도 0.8, 획 불투명도 0.5) · 숨긴 레이어. */
function layered(f: ReturnType<typeof fixture>, upperStyle: Partial<CharacterSurfaceInkStroke["style"]> = {}): CharacterSurfaceInkDocument {
  const base = f.document.layers[0];
  const stroke = base.strokes[0];
  const layer = (layerId: string, name: string, strokes: readonly CharacterSurfaceInkStroke[], patch: { visible?: boolean; opacity?: number } = {}) => ({
    layerId, name, visible: patch.visible ?? true, locked: false, opacity: patch.opacity ?? 1, blendMode: "normal" as const, strokes,
  });
  return validateCharacterSurfaceInkDocument({
    version: 1,
    layers: [
      { ...base, opacity: 0.5 },
      layer("empty", "빈 레이어", []),
      layer("upper", "윗 레이어", [{ ...stroke, strokeId: "ink-upper", style: { ...stroke.style, opacity: 0.5, ...upperStyle } }], { opacity: 0.8 }),
      layer("hidden", "숨긴 레이어", [{ ...stroke, strokeId: "ink-hidden" }], { visible: false }),
    ],
  });
}

function withMtoonOutline(mesh: Mesh, hex: string): MeshBasicMaterial & { readonly outlineColorFactor: Color } {
  const material = Object.assign(new MeshBasicMaterial(), { isMToonMaterial: true, outlineColorFactor: new Color(hex) });
  mesh.material = material;
  return material;
}

describe("레이어 그룹(D4)", () => {
  it("레이어마다 문서 순서(맨 아래 먼저)로 그룹을 만들고 숨긴 레이어 그룹은 visible=false로 둔다", () => {
    const f = fixture();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f));
    expect(group.name).toBe(CHARACTER_SURFACE_INK_GROUP_NAME);
    expect(group.children.map((child) => child.userData.toonstudioSurfaceInkLayerId)).toEqual(["default", "empty", "upper", "hidden"]);
    for (const child of group.children) {
      expect(child).toBeInstanceOf(Group);
      // 선 범위(PSD)가 펜선 뿌리를 맨 위 그룹 하나로 찾도록 레이어 그룹도 펜선 표식을 단다.
      expect(child.userData.toonstudioSurfaceInk).toBe(true);
    }
    expect(group.children.map((child) => child.visible)).toEqual([true, true, true, false]);
    expect(group.children.map((child) => characterSurfaceInkLayerGroupInfo(child))).toEqual([
      { layerId: "default", name: "3D 펜선", opacity: 0.5, visible: true },
      { layerId: "empty", name: "빈 레이어", opacity: 1, visible: true },
      { layerId: "upper", name: "윗 레이어", opacity: 0.8, visible: true },
      { layerId: "hidden", name: "숨긴 레이어", opacity: 1, visible: false },
    ]);
    expect(characterSurfaceInkLayerGroupInfo(group)).toBeNull();
    expect(group.children.map((child) => ribbons(child).length)).toEqual([1, 0, 1, 1]);
    const visible: Mesh[] = [];
    group.traverseVisible((object) => { if (object instanceof Mesh) visible.push(object); });
    expect(visible.map((ink) => ink.userData.toonstudioSurfaceInkStrokeId)).toEqual(["ink", "ink-upper"]);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("리본에 레이어 · 획 표식을 달고 그리기 순서를 레이어 순번만큼 올린다", () => {
    const f = fixture();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f));
    const all = ribbons(group);
    expect(all.map((ink) => [ink.userData.toonstudioSurfaceInkLayerId, ink.userData.toonstudioSurfaceInkStrokeId, ink.renderOrder])).toEqual([
      ["default", "ink", CHARACTER_SURFACE_INK_RENDER_ORDER],
      ["upper", "ink-upper", CHARACTER_SURFACE_INK_RENDER_ORDER + 2],
      ["hidden", "ink-hidden", CHARACTER_SURFACE_INK_RENDER_ORDER + 3],
    ]);
    expect(CHARACTER_SURFACE_INK_RENDER_ORDER).toBe(10_000);
    for (const ink of all) {
      expect(ink.userData.toonstudioSurfaceInk).toBe(true);
      expect(ink.userData.characterAuthoringDerivative).toBe("surface-ink");
    }
    disposeCharacterSurfaceInkGroup(group);
  });

  it("재질 불투명도는 획 불투명도 × 레이어 불투명도이고 획 불투명도를 재질에 기억한다", () => {
    const f = fixture();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f));
    const materials = ribbons(group).map(ribbonMaterial);
    expect(materials.map((material) => material.opacity)).toEqual([0.5, expect.closeTo(0.4, 10), 1]);
    // 불투명한 리본도 반투명 패스에 둔다. 패스가 갈리면 위 레이어의 불투명 리본이 아래 레이어의 반투명 리본보다
    // 먼저 그려져(three.js 는 불투명 패스를 다 그린 뒤 반투명 패스를 그린다) 레이어 순서가 뒤집힌다.
    expect(materials.map((material) => material.transparent)).toEqual([true, true, true]);
    expect(materials.map((material) => material.userData.toonstudioSurfaceInkStrokeOpacity)).toEqual([1, 0.5, 1]);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("슬라이더 미리보기: 한 레이어의 불투명도만 제자리에서 바꾼다", () => {
    const f = fixture();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f));
    const [lower, upper, hidden] = ribbons(group).map(ribbonMaterial);
    const before = upper;
    expect(applyCharacterSurfaceInkLayerOpacity(group, "upper", 0.25)).toBe(1);
    expect(ribbonMaterial(ribbons(group)[1])).toBe(before);
    expect(upper.opacity).toBeCloseTo(0.125, 10);
    expect(group.children[2].userData.toonstudioSurfaceInkLayerOpacity).toBe(0.25);
    expect(lower.opacity).toBe(0.5);
    expect(hidden.opacity).toBe(1);
    expect(applyCharacterSurfaceInkLayerOpacity(group, "upper", 0.25)).toBe(0);
    expect(applyCharacterSurfaceInkLayerOpacity(group, "default", 1)).toBe(1);
    expect(lower.opacity).toBe(1);
    expect(lower.transparent).toBe(true);
    expect(applyCharacterSurfaceInkLayerOpacity(group, "missing", 0.5)).toBe(0);
    expect(applyCharacterSurfaceInkLayerOpacity(group, "upper", Number.NaN)).toBe(0);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("지우개 미리보기: 맞은 획 리본만 숨기고 되돌린다", () => {
    const f = fixture();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f));
    const restore = hideCharacterSurfaceInkStrokes(group, new Set(["ink-upper", "nothing"]));
    expect(ribbons(group).map((ink) => ink.visible)).toEqual([true, false, true]);
    restore();
    expect(ribbons(group).map((ink) => ink.visible)).toEqual([true, true, true]);
    disposeCharacterSurfaceInkGroup(group);
  });

  it("레이어 그룹 아래에서도 리본이 원본 메시 변환을 따라간다", () => {
    const f = fixture();
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f));
    group.position.set(1, -2, 0.5);
    f.root.rotation.set(0.3, -0.4, 0.2);
    f.mesh.position.set(0.2, 0.1, -0.3);
    f.scene.updateMatrixWorld(true);
    for (const ink of ribbons(group)) {
      ink.matrixWorld.elements.forEach((value, index) => expect(value).toBeCloseTo(f.mesh.matrixWorld.elements[index], 10));
    }
    disposeCharacterSurfaceInkGroup(group);
  });
});

describe("외곽선 색 따라가기(D10 렌더)", () => {
  const outline = { colorSource: "outline" as const, color: "#123456" };

  it("세션 외곽선 색 → 원본 메시 외곽선 색 → 저장된 색 순서로 고르고 고정 색 획은 그대로 둔다", () => {
    const f = fixture();
    withMtoonOutline(f.mesh, "#ff0000");
    const document = layered(f, outline);
    const colors = (options?: Parameters<typeof rebuildCharacterSurfaceInkGroup>[3]) => {
      const group = rebuildCharacterSurfaceInkGroup(f.scene, document, f.scene, options);
      const result = ribbons(group).map((ink) => `#${ribbonMaterial(ink).color.getHexString()}`);
      disposeCharacterSurfaceInkGroup(group);
      return result;
    };
    expect(colors()).toEqual(["#111111", "#ff0000", "#111111"]);
    expect(colors({ outline: { outlineColorHex: " #00FF00 ", shaderMode: "toon" } })).toEqual(["#111111", "#00ff00", "#111111"]);
    // 모델링 보기에서는 툰 재질 동기화처럼 세션 외곽선 색을 쓰지 않는다.
    expect(colors({ outline: { outlineColorHex: "#00ff00", shaderMode: "modeling" } })).toEqual(["#111111", "#ff0000", "#111111"]);
    expect(colors({ outline: { outlineColorHex: "blue" } })).toEqual(["#111111", "#ff0000", "#111111"]);
    f.mesh.material = new MeshBasicMaterial();
    expect(colors({ outline: { outlineColorHex: null } })).toEqual(["#111111", "#123456", "#111111"]);
  });

  it("외곽선을 따르는 재질에만 표식을 달고, 세션 색이 바뀌면 같은 재질의 색만 제자리에서 바꾼다", () => {
    const f = fixture();
    const mtoon = withMtoonOutline(f.mesh, "#ff0000");
    const group = rebuildCharacterSurfaceInkGroup(f.scene, layered(f, outline));
    const [lower, upper, hidden] = ribbons(group).map(ribbonMaterial);
    expect([lower, upper, hidden].map((material) => material.userData.toonstudioSurfaceInkColorSource)).toEqual([undefined, "outline", undefined]);
    expect(recolorCharacterSurfaceInkGroup(group, { outlineColorHex: "#0000ff", shaderMode: "toon" })).toBe(1);
    expect(ribbonMaterial(ribbons(group)[1])).toBe(upper);
    expect(upper.color.getHexString()).toBe("0000ff");
    expect(lower.color.getHexString()).toBe("111111");
    expect(recolorCharacterSurfaceInkGroup(group, { outlineColorHex: "#0000ff" })).toBe(0);
    expect(recolorCharacterSurfaceInkGroup(group, null)).toBe(1);
    expect(upper.color.getHexString()).toBe("ff0000");
    mtoon.outlineColorFactor.set("#abcdef");
    expect(recolorCharacterSurfaceInkGroup(group, undefined)).toBe(1);
    expect(upper.color.getHexString()).toBe("abcdef");
    f.mesh.material = new MeshBasicMaterial();
    expect(recolorCharacterSurfaceInkGroup(group, null)).toBe(1);
    expect(upper.color.getHexString()).toBe("123456");
    disposeCharacterSurfaceInkGroup(group);
  });
});
