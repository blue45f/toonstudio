// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BoxGeometry, Mesh } from "three";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { stageHandRig } from "./studio-stage-hand-values";
import { STAGE_CLOSED_FIST } from "./studio-stage-illustrated-hands";
import { planStagePairedPalms } from "./studio-stage-paired-palm";
import type { StageFormation } from "./studio-stage-formation";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { loadStageDrawing } from "./studio-stage-recast.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { useI18n } from "@/shared/lib/i18n";
import { StudioUnifiedStageInspector } from "./StudioUnifiedStageInspector";
import {
  buildCharacterShaperHandoffPayload,
  createCharacterShaperUnifiedState,
} from "../character-platform/silhouette-audit/character-sculpt-unified-engine";

vi.mock("./StudioBg3dEditorSidebar", () => ({
  StudioBg3dEditorSidebar: ({ h }: { h: { physicsInteractionLocked?: boolean } }) => (
    <div data-testid="mock-pro-full-sidebar" role="tablist" aria-label="전체 전문가 탭" inert={h.physicsInteractionLocked}>
      <button type="button" role="tab" aria-controls="bg3d-panel-body" aria-selected="false">조명</button>
      <button type="button" role="tab" aria-controls="bg3d-panel-body" aria-selected="true">카메라</button>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function createMockHost(overrides: Record<string, unknown> = {}) {
  return {
    primitives: [{ id: "room-1", name: "교실 바닥" }],
    customModels: [
      {
        id: "char-1",
        modelId: "storage-lumi",
        name: "루미 (기본 주인공)",
        position: [0, 0, 0] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
    ],
    sharedCharacters: [],
    selectedIds: new Set(["char-1"]),
    selectedCustomModel: {
      id: "char-1",
      modelId: "storage-lumi",
      name: "루미 (기본 주인공)",
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    },
    selectedModelJoints: [
      { key: "j-hips", name: "J_Bip_C_Hips" },
      { key: "j-spine", name: "J_Bip_C_Spine" },
      { key: "j-chest", name: "J_Bip_C_Chest" },
      { key: "j-head", name: "J_Bip_C_Head" },
      { key: "j-arm-l", name: "J_Bip_L_UpperArm" },
      { key: "j-arm-r", name: "J_Bip_R_UpperArm" },
    ],
    selectedModelMorphTargets: [
      { key: "m-joy", name: "Face_Blendshape.Fcl_ALL_Joy" },
    ],
    genericModelClassifications: new Map([["storage-lumi", "character"]]),
    transformMode: "translate" as const,
    setTransformMode: vi.fn(),
    addSceneTemplate: vi.fn(() => true),
    updateCustomModelPose: vi.fn(),
    updateCustomModelMorph: vi.fn(),
    updateCustomModelTransform: vi.fn(),
    groundSelectedEntity: vi.fn(),
    focusSelectedEntity: vi.fn(),
    duplicateSelected: vi.fn(),
    deleteSelected: vi.fn(),
    handleInsert: vi.fn(),
    handleSaveToLibrary: vi.fn(),
    requestUserClose: vi.fn(),
    handlePanelTabChange: vi.fn(),
    ...overrides,
  };
}

describe("StudioUnifiedStageInspector", () => {
  it("정밀 편집에서 인형을 선택하면 포즈를 덮어쓰지 않고 배역을 고를 수 있다", async () => {
    const { selection, model } = await loadStageDrawing("partner");
    const h = createMockHost({ ...selection, customModels: [model], selectedModelJoints: [], selectedModelMorphTargets: [] });
    const { rerender } = render(<StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "배역 입히기" }));
    expect(screen.getByRole("button", { name: /배역 입히기 도진/u })).toBeTruthy();
    rerender(<StudioUnifiedStageInspector h={{ ...h, selectedIds: new Set() }} activeStage="pose" onSelectStage={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "배역 입히기" })).toBeNull();
    expect(h.updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("정밀 편집에서 제자리 회전은 높이와 간격을 유지하며 몸의 방향만 바꾼다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const h = createMockHost({ commitStageFormation: commit });
    const lead = h.customModels[0];
    h.customModels = [
      { ...lead, position: [2, 0.3, 1] },
      { ...lead, id: "char-2", name: "지후", position: [3.8, 0.3, 1] },
    ];
    render(<StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "제자리에서 마주 보기" }));
    expect(commit).toHaveBeenCalledOnce();
    expect(commit.mock.calls[0][0].models.map(item => item.after)).toEqual([
      { position: [2, 0.3, 1], rotationY: Math.PI / 2 },
      { position: [3.8, 0.3, 1], rotationY: -Math.PI / 2 },
    ]);
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(screen.getByText("두 인물이 제자리에서 서로를 향해 몸을 돌렸어요.")).toBeTruthy();
  });

  it("배치에서 고른 두 인물만 정렬하고 구도에서 같은 두 명의 이름을 보여 준다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const h = createMockHost({ updateCameraLens: vi.fn(), commitStageFormation: commit });
    const lead = h.customModels[0];
    const second = { ...lead, id: "char-2", name: "지후" };
    const third = { ...lead, id: "char-3", name: "하늘" };
    h.customModels = [lead, second, third];
    const view = (step: "pose" | "shot", key = "면담") =>
      <StudioUnifiedStageInspector h={{ ...h, cutDocumentKey: key }} activeStage={step} onSelectStage={vi.fn()} />;
    const { rerender } = render(view("pose"));
    const choose = screen.getByRole("combobox", { name: "두 번째 대화 인물" });
    const value = within(choose).getByRole("option", { name: "하늘" }).getAttribute("value");
    fireEvent.change(choose, { target: { value } });
    fireEvent.click(screen.getByTestId("unified-stage-face-each-other-btn"));
    expect(commit).toHaveBeenCalledOnce();
    expect(new Set(commit.mock.calls[0][0].models.map(({ id }) => id))).toEqual(new Set([lead.id, third.id]));
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    rerender(view("shot"));
    expect(screen.getByRole("combobox", { name: "두 번째 대화 인물" })).toHaveProperty("value", value);
    expect(screen.getByText(/대화 투샷 · 루미 .* · 하늘/)).toBeTruthy();
    rerender(view("shot", "교문"));
    expect(screen.getByText(/대화 투샷 · 루미 .* · 지후/)).toBeTruthy();
  });

  it("겹친 두 사람만 한 묶음으로 띄우며 다른 배역·소품·배경·카메라를 보존한다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const updateCameraLens = vi.fn();
    const h = createMockHost({ commitStageFormation: commit, updateCameraLens });
    const lead = h.customModels[0];
    const second = { ...lead, id: "char-2", name: "지후" };
    const third = { ...lead, id: "char-3", name: "서진", position: [0.4, 0.7, 0] as const };
    const bag = { ...lead, id: "bag", modelId: "meshy-prop-school-backpack", name: "가방" };
    const room = { ...lead, id: "room", modelId: "tripo-stage-classroom", name: "교실" };
    const models = [lead, second, third, bag, room];
    const original = structuredClone(models);
    const host = { ...h, customModels: models, getCustomModels: () => models };
    render(<StudioUnifiedStageInspector h={host} activeStage="pose" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    fireEvent.click(screen.getByRole("button", { name: "겹침 자동 띄우기" }));
    expect(commit).toHaveBeenCalledOnce();
    const { linked, models: moved } = commit.mock.calls[0][0];
    expect(linked).toEqual([]);
    expect(moved.map(item => item.id)).toEqual([lead.id, second.id]);
    for (const { before, after } of moved) {
      expect(after.position[1]).toBe(before.position[1]);
      expect(after.rotationY).toBe(before.rotationY);
      expect(Math.hypot(after.position[0] - third.position[0], after.position[2])).toBeGreaterThanOrEqual(0.72);
    }
    expect(moved[1].after.position[0] - moved[0].after.position[0]).toBeCloseTo(0.8);
    expect(models).toEqual(original);
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(h.groundSelectedEntity).not.toHaveBeenCalled();
    expect(updateCameraLens).not.toHaveBeenCalled();
  });

  it.each([
    { angle: "오른쪽", eye: [4, 1, 0], gap: 0, dx: 0, dz: -0.8 },
    { angle: "왼쪽", eye: [-4, 1, 0], gap: 0.0001, dx: 0, dz: 0.8 },
    { angle: "수직", eye: [0, 5, 0], gap: 0, dx: 0.8, dz: 0 },
    { angle: "기존 간격이 있는 측면", eye: [4, 1, 0], gap: 0.2, dx: 0.8, dz: 0 },
  ] as const)("$angle 구도에서 겹친 두 사람의 발점이 같을 때만 화면 좌우로 띄운다", ({ eye, gap, dx, dz }) => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    let position: readonly [number, number, number] = [0, 1, 4];
    const h = createMockHost({
      commitStageFormation: commit,
      viewportApiRef: { current: { readFramingState: () => ({ view: { position, target: [0, 1, 0] }, viewportAspect: 1 }) } },
    });
    const lead = h.customModels[0];
    h.customModels = [lead, { ...lead, id: "char-2", position: [gap, 0.1, 0] }];
    render(<StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    position = eye;
    fireEvent.click(screen.getByRole("button", { name: "겹침 자동 띄우기" }));
    expect(commit).toHaveBeenCalledOnce();
    const [a, b] = commit.mock.calls[0][0].models.map(({ after }) => after.position);
    expect(b[0] - a[0]).toBeCloseTo(dx, 6);
    expect(b[2] - a[2]).toBeCloseTo(dz, 6);
    expect((a[0] + b[0]) / 2).toBeCloseTo(gap / 2, 6);
    expect([a[1], b[1]]).toEqual([0, 0.1]);
  });

  it("목록을 연 뒤 인물이 교체되거나 잠기면 엉뚱한 배역을 옮기지 않는다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => false);
    const h = createMockHost({ commitStageFormation: commit });
    const lead = h.customModels[0];
    const partner = { ...lead, id: "char-2", name: "현우" };
    const extra = { ...lead, id: "char-3", name: "지유" };
    const models = [lead, partner, extra];
    let live = models;
    const host = { ...h, customModels: models, getCustomModels: () => live };
    render(<StudioUnifiedStageInspector h={host} activeStage="pose" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    const separate = () => fireEvent.click(screen.getByRole("button", { name: "겹침 자동 띄우기" }));
    for (const patch of [{ modelId: "stage-vrm-lumi" }, { locked: true }, { visible: false }, { parentId: "desk" },
      { linkedSourceId: "copy" }, { position: [Number.NaN, 1, 0] as [number, number, number] }]) {
      live = [lead, { ...partner, ...patch }, extra];
      separate();
    }
    live = [lead, extra];
    separate();
    expect(commit).not.toHaveBeenCalled();
    live = models;
    separate();
    expect(commit).toHaveBeenCalledOnce();
    expect(screen.getByText(/두 인물의 위치와 잠금을 확인/)).toBeTruthy();
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(h.groundSelectedEntity).not.toHaveBeenCalled();
  });

  it("착용한 소품을 숨기거나 잠가도 인물만 따로 떼어 옮기지 않는다", () => {
    const commit = vi.fn<(formation: StageFormation) => boolean>(() => true);
    const h = createMockHost({ commitStageFormation: commit });
    const lead = h.customModels[0];
    const partner = { ...lead, id: "char-2", name: "지후", position: [0.5, 0, 0] as [number, number, number] };
    const bag = { ...lead, id: "bag", modelId: "meshy-prop-school-backpack", name: "교복 가방" };
    const pose = (flags: { visible?: boolean; locked?: boolean } = {}) => (
      <StudioUnifiedStageInspector h={{ ...h, customModels: [lead, partner, { ...bag, ...flags }] }}
        activeStage="pose" onSelectStage={vi.fn()} />
    );
    const { rerender } = render(pose());
    fireEvent.click(screen.getByTestId("unified-bind-prop-socket-btn"));
    expect(screen.getByText("다시 맞추기")).toBeTruthy();
    h.updateCustomModelTransform.mockClear();
    const face = () => fireEvent.click(screen.getByTestId("unified-stage-face-each-other-btn"));
    const turn = () => fireEvent.click(screen.getByRole("button", { name: "제자리에서 마주 보기" }));
    turn();
    face();
    expect(commit).toHaveBeenCalledTimes(2);
    for (const [formation] of commit.mock.calls) {
      expect(formation.models.map(m => m.id).sort()).toEqual([lead.id, partner.id, bag.id].sort());
      const move = formation.models.find(m => m.id === bag.id);
      expect(move?.after.position).not.toEqual(bag.position);
      expect(move?.after.rotationY).toEqual(formation.models.find(m => m.id === lead.id)?.after.rotationY);
    }
    commit.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    for (const flags of [{ visible: false }, { locked: true }]) {
      rerender(pose(flags));
      turn();
      face();
      expect(commit).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "겹침 자동 띄우기" }));
      expect(screen.getByText(/연결된 인물은 자동으로 옮길 수 없어요/)).toBeTruthy();
    }
    expect(commit).not.toHaveBeenCalled();
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(h.groundSelectedEntity).not.toHaveBeenCalled();
  });

  it("손에 맞출 소품은 현재 장면의 개체별로 표시하고 선택한 복제본만 옮긴다", () => {
    const h = createMockHost();
    const actor = h.customModels[0]!;
    const bag = { ...actor, id: "bag-a", modelId: "meshy-prop-school-backpack", name: "교복 가방 1" };
    const copy = { ...bag, id: "bag-b", name: "교복 가방 2" };
    const onSelectStage = vi.fn();
    const pose = () => <StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={onSelectStage} />;
    const { rerender } = render(pose());
    fireEvent.click(screen.getByTestId("unified-multi-hand-sync-details").querySelector("summary")!);
    expect(screen.queryByTestId("unified-bind-prop-socket-btn")).toBeNull();
    h.customModels = [actor, bag, copy];
    rerender(pose());
    const buttons = screen.getAllByTestId("unified-bind-prop-socket-btn");
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]!);
    expect(h.updateCustomModelTransform).toHaveBeenCalledTimes(4);
    for (const args of h.updateCustomModelTransform.mock.calls) expect(args[0]).toBe("bag-b");
    expect(buttons[1]!.textContent).toContain("다시 맞추기");
    h.customModels = [actor, bag];
    rerender(pose());
    expect(screen.getByTestId("unified-bind-prop-socket-btn").textContent).toContain("교복 가방 1");
    expect(screen.queryByText("다시 맞추기")).toBeNull();
    fireEvent.click(screen.getByText("배경에서 소품 고르기"));
    expect(onSelectStage).toHaveBeenCalledWith("build");
  });

  it("renders 4 clear stage steps and places room templates directly in Stage 1 (build)", () => {
    const h = createMockHost();
    const onSelectStage = vi.fn();
    render(
      <StudioUnifiedStageInspector
        h={h}
        activeStage="build"
        onSelectStage={onSelectStage}
      />,
    );

    fireEvent.click(screen.getByTestId("unified-room-preset-classroom"));
    expect(h.addSceneTemplate).toHaveBeenCalledWith("classroom");

    fireEvent.click(screen.getByTestId("unified-inspector-stage-pose"));
    expect(onSelectStage).toHaveBeenCalledWith("pose");
  });

  it("포즈·표정을 바꾼 뒤 화면에서 측정한 키로 신장을 조절한다", () => {
    const mesh = new Mesh(new BoxGeometry(0.45, 1.6, 0.32));
    const h = createMockHost({ primitiveObjectsRef: { current: new Map([["char-1", mesh]]) } });
    render(
      <StudioUnifiedStageInspector
        h={h}
        activeStage="pose"
        onSelectStage={vi.fn()}
      />,
    );

    expect(screen.getByText(/1명 배치됨/)).toBeTruthy();

    fireEvent.click(screen.getByTestId("unified-pose-preset-dialogue-explain"));
    expect(h.updateCustomModelPose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "밝은 미소" }));
    expect(h.updateCustomModelMorph).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    fireEvent.click(screen.getByRole("button", { name: "182cm" }));
    expect(h.updateCustomModelTransform).toHaveBeenCalledExactlyOnceWith("char-1", {
      position: [0, expect.closeTo(0.11), 0], scale: [1.1375, 1.1375, 1.1375],
    }, { snap: false });
    mesh.geometry.dispose();
  });

  it("배우를 바꾸거나 실행 취소하면 편집 중이던 값 대신 새 인물의 키를 표시한다", () => {
    const first = new Mesh(new BoxGeometry(0.45, 1.6, 0.32));
    const second = new Mesh(new BoxGeometry(0.46, 1.85, 0.34));
    const current = new Map([["char-1", first], ["char-2", second]]);
    const host = createMockHost({ primitiveObjectsRef: { current } });
    const editor = (id: string, scaleY = 1) => {
      const model = { ...host.selectedCustomModel, id, scale: [scaleY, scaleY, scaleY] as [number, number, number] };
      const h = { ...host, selectedIds: new Set([id]), selectedCustomModel: model, customModels: [model] };
      return <StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />;
    };
    const { rerender } = render(editor("char-1"));
    fireEvent.click(screen.getByRole("button", { name: "신장·배치" }));
    const label = () => screen.getByTestId("studio-cast-height").textContent;
    expect(label()).toBe("160cm");
    rerender(editor("char-2"));
    expect(label()).toBe("185cm");
    rerender(editor("char-2", 0.8));
    expect(label()).toBe("148cm");
    rerender(editor("char-2"));
    expect(label()).toBe("185cm");
    rerender(editor("pending"));
    expect(label()).toBe("측정 중");
    expect(screen.getByRole("slider", { name: "캐릭터 신장(cm)" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "182cm" }));
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    first.geometry.dispose();
    second.geometry.dispose();
  });

  it("키보드로 세부 도구를 열면 선택한 탭으로, 돌아오면 여는 버튼으로 포커스를 옮긴다", () => {
    const h = createMockHost();
    render(<StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />);
    const open = screen.getByTestId("unified-stage-open-full-pro-tabs");
    open.focus();
    fireEvent.click(open, { detail: 0 });
    expect(h.handlePanelTabChange).toHaveBeenCalledWith("view");
    expect(screen.getByTestId("mock-pro-full-sidebar")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("tab", { selected: true }));
    const back = screen.getByTestId("unified-stage-return-streamlined-btn");
    back.focus();
    fireEvent.click(back, { detail: 0 });
    expect(screen.getByTestId("studio-unified-stage-inspector")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId("unified-stage-open-full-pro-tabs"));
  });

  it("호스트가 전환 중 직접 지정한 포커스를 보존한다", () => {
    render(<button type="button">장면 도구</button>);
    const target = screen.getByText("장면 도구");
    const h = createMockHost({ handlePanelTabChange: () => target.focus() });
    render(<StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />);
    fireEvent.click(screen.getByTestId("unified-stage-open-full-pro-tabs"));
    expect(document.activeElement).toBe(target);
  });

  it("포인터로 전환하면 스크롤을 유지하고 선택 탭이 잠겼을 때 복귀 버튼에 포커스를 둔다", () => {
    const h = createMockHost({ physicsInteractionLocked: true });
    render(<StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />);
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    try {
      fireEvent.click(screen.getByTestId("unified-stage-open-full-pro-tabs"), { detail: 1 });
      const back = screen.getByTestId("unified-stage-return-streamlined-btn");
      expect(document.activeElement).toBe(back);
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
      fireEvent.click(back, { detail: 1 });
      expect(document.activeElement).toBe(screen.getByTestId("unified-stage-open-full-pro-tabs"));
      expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    } finally {
      focus.mockRestore();
    }
  });

  it("호스트가 요청한 초기 탭이나 작업 단계가 자동으로 바뀔 때 포커스를 가져오지 않는다", () => {
    const h = createMockHost();
    const view = (stage: "shot" | "pose") =>
      <StudioUnifiedStageInspector h={h} activeStage={stage} initialFullTabsOpen onSelectStage={vi.fn()} />;
    const { rerender } = render(view("shot"));
    expect(document.activeElement).toBe(document.body);
    const requested = screen.getByRole("tab", { selected: false });
    requested.focus();
    rerender(view("shot"));
    expect(document.activeElement).toBe(requested);
    rerender(view("pose"));
    expect(screen.getByTestId("unified-stage-open-full-pro-tabs")).toBeTruthy();
    expect(document.activeElement).toBe(document.body);
    expect(h.handlePanelTabChange).not.toHaveBeenCalled();
  });

  it("빠른 설정표는 체형만 안내하며 기존 모델·배율·선화·조명을 그대로 둔다", () => {
    const characterHandoff = buildCharacterShaperHandoffPayload(
      { ...createCharacterShaperUnifiedState("seoul-academy"), characterName: "유나" },
      "studio-bg3d-stage",
    );
    const mutations = {
      importMarketplaceModelFiles: vi.fn(),
      addPrimitive: vi.fn(),
      applyWebtoonAtmospherePreset: vi.fn(),
      setLineArtPreview: vi.fn(),
      updateCustomModelTransform: vi.fn(),
      groundSelectedEntity: vi.fn(),
    };
    const h = createMockHost(mutations);
    render(
      <MemoryRouter initialEntries={[{ pathname: "/studio/bg3d", state: { characterHandoff } }]}>
        <StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("unified-inspector-stage-build").textContent).toContain("공간 조립");
    expect(screen.getByTestId("unified-inspector-stage-pose").textContent).toContain("캐릭터 포즈");
    expect(screen.getByTestId("unified-inspector-stage-shot").textContent).toContain("카메라 컷");
    expect(screen.getByTestId("unified-inspector-stage-ink").textContent).toContain("선화 굽기");
    expect(screen.getByRole("button", { name: "바닥에 맞추기 (X)" })).toBeTruthy();
    expect(screen.getByTestId("unified-stage-link-character").getAttribute("href")).toBe("/studio/character");
    expect(screen.getByTestId("unified-stage-link-poser").getAttribute("href")).toBe("/studio/canvas/poser");

    const notice = screen.getByRole("region", { name: "3D 캐릭터 체형 초안" });
    expect(notice.textContent).toContain("유나");
    expect(notice.textContent).toContain(`${Math.round(characterHandoff.metricHeightMeters * 100)} cm`);
    expect(notice.textContent).toContain(`${characterHandoff.proportions.headRatio.toFixed(1)}등신`);
    expect(notice.textContent).toContain("이 초안에는 모델이 없어요.");
    expect(screen.queryByRole("button", { name: /3D 배경 바닥 배치/u })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "체형 초안 안내 닫기" }));
    expect(screen.queryByRole("region", { name: "3D 캐릭터 체형 초안" })).toBeNull();
    for (const mutate of Object.values(mutations)) expect(mutate).not.toHaveBeenCalled();
  });

  it("applies 35mm optical prime focal presets in Stage 3 and auto-couples contour pen width in Stage 4", () => {
    const updateCameraLens = vi.fn();
    const updateLtLineSettings = vi.fn();
    const h = createMockHost({
      updateCameraLens,
      updateLtLineSettings,
      sceneBaseDocument: {
        camera: {
          fovDegrees: 15.9,
          position: [0, 1.52, 1.15] as const,
          target: [0, 1.48, 0] as const,
        },
      },
    });

    const { rerender } = render(
      <StudioUnifiedStageInspector h={h} activeStage="shot" onSelectStage={vi.fn()} />,
    );

    expect(screen.getByTestId("unified-lens-equivalent-readout").textContent).toContain("mm");
    fireEvent.click(screen.getByTestId("unified-focal-preset-85"));
    expect(updateCameraLens).toHaveBeenCalledTimes(1);

    rerender(<StudioUnifiedStageInspector h={h} activeStage="ink" onSelectStage={vi.fn()} />);
    const autoBtn = screen.getByTestId("unified-ink-auto-focal-couple-btn");
    expect(autoBtn.textContent).toContain("클로즈업 강조 태선");
    fireEvent.click(autoBtn);
    expect(updateLtLineSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
      }),
    );
    const appliedWidth = updateLtLineSettings.mock.calls[0]?.[0]?.widthPx;
    expect(appliedWidth).toBeGreaterThanOrEqual(2.2);
    expect(appliedWidth).toBeLessThanOrEqual(4.0);
  });

  it("tracks camera axis crossings for the actual cast and resets the reference when the cast changes", () => {
    const addActors = (actors: Array<{ id: string; name: string; position: [number, number, number] }>, z: number) => {
      const h = createMockHost();
      return {
        ...h,
        customModels: actors.map((actor) => ({ ...h.customModels[0]!, ...actor })),
        sceneBaseDocument: { camera: { position: [0, 1.7, z] as const } },
      };
    };
    const prop = { id: "prop", name: "테이블", position: [0, 0, 0] as [number, number, number] };
    const actorA = { id: "actorA", name: "루미 캐릭터", position: [-1, 0, 0] as [number, number, number] };
    const actorB = { id: "actorB", name: "에리카 캐릭터", position: [1, 0, 0] as [number, number, number] };
    const useHost = (h: ReturnType<typeof addActors>, cutDocumentKey = "cut-a") => (
      <StudioUnifiedStageInspector h={{ ...h, cutDocumentKey }} activeStage="shot" onSelectStage={vi.fn()} />
    );
    const { rerender } = render(useHost(addActors([actorA, actorB], 3)));
    const lock = () => screen.getByRole("button", { name: "180도 시선축 비교 기준" });
    fireEvent.click(lock());
    expect(lock().getAttribute("aria-pressed")).toBe("true");
    rerender(useHost(addActors([actorB, actorA], -3)));
    expect(screen.getByText(/시선축 침범 주의/)).toBeTruthy();
    rerender(useHost(addActors([actorA, actorB], 0)));
    expect(screen.getByText(/방향을 판별할 수 없어요/)).toBeTruthy();
    // Replacing an actor must clear the old reference even when the camera is unchanged.
    rerender(useHost(addActors([actorA, { ...actorB, id: "actorC" }], -3)));
    expect(lock().getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText(/시선축 침범 주의/)).toBeNull();
    fireEvent.click(lock());
    rerender(useHost(addActors([actorA, { ...actorB, id: "actorC" }], -3), "cut-b"));
    expect(lock().getAttribute("aria-pressed")).toBe("false");
    const noActors = addActors([prop, actorA], 3);
    noActors.customModels[0]!.modelId = "prop-storage-id";
    rerender(useHost(noActors));
    expect(screen.queryByRole("button", { name: "180도 시선축 비교 기준" })).toBeNull();
  });

  it("changes precisely the supported grip joints and leaves incomplete presets disabled", () => {
    const h = createMockHost();
    render(<StudioUnifiedStageInspector
      h={{ ...h, selectedModelJoints: [
        ...h.selectedModelJoints,
        { key: "j-elbow-r", name: "J_Bip_R_LowerArm" },
        { key: "j-hand-r", name: "J_Bip_R_Hand" },
      ] }}
      activeStage="pose"
      onSelectStage={vi.fn()}
    />);
    expect(screen.getByRole("button", { name: "왼팔 방패 전면 가드" }).getAttribute("disabled")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "오른손 검·스태프 파지" }));
    type Pose = { joints: ReadonlyArray<{ jointKey: string; rotationOffset: readonly [number, number, number, number] }> };
    const poseCall = h.updateCustomModelPose.mock.calls[0] as [string, (current: Pose) => Pose];
    expect(poseCall[0]).toBe("char-1");
    const kept = { jointKey: "j-hips", rotationOffset: [0, 0, 0, 1] as const };
    const pose = poseCall[1]({ joints: [kept, { ...kept, jointKey: "j-arm-r" }] });
    expect(pose.joints.map(({ jointKey }) => jointKey).sort()).toEqual(["j-arm-r", "j-elbow-r", "j-hand-r", "j-hips"]);
    expect(pose.joints[0]).toBe(kept);
    // The real transform host copies rotationOffset, not the legacy "rotation" alias.
    for (const joint of pose.joints.slice(1)) {
      expect([...joint.rotationOffset]).toHaveLength(4);
      expect(Math.hypot(...joint.rotationOffset)).toBeCloseTo(1);
    }
  });

});

describe("선택한 모델의 관절과 얼굴에 맞는 캐릭터 조작", () => {
  const body = [
    "Hips", "Spine02", "Spine01", "Spine", "neck", "Head", "head_end", "headfront",
    "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
    "RightShoulder", "RightArm", "RightForeArm", "RightHand",
    "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
    "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
  ].map((name, index) => ({ key: `skin-0:joint-${index}`, name }));

  function gripEditor() {
    const actor = { id: "lead", modelId: "actor", name: "서윤", pose: {
      enabled: true, weight: 1, joints: [{ jointKey: body[14].key, rotationOffset: [0, 0, 0.6, 0.8] as const }],
    } };
    const cup = { id: "coffee", modelId: "meshy-prop-iced-coffee-cup", parentId: actor.id,
      handGrip: { side: "right" as const, before: [] } };
    const phone = { id: "phone", modelId: "meshy-prop-handheld-smartphone", parentId: actor.id,
      handGrip: { side: "left" as const, before: [] } };
    const live: StudioStageModel[] = [actor];
    const selection = { current: new Set([actor.id]) };
    const selected = { current: actor };
    const h = {
      ...createMockHost(), customModels: live, selectedCustomModel: actor, selectedModelJoints: body,
      selectedIds: new Set([actor.id]), selectedIdsRef: selection,
      getCustomModels: () => live, getSelectedCustomModel: () => selected.current,
      setPoseJointSelection: vi.fn(), commitStageHandProp: vi.fn(() => true),
      genericModelClassifications: new Map([[actor.modelId, "character"]]),
      modelLibrary: [{ id: actor.modelId, contentHash: "sha256:" + webtoonStageModel("seoyun", "desktop").sha256 }],
    };
    const view = () => <StudioUnifiedStageInspector h={h} activeStage="pose" onSelectStage={vi.fn()} />;
    return { h, actor, cup, phone, live, selection, selected, view };
  }

  it("쥔 팔의 세 관절만 고정하고 타이핑은 빈 팔에만 적용한다", () => {
    const { h, live, actor, cup, view } = gripEditor();
    live.push(cup);
    const { rerender } = render(view());
    const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
    for (const label of ["오른팔 (어깨)", "오른팔꿈치", "오른손목", "오른손 검·스태프 파지"]) {
      expect(button(label).disabled).toBe(true);
      expect(document.getElementById(button(label).getAttribute("aria-describedby") ?? "")?.textContent).toContain("오른손 소품");
    }
    fireEvent.click(button("왼손 타이핑"));
    const patch = h.updateCustomModelPose.mock.calls[0][1];
    expect(patch({ joints: [] }).joints.map((joint: { jointKey: string }) => joint.jointKey))
      .toEqual(body.slice(9, 12).map(joint => joint.key));
    fireEvent.click(button("왼팔 방패 전면 가드"));
    for (const label of ["왼팔꿈치", "머리 (시선)", "오른무릎"]) {
      fireEvent.click(button(label));
      fireEvent.change(screen.getByRole("slider", { name: /앞뒤 굽힘/u }), { target: { value: "22" } });
    }
    expect(h.updateCustomModelPose).toHaveBeenCalledTimes(5);
    fireEvent.click(button("오른손 소품 분리"));
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({
      actorId: actor.id, propId: cup.id, hand: "right", release: true,
    }));
    live.pop();
    rerender(view());
    expect(button("오른팔꿈치").disabled).toBe(false);
    expect(button("양손 책상·노트북 타이핑").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "오른손 소품 분리" })).toBeNull();
  });

  it("두 손을 쥐어도 전신 연기·반전·초기화와 몸통 편집을 유지하고 잠긴 소품은 풀지 않는다", () => {
    const { h, live, cup, phone, view } = gripEditor();
    useI18n.getState().setLang("en");
    live.push({ ...cup, locked: true }, phone);
    render(view());
    expect(screen.getByText("Detach a prop to adjust that arm and wrist.")).toBeTruthy();
    expect(screen.getByText("Check the right prop’s lock and visibility.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Detach from right hand" })).toBeNull();
    expect(screen.getByRole("button", { name: "Both Hands Laptop Typing" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Left Elbow" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "Spine" }));
    fireEvent.change(screen.getByRole("slider", { name: /Bend/u }), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("unified-pose-preset-dialogue-explain"));
    const mirror = screen.getByTestId("unified-cast-mirror-pose-btn");
    const poseActions = mirror.parentElement;
    if (!poseActions) throw new Error("연기 포즈 도구를 찾지 못했어요.");
    fireEvent.click(mirror);
    fireEvent.click(within(poseActions).getByRole("button", { name: "Reset" }));
    expect(h.updateCustomModelPose).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole("button", { name: "Detach from left hand" }));
    expect(h.commitStageHandProp).toHaveBeenCalledWith(expect.objectContaining({ propId: phone.id, hand: "left", release: true }));
  });

  it("저장한 하이파이브는 한 명만 반전하지 않고 두 손을 다시 고르는 방법을 안내한다", async () => {
    const a = await loadStageActor("sian", "desktop"), b = await loadStageActor("hyeon", "desktop");
    const joints = collectStudioBg3dThreeJoints(a.root);
    const left = stageHandRig(joints, "left", true);
    const shoulder = joints.find(joint => joint.name.endsWith("RightShoulder"));
    if (!left || !shoulder) throw new Error("왼손과 오른쪽 쇄골이 필요합니다.");
    const fist = applyBgCustomModelPoseUpdate(createBgCustomModelInstance(a.entry.id, 0), {
      joints: left.pose(STAGE_CLOSED_FIST),
    });
    const pair = planStagePairedPalms([
      { model: fist, root: a.root, hand: "right" },
      { model: createBgCustomModelInstance(b.entry.id, 1), root: b.root, hand: "left" },
    ], [0, 0], 0.3);
    if (!pair) throw new Error("두 사람의 하이파이브가 필요합니다.");
    const [actor, partner] = reopenStageActors(pair, [a.entry, b.entry]);
    if (!actor.pose) throw new Error("저장한 자세를 찾지 못했습니다.");
    expect(actor.pose.joints.filter(j => left.keys.includes(j.jointKey))).toEqual(fist.pose?.joints);
    const original = structuredClone([actor, partner]);
    const h = createMockHost();
    let live = actor;
    const view = (other = partner) => <StudioUnifiedStageInspector h={{
      ...h, customModels: [live, other], selectedCustomModel: live, getSelectedCustomModel: () => live,
      selectedIds: new Set([live.id]), selectedModelJoints: joints, selectedModelMorphTargets: [],
      genericModelClassifications: new Map([[actor.modelId, "character"], [partner.modelId, "character"]]),
    }} activeStage="pose" onSelectStage={vi.fn()} />;
    const { rerender } = render(view());
    const mirror = () => screen.getByTestId("unified-cast-mirror-pose-btn");
    const hint = () => document.getElementById(mirror().getAttribute("aria-describedby") ?? "");
    expect(mirror()).toHaveProperty("disabled", true);
    expect(hint()?.textContent).toMatch(/장면 도우미.*인물별 손 선택.*하이파이브/u);
    fireEvent.click(mirror());
    act(() => { useI18n.getState().setLang("en"); });
    rerender(view({ ...partner, locked: true }));
    expect(mirror()).toHaveProperty("disabled", true);
    expect(hint()?.textContent).toMatch(/Choose hands.*High five/u);
    fireEvent.click(mirror());
    expect([actor, partner]).toEqual(original);
    expect(h.updateCustomModelPose).not.toHaveBeenCalled();
    expect(h.updateCustomModelTransform).not.toHaveBeenCalled();

    const manual = applyBgCustomModelPoseUpdate(actor, {
      joints: actor.pose.joints.map(j => j.jointKey === shoulder.key ? { ...j, rotationOffset: [0, 0.6, 0, 0.8] } : j),
    });
    live = manual;
    rerender(view());
    expect(mirror()).toHaveProperty("disabled", false);
    expect(hint()).toBeNull();
    live = actor;
    fireEvent.click(mirror());
    expect(h.updateCustomModelPose).not.toHaveBeenCalled();
    live = manual;
    rerender(view());
    fireEvent.click(mirror());
    expect(h.updateCustomModelPose).toHaveBeenCalledOnce();
    const mirrored = applyBgCustomModelPoseUpdate(manual, h.updateCustomModelPose.mock.calls[0][1]);
    expect(mirrored.pose?.joints).not.toEqual(manual.pose?.joints);
    expect(mirrored.pose?.joints.find(j => j.jointKey === shoulder.key))
      .toEqual(manual.pose?.joints.find(j => j.jointKey === shoulder.key));
    expect(mirrored.pose?.joints.filter(j => left.keys.includes(j.jointKey))).toEqual(fist.pose?.joints);
  });

  it("선택·배역·쥔 손이 바뀌면 기존 미세 조절과 소품 분리 이벤트를 거절한다", () => {
    const { h, actor, live, cup, view, selection, selected } = gripEditor();
    const { rerender } = render(view());
    fireEvent.click(screen.getByRole("button", { name: "오른팔꿈치" }));
    h.setPoseJointSelection.mockClear();
    const slider = screen.getByRole<HTMLInputElement>("slider", { name: /앞뒤 굽힘/u });
    const change = (value: string) => fireEvent.change(slider, { target: { value } });
    selection.current.clear();
    change("14");
    selection.current.add(actor.id);
    selected.current = { ...actor, modelId: "other" };
    change("21");
    selected.current = actor;
    live.push(cup);
    change("30");
    fireEvent.click(screen.getByRole("button", { name: "오른손 검·스태프 파지" }));
    expect(h.updateCustomModelPose).not.toHaveBeenCalled();
    expect(h.setPoseJointSelection).not.toHaveBeenCalled();
    rerender(view());
    expect(slider.disabled).toBe(true);
    live[1] = { ...cup, handGrip: { side: "left" } };
    fireEvent.click(screen.getByRole("button", { name: "오른손 소품 분리" }));
    expect(h.commitStageHandProp).not.toHaveBeenCalled();
  });

  it("손가락과 얼굴 모프가 없는 24관절 모델에서는 몸·손목·소품만 조작할 수 있다", () => {
    const selected = { id: "lead", modelId: "webtoon-seoyun", name: "서윤 1" };
    const host = createMockHost({
      customModels: [selected, { id: "bag", modelId: "meshy-prop-school-backpack", name: "한국 교복 백팩 1" }],
      selectedCustomModel: selected, selectedIds: new Set([selected.id]),
      selectedModelJoints: body, selectedModelMorphTargets: [],
    });
    render(<StudioUnifiedStageInspector h={host} activeStage="pose" onSelectStage={vi.fn()} />);
    expect(screen.queryByTestId("unified-independent-hand-pose-panel")).toBeNull();
    expect(screen.queryByTestId("unified-hand-preset-index-point")).toBeNull();
    expect(screen.queryByTestId("unified-face-controls")).toBeNull();
    expect(screen.queryByTestId("unified-asymmetric-expression-details")).toBeNull();
    fireEvent.click(screen.getByTestId("unified-pose-preset-dialogue-explain"));
    fireEvent.click(screen.getByRole("button", { name: "오른손목" }));
    fireEvent.change(screen.getByRole("slider", { name: /앞뒤 굽힘/ }), { target: { value: "22" } });
    expect(host.updateCustomModelPose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("unified-bind-prop-socket-btn"));
    expect(host.updateCustomModelTransform).toHaveBeenCalledWith("bag", "position", 1, expect.any(Number));
    expect(host.updateCustomModelMorph).not.toHaveBeenCalled();
  });

  it("지원되는 왼쪽 눈과 손만 표시하고 모델을 바꾸면 이전 선택을 제거한다", () => {
    const initial = createMockHost({
      selectedModelJoints: [...body, { key: "finger", name: "LeftHandIndex1" }],
      selectedModelMorphTargets: [{ key: "blink", name: "eyeBlinkLeft" }, { key: "shirt", name: "Sleeve" }],
    });
    const { rerender } = render(<StudioUnifiedStageInspector h={initial} activeStage="pose" onSelectStage={vi.fn()} />);
    expect(screen.getByTestId("unified-expr-slider-leftEye")).toBeTruthy();
    expect(screen.queryByTestId("unified-expr-slider-rightEye")).toBeNull();
    expect(screen.queryByTestId("unified-expr-slider-mouth")).toBeNull();
    expect(screen.queryByRole("button", { name: "밝은 미소" })).toBeNull();
    const hands = screen.getByRole("group", { name: "조절할 손" });
    expect(hands.querySelectorAll("button")).toHaveLength(1);
    expect(hands.textContent).toBe("왼손");
    fireEvent.click(screen.getByTestId("unified-hand-pose-chip-coffee-cup"));
    expect(initial.updateCustomModelPose).toHaveBeenCalledTimes(1);
    const replacement = createMockHost({ selectedModelJoints: body, selectedModelMorphTargets: [{ key: "coat", name: "Coat" }] });
    rerender(<StudioUnifiedStageInspector h={replacement} activeStage="pose" onSelectStage={vi.fn()} />);
    expect(screen.queryByTestId("unified-face-controls")).toBeNull();
    expect(screen.queryByTestId("unified-independent-hand-pose-panel")).toBeNull();
    expect(screen.queryByTestId("unified-hand-preset-index-point")).toBeNull();
  });

  it("거절된 연기 포즈를 선택하거나 잠긴 모델의 손·표정 버튼을 열지 않는다", () => {
    const host = createMockHost({ updateCustomModelPose: vi.fn(() => false) });
    const { rerender } = render(<StudioUnifiedStageInspector h={host} activeStage="pose" onSelectStage={vi.fn()} />);
    const preset = screen.getByTestId("unified-pose-preset-dialogue-explain");
    fireEvent.click(preset);
    expect(preset.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText(/포즈가 바뀌지 않았어요/)).toBeTruthy();
    const locked = { ...host, selectedCustomModel: { ...host.selectedCustomModel, locked: true } };
    rerender(<StudioUnifiedStageInspector h={locked} activeStage="pose" onSelectStage={vi.fn()} />);
    expect(screen.queryByTestId("unified-pose-preset-dialogue-explain")).toBeNull();
    expect(screen.queryByTestId("unified-face-controls")).toBeNull();
    expect(screen.queryByTestId("unified-croquis-play-toggle")).toBeNull();
  });
});
