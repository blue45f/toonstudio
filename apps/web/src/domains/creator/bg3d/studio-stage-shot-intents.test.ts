import { afterEach, describe, expect, it, vi } from "vitest";
import { createHost, geometryPort } from "./studio-bg3d-assistant-test-host";
import { applyStageShotIntentPose, currentStageShotIntent, readStageShotIntent, STAGE_SHOT_INTENTS } from "./studio-stage-shot-intents";
import { STUDIO_STAGE_COMIC_PANEL_BEATS } from "./studio-stage-comic-cut-director";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import * as contact from "./studio-stage-drawing-palm-contact";
import * as highFive from "./studio-stage-high-five-shoulder";

afterEach(() => { vi.restoreAllMocks(); });
const lead = { id: "lead", modelId: "lead-role", name: "은희", pose: { enabled: true, weight: 1,
  joints: [{ jointKey: "LeftArm", rotationOffset: [0, 0, 0, 1] as const }] } };
const partner = { id: "partner", modelId: "partner-role", name: "승아" };
const joints = ["Hips", "Spine", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "Head"].map(key => ({ key, name: "mixamorig:" + key }));
function fixture() {
  const models = [lead, partner];
  const pose = vi.fn(() => true);
  const selection = new Set([lead.id]);
  const h = createHost({
    ...geometryPort(lead.id, partner.id), selectedIdsRef: { current: selection }, selectedIds: selection,
    customModels: models, selectedCustomModel: lead, selectedModelJoints: joints, updateCustomModelPose: pose,
    genericModelClassifications: new Map(models.map(model => [model.modelId, "character"])),
  });
  const plan = readStageShotIntent(h, undefined, "conversation");
  if (!plan || plan.issue) throw new Error("연기할 수 있는 대화 배역이 필요해요.");
  return { h, plan, pose, selection };
}

describe("상황별 연기 대상과 조작 경계", () => {
  it("기존 만화 컷 동작을 공유하고 두 명일 때 선택한 인물 순서에 맞게 구도를 고른다", () => {
    const { h } = fixture();
    const expected = ["beat-ots-dialogue", null, "beat-action-callout", "beat-low-heroic"];
    expect(STAGE_SHOT_INTENTS.map(item => readStageShotIntent(h, undefined, item.id)?.pose?.id))
      .toEqual(expected.map(id => id ? STUDIO_STAGE_COMIC_PANEL_BEATS.find(item => item.id === id)?.suggestedPoseId : "surprised-step-back"));
    const selected = { ...h, selectedCustomModel: partner, selectedIds: new Set([partner.id]), selectedIdsRef: undefined };
    expect(STAGE_SHOT_INTENTS.map(item => readStageShotIntent(selected, undefined, item.id)?.choice))
      .toEqual(["dialogue", "handsB", "handsB", "speakerB"]);
    expect(STAGE_SHOT_INTENTS.map(item => readStageShotIntent({ ...h, customModels: [lead] }, undefined, item.id)?.choice))
      .toEqual(["waistUp", "hands", "hands", "waistUp"]);
  });

  it("장면이나 선택이 바뀌면 이전에 표시한 배역 대신 다른 사람에게 적용하지 않는다", () => {
    const { h, plan, selection, pose } = fixture();
    const replacement = { ...lead, modelId: "another-role" };
    for (const host of [
      { ...h, getSelectedCustomModel: () => replacement },
      { ...h, getCustomModels: () => [replacement, partner] },
      { ...h, cutDocumentKey: "another-page" },
      { ...h, getCustomModels: () => [lead, lead, partner] },
      { ...h, getCustomModels: () => [lead] },
    ]) {
      expect(currentStageShotIntent(host, plan)).toBeNull();
      expect(applyStageShotIntentPose(host, plan)).toBe(false);
    }
    selection.clear(); selection.add(partner.id);
    expect(currentStageShotIntent(h, plan)).toBeNull();
    expect(applyStageShotIntentPose(h, plan)).toBe(false);
    expect(pose).not.toHaveBeenCalled();
  });

  it("불러오기·촬영·배치·구도 잠금·작품 복원·교체 중에는 구도와 동작을 모두 막는다", () => {
    const { h, plan, pose } = fixture();
    for (const patch of [
      { open: false }, { cameraFrameLocked: true }, { frozenCut: true }, { captureInFlightRef: { current: true } }, { isCapturing: true },
      { isTransforming: true }, { isUploadingModel: true }, { isRestoringScene: true }, { applyingTemplateId: "set" },
      { renderingThumbnail: true }, { physicsInteractionLocked: true }, { placementActive: true }, { dollyZoom: { isActive: () => true } },
      { readyCloneIds: new Set([lead.id]) }, { effectivelyVisibleLayerIds: new Set([partner.id]) }, { failedCloneIds: new Set([lead.id]) },
    ]) {
      const host = { ...h, ...patch };
      expect(currentStageShotIntent(host, plan)).toBeNull();
      expect(applyStageShotIntentPose(host, plan)).toBe(false);
    }
    expect(pose).not.toHaveBeenCalled();
  });

  it("맞댄 손·하이파이브·잠금·새로 쥔 소품이 있으면 해당 인물의 자세를 지킨다", () => {
    const { h, plan, pose } = fixture();
    const palm = vi.spyOn(contact, "hasDrawingPalmContact").mockReturnValue(true);
    expect(currentStageShotIntent(h, plan)?.issue).toBe("contact");
    expect(applyStageShotIntentPose(h, plan)).toBe(false);
    palm.mockRestore();
    const shoulder = vi.spyOn(highFive, "highFiveShoulder").mockReturnValue({
      key: "LeftShoulder", opposite: { jointKey: "RightShoulder", rotationOffset: [0, 0, 0, 1] },
    });
    expect(currentStageShotIntent(h, plan)?.issue).toBe("contact");
    expect(applyStageShotIntentPose(h, plan)).toBe(false);
    shoulder.mockRestore();
    const locked = { ...h, getCustomModels: () => [{ ...lead, locked: true }, partner] };
    expect(currentStageShotIntent(locked, plan)?.issue).toBe("locked");
    expect(applyStageShotIntentPose(locked, plan)).toBe(false);
    const held = { ...h, getCustomModels: () => [lead, partner, { id: "book", parentId: lead.id, handGrip: { side: "left" as const } }] };
    expect(currentStageShotIntent(held, plan)?.issue).toBe("held");
    expect(applyStageShotIntentPose(held, plan)).toBe(false);
    expect(pose).not.toHaveBeenCalled();
  });

  it("기억한 대화 상대가 없는 경우 추천 대상을 임의로 채우지 않는다", () => {
    const { h } = fixture();
    const first = resolveStageCast(h).pair[0];
    if (!first) throw new Error("첫 대화 인물 필요");
    expect(readStageShotIntent(h, [first.key, "missing"], "resolve")).toBeNull();
  });
});
