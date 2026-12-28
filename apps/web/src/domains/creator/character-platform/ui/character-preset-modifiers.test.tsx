// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { commitCharacterPresetSelection } from "../sculpt-workspace/character-preset-commit";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createRestingHand } from "../../vrm/studio-vrm-hand-poses";
import { planCharacterPoseAuthoringInput } from "../runtime/character-pose-authoring-input";
import { mirrorStudioVrmPoseBones } from "../../vrm/studio-vrm-pose-editing";
import { findPoseById } from "../../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm } from "../../vrm/studio-vrm-poser-utils";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { captureCharacterPoseRuntimeV3, characterPoseFingerBones } from "../pose-document/character-pose-runtime-adapter";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";
import { useCharacterDocumentBinding } from "./use-character-document-binding";

afterEach(cleanup);

function entry(id: string) {
  const found = findCharacterSlotEntry(id);
  if (!found) throw new Error(`프리셋 누락 — ${id}`);
  return found;
}

async function fixture() {
  const vrm = createAuthoringPoseVrm();
  const finger = vrm.humanoid.getNormalizedBoneNode("leftIndexProximal");
  if (!finger) throw new Error("손가락 관절 누락");
  finger.rotation.z = 0.45;
  const recipe = createEmptyCharacterRecipe();
  const initial = { ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:preset-input", model: { assetId: "sample", assetVersion: "1", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-09-27T00:00:00.000Z",
  })), pose: captureCharacterPoseRuntimeV3({ source: vrm, poseId: "before", generationId: 0, includeFingers: true }) };
  const repository = new CharacterDocumentV3Repository({ storeFactory: async () => ({
    get: async () => null, set: async () => {}, delete: async () => {},
  }) });
  const host = vrmPoserHostFixture({ activeModelId: "sample", status: "ready", vrm, handlePoseSelect: vi.fn(), handleMirrorPose: vi.fn(),
    setCustomBones: vi.fn(), setFingerEdits: vi.fn(), setCustomYOffset: vi.fn(), setPoseTranslations: vi.fn(), setActivePoseId: vi.fn() });
  const hook = renderHook(() => {
    const authoring = useCharacterAuthoringAuthority(initial, "preset-input", { repository, autosave: false, synchronizeProjection: false });
    const runtime = useCharacterShaperBinding(host);
    return { authoring, runtime, binding: useCharacterDocumentBinding(runtime, authoring, host) };
  });
  await waitFor(() => expect(hook.result.current.authoring.hydrated).toBe(true));
  return { current: () => hook.result.current, host, initial };
}

describe("작업실 프리셋 반전과 시선 이력", () => {
  it("직접 고른 기본 손은 한쪽만 변경하고 취소·저장·스타일 편집 후에도 지정한 손 자세를 보존한다", async () => {
    const { current, host, initial } = await fixture();
    const card = entry("hand-pose:relaxed");
    const expected = planCharacterPoseAuthoringInput({
      source: host.vrm, previous: initial.pose, kind: "manual", bones: {}, fingers: createRestingHand("right"), handPreset: "relaxed",
    });
    act(() => current().binding.setHandSide("right"));
    act(() => { expect(current().binding.preview?.(card).ok).toBe(true); });
    expect(current().authoring.snapshot.previewDocument?.pose.bones).toEqual(expected.bones);
    act(() => current().binding.cancelPreview?.());
    expect(current().authoring.snapshot.document.pose).toEqual(initial.pose);
    expect(current().binding.history.length).toBe(0);
    act(() => { expect(current().binding.commit(card).ok).toBe(true); });
    const { document, historyLength } = current().authoring.snapshot;
    expect(historyLength).toBe(1);
    expect(document.pose.bones).toEqual(expected.bones);
    expect(document.pose.bones.leftIndexProximal).toEqual(initial.pose.bones.leftIndexProximal);
    expect(document.pose.bones.rightIndexProximal).not.toEqual(initial.pose.bones.rightIndexProximal);
    act(() => current().binding.undo());
    expect(current().authoring.snapshot.document.pose).toEqual(initial.pose);
    act(() => current().binding.redo());
    expect(current().authoring.snapshot.document.pose).toEqual(document.pose);
    act(() => current().binding.commitHairParams({ style: "bob", replaceOriginal: true }, "단발"));
    expect(current().binding.history.length).toBe(2);
    const saved = serializeCharacterDocumentV3(current().authoring.snapshot.document);
    expect(parseCharacterDocumentV3(JSON.parse(saved)).pose).toEqual(document.pose);
  });

  it.each([true, false])("일반 후보 위에서 반전 %s을 선택해 포즈와 시선을 한 단계로 되돌린다", async (mirrorPose) => {
    const { current, host, initial } = await fixture();
    const wave = entry("pose:xp_wave_greeting");
    const settings = { gazeMode: "world" as const, gazeOffset: { yawDeg: 7, pitchDeg: -9 },
      setGazeMode: vi.fn(), setGazeOffset: vi.fn() };
    const last = { current: null };
    act(() => { expect(current().binding.preview?.(wave).ok).toBe(true); });
    const normal = current().authoring.snapshot.previewDocument?.pose;
    expect(normal).toBeDefined();
    expect(current().binding.history.length).toBe(0);
    act(() => {
      const result = commitCharacterPresetSelection(current().binding, wave, mirrorPose ? { mirrorPose } : undefined, settings, null, last);
      expect(result.ok).toBe(true);
    });
    const { document, historyLength, previewDocument } = current().authoring.snapshot;
    expect(historyLength).toBe(1);
    expect(previewDocument).toBeNull();
    expect(document.pose.poseId).toBe("xp_wave_greeting");
    expect(document.pose.generationId).toBe(1);
    expect(characterPoseFingerBones(document.pose)).toEqual(characterPoseFingerBones(initial.pose));
    expect(current().binding.recipe.slots.pose).toBe(wave.id);
    expect(host.handlePoseSelect).not.toHaveBeenCalled();
    expect(host.handleMirrorPose).not.toHaveBeenCalled();
    expect(settings.setGazeOffset).toHaveBeenCalledExactlyOnceWith({ yawDeg: mirrorPose ? -4 : 4, pitchDeg: 2 });
    if (mirrorPose) {
      const preset = findPoseById("xp_wave_greeting");
      if (!preset) throw new Error("인사 포즈 누락");
      const expected = createAuthoringPoseVrm();
      applyPoseToVrm(expected, mirrorStudioVrmPoseBones(preset.bones, "all"), 0);
      const calculated = captureCharacterPoseRuntimeV3({ source: expected, poseId: preset.id, generationId: 1 });
      const actualArm = document.pose.bones.leftUpperArm;
      const expectedArm = calculated.bones.leftUpperArm;
      if (!actualArm || !expectedArm) throw new Error("인사 포즈 팔 관절 누락");
      expect(new Quaternion(...actualArm).angleTo(new Quaternion(...expectedArm))).toBeLessThan(1e-6);
      expect(document.pose.bones.leftUpperArm).not.toEqual(normal?.bones.leftUpperArm);
    } else expect(document.pose).toEqual(normal);
    const saved = serializeCharacterDocumentV3(document);
    expect(serializeCharacterDocumentV3(parseCharacterDocumentV3(JSON.parse(saved)))).toBe(saved);
    const label = current().binding.history.recentLabels[0];
    expect(label).toBeTruthy();
    act(() => current().binding.undo());
    expect(current().binding.history.redoLabel).toBe(label);
    expect(current().authoring.snapshot.document.pose).toEqual(initial.pose);
    expect(settings.setGazeMode).toHaveBeenLastCalledWith("world");
    expect(settings.setGazeOffset).toHaveBeenLastCalledWith(settings.gazeOffset);
    act(() => current().binding.redo());
    expect(current().binding.history.redoLabel).toBeNull();
    expect(current().authoring.snapshot.document.pose).toEqual(document.pose);
    expect(settings.setGazeMode).toHaveBeenLastCalledWith("cam");
    expect(settings.setGazeOffset).toHaveBeenLastCalledWith({ yawDeg: mirrorPose ? -4 : 4, pitchDeg: 2 });
  });

  it("독립 호스트에서 기본 포즈를 먼저 적용하지 않고 반전된 뼈만 한 번 쓴다", async () => {
    const { current, host } = await fixture();
    const wave = entry("pose:xp_wave_greeting");
    act(() => { expect(current().runtime.commit(wave, { mirrorPose: true }).ok).toBe(true); });
    expect(host.handlePoseSelect).not.toHaveBeenCalled();
    expect(host.handleMirrorPose).not.toHaveBeenCalled();
    expect(host.setCustomBones).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      leftUpperArm: { direction: expect.objectContaining({ sideX: 0.54, y: 0.46 }) },
    }));
    expect(host.setFingerEdits).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      leftIndexProximal: expect.any(Array),
    }));
    expect(host.setCustomBones).not.toHaveBeenCalledWith(expect.objectContaining({ leftIndexProximal: expect.anything() }));
    expect(current().runtime.history.length).toBe(1);
  });
});
