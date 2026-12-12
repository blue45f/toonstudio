import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  planStudioBg3dImportPlacements,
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
