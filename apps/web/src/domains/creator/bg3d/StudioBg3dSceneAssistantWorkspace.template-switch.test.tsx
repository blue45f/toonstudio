// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { StudioWebtoonStageLibrary, type AddWebtoonModels } from "./StudioWebtoonStageLibrary";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { allocateStudioBg3dTemplateInstanceNodeIds } from "./studio-bg3d-template-instance";
import * as spawner from "./studio-stage-actor-spawner";
import * as framing from "./useStudioStageFraming";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("배경 바꾸기에서 장면 선택", () => {
  it.each([false, true])("기존 장면 유무(%s)에 따라 첫 배치만 자동 구도를 적용한다", hasScene => {
    const frameScene = vi.fn();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(framing, "useStudioStageFraming").mockReturnValue({ frameScene, chooseAngle: vi.fn(), status: "idle" });
    const host = createHost({ customModels: hasScene ? [{ id: "cafe", name: "카페" }] : [] });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    if (hasScene) fireEvent.click(screen.getByRole("button", { name: /배경 바꾸기/ }));
    fireEvent.click(screen.getByRole("button", { name: /창가 교실/ }));
    expect(host.addSceneTemplate).toHaveBeenCalledExactlyOnceWith("classroom");
    expect(confirm).toHaveBeenCalledTimes(hasScene ? 1 : 0);
    expect(frameScene).toHaveBeenCalledTimes(hasScene ? 0 : 1);
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange");
  });

  it("같은 소품을 선택한 채 교실을 복원하면 가려진 소품 교체 설정은 초기화한다", () => {
    const room = allocateStudioBg3dTemplateInstanceNodeIds({
      sourceKind: "catalog", sourceId: "classroom", insertionOffset: 0, nodeCount: 111,
      occupiedNodeIds: new Set(), createSeed: () => "my-room",
    });
    if (!room) throw new Error("교실을 만들지 못했어요.");
    const host = {
      importMarketplaceModelFiles: vi.fn(), deviceQuality: { profile: "mobile" },
      customModels: [{ id: "stall", modelId: "shop", name: "가판대" }],
      genericModelClassifications: new Map([["shop", "prop"]]), selectedIds: new Set(["stall"]),
    };
    const add = vi.fn<AddWebtoonModels>();
    const view = (ids: readonly string[]) => <StudioWebtoonStageLibrary
      h={{ ...host, primitives: ids.map(id => ({ id })) }} goal="background" busy={false} onAdd={add} />;
    const { rerender } = render(view([]));
    const swap = () => screen.getByRole("button", { name: "선택 교체" });
    fireEvent.click(swap());
    expect(swap().getAttribute("aria-pressed")).toBe("true");
    rerender(view(room.nodeIds));
    expect(screen.queryByRole("button", { name: "선택 교체" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "오후의 커피" } });
    fireEvent.click(screen.getByTestId("webtoon-stage-add-coffee-break"));
    const models = add.mock.calls[0][1];
    expect(models[0].replaceTemplateInstance).toBe(room.instanceId);
    expect(models.every(item => !item.replaceInstanceId && !item.replaceSetting)).toBe(true);
    rerender(view([]));
    expect(swap().getAttribute("aria-pressed")).toBe("false");
  });

  it.each(["catalog", "user"] as const)("%s 템플릿에서 교체와 일반 추가를 구분한다", async sourceKind => {
    const room = allocateStudioBg3dTemplateInstanceNodeIds({
      sourceKind, sourceId: "classroom", insertionOffset: 0, nodeCount: 111,
      occupiedNodeIds: new Set(), createSeed: () => "my-room",
    });
    if (!room) throw new Error("교실을 만들지 못했어요.");
    const host = createHost({
      primitives: room.nodeIds.map(id => ({ id })), importMarketplaceModelFiles: vi.fn(),
    });
    const insert = vi.spyOn(spawner, "importStageActors").mockResolvedValue(false);
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /배경 바꾸기/ }));
    if (sourceKind === "user") {
      fireEvent.click(screen.getByTestId("webtoon-stage-filter-toggle"));
      fireEvent.click(screen.getByRole("button", { name: "배경만" }));
    }
    expect(screen.getByRole("button", { name: "배경만" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "오후의 커피" } });
    const card = screen.getByTestId("webtoon-stage-add-coffee-break");
    expect(card.getAttribute("aria-label")).toContain(sourceKind === "catalog" ? "현재 배경 교체" : "오후의 커피 추가");
    await act(async () => { fireEvent.click(card); });
    expect(insert).toHaveBeenCalledOnce();
    const models = insert.mock.calls[0][1];
    expect(models).toHaveLength(1);
    expect(models[0].replaceTemplateInstance).toBe(sourceKind === "catalog" ? room.instanceId : undefined);
    expect(host.addSceneTemplate).not.toHaveBeenCalled();
    expect(host.addCustomModelToScene).not.toHaveBeenCalled();
    if (sourceKind === "catalog") expect(screen.getByRole("alert").textContent).toContain("현재 배경을 유지");
    expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("choose");
  });
});
