import { readFileSync } from "node:fs";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import {
  Bone, Box3, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Skeleton,
  SkinnedMesh, Texture, Uint16BufferAttribute, Vector3, type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { visitStudioBg3dDrawnVertices } from "./studio-bg3d-vrm-sole";
import { measureStageVrmDetail } from "./studio-stage-vrm-details";

type Shot = Parameters<typeof measureStageVrmDetail>[1];
const shown = () => true;

function bounds(root: Object3D, shot: Shot, rendered: (mesh: Mesh) => boolean = shown) {
  const box = new Box3();
  const error = measureStageVrmDetail(root, shot, point => box.expandByPoint(point), rendered);
  expect(error).toBeNull();
  return box;
}

const models = [
  "sample", "Sendagaya_Shibu", "Vivi", "Vita", "Victoria_Rubin", "Sendagaya_Shino",
  "Sakurada_Fumiriya", "Darkness_Shibu", "AliciaSolid",
  ...["academy-female-blazer", "academy-male", "action-hunter", "chibi-mascot", "rofan-duke",
    "rofan-empress", "romance-female", "romance-male"].map(name => `toonstudio-hero-v1/${name}`),
];

async function load(name: string) {
  // 원본 VRM의 재질 그룹·스킨·모프를 유지하고 Node에서 이미지 해독만 생략한다.
  vi.stubGlobal("self", globalThis);
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  const bytes = readFileSync(new URL(`../../../../public/vrm/${name}.vrm`, import.meta.url));
  const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error(name + " 골격 누락");
  VRMUtils.combineSkeletons(vrm.scene);
  VRMUtils.rotateVRM0(vrm);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  rememberStagePortraitRig(vrm.scene, vrm.humanoid);
  return vrm;
}

afterEach(() => vi.unstubAllGlobals());

describe("장면에서 원고 캐릭터 확대", () => {
  it.each(models)("%s의 발끝·정수리와 양쪽 손가락을 담고 목 아래의 긴 머리는 얼굴 구도에서 뺀다", async name => {
    const { scene, humanoid } = await load(name);
    const expected = new Box3(), point = new Vector3();
    scene.traverseVisible(mesh => {
      if (!(mesh instanceof Mesh)) return;
      visitStudioBg3dDrawnVertices(mesh, i => expected.expandByPoint(mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld)));
    });
    expect(bounds(scene, "figure").equals(expected)).toBe(true);
    const face = bounds(scene, "headshot");
    expect(face.max.y).toBeCloseTo(expected.max.y, 5);
    const neck = humanoid.getRawBoneNode("neck");
    if (!neck) throw new Error("목 관절 누락");
    expect(face.min.y).toBeGreaterThanOrEqual(neck.getWorldPosition(point).y - 1e-6);
    expect(face.getSize(point).x).toBeLessThan(expected.getSize(new Vector3()).x * 0.6);
    for (const side of ["left", "right"] as const) {
      const hand = bounds(scene, `${side}Hand`);
      expect(hand.getSize(point).length()).toBeLessThan(0.26);
      for (const digit of ["Thumb", "Index", "Middle", "Ring", "Little"] as const) {
        const end = humanoid.getRawBoneNode(`${side}${digit}Distal`);
        if (!end) throw new Error(side + digit + " 끝마디 누락");
        expect(hand.distanceToPoint(end.getWorldPosition(point))).toBeLessThan(0.002);
      }
    }
  });

  it("같은 머리에 부착한 정규화 헤어와 원본 왕관은 담고 숨긴 도형과 편집 도우미는 뺀다", () => {
    const root = new Group(), head = new Bone(), normal = new Bone(), neck = new Bone();
    root.add(neck, normal);
    neck.add(head);
    head.position.y = normal.position.y = 1;
    const cube = new BoxGeometry(1, 1, 1);
    const crown = new Mesh(cube, new MeshBasicMaterial()), hair = new Mesh(cube), helper = new Mesh(cube);
    head.add(crown, helper);
    normal.add(hair);
    crown.position.y = 1;
    hair.position.x = 1;
    helper.position.y = 100;
    const rig = {
      getRawBoneNode: (key: string) => key === "head" ? head : key === "neck" ? neck : null,
      getNormalizedBoneNode: () => normal,
    };
    rememberStagePortraitRig(root, rig);
    root.updateMatrixWorld(true);
    const onlyActor = (mesh: Mesh) => mesh !== helper;
    const face = bounds(root, "headshot", onlyActor);
    expect(face.max.toArray()).toEqual([1.5, 2.5, 0.5]);
    normal.visible = false;
    expect(bounds(root, "headshot", onlyActor).max.x).toBe(0.5);
    crown.material.visible = false;
    expect(measureStageVrmDetail(root, "headshot", vi.fn(), onlyActor)).toBe("hidden");
  });

  it("겹친 양손의 분산 가중치와 재질·그리기 범위, 바뀐 모프와 포즈를 매번 읽는다", () => {
    const root = new Group(), left = new Bone(), finger = new Bone(), right = new Bone();
    left.add(finger);
    root.add(left, right);
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 3, 0, 0, 2, 1, 0, 999, 999, 999,
    ], 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(Array(7).fill([0, 1, 2, 0]).flat(), 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute([
      ...Array(3).fill([0.3, 0.3, 0.4, 0]).flat(), ...Array(4).fill([0, 0, 1, 0]).flat(),
    ], 4));
    geometry.setIndex([0, 1, 2, 3, 4, 5]);
    geometry.addGroup(0, 3, 0);
    geometry.addGroup(3, 3, 1);
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [new Float32BufferAttribute([0, 0, 1, ...Array(18).fill(0)], 3)];
    const a = new MeshBasicMaterial(), b = new MeshBasicMaterial();
    const skin = new SkinnedMesh(geometry, [a, b]);
    root.add(skin);
    skin.bind(new Skeleton([left, finger, right]));
    rememberStagePortraitRig(root, { getRawBoneNode: key => key === "leftHand" ? left : key === "rightHand" ? right : null });
    const parent = new Group().add(root);
    parent.position.set(1, 2, -3);
    parent.rotation.set(0.1, 1.5, -0.2);
    parent.scale.set(0.7, 1.3, 1.1);
    parent.updateMatrixWorld(true);
    const expected = (...ids: number[]) => new Box3().setFromPoints(
      ids.map(i => skin.getVertexPosition(i, new Vector3()).applyMatrix4(skin.matrixWorld)),
    );
    const first = bounds(root, "leftHand");
    expect(first.equals(expected(0, 1, 2))).toBe(true);
    expect(bounds(root, "rightHand").equals(expected(3, 4, 5))).toBe(true);
    skin.morphTargetInfluences![0] = 0.8;
    finger.rotation.z = 0.4;
    right.position.x = -2;
    parent.updateMatrixWorld(true);
    const next = bounds(root, "leftHand");
    expect(next.equals(first)).toBe(false);
    expect(next.equals(expected(0, 1, 2))).toBe(true);
    b.visible = false;
    expect(bounds(root, "figure").equals(next)).toBe(true);
    b.visible = true;
    geometry.setDrawRange(3, 3);
    expect(bounds(root, "figure").equals(expected(3, 4, 5))).toBe(true);
    expect(measureStageVrmDetail(root, "leftHand", vi.fn(), shown)).toBe("hidden");
    geometry.getAttribute("skinIndex").setZ(3, 30);
    expect(measureStageVrmDetail(root, "rightHand", vi.fn(), shown)).toBe("unavailable");
  });

  it("원고 등록 누락, 원본 관절 누락과 가려진 인물을 구별한다", () => {
    const root = new Group(), include = vi.fn();
    expect(measureStageVrmDetail(root, "figure", include, shown)).toBe("unavailable");
    rememberStagePortraitRig(root, { getRawBoneNode: () => null });
    expect(measureStageVrmDetail(root, "leftHand", include, shown)).toBe("joint");
    expect(measureStageVrmDetail(root, "figure", include, shown)).toBe("hidden");
    expect(include).not.toHaveBeenCalled();
  });
});
