// @vitest-environment node
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { DoubleSide, Ray, SkinnedMesh, Vector3, type Matrix4, type Mesh, type Object3D } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POSER_FINGER_BONES, POSER_KNOWN_BONES, pickNaturalIdlePose } from "../studio-pose-presets";
import { loadBundledCharacter } from "../vrm/studio-vrm-bundled-character.test-fixture";
import { applyBodyScale, applyPoseToVrm, correctVrmHangingHandPalmTwist, stripFingerBones } from "../vrm/studio-vrm-poser-utils";
import { measureVrmPropRigMetrics, scaleVrmPropRigMetrics } from "../vrm/studio-vrm-prop-rig";
import { readStudioBg3dArtworkPropMesh } from "./studio-bg3d-artwork-prop";
import { disposeSharedStudioBg3dValidationWorker } from "./studio-bg3d-glb-validation-worker-client";
import { StudioBg3dValidationWorkerTestFixture } from "./studio-bg3d-glb-validation-worker.test-fixture";
import { readStageArtworkGrip } from "./studio-stage-artwork-grip";
import { createStageArtworkGripFixture } from "./studio-stage-artwork-grip.test-fixture";
import { fitStageVrmArtworkContact } from "./studio-stage-vrm-artwork-contact";

class ArtworkValidationWorker extends StudioBg3dValidationWorkerTestFixture {
  constructor(_url: URL | string, options?: WorkerOptions) {
    super();
    if (options?.name !== "toonstudio-bg3d-glb-validator") throw new Error("검증 외 Worker는 사용할 수 없습니다.");
  }
}
const cleanup: (() => void)[] = [];
beforeEach(() => {
  vi.stubGlobal("Worker", ArtworkValidationWorker);
});
afterEach(() => {
  for (const dispose of cleanup.splice(0)) dispose();
  disposeSharedStudioBg3dValidationWorker();
  vi.unstubAllGlobals();
});

const ARTWORK_CONTACT_MODELS = {
  "toonstudio-hero-v1/academy-female-blazer": "toonstudio-hero-v1/academy-female-blazer.vrm",
  Sendagaya_Shino: "Sendagaya_Shino.vrm",
} as const;
type ArtworkContactModel = keyof typeof ARTWORK_CONTACT_MODELS;

async function scene(name: ArtworkContactModel, thickness: number) {
  const artwork = await createStageArtworkGripFixture(thickness);
  cleanup.push(artwork.dispose);
  const { model, host, entry } = artwork;
  const grip = readStageArtworkGrip(host, model);
  const mesh = readStudioBg3dArtworkPropMesh(entry.root, { normalizationScale: entry.root.scale.x });
  if (!grip || !mesh) throw new Error("원화 소품 검증 실패");
  const vrm = await loadBundledCharacter(ARTWORK_CONTACT_MODELS[name]);
  cleanup.push(() => VRMUtils.deepDispose(vrm.scene));
  vrm.update(0);
  const metrics = measureVrmPropRigMetrics(vrm);
  const pose = pickNaturalIdlePose(name);
  applyPoseToVrm(vrm, stripFingerBones(pose.bones), 0, undefined, { skipPalmCorrect: true });
  correctVrmHangingHandPalmTwist(vrm);
  vrm.scene.position.set(1.7, 0.23, -2.6);
  vrm.scene.rotation.y += 0.71;
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  const worldScale = model.scale[0] * grip.normalizationScale;
  expect(worldScale * grip.geometry.height).toBeCloseTo(0.14, 5);
  return { mesh, vrm, metrics, geometry: grip.geometry, worldScale };
}

/** 단면 계산과 독립적으로 GLB의 삼각형에 광선을 쏜다. 반대편을 통과하면 큰 음수로 잡힌다. */
function signedGaps(vrm: VRM, side: "left" | "right", mesh: Mesh, matrix: Matrix4, worldScale: number) {
  const inverse = matrix.clone().multiply(mesh.matrix).invert();
  const surface = new MeshBVH(mesh.geometry.clone());
  const bones = new Map<Object3D, string>();
  for (const name of [`${side}Hand` as const, ...POSER_FINGER_BONES]) {
    if (!name.startsWith(side)) continue;
    const part = name.match(/Thumb|Index|Middle|Ring|Little|Hand/u)?.[0];
    const raw = vrm.humanoid.getRawBoneNode(name);
    if (part && raw) bones.set(raw, part);
  }
  const gaps = new Map<string, number>();
  const p = new Vector3(), ray = new Ray();
  vrm.scene.traverseVisible(node => {
    if (!(node instanceof SkinnedMesh)) return;
    const parts = node.skeleton.bones.map(bone => bones.get(bone));
    if (!parts.some(Boolean)) return;
    const indices = node.geometry.getAttribute("skinIndex"), weights = node.geometry.getAttribute("skinWeight");
    const local = inverse.clone().multiply(node.matrixWorld);
    for (let i = 0; i < indices.count; i++) {
      const part = parts[indices.getX(i)];
      if (!part || weights.getX(i) < 0.5) continue;
      node.getVertexPosition(i, p).applyMatrix4(local);
      const sign = part === "Thumb" ? 1 : -1;
      ray.origin.set(p.x, p.y, sign);
      ray.direction.set(0, 0, -sign);
      const hit = surface.raycastFirst(ray, DoubleSide);
      if (!hit) continue;
      const gap = (p.z - hit.point.z) * sign * worldScale * 1000;
      gaps.set(part, Math.min(gaps.get(part) ?? Infinity, gap));
    }
  });
  surface.geometry.dispose();
  return Object.fromEntries(gaps);
}

function poseOf(vrm: VRM, except?: "left" | "right") {
  return POSER_KNOWN_BONES.filter(name => !except || !name.startsWith(except) || !POSER_FINGER_BONES.includes(name))
    .map(name => vrm.humanoid.getNormalizedBoneNode(name)?.quaternion.toArray());
}

function expectContact(gaps: Record<string, number>, label: string) {
  const measured = Object.values(gaps);
  const values = `${label} (mm) min=${Math.min(...measured)} max=${Math.max(...measured)} ${JSON.stringify(gaps)}`;
  for (const part of ["Thumb", "Index", "Middle", "Ring", "Little", "Hand"]) {
    expect(gaps[part], values).toBeGreaterThan(-1.5);
    expect(gaps[part], values).toBeLessThan(3);
  }
  expect(Math.max(gaps.Thumb, Math.min(gaps.Index, gaps.Middle, gaps.Ring, gaps.Little)), values).toBeLessThan(2);
}

describe("원화 판형 소품과 연결 인물의 손 접촉", () => {
  it.each<{ name: ArtworkContactModel; thickness: number }>([
    { name: "toonstudio-hero-v1/academy-female-blazer", thickness: 0.05 },
    { name: "toonstudio-hero-v1/academy-female-blazer", thickness: 0.09 },
    { name: "Sendagaya_Shino", thickness: 0.05 },
    { name: "Sendagaya_Shino", thickness: 0.09 },
  ])("$name 양손으로 14cm GLB 양면을 엄지와 손바닥·네 손가락으로 받친다 (두께 비율 $thickness)", async ({ name, thickness }) => {
    const input = await scene(name, thickness);
    const { vrm, mesh, worldScale } = input;
    const original = poseOf(vrm);
    for (const side of ["left", "right"] as const) {
      const other = poseOf(vrm, side);
      vrm.scene.visible = false;
      const contact = fitStageVrmArtworkContact({ ...input, side });
      if (!contact) throw new Error(`${name} ${side} 손 접촉 실패`);
      vrm.scene.visible = true;
      vrm.update(0);
      vrm.scene.updateMatrixWorld(true);
      expect(poseOf(vrm, side)).toEqual(other);
      expect(contact.verify()).toBe(true);
      expect(contact.matrix.determinant()).toBeCloseTo(worldScale ** 3, 7);
      const gaps = signedGaps(vrm, side, mesh, contact.matrix, worldScale);
      expectContact(gaps, `${name} ${thickness} ${side}`);
      expect(fitStageVrmArtworkContact({ ...input, side })).toBeNull();
      contact.release();
      contact.release();
      expect(contact.verify()).toBe(false);
      expect(poseOf(vrm)).toEqual(original);
      const again = fitStageVrmArtworkContact({ ...input, side });
      expect(again?.matrix.elements).toEqual(contact.matrix.elements);
      again?.release();
      expect(poseOf(vrm)).toEqual(original);
    }
  });

  it("키와 너비가 다른 배우에서도 잠긴 손목과 소품의 14cm 실측 크기를 유지한다", async () => {
    const input = await scene("toonstudio-hero-v1/academy-female-blazer", 0.09);
    const { vrm, mesh, worldScale } = input;
    const bodyScale = { height: 1.04, width: 0.98 };
    applyBodyScale(vrm, bodyScale);
    const metrics = scaleVrmPropRigMetrics(input.metrics, bodyScale);
    const pose = poseOf(vrm, "right");
    const contact = fitStageVrmArtworkContact({ ...input, metrics, side: "right", locked: ["rightHand"] });
    if (!contact) throw new Error("체형 조절 후 오른손 접촉 실패");
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    expect(contact.verify()).toBe(true);
    expect(poseOf(vrm, "right")).toEqual(pose);
    const length = new Vector3(0, input.geometry.height, 0).applyMatrix4(contact.matrix)
      .distanceTo(new Vector3().applyMatrix4(contact.matrix));
    expect(length).toBeCloseTo(0.14, 5);
    expectContact(signedGaps(vrm, "right", mesh, contact.matrix, worldScale), "체형 조절 후 오른손");
    contact.release();
  });

  it("잠근 마디·미측정 손·손 피부 누락은 거절하고 도중에 바꾼 자세는 해제해도 보존한다", async () => {
    const input = { ...await scene("toonstudio-hero-v1/academy-female-blazer", 0.05), side: "right" as const };
    const { vrm, metrics, geometry } = input;
    const original = poseOf(vrm);
    expect(fitStageVrmArtworkContact({ ...input, locked: ["rightIndexDistal"] })).toBeNull();
    expect(fitStageVrmArtworkContact({ ...input, geometry: { ...geometry, plate: undefined } })).toBeNull();
    expect(fitStageVrmArtworkContact({ ...input, worldScale: 2 })).toBeNull();
    expect(fitStageVrmArtworkContact({ ...input, metrics: { ...metrics, handSockets: {
      ...metrics.handSockets, rightHand: { ...metrics.handSockets.rightHand, source: "derived" },
    } } })).toBeNull();
    const visible: SkinnedMesh[] = [];
    vrm.scene.traverseVisible(node => { if (node instanceof SkinnedMesh) visible.push(node); });
    for (const mesh of visible) mesh.visible = false;
    expect(fitStageVrmArtworkContact(input)).toBeNull();
    for (const mesh of visible) mesh.visible = true;
    const materials = new Set(visible.flatMap(mesh => mesh.material).filter(material => material.visible));
    for (const material of materials) material.visible = false;
    expect(fitStageVrmArtworkContact(input)).toBeNull();
    for (const material of materials) material.visible = true;
    expect(poseOf(vrm)).toEqual(original);
    const contact = fitStageVrmArtworkContact({ ...input, locked: ["leftThumbDistal"] });
    const joint = vrm.humanoid.getNormalizedBoneNode("rightThumbDistal");
    if (!contact || !joint) throw new Error("손가락 접촉 실패");
    expect(contact.verify()).toBe(true);
    for (const material of materials) material.visible = false;
    expect(contact.verify()).toBe(false);
    for (const material of materials) material.visible = true;
    expect(contact.verify()).toBe(true);
    const x = vrm.scene.position.x;
    vrm.scene.position.x += 0.1;
    expect(contact.verify()).toBe(false);
    vrm.scene.position.x = x;
    expect(contact.verify()).toBe(true);
    const before = joint.quaternion.clone();
    joint.rotation.z += 0.1;
    const changed = joint.quaternion.clone();
    expect(changed.equals(before)).toBe(false);
    expect(contact.verify()).toBe(false);
    contact.release();
    expect(joint.quaternion.equals(changed)).toBe(true);
  });
});
