// @vitest-environment jsdom
import { VRMUtils } from "@pixiv/three-vrm";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef, useImperativeHandle, useState } from "react";
import { Quaternion } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterPoseIntensityControl } from "../sculpt-workspace/CharacterPoseIntensityControl";
import { CharacterPoseHandOptions } from "../sculpt-workspace/CharacterPoseHandOptions";
import { findCharacterSlotEntry } from "../sculpt-workspace/character-sculpt-catalog";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { useCharacterShaperBinding } from "../sculpt-workspace/useCharacterSculptBinding";
import { loadBundledCharacter, lowestShownHeight } from "../../vrm/studio-vrm-bundled-character.test-fixture";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { findPoseById } from "../../vrm/studio-vrm-poser-helpers";
import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { CharacterDocumentV3Repository } from "../document/character-document-repository";
import { captureCharacterPoseRuntimeV3, characterPoseFingerBones } from "../pose-document/character-pose-runtime-adapter";
import { useCharacterPoseRuntime } from "../pose-document/use-character-pose-runtime";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { createCharacterPoseIntensitySession } from "../runtime/character-pose-intensity";
import { resolveCharacterPosePresetDocument } from "../runtime/character-pose-preset-document";
import { useCharacterAuthoringAuthority } from "./use-character-authoring-authority";
import { useCharacterDocumentBinding } from "./use-character-document-binding";

afterEach(cleanup);

function poseSlider() {
  return screen.getByRole("slider", { name: "포즈 강도" });
}

async function fixture(
  poseId = "wave", pinLeft = true, vrm = createAuthoringPoseVrm("1"), includeFingers = true,
  extraLocks: readonly string[] = [],
) {
  const finger = vrm.humanoid.getNormalizedBoneNode("leftIndexProximal");
  if (!finger) throw new Error("손가락이 있는 테스트 모델이 필요해요.");
  finger.rotation.z = 0.52;
  const captured = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "test", generationId: 0, includeFingers });
  const pose = resolveCharacterPosePresetDocument(vrm, poseId, captured);
  const recipe = createEmptyCharacterRecipe();
  const initial = {
    ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
      documentId: "character:strength", model: { assetId: "hero", assetVersion: "1", contentSha256: null, mode: "compatible" },
      compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
      recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-12-12T00:00:00.000Z",
    })),
    pose: { ...pose, fixedControllers: pinLeft ? [{ id: "pinned", bone: "leftHand", lockRotation: true, lockPosition: true }] : [] },
  };
  const repository = new CharacterDocumentV3Repository({ storeFactory: async () => ({
    get: async () => null, set: async () => {}, delete: async () => {},
  }) });
  const lockedPoseBones = ["head", ...extraLocks];
  function useEditing() {
    const [customBones, setCustomBones] = useState<PoseBoneMap>({});
    const [customYOffset, setCustomYOffset] = useState(0);
    const [bodyRotation, setBodyRotation] = useState(0);
    const [activePoseId, setActivePoseId] = useState(poseId);
    const [poseTranslations, setPoseTranslations] = useState(EMPTY_STUDIO_VRM_POSE_TRANSLATIONS);
    const h = vrmPoserHostFixture({
      vrm, status: "ready", activeModelId: "hero", activePoseId, setActivePoseId, customBones, setCustomBones,
      bodyRotation, setBodyRotation, customYOffset, setCustomYOffset, poseTranslations, setPoseTranslations, lockedPoseBones,
    });
    const authoring = useCharacterAuthoringAuthority(initial, "pose-strength", { repository, autosave: false, synchronizeProjection: false });
    const runtime = useCharacterShaperBinding(h, { runtimeOnly: true });
    const binding = useCharacterDocumentBinding(runtime, authoring, h);
    const projection = useCharacterPoseRuntime({ h, authoring, selectedRegions: [] });
    return { h, authoring, projection, binding: { ...binding, previewEntryId: authoring.snapshot.previewCommandId } };
  }
  const controller = createRef<ReturnType<typeof useEditing>>();
  function Controls() {
    const latest = useEditing();
    useImperativeHandle(controller, () => latest);
    return <>
      <CharacterPoseIntensityControl h={latest.h} binding={latest.binding}
        locked={latest.projection.pending || Boolean(latest.binding.busyReason)} />
      <CharacterPoseHandOptions binding={latest.binding} />
    </>;
  }
  render(<Controls />);
  const get = () => {
    if (!controller.current) throw new Error("포즈 편집기가 열리지 않았습니다.");
    return controller.current;
  };
  const ready = () => waitFor(() => expect(get().projection.ready).toBe(true));
  await ready();
  return { get, ready, initial, vrm };
}

describe("원고 포즈 강도", () => {
  it("포즈 미리보기와 취소·다시 실행이 손 모양까지 묶고 전신 반전은 직접 고친 손도 맞바꾼다", async ({ onTestFinished }) => {
    const model = await loadBundledCharacter("sample.vrm");
    onTestFinished(() => VRMUtils.deepDispose(model.scene));
    const { get, ready } = await fixture("xp_thumbs_up", false, model, false);
    const current = () => get().authoring.snapshot.document;
    const pick = (id: string) => {
      const entry = findCharacterSlotEntry(id);
      if (!entry) throw new Error(`작업실 카드를 찾지 못했습니다. ${id}`);
      return entry;
    };
    const commit = async (id: string) => {
      act(() => { expect(get().binding.commit(pick(id)).ok).toBe(true); });
      await ready();
    };
    const before = current();
    expect(before.pose.presetHands).toEqual(["left", "right"]);
    const victory = pick("pose:xp_double_v");
    const { preview: start, cancelPreview } = get().binding;
    if (!start || !cancelPreview) throw new Error("포즈 미리보기 동작이 연결되지 않았습니다.");
    act(() => { expect(start(victory).ok).toBe(true); });
    await ready();
    const preview = get().authoring.snapshot.previewDocument?.pose;
    expect(preview?.bones.rightIndexIntermediate).toBeDefined();
    expect(preview?.bones.rightIndexIntermediate).not.toEqual(before.pose.bones.rightIndexIntermediate);
    act(() => cancelPreview());
    await ready();
    expect(current().pose).toEqual(before.pose);
    await commit(victory.id);
    expect(current().pose).toEqual(preview);
    act(() => get().binding.undo());
    await ready();
    expect(current().pose).toEqual(before.pose);
    act(() => get().binding.redo());
    await ready();
    expect(current().pose).toEqual(preview);
    act(() => get().binding.setHandSide("left"));
    await commit("hand-pose:fist");
    const fist = current().pose.bones.leftIndexIntermediate;
    expect(fist).not.toEqual(preview?.bones.leftIndexIntermediate);
    await commit("pose:xp_finger_heart");
    expect(current().pose.bones.leftIndexIntermediate).toEqual(fist);
    expect(current().pose.presetHands).toEqual(["right"]);
    expect(current().pose.bones.rightIndexIntermediate).not.toEqual(preview?.bones.rightIndexIntermediate);
    act(() => get().binding.poseEditor?.commit("mirror-all", "전신 반전"));
    await ready();
    const mirrored = current();
    expect(mirrored.pose.presetHands).toEqual(["left"]);
    expect(mirrored.recipe.handPose.right?.entryId).toBe("hand-pose:fist");
    const reopened = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(mirrored)));
    const next = resolveCharacterPosePresetDocument(model, "xp_double_v", reopened.pose);
    // JSON에서 -0은 0으로 저장되므로 저장 전후는 실제 회전각으로 비교한다.
    const fixed = new Quaternion(...mirrored.pose.bones.rightIndexIntermediate);
    expect(fixed.angleTo(new Quaternion(...reopened.pose.bones.rightIndexIntermediate))).toBeLessThan(1e-6);
    expect(next.bones.rightIndexIntermediate).toEqual(reopened.pose.bones.rightIndexIntermediate);
    const free = new Quaternion(...reopened.pose.bones.leftIndexIntermediate);
    expect(free.angleTo(new Quaternion(...next.bones.leftIndexIntermediate))).toBeGreaterThan(0.1);
  }, 30_000);

  it("유지를 끈 손만 다음 전신 카드에 맞추고 미리보기·반전·한 단계 실행 취소에 손과 자세를 함께 담는다", async () => {
    const { get, ready, initial, vrm } = await fixture("xp_double_v", false, createAuthoringPoseVrm(), false);
    const current = () => get().authoring.snapshot.document;
    const left = () => screen.getByRole("button", { name: "왼손 유지" });
    const fist = findCharacterSlotEntry("hand-pose:fist");
    const thumb = findCharacterSlotEntry("pose:xp_thumbs_up");
    const victory = findCharacterSlotEntry("pose:xp_double_v");
    if (!fist || !thumb || !victory) throw new Error("손·포즈 카드가 필요합니다.");
    expect(screen.queryByRole("group", { name: "포즈를 바꿀 때 유지할 손" })).toBeNull();
    act(() => { expect(get().binding.commit(fist).ok).toBe(true); });
    await ready();
    const manual = current();
    expect(manual.recipe.handPose.left?.entryId).toBe(fist.id);
    expect(manual.recipe.handPose.right?.entryId).toBe(fist.id);
    expect(left().getAttribute("aria-pressed")).toBe("true");
    act(() => { expect(get().binding.preview?.(thumb).ok).toBe(true); });
    await ready();
    expect(get().authoring.snapshot.previewDocument?.recipe.handPose).toEqual(manual.recipe.handPose);
    fireEvent.click(left());
    await ready();
    expect(get().authoring.snapshot.previewDocument).toBeNull();
    expect(current()).toBe(manual);
    expect(left().getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("button", { name: "오른손 유지" }).getAttribute("aria-pressed")).toBe("true");
    expect(get().binding.history.length).toBe(1);

    act(() => get().binding.poseEditor?.commit(60, "강도"));
    await ready();
    expect(current().recipe.handPose).toEqual(manual.recipe.handPose);
    expect(left().getAttribute("aria-pressed")).toBe("false");
    act(() => { expect(get().binding.commitEntries?.([victory], "조합").ok).toBe(true); });
    await ready();
    const before = current();
    const history = get().binding.history.length;
    expect(before.recipe.handPose).toEqual(manual.recipe.handPose);
    expect(characterPoseFingerBones(before.pose)).toEqual(characterPoseFingerBones(manual.pose));
    act(() => { expect(get().binding.preview?.(thumb).ok).toBe(true); });
    await ready();
    const candidate = get().authoring.snapshot.previewDocument;
    expect(candidate?.pose.presetHands).toEqual(["left"]);
    expect(candidate?.recipe.handPose).toEqual({ right: manual.recipe.handPose.right });
    expect(candidate?.pose.bones.rightIndexIntermediate).toEqual(before.pose.bones.rightIndexIntermediate);
    act(() => get().binding.cancelPreview?.());
    await ready();
    expect(current()).toBe(before);
    expect(get().binding.history.length).toBe(history);
    expect(left().getAttribute("aria-pressed")).toBe("false");
    act(() => { expect(get().binding.preview?.(thumb).ok).toBe(true); });
    await ready();
    act(() => { expect(get().binding.commitPreview?.(thumb, { mirrorPose: true }).ok).toBe(true); });
    await ready();
    const mirrored = current();
    const expected = resolveCharacterPosePresetDocument(vrm, "xp_thumbs_up", initial.pose, true);
    expect(mirrored.pose.bones.leftIndexIntermediate).toEqual(expected.bones.leftIndexIntermediate);
    expect(mirrored.pose.bones.leftIndexIntermediate).not.toEqual(candidate?.pose.bones.leftIndexIntermediate);
    expect(mirrored.pose.bones.rightIndexIntermediate).toEqual(before.pose.bones.rightIndexIntermediate);
    expect(mirrored.recipe.handPose).toEqual({ right: manual.recipe.handPose.right });
    expect(mirrored.pose.presetHands).toEqual(["left"]);
    expect(get().binding.history.length).toBe(history + 1);
    expect(screen.queryByRole("button", { name: "왼손 유지" })).toBeNull();
    act(() => get().binding.undo());
    await ready();
    expect(current().pose).toEqual(before.pose);
    expect(current().recipe.handPose).toEqual(before.recipe.handPose);
    expect(left().getAttribute("aria-pressed")).toBe("true");
    act(() => get().binding.redo());
    await ready();
    expect(current().pose).toEqual(mirrored.pose);
    expect(current().recipe.handPose).toEqual(mirrored.recipe.handPose);
    const reopened = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(current())));
    expect(reopened.pose.presetHands).toEqual(["left"]);
    expect(reopened.recipe.handPose).toEqual(mirrored.recipe.handPose);
  });

  it("한쪽 손목을 잠그면 전신 반전과 취소·다시 실행에서 두 손과 손 카드가 원래 쪽에 남는다", async ({ onTestFinished }) => {
    const model = await loadBundledCharacter("sample.vrm");
    onTestFinished(() => VRMUtils.deepDispose(model.scene));
    const { get, ready } = await fixture("xp_double_v", false, model, false, ["leftHand"]);
    const current = () => get().authoring.snapshot.document;
    const fist = findCharacterSlotEntry("hand-pose:fist");
    if (!fist) throw new Error("주먹 카드가 필요합니다.");
    act(() => get().binding.setHandSide("left"));
    act(() => { expect(get().binding.commit(fist).ok).toBe(true); });
    await ready();
    const before = current();
    expect(before.recipe.handPose).toEqual({ left: expect.objectContaining({ entryId: fist.id }) });
    expect(before.pose.presetHands).toEqual(["right"]);
    act(() => get().binding.poseEditor?.commit("mirror-all", "전신 반전"));
    await ready();
    const mirrored = current();
    expect(mirrored.pose.generationId).toBe(before.pose.generationId + 1);
    expect(mirrored.pose.bones.leftHand).toEqual(before.pose.bones.leftHand);
    expect(mirrored.pose.bones.rightHand).toEqual(before.pose.bones.rightHand);
    expect(characterPoseFingerBones(mirrored.pose)).toEqual(characterPoseFingerBones(before.pose));
    expect(mirrored.recipe.handPose).toEqual(before.recipe.handPose);
    expect(mirrored.pose.presetHands).toEqual(before.pose.presetHands);
    act(() => get().binding.undo());
    await ready();
    expect(current().pose).toEqual(before.pose);
    act(() => get().binding.redo());
    await ready();
    expect(current().pose).toEqual(mirrored.pose);
    expect(current().recipe.handPose).toEqual(before.recipe.handPose);
  });

  it("소품을 쥔 손과 컷에만 남은 손가락도 전신 반전으로 옮기지 않는다", async ({ onTestFinished }) => {
    const model = await loadBundledCharacter("sample.vrm");
    onTestFinished(() => VRMUtils.deepDispose(model.scene));
    const { vrm, initial } = await fixture("xp_finger_heart", false, model, false);
    const { presetHands, ...pose } = initial.pose;
    expect(presetHands).toContain("right");
    const bones = Object.fromEntries(Object.entries(pose.bones).filter(([key]) => !key.startsWith("rightIndex")));
    const base = { ...initial, pose: { ...pose, bones } };
    const adjust = createCharacterPoseIntensitySession(vrm)(base.pose, []).adjust;
    const free = adjust(base, "mirror-all");
    if (!("document" in free)) throw new Error("전신 반전을 적용하지 못했습니다.");
    expect(characterPoseFingerBones(free.document.pose)).not.toEqual(characterPoseFingerBones(base.pose));
    for (const context of [
      { heldHands: ["left"] },
      { cutFingers: { rightIndexIntermediate: [0, 0, 0.5] } },
    ] satisfies Parameters<typeof adjust>[2][]) {
      const edit = adjust(base, "mirror-all", context);
      if (!("document" in edit)) throw new Error("전신 반전을 적용하지 못했습니다.");
      expect(characterPoseFingerBones(edit.document.pose)).toEqual(characterPoseFingerBones(base.pose));
      expect(edit.document.pose.bones.leftHand).toEqual(base.pose.bones.leftHand);
      expect(edit.document.pose.bones.rightHand).toEqual(base.pose.bones.rightHand);
    }
  });

  it("같은 ID의 원고를 다시 열면 비교·되돌리기는 복원한 손과 외형을 쓰고 늦은 미리보기를 무시한다", async () => {
    const { get, ready } = await fixture("xp_double_v", false, createAuthoringPoseVrm(), false);
    const fist = findCharacterSlotEntry("hand-pose:fist");
    const greet = findCharacterSlotEntry("pose:xp_wave_greeting");
    if (!fist || !greet) throw new Error("주먹과 손인사 카드가 필요해요.");
    const delayed = get().binding;
    act(() => { expect(get().binding.commit(fist).ok).toBe(true); });
    await ready();
    const before = get().authoring.snapshot.document;
    const saved = { ...before, look: { ...before.look, colors: { ...before.look.colors, iris: "#226644" } } };
    act(() => get().authoring.authority.replaceDocument(saved));
    await ready();
    expect(get().binding.baselineRecipe.handPoses).toEqual({ left: fist.id, right: fist.id });
    expect(get().binding.history.length).toBe(0);
    act(() => { expect(delayed.preview?.(greet).ok).toBe(false); });
    expect(get().authoring.snapshot.previewDocument).toBeNull();
    act(() => { expect(get().binding.preview?.(greet).ok).toBe(true); });
    act(() => {
      delayed.cancelPreview?.();
      expect(delayed.commitPreview?.(greet).ok).toBe(false);
    });
    expect(get().authoring.snapshot.previewDocument?.pose.poseId).toBe("xp_wave_greeting");
    act(() => { get().binding.cancelPreview?.(); });
    await ready();
    act(() => { expect(get().binding.commit(greet).ok).toBe(true); });
    await ready();
    expect(get().authoring.snapshot.document.pose.poseId).toBe("xp_wave_greeting");
    act(() => { get().binding.setCompareActive(true); });
    const comparison = get().authoring.snapshot.previewDocument;
    expect(comparison?.pose).toEqual(saved.pose);
    expect(comparison?.look.colors.iris).toBe("#226644");
    expect(comparison?.recipe.handPose).toEqual(saved.recipe.handPose);
    act(() => { get().binding.setCompareActive(false); });
    await ready();
    act(() => { get().binding.resetToBaseline(); });
    await ready();
    const restored = get().authoring.snapshot.document;
    expect(restored.pose).toEqual(saved.pose);
    expect(restored.look.colors.iris).toBe("#226644");
    expect(restored.recipe.handPose).toEqual(saved.recipe.handPose);
    act(() => { get().binding.undo(); });
    await ready();
    expect(get().authoring.snapshot.document.pose.poseId).toBe("xp_wave_greeting");
  });

  it("카드 없이 직접 고친 손도 표시하고 잠금과 같은 문서의 새 세션을 구분한다", async () => {
    const { get, ready } = await fixture();
    const before = get().authoring.snapshot.document;
    const right = () => screen.getByRole("button", { name: "오른손 유지" });
    expect(screen.getByRole("button", { name: "왼손 유지" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(right());
    expect(right().getAttribute("aria-pressed")).toBe("false");
    act(() => get().authoring.authority.replaceDocument(before));
    await ready();
    expect(right().getAttribute("aria-pressed")).toBe("true");
    expect(get().binding.history.length).toBe(0);
  });

  it("방향을 쓴 손인사를 여러 번 조절해도 원래 자세에서 보간하고 손과 잠금을 유지한다", async () => {
    const { get, ready, initial, vrm } = await fixture();
    const original = get().authoring.snapshot.document.pose;
    const start = get().h.customBones;
    expect(get().binding.poseEditor?.canTurn).toBe(false);
    act(() => get().binding.poseEditor?.commit({ degrees: 40 }, "몸 방향"));
    expect(get().binding.history.length).toBe(0);
    fireEvent.change(poseSlider(), { target: { value: "81" } });
    await waitFor(() => expect(get().authoring.snapshot.previewDocument).not.toBeNull());
    expect(get().binding.history.length).toBe(0);
    fireEvent.change(poseSlider(), { target: { value: "55" } });
    fireEvent.pointerUp(poseSlider());
    await ready();
    const half = get().authoring.snapshot.document;
    expect(get().binding.history.length).toBe(1);
    expect(get().binding.poseEditor?.percent).toBe(55);
    expect(get().h.customBones.rightUpperArm).not.toEqual(start.rightUpperArm);
    expect(half.pose.bones.rightUpperArm).not.toEqual(original.bones.rightUpperArm);
    for (const bone of ["head", "leftUpperArm", "leftLowerArm", "leftHand", "rightHand"]) {
      expect(half.pose.bones[bone]).toEqual(initial.pose.bones[bone]);
    }
    expect(characterPoseFingerBones(half.pose)).toEqual(characterPoseFingerBones(original));
    expect(parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(half))).pose).toEqual(half.pose);
    act(() => get().binding.poseEditor?.commit(30, "강도 조절"));
    await ready();
    const neutral = resolveCharacterPosePresetDocument(vrm, "default", { ...original, fixedControllers: [] });
    const expected = new Quaternion(...neutral.bones.rightUpperArm).slerp(new Quaternion(...original.bones.rightUpperArm), 0.3);
    const actual = new Quaternion(...get().authoring.snapshot.document.pose.bones.rightUpperArm);
    expect(expected.angleTo(actual)).toBeLessThan(1e-6);
    act(() => get().binding.undo());
    await ready();
    expect(get().binding.poseEditor?.percent).toBe(55);
    expect(get().authoring.snapshot.document.pose).toEqual(half.pose);
    act(() => get().binding.redo());
    await ready();
    expect(get().binding.poseEditor?.percent).toBe(30);
    fireEvent.keyDown(poseSlider(), { key: "End" });
    fireEvent.keyUp(poseSlider(), { key: "End" });
    await ready();
    expect(get().authoring.snapshot.document.pose).toEqual(original);
    expect(get().h.customBones).toEqual(start);
    expect(get().h.activePoseId).toBe("wave");
    expect(get().binding.poseEditor?.percent).toBe(100);
  });

  it("취소하거나 다른 자세를 고르면 이전 드래그의 마지막 입력을 재사용하지 않는다", async () => {
    const { get, ready } = await fixture();
    const start = get().authoring.snapshot.document;
    fireEvent.change(poseSlider(), { target: { value: "0" } });
    await waitFor(() => expect(get().authoring.snapshot.previewDocument).not.toBeNull());
    fireEvent.keyDown(poseSlider(), { key: "Escape" });
    fireEvent.pointerUp(poseSlider());
    await ready();
    expect(get().authoring.snapshot.document).toBe(start);
    expect(get().binding.history.length).toBe(0);
    act(() => get().binding.poseEditor?.commit(64, "강도 조절"));
    await ready();
    act(() => get().binding.poseEditor?.commit("a-pose", "A-포즈"));
    await ready();
    const arms = get().authoring.snapshot.document.pose;
    expect(get().binding.poseEditor?.percent).toBe(100);
    expect(arms.bones.rightUpperArm).not.toEqual(start.pose.bones.rightUpperArm);
    act(() => get().binding.poseEditor?.commit(25, "강도 조절"));
    await ready();
    act(() => get().binding.poseEditor?.commit(100, "강도 조절"));
    await ready();
    expect(get().authoring.snapshot.document.pose).toEqual(arms);
  });

  it.each(["1", "0"] as const)("VRM %s.x 캐릭터는 A-포즈에서 두 팔을 내린다", async (version) => {
    const { get, ready, vrm } = await fixture("wave", false, createAuthoringPoseVrm(version));
    act(() => get().binding.poseEditor?.commit("a-pose", "A-포즈"));
    await ready();
    const { bones } = get().authoring.snapshot.document.pose;
    for (const side of ["left", "right"] as const) {
      const arm = vrm.humanoid.getNormalizedBoneNode(`${side}LowerArm`)!.position.clone().applyQuaternion(new Quaternion(...bones[`${side}UpperArm`]));
      expect(arm.normalize().y).toBeCloseTo(-Math.sin(0.63));
    }
  });

  it("쪼그린 자세의 강도를 바꿔도 바닥에 붙어 있고 새 몸 방향은 그대로다. 반전 뒤에는 새 포즈를 기준으로 삼는다", async () => {
    const { get, ready, initial, vrm } = await fixture("crouch", false, await loadBundledCharacter("sample.vrm"));
    const crouching = get().h.customYOffset;
    act(() => get().binding.poseEditor?.commit(50, "강도 조절"));
    await ready();
    expect(get().h.customYOffset).toBeGreaterThan(crouching + 0.1);
    expect(lowestShownHeight(vrm)).toBeCloseTo(0, 3);
    act(() => get().binding.poseEditor?.commit({ degrees: 45 }, "몸 방향"));
    await ready();
    expect(get().h.bodyRotation).toBeCloseTo(Math.PI / 4);
    expect(get().binding.poseEditor?.percent).toBe(50);
    act(() => get().binding.poseEditor?.commit(100, "원래 자세"));
    await ready();
    expect(get().h.customYOffset).toBeCloseTo(crouching);
    expect(get().h.bodyRotation).toBeCloseTo(Math.PI / 4);
    expect(get().authoring.snapshot.document.pose.bones).toEqual(initial.pose.bones);
    act(() => get().binding.poseEditor?.commit(70, "강도 조절"));
    await ready();
    const beforeMirror = get().authoring.snapshot.document.pose;
    act(() => get().binding.mirrorGradePoseArms?.());
    await ready();
    expect(get().binding.poseEditor?.percent).toBe(100);
    const mirrored = get().authoring.snapshot.document.pose;
    expect(mirrored.bones.leftUpperLeg).toEqual(beforeMirror.bones.leftUpperLeg);
    expect(characterPoseFingerBones(mirrored)).toEqual(characterPoseFingerBones(beforeMirror));
    const [x, y, z, w] = beforeMirror.bones.leftUpperArm;
    expect(mirrored.bones.rightUpperArm).toEqual([x, -y, -z, w]);
    act(() => get().binding.undo());
    await ready();
    expect(get().binding.poseEditor?.percent).toBe(70);
    expect(get().authoring.snapshot.document.pose).toEqual(beforeMirror);
  });

  it("독립 포저의 방향 목표와 손가락·잠금도 원본으로 되돌리고 모델을 바꾸면 기준을 다시 정한다", () => {
    const base: PoseBoneMap = {
      ...findPoseById("default")?.bones, leftLowerArm: { direction: [0.25, -0.72, 0.52] },
      leftIndexProximal: { rotation: [0, 0, 0.7] },
    };
    const next: PoseBoneMap = { ...findPoseById("wave")?.bones };
    const changed = vi.fn();
    function Controls({ model }: { model: string }) {
      const [customBones, set] = useState(base);
      const h = vrmPoserHostFixture({ status: "ready", activeModelId: model, activePoseId: model, lockedPoseBones: ["leftUpperLeg"], customBones,
        setCustomBones: (bones: PoseBoneMap) => { changed(bones); set(bones); } });
      const binding = useCharacterShaperBinding(h);
      return <><button type="button" onClick={() => set(next)}>다른 자세</button>
        <CharacterPoseIntensityControl h={h} binding={binding} locked={false} /></>;
    }
    const { rerender } = render(<Controls model="A" />);
    const change = (percent: number) => {
      fireEvent.change(poseSlider(), { target: { value: String(percent) } });
      fireEvent.pointerUp(poseSlider());
    };
    change(99);
    const partial: PoseBoneMap = changed.mock.lastCall?.[0];
    expect(Object.keys(partial)).toHaveLength(Object.keys(base).length);
    expect(partial.leftUpperArm?.direction).toHaveProperty("sideX");
    expect(Array.isArray(partial.leftLowerArm?.direction)).toBe(true);
    expect(partial.leftIndexProximal).toBe(base.leftIndexProximal);
    expect(partial.leftUpperLeg).toBe(base.leftUpperLeg);
    change(100);
    expect(changed).toHaveBeenLastCalledWith(base);
    change(35);
    fireEvent.click(screen.getByText("다른 자세"));
    expect(poseSlider().getAttribute("aria-valuetext")).toBe("100%");
    change(22);
    change(100);
    expect(changed).toHaveBeenLastCalledWith(next);
    change(44);
    rerender(<Controls model="B" />);
    expect(poseSlider().getAttribute("aria-valuetext")).toBe("100%");
  });
});
