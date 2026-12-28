// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { StudioStageHandControls } from "./StudioStageHandControls";
import { readStageHeldProps } from "./studio-stage-grip-occupancy";
import { planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { finishStageCharacterGesture, previewStageCharacterGesture, type StageCharacterGestureHost } from "./studio-bg3d-character-gesture";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dDebouncedHistory, commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import type { StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dPoseLayer } from "./studio-bg3d-scene-document-types";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { STUDIO_STAGE_VRM_WEBTOON_CAST } from "./studio-stage-actor-catalog";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { readStageHand, stageHandRig, STAGE_OPEN_HAND } from "./studio-stage-hand-values";
import { STAGE_FLAT_HAND, STAGE_INDEX_POINT, STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import type { StageJointDescriptorLike } from "./studio-stage-pose-presets";
import {
  STUDIO_STAGE_HAND_POSE_PRESETS,
  buildStageHandFingerJointOverrides,
  type StageHandFingerPoseSpec,
} from "./studio-stage-proportion-ik-rig";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

afterEach(cleanup);

const joints = ["Left", "Right"].flatMap(side =>
  ["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap(digit =>
    [1, 2, 3].map(part => `mixamorig:${side}Hand${digit}${part}`),
  ),
).map((name, index) => ({ key: `skin-0:joint-${index}`, name }));
const wrist = { jointKey: "skin-0:joint-32", rotationOffset: [0.6, 0, 0, 0.8] } as const;
const initial: StudioBg3dPoseLayer = { enabled: true, weight: 0.7, joints: [wrist] };

function pose(spec: StageHandFingerPoseSpec) {
  return buildStageHandFingerJointOverrides(joints, spec).map(({ jointKey, rotation }) =>
    ({ jointKey, rotationOffset: rotation }));
}

function mount(start = initial, descriptors: readonly StageJointDescriptorLike[] = joints,
  heldHands?: readonly ("left" | "right")[], contentHash?: string, modelId = "webtoon-seoyun") {
  let layer = start;
  const commands: boolean[] = [];
  const onNotice = vi.fn();
  const finish = vi.fn();
  const draw = (id: string, busy: boolean, selectedModel = modelId) => {
    const actor: BgCustomModelInstance = {
      id, modelId: selectedModel, name: "서윤", pose: layer,
      position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
    };
    const h: StudioUnifiedStageHostLike = {
      selectedIds: new Set([id]), selectedCustomModel: actor, customModels: [actor, ...(heldHands ?? []).map(side => ({
        ...actor, id: "prop-" + side, parentId: id, handGrip: { side, before: [] },
      }))],
      selectedModelJoints: descriptors,
      finishStageHandGesture: finish,
      modelLibrary: contentHash ? [{ id: actor.modelId, contentHash }] : [],
      updateCustomModelPose: (target, update) => {
        const plan = planBgCustomModelPoseUpdate([actor], target, update);
        const next = plan?.customModels[0]?.pose;
        if (!plan || !next) return false;
        commands.push(!!plan.command);
        layer = next;
        return true;
      },
    };
    return <StudioStageHandControls key={id} h={h} held={readStageHeldProps(h, id)} joints={descriptors}
      busy={busy} onNotice={onNotice} collapsible={!!heldHands} />;
  };
  const { rerender } = render(draw("lead", false));
  return {
    commands, onNotice, finish, saved: () => layer,
    show: (saved = layer, id = "lead", busy = false, selectedModel = modelId) => {
      layer = saved;
      rerender(draw(id, busy, selectedModel));
    },
  };
}

function mountHistory(start?: StudioBg3dPoseLayer) {
  const actor: BgCustomModelInstance = {
    id: "lead", modelId: "actor", pose: start, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
  };
  const scene: StudioBg3dCanonicalDocumentSnapshot = {
    revision: 0, primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, customModels: [actor],
  };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const live = { current: scene };
  const snapshot = () => createStudioBg3dHistorySnapshot(live.current);
  const timeline = resetStudioBg3dCommandHistory(refs, snapshot());
  const host: StageCharacterGestureHost = {
    physicsRuntimeSourceRef: live,
    replaceCanonicalDocumentState: ({ customModels }) => {
      if (!customModels) throw new Error("손을 조절한 인물이 없습니다.");
      live.current = { ...live.current, revision: live.current.revision + 1, customModels: [...customModels] };
      return live.current;
    },
    commitImmediateHistoryTransition: (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("손을 조절하기 전 장면이 없습니다.");
      const after = createStudioBg3dHistorySnapshot({ primitives, customModels, document });
      commitStudioBg3dHistoryTransition(refs, { before, after, ...options });
    },
  };
  const h: StudioUnifiedStageHostLike = {
    selectedIds: new Set([actor.id]), selectedModelJoints: joints,
    genericModelClassifications: new Map([[actor.modelId, "character"]]),
    get selectedCustomModel() { return live.current.customModels[0]; },
    getSelectedCustomModel: () => live.current.customModels[0],
    finishStageHandGesture: id => finishStageCharacterGesture(host, "hand", id),
    updateCustomModelPose: (id, update, edit) => {
      if (!edit) finishStageCharacterGesture(host);
      const plan = planBgCustomModelPoseUpdate(live.current.customModels, id, update);
      if (!plan) return false;
      if (edit === "hand-drag") previewStageCharacterGesture(host, "hand", id, plan.customModels);
      else {
        if (plan.command) host.commitImmediateHistoryTransition([], plan.customModels, scene.document, snapshot(), plan.command);
        host.replaceCanonicalDocumentState(plan);
      }
      return true;
    },
  };
  const draw = () => <StudioStageHandControls h={h} joints={joints} held={{}} busy={false} />;
  const view = render(draw());
  return {
    timeline,
    saved: () => live.current.customModels[0]?.pose,
    checkpoint: () => commitStudioBg3dDebouncedHistory(refs, { rebasedCurrent: timeline.readState(), next: snapshot() }),
    step(direction: "undo" | "redo") {
      finishStageCharacterGesture(host);
      const result = stepStudioBg3dCommandHistory(refs, direction);
      if (result?.status !== "applied") throw new Error("손 편집 기록이 없습니다.");
      host.replaceCanonicalDocumentState({ customModels: result.state.customModels });
      view.rerender(draw());
    },
  };
}

const button = (name: string) => screen.getByRole("button", { name });
const slider = (name: string) => screen.getByRole<HTMLInputElement>("slider", { name });
function adjust(name: string, ...values: number[]) {
  const input = slider(name);
  fireEvent.pointerDown(input, { pointerId: 1, button: 0 });
  for (const value of values) fireEvent.change(input, { target: { value: String(value) } });
  fireEvent.pointerUp(input, { pointerId: 1 });
}

describe("장면 손가락 조절", () => {
  it("양손 주먹에서 왼손만 움직였다 원래 값으로 돌아오면 오른손 가리키기를 다시 실행할 수 있다", () => {
    const h = mountHistory();
    fireEvent.click(button("주먹"));
    const fists = h.saved();
    fireEvent.click(button("오른손"));
    fireEvent.click(button("가리키기"));
    const pointed = h.saved();
    h.step("undo");
    fireEvent.click(button("왼손"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 27, 94);
    expect(h.saved()).toStrictEqual(fists);
    fireEvent.click(button("주먹"));
    expect(h.checkpoint().commandCommit.status).toBe("noop");
    expect(h.timeline.cursor).toBe(1);
    expect(h.timeline.canRedo).toBe(true);
    h.step("redo");
    expect(h.saved()).toStrictEqual(pointed);
    h.step("undo");
    adjust("손가락 쥐기", 23, 94, 93);
    expect(h.timeline.cursor).toBe(2);
    expect(h.timeline.canRedo).toBe(false);
    expect(h.saved()?.joints.slice(15)).toEqual(fists?.joints.slice(15));
    h.step("undo");
    expect(h.saved()).toStrictEqual(fists);
  });

  it.each([undefined, initial])("기본값으로 돌아오면 첫 드래그가 추가한 레이어와 손가락을 남기지 않는다 · %j", start => {
    const h = mountHistory(start);
    fireEvent.click(button("오른손"));
    fireEvent.click(button("가리키기"));
    h.step("undo");
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 55, 0);
    expect(h.saved()).toStrictEqual(start);
    expect(h.checkpoint().commandCommit.status).toBe("noop");
    expect(h.timeline.canRedo).toBe(true);
    h.step("redo");
    expect(button("가리키기").getAttribute("aria-pressed")).toBe("true");
  });

  it("검지만 편 상태에서 0%로 돌아온 드래그는 앞선 검지 선택과 이력을 그대로 둔다", () => {
    const h = mountHistory();
    fireEvent.click(button("왼손"));
    fireEvent.click(button("가리키기"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 0);
    const straight = h.saved();
    adjust("손가락 쥐기", 62, 0);
    expect(h.saved()).toStrictEqual(straight);
    expect(h.timeline.cursor).toBe(2);
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
    adjust("손가락 쥐기", 53);
    expect(h.saved()?.joints).toEqual(pose({ ...STAGE_INDEX_POINT, side: "left", curl01: 0.53 }));
  });

  it("처음의 회전 오차와 마디 순서는 보존하고 양손에서 오른손만 달라진 편집은 기록한다", () => {
    const left = pose({ ...STAGE_INDEX_POINT, side: "left" });
    const right = pose({ ...STAGE_INDEX_POINT, side: "right", curl01: 0.89 });
    const [x, y, z, w] = left[0].rotationOffset;
    const first = { ...left[0], rotationOffset: [x + 1e-14, y, z, w] as const };
    const start = { ...initial, joints: [first, wrist, ...right, ...left.slice(1)] };
    const h = mountHistory(start);
    fireEvent.click(button("왼손"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 0, 90);
    expect(h.saved()).toStrictEqual(start);
    expect(h.timeline.cursor).toBe(0);
    fireEvent.click(button("양손"));
    adjust("손가락 쥐기", 44, 90);
    expect(h.timeline.cursor).toBe(1);
    expect(h.saved()?.joints.map(item => item.jointKey)).toEqual(start.joints.map(item => item.jointKey));
    fireEvent.click(button("오른손"));
    expect(slider("손가락 쥐기").value).toBe("90");
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
    h.step("undo");
    expect(h.saved()).toStrictEqual(start);
    expect(slider("손가락 쥐기").value).toBe("89");
  });

  it("키보드 입력은 한 칸씩 기록하고 드래그는 포인터 해제·취소·포커스 이동 때 한 번만 끝낸다", () => {
    const controls = mount(initial, joints, []);
    const toggle = button("손 모양 양손·손가락");
    fireEvent.click(toggle);
    fireEvent.click(button("왼손"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    const input = slider("손가락 쥐기");
    const change = (value: number) => {
      fireEvent.input(input, { target: { value: String(value) } });
      controls.show();
    };
    for (const n of [1, 2]) {
      fireEvent.keyDown(input, { key: "ArrowRight" });
      change(n);
    }
    const pointer = { pointerId: 1, button: 0 };
    fireEvent.pointerDown(input, pointer);
    change(17);
    change(32);
    expect(controls.finish).not.toHaveBeenCalled();
    fireEvent.pointerUp(input, pointer);
    fireEvent.lostPointerCapture(input, pointer);
    fireEvent.blur(input);
    expect(controls.finish).toHaveBeenCalledExactlyOnceWith("lead");
    fireEvent.pointerDown(input, pointer);
    change(40);
    fireEvent.pointerCancel(input, pointer);
    fireEvent.pointerDown(input, pointer);
    change(49);
    fireEvent.blur(input);
    expect(controls.finish).toHaveBeenCalledTimes(3);
    fireEvent.pointerDown(input, pointer);
    change(52);
    fireEvent.click(toggle);
    expect(controls.finish).toHaveBeenCalledTimes(4);
    expect(controls.commands).toEqual([true, true, false, false, false, false, false]);
  });

  it.each(["반대 손", "같은 자리의 다른 모델"])("대상을 바꾸면(%s) 남은 포인터 입력은 새 손에 적용하지 않는다", target => {
    const controls = mount();
    fireEvent.click(button("왼손"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    const previous = slider("손가락 쥐기");
    const pointer = { pointerId: 4, button: 0 };
    fireEvent.pointerDown(previous, pointer);
    fireEvent.input(previous, { target: { value: "36" } });
    controls.show();
    expect(slider("손가락 쥐기")).toBe(previous);
    if (target === "반대 손") fireEvent.click(button("오른손"));
    else controls.show(controls.saved(), "lead", false, "webtoon-jun");
    const current = slider("손가락 쥐기");
    expect(current).not.toBe(previous);
    expect(current.closest("details")?.open).toBe(true);
    expect(controls.finish).toHaveBeenCalledExactlyOnceWith("lead");
    fireEvent.input(previous, { target: { value: "96" } });
    fireEvent.pointerUp(previous, pointer);
    expect(controls.commands).toEqual([false]);
    fireEvent.input(current, { target: { value: "58" } });
    expect(controls.commands).toEqual([false, true]);
    expect(controls.finish).toHaveBeenCalledTimes(1);
  });

  it("왼손 쥐기가 0%일 때 바깥 패널을 접고 오른손을 조절해도 검지 선택을 보존한다", () => {
    const controls = mount(initial, joints, []);
    const toggle = button("손 모양 양손·손가락");
    fireEvent.click(toggle);
    fireEvent.click(button("왼손"));
    fireEvent.click(button("가리키기"));
    controls.show();
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 0);
    controls.show();
    const straight = controls.saved();
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    fireEvent.click(button("오른손"));
    adjust("손가락 벌림", 27);
    controls.show();
    const right = controls.saved().joints.slice(-15);
    fireEvent.click(button("왼손"));
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
    adjust("손가락 쥐기", 51);
    controls.show();
    expect(controls.saved().joints).toEqual([
      wrist, ...pose({ ...STAGE_INDEX_POINT, side: "left", curl01: 0.51 }), ...right,
    ]);
    fireEvent.click(toggle);
    controls.show(straight);
    fireEvent.click(toggle);
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("false");
  });

  it("배역 이름이나 손가락 수만으로 브이를 제공하지 않는다", async () => {
    const { root, entry } = await loadStageActor("seoyun", "mobile");
    mount(initial, collectStudioBg3dThreeJoints(root));
    expect(screen.queryByRole("button", { name: "브이" })).toBeNull();
    expect(button("활짝 펴기")).toBeTruthy();
    cleanup();
    mount(initial, joints, undefined, "sha256:" + entry.sha256);
    expect(screen.queryByRole("button", { name: "브이" })).toBeNull();
  });

  it.each([
    { simple: false, hero: false }, { simple: true, hero: false },
    { simple: false, hero: true }, { simple: true, hero: true },
  ])("브이·펼침의 미세 조절과 실행 취소·다시 실행을 구분한다 · 간편 $simple 기본 인물 $hero", async ({ simple, hero }) => {
    const native = STUDIO_STAGE_VRM_WEBTOON_CAST.find(item => item.id === "ts-vrm-hero-v1-romance-female");
    if (!native) throw new Error("서연이 없습니다.");
    const { root, entry } = hero ? { ...await loadStageMesh(native.assetUrl), entry: native }
      : await loadStageActor("seoyun", "mobile");
    const descriptors = collectStudioBg3dThreeJoints(root);
    const left = stageHandRig(descriptors, "left", true), right = stageHandRig(descriptors, "right", true);
    if (!left || !right) throw new Error("양손 관절이 필요합니다.");
    const controls = mount({ ...initial, joints: [] }, descriptors, simple ? ["right"] : undefined, "sha256:" + entry.sha256, entry.id);
    if (simple) fireEvent.click(button("손 모양 왼손"));
    fireEvent.click(button("왼손"));
    fireEvent.click(button("브이"));
    controls.show();
    const victory = controls.saved();
    expect(victory.weight).toBe(initial.weight);
    expect(readStageHand(left, victory.joints).values).toEqual(STAGE_VICTORY_HAND);
    expect(readStageHand(right, victory.joints).touched).toBe(false);
    expect(button("브이").getAttribute("aria-pressed")).toBe("true");
    expect(button("가리키기").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("false");
    adjust("손가락 벌림", 42);
    controls.show();
    const refined = controls.saved();
    expect(readStageHand(left, refined.joints).values).toMatchObject({ ...STAGE_VICTORY_HAND, spread01: 0.42 });
    fireEvent.click(button("활짝 펴기"));
    controls.show();
    const open = controls.saved();
    expect(readStageHand(left, open.joints).values).toEqual(STAGE_OPEN_HAND);
    expect(controls.commands).toEqual([true, false, true]);
    controls.show(refined);
    expect(slider("손가락 벌림").value).toBe("42");
    controls.show(open);
    expect(button("활짝 펴기").getAttribute("aria-pressed")).toBe("true");
    if (simple) {
      expect(screen.queryByRole("button", { name: "오른손에 복사" })).toBeNull();
      expect(readStageHand(right, open.joints).touched).toBe(false);
    } else {
      fireEvent.click(button("오른손에 복사"));
      controls.show();
      expect(readStageHand(right, controls.saved().joints).values).toEqual(STAGE_OPEN_HAND);
      fireEvent.click(button("검지만 펴기"));
      controls.show();
      expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
      expect(readStageHand(right, controls.saved().joints).values).toEqual(STAGE_OPEN_HAND);
    }
  });

  it("하이파이브를 한 손에 적용하고 세부 값을 바꾼 뒤 양쪽 이력을 다시 읽는다", async () => {
    const { root, entry } = await loadStageActor("dojin", "mobile");
    const descriptors = collectStudioBg3dThreeJoints(root);
    const left = stageHandRig(descriptors, "left", true), right = stageHandRig(descriptors, "right", true);
    if (!left || !right) throw new Error("양손 관절이 필요합니다.");
    const controls = mount({ ...initial, joints: [] }, descriptors, undefined, "sha256:" + entry.sha256, "webtoon-dojin");
    fireEvent.click(button("오른손"));
    expect(button("오른손").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("하이파이브"));
    expect(controls.onNotice).not.toHaveBeenCalled();
    controls.show();
    const flat = controls.saved();
    expect(controls.commands).toEqual([true]);
    expect(flat.joints).toHaveLength(15);
    expect(readStageHand(right, flat.joints).values).toEqual(STAGE_FLAT_HAND);
    expect(readStageHand(left, flat.joints).touched).toBe(false);
    expect(button("하이파이브").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 벌림", 58);
    controls.show();
    const wider = controls.saved();
    expect(readStageHand(right, wider.joints).values).toMatchObject({ ...STAGE_FLAT_HAND, spread01: 0.58 });
    controls.show(flat);
    expect(slider("손가락 벌림").value).toBe("36");
    controls.show(wider);
    expect(slider("손가락 벌림").value).toBe("58");
    expect(readStageHand(left, wider.joints).touched).toBe(false);
  });

  it("장면 도우미에서는 펼칠 때만 빈 손을 편집하고 쥔 손으로는 복사하지 않는다", () => {
    const { commands } = mount(initial, joints, ["right"]);
    const toggle = button("손 모양 왼손");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "주먹" })).toBeNull();
    toggle.focus();
    fireEvent.click(toggle);
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(button("왼손").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: "양손" })).toBeNull();
    expect(screen.queryByRole("button", { name: "오른손에 복사" })).toBeNull();
    fireEvent.click(button("주먹"));
    expect(commands).toEqual([true]);
  });

  it("양손에 소품을 들면 손가락 프리셋으로 쥐기를 덮어쓰지 않는다", () => {
    mount(initial, joints, ["left", "right"]);
    expect(screen.queryByRole("button", { name: /손 모양/u })).toBeNull();
    expect(screen.queryByTestId("unified-independent-hand-pose-panel")).toBeNull();
  });

  it("소품을 막 집은 손에는 이전 화면의 프리셋·손가락 조절·복사를 적용하지 않는다", () => {
    const actor = { id: "lead", modelId: "webtoon-seoyun", pose: { ...initial, joints: pose({
      side: "left", curl01: 0.9, spread01: 0, thumbOpposition01: 0.72, keepIndexExtended: true,
    }) } };
    const held = { id: "cup", parentId: actor.id, handGrip: { side: "right" as const } };
    const source = { current: { customModels: [actor] as NonNullable<StudioUnifiedStageHostLike["customModels"]> } };
    const h = {
      selectedCustomModel: actor, customModels: [actor], selectedModelJoints: joints,
      physicsRuntimeSourceRef: source, updateCustomModelPose: vi.fn(),
    };
    const view = () => <StudioStageHandControls h={h} held={readStageHeldProps(h, actor.id)} joints={joints} busy={false} />;
    const { rerender } = render(view());
    fireEvent.click(button("왼손"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    source.current = { customModels: [actor, held] };
    fireEvent.click(button("오른손에 복사"));
    source.current = { customModels: [actor, { ...held, handGrip: { side: "left" } }] };
    fireEvent.click(button("오른손에 복사"));
    fireEvent.click(button("주먹"));
    fireEvent.click(button("커피 컵"));
    adjust("손가락 쥐기", 44);
    expect(h.updateCustomModelPose).not.toHaveBeenCalled();
    rerender(view());
    expect(screen.queryByRole("button", { name: "왼손" })).toBeNull();
    fireEvent.click(button("주먹"));
    expect(h.updateCustomModelPose).toHaveBeenCalledOnce();
  });

  it("왼손을 지목한 다음 벌림을 바꿔도 검지와 엄지를 유지하고 이전 손의 값이 다른 손으로 넘어가지 않는다", () => {
    const controls = mount();
    fireEvent.click(button("왼손"));
    fireEvent.click(button("가리키기"));
    controls.show();
    const pointed = controls.saved();
    expect(button("가리키기").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    expect(slider("손가락 쥐기").value).toBe("90");
    expect(slider("엄지 맞섬").value).toBe("72");
    adjust("손가락 벌림", 31);
    controls.show();
    const refined = controls.saved();
    expect(refined).toEqual({ ...initial, joints: [wrist, ...pose({
      side: "left", curl01: 0.9, spread01: 0.31, thumbOpposition01: 0.72, keepIndexExtended: true,
    })] });
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
    expect(button("가리키기").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button("오른손"));
    expect(slider("손가락 쥐기").value).toBe("0");
    fireEvent.click(button("주먹"));
    controls.show();
    const both = controls.saved();
    expect(slider("손가락 벌림").value).toBe("-15");
    expect(slider("엄지 맞섬").value).toBe("88");
    expect(controls.commands).toEqual([true, false, true]);
    controls.show(refined);
    expect(button("주먹").getAttribute("aria-pressed")).toBe("false");
    expect(slider("엄지 맞섬").value).toBe("0");
    controls.show(both);
    expect(button("주먹").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("왼손"));
    expect(slider("손가락 벌림").value).toBe("31");
    controls.show(pointed);
    expect(slider("손가락 벌림").value).toBe("0");
    expect(button("가리키기").getAttribute("aria-pressed")).toBe("true");
    controls.show(initial, "partner");
    expect(button("양손").getAttribute("aria-pressed")).toBe("true");
    expect(button("가리키기").getAttribute("aria-pressed")).toBe("false");
  });

  it("가리키기에서 쥐기를 0%로 내렸다 다시 올리면 왼손 검지만 편 채로 남는다", () => {
    const controls = mount();
    fireEvent.click(button("왼손"));
    fireEvent.click(button("가리키기"));
    controls.show();
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 0);
    controls.show();
    const straight = controls.saved();
    const neutral = { side: "left", curl01: 0, spread01: 0, thumbOpposition01: 0.72 } as const;
    expect(straight.joints).toEqual([wrist, ...pose(neutral)]);
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
    adjust("손가락 벌림", 24);
    controls.show();
    adjust("손가락 쥐기", 53);
    controls.show();
    expect(controls.saved().joints).toEqual([wrist, ...pose({ ...neutral, curl01: 0.53, spread01: 0.24, keepIndexExtended: true })]);
    expect(controls.saved().weight).toBe(initial.weight);
    expect(controls.commands).toEqual([true, false, false, false]);
    controls.show(straight);
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("false");
  });

  it("양손을 같이 펴도 서로 다른 검지 설정을 기억하고 오른손만 바꾸거나 초기화해도 왼손을 보존한다", () => {
    const left = { side: "left", curl01: 0.9, spread01: 0, thumbOpposition01: 0.72, keepIndexExtended: true } as const;
    const right = { ...left, side: "right", keepIndexExtended: false } as const;
    const controls = mount({ ...initial, joints: [wrist, ...pose(left), ...pose(right)] });
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    const point = () => button("검지만 펴기").getAttribute("aria-pressed");
    expect(point()).toBe("mixed");
    adjust("손가락 쥐기", 0);
    controls.show();
    expect(point()).toBe("mixed");
    fireEvent.click(button("오른손"));
    expect(point()).toBe("false");
    fireEvent.click(button("커피 컵"));
    controls.show();
    fireEvent.click(button("손가락 초기화"));
    controls.show();
    expect(point()).toBe("false");
    fireEvent.click(button("왼손"));
    expect(point()).toBe("true");
    fireEvent.click(button("오른손에 복사"));
    controls.show();
    fireEvent.click(button("양손"));
    expect(point()).toBe("true");
    adjust("손가락 쥐기", 60);
    controls.show();
    const folded = { ...left, curl01: 0.6 };
    expect(controls.saved().joints).toEqual([wrist, ...pose(folded), ...pose({ ...folded, side: "right" })]);
    fireEvent.click(button("손가락 초기화"));
    controls.show();
    expect(point()).toBe("false");
    expect(controls.saved()).toEqual(initial);
  });

  it("개체·모델·원본 해시·리그가 달라지면 쥐기 0%인 손을 가리키기로 추정하지 않는다", () => {
    let live = initial;
    function Hands({ id = "lead", modelId = "webtoon-seoyun", bones = joints, hash = "" }) {
      const [layer, setLayer] = useState(initial);
      const actor: BgCustomModelInstance = { id, modelId, pose: layer, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] };
      const h: StudioUnifiedStageHostLike = {
        selectedCustomModel: actor, selectedIds: new Set([id]), selectedModelJoints: bones,
        modelLibrary: hash ? [{ id: modelId, contentHash: hash }] : [],
        genericModelClassifications: new Map([[modelId, "character"]]), getSelectedCustomModel: () => ({ ...actor, pose: live }),
        updateCustomModelPose: (target, update) => {
          const next = planBgCustomModelPoseUpdate([actor], target, update)?.customModels[0].pose;
          if (!next) return false;
          live = next;
          setLayer(next);
          return true;
        },
      };
      return <StudioStageHandControls h={h} joints={bones} held={{}} busy={false} />;
    }
    const { rerender } = render(<Hands />);
    const point = () => button("검지만 펴기").getAttribute("aria-pressed");
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    for (const props of [{ modelId: "webtoon-dojin" }, { bones: [...joints] }, { id: "partner" }, { hash: "sha256:" + "a".repeat(64) }]) {
      rerender(<Hands />);
      fireEvent.click(button("가리키기"));
      adjust("손가락 쥐기", 0);
      expect(point()).toBe("true");
      rerender(<Hands {...props} />);
      expect(point()).toBe("false");
      rerender(<Hands />);
      expect(point()).toBe("false");
    }
    const before = live;
    live = initial;
    adjust("손가락 쥐기", 77);
    expect(live).toBe(initial);
    expect(before.joints).toHaveLength(31);
  });

  it.each(["기본 인물", "웹툰 배역"])("%s이 쥐기 0%에서 엄지를 조절해도 원래 손의 검지와 관절 순서를 유지한다", async kind => {
    const native = STUDIO_STAGE_VRM_WEBTOON_CAST.find(item => item.id === "ts-vrm-hero-v1-romance-female");
    if (!native) throw new Error("서연이 없습니다.");
    const { root, entry } = kind === "기본 인물" ? { ...await loadStageMesh(native.assetUrl), entry: native }
      : await loadStageActor("sian", "desktop");
    const bones = collectStudioBg3dThreeJoints(root);
    const rig = stageHandRig(bones, "right", true);
    if (!rig) throw new Error("오른손 관절이 없습니다.");
    const controls = mount({ ...initial, joints: [] }, bones, ["left"], "sha256:" + entry.sha256, entry.id);
    fireEvent.click(button("손 모양 오른손"));
    fireEvent.click(button("가리키기"));
    controls.show();
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    adjust("손가락 쥐기", 0);
    controls.show();
    const straight = controls.saved();
    expect(rig.pose({ ...STAGE_INDEX_POINT, curl01: 0 })).toEqual(
      rig.pose({ ...STAGE_INDEX_POINT, curl01: 0, keepIndexExtended: false }),
    );
    expect(readStageHand(rig, straight.joints).values?.keepIndexExtended).toBe(false);
    fireEvent.click(button("손 모양 오른손"));
    fireEvent.click(button("손 모양 오른손"));
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("true");
    adjust("엄지 맞섬", 46);
    controls.show();
    adjust("손가락 쥐기", 87);
    controls.show();
    const result = controls.saved();
    expect(result.joints).toHaveLength(15);
    expect(readStageHand(rig, result.joints).values).toMatchObject({ ...STAGE_INDEX_POINT, curl01: 0.87, thumbOpposition01: 0.46 });
    if (kind === "기본 인물") {
      const keys = bones.filter(bone => /RightHand(?:Index|Middle|Ring|Pinky|Thumb)[123]$/u.test(bone.name)).map(bone => bone.key);
      expect(result.joints.map(joint => joint.jointKey)).toEqual(keys);
    }
    controls.show(straight);
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("false");
  });

  it("다른 모양인 양손을 함께 조절하면 선택한 항목만 통일하고 한쪽 복사·초기화는 한 번에 기록한다", () => {
    const left = { side: "left", curl01: 0.9, spread01: 0, thumbOpposition01: 0.72, keepIndexExtended: true } as const;
    const right = { side: "right", curl01: 0.94, spread01: -0.15, thumbOpposition01: 0.88 } as const;
    const controls = mount({ ...initial, joints: [wrist, ...pose(left), ...pose(right)] });
    expect(screen.getByText("왼손 · 가리키기")).toBeTruthy();
    expect(screen.getByText("오른손 · 주먹")).toBeTruthy();
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    expect(slider("손가락 쥐기").getAttribute("aria-valuetext")).toBe("왼손 90% · 오른손 94%");
    expect(button("검지만 펴기").getAttribute("aria-pressed")).toBe("mixed");
    adjust("엄지 맞섬", 36);
    controls.show();
    const edited = { ...left, thumbOpposition01: 0.36 };
    expect(controls.saved().joints).toEqual([
      wrist, ...pose(edited), ...pose({ ...right, thumbOpposition01: 0.36 }),
    ]);
    fireEvent.click(button("왼손"));
    fireEvent.click(button("오른손에 복사"));
    controls.show();
    const copied = pose({ ...edited, side: "right" });
    expect(controls.saved().joints).toEqual([wrist, ...pose(edited), ...copied]);
    fireEvent.click(button("손가락 초기화"));
    controls.show();
    expect(controls.saved().joints).toEqual([wrist, ...copied]);
    expect(slider("손가락 쥐기").value).toBe("0");
    fireEvent.click(button("커피 컵"));
    controls.show();
    expect(slider("엄지 맞섬").value).toBe("52");
    expect(controls.commands).toEqual([false, true, true, true]);
  });

  it("한쪽 손에 검지만 있을 때 없는 손과 엄지 조절을 숨긴다", () => {
    mount(initial, joints.filter(item => item.name.includes("LeftHandIndex")));
    const group = screen.getByRole("group", { name: "조절할 손" });
    expect(within(group).getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByText("손가락 미세 조절"));
    expect(slider("손가락 벌림")).toBeTruthy();
    expect(screen.queryByRole("slider", { name: "엄지 맞섬" })).toBeNull();
    expect(screen.queryByText("오른손에 복사")).toBeNull();
  });

  it("직접 편집한 불일치 회전을 프리셋으로 단정하지 않고 바쁜 동안 저장을 막는다", () => {
    const custom = { ...initial, joints: [wrist, { ...wrist, jointKey: "skin-0:joint-15" }] };
    const controls = mount(custom);
    expect(screen.getByText(/마디를 따로 조절/)).toBeTruthy();
    expect(screen.queryByText("손가락 미세 조절")).toBeNull();
    fireEvent.click(button("왼손"));
    expect(screen.getByText("손가락 미세 조절")).toBeTruthy();
    controls.show(custom, "lead", true);
    fireEvent.click(button("주먹"));
    expect(controls.commands).toHaveLength(0);
    expect(controls.saved()).toBe(custom);
  });
});

describe("장면에 저장한 손가락 관절 역산", () => {
  it("손가락 회전 15개가 모두 같을 때만 입력을 재사용하고 미세 조절 중 역산을 생략한다", () => {
    const rig = stageHandRig(joints, "left");
    if (!rig) throw new Error("왼손 관절이 필요합니다.");
    const input = { curl01: 0, spread01: 0, thumbOpposition01: 0.72, keepIndexExtended: true };
    const actual = pose({ ...input, side: "left" });
    const reversed = actual.map(({ jointKey, rotationOffset: [x, y, z, w] }) =>
      ({ jointKey, rotationOffset: [-x, -y, -z, -w] as const })).reverse();
    const solve = vi.fn(rig.pose);
    expect(readStageHand({ ...rig, pose: solve }, reversed, input).values).toBe(input);
    expect(solve).toHaveBeenCalledOnce();
    expect(readStageHand(rig, actual).values?.keepIndexExtended).toBe(false);
    const last = actual[14];
    const tiny = { ...last, rotationOffset: [0.0000001, 0, 0, 1] as const };
    for (const saved of [actual.slice(0, 14), [...actual, last], [...actual.slice(0, 14), tiny]]) {
      expect(readStageHand(rig, saved, input).values?.keepIndexExtended).not.toBe(true);
    }
  });

  it.each(["left", "right"] as const)("%s 손 프리셋과 미세 조절 수치를 부호가 바뀐 회전에서도 복원한다", side => {
    const rig = stageHandRig(joints, side);
    if (!rig) throw new Error("손 관절이 필요합니다.");
    for (const { spec } of STUDIO_STAGE_HAND_POSE_PRESETS) {
      for (const values of [spec, { ...spec, spread01: -0.23, thumbOpposition01: 0.97 }]) {
        const current = pose({ ...values, side }).map(({ jointKey, rotationOffset: [x, y, z, w] }) =>
          ({ jointKey, rotationOffset: [-x, -y, -z, -w] as const }));
        expect(readStageHand(rig, current).values).toMatchObject(values);
      }
    }
  });
});
