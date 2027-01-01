// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Bone } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioStageShotIntents } from "./StudioStageShotIntents";
import { useStageDialoguePair } from "./useStageDialoguePair";
import { createHost, geometryPort } from "./studio-bg3d-assistant-test-host";
import * as heldPortrait from "./studio-bg3d-held-portrait";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import type { StageActorFraming } from "./StudioStageDialogueShots";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StudioBg3dSceneAssistantHost as Host } from "./studio-bg3d-assistant-host";
import type { StageShotIntentId } from "./studio-stage-shot-intents";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => null }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const button = (name: string) => within(screen.getByTestId("stage-shot-intents")).getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const open = () => click("상황별 동작과 구도");
const jointNames = ["Hips", "Spine", "LeftArm", "RightArm", "LeftForeArm", "RightForeArm", "LeftHand", "RightHand", "Head"];
function fixture(pair = false) {
  const lead = { id: "lead", modelId: "stage-role", name: "민아", position: [21, 0, 0] as const,
    morph: { enabled: true, weight: 1, targets: [{ targetKey: "smile", weightOffset: 0.8 }] } };
  const partner = { ...lead, id: "partner", name: "정우", position: [24, 0, 0] as const };
  const actors = pair ? [lead, partner] : [lead];
  const geometry = geometryPort(...actors.map(model => model.id));
  for (const model of actors) {
    const root = geometry.primitiveObjectsRef.current.get(model.id);
    if (!root) throw new Error("촬영할 인물 필요");
    root.position.set(model.position[0], 1.5, 0);
    const bones = new Map<string, Bone>();
    for (const [key, x, y] of [["head", 0, 1.2], ["leftHand", -0.6, 0.2], ["rightHand", 0.6, 0.4]] as const) {
      const bone = new Bone();
      bone.position.set(x, y, 0); root.add(bone); bones.set(key, bone);
    }
    rememberStagePortraitRig(root, { getRawBoneNode: key => bones.get(key) ?? null });
    root.updateMatrixWorld(true);
  }
  const pose = vi.fn((_id: string, _patch: Parameters<NonNullable<Host["updateCustomModelPose"]>>[1]) => true);
  const lens = vi.fn<NonNullable<Host["updateCameraLens"]>>(() => true);
  const h = createHost({ ...geometry, selectedIds: new Set([lead.id]), selectedCustomModel: lead, customModels: actors,
    selectSceneEntity: vi.fn(), readyCloneIds: new Set(actors.map(item => item.id)), updateCustomModelPose: pose, updateCameraLens: lens,
    updateCustomModelMorph: vi.fn(), saveDialogueSequence: vi.fn(() => true), genericModelClassifications: new Map([[lead.modelId, "character"]]),
    selectedModelJoints: jointNames.map(key => ({ key, name: "mixamorig:" + key })) });
  return { h, pose, lens, lead, partner, geometry };
}

function mount(h: Host, recommended?: StageShotIntentId) {
  const onApplied = vi.fn<(framing: StageActorFraming) => void>(), onIntentChange = vi.fn();
  function Panel() {
    const dialoguePair = useStageDialoguePair(h);
    return <StudioStageShotIntents h={h} busy={false} dialoguePair={dialoguePair} recommended={recommended}
      onApplied={onApplied} onIntentChange={onIntentChange} />;
  }
  const { rerender } = render(<Panel />);
  open();
  return { onApplied, onIntentChange, refresh: () => rerender(<Panel />) };
}

describe("상황별 동작과 구도", () => {
  it("지문은 닫을 때 지우고 추천이나 수동 선택은 적용하기 전까지 인물과 카메라를 바꾸지 않는다", () => {
    const { h, pose, lens } = fixture();
    const { onIntentChange, onApplied } = mount(h, "resolve");
    const note = () => screen.getByRole("textbox", { name: "대사나 지문 한 줄" });
    fireEvent.change(note(), { target: { value: "주인공이 편지를 내민다." } });
    fireEvent.keyDown(note(), { key: "Enter", isComposing: true });
    expect(button("결심").getAttribute("aria-pressed")).toBe("true");
    expect(onIntentChange).not.toHaveBeenCalled();
    click("추천 선택 · 물건 보여 주기");
    expect(onIntentChange).toHaveBeenCalledWith("showObject");
    expect(button("물건 보여 주기").getAttribute("aria-pressed")).toBe("true");
    click("깜짝 놀람");
    fireEvent.change(note(), { target: { value: "그는 대화를 시작한다." } });
    expect(button("깜짝 놀람").getAttribute("aria-pressed")).toBe("true");
    open();
    expect(screen.queryByRole("textbox")).toBeNull();
    open();
    expect(note().getAttribute("value")).toBe("");
    expect(lens).not.toHaveBeenCalled();
    expect(pose).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it("배치와 구도에서 같은 추천을 열 수 있고 대화 세 컷 저장은 별도 동작으로 유지한다", () => {
    const { h, pose, lens } = fixture(true);
    render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
    open(); click("결심");
    expect(button("결심").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" })).getByRole("button", { name: "3. 구도 잡기" }));
    open(); click("대화 시작"); click("구도만 적용");
    expect(lens).toHaveBeenCalledOnce();
    expect(pose).not.toHaveBeenCalled();
    expect(h.saveDialogueSequence).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "대화 3컷 저장" })).toBeTruthy();
  });

  it("구도 단계에서 상황 추천과 원고 카메라를 각각 유지하고 다른 원고에서 함께 초기화한다", () => {
    const { h } = fixture(true);
    const initial = { ...h, sharedStageSessionScopeKey: "page-a", cutDocumentKey: "document-a" };
    const error = vi.spyOn(console, "error");
    const workspace = (host: Host) => <StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />;
    const { rerender } = render(workspace(initial));
    fireEvent.click(within(screen.getByRole("navigation", { name: "장면 제작 단계" })).getByRole("button", { name: "3. 구도 잡기" }));

    const intents = screen.getByTestId("stage-shot-intents");
    const artwork = screen.getByTestId("stage-artwork-camera");
    open();
    rerender(workspace({ ...initial }));
    expect(screen.getByTestId("stage-shot-intents")).toBe(intents);
    expect(screen.getByTestId("stage-artwork-camera")).toBe(artwork);
    expect(button("상황별 동작과 구도").getAttribute("aria-expanded")).toBe("true");

    rerender(workspace({ ...initial, sharedStageSessionScopeKey: "page-b", cutDocumentKey: "document-b" }));
    expect(screen.getByTestId("stage-shot-intents")).not.toBe(intents);
    expect(screen.getByTestId("stage-artwork-camera")).not.toBe(artwork);
    expect(button("상황별 동작과 구도").getAttribute("aria-expanded")).toBe("false");
    expect(error.mock.calls.filter(([message]) => String(message).includes("Encountered two children with the same key"))).toEqual([]);
  });

  it("추천을 고르기만 하면 원고가 바뀌지 않고 구도만 적용하면 원점에서 먼 실제 배우를 담는다", () => {
    const { h, lead, pose, lens } = fixture();
    const { onApplied, onIntentChange } = mount({ ...h, modelLibrary: [{ id: lead.modelId, name: "기본 인물", canUse: true,
      thumbnail: null, contentHash: "sha256:" + webtoonStageModel("sian", "mobile").sha256 }] }, "surprise");
    expect(button("깜짝 놀람").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("stage-shot-intents").querySelector("img")?.getAttribute("src")).toContain("/poses/sian.webp");
    click("물건 보여 주기");
    expect(onIntentChange).toHaveBeenCalledWith("showObject");
    expect(onApplied).not.toHaveBeenCalled();
    expect(lens).not.toHaveBeenCalled();
    click("구도만 적용");
    expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ choice: "hands" }));
    expect(onApplied.mock.calls[0]?.[0].view.target[0]).toBeGreaterThan(18);
    expect(h.applyCameraPreset).not.toHaveBeenCalled();
    expect(h.updateCustomModelMorph).not.toHaveBeenCalled();
    expect(pose).not.toHaveBeenCalled();
  });

  it("두 배역 중 선택한 사람만 연기시키고, 화면에서 바뀐 위치를 두 번째 명령으로 측정한다", () => {
    const { h, lead, partner, pose, lens, geometry } = fixture(true);
    const { onApplied } = mount({ ...h, selectedCustomModel: partner, selectedIds: new Set([partner.id]) });
    click("결심"); click("동작까지");
    expect(button("2. 구도 맞추기")).toHaveProperty("disabled", true);
    button("1. 동작 적용").focus();
    click("1. 동작 적용");
    expect(document.activeElement).toBe(screen.getByRole("group", { name: "동작과 구도 적용 순서" }));
    expect(pose).toHaveBeenCalledOnce();
    expect(pose.mock.calls[0]?.[0]).toBe(partner.id);
    const custom = { jointKey: "Coat", rotationOffset: [0, 0, 0, 1] as const };
    expect(pose.mock.calls[0]?.[1]({ joints: [custom] }).joints).toContainEqual(custom);
    expect(h.updateCustomModelMorph).not.toHaveBeenCalled();
    expect(h.updateCustomModelTransform).toBeUndefined();
    expect(lead.morph.targets[0]?.weightOffset).toBe(0.8);
    expect(lens).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    geometry.primitiveObjectsRef.current.get(partner.id)?.position.set(28, 1.5, 0);
    click("2. 구도 맞추기");
    expect(document.activeElement).toBe(button("동작까지"));
    expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ choice: "speakerB" }));
    expect(onApplied.mock.calls[0]?.[0].view.target[0]).toBeGreaterThan(26);
  });

  it("동작 거절은 카메라로 넘어가지 않고 구도 거절은 동작을 반복하지 않고 다시 시도한다", () => {
    const { h, pose, lens } = fixture();
    const { onApplied } = mount(h);
    pose.mockReturnValueOnce(false);
    click("동작까지"); click("1. 동작 적용");
    expect(screen.getByText(/동작이 바뀌지 않았어요/)).toBeTruthy();
    expect(button("2. 구도 맞추기")).toHaveProperty("disabled", true);
    expect(lens).not.toHaveBeenCalled();
    click("1. 동작 적용");
    lens.mockReturnValueOnce(false);
    click("2. 구도 맞추기");
    expect(screen.getByText(/적용한 동작은 그대로예요/)).toBeTruthy();
    expect(onApplied).not.toHaveBeenCalled();
    click("2. 구도 맞추기");
    expect(onApplied).toHaveBeenCalledOnce();
    expect(pose).toHaveBeenCalledTimes(2);
  });

  it("동작 적용 후 다른 자세로 돌아갔다면 이전 안내로 카메라를 움직이지 않는다", () => {
    const { h, lead, lens } = fixture();
    let pose: typeof lead & { pose?: { enabled: boolean; weight: number; joints: [] } } = lead;
    const { onApplied } = mount({ ...h, getCustomModels: () => [pose] });
    click("동작까지"); click("1. 동작 적용");
    pose = { ...lead, pose: { enabled: true, weight: 1, joints: [] } };
    click("2. 구도 맞추기");
    expect(lens).not.toHaveBeenCalled();
    expect(onApplied).not.toHaveBeenCalled();
    expect(screen.getByText(/자세가 바뀌었어요/)).toBeTruthy();
  });

  it("동작을 바꾼 뒤 손에 소품을 들면 이전 단계 안내를 닫고 구도만 바꿀 수 있다", () => {
    const { h, lead, pose, lens } = fixture();
    const held = { id: "cup", modelId: "cup", parentId: lead.id, handGrip: { side: "right" as const } };
    let carrying = false;
    const { refresh } = mount({ ...h, getCustomModels: () => carrying ? [lead, held] : [lead] });
    click("동작까지"); click("1. 동작 적용");
    expect(screen.getByText(/동작만 적용했어요/)).toBeTruthy();
    carrying = true;
    refresh();
    expect(screen.queryByText(/동작만 적용했어요/)).toBeNull();
    expect(screen.getByText(/손에 든 소품을 유지해요/)).toBeTruthy();
    click("구도만 적용");
    expect(pose).toHaveBeenCalledOnce();
    expect(lens).toHaveBeenCalledOnce();
  });

  it("대화 상대의 손 구도도 손목을 넘어선 소품의 실제 경계까지 포함한다", () => {
    const { h, partner } = fixture(true);
    const measure = vi.spyOn(heldPortrait, "measureHeldPortrait").mockReturnValue({
      bounds: { min: [23, 1, -0.5], max: [29, 3, 0.5] }, eyes: [24, 2.6, 0], front: null, yaw: 0, props: [],
    });
    const { onApplied } = mount({ ...h, selectedCustomModel: partner, selectedIds: new Set([partner.id]) }, "showObject");
    click("구도만 적용");
    expect(measure).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ model: partner }), expect.anything(), expect.anything());
    expect(onApplied.mock.calls[0]?.[0].choice).toBe("handsB");
    expect(onApplied.mock.calls[0]?.[0].view.target[0]).toBeCloseTo(26);
  });

  it("손에 소품을 든 인물에게는 구도만 제공하고 손과 소품을 건드리지 않는다", () => {
    const { h, lead, pose } = fixture();
    const held = { id: "cup", modelId: "cup", parentId: lead.id, handGrip: { side: "right" as const } };
    const { onApplied } = mount({ ...h, customModels: [lead, held] }, "showObject");
    expect(screen.getByText(/손에 든 소품을 유지해요/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "동작까지" })).toBeNull();
    click("구도만 적용");
    expect(onApplied).toHaveBeenCalledWith(expect.objectContaining({ choice: "hands" }));
    expect(pose).not.toHaveBeenCalled();
    expect(held.parentId).toBe(lead.id);
  });
});
