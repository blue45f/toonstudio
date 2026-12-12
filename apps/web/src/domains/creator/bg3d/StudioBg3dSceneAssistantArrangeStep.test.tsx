// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioShared3dSceneSession, type StudioShared3dCharacterTransformCommitHandler } from "../studio-shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { readAssistantHostSnapshot } from "./studio-bg3d-assistant-host";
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
