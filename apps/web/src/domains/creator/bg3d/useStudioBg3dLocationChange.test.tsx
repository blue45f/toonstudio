// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dAssetLibraryPanel } from "./StudioBg3dAssetLibraryPanel";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { STUDIO_BG3D_HERO_V1_ENTRIES } from "./studio-bg3d-environment-catalog";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { copyStudioBg3dBundledEnvironmentLibraryEntries } from "./studio-bg3d-bundled-environment-library";
import type { StudioBg3dLocationChange } from "./useStudioBg3dLocationChange";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => <div /> }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const [current, destination] = copyStudioBg3dBundledEnvironmentLibraryEntries();
function offer() {
  return {
    key: "selected-room", name: current.name, actorCount: 2, cameraLocked: false,
    accepts: (id: string) => id !== current.id,
    replace: vi.fn<StudioBg3dLocationChange["replace"]>().mockResolvedValue(true),
  };
}

function professional(locationChange?: StudioBg3dLocationChange) {
  const onAdd = vi.fn();
  render(<StudioBg3dAssetLibraryPanel
    entries={[current, destination]} libraryStatus="ready" deletingModelId={null} isUploading={false}
    importProgress={null} isRestoringScene={false} deviceProfileLabel="데스크톱" onFileChange={vi.fn()}
    onCancelImport={vi.fn()} onAdd={onAdd} onDelete={vi.fn()} locationChange={locationChange}
  />);
  return onAdd;
}

describe("원고 인물이 기다리는 첫 장소", () => {
  function setup() {
    vi.stubGlobal("innerWidth", 375);
    const place = vi.fn<(id: string, signal: AbortSignal) => Promise<boolean>>().mockResolvedValue(true);
    const h = createHost({
      modelLibrary: [current, destination],
      initialLocation: { key: "actor", accepts: id => id !== current.id, place },
    });
    const view = render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
    const grid = within(screen.getByTestId("scene-assistant-env-asset-grid"));
    const panel = screen.getByTestId("studio-bg3d-scene-assistant");
    const target = () => grid.getByRole("button", { name: /인물에 맞춰 배치/ });
    return { h, grid, place, panel, target, view };
  }

  it("장소 찾기로 맞출 수 있는 곳을 고르고 요청을 한 번만 보내 배치 단계로 간다", async () => {
    const { h, grid, place, panel, target } = setup();
    fireEvent.click(screen.getByRole("button", { name: "장소 찾기" }));
    expect(document.activeElement?.getAttribute("aria-labelledby")).toBe("scene-assistant-env-assets-title");
    expect(screen.getByRole("button", { name: "인물에 맞춤" }).getAttribute("aria-pressed")).toBe("true");
    expect(grid.getAllByRole("button")).toHaveLength(1);
    const button = target();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(place).toHaveBeenCalledTimes(1);
    expect(button).toHaveProperty("disabled", true);
    const mobile = STUDIO_BG3D_HERO_V1_ENTRIES.find(entry => entry.desktopAsset.id === destination.id)?.mobileAsset;
    expect(place.mock.calls[0][0]).toBe(mobile?.id);
    await waitFor(() => expect(panel.getAttribute("data-step")).toBe("arrange"));
    expect(panel.getAttribute("data-sheet-state")).toBe("half");
    expect(h.addCustomModelToScene).not.toHaveBeenCalled();
  });

  it("맞춤이 실패해도 검색어와 선택 단계를 보존하고 직접 놓기를 눌렀을 때만 일반 배치한다", async () => {
    const { h, grid, place, panel, target } = setup();
    place.mockResolvedValueOnce(false);
    const search = screen.getByRole("searchbox", { name: "배경 모델 검색" });
    fireEvent.change(search, { target: { value: destination.name } });
    fireEvent.click(target());
    expect((await screen.findByRole("alert")).textContent).toMatch(/배치하지 못했어요.*인물을 그대로 두었어요/);
    expect(h.addCustomModelToScene).not.toHaveBeenCalled();
    expect(panel.getAttribute("data-step")).toBe("choose");
    fireEvent.click(screen.getByRole("button", { name: "직접 놓기" }));
    expect(search).toHaveProperty("value", destination.name);
    expect(grid.getAllByRole("button")).toHaveLength(1);
    fireEvent.change(search, { target: { value: "" } });
    expect(grid.getAllByRole("button")).toHaveLength(2);
    fireEvent.click(grid.getByRole("button", { name: new RegExp(current.name) }));
    await waitFor(() => expect(panel.getAttribute("data-step")).toBe("arrange"));
    expect(place).toHaveBeenCalledTimes(1);
    expect(h.addCustomModelToScene).toHaveBeenCalledTimes(1);
  });

  it("받는 사이에 맞출 인물이 사라져도 놓지 못한 것을 알린다", async () => {
    const { view, h, place, target } = setup();
    let finish!: (ok: boolean) => void;
    place.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(target());
    view.rerender(<StudioBg3dSceneAssistantWorkspace h={{ ...h, initialLocation: undefined }} onOpenProfessional={vi.fn()} />);
    await act(async () => { finish(false); });
    expect(screen.getByRole("alert").textContent).toMatch(/배치하지 못했어요/);
  });

  it.each(["취소", "직접 놓기", "닫기"])("%s 후에 도착한 배경은 장면을 바꾸지 않는다", async action => {
    const { view, h, place, panel, target } = setup();
    let finish!: (ok: boolean) => void;
    place.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    fireEvent.click(target());
    const signal = place.mock.calls[0][1];
    if (action === "닫기") view.unmount();
    else fireEvent.click(screen.getByRole("button", { name: action }));
    expect(signal.aborted).toBe(true);
    await act(async () => { finish(true); });
    expect(panel.getAttribute("data-step")).toBe("choose");
    expect(h.addCustomModelToScene).not.toHaveBeenCalled();
  });
});

describe("선택한 장소 바꾸기", () => {
  it("원고 인물은 카메라와 배치를 유지하고 교체 실패 시 같은 장소를 중복 추가하지 않는다", async () => {
    const action = offer();
    action.replace.mockResolvedValueOnce(false);
    const add = professional({ ...action, actorCount: 1, keepLinkedActor: true });
    fireEvent.click(screen.getByRole("button", { name: "선택한 장소 바꾸기" }));
    expect(screen.getByText(/원고 인물과 카메라는 그대로/)).toBeTruthy();
    expect(screen.queryByText(/추천 구도로 바뀌어요/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(destination.name + ".*바꾸기") }));
    expect(await screen.findByText(/원래 장면을 유지했어요/)).toBeTruthy();
    expect(add).not.toHaveBeenCalled();
  });

  it("선택한 검수 공간이 없으면 추가만 제공한다", () => {
    const add = professional();
    expect(screen.queryByRole("button", { name: "선택한 장소 바꾸기" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: destination.name + " 장면에 추가" }));
    expect(add).toHaveBeenCalledWith(destination.id);
  });

  it("정밀 목록에서도 명시적으로 선택한 뒤에만 같은 사진으로 교체하며, 취소 후 일반 추가로 돌아온다", async () => {
    const action = offer();
    let finish: (value: boolean) => void = () => { throw new Error("요청이 시작되지 않았어요."); };
    action.replace.mockImplementation(() => new Promise<boolean>(resolve => { finish = value => { resolve(value); }; }));
    const add = professional(action);
    fireEvent.click(screen.getByRole("button", { name: "선택한 장소 바꾸기" }));
    expect(screen.getByText(/두 인물을 새 장소의 대화 위치/)).toBeTruthy();
    const target = screen.getByRole("button", { name: new RegExp(destination.name + ".*바꾸기") });
    fireEvent.click(target);
    expect(target).toHaveProperty("disabled", true);
    const [id, signal] = action.replace.mock.calls[0];
    expect(id).toEqual(destination.id);
    expect(add).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "장소 바꾸기 취소" }));
    expect(signal.aborted).toBe(true);
    await act(async () => finish(false));
    fireEvent.click(screen.getByRole("button", { name: destination.name + " 장면에 추가" }));
    expect(add).toHaveBeenCalledWith(destination.id);
  });

  it("간편 목록의 모바일 전송 선택과 검색 결과를 유지하고 성공할 때만 배치 단계로 간다", async () => {
    vi.stubGlobal("innerWidth", 375);
    const change = offer();
    change.replace.mockResolvedValueOnce(false);
    const h = createHost({ modelLibrary: [current, destination], locationChange: { ...change, cameraLocked: true } });
    render(<StudioBg3dSceneAssistantWorkspace h={h} onOpenProfessional={vi.fn()} />);
    const grid = within(screen.getByTestId("scene-assistant-env-asset-grid"));
    fireEvent.change(screen.getByRole("searchbox", { name: "배경 모델 검색" }), { target: { value: destination.name } });
    expect(grid.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "선택한 장소 바꾸기" }));
    expect(screen.getByText(/잠긴 카메라는 그대로/)).toBeTruthy();
    fireEvent.click(grid.getByRole("button", { name: /이 장소로 바꾸기/ }));
    await screen.findByText(/장소를 바꾸지 못했어요/);
    expect(h.addCustomModelToScene).not.toHaveBeenCalled();
    expect(h.addSceneTemplate).not.toHaveBeenCalled();
    fireEvent.click(grid.getByRole("button", { name: /이 장소로 바꾸기/ }));
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").getAttribute("data-step")).toBe("arrange"));
    expect(change.replace).toHaveBeenCalledTimes(2);
    const mobile = STUDIO_BG3D_HERO_V1_ENTRIES.find(entry => entry.desktopAsset.id === destination.id)?.mobileAsset;
    expect(mobile).toBeDefined();
    expect(change.replace.mock.calls[0][0]).toBe(mobile?.id);
  });
});
