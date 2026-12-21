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
