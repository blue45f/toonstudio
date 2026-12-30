import { createHash } from "node:crypto";
import {
  AnimationClip, Bone, Box3, BoxGeometry, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Skeleton,
  SkinnedMesh, Uint16BufferAttribute, Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import { createStudioArtworkPropFile } from "../lift3d/studio-lift3d-prop-file";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { imageCharacterFixture } from "./studio-bg3d-image-character.test-fixture";
import {
  createStudioBg3dImportedInstances,
  planStudioBg3dImportPlacements,
  studioBg3dExtraPropCount,
  studioBg3dPlacementIngress,
  studioBg3dUniqueImportIndexes,
  type StudioBg3dImportPlacement,
} from "./studio-bg3d-import-placement";
import { StudioBg3dModelMetricPolicyError } from "./studio-bg3d-model-metric-policy";

function source(name: string, content: string) {
  const bytes = new TextEncoder().encode(content);
  return {
    input: { name, size: bytes.byteLength, type: "model/gltf-binary", arrayBuffer: async () => bytes.buffer },
    record: { contentHash: "sha256:" + createHash("sha256").update(bytes).digest("hex") },
  };
}

// 서로 다른 본 축과 반전된 부모 행렬에서도 양팔의 실제 시작 자세는 수평이다.
function armRig(leftSign: number, scaleX: number) {
  const root = new Group();
  const mesh = new SkinnedMesh(new BoxGeometry(1.5, 1.7, 0.4), new MeshBasicMaterial());
  const count = mesh.geometry.getAttribute("position").count * 4;
  mesh.geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(count), 4));
  mesh.geometry.setAttribute("skinWeight", new Float32BufferAttribute(Float32Array.from({ length: count }, (_, i) => i % 4 ? 0 : 1), 4));
  root.add(mesh);
  const bones: Bone[] = [];
  function bone(name: string, parent: Bone | SkinnedMesh) {
    const part = new Bone();
    part.name = "mixamorig" + name;
    parent.add(part);
    bones.push(part);
    return part;
  }
  const hips = bone("Hips", mesh);
  hips.scale.x = scaleX;
  const spine = bone("Spine", hips);
  spine.rotation.x = 0.35;
  bone("Head", spine);
  const arms = (["Left", "Right"] as const).map(side => {
    const sign = side === "Left" ? leftSign : -leftSign;
    const shoulder = bone(side + "Arm", spine);
    const elbow = bone(side + "ForeArm", shoulder);
    const wrist = bone(side + "Hand", elbow);
    shoulder.position.set(0.16 * sign, 0.36, 0);
    shoulder.rotation.set(-1.12, sign * 0.8, sign * 1.34);
    elbow.rotation.set(0.52, 0.25, -0.38);
    elbow.position.set(sign * 0.29, 0, 0).applyQuaternion(shoulder.quaternion.clone().invert());
    wrist.position.set(sign * 0.27, 0, 0).applyQuaternion(shoulder.quaternion.clone().multiply(elbow.quaternion).invert());
    bone(side + "UpLeg", hips);
    return { shoulder, elbow, wrist };
  });
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { root, mesh, bones, arms };
}

describe("원본 모델과 배치 정보의 연결", () => {
  it("자유 배치에서는 방향만 바꿔도 높이를 유지하고, 좌표가 있으면 그곳에 실측 바닥 중앙을 놓는다", () => {
    const mesh = new Mesh(new BoxGeometry(0.4, 0.2, 0.25), new MeshBasicMaterial());
    mesh.position.set(0.05, 0.3, -0.1);
    const root = new Group().add(mesh);
    root.scale.setScalar(5);
    const cache = { root, normalizationScale: 5, joints: [] };
    const rotated = { classification: "prop", rotationYRadians: Math.PI / 2 } as const;
    const place = (target: StudioBg3dImportPlacement) =>
      createStudioBg3dImportedInstances("tea-set", 1, [1, 1, 1], cache, "free", target)[0];
    expect(place(rotated)).toMatchObject({ position: [0.8, 0, 0], rotation: [0, Math.PI / 2, 0], scale: [0.2, 0.2, 0.2] });
    const model = place({ ...rotated, position: [2, 0.75, -1] });
    const placed = new Group().add(root.clone());
    placed.position.fromArray(model.position);
    placed.rotation.set(...model.rotation);
    placed.scale.fromArray(model.scale);
    const bounds = new Box3().setFromObject(placed);
    const center = bounds.getCenter(new Vector3());
    expect(center.x).toBeCloseTo(2);
    expect(bounds.min.y).toBeCloseTo(0.75);
    expect(center.z).toBeCloseTo(-1);
    expect(bounds.getSize(new Vector3()).z).toBeCloseTo(0.4);
    root.scale.y = 2;
    expect(() => place({ classification: "prop" })).toThrow(StudioBg3dModelMetricPolicyError);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it.each(["owned", "public-domain"] as const)("원화 소품은 파일과 선언이 모두 같을 때만 반출 권리를 이어받는다 (%s)", status => {
    const payload = { bytes: new Uint8Array([1, 2, 3]), fileName: "그림.glb", mimeType: "model/gltf-binary" } as const;
    const rights = { status, commercialUse: false };
    const input = createStudioArtworkPropFile(payload, rights);
    const item = { primary: input, primaryPath: input.name, format: "glb" } as const;
    const request = { source: "studio-generated", classification: "prop", heightMeters: 0.86 } as const;
    const [placement] = planStudioBg3dImportPlacements([input], new Set(), [item], [request]);
    expect(studioBg3dPlacementIngress(placement, input, rights))
      .toEqual({ kind: "studio-generated", modelFileExport: "allowed" });
    const copy = new File([input], input.name, { type: input.type });
    const pending = { status: "unknown", commercialUse: false } as const;
    for (const ingress of [
      studioBg3dPlacementIngress(placement, copy, rights),
      studioBg3dPlacementIngress(placement, input, { ...rights, commercialUse: true }),
      studioBg3dPlacementIngress(placement, input, pending),
      studioBg3dPlacementIngress(placement, createStudioArtworkPropFile(payload, pending), rights),
      studioBg3dPlacementIngress({ ...request, classification: "character" }, input, rights),
    ]) expect(ingress.modelFileExport).toBe("unknown");
  });

  it("생성 모델과 사용자 파일은 목적과 실제 높이를 유지하며 원본 반출 권한을 구분한다", () => {
    const input = new File(["body"], "actor.glb", { type: "model/gltf-binary" });
    const file = { primary: input, primaryPath: input.name, format: "glb" } as const;
    const generated = { source: "studio-generated", classification: "character", heightMeters: 1.68 } as const;
    const [placed] = planStudioBg3dImportPlacements([input], new Set(), [file], [generated]);
    expect(placed).toMatchObject(generated);
    expect(studioBg3dPlacementIngress(placed)).toEqual({ kind: "studio-generated", modelFileExport: "unknown" });
    expect(studioBg3dPlacementIngress({ source: "user-file" })).toEqual({ kind: "user-file", modelFileExport: "unknown" });
    expect(studioBg3dPlacementIngress(undefined)).toEqual({ kind: "user-file", modelFileExport: "allowed" });
  });

  it.each(["desktop", "mobile"] as const)("%s 인물의 양팔을 수평으로 뻗은 경우에만 손과 함께 내린다", async profile => {
    const input = new File(["body"], "actor.glb", { type: "model/gltf-binary" });
    const file = { primary: input, primaryPath: input.name, format: "glb" } as const;
    const options = { source: "user-file", classification: "character", heightMeters: 1.67 } as const;
    const plan = (overrides: Partial<StudioBg3dImportPlacement> = {}) =>
      planStudioBg3dImportPlacements([input], new Set(), [file], [{ ...options, ...overrides }])[0];
    const { root } = await loadStageActor("eunha", profile);
    const joints = collectStudioBg3dThreeJoints(root);
    const cached = { root, joints, normalizationScale: 1 };
    const place = (cache: Parameters<typeof createStudioBg3dImportedInstances>[3], placement = plan()) =>
      createStudioBg3dImportedInstances("actor", 0, [1, 1, 1], cache, "floor", placement)[0];
    expect(place(cached, plan({ relaxedPose: false })).pose?.enabled).not.toBe(true);
    expect(place({ ...cached, animations: [new AnimationClip("walk", 1, [])] }).pose?.enabled).not.toBe(true);
    const lowered = await loadStageActor("sian", profile);
    expect(place({ ...cached, root: lowered.root, joints: collectStudioBg3dThreeJoints(lowered.root) }).pose?.enabled).not.toBe(true);
    const heldUp = joints.map(joint => joint.name.endsWith("LeftHand")
      ? { ...joint, restPosition: [0, 2, 0] as const } : joint);
    expect(place({ ...cached, joints: heldUp }).pose?.enabled).not.toBe(true);
    const { pose, scale } = place(cached);
    expect(pose?.enabled).toBe(true);
    expect(pose?.joints.length).toBeGreaterThan(20);
    const finger = joints.find(joint => joint.name.endsWith("LeftHandIndex1"));
    expect(pose?.joints.some(joint => joint.jointKey === finger?.canonicalKey)).toBe(true);
    const armKeys = new Set(joints.filter(joint => /(?:Left|Right)(?:Arm|ForeArm|Hand)/u.test(joint.name))
      .map(joint => joint.canonicalKey));
    expect(pose?.joints.every(joint => armKeys.has(joint.jointKey))).toBe(true);
    createStudioBg3dThreePoseController(root).applyFromRestPose(pose);
    root.updateMatrixWorld(true);
    const point = (name: string) => {
      const bone = root.getObjectByName("mixamorig" + name) ?? root.getObjectByName("mixamorig:" + name);
      if (!bone) throw new Error("인물 관절을 찾지 못했습니다. " + name);
      return bone.getWorldPosition(new Vector3());
    };
    for (const side of ["Left", "Right"]) {
      const wrist = point(side + "Hand");
      expect(point(side + "Arm").y - wrist.y).toBeGreaterThan(0.24);
      expect(wrist.y - point(side + "HandMiddle4").y).toBeGreaterThan(0.08);
    }
    // 손목뿐 아니라 소매와 손끝까지 70cm 폭 세로 구도 안에 들어오는지 확인한다.
    expect(new Box3().setFromObject(root, true).getSize(new Vector3()).x * scale[0]).toBeLessThan(0.7);
  });

  it.each([[1, 1], [-1, 1], [1, -1]])("왼팔 방향 %i, 부모 X배율 %i에서 손이 아래로 향하고 다른 관절은 원래 자세를 지킨다", (sign, scale) => {
    const { root, mesh, bones, arms } = armRig(sign, scale);
    try {
      const joints = collectStudioBg3dThreeJoints(root);
      const original = bones.map(part => part.quaternion.toArray());
      const place = () => createStudioBg3dImportedInstances("guest", 0, [1, 1, 1],
        { root, joints, normalizationScale: 1 }, "floor",
        { source: "studio-generated", classification: "character", heightMeters: 1.7, relaxedPose: true })[0];
      const { pose } = place();
      expect(pose?.joints).toHaveLength(4);
      expect(bones.map(part => part.quaternion.toArray())).toEqual(original);
      const controller = createStudioBg3dThreePoseController(root);
      controller.applyFromRestPose(pose);
      root.updateMatrixWorld(true);
      for (const { shoulder, elbow, wrist } of arms) {
        const a = shoulder.getWorldPosition(new Vector3());
        const b = elbow.getWorldPosition(new Vector3());
        const c = wrist.getWorldPosition(new Vector3());
        expect(a.y - b.y).toBeGreaterThan(0.26);
        expect(b.y - c.y).toBeGreaterThan(0.24);
        expect(Math.sign(c.x)).toBe(Math.sign(a.x));
        expect(Math.abs(c.x)).toBeLessThan(0.3);
        expect(a.distanceTo(b)).toBeCloseTo(0.29);
        expect(b.distanceTo(c)).toBeCloseTo(0.27);
      }
      controller.applyFromRestPose(undefined);
      expect(bones.map(part => part.quaternion.toArray())).toEqual(original);
      expect(place().pose).toEqual(pose);
      const duplicate = new Bone();
      duplicate.name = arms[0].wrist.name;
      root.add(duplicate);
      expect(place().pose?.enabled).not.toBe(true);
    } finally {
      mesh.skeleton.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("여러 스킨에 별칭만 있어도 관절을 한 번만 적용하고 정본이 있으면 순서와 관계없이 우선한다", () => {
    const root = new Group();
    const box = new Mesh(new BoxGeometry(0.5, 1.8, 0.5), new MeshBasicMaterial());
    root.add(box);
    const alias = {
      name: "J_Bip_L_UpperArm", key: "skin1", canonicalKey: "arm", skinIndex: 1,
      jointIndex: 0, parentKey: null, restPosition: [0, 0, 0],
    } as const;
    const second = { ...alias, key: "skin2", skinIndex: 2 };
    const other = { ...alias, name: "J_Bip_R_UpperArm" };
    const main = { ...alias, key: "arm", skinIndex: 0 };
    try {
      const pose = (joints: Parameters<typeof createStudioBg3dImportedInstances>[3]["joints"]) =>
        createStudioBg3dImportedInstances("actor", 0, [1, 1, 1], { root, joints, normalizationScale: 1 }, undefined,
          { classification: "character", relaxedPose: true })[0]?.pose?.joints;
      const expected = pose([main]);
      expect(expected).toMatchObject([{ jointKey: "arm" }]);
      expect(pose([alias, second])).toEqual(expected);
      expect(pose([other, main])).toEqual(expected);
      expect(pose([main, other])).toEqual(expected);
    } finally {
      box.geometry.dispose();
      box.material.dispose();
    }
  });

  it("손을 고른 순간의 대상만 보관하고 다른 형식이나 묶음에는 잘못된 쥐기를 허용하지 않는다", () => {
    const input = new File(["phone"], "phone.glb", { type: "model/gltf-binary" });
    const gripTarget = { actorId: "person", actorModelId: "lead", hand: "right" as const, assetId: "meshy-prop-handheld-smartphone" };
    const placement = { classification: "prop", gripTarget } as const;
    const file = { primary: input, primaryPath: input.name, format: "glb" } as const;
    const [planned] = planStudioBg3dImportPlacements([input], new Set(), [file], [placement]);
    gripTarget.actorId = "another";
    expect(planned?.gripTarget?.actorId).toBe("person");
    expect(() => studioBg3dExtraPropCount([planned], true)).toThrow(StudioBg3dModelMetricPolicyError);
    for (const patch of [{ position: [0, 0, 0] as const }, { classification: "character" as const },
      { gripTarget: { ...gripTarget, assetId: "desk" } }]) {
      expect(() => planStudioBg3dImportPlacements([input], new Set(), [file], [{ ...placement, ...patch }]))
        .toThrow(StudioBg3dModelMetricPolicyError);
    }
    expect(() => planStudioBg3dImportPlacements([input], new Set(), [{ ...file, format: "obj" }], [placement]))
      .toThrow(StudioBg3dModelMetricPolicyError);
  });

  it("보관함에서 첫 두 파일을 합쳐도 그 뒤의 VRM과 가구가 올바른 원본에 대응한다", async () => {
    const desk = source("책상.glb", "desk"), duplicate = source("복사본.glb", "desk");
    const actor = source("인물.glb", "actor"), chair = source("의자.glb", "chair");
    const indexes = await studioBg3dUniqueImportIndexes(
      [desk.input, duplicate.input, actor.input, chair.input],
      [desk.record, actor.record, chair.record],
      [undefined, undefined, { classification: "character" }, undefined],
      new AbortController().signal,
    );
    expect(indexes).toEqual([0, 2, 3]);
  });

  it("같은 바이트에 GLB와 VRM 출처가 함께 있으면 VRM 정보를 보존하고, 알 수 없는 저장 결과는 거부한다", async () => {
    const glb = source("기본.glb", "actor"), vrm = source("주인공.glb", "actor");
    const inputs = [glb.input, vrm.input], signal = new AbortController().signal;
    await expect(studioBg3dUniqueImportIndexes(inputs, [glb.record], [undefined, { classification: "character" }], signal))
      .resolves.toEqual([1]);
    await expect(studioBg3dUniqueImportIndexes(inputs, [source("기타.glb", "unknown").record], [], signal))
      .rejects.toThrow("import-record-missing");
  });

  it("서로 다른 경로의 동명 파일은 객체로 구별하고 동반 파일은 건너뛴다", () => {
    const prop = new File(["desk"], "model.glb"), actor = new File(["hero"], "model.glb");
    const result = planStudioBg3dImportPlacements(
      [prop, new File(["png"], "skin.png"), actor], new Set([actor]),
      [{ primary: prop, primaryPath: "props/model.glb", format: "glb" }, { primary: actor, primaryPath: "hero/model.glb", format: "glb" }],
    );
    expect(result[0]).toBeUndefined();
    expect(result[1]).toMatchObject({ classification: "character", relaxedPose: true });
    expect(result[1]).not.toHaveProperty("relaxedHands");
  });

  it("자세가 지정된 VRM에 요청한 손 모양만 전달한다", () => {
    const file = new File(["avatar"], "guest.glb");
    const item = { primary: file, primaryPath: file.name, format: "glb" } as const;
    const plan = (placement: StudioBg3dImportPlacement) =>
      planStudioBg3dImportPlacements([file], new Set([file]), [item], [placement]);
    const guest = { classification: "character", relaxedHands: true, poseId: "relaxed-stand" } as const;
    expect(plan(guest)[0]).toMatchObject(guest);
    expect(() => plan({ relaxedHands: true })).toThrow(StudioBg3dModelMetricPolicyError);
  });

  it.each<StudioBg3dImportPlacement>([
    { heightMeters: 0 }, { heightMeters: -1 }, { heightMeters: Infinity },
    { rotationYRadians: NaN }, { position: [0, 20_000, 0] },
    { label: " " }, { label: "긴".repeat(65) }, { label: "줄\n바꿈" },
    { classification: "prop", poseId: "walk-forward" },
    { classification: "character", poseId: "unknown-pose" },
    { classification: "character", poseId: "relaxed-stand", relaxedHands: true },
  ])("문서에서 표현할 수 없는 배치 요청을 변환 전에 거부한다 %j", placement => {
    const file = new File(["model"], "actor.glb");
    expect(() => planStudioBg3dImportPlacements(
      [file], new Set(), [{ primary: file, primaryPath: file.name, format: "glb" }], [placement],
    )).toThrow(StudioBg3dModelMetricPolicyError);
  });
});

describe("같은 GLB 소품의 첫 배치와 추가 위치", () => {
  const file = new File(["chair"], "의자.glb");
  const seat = { position: [1, 0, 1], heightMeters: 0.83, rotationYRadians: -Math.PI / 2 } as const;
  const placement = { classification: "prop", position: [-1, 0, 1], heightMeters: 0.91, additionalPlacements: [seat] } as const;
  const plan = (item: StudioBg3dImportPlacement, format: "glb" | "skp" | "obj" = "glb", vrm = false) =>
    planStudioBg3dImportPlacements([file], new Set(vrm ? [file] : []), [{ primary: file, primaryPath: file.name, format }], [item]);

  it("원본 미터 단위의 의자 두 개를 하나의 파일에서 각각 바닥 중앙에 놓는다", () => {
    const copy = { position: [2, 0.25, 1], rotationYRadians: Math.PI } as const;
    const [request] = plan({
      classification: "prop", position: [-2, 0, 1], rotationYRadians: 0, additionalPlacements: [copy],
    });
    const mesh = new Mesh(new BoxGeometry(0.6, 1.2, 0.4), new MeshBasicMaterial());
    mesh.position.set(0.1, 0.65, 0.2);
    const root = new Group().add(mesh);
    try {
      const items = createStudioBg3dImportedInstances("chair", 0, [1, 1, 1], { root, joints: [] }, "free", request);
      expect(items).toHaveLength(2);
      expect(items[0]?.id).not.toBe(items[1]?.id);
      for (const [index, item] of items.entries()) {
        expect(item.scale).toEqual([1, 1, 1]);
        expect(item.rotation[1]).toBe(index ? Math.PI : 0);
        const model = new Group().add(root.clone());
        model.rotation.y = item.rotation[1];
        model.position.fromArray(item.position);
        const box = new Box3().setFromObject(model);
        const center = box.getCenter(new Vector3());
        expect(center.x).toBeCloseTo(index ? 2 : -2, 6);
        expect(center.z).toBeCloseTo(1, 6);
        expect(box.min.y).toBeCloseTo(index ? 0.25 : 0, 6);
      }
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("위치를 복사해 두고 추가 노드만 계산하며 기존 배경 교체에는 쓰지 않는다", () => {
    const position: [number, number, number] = [1, 0, 1];
    const additionalPlacements = [{ ...seat, position }];
    const result = plan({ ...placement, additionalPlacements });
    position[0] = 4;
    additionalPlacements.length = 0;
    expect(result).toHaveLength(1);
    expect(result[0]?.additionalPlacements).toEqual([seat]);
    expect(studioBg3dExtraPropCount(result, false)).toBe(1);
    expect(() => studioBg3dExtraPropCount(result, true)).toThrow(StudioBg3dModelMetricPolicyError);
    expect(studioBg3dExtraPropCount(plan({ classification: "prop" }), true)).toBe(0);
  });

  it("소품 분류가 없는 파일, 인물, VRM, 외부 변환 파일에는 추가 위치를 허용하지 않는다", () => {
    expect(() => plan({ ...placement, classification: undefined })).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan({ ...placement, classification: "character" })).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan({ ...placement, relaxedPose: true })).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan(placement, "glb", true)).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan(placement, "skp")).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan(placement, "obj")).toThrow(StudioBg3dModelMetricPolicyError);
  });

  it("이미지 캐릭터를 소품으로 요청해도 디코드한 원본에서 구별해 중복 배치를 막는다", async () => {
    const image = await imageCharacterFixture();
    try {
      expect(() => createStudioBg3dImportedInstances(
        "cutout", 0, [1, 1, 1], { root: image.root, joints: [] }, "floor", plan(placement)[0],
      )).toThrow(StudioBg3dModelMetricPolicyError);
    } finally {
      image.dispose();
    }
  });

  it.each<StudioBg3dImportPlacement>([
    { ...placement, position: undefined }, { ...placement, heightMeters: undefined },
    { ...placement, additionalPlacements: [{ ...seat, heightMeters: undefined }] },
    { ...placement, heightMeters: undefined, additionalPlacements: [{ ...seat, heightMeters: undefined }, seat] },
    { ...placement, additionalPlacements: [] }, { ...placement, additionalPlacements: [seat, seat, seat] },
    { ...placement, additionalPlacements: [seat, { ...seat, heightMeters: 0 }] },
    { ...placement, additionalPlacements: [{ ...seat, heightMeters: 10_001 }] },
    { ...placement, additionalPlacements: [{ ...seat, position: [-10_001, 0, 0] }] },
    { ...placement, additionalPlacements: [{ ...seat, position: [0, NaN, 0] }] },
    { ...placement, additionalPlacements: [{ ...seat, rotationYRadians: Infinity }] },
    { ...placement, additionalPlacements: [{ ...seat, rotationYRadians: NaN }] },
  ])("한 자리라도 높이·좌표·회전·수량이 잘못되면 처음부터 거부한다 %j", item => {
    expect(() => plan(item)).toThrow(StudioBg3dModelMetricPolicyError);
  });

  it("추가 항목을 중첩하거나 필수 좌표를 누락해도 일부만 배치하지 않는다", () => {
    const nested = { ...seat, additionalPlacements: [seat] };
    const incomplete: [number, number, number] = [0, 1, 2];
    Reflect.deleteProperty(incomplete, 1);
    expect(() => plan({ ...placement, additionalPlacements: [nested] })).toThrow(StudioBg3dModelMetricPolicyError);
    expect(() => plan({ ...placement, additionalPlacements: [{ ...seat, position: incomplete }] }))
      .toThrow(StudioBg3dModelMetricPolicyError);
  });
});
