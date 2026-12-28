// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Bone, BoxGeometry, Group, Mesh, PerspectiveCamera, Quaternion, Scene, Skeleton, SkinnedMesh, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { StageDialoguePairBoundary } from "./StageDialoguePairBoundary";
import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { StudioUnifiedStageShotSection } from "./StudioUnifiedStageCameraAndInkSections";
import { planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { CAMERA_PRESETS } from "./studio-bg3d-editor-derivations";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { STUDIO_STAGE_COMIC_PANEL_BEATS } from "./studio-stage-comic-cut-director";
import type { StudioUnifiedStageHostLike as Host } from "./studio-unified-stage-inspector-types";
import { useStageDialoguePair } from "./useStageDialoguePair";

afterEach(cleanup);

const manual = ["foot", "wrist", "finger", "coat"].map(jointKey => ({
  jointKey, rotationOffset: [0.5, -0.5, 0.5, 0.5] as const,
}));
const speaker = {
  id: "first", modelId: "first-rig", name: "화자",
  position: [0, 0, 0] as [number, number, number],
  rotation: [0, 0, 0] as [number, number, number],
  scale: [1, 1, 1] as [number, number, number],
  pose: { enabled: true, weight: 1, joints: manual },
  morph: { enabled: true, weight: 1, targets: [{ targetKey: "smile", weightOffset: 0.6 }] },
};
const listener = {
  ...speaker, id: "second", modelId: "second-rig", name: "상대",
  position: [-2, 0, 4] as [number, number, number],
};

function ShotSection({ h }: { h: Host }) {
  const dialoguePair = useStageDialoguePair(h);
  return <StudioUnifiedStageShotSection h={h} dialoguePair={dialoguePair}
    currentFov={40} twoPointActive={false} busy={false} />;
}

function rig(x: number, z: number, headHeight?: number) {
  const root = new Group();
  root.position.set(x, 0, z);
  const body = new Mesh(new BoxGeometry(0.6, 2, 0.6));
  body.position.y = 1;
  root.add(body);
  if (headHeight !== undefined) {
    const head = new Bone();
    head.name = "J_Bip_C_Head";
    head.position.set(0.12, headHeight, 0);
    root.add(head);
  }
  return root;
}

function addEyes(root: Group, height: number) {
  const left = new Bone(), right = new Bone();
  left.name = "TS_Eye.L";
  right.name = "TS_EyeR";
  left.position.set(0.032, height + 0.01, 0.04);
  right.position.set(-0.032, height - 0.01, 0.04);
  root.add(left, right);
  return { left, right };
}

function stageHost(changes: Partial<Host>) {
  const update = vi.fn<NonNullable<Host["updateCustomModelPose"]>>();
  const morph = vi.fn();
  const h: Host = {
    selectedCustomModel: speaker, customModels: [speaker, listener], selectedIds: new Set([speaker.id]),
    genericModelClassifications: new Map([[speaker.modelId, "character"], [listener.modelId, "character"]]),
    selectedModelJoints: [
      { key: "head", name: "J_Bip_C_Head" }, { key: "neck", name: "J_Bip_C_Neck" },
      { key: "wrist", name: "J_Bip_L_Hand" }, { key: "finger", name: "J_Bip_L_Index1" },
      { key: "foot", name: "J_Bip_R_Foot" }, { key: "coat", name: "Coat" },
    ],
    updateCustomModelPose: update, updateCustomModelMorph: morph,
    ...changes,
  };
  return { h, update, morph };
}

function setup(changes: Partial<Host> = {}) {
  const { h, update, morph } = stageHost(changes);
  render(<MemoryRouter><ShotSection h={h} /></MemoryRouter>);
  const result = () => {
    expect(update).toHaveBeenCalledTimes(1);
    expect(morph).not.toHaveBeenCalled();
    const call = update.mock.calls[0];
    if (!call) throw new Error("시선 명령이 없습니다.");
    const [id, patch] = call;
    expect(id).toBe(speaker.id);
    const model = { ...speaker, pose: h.selectedCustomModel?.pose ?? speaker.pose };
    const plan = planBgCustomModelPoseUpdate([model, listener], id, patch);
    expect(plan?.command?.commandId).toBe("studio.bg3d.model.pose");
    expect(plan?.customModels[1]).toBe(listener);
    const next = plan?.customModels[0];
    expect(next?.morph).toEqual(speaker.morph);
    if (!next?.pose) throw new Error("시선이 저장되지 않았습니다.");
    for (const item of manual) expect(next.pose.joints).toContainEqual(item);
    return next.pose;
  };
  return { update, result };
}

function direction(pose: StudioBg3dPoseLayer, yaw = 0) {
  const forward = new Vector3(0, 0, 1);
  for (const key of ["head", "neck", "chest"]) {
    const rotations = pose.joints.filter(item => item.jointKey === key);
    expect(rotations.length).toBeLessThanOrEqual(1);
    if (rotations[0]) forward.applyQuaternion(new Quaternion(...rotations[0].rotationOffset));
  }
  return forward.applyAxisAngle(new Vector3(0, 1, 0), yaw);
}

function ArrangePair({ h }: { h: Host }) {
  const dialoguePair = useStageDialoguePair(h);
  return <StudioStageDialoguePairPicker dialoguePair={dialoguePair} busy={false} arrange />;
}

function switchableStage(h: Host, mode: "arrange" | "shot", cut = "scene") {
  return (
    <MemoryRouter>
      <StageDialoguePairBoundary key={cut}>
        {mode === "arrange" ? <ArrangePair h={h} /> : <ShotSection h={h} />}
      </StageDialoguePairBoundary>
    </MemoryRouter>
  );
}

describe("장면 도우미와 정밀 편집의 시선 상대", () => {
  const guest = {
    ...listener, id: "third", name: "조연", position: [2, 0, 4] as [number, number, number],
  };
  const second = () => screen.getByRole("combobox", { name: "두 번째 대화 인물" });
  const selectedName = () => within(second()).getByRole("option", { selected: true }).textContent;
  const choose = (name: string) => {
    const value = within(second()).getByRole("option", { name }).getAttribute("value");
    fireEvent.change(second(), { target: { value } });
  };

  it("도우미에서 지정한 상대를 바라보고 정밀 편집에서 바꾼 배역도 같은 컷에서만 유지한다", () => {
    const { h, update } = stageHost({ customModels: [speaker, listener, guest] });
    const { rerender } = render(switchableStage(h, "arrange"));
    expect(selectedName()).toBe(listener.name);
    choose(guest.name);
    rerender(switchableStage(h, "shot"));
    expect(selectedName()).toBe(guest.name);
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(update).toHaveBeenCalledTimes(1);
    const call = update.mock.calls[0];
    if (!call) throw new Error("시선 명령이 없습니다.");
    const [id, patch] = call;
    const plan = planBgCustomModelPoseUpdate([speaker, listener, guest], id, patch);
    const pose = plan?.customModels[0]?.pose;
    if (!pose) throw new Error("시선이 저장되지 않았습니다.");
    expect(direction(pose).angleTo(new Vector3(2, 0, 4))).toBeLessThan(0.004);
    expect(plan?.customModels[1]).toBe(listener);
    expect(plan?.customModels[2]).toBe(guest);
    choose(listener.name);
    rerender(switchableStage({ ...h, selectedCustomModel: guest, selectedIds: new Set([guest.id]) }, "arrange"));
    expect(selectedName()).toBe(listener.name);
    choose(guest.name);
    rerender(switchableStage(h, "shot", "other-cut"));
    expect(selectedName()).toBe(listener.name);
  });

  it("바라보기를 확정한 상대가 교체되면 다른 사람에게 자동으로 향하지 않는다", () => {
    const { h, update } = stageHost({ customModels: [speaker, listener, guest] });
    const { rerender } = render(switchableStage(h, "shot"));
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(update).toHaveBeenCalledTimes(1);
    const changed = { ...h, customModels: [speaker, guest] };
    rerender(switchableStage(changed, "arrange"));
    expect(selectedName()).toBe("인물 선택");
    rerender(switchableStage(changed, "shot"));
    const button = screen.getByTestId("unified-gaze-partner-btn");
    expect(button).toHaveProperty("disabled", true);
    fireEvent.click(button);
    expect(update).toHaveBeenCalledTimes(1);
    choose(guest.name);
    expect(button).toHaveProperty("disabled", false);
  });

  it("거절된 시선 명령은 자동 선택 상태를 고정하지 않는다", () => {
    const { h } = stageHost({ customModels: [speaker, listener, guest], updateCustomModelPose: () => false });
    const { rerender } = render(switchableStage(h, "shot"));
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    rerender(switchableStage({ ...h, customModels: [speaker, guest] }, "arrange"));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(/화자 · 조연/)).toBeTruthy();
  });
});

function gazeRig() {
  const root = new Group(), skin = new SkinnedMesh();
  const chest = new Bone(), neck = new Bone(), head = new Bone();
  chest.name = "Chest";
  neck.name = "Neck";
  head.name = "Head";
  chest.position.y = 1.53;
  root.add(chest, skin);
  chest.add(neck);
  neck.add(head);
  skin.bind(new Skeleton([chest, neck, head]));
  const controller = createStudioBg3dThreePoseController(root);
  const facing = (pose: StudioBg3dPoseLayer) => {
    controller.applyFromRestPose(pose);
    root.updateMatrixWorld(true);
    return new Vector3(0, 0, 1).transformDirection(head.matrixWorld);
  };
  return { joints: controller.joints, facing };
}

describe("웹툰 컷의 인물 시선", () => {
  it.each(["camera", "partner"] as const)("강도 50%를 유지하고 가슴 회전과 함께 실제 머리 본을 목표에 맞춘다 (%s)", mode => {
    const { joints, facing } = gazeRig();
    const chest = { jointKey: "skin-0:joint-0", rotationOffset: [0, Math.sin(0.17), 0, Math.cos(0.17)] as const };
    const actor = { ...speaker, pose: { ...speaker.pose, weight: 0.5, joints: [...manual, chest] } };
    const { result } = setup({
      selectedCustomModel: actor, customModels: [actor, listener], selectedModelJoints: joints,
      sceneBaseDocument: { camera: { position: [1.1, 2.15, 2] } },
    });
    fireEvent.click(screen.getByTestId("unified-gaze-" + mode + "-btn"));
    const pose = result();
    expect(pose.weight).toBe(0.5);
    expect(pose.joints).toContainEqual(chest);
    const target = mode === "camera" ? new Vector3(1.1, 2.15 - 1.53, 2) : new Vector3(-2, 0, 4);
    expect(facing(pose).angleTo(target)).toBeLessThan(0.004);
  });

  it.each([{ weight: 0.5, expected: 82 }, { weight: 0.05, expected: 18 }])(
    "옆을 볼 때 목과 머리의 회전 한계를 지키고 낮은 강도에서도 반대쪽으로 뒤집지 않는다 (%#)",
    ({ weight, expected }) => {
      const { joints, facing } = gazeRig();
      const actor = { ...speaker, pose: { ...speaker.pose, weight } };
      const { result } = setup({
        selectedCustomModel: actor, customModels: [actor, listener], selectedModelJoints: joints,
        sceneBaseDocument: { camera: { position: [2, 1.53, 0] } },
      });
      fireEvent.click(screen.getByTestId("unified-gaze-camera-btn"));
      const pose = result();
      expect(pose.weight).toBe(weight);
      const direction = facing(pose);
      expect(Math.atan2(direction.x, direction.z) * 180 / Math.PI).toBeCloseTo(expected, 2);
    },
  );

  it.each([
    { position: [0.01, 1.53, 0.01] as const },
    { position: [0, 2.5, 0] as const },
    { position: [0.001, 1.53, -2] as const },
  ])("너무 가깝거나 수직 위·몸통 뒤인 목표는 시선을 바꾸지 않고 안내한다 (%#)", ({ position }) => {
    const { update } = setup({ sceneBaseDocument: { camera: { position } } });
    fireEvent.click(screen.getByTestId("unified-gaze-camera-btn"));
    expect(update).not.toHaveBeenCalled();
    expect(screen.getByText(/시선을 바꾸지 않았어요/).getAttribute("role")).toBe("status");
  });

  it("실제 두 머리 위치와 부모 회전으로 옆에 앉은 상대를 보며 선택한 인물의 시선만 한 번 기록한다", () => {
    const root = rig(0, 0, 1.8);
    const parent = new Group();
    parent.rotation.y = 0.25;
    parent.add(root);
    const other = rig(2, 1.2, 1.12);
    const { result } = setup({
      primitiveObjectsRef: { current: new Map([[speaker.id, root], [listener.id, other]]) },
    });
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    const from = root.localToWorld(new Vector3(0.12, 1.8, 0));
    const target = other.localToWorld(new Vector3(0.12, 1.12, 0));
    expect(direction(result(), 0.25).angleTo(target.sub(from))).toBeLessThan(0.004);
  });

  it("연결 원고에서는 등록된 VRM의 머리만 참조하며 상대 캐릭터를 편집하지 않는다", () => {
    const [source] = createStudioShared3dSceneSession([{
      elementId: "linked", label: "후배", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [-2, 0, 2], rotationY: 0 },
    }]).characters;
    if (!source) throw new Error("연결된 인물이 없습니다.");
    const camera = new PerspectiveCamera();
    const root = rig(1, 2, 1.1);
    const eye = new Bone();
    eye.position.set(-0.16, 1.25, 0);
    root.add(eye);
    // 한쪽 눈만 확인되는 원고에서는 그쪽으로 쏠리지 않도록 머리를 기준으로 삼는다.
    rememberStagePortraitRig(root, { getRawBoneNode: slot => slot === "leftEye" ? eye
      : slot === "head" ? root.getObjectByName("J_Bip_C_Head") ?? null : null });
    root.userData.studioShared3dCharacterElementId = source.elementId;
    registerStudioSixPassActor(root, source);
    const scene = new Scene();
    scene.add(camera, root);
    const commit = vi.fn();
    const { result } = setup({
      customModels: [speaker], sharedCharacters: [source], captureRef: { current: { camera } },
      sharedCharacterStatuses: { [source.runtimeKey]: "ready" }, commitSharedCharacterTransform: commit,
    });
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(direction(result()).angleTo(new Vector3(1.12, 1.1 - 1.53, 2))).toBeLessThan(0.004);
    expect(commit).not.toHaveBeenCalled();
  });

  it("배율이 보정된 조연과 손을 든 원고 인물은 양쪽 눈 중심으로 각도를 안내하고 같은 방향으로 바라본다", () => {
    const [source] = createStudioShared3dSceneSession([{
      elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [0, 0, 1.05], rotationY: 0 },
    }]).characters;
    if (!source) throw new Error("연결된 인물이 없습니다.");
    const actor = { ...speaker, scale: [0.7883, 0.7883, 0.7883] as [number, number, number] };
    const local = rig(0, 0, 1.37);
    addEyes(local, 1.4345);
    const group = new Group();
    group.scale.set(...actor.scale);
    local.scale.setScalar(1 / actor.scale[1]);
    group.add(local);
    const lead = rig(0, 1.05, 1.25);
    const { left, right } = addEyes(lead, 1.4489);
    left.name = "원고 왼눈";
    right.name = "원고 오른눈";
    const hand = new Mesh(new BoxGeometry(0.12, 0.2, 0.12));
    hand.position.set(0.3, 2.4, 0);
    lead.add(hand);
    rememberStagePortraitRig(lead, {
      getRawBoneNode: slot => slot === "leftEye" ? left : slot === "rightEye" ? right : null,
    });
    lead.userData.studioShared3dCharacterElementId = source.elementId;
    registerStudioSixPassActor(lead, source);
    const camera = new PerspectiveCamera();
    new Scene().add(camera, lead, group);
    const commit = vi.fn();
    const { result } = setup({
      selectedCustomModel: actor, customModels: [actor], sharedCharacters: [source], captureRef: { current: { camera } },
      primitiveObjectsRef: { current: new Map([[actor.id, group]]) },
      sharedCharacterStatuses: { [source.runtimeKey]: "ready" }, commitSharedCharacterTransform: commit,
      sceneBaseDocument: { camera: { position: [2, 1.5, 2] } },
    });
    const guide = screen.getByTestId("stage-dialogue-eyeline");
    expect(guide.textContent).toContain("화자 → 루미");
    expect(guide.textContent).toContain("0.8°");
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(direction(result()).angleTo(new Vector3(0, 1.4489 - 1.4345, 1.05))).toBeLessThan(0.004);
    expect(commit).not.toHaveBeenCalled();
    expect(lead.position.toArray()).toEqual([0, 0, 1.05]);
    expect(group.scale.toArray()).toEqual(actor.scale);
  });

  it("부모 회전과 비균일 배율이 달라도 원래 모델의 축으로 시선을 맞춘다", () => {
    const root = rig(0, 0, 1.2);
    addEyes(root, 1.4);
    root.scale.set(1.5, 0.77, 1.15);
    const parent = new Group();
    parent.rotation.y = 0.17;
    parent.add(root);
    const other = rig(1, 2, 1.4);
    addEyes(other, 1.65);
    const { result } = setup({ primitiveObjectsRef: { current: new Map([[speaker.id, root], [listener.id, other]]) } });
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    const target = other.localToWorld(new Vector3(0, 1.65, 0.04));
    const from = root.localToWorld(new Vector3(0, 1.4, 0.04));
    expect(direction(result()).transformDirection(root.matrixWorld).angleTo(target.sub(from))).toBeLessThan(0.004);
    expect(root.scale.toArray()).toEqual([1.5, 0.77, 1.15]);
  });

  it("두 사람 중 조절할 배역만 바꾸면 시선 안내의 방향만 뒤집고 카메라 기준은 유지한다", () => {
    const a = rig(0, 0, 1.2), b = rig(0, 2, 1.5);
    addEyes(a, 1.4);
    addEyes(b, 1.7);
    const unselected = { ...listener, id: "zzz", name: "조연" };
    const view = (selected: typeof speaker) => {
      const h: Host = {
        selectedCustomModel: selected, customModels: [unselected, speaker, listener], selectedIds: new Set([selected.id]),
        genericModelClassifications: new Map([[speaker.modelId, "character"], [listener.modelId, "character"]]),
        selectedModelJoints: [{ key: "head", name: "Head" }], updateCustomModelPose: vi.fn(),
        primitiveObjectsRef: { current: new Map([[speaker.id, a], [listener.id, b], [unselected.id, rig(2, 1, 0.5)]]) },
        sceneBaseDocument: { camera: { position: [2, 1.5, 2] } },
      };
      return <MemoryRouter><ShotSection h={h} /></MemoryRouter>;
    };
    const { rerender } = render(view(speaker));
    const guide = () => screen.getByTestId("stage-dialogue-eyeline").textContent;
    expect(guide()).toContain("화자 → 상대");
    expect(guide()).toContain("+8.5°");
    fireEvent.click(screen.getByRole("button", { name: "180도 시선축 비교 기준" }));
    rerender(view(listener));
    expect(guide()).toContain("상대 → 화자");
    expect(guide()).toContain("-8.5°");
    expect(guide()).toContain("시선축 유지");
  });

  it.each([{ models: [speaker] }, { models: [speaker, listener] }])("한 명만 준비되면 대화 각도를 추측하거나 다른 인물에게 적용하지 않는다 (#%#)", ({ models }) => {
    const { update } = setup({ customModels: models, readyCloneIds: new Set([speaker.id]),
      sceneBaseDocument: { camera: { position: [2, 1.5, 2] } } });
    expect(screen.queryByTestId("stage-dialogue-eyeline")).toBeNull();
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(update).not.toHaveBeenCalled();
  });

  it("머리와 눈이 없는 단순 리그는 머리 위로 든 손 대신 목과 골반으로 눈높이를 잡는다", () => {
    const root = rig(0, 0);
    const neck = new Bone(), hips = new Bone();
    neck.name = "Neck";
    neck.position.y = 1.32;
    hips.name = "Hips";
    hips.position.y = 0.82;
    const hand = new Mesh(new BoxGeometry(0.12, 0.2, 0.12));
    hand.position.set(1, 2.5, 0);
    root.add(neck, hips, hand);
    const { result } = setup({
      primitiveObjectsRef: { current: new Map([[speaker.id, root]]) },
      sceneBaseDocument: { camera: { position: [0, 1.47, 2] } },
    });
    fireEvent.click(screen.getByTestId("unified-gaze-camera-btn"));
    expect(direction(result()).angleTo(new Vector3(0, 0, 1))).toBeLessThan(0.004);
  });

  it("렌더링 중인 배역의 월드 행렬을 되돌릴 수 없을 때는 안내와 편집을 중단한다", () => {
    const root = rig(0, 0, 1.3);
    root.scale.y = 0;
    const { update } = setup({
      primitiveObjectsRef: { current: new Map([[speaker.id, root], [listener.id, rig(0, 2, 1.3)]]) },
      sceneBaseDocument: { camera: { position: [2, 1.5, 2] } },
    });
    expect(screen.queryByTestId("stage-dialogue-eyeline")).toBeNull();
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(update).not.toHaveBeenCalled();
  });

  it("연출의 이동 후 카메라를 바라보고 머리 뼈가 없는 모델은 실제 외곽 높이로 보완한다", () => {
    const before = { ...createDefaultStudioBg3dSceneDocument().camera, position: [-3, 1, 2] as const };
    let live: readonly [number, number, number] = before.position;
    const applyCameraPreset = vi.fn(() => { live = [1, 2.15, 3]; });
    const { result } = setup({
      sceneBaseDocument: { camera: before }, applyCameraPreset, updateCameraLens: () => true,
      viewportApiRef: { current: { readFramingState: () => ({ view: { ...before, position: live }, viewportAspect: 1 }) } },
      primitiveObjectsRef: { current: new Map([[speaker.id, rig(0, 0)]]) },
    });
    fireEvent.click(screen.getByTestId("unified-comic-beat-beat-bust-monologue"));
    expect(applyCameraPreset).toHaveBeenCalledWith("front");
    expect(direction(result()).angleTo(new Vector3(1, 2.15 - 1.8, 3))).toBeLessThan(0.004);
  });

  it("모든 연출 버튼의 카메라가 실제 뷰포트에 등록돼 있다", () => {
    for (const beat of STUDIO_STAGE_COMIC_PANEL_BEATS) expect(CAMERA_PRESETS[beat.cameraPresetId]).toBeDefined();
  });

  it("직접 돌린 가슴은 유지하면서 남은 각도만 목과 머리로 보완한다", () => {
    const chest = { jointKey: "chest", rotationOffset: [0, Math.sin(0.17), 0, Math.cos(0.17)] as const };
    const posed = { ...speaker, pose: { ...speaker.pose, joints: [...manual, chest] } };
    const { result } = setup({
      selectedCustomModel: posed, customModels: [posed, listener],
      selectedModelJoints: [
        { key: "head", name: "Head" }, { key: "neck", name: "Neck" }, { key: "chest", name: "Chest" },
      ],
      sceneBaseDocument: { camera: { position: [1, 1.8, 3] } },
    });
    fireEvent.click(screen.getByTestId("unified-gaze-camera-btn"));
    const pose = result();
    expect(pose.joints).toContainEqual(chest);
    expect(direction(pose).angleTo(new Vector3(1, 1.8 - 1.53, 3))).toBeLessThan(0.004);
  });

  it("카메라 설정이 거절된 연출은 이전 위치로 시선을 바꾸지 않는다", () => {
    const { update } = setup({ updateCameraLens: () => false });
    const button = screen.getByTestId("unified-comic-beat-beat-low-heroic");
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    expect(update).not.toHaveBeenCalled();
  });

  it("머리만 있는 리그도 측정 불가 시 장면에 저장한 카메라를 향해 작은 각도 전체를 돌린다", () => {
    const { result } = setup({
      selectedModelJoints: [{ key: "head", name: "J_Bip_C_Head" }],
      sceneBaseDocument: { camera: { position: [1, 1.8, 3] } },
    });
    fireEvent.click(screen.getByTestId("unified-gaze-camera-btn"));
    expect(direction(result()).angleTo(new Vector3(1, 1.8 - 1.53, 3))).toBeLessThan(0.004);
  });

  it.each([
    { frozenCut: true },
    { selectedCustomModel: { ...speaker, locked: true } },
    { readyCloneIds: new Set([speaker.id]) },
    { selectedModelJoints: [{ key: "foot", name: "J_Bip_L_Foot" }] },
    { selectedIdsRef: { current: new Set([listener.id]) } },
    { getCustomModels: () => [speaker, { ...listener, modelId: "replacement" }] },
  ])("잠금·미지원·상대 교체 중에는 시선을 적용하지 않는다 (#%#)", options => {
    const { update } = setup(options);
    fireEvent.click(screen.getByTestId("unified-gaze-partner-btn"));
    expect(update).not.toHaveBeenCalled();
  });
});

it("전문가 구도에서 인물용 밝기만 한 번 반영하고 물리 재생 중에는 조절을 잠근다", () => {
  const environment = { assetId: "konigsallee" as const, source: "hdri" as const, intensity: 1, rotationDegrees: 75, useAsBackground: false };
  const lighting = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.lighting, environment };
  const { h } = stageHost({
    sceneBaseDocument: { lighting }, updateLightingSettings: vi.fn(), finishLtDocumentGesture: vi.fn(), applyCameraPreset: vi.fn(),
  });
  const { rerender } = render(<MemoryRouter><ShotSection h={h} /></MemoryRouter>);
  fireEvent.click(screen.getByTestId("bg3d-hdri-portrait-intensity"));
  expect(h.updateLightingSettings).toHaveBeenCalledExactlyOnceWith({ environment: { ...environment, intensity: 0.45 } });
  expect(h.finishLtDocumentGesture).toHaveBeenCalledOnce();
  expect(h.applyCameraPreset).not.toHaveBeenCalled();
  rerender(<MemoryRouter><ShotSection h={{ ...h, physicsInteractionLocked: true }} /></MemoryRouter>);
  expect(screen.getByTestId("bg3d-hdri-map-procedural").hasAttribute("disabled")).toBe(true);
  rerender(<MemoryRouter><ShotSection h={{ ...h, immersiveSceneActive: true }} /></MemoryRouter>);
  expect(screen.queryByTestId("bg3d-hdri-environment-controls")).toBeNull();
});
