// @vitest-environment jsdom
import { BoxGeometry, Mesh } from "three";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { createStudioShared3dSceneSession, type StudioShared3dCharacterTransformCommitHandler } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { readAssistantHostSnapshot } from "./studio-bg3d-assistant-host";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults } from "./studio-bg3d-scene-document";
import { STAGE_FACE_CHANNELS } from "./studio-stage-face-binding";
import type { StageFormation } from "./studio-stage-formation";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";
import { StudioStageDialogueShots } from "./StudioStageDialogueShots";
import { useStageDialoguePair } from "./useStageDialoguePair";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { SceneAssistantArrangeStep } from "./StudioBg3dSceneAssistantArrangeStep";
import type { StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";

afterEach(cleanup);

function arrangeHost(overrides: Partial<StudioBg3dSceneAssistantHost>): StudioBg3dSceneAssistantHost {
  return {
    open: true,
    addSceneTemplate: vi.fn(),
    addCustomModelToScene: vi.fn(),
    addPrimitive: vi.fn(),
    applyCameraPreset: vi.fn(),
    zoomCameraBy: vi.fn(),
    setTransformMode: vi.fn(),
    setLineArtPreview: vi.fn(),
    updateLtStyle: vi.fn(),
    groundSelectedEntity: vi.fn(),
    focusSelectedEntity: vi.fn(),
    duplicateSelected: vi.fn(),
    deleteSelected: vi.fn(),
    handleSaveToLibrary: vi.fn(),
    handleInsert: vi.fn(),
    setActivePanelTab: vi.fn(),
    setModelsPanelActivated: vi.fn(),
    setViewEditorSection: vi.fn(),
    setLtEditorSection: vi.fn(),
    updateCustomModelTransform: vi.fn(),
    commitStageFormation: vi.fn(() => true),
    updateCustomModelPose: vi.fn(),
    selectedModelJoints: [{ key: "arm", name: "mixamorig:LeftArm" }],
    ...overrides,
  };
}

function arrangeStep(h: StudioBg3dSceneAssistantHost) {
  return (
    <SceneAssistantArrangeStep
      h={h}
      selectedCount={1}
      objectCount={h.customModels?.length ?? 0}
      placementActive={false}
      busy={false}
      onReturnToChoose={vi.fn()}
    />
  );
}

describe("장면 도우미에서 캐릭터 배치", () => {
  it("두 인물을 함께 옮기다가 먼저 고른 한 명의 편집으로 돌아온다", () => {
    const people = [
      { id: "lead", modelId: "figure", name: "포즈 인형" },
      { id: "partner", modelId: "other", name: "상대 인형" },
    ];
    const select = vi.fn(), selectOne = vi.fn();
    const h = arrangeHost({
      customModels: people, selectedCustomModel: people[1], selectedIds: new Set(["partner"]),
      genericModelClassifications: new Map(people.map(person => [person.modelId, "character"])),
      setSelectedIds: select, selectSceneEntity: selectOne, nudgeSceneSelection: vi.fn(),
    });
    const view = render(arrangeStep(h));
    fireEvent.click(screen.getByRole("button", { name: "둘 함께 선택" }));
    expect(select.mock.calls).toHaveLength(1);
    expect([...select.mock.calls[0][0]]).toEqual(["partner", "lead"]);
    const together = { ...h, selectedCustomModel: null, selectedIds: new Set(["partner", "lead"]) };
    view.rerender(<SceneAssistantArrangeStep h={together} selectedCount={2} objectCount={2}
      placementActive={false} busy={false} onReturnToChoose={vi.fn()} />);
    expect(screen.getByRole("heading", { name: /2개 함께 조정/u })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "한 명만 선택" }));
    expect(selectOne).toHaveBeenCalledWith("partner", false);
    for (const change of [{ locked: true }, { parentId: "prop" }, { visible: false }]) {
      view.rerender(arrangeStep({ ...h, customModels: [{ ...people[0], ...change }, people[1]] }));
      expect(screen.queryByRole("button", { name: "둘 함께 선택" })).toBeNull();
    }
    view.rerender(arrangeStep({ ...h, customModels: [...people, { ...people[0], id: "third" }] }));
    expect(screen.queryByRole("button", { name: "둘 함께 선택" })).toBeNull();
    expect(screen.getByRole("button", { name: "여러 개 선택" })).toBeTruthy();
  });

  it("간편 편집에서 뼈가 없는 인형의 원본이 준비되면 선택한 자리에 배역을 입힌다", async () => {
    const { selection, model } = await loadStageDrawing();
    const h = arrangeHost({ ...selection, selectedModelJoints: [], customModels: [model] });
    const waiting = { ...h, selectedModelCacheEntry: null };
    const recast = vi.fn();
    const step = (host: StudioBg3dSceneAssistantHost) => <SceneAssistantArrangeStep h={host} selectedCount={1} objectCount={1}
      placementActive={false} busy={false} onRecast={recast} onReturnToChoose={vi.fn()} />;
    const view = render(step(waiting));
    expect(screen.queryByRole("button", { name: "배역 입히기" })).toBeNull();
    expect(readAssistantHostSnapshot(h)).not.toBe(readAssistantHostSnapshot(waiting));
    view.rerender(step(h));
    fireEvent.click(screen.getByRole("button", { name: "배역 입히기" }));
    fireEvent.click(screen.getByRole("button", { name: /배역 입히기 서윤/u }));
    expect(recast).toHaveBeenCalledExactlyOnceWith([{ entry: expect.objectContaining({ labelKo: "서윤" }), replaceActorId: model.id }]);
  });

  it("간편 편집에서도 실제 표정만 제공하고 장면 복원과 인물 교체를 따라간다", () => {
    const model = { id: "lead", modelId: "actor", name: "주연" };
    const update = vi.fn<NonNullable<StudioBg3dSceneAssistantHost["updateCustomModelMorph"]>>(() => true);
    const finish = vi.fn();
    const h = arrangeHost({
      selectedIds: new Set([model.id]), selectedCustomModel: model, customModels: [model],
      genericModelClassifications: new Map([[model.modelId, "character"]]),
      selectedModelJoints: [], updateCustomModelPose: undefined,
      selectedModelMorphTargets: [{ key: "smile", name: "joy" }, { key: "eyes", name: "blink" }],
      updateCustomModelMorph: update, finishStageFaceGesture: finish,
    });
    const view = render(arrangeStep(h));
    const face = () => within(screen.getByRole("group", { name: "얼굴 표정" }));
    const smile = () => face().getByRole("button", { name: "밝은 미소" });
    const neutral = () => face().getByRole("button", { name: "평온·기본" });
    expect(neutral().getAttribute("aria-pressed")).toBe("true");
    expect(face().queryByRole("button", { name: "분노·단호" })).toBeNull();
    fireEvent.click(smile());
    expect(update).toHaveBeenLastCalledWith(model.id, expect.any(Function), "expression");
    const smiling = { ...model, morph: { enabled: true, weight: 1, targets: [{ targetKey: "smile", weightOffset: 0.85 }] } };
    view.rerender(arrangeStep({ ...h, selectedCustomModel: smiling, customModels: [smiling] }));
    expect(smile().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(face().getByText("부위별 표정 조절"));
    const slider = face().getByTestId("unified-expr-slider-bothEyes");
    fireEvent.pointerDown(slider, { pointerId: 1, button: 0 });
    fireEvent.change(slider, { target: { value: "0.55" } });
    expect(update).toHaveBeenLastCalledWith(model.id, expect.any(Function), "expression-drag");
    fireEvent.pointerUp(slider, { pointerId: 1 });
    expect(finish).toHaveBeenCalledExactlyOnceWith(model.id);
    view.rerender(arrangeStep(h));
    expect(neutral().getAttribute("aria-pressed")).toBe("true");
    view.rerender(arrangeStep({ ...h, frozenCut: true }));
    expect(smile().hasAttribute("disabled")).toBe(true);
    view.rerender(arrangeStep({ ...h, selectedModelMorphTargets: [{ key: "coat", name: "Coat" }] }));
    expect(screen.queryByTestId("unified-face-controls")).toBeNull();
    view.rerender(arrangeStep({ ...h, selectedCustomModel: { ...model, locked: true } }));
    expect(screen.queryByTestId("unified-face-controls")).toBeNull();
  });

  it("표정 그림은 같은 이름의 임의 파일에 쓰지 않고 지원하는 표정과 선택한 인물에 맞춘다", () => {
    const model = { id: "lead", modelId: "cast", name: "시안" };
    const forActor = (name?: "sian" | "minjun", libraryName = "내 배역") => arrangeStep(arrangeHost({
      selectedIds: new Set([model.id]), selectedCustomModel: model, customModels: [model],
      genericModelClassifications: new Map([[model.modelId, "character"]]),
      modelLibrary: [{ id: model.modelId, name: libraryName, canUse: true, thumbnail: null,
        contentHash: name && "sha256:" + webtoonStageModel(name, "mobile").sha256 }],
      selectedModelJoints: [], updateCustomModelPose: undefined, updateCustomModelMorph: vi.fn(() => true),
      selectedModelMorphTargets: STAGE_FACE_CHANNELS.slice(0, name === "minjun" ? 2 : 4)
        .map((channel, i) => ({ key: "mesh-0:target-" + i, name: channel })),
    }));
    const view = render(forActor());
    const panel = () => screen.getByRole("group", { name: "얼굴 표정" });
    const photos = () => Array.from(panel().querySelectorAll("img"));
    expect(photos()).toHaveLength(0);
    view.rerender(forActor("sian"));
    const buttons = within(panel()).getAllByRole("button");
    expect(buttons.map(el => el.textContent)).toEqual(["평온·기본", "밝은 미소", "단호하게", "시무룩"]);
    expect(photos().map(img => img.getAttribute("src"))).toEqual(Array(4).fill("/assets/3d/webtoon-scenes/expressions/sian.webp"));
    expect(photos().map(img => Number.parseInt(img.style.left))).toEqual([0, -100, -200, -300]);
    expect(within(panel()).getByTestId("unified-expr-slider-mouth").getAttribute("step")).toBe("0.01");
    fireEvent.error(photos()[2]);
    expect(photos()).toHaveLength(0);
    expect(within(panel()).getByRole("button", { name: "단호하게" }).hasAttribute("disabled")).toBe(false);
    view.rerender(forActor("minjun", "시안"));
    expect(screen.queryByTestId("unified-face-controls")).toBeNull();
    view.rerender(forActor("minjun"));
    expect(photos().map(img => img.getAttribute("src"))).toEqual(Array(3).fill("/assets/3d/webtoon-scenes/expressions/minjun.webp"));
    expect(photos()[2].style.width).toBe("300%");
    expect(within(panel()).queryByRole("button", { name: "단호하게" })).toBeNull();
  });

  it("표시명과 관계없이 선택한 파일의 포즈를 보여 주고 소품을 든 팔의 원래 연기를 표시한다", () => {
    const model = { id: "actor", modelId: "storage", name: "주연" };
    const library = (contentHash?: string) => [{ id: model.modelId, name: contentHash ? "내 배역" : "시안", canUse: true, thumbnail: null, contentHash }];
    const apply = vi.fn<NonNullable<StudioBg3dSceneAssistantHost["updateCustomModelPose"]>>();
    const h = arrangeHost({
      selectedIds: new Set([model.id]), selectedCustomModel: model, customModels: [model],
      selectedModelJoints: ["Hips", "LeftArm", "RightArm", "Head"].map(name => ({ key: name, name: "mixamorig:" + name })),
      updateCustomModelPose: apply, genericModelClassifications: new Map([[model.modelId, "character"]]),
      modelLibrary: library("sha256:" + webtoonStageModel("sian", "mobile").sha256),
    });
    const view = render(arrangeStep(h));
    const cards = () => screen.getByRole("region", { name: "선택 캐릭터 빠른 연기 포즈" });
    const gesture = () => within(cards()).getByRole("button", { name: "자연스러운 대화" });
    const poses = within(cards()).getAllByRole("button", { pressed: false });
    expect(poses).toHaveLength(8);
    const src = "/assets/3d/webtoon-scenes/poses/sian.webp";
    expect(poses.map(button => button.querySelector("img")?.getAttribute("src"))).toEqual(Array(8).fill(src));
    const motion = within(cards()).getByTestId("stage-motion-picker");
    fireEvent.click(within(motion).getByText("그림이나 동작 파일에서 자세 가져오기", { selector: "summary" }));
    expect(motion.hasAttribute("open")).toBe(true);
    expect(within(motion).getByRole("button", { name: "그림 한 장 열기" }).hasAttribute("disabled")).toBe(false);
    expect(within(motion).getByRole("button", { name: "VRMA · BVH 열기" }).hasAttribute("disabled")).toBe(false);
    expect(within(motion).getByLabelText("동작 파일").getAttribute("accept")).toBe(".vrma,.bvh");
    expect(gesture().textContent).toBe("대화");
    expect(gesture().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(gesture());
    const [[id, patch]] = apply.mock.calls;
    expect(id).toBe(model.id);
    const joints = patch({ joints: [] }).joints.map(({ jointKey, rotation }) => ({
      jointKey, rotationOffset: rotation ?? [0, 0, 0, 1] as const,
    }));
    const before = joints.filter(item => item.jointKey === "LeftArm");
    expect(before).toHaveLength(1);
    const holding = { ...model, pose: { enabled: true, weight: 1,
      joints: joints.filter(item => item.jointKey !== "LeftArm") } };
    const cup = { id: "cup", modelId: "drink", parentId: id, handGrip: { side: "left" as const, before } };
    view.rerender(arrangeStep({ ...h, selectedCustomModel: holding, customModels: [holding, cup] }));
    expect(gesture().getAttribute("aria-pressed")).toBe("true");
    view.rerender(arrangeStep(h));
    expect(gesture().getAttribute("aria-pressed")).toBe("false");

    const updated = { ...h, modelLibrary: library("sha256:" + webtoonStageModel("eunha", "desktop").sha256) };
    expect(readAssistantHostSnapshot(updated)).not.toBe(readAssistantHostSnapshot(h));
    view.rerender(arrangeStep(updated));
    expect(gesture().querySelector("img")?.getAttribute("src")).toContain("/poses/eunha.webp");
    fireEvent.error(gesture().querySelector("img")!);
    expect(cards().querySelector("img")).toBeNull();
    expect(gesture().textContent).toBe("자연스러운 대화");
    view.rerender(arrangeStep({ ...h, modelLibrary: library() }));
    expect(cards().querySelector("img")).toBeNull();
    const attached = {
      current: new Map([[model.modelId, { hash: "sha256:" + webtoonStageModel("eunha", "mobile").sha256 }]]),
    };
    view.rerender(arrangeStep({ ...h, modelLibrary: [
      { id: model.modelId, name: "내 배역", canUse: true, thumbnail: null },
    ], attachmentByStorageModelIdRef: attached }));
    expect(cards().querySelector("img")).toBeNull();
    fireEvent.click(gesture());
    expect(apply).toHaveBeenCalledTimes(2);

    const conflict = { ...h, attachmentByStorageModelIdRef: attached };
    expect(readAssistantHostSnapshot(conflict)).not.toBe(readAssistantHostSnapshot(h));
    view.rerender(arrangeStep(conflict));
    expect(screen.queryByRole("region", { name: "선택 캐릭터 빠른 연기 포즈" })).toBeNull();
    expect(apply).toHaveBeenCalledTimes(2);

    const matching = { ...h, attachmentByStorageModelIdRef: {
      current: new Map([[model.modelId, { hash: "sha256:" + webtoonStageModel("sian", "mobile").sha256 }]]),
    } };
    expect(readAssistantHostSnapshot(matching)).not.toBe(readAssistantHostSnapshot(conflict));
    view.rerender(arrangeStep(matching));
    expect(gesture().querySelector("img")?.getAttribute("src")).toBe(src);
    fireEvent.click(gesture());
    expect(apply).toHaveBeenCalledTimes(3);
  });

  it("배역만 잠그면 카메라로 손을 확인할 수 있지만 연기와 배역은 바꾸지 않는다", () => {
    const model = { id: "actor", modelId: "storage", locked: true };
    const h = arrangeHost({
      selectedIds: new Set([model.id]), selectedCustomModel: model, customModels: [model],
      modelLibrary: [{ id: model.modelId, name: "내 배역", canUse: true, thumbnail: null,
        contentHash: "sha256:" + webtoonStageModel("sian", "mobile").sha256 }],
      viewportApiRef: { current: null }, updateCameraLens: vi.fn(),
    });
    const detail = { disabled: false, focus: vi.fn(() => null), restore: null, clear: vi.fn() };
    const step = (host: StudioBg3dSceneAssistantHost) => (
      <SceneAssistantArrangeStep h={host} selectedCount={1} objectCount={1} detail={detail}
        placementActive={false} busy={false} onRecast={vi.fn()} onReturnToChoose={vi.fn()} />
    );
    const view = render(step(h));
    fireEvent.click(screen.getByRole("button", { name: "왼손 크게 보기" }));
    expect(detail.focus).toHaveBeenCalledWith("leftHand");
    expect(screen.queryByRole("button", { name: "자연스러운 대화" })).toBeNull();
    expect(screen.queryByRole("button", { name: /배역 바꾸기/u })).toBeNull();
    view.rerender(step({ ...h, effectivelyVisibleLayerIds: new Set() }));
    expect(screen.queryByRole("group", { name: "선택 인물 확대" })).toBeNull();
  });

  it("준비 상태와 배치 선택이 바뀌어도 손 모양·소품 패널은 하나씩만 남는다", () => {
    const person = { id: "selected", modelId: "actor" };
    const names = ["Left", "Right"].flatMap(side => ["Thumb", "Index", "Middle", "Ring", "Pinky"].flatMap(finger =>
      [1, 2, 3].map(index => "mixamorig:" + side + "Hand" + finger + index)));
    const h = arrangeHost({
      selectSceneEntity: vi.fn(), selectedIds: new Set([person.id]), selectedCustomModel: person,
      customModels: [person], genericModelClassifications: new Map([[person.modelId, "character"]]),
      selectedModelJoints: names.map((name, index) => ({ key: "joint-" + index, name })),
      modelLibrary: [{ id: person.modelId, name: "시안", canUse: true, thumbnail: null,
        contentHash: "sha256:" + webtoonStageModel("sian", "desktop").sha256 }],
      commitStageHandProp: vi.fn(() => true), importMarketplaceModelFiles: vi.fn(async () => true),
    });
    const view = (busy: boolean) => <SceneAssistantArrangeStep h={h} selectedCount={1} objectCount={1}
      placementActive={false} busy={busy} onAddFurniture={vi.fn()} onReturnToChoose={vi.fn()} />;
    const mounted = render(view(false));
    const hands = () => screen.getByRole("button", { name: "손 모양 양손·손가락" });
    fireEvent.click(hands());
    for (const busy of [true, false, true, false]) {
      mounted.rerender(view(busy));
      expect(hands().getAttribute("aria-expanded")).toBe("true");
      expect(screen.getAllByTestId("stage-grip-tools")).toHaveLength(1);
    }
    mounted.rerender(<SceneAssistantArrangeStep h={{ ...h, selectedIds: new Set() }} selectedCount={0}
      objectCount={1} placementActive={false} busy={false} onReturnToChoose={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /손 모양/u })).toBeNull();
    expect(screen.queryByTestId("stage-grip-tools")).toBeNull();
  });

  it.each([1, 2])("원고 인물 %i명만 있는 목록에서도 선택을 해제하고 원하는 인물을 다시 고른다", (count) => {
    const { characters } = createStudioShared3dSceneSession([
      { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument() },
      { elementId: "partner", label: "지후", scene: createStudioVrmSceneDocument() },
    ].slice(0, count));
    const chosen = characters[count - 1];
    if (!chosen) throw new Error("목록에 표시할 원고 인물이 필요합니다.");
    const choose = vi.fn(), clear = vi.fn();
    const view = (active: boolean, busy = false) => <SceneAssistantArrangeStep h={arrangeHost({
      sharedCharacters: characters, selectedIds: new Set<string>(), setSelectedIds: clear,
      setSelectedSharedCharacterElementId: choose, effectiveSelectedSharedCharacter: active ? chosen : null,
      effectiveSelectedSharedCharacterElementId: active ? chosen.elementId : null,
    })} selectedCount={0} objectCount={count} placementActive={false} busy={busy} onReturnToChoose={vi.fn()} />;
    const { rerender } = render(view(true, true));
    const clearButton = () => screen.getByRole("button", { name: "선택 해제" });
    fireEvent.click(clearButton());
    expect(choose).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    rerender(view(true));
    const picker = screen.getByRole("combobox", { name: "장면에서 편집할 물체" });
    expect(picker).toHaveProperty("value", "linked:" + chosen.elementId);
    fireEvent.click(clearButton());
    expect(choose).toHaveBeenCalledWith(null);
    expect(clear).toHaveBeenCalledWith(new Set());
    rerender(view(false));
    expect(picker).toHaveProperty("value", "");
    expect(screen.queryByRole("button", { name: "선택 해제" })).toBeNull();
    fireEvent.change(picker, { target: { value: "linked:" + chosen.elementId } });
    expect(choose).toHaveBeenLastCalledWith(chosen.elementId);
  });

  it("원고 인물을 움직였다 되돌려도 자세 확대는 한 벌만 남는다", () => {
    const detail = { disabled: false, focus: vi.fn(() => null), restore: null, clear: vi.fn() };
    const original = createStudioVrmSceneDocument();
    const step = (x: number) => {
      const { characters } = createStudioShared3dSceneSession([{
        elementId: "lead", label: "루미", scene: original, stageTransform: { position: [x, 0, 0], rotationY: 0 },
      }]);
      const [source] = characters;
      const h = arrangeHost({
        viewportApiRef: { current: null }, updateCameraLens: vi.fn(), selectedIds: new Set(),
        sharedCharacters: characters, sharedCharacterCaptureElementIds: [source.elementId],
        effectiveSelectedSharedCharacter: source, effectiveSelectedSharedCharacterElementId: source.elementId,
        sharedCharacterStatuses: { [source.runtimeKey]: "ready" },
      });
      return <SceneAssistantArrangeStep h={h} selectedCount={0} objectCount={1} detail={detail}
        placementActive={false} busy={false} onReturnToChoose={vi.fn()} />;
    };
    const view = render(step(0));
    for (const x of [0.1, 0.2, 0.1, 0]) {
      view.rerender(step(x));
      expect(screen.getAllByRole("group", { name: "선택 인물 확대" })).toHaveLength(1);
    }
    fireEvent.click(screen.getByRole("button", { name: "오른손 크게 보기" }));
    expect(detail.focus).toHaveBeenCalledExactlyOnceWith("rightHand");
  });

  it("원고 인물을 물체 목록에서 고르고 연결 상태를 확인한 뒤 한 축만 움직인다", () => {
    const { characters } = createStudioShared3dSceneSession([
      { elementId: "lead", label: "루미", scene: createStudioVrmSceneDocument() },
    ]);
    const lead = characters[0];
    const choose = vi.fn(), clear = vi.fn();
    const commit = vi.fn<StudioShared3dCharacterTransformCommitHandler>(() => ({
      ok: false, code: "stale-source", message: "원고를 다시 열어 주세요.",
    }));
    const h = arrangeHost({
      customModels: [{ id: "linked:lead", name: "정류장" }], selectSceneEntity: vi.fn(), setSelectedIds: clear,
      sharedCharacters: characters, sharedCharacterCaptureElementIds: [lead.elementId],
      sharedCharacterStatuses: { [lead.runtimeKey]: "ready" }, setSelectedSharedCharacterElementId: choose,
      commitSharedCharacterTransform: commit, selectedIds: new Set(["linked:lead"]),
    });
    const { rerender } = render(arrangeStep(h));
    const picker = screen.getByRole("combobox", { name: "장면에서 편집할 물체" });
    fireEvent.click(screen.getByRole("button", { name: "다음 물체 선택" }));
    expect(clear).toHaveBeenCalledWith(new Set());
    expect(choose).toHaveBeenCalledWith("lead");
    expect(commit).not.toHaveBeenCalled();
    const selected = { ...h, selectedIds: new Set<string>(), effectiveSelectedSharedCharacter: lead, effectiveSelectedSharedCharacterElementId: "lead" };
    const view = (host: StudioBg3dSceneAssistantHost) => <SceneAssistantArrangeStep h={host} selectedCount={0}
      objectCount={2} placementActive={false} busy={false} onReturnToChoose={vi.fn()} />;
    rerender(view(selected));
    expect(picker).toHaveProperty("value", ":linked:lead");
    expect(screen.getByRole("heading", { name: "루미 · 원고 인물 조정" })).toBeTruthy();
    expect(readAssistantHostSnapshot(h)).not.toBe(readAssistantHostSnapshot(selected));
    fireEvent.click(screen.getByRole("button", { name: "가로 +10 cm" }));
    expect(commit).toHaveBeenCalledWith({
      elementId: "lead", expectedRuntimeKey: lead.runtimeKey, expectedPlacementHash: lead.placementHash,
      transform: { position: [0.1, 0, 0], rotationY: 0 },
    });
    expect(screen.getByRole("status").textContent).toContain("다시 열어");
    fireEvent.click(screen.getByRole("button", { name: "회전 -15°" }));
    expect(commit.mock.calls[1][0].transform.rotationY).toBeCloseTo(-Math.PI / 12);
    for (const blocked of [{ sharedCharacterCaptureElementIds: [] }, { sharedCharacterStatuses: {} },
      { effectiveSelectedSharedCharacter: { ...lead, locked: true } }, { physicsInteractionLocked: true }]) {
      rerender(view({ ...selected, ...blocked }));
      const move = screen.getByRole("button", { name: "깊이 -10 cm" });
      expect(move).toHaveProperty("disabled", true);
      fireEvent.click(move);
    }
    expect(commit).toHaveBeenCalledTimes(2);
  });

  const desk = { id: "desk", modelId: "stage-prop-desk-set" };
  const actor = { id: "actor", modelId: "ts-vrm-hero-v1-romance-female" };

  it("겹쳐서 보이지 않는 모델도 이름과 앞뒤 버튼으로 고르며 선택만 바꾼다", () => {
    const choose = vi.fn();
    const h = arrangeHost({
      selectSceneEntity: choose, selectedIds: new Set([desk.id]), selectedCustomModel: desk,
      customModels: [{ ...desk, name: "식탁" }, { id: "hidden", name: "가린 소품", visible: false }, { ...actor, name: "도진" }],
    });
    render(arrangeStep(h));
    const select = screen.getByRole("combobox", { name: "장면에서 편집할 물체" });
    expect(select).toHaveProperty("value", desk.id);
    expect(screen.queryByRole("option", { name: "가린 소품" })).toBeNull();
    fireEvent.change(select, { target: { value: actor.id } });
    fireEvent.click(screen.getByRole("button", { name: "다음 물체 선택" }));
    fireEvent.click(screen.getByRole("button", { name: "이전 물체 선택" }));
    expect(choose.mock.calls).toEqual([[actor.id, false], [actor.id, false], [actor.id, false]]);
    expect(h.setTransformMode).not.toHaveBeenCalled();
    expect(h.focusSelectedEntity).not.toHaveBeenCalled();
  });

  it("같은 이름의 도형과 모델을 구분하고 목록에서 터치로 선택을 더하거나 뺀다", () => {
    const choose = vi.fn();
    const clear = vi.fn();
    const h = arrangeHost({
      selectSceneEntity: choose, setSelectedIds: clear, selectedIds: new Set(["left"]),
      primitives: [{ id: "right", name: "의자" }, { id: "locked", name: "문", locked: true }],
      customModels: [{ id: "left", name: "의자" }, { id: "occupied", name: "1. 의자" }, { id: "hidden", name: "물통" }],
      effectivelyVisibleLayerIds: new Set(["left", "right", "locked", "occupied"]),
    });
    const view = render(arrangeStep(h));
    const select = within(screen.getByRole("combobox", { name: "장면에서 편집할 물체" }));
    expect(screen.getByRole("heading", { name: "2. 의자 조정" })).toBeTruthy();
    expect(select.getByRole("option", { name: "2. 의자" })).toHaveProperty("value", "left");
    expect(select.getByRole("option", { name: "3. 의자" })).toHaveProperty("value", "right");
    expect(select.queryByRole("option", { name: "물통" })).toBeNull();
    const toggle = screen.getByRole("button", { name: "여러 개 선택" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const left = screen.getByRole("checkbox", { name: "2. 의자" });
    const right = screen.getByRole("checkbox", { name: "3. 의자" });
    expect(left.getAttribute("aria-checked")).toBe("true");
    expect(right.getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("checkbox", { name: "문 · 잠김" })).toHaveProperty("disabled", true);
    fireEvent.click(right);
    const both = { ...h, selectedIds: new Set(["left", "right"]) };
    view.rerender(<SceneAssistantArrangeStep h={both} selectedCount={2} objectCount={5}
      placementActive={false} busy={false} onReturnToChoose={vi.fn()} />);
    expect(right.getAttribute("aria-checked")).toBe("true");
    expect(select.getByRole("option", { name: "2개 선택" })).toHaveProperty("selected", true);
    expect(screen.getByRole("heading", { name: /2개 함께 조정.*2\. 의자 · 3\. 의자/u })).toBeTruthy();
    expect(view.container.querySelector("[data-stage-selection-position]")).toBeNull();
    fireEvent.click(left);
    expect(choose.mock.calls).toEqual([["right", true], ["left", true]]);
    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    expect(clear).toHaveBeenCalledWith(new Set());
    expect(h.deleteSelected).not.toHaveBeenCalled();
  });

  it("조정 제목과 좌표가 선택을 따라가고 숨김·부모 좌표는 장면 위치로 표시하지 않는다", () => {
    const name = "창가의 긴 이름$&" + "노트북".repeat(30);
    const show = (id: string, x: number, hidden = false) => arrangeStep(arrangeHost({
      selectSceneEntity: vi.fn(), selectedIds: new Set([id]), setSelectedIds: vi.fn(),
      customModels: [
        { ...desk, name: "책상", position: [0, 0, 0] },
        { id: "laptop", name, position: [x, 0, 0.13], visible: !hidden },
        { id: "attached", name: "컵", parentId: desk.id, position: [0.5, 0, 0.9] },
      ],
    }));
    const view = render(show("laptop", -0.04));
    const readout = () => view.container.querySelector("[data-stage-selection-position]");
    const picker = screen.getByRole("combobox", { name: "장면에서 편집할 물체" });
    expect(screen.getByRole("heading", { name: name + " 조정" })).toBeTruthy();
    expect(readout()?.textContent).toContain("가로 -4 cm");
    expect(readout()?.textContent).toContain("깊이 13 cm");
    picker.focus();
    view.rerender(show("laptop", -0.14));
    expect(document.activeElement).toBe(picker);
    expect(readout()?.textContent).toContain("가로 -14 cm");
    view.rerender(show("laptop", 0, true));
    expect(readout()).toBeNull();
    expect(screen.queryByRole("heading", { name: name + " 조정" })).toBeNull();
    view.rerender(show("attached", 0));
    expect(screen.getByRole("heading", { name: "컵 조정" })).toBeTruthy();
    expect(readout()).toBeNull();
  });

  it("물체가 숨겨지거나 부모가 잠기면 현재 선택을 일부만 삭제하거나 복제하지 않는다", () => {
    const h = arrangeHost({
      selectSceneEntity: vi.fn(), setSelectedIds: vi.fn(), selectedIds: new Set(["child", "actor"]),
      primitives: [{ id: "parent" }], customModels: [{ id: "child", parentId: "parent" }, actor],
      nudgeSceneSelection: vi.fn(),
    });
    const view = render(<DialogueTools h={h} />);
    const before = readAssistantHostSnapshot(h);
    for (const blocked of [
      { effectivelyVisibleLayerIds: new Set(["actor"]) },
      { primitives: [{ id: "parent", locked: true }] },
      { primitives: [{ id: "parent", visible: false }] },
      { primitives: [] },
    ]) {
      expect(readAssistantHostSnapshot({ ...h, ...blocked })).not.toBe(before);
      view.rerender(<DialogueTools h={{ ...h, ...blocked }} />);
      expect(screen.queryByText(/조금씩 이동/u)).toBeNull();
      for (const name of ["복제", "삭제", "바닥에 놓기"]) {
        const button = screen.getByRole("button", { name });
        expect(button).toHaveProperty("disabled", true);
        fireEvent.click(button);
      }
    }
    expect(h.duplicateSelected).not.toHaveBeenCalled();
    expect(h.deleteSelected).not.toHaveBeenCalled();
    expect(h.groundSelectedEntity).not.toHaveBeenCalled();
  });

  it("장면 물체는 원고 인물과 같은 간격으로 이동하고 선택 중 드래그가 시작되면 중단한다", () => {
    const move = vi.fn();
    const node = { id: "shape", position: [0.3, 0, -1] as const, rotation: [0, 0, 0] as const };
    const h = arrangeHost({ nudgeSceneSelection: move, selectedIds: new Set([node.id]), primitives: [node] });
    const view = render(arrangeStep(h));
    fireEvent.click(screen.getByText(/조금씩 이동/u));
    expect(screen.getByText("30 cm")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "가로 +10 cm" }));
    fireEvent.click(screen.getByRole("button", { name: "회전 -15°" }));
    expect(move.mock.calls).toEqual([["x", 1], ["turn", -1]]);
    view.rerender(arrangeStep({ ...h, isTransforming: true }));
    expect(screen.getByRole("button", { name: "깊이 +10 cm" })).toHaveProperty("disabled", true);
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("손의 소품까지 고르면 인물 좌표를 표시하고, 소품을 분리한 직후에는 수치 이동을 취소한다", () => {
    const lead = { id: "lead", modelId: "stage-vrm-lumi", position: [0.3, 0, 0] as const, rotation: [0, 0, 0] as const };
    const cup = { id: "cup", modelId: "cup-file" };
    const held = { ...cup, parentId: lead.id, handGrip: { side: "left" as const } };
    const move = vi.fn();
    let attached = true;
    const h = arrangeHost({
      customModels: [lead, held], selectedIds: new Set([lead.id, cup.id]), nudgeSceneSelection: move,
      getCustomModels: () => [lead, attached ? held : cup],
    });
    render(<DialogueTools h={h} />);
    fireEvent.click(screen.getByText(/조금씩 이동/u));
    expect(screen.getByText("30 cm")).toBeTruthy();
    expect(screen.getByText(/손에 든 소품은 인물과 함께/)).toBeTruthy();
    const button = screen.getByRole("button", { name: "가로 -10 cm" });
    fireEvent.click(button);
    expect(move).toHaveBeenCalledExactlyOnceWith("x", -1);
    attached = false;
    fireEvent.click(button);
    expect(move).toHaveBeenCalledOnce();
    expect(screen.getByText(/배치가 바뀌었어요/u)).toBeTruthy();
  });

  it("손에 든 소품은 수치 이동과 회전을 막고 한영 분리 방법을 안내한다", () => {
    const move = vi.fn();
    const cup = { id: "cup", name: "컵", modelId: "cup-file" };
    const held = { ...cup, parentId: actor.id, handGrip: { side: "left" as const, before: [] } };
    const h = arrangeHost({ nudgeSceneSelection: move, selectedIds: new Set([cup.id]),
      customModels: [actor, held], selectedCustomModel: held });
    const view = render(arrangeStep(h));
    fireEvent.click(screen.getByText(/조금씩 이동/u));
    expect(screen.getByText(/손에서 분리/u)).toBeTruthy();
    for (const name of ["가로 +10 cm", "깊이 -10 cm", "회전 +15°"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveProperty("disabled", true);
      fireEvent.click(button);
    }
    expect(move).not.toHaveBeenCalled();
    const { lang, setLang } = useI18n.getState();
    try {
      act(() => setLang("en"));
      expect(screen.getByText(/Detach from hand/u)).toBeTruthy();
    } finally {
      act(() => setLang(lang));
    }
    view.rerender(arrangeStep({ ...h, customModels: [actor, cup], selectedCustomModel: cup }));
    expect(screen.queryByText(/손에서 분리/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "가로 +10 cm" }));
    expect(move).toHaveBeenCalledExactlyOnceWith("x", 1);
  });

  it("가구를 선택했거나 인물이 한 명이면 인물용 동작을 제안하지 않는다", () => {
    const h = arrangeHost({ selectedCustomModel: desk, customModels: [desk, actor, { id: "empty" }] });
    render(arrangeStep(h));
    expect(screen.queryByRole("button", { name: /마주 보게/ })).toBeNull();
    expect(screen.queryByText("선택 인물 빠른 포즈")).toBeNull();
  });

  it("카메라의 목표점이 아직 없을 때 잘못된 축으로 인물을 옮기지 않는다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const h = arrangeHost({
      sceneBaseDocument: { ...defaults, camera: { position: [0, 1, 3] } },
      customModels: [actor, { id: "partner", modelId: "stage-vrm-shion" }, desk],
      commitStageFormation: commit,
    });
    render(arrangeStep(h));
    fireEvent.click(screen.getByRole("button", { name: /비스듬히/ }));
    expect(commit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("정렬하지 못했어요");
  });

  it("두 사람의 방향과 거리를 한 번에 조절하며 각 버튼은 단일 배치 명령을 실행한다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const h = arrangeHost({
      customModels: [actor, { id: "partner", modelId: "stage-vrm-shion" }, desk],
      commitStageFormation: commit,
    });
    render(arrangeStep(h));
    fireEvent.click(screen.getByRole("button", { name: /비스듬히/ }));
    fireEvent.click(screen.getByRole("button", { name: /나란히/ }));
    expect(commit).toHaveBeenCalledTimes(2);
    const [angled, together] = commit.mock.calls.map(([change]) => change.models.map(item => item.after));
    expect(angled).toHaveLength(2);
    expect(Math.abs(angled[1].position[0] - angled[0].position[0])).toBeCloseTo(1.05);
    expect(Math.abs(angled[0].rotationY)).toBeCloseTo(52 * Math.PI / 180);
    expect(Math.abs(together[1].position[0] - together[0].position[0])).toBeCloseTo(0.92);
    for (const { rotationY } of together) expect(rotationY).toBeCloseTo(0);
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("두 인물만 마주 보게 하고 선택한 인물에만 빠른 포즈를 적용한다", () => {
    const update = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const h = arrangeHost({
      selectedCustomModel: actor,
      customModels: [actor, { id: "partner", modelId: "stage-vrm-shion" }, desk],
      commitStageFormation: update,
    });
    render(arrangeStep(h));
    fireEvent.click(screen.getByRole("button", { name: /마주 보게/ }));
    expect(update).toHaveBeenCalledOnce();
    expect(new Set(update.mock.calls[0][0].models.map(({ id }) => id))).toEqual(new Set(["actor", "partner"]));
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "차렷·자연 서기" }));
    expect(h.updateCustomModelPose).toHaveBeenCalledWith("actor", expect.any(Function));
  });
});

function DialogueTools({ h, frame = false }: { h: StudioBg3dSceneAssistantHost; frame?: boolean }) {
  const dialoguePair = useStageDialoguePair(h);
  return frame
    ? <StudioStageDialogueShots h={h} dialoguePair={dialoguePair} onApplied={vi.fn()} busy={false} />
    : <SceneAssistantArrangeStep h={h} dialoguePair={dialoguePair} selectedCount={h.selectedIds?.size ?? 0}
      objectCount={h.customModels?.length ?? 0} placementActive={false} busy={false} onReturnToChoose={vi.fn()} />;
}

describe("배치와 구도에서 공유하는 대화 인물", () => {
  const a = { id: "one", name: "채원", modelId: "stage-vrm-lumi", position: [-1, 0, 1] as const };
  const b = { id: "two", name: "시온", modelId: "stage-vrm-shion", position: [0, 0, 1] as const };
  const c = { id: "three", name: "도윤", modelId: "ts-vrm-hero-v1-romance-male", position: [1, 0, 1] as const };
  const align = () => screen.getByRole("button", { name: /마주 보게 정렬/ });
  const turn = () => screen.getByRole("button", { name: "제자리에서 마주 보기" });
  const dialogueActor = (name: string) => screen.getByRole("combobox", { name });
  const first = () => dialogueActor("첫 번째 대화 인물");
  const second = () => dialogueActor("두 번째 대화 인물");
  const choose = (control: HTMLElement, name: string) => {
    const choice = within(control).getByRole("option", { name });
    fireEvent.change(control, { target: { value: choice.getAttribute("value") } });
  };

  it("카메라와 무관하게 고른 두 사람의 최신 좌표를 유지하고 교체된 상대에게 명령을 넘기지 않는다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const live = [{ ...a, position: [1, 0.4, 3] as const }, b, { ...c, position: [1, 0.6, -2] as const }];
    const h = arrangeHost({
      customModels: [a, b, c], getCustomModels: () => live, commitStageFormation: commit,
      selectedIds: new Set([b.id]), selectedCustomModel: b,
      sceneBaseDocument: { ...defaults, camera: { position: [0, 1, 3] } },
    });
    render(<DialogueTools h={h} />);
    choose(first(), "도윤");
    fireEvent.click(turn());
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0][0].models.map(item => item.after)).toEqual([
      { position: [1, 0.4, 3], rotationY: Math.PI },
      { position: [1, 0.6, -2], rotationY: 0 },
    ]);
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    live.pop();
    fireEvent.click(turn());
    expect(commit).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert").textContent).toContain("정렬하지 못했어요");
  });

  it("발 위치가 겹치면 제자리 회전만 막고, 그룹 안이나 숨김 레이어의 인물은 정렬도 막는다", () => {
    const h = arrangeHost({ customModels: [a, { ...b, position: [-1, 0.7, 1] }] });
    const { rerender } = render(<DialogueTools h={h} />);
    expect(turn()).toHaveProperty("disabled", true);
    expect(align()).toHaveProperty("disabled", false);
    expect(screen.getByText(/발 위치가 겹쳐요/)).toBeTruthy();
    rerender(<DialogueTools h={{ ...h, customModels: [a, { ...b, parentId: "platform" }] }} />);
    expect(turn()).toHaveProperty("disabled", true);
    expect(screen.getByText(/상위 물체가 있는 인물/)).toBeTruthy();
    expect(align()).toHaveProperty("disabled", true);
    rerender(<DialogueTools h={{ ...h, customModels: [a, b], effectivelyVisibleLayerIds: new Set([a.id]) }} />);
    expect(screen.getByText(/숨긴 인물의 레이어/)).toBeTruthy();
    expect(turn()).toHaveProperty("disabled", true);
    expect(align()).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: /비스듬히 ·/ })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: /나란히 ·/ })).toHaveProperty("disabled", true);
    expect(h.commitStageFormation).not.toHaveBeenCalled();
  });

  it("좌표가 없거나 회전·배율이 잘못되면 그대로 두고 해당 인물의 상태를 확인하도록 안내한다", () => {
    const h = arrangeHost({ customModels: [a, b] });
    const { rerender } = render(<DialogueTools h={h} />);
    for (const invalid of [{ id: b.id, modelId: b.modelId }, { ...b, rotation: [0, Infinity, 0] },
      { ...b, scale: [1, 0, 1] }, { ...b, position: [10_001, 0, 0] }] as const) {
      rerender(<DialogueTools h={{ ...h, customModels: [a, invalid] }} />);
      expect(turn()).toHaveProperty("disabled", true);
      expect(screen.getByText(/두 인물의 위치와 크기를 확인/)).toBeTruthy();
    }
    expect(h.commitStageFormation).not.toHaveBeenCalled();
  });

  it("두 명일 때는 별도 선택기를 두지 않고 배치할 두 인물 이름을 알린다", () => {
    const h = arrangeHost({ customModels: [a, b, { ...c, visible: false }] });
    render(<DialogueTools h={h} />);
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "대화 배치" }).textContent).toContain("채원 · 시온");
    expect(align()).toHaveProperty("disabled", false);
  });

  it("선택한 원고 인물을 빼고 다른 두 사람을 옮기지 않으며, 충돌을 알려 준다", () => {
    const { characters } = createStudioShared3dSceneSession([
      { elementId: a.id, label: "서연", scene: createStudioVrmSceneDocument() },
    ]);
    const lead = characters[0];
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => false);
    const h = arrangeHost({
      customModels: [a, b], sharedCharacters: characters, sharedCharacterCaptureElementIds: [a.id],
      sharedCharacterStatuses: { [lead.runtimeKey]: "ready" }, commitStageFormation: commit,
      effectiveSelectedSharedCharacterElementId: lead.elementId,
    });
    const { rerender } = render(<DialogueTools h={h} />);
    expect(within(first()).getByRole("option", { selected: true }).textContent).toBe("서연 · 원고");
    expect(within(second()).getByRole("option", { name: "서연 · 원고" })).toHaveProperty("disabled", true);
    choose(second(), "시온");
    fireEvent.click(align());
    expect(screen.getByRole("alert").textContent).toContain("정렬하지 못했어요");
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0][0]).toMatchObject({
      linked: [{ elementId: lead.elementId, runtimeKey: lead.runtimeKey, before: lead.stageTransform }],
      models: [{ id: b.id }],
    });
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    for (const blocked of [{ sharedCharacters: [{ ...lead, locked: true }] },
      { sharedCharacterCaptureElementIds: [] }, { sharedCharacterStatuses: {} }]) {
      rerender(<DialogueTools h={{ ...h, ...blocked }} />);
      expect(align()).toHaveProperty("disabled", true);
    }
  });

  it("고른 두 사람만 1.3m 간격으로 정렬하고 다른 사람을 피해 배치한 뒤 구도에서도 유지한다", () => {
    const update = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const objects = new Map([a, c].map(model => {
      const mesh = new Mesh(new BoxGeometry(0.5, 2, 0.5).translate(0, 1, 0));
      mesh.position.fromArray(model.position);
      return [model.id, mesh] as const;
    }));
    const h = arrangeHost({
      customModels: [a, b, c], selectedIds: new Set([b.id]), selectedCustomModel: b,
      commitStageFormation: update, updateCameraLens: vi.fn(), primitiveObjectsRef: { current: objects },
    });
    const { rerender } = render(<DialogueTools h={h} />);
    expect(within(first()).getByRole("option", { selected: true }).textContent).toBe("시온");
    choose(first(), "도윤");
    // 화면의 발 위치가 원고보다 한 프레임 늦은 동안에는 양쪽 모두 옮기지 않는다.
    const lead = objects.get(c.id)!.position;
    lead.y += 0.2;
    fireEvent.click(align());
    expect(update).not.toHaveBeenCalled();
    lead.fromArray(c.position);
    fireEvent.click(align());
    expect(update).toHaveBeenCalledOnce();
    const placements = update.mock.calls[0][0].models;
    expect(new Set(placements.map(({ id }) => id))).toEqual(new Set([a.id, c.id]));
    const coordinates = placements.map(({ after }) => after.position[0]).sort((left, right) => left - right);
    expect(coordinates[1] - coordinates[0]).toBeCloseTo(1.3, 3);
    expect(Math.sign(coordinates[0])).toBe(Math.sign(coordinates[1]));
    expect(h.selectedIds).toEqual(new Set([b.id]));
    rerender(<DialogueTools frame h={{ ...h, customModels: [c, a, b] }} />);
    expect(within(first()).getByRole("option", { selected: true }).textContent).toBe("도윤");
    expect(screen.getByRole("button", { name: "채원 가슴 위로 담기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "시온 가슴 위로 담기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "두 사람 함께 담기" }));
    expect(h.updateCameraLens).toHaveBeenCalledOnce();
  });

  it("대화 인물이 준비 중이거나 잠기면 배치를 멈추고 사라진 자리는 직접 다시 고른다", () => {
    const h = arrangeHost({ customModels: [a, b, c], updateCameraLens: vi.fn() });
    const { rerender } = render(<DialogueTools h={h} />);
    choose(second(), "시온");
    for (const blocked of [{ customModels: [a, { ...b, locked: true }, c] },
      { readyCloneIds: new Set([a.id, c.id]) }, { failedCloneIds: new Set([b.id]) }]) {
      const next = { ...h, ...blocked };
      expect(readAssistantHostSnapshot(h)).not.toBe(readAssistantHostSnapshot(next));
      rerender(<DialogueTools h={next} />);
      expect(align()).toHaveProperty("disabled", true);
      expect(turn()).toHaveProperty("disabled", true);
    }
    for (const models of [[a, c], [a, { ...b, visible: false }, c], [a, { ...b, modelId: a.modelId }, c]]) {
      const next = { ...h, customModels: models };
      rerender(<DialogueTools h={next} />);
      expect(screen.getByRole("status").textContent).toContain("인물이 바뀌었어요");
      expect(align()).toHaveProperty("disabled", true);
      rerender(<DialogueTools frame h={next} />);
      expect(screen.queryByRole("button", { name: "두 사람 함께 담기" })).toBeNull();
      expect(second()).toHaveProperty("value", "");
    }
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    choose(second(), "도윤");
    expect(screen.getByRole("button", { name: "두 사람 함께 담기" })).toHaveProperty("disabled", false);
  });

  it("두 배역이 사라져도 다른 배우를 자동으로 담지 않고 장면 선택으로 돌아갈 수 있다", () => {
    const h = arrangeHost({ customModels: [a, b, c], updateCameraLens: vi.fn() });
    const { rerender } = render(<DialogueTools frame h={h} />);
    choose(second(), "시온");
    rerender(<DialogueTools frame h={{ ...h, customModels: [c] }} />);
    expect(first()).toHaveProperty("value", "");
    expect(second()).toHaveProperty("value", "");
    expect(screen.queryByTestId("stage-portrait-shots")).toBeNull();
    choose(second(), "장면 선택 따르기");
    expect(screen.getByTestId("stage-portrait-shots")).toBeDefined();
  });
});
