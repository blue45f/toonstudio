// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CreativeJobHistory } from "./CreativeJobHistory";
import type { CreativeJobManager, CreativeJobSnapshot } from "./creative-job-manager";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko, translateBilingualPair: (_scope: string, ko: string) => ko }));
const empty: CreativeJobSnapshot = { ready: true, busy: false, jobs: [], error: "", legacyImportAvailable: true };
function managerFixture() {
  return {
    getSnapshot: vi.fn(() => empty), subscribe: vi.fn(() => () => undefined), initialize: vi.fn(async () => undefined), retryInitialize: vi.fn(async () => undefined),
    start: vi.fn(async () => null), refresh: vi.fn(async () => undefined), recover: vi.fn(async () => undefined),
    cancel: vi.fn(async () => undefined), getArtifacts: vi.fn(async () => []), remove: vi.fn(async () => false),
    importLegacy: vi.fn(async () => 1), dispose: vi.fn(),
  } satisfies CreativeJobManager;
}
function history(manager: CreativeJobManager, snapshot: CreativeJobSnapshot = empty) {
  return <CreativeJobHistory manager={manager} snapshot={snapshot} onReuse={vi.fn()} onVideo={vi.fn()} onLayer={vi.fn()} />;
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("이전 제작 기록의 명시적 가져오기", () => {
  it("자동으로 가져오지 않고 버튼을 누른 경우에만 가져오기 결과를 표시한다", async () => {
    const manager = managerFixture(); render(history(manager));
    const button = screen.getByRole("button", { name: "이전 작업 확인" });
    expect(screen.getByText(/다른 ToonStudio 탭을 모두 새로고침하거나 닫은 뒤/)).toBeTruthy();
    expect(manager.importLegacy).not.toHaveBeenCalled(); fireEvent.click(button);
    await screen.findByText("1개 작업을 가져왔어요. 이전 기록은 그대로 보존했습니다.");
    expect(manager.importLegacy).toHaveBeenCalledOnce(); expect(manager.start).not.toHaveBeenCalled();
  });

  it("불러오기 중·확인한 범위는 막고 현재 작업이 있는 미확인 범위는 확인을 허용한다", () => {
    const manager = managerFixture(); const view = render(history(manager, { ...empty, busy: true }));
    const button = screen.getByRole("button", { name: "이전 작업 확인" }); expect(button).toHaveProperty("disabled", true);
    fireEvent.click(button); expect(manager.importLegacy).not.toHaveBeenCalled();
    view.rerender(history(manager, { ...empty, legacyImportAvailable: false })); expect(screen.queryByRole("button", { name: "이전 작업 확인" })).toBeNull();
    view.rerender(history(manager, { ...empty, ready: false })); expect(screen.queryByRole("button", { name: "이전 작업 확인" })).toBeNull();
    view.rerender(history(manager, { ...empty, jobs: [{ id: "00000000-0000-4000-8000-000000000001", operation: "image-generate", prompt: "저장한 작업",
      state: "failed", artifactCount: 0, createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z" }] }));
    expect(screen.getByRole("button", { name: "이전 작업 확인" })).toHaveProperty("disabled", false);
  });

  it("가져오기 실패를 안내하고 다시 시도하면 이전 오류를 지운다", async () => {
    const manager = managerFixture(); manager.importLegacy.mockRejectedValueOnce(new Error("이전 원본이 손상됐어요.")); render(history(manager));
    fireEvent.click(screen.getByRole("button", { name: "이전 작업 확인" }));
    expect((await screen.findByRole("alert")).textContent).toBe("이전 원본이 손상됐어요.");
    fireEvent.click(screen.getByRole("button", { name: "이전 작업 확인" }));
    await screen.findByText("1개 작업을 가져왔어요. 이전 기록은 그대로 보존했습니다."); expect(screen.queryByRole("alert")).toBeNull();
  });

  it("다른 관리자로 바뀐 뒤 이전 가져오기의 늦은 응답은 새 화면에 표시하지 않는다", async () => {
    const previous = managerFixture(); const next = managerFixture(); const delayed = Promise.withResolvers<number>();
    previous.importLegacy.mockReturnValue(delayed.promise); const view = render(history(previous));
    fireEvent.click(screen.getByRole("button", { name: "이전 작업 확인" }));
    await waitFor(() => expect(previous.importLegacy).toHaveBeenCalledOnce());
    view.rerender(history(next)); await act(async () => { delayed.resolve(7); await delayed.promise; });
    expect(screen.queryByText(/7개 작업을 가져왔어요/)).toBeNull();
    expect(screen.getByRole("button", { name: "이전 작업 확인" })).toHaveProperty("disabled", false);
  });

  it("커밋 이후 정리만 남으면 저장 실패 경고 대신 저장된 상태를 안내한다", () => {
    render(history(managerFixture(), { ...empty, cleanupPending: true }));
    expect(screen.getByText("작업은 저장됐어요. 남은 보관함 정리는 다음 저장에서 다시 확인합니다.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("저장소 개방 실패의 실제 다시 불러오기 버튼은 명시적 재시도만 호출한다", () => {
    const manager = managerFixture(); render(history(manager, { ...empty, ready: false, error: "저장소 개방 실패" }));
    expect(manager.retryInitialize).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "작업 다시 불러오기" }));
    expect(manager.retryInitialize).toHaveBeenCalledOnce(); expect(manager.initialize).not.toHaveBeenCalled();
    expect(manager.importLegacy).not.toHaveBeenCalled(); expect(manager.start).not.toHaveBeenCalled();
  });
});
