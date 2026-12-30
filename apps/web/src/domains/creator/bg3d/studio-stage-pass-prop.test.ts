import { describe, expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory } from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { parseStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { STUDIO_BG3D_AIM_AXES } from "./studio-bg3d-scene-document-types";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { commitStageBodyProportions } from "./studio-stage-body-fit";
import { stageBodyRig } from "./studio-stage-body-rig";
import { asset, cup, inspect, phone, setup } from "./studio-stage-grip.test-fixture";
import { commitStageHandProp, planStageHandProp, type StageHandPropRequest } from "./studio-stage-hand-prop";
import { planStagePairedPalms } from "./studio-stage-paired-palm";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

async function scene(profile: "desktop" | "mobile", name: "seoyun" | "miryeo" = "seoyun") {
  const base = await setup(phone, profile);
  const receiver = await asset(webtoonStageModel(name, profile), "receiver");
  receiver.model.position = [0.5, 0.45, -1.7];
  receiver.model.rotation = [0, -1.25, 0];
  base.original.customModels.push(receiver.model);
  base.host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(receiver.record.id, "webgl"), receiver);
  const passTo = {
    actorId: receiver.model.id, actorModelId: receiver.record.id, contentHash: receiver.record.contentHash,
    senderHash: base.actor.record.contentHash, hand: "right",
  } as const;
  function begin() {
    const previous = base.host.physicsRuntimeSourceRef.current;
    resetStudioBg3dCommandHistory(base.refs, createStudioBg3dHistorySnapshot(previous));
    base.host.commitImmediateHistoryTransition.mockClear();
    base.host.replaceCanonicalDocumentState.mockClear();
    return previous;
  }
  return { ...base, receiver, passTo, pass: { ...base.request, passTo }, begin };
}

function finger(source: Awaited<ReturnType<typeof asset>>, end: string) {
  const key = collectStudioBg3dThreeJoints(source.root).find(j => j.name.endsWith(end))?.key;
  if (!key) throw new Error("손가락 마디가 없어요.");
  return { jointKey: key, rotationOffset: [0, 0, Math.sin(0.16), Math.cos(0.16)] as const };
}

describe("두 배역의 손 사이에서 소품 건네기", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 키가 다른 서윤에게 건네고 한 번에 되돌리며 다시 연다", async profile => {
    const { host, request, actor, receiver, prop, pass, passTo, refs, begin } = await scene(profile);
    const sourceFinger = finger(actor, "LeftHandRing2"), targetFinger = finger(receiver, "RightHandRing2");
    actor.model.pose = { enabled: true, weight: 1, joints: [sourceFinger] };
    receiver.model.pose = { enabled: true, weight: 1, joints: [targetFinger] };
    const proportions = { shoulderRatio: 0.9, torsoRatio: 0.92, armRatio: 0.9, legRatio: 0.88, headScale: 1.28 };
    expect(commitStageBodyProportions(host, {
      actorId: passTo.actorId, actorModelId: passTo.actorModelId, proportions, heightMeters: 1.45,
    })).toBe(true);
    expect(commitStageHandProp(host, request)).toBe(true);
    const previous = begin();
    const [sender, held, target] = previous.customModels;
    const saved = structuredClone(previous.customModels);
    // 체형을 맞출 때는 새 관절 기준으로 회전을 정규화한다. 건네기부터는 그 직전 값을 그대로 보존해야 한다.
    const before = saved[2].pose?.joints;
    if (before?.length !== 1) throw new Error("체형을 조절한 서윤의 오른손 약지 자세가 필요해요.");
    expect(before[0].jointKey).toBe(targetFinger.jointKey);
    targetFinger.rotationOffset.forEach((value, i) => {
      expect(before[0].rotationOffset[i]).toBeCloseTo(value, 14);
    });
    expect(planStageHandProp(host, pass)).toBeNull();
    expect(commitStageHandProp(host, pass)).toBe(true);
    const after = host.physicsRuntimeSourceRef.current;
    const [empty, passed, receiving] = after.customModels;
    expect(previous.customModels).toEqual(saved);
    expect(after.document).toBe(previous.document);
    expect(after.primitives).toBe(previous.primitives);
    expect(after.customModels.map(m => m.id)).toEqual(previous.customModels.map(m => m.id));
    expect(empty).toEqual({ ...sender, pose: actor.model.pose });
    expect(receiving).toEqual({ ...target, pose: receiving.pose });
    expect(receiving.bodyProportions).toEqual(proportions);
    expect(passed.modelId).toBe(held.modelId);
    expect(passed.handGrip).toEqual({ side: "right", before });
    expect(passed.scale[0] * receiving.scale[0]).toBeCloseTo(held.scale[0] * sender.scale[0], 7);
    expect(commitStageHandProp(host, pass)).toBe(false);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(saved);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(after.customModels);

    const items = [actor, prop, receiver];
    const stored = adaptStudioBg3dRuntimeToDocument({
      baseDocument: after.document, primitives: [], customModels: after.customModels,
      attachmentByStorageModelId: new Map(items.map(item => [item.record.id, item.attachment])),
    });
    expect(stored.diagnostics).toEqual([]);
    const document = parseStudioBg3dSceneDocument(stored.serialized);
    if (!document) throw new Error("건넨 휴대폰을 포함한 원고가 필요해요.");
    expect(document.camera).toEqual(previous.document.camera);
    const reopened = hydrateStudioBg3dDocumentToRuntime({
      document, storageModelIdByAttachmentId: new Map(items.map(item => [item.attachment.id, "local-" + item.record.id])),
    });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels).toHaveLength(3);
    const [, phoneModel, character] = reopened.customModels;
    expect(phoneModel.handGrip).toEqual(passed.handGrip);
    expect(character.bodyProportions).toEqual(proportions);
    const rig = stageBodyRig(receiver.root, receiver.record.contentHash, character.bodyProportions);
    if (!rig) throw new Error("서윤의 골격이 필요해요.");
    inspect(rig, character, phoneModel, "right", phone);
    expect(commitStageHandProp(host, { ...request, actorId: target.id, actorModelId: target.modelId,
      hand: "right", release: true })).toBe(true);
    expect(host.physicsRuntimeSourceRef.current.customModels[2].pose).toEqual(saved[2].pose);
  });

  it("각자 커피를 쥔 반대쪽 팔과 두 잔을 그대로 둔 채 같은 배역의 다른 인스턴스에게 건넨다", async () => {
    const { actor, host, request, original, begin, pass } = await scene("desktop");
    const drink = await asset(cup, "drink");
    host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(drink.record.id, "webgl"), drink);
    const twin = { ...actor.model, id: pass.passTo.actorId, position: original.customModels[2].position };
    original.customModels[2] = twin;
    original.customModels.push(drink.model, { ...drink.model, id: "other-drink" });
    const coffee = { ...request, assetId: cup, propId: drink.model.id, propModelId: drink.model.modelId };
    expect(commitStageHandProp(host, { ...coffee, hand: "right" })).toBe(true);
    expect(commitStageHandProp(host, { ...coffee, actorId: twin.id, propId: "other-drink" })).toBe(true);
    const beforePhone = host.physicsRuntimeSourceRef.current.customModels;
    expect(commitStageHandProp(host, request)).toBe(true);
    const previous = begin();
    const passTo = { ...pass.passTo, actorModelId: twin.modelId, contentHash: actor.record.contentHash };
    expect(commitStageHandProp(host, { ...request, passTo: { ...passTo, hand: "left" } })).toBe(false);
    expect(commitStageHandProp(host, { ...request, passTo })).toBe(true);
    const [empty, item, receiving, right, left] = host.physicsRuntimeSourceRef.current.customModels;
    expect(empty).toEqual(beforePhone[0]);
    expect(right).toBe(previous.customModels[3]);
    expect(left).toBe(previous.customModels[4]);
    expect(receiving.pose?.joints).toEqual(expect.arrayContaining([...(beforePhone[2].pose?.joints ?? [])]));
    inspect(actor.root, empty, right, "right", cup);
    inspect(actor.root, receiving, left, "left", cup);
    inspect(actor.root, receiving, item, "right", phone);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
  });

  it("두 손 중 하나를 맞댄 상대는 손맞춤을 풀기 전까지 그대로 둔다", async () => {
    const { actor, receiver, host, request, original, pass, begin } = await scene("desktop", "miryeo");
    const contact = planStagePairedPalms([
      { ...actor, model: { ...actor.model, id: "partner" }, hand: "left", contentHash: actor.record.contentHash },
      { ...receiver, hand: "right", contentHash: receiver.record.contentHash },
    ], [0, 0], 0);
    if (!contact) throw new Error("실제 두 손을 맞댄 자세가 필요해요.");
    original.customModels[2] = contact[1];
    original.customModels.push(contact[0]);
    expect(commitStageHandProp(host, request)).toBe(true);
    const previous = begin();
    expect(commitStageHandProp(host, pass)).toBe(false);
    expect(host.physicsRuntimeSourceRef.current).toBe(previous);
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });

  it("잠금·숨김·제약·다른 원본·가득 찬 손과 크기 불일치는 분리 이전에서 멈춘다", async () => {
    const { host, request, pass, passTo, begin } = await scene("desktop");
    expect(commitStageHandProp(host, request)).toBe(true);
    const previous = begin();
    const [actor, prop, receiver] = previous.customModels;
    const changed = (patch: Partial<StageHandPropRequest>) => expect(commitStageHandProp(host, { ...pass, ...patch })).toBe(false);
    changed({ hand: "right" });
    changed({ release: true });
    changed({ actorModelId: "changed" });
    changed({ passTo: { ...passTo, actorId: actor.id } });
    changed({ passTo: { ...passTo, actorModelId: "changed" } });
    changed({ passTo: { ...passTo, contentHash: passTo.senderHash } });
    changed({ passTo: { ...passTo, senderHash: passTo.contentHash } });
    expect(commitStageHandProp({ ...host, blocked: true }, pass)).toBe(false);
    expect(commitStageHandProp({ ...host, failedCloneIds: new Set([receiver.id]) }, pass)).toBe(false);
    expect(commitStageHandProp({ ...host, effectivelyVisibleLayerIds: new Set([actor.id, prop.id]) }, pass)).toBe(false);
    const constraints = { enabled: true, twoBoneIks: [],
      aims: [{ jointKey: "skin-0:joint-1", axis: STUDIO_BG3D_AIM_AXES[0], weight: 1, target: [1, 1, 1] as const }] };
    const deny = (customModels: BgCustomModelInstance[]) => {
      const live = { ...previous, customModels };
      host.physicsRuntimeSourceRef.current = live;
      const saved = structuredClone(customModels);
      expect(commitStageHandProp(host, pass)).toBe(false);
      expect(host.physicsRuntimeSourceRef.current).toBe(live);
      expect(customModels).toEqual(saved);
    };
    for (const model of previous.customModels) {
      for (const patch of [{ locked: true }, { visible: false }, { constraints }]) {
        deny(previous.customModels.map(item => item === model ? { ...model, ...patch } : item));
      }
    }
    deny([actor, prop, { ...receiver, scale: [0.1, 0.1, 0.1] }]);
    deny([actor, prop, { ...receiver, pose: { enabled: true, weight: 0.5, joints: [] } }]);
    deny([actor, prop, receiver, { ...prop, id: "first", parentId: receiver.id },
      { ...prop, id: "second", parentId: receiver.id, handGrip: { side: "right", before: [] } }]);
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});
