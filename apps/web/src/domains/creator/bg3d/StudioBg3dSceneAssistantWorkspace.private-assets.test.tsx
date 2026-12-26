// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { createHost } from "./studio-bg3d-assistant-test-host";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const makeAssets = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => ({
  id: `${prefix}-${index + 1}`, name: `${prefix} Model ${index + 1}`, thumbnail: null, canUse: index !== 18,
}));
function choose(label: RegExp) {
  fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
  fireEvent.click(screen.getByRole("button", { name: label }));
}

describe("개인 3D 소재를 장면 도우미에서 고르기", () => {
  it("첫 여덟 칸 뒤의 소품도 검색해 기존 배치 경계로 전달한다", async () => {
    const props = makeAssets("Prop", 360);
    const host = createHost({ modelLibrary: props, genericModelClassifications: new Map(props.map(item => [item.id, "prop" as const])) });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    choose(/^소품$/);
    const search = screen.getByRole("searchbox", { name: "소품 모델 검색" });
    fireEvent.change(search, { target: { value: " ＭＯＤＥＬ ３６０ " } });
    fireEvent.click(screen.getByRole("button", { name: /Prop Model 360/u }));
    expect(host.addCustomModelToScene).toHaveBeenCalledWith("Prop-360");
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange"));
  });

  it("작은 화면에서도 페이지마다 여덟 썸네일만 만들고 모든 소품에 접근한다", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 1023px)", addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const props = makeAssets("Prop", 24), importMarketplaceModelFiles = vi.fn();
    const host = createHost({ modelLibrary: props, genericModelClassifications: new Map(props.map(item => [item.id, "prop" as const])), importMarketplaceModelFiles });
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
    choose(/^소품$/);
    const grid = within(screen.getByTestId("scene-assistant-private-asset-grid"));
    const pages = within(screen.getByRole("navigation", { name: "소재 목록 페이지" }));
    expect(grid.getAllByRole("button")).toHaveLength(8);
    expect(pages.getByRole("button", { name: "이전 목록" })).toHaveProperty("disabled", true);
    fireEvent.click(pages.getByRole("button", { name: "다음 목록" }));
    expect(grid.getAllByRole("button")).toHaveLength(8);
    expect(grid.queryByRole("button", { name: /Prop Model 1\b/u })).toBeNull();
    expect(grid.getByRole("button", { name: /Prop Model 9\b/u })).toBeTruthy();
    fireEvent.click(pages.getByRole("button", { name: "다음 목록" }));
    expect(grid.getAllByRole("button")).toHaveLength(8);
    expect(grid.getByRole("button", { name: /Prop Model 24/u })).toBeTruthy();
    expect(pages.getByRole("button", { name: "다음 목록" })).toHaveProperty("disabled", true);
    const blocked = grid.getByRole("button", { name: /Prop Model 19/u });
    expect(blocked).toHaveProperty("disabled", true);
    fireEvent.click(blocked);
    expect(host.addCustomModelToScene).not.toHaveBeenCalled();
    expect(importMarketplaceModelFiles).not.toHaveBeenCalled();
  });

  it("검색 결과가 없으면 지우고 다른 분류로 전환해 다시 고를 수 있다", () => {
    const props = makeAssets("Prop", 12), characters = makeAssets("Character", 12);
    const modelLibrary = [...props, ...characters];
    const genericModelClassifications = new Map([...props.map(item => [item.id, "prop" as const] as const),
      ...characters.map(item => [item.id, "character" as const] as const)]);
    const host = createHost({ modelLibrary, genericModelClassifications });
    const open = vi.fn();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={open} />);
    choose(/^소품$/);
    fireEvent.change(screen.getByRole("searchbox", { name: "소품 모델 검색" }), { target: { value: "NOT-FOUND" } });
    expect(screen.getByText("검색한 모델이 없어요.")).toBeTruthy();
    expect(screen.queryByTestId("scene-assistant-private-asset-grid")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "검색 지우기" }));
    expect(within(screen.getByTestId("scene-assistant-private-asset-grid")).getAllByRole("button")).toHaveLength(8);
    fireEvent.change(screen.getByRole("searchbox", { name: "소품 모델 검색" }), { target: { value: "Prop Model 12" } });
    choose(/인물·포즈/);
    expect(screen.getByRole("searchbox", { name: "인물 모델 검색" })).toHaveProperty("value", "");
    const characterGrid = within(screen.getByTestId("scene-assistant-private-asset-grid"));
    expect(characterGrid.getAllByRole("button")).toHaveLength(8);
    expect(characterGrid.queryByRole("button", { name: /Prop Model/u })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "인물 모델 검색" }), { target: { value: "Character Model 12" } });
    expect(characterGrid.getByRole("button", { name: /Character Model 12/u })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 라이브러리 열기" }));
    expect(open).toHaveBeenCalledWith("models");
    expect(host.addCustomModelToScene).not.toHaveBeenCalled();
  });

});
