// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
    updateLtToneSettings: vi.fn(),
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

  it("가구를 선택했거나 인물이 한 명이면 인물용 동작을 제안하지 않는다", () => {
    const h = arrangeHost({ selectedCustomModel: desk, customModels: [desk, actor, { id: "empty" }] });
    render(arrangeStep(h));
    expect(screen.queryByRole("button", { name: /마주 보게/ })).toBeNull();
    expect(screen.queryByText("선택 인물 빠른 포즈")).toBeNull();
  });

  it("두 인물만 마주 보게 하고 선택한 인물에만 빠른 포즈를 적용한다", () => {
    const update = vi.fn();
    const h = arrangeHost({
      selectedCustomModel: actor,
      customModels: [actor, { id: "partner", modelId: "stage-vrm-shion" }, desk],
      updateCustomModelTransform: update,
    });
    render(arrangeStep(h));
    fireEvent.click(screen.getByRole("button", { name: /마주 보게/ }));
    expect(new Set(update.mock.calls.map(([id]) => id))).toEqual(new Set(["actor", "partner"]));
    fireEvent.click(screen.getByRole("button", { name: "차렷·자연 서기" }));
    expect(h.updateCustomModelPose).toHaveBeenCalledWith("actor", expect.any(Function));
  });
});
