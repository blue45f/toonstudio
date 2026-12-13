import { describe, expect, it } from "vitest";

import { hasStagePlacement, resolveStageCast, resolveStageCameraSubjects, type StageDialogueSelection } from "./studio-stage-dialogue-pair";

describe("공유 배역의 배치 준비 상태", () => {
  it("원고 ID만 도착했거나 좌표·회전이 유효하지 않을 때는 촬영과 배치에서 제외한다", () => {
    const identity = { elementId: "hana", runtimeKey: "model" };
    const stageTransform = { position: [1, 0, -2] as const, rotationY: 0 };
    expect(hasStagePlacement({ elementId: identity.elementId })).toBe(false);
    expect(hasStagePlacement(identity)).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform, runtimeKey: " " })).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform: { ...stageTransform, rotationY: NaN } })).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform: { ...stageTransform, position: [1, 0, Infinity] } })).toBe(false);
    expect(hasStagePlacement({ ...identity, stageTransform })).toBe(true);
  });
});

describe("원고에 저장한 대화 상대", () => {
  const hash = "sha256:" + "b".repeat(64);
  function restored(storage: string, contentHash: string | null = hash) {
    return {
      customModels: ["a", "b", "c"].map(id => ({ id, modelId: storage, name: "같은 얼굴" })),
      genericModelClassifications: new Map([[storage, "character"]]),
      modelLibrary: [{ id: storage, contentHash }],
    };
  }

  function selectOriginal(): StageDialogueSelection {
    const { actors } = resolveStageCast(restored("original"));
    expect(actors).toHaveLength(3);
    return [actors[2].key, actors[0].key];
  }

  it("모델 저장소 ID와 목록 순서가 바뀌어도 같은 얼굴을 쓴 세 배역 중 두 사람의 순서를 복원한다", () => {
    const keys = selectOriginal();
    const h = restored("new", hash.toUpperCase());
    h.customModels.reverse();
    const cast = resolveStageCast(h, keys);
    expect(cast.stale).toBe(false);
    expect(cast.slots.map(actor => actor?.model?.id)).toEqual(["c", "a"]);
    expect(resolveStageCameraSubjects(h, h.customModels, keys).slots).toEqual(cast.slots);
  });

  it("이름이나 노드가 같아도 다른 원본으로 바꾸면 엉뚱한 인물을 선택하지 않는다", () => {
    const keys = selectOriginal();
    for (const contentHash of [null, hash.slice(1), "sha256:" + "f".repeat(64)]) {
      const cast = resolveStageCast(restored("original", contentHash), keys);
      expect(cast.stale).toBe(true);
      expect(cast.pair).toEqual([]);
    }
  });

  it("원본 해시를 확인하지 못하면 같은 저장소 안에서만 선택을 유지한다", () => {
    const first = restored("alpha", null);
    const { actors } = resolveStageCast(first);
    const keys: StageDialogueSelection = [actors[0].key, actors[1].key];
    expect(resolveStageCast(first, keys).stale).toBe(false);
    expect(resolveStageCast(restored("bravo", null), keys).stale).toBe(true);
  });
});
