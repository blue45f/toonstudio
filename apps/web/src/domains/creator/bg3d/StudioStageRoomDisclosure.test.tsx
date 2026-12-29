// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { StudioBg3dProStagingDrawer } from "./StudioBg3dProStagingDrawer";
import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { useStageStatus } from "./use-stage-status";
import { placeStageRoomLayout } from "./studio-stage-room-placement";

vi.mock("./studio-stage-room-placement", () => ({ placeStageRoomLayout: vi.fn() }));
vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));

const place = vi.mocked(placeStageRoomLayout);

beforeEach(() => {
  place.mockReset();
  useI18n.getState().setLang("ko");
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function chooseProps() {
  fireEvent.click(screen.getByRole("button", { name: "놓을 것: 배경·구도" }));
  fireEvent.click(within(screen.getByRole("group", { name: "만들 장면 종류" })).getByText("소품"));
}

async function classroom(title = "가구 세트 추가") {
  const summary = screen.getByText(title).closest("summary");
  if (!summary) throw new Error("가구 세트 제목이 없습니다.");
  const details = summary.closest("details");
  if (!details) throw new Error("가구 세트 펼침 패널이 없습니다.");
  const toggled = new Promise<void>(resolve => details.addEventListener("toggle", () => resolve(), { once: true }));
  await act(async () => {
    fireEvent.click(summary);
    await toggled;
  });
  await act(async () => { await vi.dynamicImportSettled(); });
  fireEvent.click(await screen.findByTestId("stage-room-preset-classroom"));
  const apply = screen.getByTestId<HTMLButtonElement>("stage-layout-apply");
  const list = within(screen.getByTestId("stage-layout-objects"));
  fireEvent.click(list.getByLabelText("칠판 위치 조절"));
  const slider = list.getByLabelText<HTMLInputElement>("칠판 X 좌우");
  fireEvent.change(slider, { target: { value: "0.66" } });
  return { summary, apply, slider };
}

describe("간편·정밀 화면의 가구 세트", () => {
  it("같은 배치 대상에서 되돌린 안내는 다시 나타나지 않고 같은 문구의 다른 알림은 남긴다", () => {
    let revision = 2;
    const target = { host: createHost(), refresh: vi.fn(), sessionKey: "a", readRevision: () => revision };
    const { result, rerender } = renderHook(() => useStageStatus(target));
    act(() => result.current.announceRoom("추가했습니다."));
    revision++;
    rerender();
    expect(result.current.message).toBeNull();
    revision--;
    rerender();
    expect(result.current.message).toBeNull();
    act(() => {
      result.current.announceRoom("추가했습니다.");
      result.current.setMessage("추가했습니다.");
    });
    revision++;
    rerender();
    expect(result.current.message).toBe("추가했습니다.");
  });

  it("다른 작업의 안내를 배치 이력과 함께 지우지 않는다", () => {
    const host = createHost();
    let revision = 1;
    const { result, rerender } = renderHook(() => useStageStatus({
      host, refresh: vi.fn(), sessionKey: "room", readRevision: () => revision,
    }));
    act(() => result.current.announceRoom("추가했습니다."));
    expect(result.current.message).toBe("추가했습니다.");
    act(() => result.current.setMessage("두 사람 시선을 맞췄어요."));
    revision++;
    rerender();
    expect(result.current.message).toBe("두 사람 시선을 맞췄어요.");
  });

  it.each([false, true])("장면에 더하기에서 가구를 놓으면 배역과 카메라를 그대로 두고 배치 단계로 돌아온다 (모바일 %s)", async mobile => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: mobile && query === "(max-width: 1023px)",
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    const actorIds = ["lead"];
    const host = createHost({
      operation: "update", sharedCharacterCaptureElementIds: actorIds, importMarketplaceModelFiles: vi.fn(),
      beginStageImport: vi.fn(), updateCameraLens: vi.fn(),
    });
    const refresh = vi.fn(), professional = vi.fn();
    let revision = 2;
    const view = () => <StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={professional}
      roomPlacement={{ host, refresh, sessionKey: "cut", readRevision: () => revision }} />;
    const { rerender } = render(view());
    const assistant = screen.getByTestId("studio-bg3d-scene-assistant");
    expect(assistant.dataset.step).toBe("arrange");
    fireEvent.click(screen.getByText("가구·물건 선택"));
    const { summary, apply, slider } = await classroom();
    fireEvent.click(summary);
    await waitFor(() => expect(apply.disabled).toBe(true));
    fireEvent.click(summary);
    await waitFor(() => expect(apply.disabled).toBe(false));
    expect(slider.value).toBe("0.66");
    expect(assistant.dataset.sheetState).toBe("full");
    place.mockResolvedValueOnce(true);
    fireEvent.click(apply);
    const notice = await screen.findByText(/장면에 소품 5개를 추가했습니다/);
    expect(document.activeElement).toBe(notice);
    expect(assistant.dataset.step).toBe("arrange");
    expect(assistant.dataset.sheetState).toBe("half");
    expect(place).toHaveBeenCalledOnce();
    expect(place.mock.calls[0][0]).toBe(host);
    expect(place.mock.calls[0][1][0].position).toEqual([.66, 0, -4]);
    expect(place.mock.calls[0][4]).toBe(false);
    expect(host.sharedCharacterCaptureElementIds).toBe(actorIds);
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(host.updateCameraLens).not.toHaveBeenCalled();
    expect(host.handleInsert).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledOnce();
    expect(professional).not.toHaveBeenCalled();
    rerender(view());
    expect(notice.isConnected).toBe(true);
    // 키보드로 취소한 뒤 다시 실행해도 이전 배치의 알림과 초점을 되살리지 않는다.
    revision++;
    rerender(view());
    expect(notice.isConnected).toBe(false);
    revision++;
    rerender(view());
    expect(screen.queryByText(/장면에 소품 5개를 추가했습니다/)).toBeNull();
  });

  it("빈 원고의 소품에서 Esc로 접으면 좌표를 남기고 명시적으로 중단하면 목록을 비운다", async () => {
    const host = createHost({ importMarketplaceModelFiles: vi.fn(), beginStageImport: vi.fn() });
    const refresh = vi.fn();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()}
      roomPlacement={{ host, refresh, sessionKey: "cut" }} />);
    expect(screen.queryByTestId("stage-room-layout")).toBeNull();
    chooseProps();
    const { apply, slider, summary } = await classroom();
    slider.focus();
    fireEvent.keyDown(slider, { key: "Escape" });
    expect(document.activeElement).toBe(summary);
    expect(apply.disabled).toBe(true);
    fireEvent.click(summary);
    await waitFor(() => expect(apply.disabled).toBe(false));
    expect(slider.value).toBe("0.66");
    const delayed = Promise.withResolvers<boolean>();
    place.mockReturnValueOnce(delayed.promise);
    fireEvent.click(apply);
    const cancel = screen.getByTestId("stage-layout-cancel");
    expect(document.activeElement).toBe(cancel);
    fireEvent.click(cancel);
    expect(place.mock.calls[0][2].aborted).toBe(true);
    expect(document.activeElement).toBe(summary);
    await act(async () => { delayed.resolve(true); await delayed.promise; });
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(summary);
    expect((await screen.findByTestId<HTMLButtonElement>("stage-layout-apply")).disabled).toBe(true);
    expect(screen.queryByLabelText("칠판 위치 조절")).toBeNull();
  });

  it("요청 중 목록을 접으면 이전 배치를 중단하고 같은 자리로 재시도할 수 있다", async () => {
    const host = createHost({ importMarketplaceModelFiles: vi.fn(), beginStageImport: vi.fn() });
    const refresh = vi.fn();
    render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()}
      roomPlacement={{ host, refresh, sessionKey: "cut" }} />);
    chooseProps();
    const { summary, apply } = await classroom();
    const delayed = Promise.withResolvers<boolean>();
    place.mockReturnValueOnce(delayed.promise).mockResolvedValueOnce(false);
    fireEvent.click(apply);
    fireEvent.click(summary);
    expect(place.mock.calls[0][2].aborted).toBe(true);
    expect(document.activeElement).toBe(summary);
    // 네이티브 toggle이 전달되기 전에 다시 열거나 이전 응답이 도착해도 장면은 그대로다.
    fireEvent.click(summary);
    place.mock.calls[0][3]?.();
    expect(refresh).not.toHaveBeenCalled();
    await waitFor(() => expect(apply.disabled).toBe(false));
    fireEvent.click(apply);
    await screen.findByText(/배치하지 못했습니다/);
    expect(document.activeElement).toBe(apply);
    expect(place.mock.calls[1][1]).toEqual(place.mock.calls[0][1]);
    await act(async () => { place.mock.calls[0][3]?.(); delayed.resolve(true); await delayed.promise; });
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByText(/배치하지 못했습니다/)).toBeTruthy();
  });

  it.each(["원고", "세션", "닫기"])("%s 변경 후 이전 수신을 취소하고 다른 장면에 목록을 남기지 않는다", async change => {
    const host = createHost({ importMarketplaceModelFiles: vi.fn(), beginStageImport: vi.fn() });
    const refresh = vi.fn(), message = vi.fn(), close = vi.fn();
    const drawer = (documentId: string, sessionKey: string, ready = true) => (
      <StudioBg3dProStagingDrawer axis180Locked={false} axisSide={1} onToggleAxis180Lock={vi.fn()}
        onChangeAxisSide={vi.fn()} onGroundSnap={vi.fn()} onStatusMessage={message} onClose={close}
        targetDocumentId={documentId} targetCutIndex={0} roomPlacement={{ host, refresh, ready, sessionKey }} />
    );
    const ui = render(drawer("page", "first"));
    const { summary, apply, slider } = await classroom("장면별 소품 배치");
    slider.focus();
    fireEvent.keyDown(slider, { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(summary);
    expect(apply.disabled).toBe(true);
    fireEvent.click(summary);
    await waitFor(() => expect(apply.disabled).toBe(false));
    ui.rerender(drawer("page", "first", false));
    expect(apply.disabled).toBe(true);
    ui.rerender(drawer("page", "first"));
    expect(slider.value).toBe("0.66");
    const delayed = Promise.withResolvers<boolean>();
    place.mockReturnValueOnce(delayed.promise);
    fireEvent.click(apply);
    if (change === "닫기") ui.rerender(<div />);
    ui.rerender(drawer(change === "원고" ? "other" : "page", change === "세션" ? "second" : "first"));
    expect(place.mock.calls[0][2].aborted).toBe(true);
    await act(async () => { delayed.resolve(true); await delayed.promise; });
    expect(message).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("장면별 소품 배치"));
    expect((await screen.findByTestId<HTMLButtonElement>("stage-layout-apply")).disabled).toBe(true);
    expect(screen.queryByLabelText("칠판 위치 조절")).toBeNull();
  });
});
