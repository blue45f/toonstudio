// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeDevice } from "../../planning/__tests__/planning-device-database";
import { useApp } from "@/shared/lib/store";
import { StudioComicWorldPanel } from "./StudioComicWorldPanel";
import { StudioComicScenePlacePicker } from "./StudioComicScenePlacePicker";
import { initialStudioComicWorldState } from "./studio-comic-world-sync";
import { useStudioComicWorldLibrary, type StudioComicWorldLibraryController } from "./useStudioComicWorldLibrary";
import { createStudioComicPlaceSnapshot } from "./studio-comic-world-scene";
import { worldDeferred, worldDocument, worldPlace, worldServer } from "./studio-comic-world-test-support";

beforeEach(() => useApp.setState({ userId: null, sessionToken: null, authGeneration: 1 }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); useApp.setState({ userId: null, sessionToken: null }); });

function library(ownerId: string | null = null): StudioComicWorldLibraryController {
  return { state: { ...initialStudioComicWorldState(ownerId), ready: true, status: "local" },
    saveDocument: vi.fn(async () => {}), sync: vi.fn(async () => {}), retry: vi.fn(async () => {}),
    resolveConflict: vi.fn(async () => {}), resolveDeviceConflict: vi.fn(async () => {}) };
}

describe("장소 자료실과 컷 선택 UI", () => {
  it("저장 실패 뒤 입력을 유지하고 재시도하며 중복 클릭을 합친다", async () => {
    const controller = library(); const gate = worldDeferred<void>();
    controller.saveDocument = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue(undefined);
    render(<StudioComicWorldPanel library={controller} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 추가" }));
    fireEvent.change(screen.getByLabelText("장소 이름 · 80자"), { target: { value: "밤의 항구" } });
    fireEvent.change(screen.getByLabelText("장소 묘사 · 4,000자"), { target: { value: "원문 설명" } });
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    fireEvent.click(screen.getByRole("button", { name: "저장 중…" }));
    expect(controller.saveDocument).toHaveBeenCalledOnce();
    await act(async () => { gate.reject(new Error("기기 저장 실패")); });
    expect(screen.getByRole("alert").textContent).toContain("기기 저장 실패");
    expect(screen.getByLabelText<HTMLInputElement>("장소 이름 · 80자").value).toBe("밤의 항구");
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    await waitFor(() => expect(controller.saveDocument).toHaveBeenCalledTimes(2));
  });

  it("계정 전환 시 이전 계정에서 열던 편집 입력을 숨긴다", () => {
    useApp.setState({ userId: "actor-a" }); const a = library("actor-a"); const view = render(<StudioComicWorldPanel library={a} />);
    fireEvent.click(screen.getByRole("button", { name: "장소 추가" }));
    fireEvent.change(screen.getByLabelText("장소 이름 · 80자"), { target: { value: "A의 비공개 장소" } });
    act(() => useApp.setState({ userId: "actor-b", authGeneration: 2 }));
    view.rerender(<StudioComicWorldPanel library={library("actor-b")} />);
    expect(screen.queryByDisplayValue("A의 비공개 장소")).toBeNull();
    expect(screen.queryByLabelText("장소 이름 · 80자")).toBeNull();
  });

  it("장소 변경은 명시 갱신 때만 적용하고 저장 실패 뒤 기존 snapshot을 유지한다", async () => {
    const state = { ownerId: null, revision: 1, document: worldDocument };
    const snapshot = await createStudioComicPlaceSnapshot(state, worldPlace.id);
    const onChange = vi.fn().mockRejectedValueOnce(new Error("컷 저장 실패")).mockResolvedValue(undefined);
    render(<StudioComicScenePlacePicker library={{ ...state, document: { ...worldDocument, places: [{ ...worldPlace, description: "새 묘사" }] } }} scene={{ imagePrompt: "원래 컷", worldPlaceSnapshot: snapshot }} onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled(); expect(screen.getByText(/저장한 설정을 유지/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "최신 장소로 갱신" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("컷 저장 실패"));
    expect(snapshot.description).toBe("푸른 지붕과 낮은 선착장");
    fireEvent.click(screen.getByRole("button", { name: "장소 해제" }));
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2));
    expect(onChange.mock.calls[1]?.[0]).toMatchObject({ imagePrompt: "원래 컷" });
    expect(onChange.mock.calls[1]?.[0]).toHaveProperty("worldPlaceSnapshot", undefined);
  });

  it("구형 바이블과 자료실 장소의 ID가 같아도 명시 선택 전에는 연결하지 않는다", async () => {
    const library = { ownerId: null, revision: 1, document: worldDocument };
    const legacy = {
      version: 1 as const, placeId: worldPlace.id, placeVersion: "v1", bibleRevision: 2,
      name: "기존 역", description: "원본 장소 설정", contextRules: [], worldRules: [], referenceAssetIds: [],
      rightsStatus: "allowed" as const, canSendToExternalProvider: true as const,
    };
    const onChange = vi.fn();
    render(<StudioComicScenePlacePicker library={library} scene={{ imagePrompt: "원래 컷", worldPlaceSnapshot: legacy }} onChange={onChange} />);

    expect(screen.getByText(/기존 역 · 원고에 저장된 장소/)).toBeTruthy();
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe("");
    expect(screen.queryByRole("button", { name: "최신 장소로 갱신" })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: worldPlace.id } });
    await waitFor(() => expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      worldPlaceSnapshot: expect.objectContaining({ ownerId: null, instanceId: worldPlace.instanceId }),
    })));
  });

  it("삭제 후 같은 id의 새 장소를 자동으로 사용하지 않는다", async () => {
    const state = { ownerId: null, revision: 1, document: worldDocument };
    const snapshot = await createStudioComicPlaceSnapshot(state, worldPlace.id); const onChange = vi.fn();
    render(<StudioComicScenePlacePicker library={{ ...state, document: { ...worldDocument, places: [{ ...worldPlace, instanceId: "recreated" }] } }} scene={{ imagePrompt: "컷", worldPlaceSnapshot: snapshot }} onChange={onChange} />);
    expect(screen.getByRole("alert").textContent).toContain("새로 만들어졌어요");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "최신 장소로 갱신" }).disabled).toBe(true); expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "장소 해제" }).disabled).toBe(false);
  });

  it("StrictMode 재연결 뒤에도 기기 자료실을 정상 복원한다", async () => {
    const hook = renderHook(() => useStudioComicWorldLibrary(), { wrapper: ({ children }) => <StrictMode>{children}</StrictMode> });
    await waitFor(() => expect(hook.result.current.state.ready).toBe(true));
    await act(async () => { await hook.result.current.saveDocument(worldDocument, hook.result.current.state.localRevision); });
    expect(hook.result.current.state.document).toEqual(worldDocument); hook.unmount();
  });

  it("실제 저장 세션의 낙관적 초안도 I/O 실패 후 같은 폼에서 다시 저장한다", async () => {
    function Harness() { const controller = useStudioComicWorldLibrary(); return <StudioComicWorldPanel library={controller} />; }
    render(<Harness />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "장소 추가" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "장소 추가" }));
    fireEvent.change(screen.getByLabelText("장소 이름 · 80자"), { target: { value: "실제 재시도 장소" } });
    writeDevice.mockRejectedValueOnce(new Error("저장 공간 부족"));
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    await waitFor(() => expect(screen.getAllByRole("alert").some(element => element.textContent?.includes("저장 공간 부족"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "장소 저장" }));
    await waitFor(() => expect(screen.queryByLabelText("장소 이름 · 80자")).toBeNull());
    expect(screen.getByText("실제 재시도 장소")).toBeTruthy();
  });

  it("독립 검토에서 쓰는 실제 hook sync는 계정 ACK 전에는 완료되지 않는다", async () => {
    const ack = worldDeferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(worldServer())).mockReturnValueOnce(ack.promise);
    vi.stubGlobal("fetch", fetcher); useApp.setState({ userId: "actor-a", sessionToken: "fixture-a", authGeneration: 1 });
    const hook = renderHook(() => useStudioComicWorldLibrary());
    await waitFor(() => expect(hook.result.current.state.status).toBe("synced"));
    await act(async () => hook.result.current.saveDocument(worldDocument, hook.result.current.state.localRevision));
    let completed = false;
    let saving: Promise<void> = Promise.resolve();
    await act(async () => { saving = hook.result.current.sync().then(() => { completed = true; }); });
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(completed).toBe(false);
    await act(async () => { ack.resolve(Response.json(worldServer(worldDocument, 1))); await saving; });
    expect(completed).toBe(true); expect(hook.result.current.state.dirty).toBe(false);
    expect(hook.result.current.state.status).toBe("synced"); hook.unmount();
  });

  it("실제 hook sync는 서버 오류를 호출자에게 전하고 다음 저장에서 조회와 ACK까지 마친다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(worldServer()))
      .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(Response.json(worldServer()))
      .mockResolvedValueOnce(Response.json(worldServer(worldDocument, 1)));
    vi.stubGlobal("fetch", fetcher); useApp.setState({ userId: "actor-a", sessionToken: "fixture-a", authGeneration: 1 });
    const hook = renderHook(() => useStudioComicWorldLibrary());
    await waitFor(() => expect(hook.result.current.state.status).toBe("synced"));
    await act(async () => hook.result.current.saveDocument(worldDocument, hook.result.current.state.localRevision));
    await act(async () => { await expect(hook.result.current.sync()).rejects.toThrow("기기 초안을 보존"); });
    expect(hook.result.current.state.document).toEqual(worldDocument); expect(hook.result.current.state.dirty).toBe(true);
    await act(async () => hook.result.current.sync());
    expect(fetcher).toHaveBeenCalledTimes(4); expect(hook.result.current.state.dirty).toBe(false);
    expect(hook.result.current.state.status).toBe("synced"); hook.unmount();
  });

  it("이전 계정의 늦은 조회가 현재 계정 hook 화면을 바꾸지 않는다", async () => {
    const a = worldDeferred<Response>();
    const fetcher = vi.fn<typeof fetch>().mockReturnValueOnce(a.promise)
      .mockResolvedValue(Response.json({ ...worldServer({ ...worldDocument, places: [{ ...worldPlace, name: "B의 장소" }] }, 1), ownerId: "actor-b" }));
    vi.stubGlobal("fetch", fetcher); useApp.setState({ userId: "actor-a", sessionToken: "fixture-a", authGeneration: 1 });
    const hook = renderHook(() => useStudioComicWorldLibrary());
    await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    act(() => useApp.setState({ userId: "actor-b", sessionToken: "fixture-b", authGeneration: 2 }));
    await waitFor(() => expect(hook.result.current.state.document.places[0]?.name).toBe("B의 장소"));
    await act(async () => { a.resolve(Response.json(worldServer(worldDocument, 5))); });
    expect(hook.result.current.state.ownerId).toBe("actor-b");
    expect(hook.result.current.state.document.places[0]?.name).toBe("B의 장소"); hook.unmount();
  });
});
