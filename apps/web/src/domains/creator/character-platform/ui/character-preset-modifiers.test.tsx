// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Quaternion, Texture } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { commitCharacterPresetSelection } from "../sculpt-workspace/character-preset-commit";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { createRestingHand, createStudioVrmHandPose } from "../../vrm/studio-vrm-hand-poses";
import { prepareStudioVrmWristSurface } from "../../vrm/studio-vrm-wrist-surface";
import { selectableSampleVrmUrl } from "../../vrm/vrm-library";
import { planCharacterPoseAuthoringInput } from "../runtime/character-pose-authoring-input";
import { mirrorStudioVrmPoseBones } from "../../vrm/studio-vrm-pose-editing";
import { findPoseById } from "../../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm } from "../../vrm/studio-vrm-poser-utils";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { characterDocumentCompatibilityView } from "../application/character-sculpt-document-plan";
import { createCharacterPartPreset } from "../presets/character-part-preset";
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

async function characterWithFistContact() {
  const bundledUrl = selectableSampleVrmUrl("ts-vrm-hero-v1-academy-male");
  if (!bundledUrl?.startsWith("/vrm/")) throw new Error("주먹 보정을 확인할 기본 캐릭터가 필요해요.");
  const loader = new GLTFLoader();
  loader.register(() => ({ name: "hand-card-contact", loadTexture: async () => new Texture() }));
  loader.register(parser => new VRMLoaderPlugin(parser));
  const bytes = Uint8Array.from(readFileSync(`apps/web/public${bundledUrl}`));
  const gltf = await loader.parseAsync(bytes.buffer, "");
  VRMUtils.combineSkeletons(gltf.scene);
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error("주먹 보정용 모델을 읽지 못했어요.");
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  prepareStudioVrmWristSurface(vrm.scene, { bundledUrl });
  return vrm;
}

async function fixture(stored?: CharacterDocumentV3Repository, vrm: VRM = createAuthoringPoseVrm()) {
  const finger = vrm.humanoid.getNormalizedBoneNode("leftIndexProximal");
  if (!finger) throw new Error("손가락 관절 누락");
  finger.rotation.z = 0.45;
  const recipe = createEmptyCharacterRecipe();
  const initial = { ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:preset-input", model: { assetId: "sample", assetVersion: "1", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-09-27T00:00:00.000Z",
  })), pose: captureCharacterPoseRuntimeV3({ source: vrm, poseId: "before", generationId: 0, includeFingers: true }) };
  const rows = new Map<string, string>();
  const repository = stored ?? new CharacterDocumentV3Repository({ storeFactory: async () => ({
    get: async key => rows.get(key) ?? null,
    set: async (key, value) => { rows.set(key, value); },
    delete: async key => { rows.delete(key); },
  }) });
  const lockedPoseBones: string[] = [];
  const host = vrmPoserHostFixture({ activeModelId: "sample", status: "ready", vrm, lockedPoseBones, handlePoseSelect: vi.fn(), handleMirrorPose: vi.fn(),
    setCustomBones: vi.fn(), setFingerEdits: vi.fn(), setCustomYOffset: vi.fn(), setPoseTranslations: vi.fn(), setActivePoseId: vi.fn() });
  const hook = renderHook(() => {
    const authoring = useCharacterAuthoringAuthority(initial, "preset-input", { repository, autosave: false, synchronizeProjection: false });
    const runtime = useCharacterShaperBinding(host);
    return { authoring, runtime, binding: useCharacterDocumentBinding(runtime, authoring, host) };
  });
  await waitFor(() => expect(hook.result.current.authoring.hydrated).toBe(true));
  return { current: () => hook.result.current, host, initial, repository, lockedPoseBones, rerender: hook.rerender, unmount: hook.unmount };
}

describe("작업실 프리셋 반전과 시선 이력", () => {
  it("보정된 주먹에서 새끼를 잠근 뒤 같은 카드를 골라도 엄지·검지와 다시 실행을 보존한다", async ({ onTestFinished }) => {
    const vrm = await characterWithFistContact();
    onTestFinished(() => VRMUtils.deepDispose(vrm.scene));
    const { current, initial, lockedPoseBones, rerender } = await fixture(undefined, vrm);
    const fist = entry("hand-pose:fist");
    act(() => current().binding.setHandSide("left"));
    act(() => { expect(current().binding.commit(fist).ok).toBe(true); });
    const before = current().authoring.snapshot;
    // 실제 모델의 손목을 준비하지 않으면 보정 전 각도와 같아져 회귀를 잡을 수 없다.
    const raw = planCharacterPoseAuthoringInput({
      source: vrm, previous: initial.pose, kind: "manual", bones: {}, fingers: createStudioVrmHandPose("left", "fist"),
    });
    expect(before.document.pose.bones.leftThumbMetacarpal).not.toEqual(raw.bones.leftThumbMetacarpal);
    lockedPoseBones.push("leftLittleProximal", "leftLittleIntermediate", "leftLittleDistal");
    rerender();
    act(() => current().binding.setHandSide("both"));
    const rightOnly = [{ kind: "hand-pose", side: "right", poseType: "fist" }];
    act(() => { expect(current().binding.preview?.(fist).plan.steps).toEqual(rightOnly); });
    act(() => { expect(current().binding.commitPreview?.(fist).plan.steps).toEqual(rightOnly); });
    const after = current().authoring.snapshot;
    expect(after.historyLength).toBe(before.historyLength + 1);
    expect(current().binding.recipe.handPoses).toEqual({ left: fist.id, right: fist.id });
    for (const [name, rotation] of Object.entries(characterPoseFingerBones(before.document.pose))) {
      if (name.startsWith("left")) expect(after.document.pose.bones[name], name).toEqual(rotation);
    }
    expect(after.document.pose.bones.rightIndexProximal).not.toEqual(before.document.pose.bones.rightIndexProximal);
    act(() => current().binding.undo());
    act(() => current().binding.setHandSide("left"));
    const undone = current().authoring.snapshot;
    act(() => { expect(current().binding.preview?.(fist).plan.steps).toEqual([]); });
    expect(current().authoring.snapshot.previewDocument).toBeNull();
    act(() => { expect(current().binding.commit(fist).plan.steps).toEqual([]); });
    expect(current().authoring.snapshot.document).toBe(undone.document);
    expect(current().authoring.snapshot.historyLength).toBe(undone.historyLength);
    expect(current().binding.history.canRedo).toBe(true);
    act(() => current().binding.redo());
    expect(current().authoring.snapshot.document.pose).toEqual(after.document.pose);
  }, 30_000);

  it("가리키기에서 달라질 검지를 잠그면 따봉을 골라도 원래 카드를 지우지 않고 반대 손만 바꾼다", async () => {
    const { current, lockedPoseBones, rerender } = await fixture();
    const point = entry("hand-pose:point"), thumbsUp = entry("hand-pose:thumbsUp");
    act(() => current().binding.setHandSide("both"));
    act(() => { expect(current().binding.commit(point).ok).toBe(true); });
    const before = current().authoring.snapshot;
    // 이 모델은 엄지가 없고 왼손의 중지는 두 카드의 굽힘이 같다.
    lockedPoseBones.push("leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal");
    rerender();
    act(() => {
      const result = current().binding.commit(thumbsUp);
      expect(result.ok).toBe(true);
      expect(result.plan.steps).toEqual([{ kind: "hand-pose", side: "right", poseType: "thumbsUp" }]);
    });
    const after = current().authoring.snapshot;
    expect(after.historyLength).toBe(before.historyLength + 1);
    expect(current().binding.recipe.handPoses).toEqual({ left: point.id, right: thumbsUp.id });
    expect(after.document.pose.bones.leftMiddleIntermediate).toEqual(before.document.pose.bones.leftMiddleIntermediate);
    act(() => current().binding.undo());
    act(() => current().binding.setHandSide("left"));
    const undone = current().authoring.snapshot;
    act(() => { expect(current().binding.commit(thumbsUp).plan.steps).toEqual([]); });
    expect(current().authoring.snapshot.document).toBe(undone.document);
    expect(current().authoring.snapshot.historyLength).toBe(undone.historyLength);
    expect(current().binding.history.canRedo).toBe(true);
    act(() => current().binding.redo());
    expect(current().authoring.snapshot.document.recipe.handPose).toEqual(after.document.recipe.handPose);
  });

  it("현재 모델의 마디가 새 카드와 모두 일치하면 굽힘이 같아도 새 카드 선택을 기록한다", async () => {
    const { current, lockedPoseBones, rerender } = await fixture();
    // 오른손에 있는 검지만 놓고 보면 따봉과 샤카의 모든 마디가 일치한다.
    act(() => current().binding.setHandSide("right"));
    act(() => { expect(current().binding.commit(entry("hand-pose:thumbsUp")).ok).toBe(true); });
    const before = current().authoring.snapshot;
    lockedPoseBones.push("rightIndexIntermediate");
    rerender();
    act(() => { expect(current().binding.commit(entry("hand-pose:callMe")).ok).toBe(true); });
    const after = current().authoring.snapshot;
    expect(after.historyLength).toBe(before.historyLength + 1);
    expect(after.document.pose.bones).toEqual(before.document.pose.bones);
    expect(after.document.recipe.handPose.right?.entryId).toBe("hand-pose:callMe");
    act(() => current().binding.undo());
    expect(current().authoring.snapshot.document.recipe.handPose).toEqual(before.document.recipe.handPose);
  });

  it("양손 미리보기 도중 한 손의 모든 마디를 잠그면 그 손의 카드와 회전을 함께 유지한다", async () => {
    const { current, lockedPoseBones, rerender } = await fixture();
    const peace = entry("hand-pose:peace");
    act(() => current().binding.setHandSide("both"));
    act(() => { expect(current().binding.commit(entry("hand-pose:relaxed")).ok).toBe(true); });
    const before = current().authoring.snapshot;
    act(() => { expect(current().binding.preview?.(peace).ok).toBe(true); });
    expect(current().authoring.snapshot.previewDocument?.recipe.handPose.right?.entryId).toBe(peace.id);
    // 테스트 모델의 오른손에는 검지 세 마디만 있다.
    lockedPoseBones.push("rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal");
    rerender();
    act(() => {
      const result = current().binding.commitPreview?.(peace);
      expect(result?.ok).toBe(true);
      expect(result?.plan.steps).toEqual([{ kind: "hand-pose", side: "left", poseType: "peace" }]);
    });
    expect(current().binding.handSide).toBe("both");
    const { document, historyLength } = current().authoring.snapshot;
    expect(historyLength).toBe(before.historyLength + 1);
    expect(document.recipe.handPose.left?.entryId).toBe(peace.id);
    expect(document.recipe.handPose.right).toEqual(before.document.recipe.handPose.right);
    for (const name of lockedPoseBones) expect(document.pose.bones[name]).toEqual(before.document.pose.bones[name]);
    expect(document.pose.bones.leftIndexProximal).not.toEqual(before.document.pose.bones.leftIndexProximal);
    act(() => current().binding.setHandSide("right"));
    act(() => {
      const result = current().binding.commit(peace);
      expect(result.ok).toBe(false);
      expect(result.reason).toContain("모든 마디가 잠겨");
    });
    expect(current().authoring.snapshot.historyLength).toBe(historyLength);
    expect(current().authoring.snapshot.document).toEqual(document);
  });

  it("저장한 양손 조합의 첫 손이 전부 잠겨도 다음 손의 카드를 한 단계로 적용한다", async () => {
    const { current, lockedPoseBones, rerender } = await fixture();
    const peace = entry("hand-pose:peace");
    act(() => current().binding.setHandSide("both"));
    act(() => { expect(current().binding.commit(peace).ok).toBe(true); });
    const preset = createCharacterPartPreset({
      presetId: "both-hands", name: "양손 브이", kind: "slot", slot: "hand-pose", scope: "personal",
      document: characterDocumentCompatibilityView(current().authoring.snapshot.document),
    });
    act(() => { expect(current().binding.commit(entry("hand-pose:relaxed")).ok).toBe(true); });
    const before = current().authoring.snapshot;
    lockedPoseBones.push("leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal",
      "leftMiddleProximal", "leftMiddleIntermediate", "leftMiddleDistal");
    rerender();
    act(() => { expect(current().binding.commitPreset(preset, characterDocumentCompatibilityView(before.document)).ok).toBe(true); });
    const { document, historyLength } = current().authoring.snapshot;
    expect(historyLength).toBe(before.historyLength + 1);
    expect(document.recipe.handPose.left).toEqual(before.document.recipe.handPose.left);
    for (const name of lockedPoseBones) expect(document.pose.bones[name]).toEqual(before.document.pose.bones[name]);
    expect(document.recipe.handPose.right?.entryId).toBe(peace.id);
    expect(document.pose.bones.rightIndexProximal).not.toEqual(before.document.pose.bones.rightIndexProximal);
    lockedPoseBones.push("rightIndexProximal", "rightIndexIntermediate", "rightIndexDistal");
    rerender();
    act(() => {
      const result = current().binding.commitPreset(preset, characterDocumentCompatibilityView(document));
      expect(result.ok).toBe(false);
      expect(result.reason).toContain("모든 마디가 잠겨");
    });
    expect(current().authoring.snapshot.document).toBe(document);
    expect(current().authoring.snapshot.historyLength).toBe(historyLength);
  });

  it("양손 중 이미 같은 카드를 고른 쪽은 적용 안내에서 제외하고 선택 범위는 그대로 둔다", async () => {
    const { current } = await fixture();
    const peace = entry("hand-pose:peace");
    act(() => current().binding.setHandSide("left"));
    act(() => { expect(current().binding.commit(peace).ok).toBe(true); });
    act(() => current().binding.setHandSide("both"));
    act(() => {
      const result = current().binding.commit(peace);
      expect(result.ok).toBe(true);
      expect(result.plan.steps).toEqual([{ kind: "hand-pose", side: "right", poseType: "peace" }]);
    });
    expect(current().binding.handSide).toBe("both");
    expect(current().binding.recipe.handPoses).toEqual({ left: peace.id, right: peace.id });
  });

  it("검지 한 마디를 잠그면 다른 마디만 바뀌고 전신 반전 후에도 수동 손과 카드가 원래 쪽에 남는다", async () => {
    const { current, lockedPoseBones, rerender } = await fixture();
    act(() => current().binding.setHandSide("both"));
    act(() => { expect(current().binding.commit(entry("hand-pose:relaxed")).ok).toBe(true); });
    const before = current().authoring.snapshot.document;
    lockedPoseBones.push("leftIndexIntermediate");
    rerender();
    act(() => { expect(current().binding.commit(entry("hand-pose:peace")).ok).toBe(true); });
    const changed = current().authoring.snapshot.document;
    expect(changed.pose.bones.leftIndexIntermediate).toEqual(before.pose.bones.leftIndexIntermediate);
    expect(changed.pose.bones.leftIndexProximal).not.toEqual(before.pose.bones.leftIndexProximal);
    expect(changed.recipe.handPose.left).toBeUndefined();
    expect(changed.recipe.handPose.right?.entryId).toBe("hand-pose:peace");
    act(() => current().binding.mirrorGradePose?.());
    const mirrored = current().authoring.snapshot.document;
    expect(mirrored.pose.generationId).toBe(changed.pose.generationId + 1);
    expect(mirrored.recipe.handPose).toEqual(changed.recipe.handPose);
    expect(mirrored.pose.bones.leftIndexIntermediate).toEqual(changed.pose.bones.leftIndexIntermediate);
    expect(mirrored.pose.bones.rightIndexIntermediate).toEqual(changed.pose.bones.rightIndexIntermediate);
  });

  it("검지를 남긴 수동 왼손과 오른손 카드 변경을 함께 취소·재실행하고 잠금 없이 다시 연다", async () => {
    const { current, lockedPoseBones, rerender, repository, unmount } = await fixture();
    const peace = entry("hand-pose:peace"), relaxed = entry("hand-pose:relaxed");
    act(() => current().binding.setHandSide("both"));
    act(() => { expect(current().binding.commit(peace).ok).toBe(true); });
    lockedPoseBones.push("leftIndexProximal", "leftIndexIntermediate", "leftIndexDistal");
    rerender();
    const selected = current().authoring.snapshot;
    act(() => { expect(current().binding.commit(peace).ok).toBe(true); });
    const before = current().authoring.snapshot;
    expect(before.historyLength).toBe(selected.historyLength);
    expect(before.document).toBe(selected.document);
    expect(before.document.recipe.handPose.left?.entryId).toBe(peace.id);
    act(() => { expect(current().binding.commit(relaxed).ok).toBe(true); });
    const { document, historyLength } = current().authoring.snapshot;
    expect(historyLength).toBe(before.historyLength + 1);
    expect(document.recipe.handPose.left).toBeUndefined();
    expect(document.recipe.handPose.right?.entryId).toBe(relaxed.id);
    for (const name of lockedPoseBones) expect(document.pose.bones[name]).toEqual(before.document.pose.bones[name]);
    for (const name of ["leftMiddleProximal", "rightIndexProximal"]) {
      expect(document.pose.bones[name]).not.toEqual(before.document.pose.bones[name]);
    }
    act(() => current().binding.undo());
    expect(current().authoring.snapshot.document.recipe.handPose).toEqual(before.document.recipe.handPose);
    expect(current().authoring.snapshot.document.pose).toEqual(before.document.pose);
    const undone = current().authoring.snapshot;
    act(() => { expect(current().binding.preview?.(peace).plan.steps).toEqual([]); });
    expect(current().authoring.snapshot.previewDocument).toBeNull();
    act(() => { expect(current().binding.commit(peace).plan.steps).toEqual([]); });
    expect(current().authoring.snapshot.document).toBe(undone.document);
    expect(current().authoring.snapshot.historyLength).toBe(undone.historyLength);
    expect(current().binding.history.canRedo).toBe(true);
    act(() => current().binding.redo());
    expect(current().authoring.snapshot.document.recipe.handPose).toEqual(document.recipe.handPose);
    expect(current().authoring.snapshot.document.pose).toEqual(document.pose);
    await act(async () => { expect(await current().authoring.saveNow()).toBe(true); });
    unmount();
    const reopened = await fixture(repository);
    expect(reopened.lockedPoseBones).toEqual([]);
    expect(reopened.current().authoring.snapshot.document.pose).toEqual(document.pose);
    expect(reopened.current().binding.recipe.handPoses).toEqual({ right: relaxed.id });
  });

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
