import { describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { applyStageCharacterGaze } from "./studio-stage-character-gaze";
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

  it("보관함을 열기 전과 임시 저장 중에는 장면 첨부로 배역을 확인한다", () => {
    const keys = selectOriginal();
    const attachmentByStorageModelIdRef = { current: new Map([["temp", { hash }]]) };
    const h = { ...restored("temp"), attachmentByStorageModelIdRef };
    for (const modelLibrary of [[], [{ id: "stored", contentHash: hash }], [{ id: "temp", contentHash: hash.toUpperCase() }]]) {
      const cast = resolveStageCast({ ...h, modelLibrary }, keys);
      expect(cast.slots.map(actor => actor?.model?.id)).toEqual(["c", "a"]);
      expect(cast.pair.map(actor => actor.status)).toEqual(["ready", "ready"]);
    }
  });

  it("첨부와 보관함이 충돌하거나 원본을 검증할 수 없으면 저장소 ID로 되돌아가지 않는다", () => {
    const keys = selectOriginal();
    const host = restored("original");
    const attachmentByStorageModelIdRef = { current: new Map([["original", { hash }]]) };
    const unverified = resolveStageCast(restored("original", null)).actors;
    const local = [unverified[2].key, unverified[0].key] as const;
    for (const h of [
      { ...restored("original", "sha256:" + "f".repeat(64)), attachmentByStorageModelIdRef },
      { ...host, attachmentByStorageModelIdRef: { current: new Map([["original", { hash: "invalid" }]]) } },
      { ...host, attachmentByStorageModelIdRef, modelLibrary: [...host.modelLibrary, ...host.modelLibrary] },
    ]) {
      expect(resolveStageCast(h, keys)).toMatchObject({ stale: true, pair: [] });
      expect(resolveStageCast(h, local)).toMatchObject({ stale: true, pair: [] });
      expect(resolveStageCameraSubjects(h, h.customModels).actors.every(actor => actor.status === "unavailable")).toBe(true);
    }
  });

  it("대화 상대가 사라진 뒤 한 명만 남아도 다른 배역으로 빈자리를 채우지 않는다", () => {
    const h = restored("original");
    const keys = selectOriginal();
    for (const customModels of [[], [h.customModels[1]], [h.customModels[2]]]) {
      const cast = resolveStageCast({ ...h, customModels }, keys);
      expect(cast.stale).toBe(true);
      expect(cast.pair).toEqual([]);
      expect(cast.slots[1]).toBeUndefined();
    }
  });
});

describe("원고에 연결한 대화 상대", () => {
  const model = { source: "attachment", name: "하나", hash: "sha256:" + "d".repeat(64), byteSize: 1024, mime: "model/vrm" } as const;
  const original = createStudioVrmSceneDocument(model);
  function linked(scene: typeof original) {
    const [actor] = createStudioShared3dSceneSession([{
      elementId: "lead", scene, stageTransform: { position: [1, 0, 3], rotationY: 0 },
    }]).characters;
    if (!actor) throw new Error("원고 인물 연결 실패");
    return actor;
  }

  it("같은 모델의 포즈·머리색·의상은 최신 상태로 확인하고 모델 교체 시에는 시선을 바꾸지 않는다", () => {
    const lead = linked(original);
    const speaker = { id: "speaker", modelId: "rig", position: [0, 0, 0] as const };
    const updateCustomModelPose = vi.fn();
    const h = {
      selectedCustomModel: speaker, customModels: [speaker, { ...speaker, id: "extra" }], sharedCharacters: [lead],
      genericModelClassifications: new Map([["rig", "character"]]), selectedModelJoints: [{ key: "head", name: "Head" }],
      updateCustomModelPose,
    };
    const actors = resolveStageCast(h).actors;
    const keys = [actors[0].key, actors[2].key] as const;
    const pair = { cast: resolveStageCast(h, keys), keys, selection: keys, choose: vi.fn(), remember: vi.fn() };
    const edits = [
      { ...original, pose: { ...original.pose, bodyRotationY: 0.5 } },
      { ...original, appearance: { ...original.appearance, customColors: { hair: "#123456" } } },
      { ...original, appearance: { ...original.appearance, costume: { version: 1, hidden: ["coat"], recolor: {} } } },
    ];
    for (const scene of edits) {
      const changed = linked(scene);
      expect(changed.runtimeKey).not.toBe(lead.runtimeKey);
      const current = { ...h, sharedCharacters: [changed] };
      const loading = { ...current, sharedCharacterStatuses: { [lead.runtimeKey]: "ready" as const } };
      expect(resolveStageCast(loading, keys).slots[1]?.status).toBe("loading");
      expect(applyStageCharacterGaze(loading, pair, "partner")).toBe(false);
      expect(applyStageCharacterGaze(current, pair, "partner")).toBe(true);
    }
    const replaced = linked(createStudioVrmSceneDocument({ ...model, hash: "sha256:" + "c".repeat(64) }));
    const next = { ...h, sharedCharacters: [replaced] };
    expect(resolveStageCast(next, keys)).toMatchObject({ stale: true, pair: [] });
    expect(applyStageCharacterGaze(next, pair, "partner")).toBe(false);
    expect(updateCustomModelPose).toHaveBeenCalledTimes(edits.length);
  });
});
