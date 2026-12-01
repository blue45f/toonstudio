import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Matrix3, Vector3, type Mesh, type Object3D, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { AVATAR_FORGE_PRESETS, createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { StudioVrmExportError } from "./studio-vrm-export-error";
import { readStudioVrmExportGlb, writeStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import {
  convertStudioVrmToVrm0,
  studioVrm0FileName,
  studioVrm0ReadsAsUniVrmPreset,
  studioVrm0SpheresForCollider,
} from "./studio-vrm-export-vrm0";
import { rotateStudioVrmGlbToVrm0Space, skinStudioVrm0Chest, studioVrm0RestWorldMatrices } from "./studio-vrm-export-vrm0-geometry";
import { studioVrm0ShadingFromVrm1 } from "./studio-vrm-export-vrm0-materials";
import {
  addStudioVrmCustomExpression,
  checkStudioVrmCustomExpressionName,
  renameStudioVrmCustomExpression,
} from "./studio-vrm-generate-expressions";
import {
  createStudioVrmGenerateExportMetaDraft,
  validateStudioVrmGenerateExportMeta,
} from "./studio-vrm-generate-export-meta";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";

type Json = Record<string, any>;

async function loadVrm(bytes: Uint8Array): Promise<{ vrm: VRM; json: Json }> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes.slice().buffer as ArrayBuffer, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("expected a VRM");
  return { vrm, json: (gltf.parser as unknown as { json: Json }).json };
}

/** 앱(`loadStudioVrmAsset` → `settleVrmPhysics`)처럼 VRM 0.0 은 돌린 뒤 스프링을 지금 장면 기준으로 다시 잡는다. */
async function loadPair(presetId: string | undefined, input: Parameters<typeof createStudioVrmGenerateRecipe>[0] = {}) {
  const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId, ...input }));
  const vrm0 = convertStudioVrmToVrm0(vrm1);
  const a = await loadVrm(vrm1);
  const b = await loadVrm(vrm0);
  VRMUtils.rotateVRM0(b.vrm);
  for (const { vrm } of [a, b]) {
    vrm.scene.updateMatrixWorld(true);
    vrm.springBoneManager?.reset();
  }
  return { vrm1, vrm0, a, b };
}

function skinnedMeshes(vrm: VRM): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = [];
  vrm.scene.traverse((object) => {
    if ((object as SkinnedMesh).isSkinnedMesh) meshes.push(object as SkinnedMesh);
  });
  return meshes;
}

function bodyMesh(vrm: VRM): SkinnedMesh {
  const mesh = skinnedMeshes(vrm).find((entry) => entry.name === "Body");
  if (!mesh) throw new Error("expected a Body mesh");
  return mesh;
}

/** 정점 하나가 그 본에 실린 가중치 합. */
function weightOn(mesh: SkinnedMesh, vertex: number, bone: Object3D): number {
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  let sum = 0;
  for (let slot = 0; slot < 4; slot += 1) {
    if (mesh.skeleton.bones[joints.getComponent(vertex, slot)] === bone) sum += weights.getComponent(vertex, slot);
  }
  return sum;
}

function widestVertexGap(a: VRM, b: VRM, filter: (mesh: Mesh) => boolean = () => true): number {
  const left = skinnedMeshes(a);
  const right = skinnedMeshes(b);
  expect(right.map((mesh) => mesh.name)).toEqual(left.map((mesh) => mesh.name));
  let widest = 0;
  left.forEach((mesh, index) => {
    if (!filter(mesh)) return;
    const other = right[index]!;
    const count = mesh.geometry.getAttribute("position").count;
    for (let vertex = 0; vertex < count; vertex += 1) {
      const p = mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld);
      const q = other.getVertexPosition(vertex, new Vector3()).applyMatrix4(other.matrixWorld);
      widest = Math.max(widest, p.distanceTo(q));
    }
  });
  return widest;
}

const TINY_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
  (character) => character.charCodeAt(0),
);

/** 템플릿에서 커스텀 표정을 더해 이름을 바꾼 생성 상태. 이름은 앱의 이름 규칙을 통과해야 한다. */
function withCustomExpressions(presetId: string, names: readonly string[]): AvatarForgeState {
  let expressions: Parameters<typeof addStudioVrmCustomExpression>[0] = undefined;
  for (const name of names) {
    const added = addStudioVrmCustomExpression(expressions, "shock");
    if (!added.name) throw new Error("expected room for another custom expression");
    const renamed = name === added.name ? { ok: true as const, authoring: added.authoring } : renameStudioVrmCustomExpression(added.authoring, added.name, name);
    if (!renamed.ok) throw new Error(`expected the rename to ${name} to succeed`);
    expressions = renamed.authoring;
  }
  return withAvatarForgeVrmAuthoring(createAvatarForgeState(presetId), { expressions });
}

describe("VRM 1.0 → VRM 0.0 compatibility export", () => {
  it("writes a VRM 0.0 file with only the VRM extension, which three-vrm reads as version 0", async () => {
    const { vrm0, b } = await loadPair("pop-twin");
    const json = readStudioVrmExportGlb(vrm0).json as Json;
    expect(json.extensionsUsed).toContain("VRM");
    expect(JSON.stringify(json)).not.toMatch(/VRMC_/u);
    expect(json.extensions.VRM.specVersion).toBe("0.0");
    expect(b.vrm.meta.metaVersion).toBe("0");
    const bones = (json.extensions.VRM.humanoid.humanBones as Json[]).map((bone) => bone.bone);
    // VRM 0.0 엄지는 Proximal·Intermediate·Distal — 1.0 의 Metacarpal 이 0.0 의 Proximal 이다.
    expect(bones).toEqual(expect.arrayContaining(["leftThumbProximal", "leftThumbIntermediate", "leftThumbDistal"]));
    expect(bones.some((name) => /Metacarpal/u.test(name))).toBe(false);
    expect(Object.keys(b.vrm.humanoid.humanBones)).toHaveLength(bones.length);
  }, 60_000);

  it.each(["pop-twin", "hime-noble"])(
    "puts every bone and skinned vertex of %s back where VRM 1.0 has them once rotateVRM0 turns it around",
    async (presetId) => {
      const { a, b } = await loadPair(presetId);
      for (const name of Object.keys(a.vrm.humanoid.humanBones)) {
        const left = a.vrm.humanoid.getRawBoneNode(name as never)!.getWorldPosition(new Vector3());
        const right = b.vrm.humanoid.getRawBoneNode(name as never)!.getWorldPosition(new Vector3());
        expect(left.distanceTo(right), name).toBeLessThan(1e-6);
      }
      expect(widestVertexGap(a.vrm, b.vrm)).toBeLessThan(1e-5);
    },
    60_000,
  );

  it("keeps every expression, custom ones included, and moves the face the same way", async () => {
    // 1.0 은 커스텀 이름이 1.0 프리셋 키와만 겹치지 않게 막으므로 "Joy"·"fun" 은 쓸 수 있다. UniVRM 0.x 는 presetName 이
    // unknown 인 묶음의 name 을 다시 프리셋으로 읽어서, 그대로 두면 joy·fun 프리셋과 키가 겹친다(아래 이름 규칙 시험).
    const { vrm0, a, b } = await loadPair(undefined, { state: withCustomExpressions("hime-noble", ["shock", "Joy", "fun"]) });
    const groups = (readStudioVrmExportGlb(vrm0).json as Json).extensions.VRM.blendShapeMaster.blendShapeGroups as Json[];
    expect(groups.find((group) => group.presetName === "joy")?.name).toBe("Joy");
    expect(groups.find((group) => group.presetName === "fun")?.name).toBe("Fun");
    expect(groups.filter((group) => group.presetName === "unknown").map((group) => group.name).sort())
      .toEqual(["Joy custom", "Surprised", "fun custom", "shock"]);
    // 커스텀 표정의 바인드는 한 틱 뒤에 붙는다(three-vrm 이 기다리지 않는 비동기 콜백으로 붙인다).
    await new Promise((resolve) => setTimeout(resolve, 0));
    const names = a.vrm.expressionManager!.expressions.map((expression) => expression.expressionName);
    expect(names).toEqual(expect.arrayContaining(["shock", "Joy", "fun", "happy"]));
    // VRM 0.0 에는 surprised 프리셋이 없어, VRoid 처럼 같은 이름의 사용자 표정으로 남긴다.
    const renamedTo: Readonly<Record<string, string>> = { surprised: "Surprised", Joy: "Joy custom", fun: "fun custom" };
    const mapped = (name: string) => renamedTo[name] ?? name;
    expect(b.vrm.expressionManager!.expressions.map((expression) => expression.expressionName).sort())
      .toEqual(names.map(mapped).sort());
    for (const name of names) {
      a.vrm.expressionManager!.resetValues();
      b.vrm.expressionManager!.resetValues();
      a.vrm.expressionManager!.setValue(name, 1);
      b.vrm.expressionManager!.setValue(mapped(name), 1);
      a.vrm.expressionManager!.update();
      b.vrm.expressionManager!.update();
      expect(widestVertexGap(a.vrm, b.vrm, (mesh) => /Face/u.test(mesh.name)), name).toBeLessThan(1e-5);
    }
  }, 60_000);

  it("treats every UniVRM 0.x preset name and non-zero enum number as a preset name, ignoring case", () => {
    // 생성 파일에서는 같은 이름의 프리셋 묶음이 먼저 자리를 잡아 이 판정이 겹쳐 쓰이지만, 판정 자체도 빠짐없어야 한다.
    for (const name of ["Neutral", "A", "I", "U", "E", "O", "Blink", "Joy", "Angry", "Sorrow", "Fun", "LookUp", "LookDown", "LookLeft",
      "LookRight", "Blink_L", "Blink_R"]) {
      for (const spelled of [name, name.toLowerCase(), name.toUpperCase()]) expect(studioVrm0ReadsAsUniVrmPreset(spelled), spelled).toBe(true);
    }
    // v0.99 까지의 Enum.TryParse 는 숫자를 그 값의 프리셋으로 읽는다(0 = Unknown 은 아니다).
    for (const name of ["8", "08", "17", "99"]) expect(studioVrm0ReadsAsUniVrmPreset(name), name).toBe(true);
    // fallback 은 "BlendShape." 를 떼기 전 이름을 읽으므로 접두사가 붙은 이름은 프리셋이 아니다(겹침은 뗀 이름으로 따로 본다).
    for (const name of ["0", "00", "Unknown", "unknown", "Surprised", "Joy custom", "BlendShape.Joy", "Smile", "Blink_LR"]) {
      expect(studioVrm0ReadsAsUniVrmPreset(name), name).toBe(false);
    }
  });

  it.each([
    {
      // 1.0 이 예약하지 않는 UniVRM 프리셋 이름 10개(대소문자를 섞어), v0.99 까지의 Enum.TryParse 가 Joy 로 읽는 "8".
      customs: ["A", "i", "U", "e", "O", "Joy", "sorrow", "Fun", "blink_l", "Blink_R", "8", "shock"],
      expected: ["A custom", "i custom", "U custom", "e custom", "O custom", "Joy custom", "sorrow custom", "Fun custom",
        "blink_l custom", "Blink_R custom", "8 custom", "shock"],
    },
    {
      // UniVRM 은 앞의 "BlendShape." 를 떼어 이름을 만든다. 뗀 이름이 다른 커스텀·Surprised·프리셋 클립과 겹치면 꼬리표를 붙인다.
      customs: ["Smile", "BlendShape.Smile", "BlendShape.Joy", "BlendShape.Surprised", "0"],
      expected: ["Smile", "BlendShape.Smile custom", "BlendShape.Joy custom", "BlendShape.Surprised custom", "0"],
    },
  ])("names custom expressions so UniVRM 0.x reads each key and clip once: $customs", ({ customs, expected }) => {
    const vrm0 = convertStudioVrmToVrm0(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({
      state: withCustomExpressions("hime-noble", customs),
    })));
    const groups = (readStudioVrmExportGlb(vrm0).json as Json).extensions.VRM.blendShapeMaster.blendShapeGroups as Json[];
    const custom = groups.filter((group) => group.presetName === "unknown" && group.name !== "Surprised").map((group) => String(group.name));
    expect([...custom].sort()).toEqual([...expected].sort());
    // 꼬리표를 붙인 이름도 이 앱의 커스텀 이름 규칙(포저가 저장하는 글자)을 지켜, 0.0 파일을 다시 올려도 포즈를 저장할 수 있다.
    for (const name of custom) expect(checkStudioVrmCustomExpressionName(name, []), name).toBeNull();
    // 프리셋 묶음은 제 이름을 쓴다.
    expect(groups.filter((group) => group.presetName !== "unknown").every((group) => /^[A-Z][A-Za-z_]*$/u.test(String(group.name)))).toBe(true);
    // UniVRM 0.x(VRMImporterContext.LoadBlendShapeBind): 이름 앞의 "BlendShape." 를 모두 떼어 표정 이름·클립 이름을 만들고,
    // presetName 을, 그것이 unknown 이면 떼기 전 이름을 대소문자 없이 프리셋으로 읽는다(v0.99 까지는 Enum.TryParse 라 숫자도).
    // 키는 프리셋 이름 또는 "Unknown_"+뗀 이름이고, 겹치면 BlendShapeMerger 의 ToDictionary 가 예외를 던져 표정이 모두 멈춘다.
    const univrm = ["neutral", "a", "i", "u", "e", "o", "blink", "joy", "angry", "sorrow", "fun", "lookup", "lookdown", "lookleft",
      "lookright", "blink_l", "blink_r"];
    const preset = (value: unknown): string | undefined => {
      const folded = String(value).trim().toLowerCase();
      if (/^[+-]?\d+$/u.test(folded)) return univrm[Number(folded) - 1];
      return univrm.includes(folded) ? folded : undefined;
    };
    const strip = (name: string): string => (name.startsWith("BlendShape.") ? strip(name.slice("BlendShape.".length)) : name);
    const keys = groups.map((group) => preset(group.presetName) ?? preset(group.name) ?? `Unknown_${strip(String(group.name))}`);
    expect(new Set(keys).size, keys.join(", ")).toBe(groups.length);
    // 에디터 가져오기는 클립을 "BlendShape."+뗀 이름 파일로 쓴다 — 대소문자를 가리지 않는 파일 시스템에서도 겹치면 안 된다.
    const clips = groups.map((group) => strip(String(group.name)).toLowerCase());
    expect(new Set(clips).size, clips.join(", ")).toBe(groups.length);
  });

  it("adds the chest and neck VRM 0.x requires between the spine and the head, without moving anything", async () => {
    const { vrm1, vrm0, a, b } = await loadPair("pop-twin");
    const bones0 = ((readStudioVrmExportGlb(vrm0).json as Json).extensions.VRM.humanoid.humanBones as Json[]).map((bone) => bone.bone);
    // VRM 0.x 필수 본(1.0 의 15개 + chest·neck).
    for (const name of ["hips", "spine", "chest", "neck", "head", "leftUpperArm", "leftLowerArm", "leftHand", "rightUpperArm",
      "rightLowerArm", "rightHand", "leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg", "rightLowerLeg", "rightFoot"]) {
      expect(bones0, name).toContain(name);
    }
    const humanBones1 = (readStudioVrmExportGlb(vrm1).json as Json).extensions.VRMC_vrm.humanoid.humanBones;
    expect(humanBones1.chest).toBeUndefined();
    const raw = (name: string) => b.vrm.humanoid.getRawBoneNode(name as never)!;
    expect(raw("chest").parent).toBe(raw("spine"));
    expect(raw("neck").parent).toBe(raw("chest"));
    expect(raw("head").parent).toBe(raw("neck"));
    expect(raw("leftUpperArm").parent).toBe(raw("chest"));
    const y = (name: string) => raw(name).getWorldPosition(new Vector3()).y;
    expect(y("chest")).toBeCloseTo((y("spine") + y("leftUpperArm")) / 2, 9);
    // neck 은 VRoid 모델처럼 어깨선에서 머리 쪽으로 1/3 올라간 목 밑동에 둔다.
    expect(y("neck")).toBeCloseTo(y("leftUpperArm") + (y("head") - y("leftUpperArm")) / 3, 9);
    // chest 는 몸통 가중치를 나눠 받지만 역바인드 행렬이 spine 의 정지 스킨 행렬과 같아 정지 정점이 1.0 과 같다.
    expect(bodyMesh(b.vrm).skeleton.bones).toContain(raw("chest"));
    expect(widestVertexGap(a.vrm, b.vrm)).toBeLessThan(1e-5);
  }, 60_000);

  it("lets a VRM 0.x app bend the inserted chest: the torso skin and the shirt, arms and body colliders move together", async () => {
    const { a, b } = await loadPair("pop-twin");
    const raw = (name: string) => b.vrm.humanoid.getRawBoneNode(name as never)!;
    const pose = (bone: string | null, x = 0, y = 0, z = 0) => {
      b.vrm.humanoid.resetNormalizedPose();
      if (bone) b.vrm.humanoid.getNormalizedBoneNode(bone as never)!.rotation.set(x, y, z);
      b.vrm.humanoid.update();
      b.vrm.scene.updateMatrixWorld(true);
    };
    const deg = Math.PI / 180;
    // 피부(Body)와 그 위에 보이는 셔츠(Tops)가 모두 spine 가중치를 나눠 받아야 한다 — 한 메시만 나누면 옷이 어깨에서 찢어진다.
    for (const name of ["Body", "Tops"]) {
      const mesh = skinnedMeshes(b.vrm).find((entry) => entry.name === name)!;
      const index = mesh.geometry.getIndex()!;
      const count = mesh.geometry.getAttribute("position").count;
      const positions = () => Array.from({ length: count }, (_, k) => mesh.getVertexPosition(k, new Vector3()).applyMatrix4(mesh.matrixWorld));
      pose(null);
      const rest = positions();
      const arm = raw("leftUpperArm").getWorldPosition(new Vector3());
      /** 가장 많이 늘어난 삼각형 모서리의 배율. */
      const stretch = (now: Vector3[]) => {
        let worst = 1;
        for (let t = 0; t < index.count; t += 3) {
          for (const [i, j] of [[0, 1], [1, 2], [2, 0]] as const) {
            const p = index.getX(t + i);
            const q = index.getX(t + j);
            const before = rest[p]!.distanceTo(rest[q]!);
            if (before > 1e-4) worst = Math.max(worst, now[p]!.distanceTo(now[q]!) / before);
          }
        }
        return worst;
      };
      // 1.0 에서 spine 100% 였던 정점 가운데 왼쪽 어깨 관절에 가장 가까운 것(어깨 위 피부·옷).
      const mesh1 = skinnedMeshes(a.vrm).find((entry) => entry.name === name)!;
      const spine1 = a.vrm.humanoid.getRawBoneNode("spine")!;
      let shoulder = -1;
      for (let k = 0; k < count; k += 1) {
        if (weightOn(mesh1, k, spine1) < 0.999) continue;
        if (shoulder < 0 || rest[k]!.distanceTo(arm) < rest[shoulder]!.distanceTo(arm)) shoulder = k;
      }
      expect(rest[shoulder]!.distanceTo(arm), name).toBeLessThan(0.05);
      for (const [label, x, y, z] of [["pitch", 15 * deg, 0, 0], ["roll", 0, 0, 15 * deg], ["yaw", 0, 25 * deg, 0]] as const) {
        pose("spine", x, y, z);
        const spineBend = stretch(positions());
        pose("chest", x, y, z);
        const bent = positions();
        // 어깨 피부·옷은 위팔 관절을 그대로 따라간다(맨 피벗이던 때는 1.7~4.8cm 미끄러졌다).
        const gap = bent[shoulder]!.distanceTo(raw("leftUpperArm").getWorldPosition(new Vector3())) - rest[shoulder]!.distanceTo(arm);
        expect(Math.abs(gap), `${name} ${label}`).toBeLessThan(0.001);
        // 기본 체형에서는 chest 를 굽혀도 spine 을 같은 각도로 굽힐 때만큼만 늘어난다(맨 피벗이던 때 1.45배 대 1.15배).
        expect(stretch(bent), `${name} ${label}`).toBeLessThan(spineBend * 1.05);
      }
    }
    // 척추에 붙던 몸통·목 콜라이더 가운데 chest·neck 피벗보다 위의 구는 그 본에 매달려 함께 돈다.
    const height = (object: { getWorldPosition: (target: Vector3) => Vector3 }) => object.getWorldPosition(new Vector3()).y;
    b.vrm.humanoid.resetNormalizedPose();
    b.vrm.humanoid.update();
    b.vrm.scene.updateMatrixWorld(true);
    const spheres = b.vrm.springBoneManager!.colliders.filter((collider) => [raw("spine"), raw("chest"), raw("neck")].includes(collider.parent as never));
    expect(spheres.some((sphere) => sphere.parent === raw("chest"))).toBe(true);
    expect(spheres.some((sphere) => sphere.parent === raw("neck"))).toBe(true);
    for (const sphere of spheres) {
      sphere.updateWorldMatrix(true, false);
      const center = new Vector3().setFromMatrixPosition(sphere.colliderMatrix).y;
      const expected = center >= height(raw("neck")) - 1e-9 ? raw("neck") : center >= height(raw("chest")) - 1e-9 ? raw("chest") : raw("spine");
      expect(sphere.parent === expected, `sphere at ${center.toFixed(3)}`).toBe(true);
    }
  }, 60_000);

  it("keeps the eye point the look-at turns around", async () => {
    const { a, b } = await loadPair("pop-twin");
    const left = a.vrm.lookAt!.getLookAtWorldPosition(new Vector3());
    const right = b.vrm.lookAt!.getLookAtWorldPosition(new Vector3());
    expect(left.distanceTo(right)).toBeLessThan(1e-6);
  }, 60_000);

  it("moves a strand tip's skin weight onto its parent so the extra VRM 0.0 tip joint shows nothing", async () => {
    // VRM 0.0 은 체인 끝 노드도 7cm 가상 꼬리를 단 조인트로 돌린다. 콜라이더가 없으면 두 파일의 헤어는
    // 끝까지 같아야 한다 — 끝 노드에 가중치가 남아 있으면 그 조인트가 돈 만큼 끝 정점이 어긋난다.
    for (const presetId of ["hime-noble", "pop-twin"]) {
      const { a, b } = await loadPair(presetId);
      expect(b.vrm.springBoneManager!.joints.size).toBe(
        a.vrm.springBoneManager!.joints.size + (readStudioVrmExportGlb(convertStudioVrmToVrm0(
          exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId })),
        )).json as Json).extensions.VRM.secondaryAnimation.boneGroups.length,
      );
      for (const { vrm } of [a, b]) for (const joint of vrm.springBoneManager!.joints) joint.colliderGroups = [];
      for (let step = 0; step < 120; step += 1) {
        a.vrm.update(1 / 60);
        b.vrm.update(1 / 60);
      }
      a.vrm.scene.updateMatrixWorld(true);
      b.vrm.scene.updateMatrixWorld(true);
      expect(widestVertexGap(a.vrm, b.vrm, (mesh) => mesh.name === "Hair"), presetId).toBeLessThan(1e-5);
    }
  }, 60_000);

  it("turns each capsule into spheres inside it and keeps resting hair within a few millimetres of VRM 1.0", async () => {
    const capsule = { capsule: { offset: [0, -0.13, 0], tail: [0, 0.23, 0], radius: 0.06 } };
    const spheres = studioVrm0SpheresForCollider(capsule);
    expect(spheres[0]!.offset).toEqual([0, -0.13, 0]);
    expect(spheres.at(-1)!.offset[1]).toBeCloseTo(0.23, 12);
    for (let k = 1; k < spheres.length; k += 1) {
      // 반경 1/4 간격이라 이웃 구 사이 골이 반경의 1% 아래다.
      expect(spheres[k]!.offset[1] - spheres[k - 1]!.offset[1]).toBeLessThanOrEqual(0.06 / 4 + 1e-12);
      expect(spheres[k]!.radius).toBe(0.06);
    }
    // 스타일 프리셋 21종 모두(매뉴얼·설계서의 "6mm 안쪽, 최대 5.3mm(pop-twin)").
    for (const { id: presetId } of AVATAR_FORGE_PRESETS) {
      const { a, b } = await loadPair(presetId);
      for (let step = 0; step < 200; step += 1) {
        a.vrm.update(1 / 60);
        b.vrm.update(1 / 60);
      }
      a.vrm.scene.updateMatrixWorld(true);
      b.vrm.scene.updateMatrixWorld(true);
      // 남는 차이는 VRM 0.0 이 가닥마다 반경 하나만 쓰기 때문이다(마디별로 가늘어지는 반경을 못 담는다).
      expect(widestVertexGap(a.vrm, b.vrm, (mesh) => mesh.name === "Hair"), presetId).toBeLessThan(0.0055);
    }
  }, 120_000);

  it("never pushes a resting strand harder than VRM 1.0 does", async () => {
    const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "wave-diva" }));
    const json1 = readStudioVrmExportGlb(vrm1).json as Json;
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(vrm1)).json as Json;
    const springs = json1.extensions.VRMC_springBone.springs as Json[];
    const groups = json0.extensions.VRM.secondaryAnimation.boneGroups as Json[];
    expect(groups.map((group) => group.comment)).toEqual(springs.map((spring) => spring.name));
    groups.forEach((group, index) => {
      // VRM 0.0 은 가닥마다 반경 하나다. 그 가닥이 VRM 1.0 에서 쓰던 마디 반경 범위 안에서 고른다.
      const radii = (springs[index]!.joints as Json[]).slice(0, -1).map((joint) => joint.hitRadius as number);
      expect(group.hitRadius).toBeGreaterThanOrEqual(Math.min(...radii) - 1e-12);
      expect(group.hitRadius).toBeLessThanOrEqual(Math.max(...radii) + 1e-12);
      expect(group.bones).toEqual([springs[index]!.joints[0].node]);
    });
    const { a, b } = await loadPair("wave-diva");
    /** 정지 꼬리가 콜라이더에 파묻힌 깊이(음수일수록 첫 프레임에 더 세게 밀린다). */
    const restDepth = (vrm: VRM): Map<string, number> => {
      const depth = new Map<string, number>();
      for (const joint of vrm.springBoneManager!.joints) {
        // 가상 꼬리(끝 노드의 7cm)는 가중치 없는 끝 노드만 돌리므로 보지 않는다.
        if (!joint.child) continue;
        const tail = joint.bone.localToWorld(joint.initialLocalChildPosition.clone());
        let deepest = Number.POSITIVE_INFINITY;
        for (const group of joint.colliderGroups) {
          for (const collider of group.colliders) {
            collider.updateWorldMatrix(true, false);
            deepest = Math.min(deepest, collider.shape.calculateCollision(collider.colliderMatrix, tail, joint.settings.hitRadius, new Vector3()));
          }
        }
        depth.set(joint.bone.name, deepest);
      }
      return depth;
    };
    const before = restDepth(a.vrm);
    const after = restDepth(b.vrm);
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [name, depth] of after) {
      // 1.0 이 이미 닿아 있던 꼬리(몸통 반경 하한 때문)는 그만큼까지만, 비켜 가던 꼬리는 계속 비켜 가야 한다.
      expect(depth, name).toBeGreaterThanOrEqual(Math.min(0, before.get(name)!) - 1e-6);
    }
  }, 60_000);

  it("places every VRM 0.0 sphere on the axis of the VRM 1.0 capsule it replaces", async () => {
    const { a, b } = await loadPair("wave-diva");
    const groupsA = a.vrm.springBoneManager!.colliderGroups;
    const groupsB = b.vrm.springBoneManager!.colliderGroups;
    const segmentsA = groupsA.map((group) => group.colliders.map((collider) => {
      collider.updateWorldMatrix(true, false);
      const shape = collider.shape as unknown as { offset: Vector3; tail?: Vector3; radius: number };
      // three-vrm 캡슐: 시작 = collider 행렬 위치, 축 = 노드 행렬 선형부 × (tail − offset) (REA-VRM-08).
      const start = new Vector3().setFromMatrixPosition(collider.colliderMatrix);
      const axis = shape.tail
        ? shape.tail.clone().sub(shape.offset).applyMatrix3(new Matrix3().setFromMatrix4(collider.matrixWorld))
        : new Vector3();
      return { start, end: start.clone().add(axis), radius: shape.radius };
    }));
    /** 구 하나가 1.0 그룹의 캡슐 축에서 벗어난 거리(반경 차이 포함). */
    const offAxis = (sphere: (typeof groupsB)[number]["colliders"][number], group: number) => {
      sphere.updateWorldMatrix(true, false);
      const center = new Vector3().setFromMatrixPosition(sphere.colliderMatrix);
      const radius = (sphere.shape as unknown as { radius: number }).radius;
      return Math.min(...segmentsA[group]!.map((segment) => {
        const axis = segment.end.clone().sub(segment.start);
        const t = axis.lengthSq() > 0 ? Math.min(1, Math.max(0, center.clone().sub(segment.start).dot(axis) / axis.lengthSq())) : 0;
        return segment.start.clone().addScaledVector(axis, t).distanceTo(center) + Math.abs(segment.radius - radius);
      }));
    };
    // 0.0 그룹은 노드 하나에만 붙는다. 척추의 몸통·목 캡슐은 chest·neck 피벗에서 갈라져 1.0 그룹 하나가 0.0 그룹 여럿이
    // 된다. 0.0 그룹마다 모든 구가 어느 1.0 그룹 하나의 캡슐 축 위에 있고, 1.0 그룹은 하나도 빠지지 않는다.
    const covered = new Set<number>();
    groupsB.forEach((group, index) => {
      const source = groupsA.findIndex((_, candidate) => group.colliders.every((sphere) => offAxis(sphere, candidate) < 1e-6));
      expect(source, `group ${index}`).toBeGreaterThanOrEqual(0);
      covered.add(source);
    });
    expect(covered.size).toBe(groupsA.length);
  }, 60_000);

  it("turns rotated and matrix nodes around Y exactly (R·M·R)", () => {
    const s = Math.SQRT1_2;
    const json: Json = {
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [
        { children: [1], translation: [0.1, 1, 0.2], rotation: [0, s, 0, s] },
        { children: [2], translation: [0.3, -0.2, 0.05], rotation: [0.2, 0.1, -0.3, Math.sqrt(1 - 0.14)], scale: [1, 1.2, 0.9] },
        { matrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0.4, 0.5, -0.6, 1] },
      ],
    };
    const before = studioVrm0RestWorldMatrices(json);
    rotateStudioVrmGlbToVrm0Space(json, new Uint8Array(0));
    const after = studioVrm0RestWorldMatrices(json);
    const sign = [-1, 1, -1, 1];
    before.forEach((matrix, node) => {
      for (let k = 0; k < 16; k += 1) {
        expect(after[node]![k], `node ${node} [${k}]`).toBeCloseTo(sign[k % 4]! * sign[Math.floor(k / 4)]! * matrix![k]!, 12);
      }
    });
  });

  it("splits spine weight onto the chest by height and extends own or shared inverse bind matrices", () => {
    // spine(높이 1) → chest(+0.2), 그 밖에 조인트 3개(어깨·팔 자리). 띠는 spine 조인트(1.0)에서 어깨선 쪽 1.4 까지, chest
    // 피벗(1.2)에서 반반이다. 스킨 조인트 순서는 [spine, j3, j4, j5] 이고 chest 는 끝(칸 번호 4)에 붙는다.
    const translate = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1];
    const parts = [
      new Float32Array([...translate(0, 1, 0), ...translate(0.15, 1.3, 0), ...translate(-0.15, 1.3, 0), ...translate(0, 1.35, 0)]),
      new Float32Array([0, 1, 0, 0, 1.2, 0, 0, 1.4, 0, 0, 1.25, 0]),
      // 정점 0·2 는 spine 만, 1 은 spine 0.6 + j3 0.4, 3 은 네 칸이 모두 찼다(빈 칸 없음).
      new Uint16Array([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]),
      new Float32Array([1, 0, 0, 0, 0.6, 0.4, 0, 0, 1, 0, 0, 0, 0.4, 0.3, 0.2, 0.1]),
    ];
    const binary = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
    let at = 0;
    const bufferViews = parts.map((part) => {
      binary.set(new Uint8Array(part.buffer), at);
      at += part.byteLength;
      return { buffer: 0, byteOffset: at - part.byteLength, byteLength: part.byteLength };
    });
    const json: Json = {
      scene: 0,
      scenes: [{ nodes: [0, 2] }],
      nodes: [
        { translation: [0, 1, 0], children: [1, 3, 4, 5] },
        { translation: [0, 0.2, 0] },
        { mesh: 0, skin: 0 },
        { translation: [0.15, 0.3, 0] },
        { translation: [-0.15, 0.3, 0] },
        { translation: [0, 0.35, 0] },
      ],
      // 두 skin 이 역바인드 행렬 accessor 하나를 함께 쓴다 — 먼저 고치는 쪽은 새 accessor 를 받는다.
      skins: [{ joints: [0, 3, 4, 5], inverseBindMatrices: 0 }, { joints: [0, 3, 4, 5], inverseBindMatrices: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 1, JOINTS_0: 2, WEIGHTS_0: 3 } }] }],
      buffers: [{ byteLength: binary.byteLength }],
      bufferViews,
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: "MAT4" },
        { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
        { bufferView: 2, componentType: 5123, count: 4, type: "VEC4" },
        { bufferView: 3, componentType: 5126, count: 4, type: "VEC4" },
      ],
    };
    const out = skinStudioVrm0Chest(json, binary, 0, 1);
    expect(json.buffers[0].byteLength).toBe(out.byteLength);
    expect(json.skins.map((skin: Json) => skin.joints)).toEqual([[0, 3, 4, 5, 1], [0, 3, 4, 5, 1]]);
    expect(json.skins.map((skin: Json) => skin.inverseBindMatrices)).toEqual([4, 0]);
    for (const accessor of [json.accessors[0], json.accessors[4]]) {
      expect(accessor.count).toBe(5);
      const view = json.bufferViews[accessor.bufferView];
      const matrices = new Float32Array(out.slice(view.byteOffset, view.byteOffset + view.byteLength).buffer);
      // 원래 행렬 넷은 그대로이고, chest 역바인드 행렬 = T(−chest 월드)라 정지 자세의 chest 스킨 행렬이 spine 의 것과 같다.
      expect([...matrices.slice(0, 64)]).toEqual([...parts[0]!]);
      expect([...matrices.slice(64)]).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, Math.fround(-1.2), 0, 1]);
    }
    const read = <T extends Uint16Array | Float32Array>(Type: new (buffer: ArrayBuffer) => T, view: Json) =>
      [...new Type(out.slice(view.byteOffset, view.byteOffset + view.byteLength).buffer)];
    const joints = read(Uint16Array, json.bufferViews[2]);
    const weights = read(Float32Array, json.bufferViews[3]).map((weight) => Math.round(weight * 1e6) / 1e6);
    // 띠 아래 끝은 spine 그대로. 피벗(반반)은 spine 몫 0.6 만 나눠 빈 칸에 chest 0.3 을 싣는다(j3 0.4 는 그대로).
    // 위 끝은 spine 칸을 chest 로 바꾼다. 빈 칸이 없는 정점(1.25, chest 몫 0.65)은 spine 칸을 통째로 큰 쪽(chest)에 준다.
    expect(joints).toEqual([0, 0, 0, 0, 0, 1, 4, 0, 4, 0, 0, 0, 4, 1, 2, 3]);
    expect(weights).toEqual([1, 0, 0, 0, 0.3, 0.4, 0.3, 0, 1, 0, 0, 0, 0.4, 0.3, 0.2, 0.1]);
    for (let vertex = 0; vertex < 4; vertex += 1) {
      expect(weights.slice(vertex * 4, vertex * 4 + 4).reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 6);
    }
  });

  it("keeps every vertex's skin weights summing to one after the chest split, also on a short wide torso", () => {
    const base = createAvatarForgeState("pop-twin");
    const shortWide: AvatarForgeState = sanitizeAvatarForgeState({
      ...base,
      presetId: undefined,
      bodyPresetId: undefined,
      proportions: { ...base.proportions, presetId: undefined, torsoLength: 0.7, shoulderWidth: 1.4 },
    });
    for (const input of [{ presetId: "pop-twin" }, { state: shortWide, allowDefaultPreset: true }]) {
      const { json, binary } = readStudioVrmExportGlb(convertStudioVrmToVrm0(exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe(input))));
      const gltf = json as Json;
      let worst = 0;
      let vertices = 0;
      for (const mesh of gltf.meshes as Json[]) {
        for (const primitive of mesh.primitives as Json[]) {
          if (typeof primitive.attributes.WEIGHTS_0 !== "number") continue;
          // three.js 는 불러올 때 가중치를 다시 정규화하므로, 파일에 적힌 값을 그대로 읽어 본다(0.x 앱은 정규화하지 않을 수 있다).
          const accessor = gltf.accessors[primitive.attributes.WEIGHTS_0];
          const view = gltf.bufferViews[accessor.bufferView];
          expect(accessor.componentType).toBe(5126);
          expect(view.byteStride ?? 16).toBe(16);
          const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
          const values = new Float32Array(binary.slice(start, start + accessor.count * 16).buffer);
          for (let vertex = 0; vertex < accessor.count; vertex += 1) {
            const sum = values[vertex * 4]! + values[vertex * 4 + 1]! + values[vertex * 4 + 2]! + values[vertex * 4 + 3]!;
            worst = Math.max(worst, Math.abs(sum - 1));
          }
          vertices += accessor.count;
        }
      }
      expect(vertices).toBeGreaterThan(1000);
      expect(worst).toBeLessThan(1e-6);
    }
  });

  it("gives each strand its mean joint radius, so a big-headed twin tail rests where VRM 1.0 puts it", async () => {
    const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "pop-twin" }));
    const json1 = readStudioVrmExportGlb(vrm1).json as Json;
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(vrm1)).json as Json;
    const springs = json1.extensions.VRMC_springBone.springs as Json[];
    (json0.extensions.VRM.secondaryAnimation.boneGroups as Json[]).forEach((group, index) => {
      const radii = (springs[index]!.joints as Json[]).slice(0, -1).map((joint) => joint.hitRadius as number);
      const mean = radii.reduce((sum, radius) => sum + radius, 0) / radii.length;
      // 정지 꼬리가 닿지 않는 한 평균이고, 닿는다면 그보다 작다(가닥의 가장 가는 마디 아래로는 가지 않는다).
      expect(group.hitRadius).toBeLessThanOrEqual(mean + 1e-12);
      expect(group.hitRadius).toBeGreaterThanOrEqual(Math.min(...radii) - 1e-12);
    });
    // 가장 굵은 마디 반경을 쓰던 때는 두신비 1.6 의 트윈테일 끝이 21.9mm 떨어졌다.
    const base = createAvatarForgeState("pop-twin");
    const state: AvatarForgeState = sanitizeAvatarForgeState({
      ...base,
      presetId: undefined,
      bodyPresetId: undefined,
      proportions: { ...base.proportions, presetId: undefined, headBodyRatio: 1.6 },
    });
    const { a, b } = await loadPair(undefined, { state, allowDefaultPreset: true });
    for (let step = 0; step < 200; step += 1) {
      a.vrm.update(1 / 60);
      b.vrm.update(1 / 60);
    }
    a.vrm.scene.updateMatrixWorld(true);
    b.vrm.scene.updateMatrixWorld(true);
    expect(widestVertexGap(a.vrm, b.vrm, (mesh) => mesh.name === "Hair")).toBeLessThan(0.005);
  }, 60_000);

  it("converts MToon so three-vrm's VRM 0.0 reader hands back the same shading", async () => {
    const { vrm1, a, b } = await loadPair("pop-twin");
    const source = (readStudioVrmExportGlb(vrm1).json as Json).materials as Json[];
    const back = b.json.materials as Json[];
    expect(back).toHaveLength(source.length);
    source.forEach((material, index) => {
      const own = material.extensions.VRMC_materials_mtoon;
      const read = back[index]!.extensions.VRMC_materials_mtoon;
      for (const key of ["shadingToonyFactor", "outlineWidthFactor"]) expect(read[key], `${material.name} ${key}`).toBeCloseTo(own[key], 9);
      expect(read.shadingShiftFactor).toBeCloseTo(own.shadingShiftFactor ?? 0, 9);
      expect(read.giEqualizationFactor).toBeCloseTo(own.giEqualizationFactor ?? 0.9, 9);
      expect(read.outlineLightingMixFactor).toBeCloseTo(own.outlineLightingMixFactor ?? 1, 9);
      expect(read.outlineWidthMode).toBe(own.outlineWidthMode);
      own.shadeColorFactor.forEach((value: number, c: number) => expect(read.shadeColorFactor[c]).toBeCloseTo(value, 9));
      material.pbrMetallicRoughness.baseColorFactor.forEach((value: number, c: number) =>
        expect(back[index]!.pbrMetallicRoughness.baseColorFactor[c]).toBeCloseTo(value, 9));
      expect(back[index]!.doubleSided === true).toBe(material.doubleSided === true);
    });
    expect(a.json.materials).toHaveLength(source.length);
  }, 60_000);

  it("solves three-vrm's VRM 0.0 shading formula backwards", () => {
    for (const toony1 of [0, 0.3, 0.85, 0.94, 1]) {
      for (const shift1 of [-0.5, -0.1, 0, 0.1]) {
        const { shift, toony } = studioVrm0ShadingFromVrm1(shift1, toony1);
        expect(shift).toBeGreaterThanOrEqual(-1);
        expect(shift).toBeLessThanOrEqual(1);
        expect(toony).toBeGreaterThanOrEqual(0);
        expect(toony).toBeLessThanOrEqual(1);
        // VRM 0.0 은 toony₁ ≥ 0.5 + 0.5·shift₀ 인 조합만 나타낼 수 있다. 그 밖은 가장 가까운 값으로 자른다.
        const exact = -shift1 - (1 - toony1);
        const representable = Math.abs(exact) <= 1 && toony1 >= 0.5 + 0.5 * exact;
        const a = 0.5 + 0.5 * shift;
        const readToony = toony + (1 - toony) * a;
        const readShift = -shift - (1 - readToony);
        if (representable) {
          expect(readToony, `${shift1}, ${toony1}`).toBeCloseTo(toony1, 9);
          expect(readShift, `${shift1}, ${toony1}`).toBeCloseTo(shift1, 9);
        }
      }
    }
  });

  it("maps the avatar's usage conditions and thumbnail onto VRM 0.0 meta", async () => {
    const validation = validateStudioVrmGenerateExportMeta({
      ...createStudioVrmGenerateExportMetaDraft({ avatarName: "하늘" }),
      authors: "하늘 작가",
    });
    if (!validation.ok) throw new Error("expected valid avatar info");
    const exportMeta = {
      ...validation.meta,
      authors: ["하늘 작가", "보조"],
      references: ["https://example.com/a"],
      contactInformation: "sky@example.com",
      avatarPermission: "everyone" as const,
      commercialUsage: "corporation" as const,
      allowExcessivelyViolentUsage: true,
      allowExcessivelySexualUsage: false,
      allowRedistribution: true,
      otherLicenseUrl: "https://example.com/terms",
    };
    const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({
      presetId: "pop-twin",
      exportMeta,
      thumbnail: { mimeType: "image/png", bytes: TINY_PNG },
    }));
    const json1 = readStudioVrmExportGlb(vrm1).json as Json;
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(vrm1)).json as Json;
    const meta = json0.extensions.VRM.meta;
    expect(meta).toMatchObject({
      title: "하늘",
      author: "하늘 작가, 보조",
      contactInformation: "sky@example.com",
      reference: "https://example.com/a",
      allowedUserName: "Everyone",
      violentUssageName: "Allow",
      sexualUssageName: "Disallow",
      commercialUssageName: "Allow",
      licenseName: "Other",
      otherLicenseUrl: json1.extensions.VRMC_vrm.meta.licenseUrl,
      otherPermissionUrl: "https://example.com/terms",
    });
    expect(json0.textures[meta.texture].source).toBe(json1.extensions.VRMC_vrm.meta.thumbnailImage);
    const { vrm } = await loadVrm(convertStudioVrmToVrm0(vrm1));
    expect(vrm.meta).toMatchObject({ metaVersion: "0", title: "하늘", allowedUserName: "Everyone" });
  }, 60_000);

  it("writes 'no redistribution' when the avatar does not allow redistribution", () => {
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(
      exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "pop-twin" })),
    )).json as Json;
    expect(json0.extensions.VRM.meta).toMatchObject({
      allowedUserName: "OnlyAuthor",
      commercialUssageName: "Disallow",
      licenseName: "Redistribution_Prohibited",
      otherLicenseUrl: "",
      texture: -1,
    });
  });

  it("refuses a file that is not VRM 1.0", () => {
    const glb = writeStudioVrmExportGlb({ json: { asset: { version: "2.0" } } });
    expect(() => convertStudioVrmToVrm0(glb)).toThrow(StudioVrmExportError);
  });

  it("names the download after the VRM 1.0 file", () => {
    expect(studioVrm0FileName("하늘.vrm")).toBe("하늘-vrm0.vrm");
    expect(studioVrm0FileName("avatar")).toBe("avatar-vrm0.vrm");
  });
});
