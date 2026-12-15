import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Box3, Quaternion, Ray, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { ExtendedTriangle } from "three-mesh-bvh";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3 } from "../character-platform/pose-document/character-pose-runtime-adapter";
import { planCharacterPoseAuthoringInput } from "../character-platform/runtime/character-pose-authoring-input";
import { PERFORMANCE_GALLERY_MODELS } from "../character-platform/sculpt-workspace/character-performance-sheets";
import { isStudioHumanoidBoneName } from "./humanoid-bones";
import { fitStudioVrmHandPresetContact, fitStudioVrmHandPresetEdits } from "./studio-vrm-hand-preset-contact";
import { createStudioVrmHandPose, type StudioVrmHandSide } from "./studio-vrm-hand-poses";
import { applyFingerRotations, type FingerRotationMap } from "./studio-vrm-poser-utils";
import { prepareStudioVrmWristSurface } from "./studio-vrm-wrist-surface";
import { selectableSampleVrmUrl } from "./vrm-library";

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => vi.unstubAllGlobals());

async function load(id: string) {
  const bundledUrl = selectableSampleVrmUrl(id);
  if (!bundledUrl?.startsWith("/vrm/")) throw new Error("손 모양을 촬영하는 캐릭터가 필요합니다.");
  const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
  const loader = new GLTFLoader();
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  loader.register(parser => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  VRMUtils.combineSkeletons(gltf.scene);
  const source: VRM = gltf.userData.vrm;
  if (source.meta.metaVersion === "0") VRMUtils.rotateVRM0(source);
  return { source, bundledUrl };
}

type Face = { readonly triangle: ExtendedTriangle; readonly box: Box3 };

/** 검지·중지와 만나는 엄지 근위·원위만 잰다. 손바닥과 이어진 엄지 뿌리는 뺀다. */
function skinSurfaces(mesh: SkinnedMesh, side: StudioVrmHandSide) {
  mesh.skeleton.update();
  const { geometry } = mesh;
  const index = geometry.index;
  if (!index) throw new Error("바디의 삼각형 순서가 필요합니다.");
  const weights = geometry.getAttribute("skinWeight"), joints = geometry.getAttribute("skinIndex");
  const prefix = side === "left" ? "LeftHand" : "RightHand";
  const roles = mesh.skeleton.bones.map<"palm" | "base" | "thumb" | "index" | "middle" | "other">(bone => {
    const name = bone.name.split(prefix)[1];
    if (name === "") return "palm";
    if (name === "Thumb1") return "base";
    if (name?.startsWith("Thumb")) return "thumb";
    if (name?.startsWith("Index")) return "index";
    if (name?.startsWith("Middle")) return "middle";
    return "other";
  });
  const surfaces: Record<"thumb" | "index" | "middle" | "palm", Face[]> = { thumb: [], index: [], middle: [], palm: [] };
  const vertices = new Map<number, Vector3>();
  const point = (id: number) => {
    const known = vertices.get(id);
    if (known) return known;
    const mm = mesh.getVertexPosition(id, new Vector3()).applyMatrix4(mesh.matrixWorld).multiplyScalar(1000);
    vertices.set(id, mm);
    return mm;
  };
  for (let i = 0; i < index.count; i += 3) {
    const sum = { palm: 0, base: 0, thumb: 0, index: 0, middle: 0, other: 0 };
    for (let j = i; j < i + 3; ++j) {
      const v = index.getX(j);
      for (let k = 0; k < weights.itemSize; ++k) {
        sum[roles[joints.getComponent(v, k)]] += weights.getComponent(v, k);
      }
    }
    const region = (["thumb", "index", "middle", "palm"] as const).reduce((a, b) => sum[a] >= sum[b] ? a : b);
    if (sum[region] <= Math.max(sum.other, sum.base)) continue;
    const triangle = new ExtendedTriangle(point(index.getX(i)), point(index.getX(i + 1)), point(index.getX(i + 2)));
    surfaces[region].push({ triangle, box: new Box3().setFromPoints([triangle.a, triangle.b, triangle.c]) });
  }
  return surfaces;
}

// 교차하면 0을 반환한다. 허용 간격보다 먼 2mm 밖의 삼각형 쌍은 검사하지 않는다.
function minimumGap(thumb: Face[], others: Face[]) {
  let best = Infinity;
  for (const { triangle, box } of thumb) {
    const search = box.clone().expandByScalar(2);
    for (const other of others) {
      if (!search.intersectsBox(other.box)) continue;
      best = Math.min(best, triangle.distanceToTriangle(other.triangle));
      if (best === 0) return 0;
    }
  }
  return best;
}

function palmNormal(source: VRM, side: StudioVrmHandSide) {
  const position = (name: "Hand" | "IndexProximal" | "MiddleProximal" | "LittleProximal") => {
    const node = source.humanoid.getRawBoneNode(`${side}${name}`);
    if (!node) throw new Error("손바닥의 방향을 계산할 수 없습니다.");
    return node.getWorldPosition(new Vector3());
  };
  return position("IndexProximal").sub(position("LittleProximal"))
    .cross(position("MiddleProximal").sub(position("Hand"))).normalize().multiplyScalar(side === "left" ? -1 : 1);
}

// 손바닥 법선으로 겹쳐 보이는 곳에서 엄지가 손바닥과 다른 손가락 사이에 갇히면 실패한다.
function checkOutside(thumb: Face[], finger: Face[], outward: Vector3) {
  const ray = new Ray(), hit = new Vector3();
  const intersects = ({ triangle: t }: Face) => ray.intersectTriangle(t.a, t.b, t.c, false, hit) !== null;
  let overlap = 0;
  for (const { triangle } of thumb) {
    triangle.getMidpoint(ray.origin);
    ray.direction.copy(outward);
    if (finger.some(intersects)) throw new Error("엄지가 접힌 손가락 안쪽에 있습니다.");
    ray.direction.negate();
    if (finger.some(intersects)) ++overlap;
  }
  expect(overlap).toBeGreaterThan(0);
}

const sides = ["left", "right"] as const;
const capture = (source: VRM) => captureCharacterPoseRuntimeV3({
  source, poseId: "fist", generationId: 0, includeFingers: true,
});

function checkRotation(source: VRM, saved: ReturnType<typeof capture>) {
  const current = capture(source);
  for (const [name, expected] of Object.entries(saved.bones)) {
    const actual = current.bones[name];
    if (!actual) throw new Error("저장한 관절이 없습니다. " + name);
    expect(new Quaternion(...actual).angleTo(new Quaternion(...expected)), name).toBeLessThan(1e-6);
  }
}

it.each(PERFORMANCE_GALLERY_MODELS)("%s 작업실·독립 포저·촬영의 양손 주먹이 같고 확인한 바디만 보정한다", async id => {
  const { source, bundledUrl } = await load(id);
  const fingers = { ...createStudioVrmHandPose("left", "fist"), ...createStudioVrmHandPose("right", "fist") };
  for (const side of sides) expect(fitStudioVrmHandPresetEdits(source, side, "fist", fingers)).toBe(fingers);
  prepareStudioVrmWristSurface(source.scene, { bundledUrl });
  const previous = capture(source);
  const input = { source, previous, kind: "manual" as const, bones: {}, fingers };
  const saved = planCharacterPoseAuthoringInput({ ...input, handPreset: "fist" });
  if (!id.startsWith("ts-vrm-hero-v1-")) {
    for (const side of sides) expect(fitStudioVrmHandPresetEdits(source, side, "fist", fingers)).toBe(fingers);
    expect(saved).toEqual(planCharacterPoseAuthoringInput(input));
    VRMUtils.deepDispose(source.scene);
    return;
  }
  const mesh = source.scene.getObjectByName("TS_Body");
  if (!(mesh instanceof SkinnedMesh)) throw new Error("실측할 바디가 없습니다.");
  const left = fitStudioVrmHandPresetEdits(source, "left", "fist", fingers);
  expect(left.rightThumbMetacarpal).toBe(fingers.rightThumbMetacarpal);
  const both = fitStudioVrmHandPresetEdits(source, "right", "fist", left);
  expect(capture(source)).toEqual(previous);
  applyFingerRotations(source, both);
  checkRotation(source, saved);

  // 촬영기와 같이 먼저 표준 주먹을 적용하고, 접촉 보정기의 반환값을 사용하지 않아도 일치해야 한다.
  applyFingerRotations(source, fingers);
  for (const side of sides) {
    const initial = skinSurfaces(mesh, side);
    expect(minimumGap(initial.thumb, initial.index)).toBe(0);
    fitStudioVrmHandPresetContact(source, side, "fist", fingers);
  }
  checkRotation(source, saved);
  applyCharacterPoseRuntimeV3(source, previous);
  checkRotation(source, previous);
  applyCharacterPoseRuntimeV3(source, saved);
  source.scene.updateMatrixWorld(true);
  checkRotation(source, saved);
  for (const side of sides) {
    const { thumb, index, middle, palm } = skinSurfaces(mesh, side);
    const outward = palmNormal(source, side);
    expect(palm.length).toBeGreaterThan(0);
    expect(minimumGap(thumb, palm)).toBeGreaterThan(0);
    for (const finger of [index, middle]) {
      const gap = minimumGap(thumb, finger);
      expect(gap).toBeGreaterThan(0.2);
      expect(gap).toBeLessThan(1.8);
      checkOutside(thumb, finger, outward);
    }
  }
  VRMUtils.deepDispose(source.scene);
}, 30_000);

it("잠긴 마디·일부 적용·수동 조정·인식 입력·다른 손짓과 교체된 바디에는 개입하지 않는다", async () => {
  const { source, bundledUrl } = await load("ts-vrm-hero-v1-academy-male");
  prepareStudioVrmWristSurface(source.scene, { bundledUrl });
  const fingers = createStudioVrmHandPose("left", "fist");
  const previous = capture(source);
  const input = { source, previous, kind: "manual" as const, bones: {}, fingers };
  const fitted = fitStudioVrmHandPresetEdits(source, "left", "fist", fingers);
  expect(fitted.leftThumbMetacarpal).not.toEqual(fingers.leftThumbMetacarpal);
  for (const [name, value] of Object.entries(fingers)) {
    const partial: FingerRotationMap = Object.fromEntries(Object.entries(fingers).filter(([key]) => key !== name));
    expect(fitStudioVrmHandPresetEdits(source, "left", "fist", partial)).toBe(partial);
    const manual = { ...fingers, [name]: [value[0] + 0.001, value[1], value[2]] as const };
    expect(fitStudioVrmHandPresetEdits(source, "left", "fist", manual)).toBe(manual);
    if (!isStudioHumanoidBoneName(name)) throw new Error("유효한 손가락 관절이 필요합니다.");
    if (!/Thumb|Index/u.test(name)) expect(fitted[name]).toEqual(value);
  }
  const locked = { ...input, lockedBones: ["leftLittleDistal"] };
  expect(planCharacterPoseAuthoringInput({ ...locked, handPreset: "fist" })).toEqual(planCharacterPoseAuthoringInput(locked));
  const photo = { ...input, kind: "photo" as const };
  expect(planCharacterPoseAuthoringInput({ ...photo, handPreset: "fist" })).toEqual(planCharacterPoseAuthoringInput(photo));
  const oneHand = planCharacterPoseAuthoringInput({ ...input, handPreset: "fist" });
  expect(oneHand.bones.rightThumbDistal).toEqual(previous.bones.rightThumbDistal);
  expect(oneHand.bones.leftThumbDistal).not.toEqual(planCharacterPoseAuthoringInput(input).bones.leftThumbDistal);
  for (const pose of ["peace", "thumbsUp", "rockRoll", "callMe", "open", "holding"] as const) {
    const other = createStudioVrmHandPose("left", pose);
    expect(fitStudioVrmHandPresetEdits(source, "left", pose, other)).toBe(other);
  }
  const mesh = source.scene.getObjectByName("TS_Body");
  if (!(mesh instanceof SkinnedMesh)) throw new Error("보정한 바디가 없습니다.");
  const verified = mesh.geometry;
  mesh.geometry = verified.clone();
  expect(fitStudioVrmHandPresetEdits(source, "left", "fist", fingers)).toBe(fingers);
  mesh.geometry.dispose();
  mesh.geometry = verified;
  const weights = verified.getAttribute("skinWeight");
  verified.setAttribute("skinWeight", weights.clone());
  expect(fitStudioVrmHandPresetEdits(source, "left", "fist", fingers)).toBe(fingers);
  verified.setAttribute("skinWeight", weights);
  expect(fitStudioVrmHandPresetEdits(source, "left", "fist", fingers)).toEqual(fitted);
  verified.getAttribute("position").needsUpdate = true;
  expect(fitStudioVrmHandPresetEdits(source, "left", "fist", fingers)).toBe(fingers);
  expect(capture(source)).toEqual(previous);
  VRMUtils.deepDispose(source.scene);
});
