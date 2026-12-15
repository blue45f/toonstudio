import { createHash } from "node:crypto";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { imageCharacterFixture } from "./studio-bg3d-image-character.test-fixture";
import {
  createStudioBg3dImportedInstances,
  planStudioBg3dImportPlacements,
  studioBg3dExtraPropCount,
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

describe("원본 모델과 배치 정보의 연결", () => {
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
