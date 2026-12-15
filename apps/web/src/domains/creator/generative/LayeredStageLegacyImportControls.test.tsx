// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { createInitialWorkbenchState, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import * as reader from "./layered-stage-legacy-reader";
import { LayeredStageLegacyImportControls } from "./LayeredStageLegacyImportControls";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb } from "./layered-stage-storage-and-psd";
import { useLayeredStageDocument } from "./use-layered-stage-document";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../workspace/local-database-commit-outcome";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("./layered-stage-canvas-engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./layered-stage-canvas-engine")>();
  return { ...actual, createInitialWorkbenchState: (width = 2, height = 2) => actual.createInitialWorkbenchState(width, height) };
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function Harness() {
  const state = useLayeredStageDocument("actor-a");
  return <>
    <output aria-label="현재 원고">{state.document.title}</output>
    <output aria-label="저장 상태">{state.saved ? "saved" : "pending"}</output>
    <button type="button" onClick={() => state.edit((document) => ({ ...document, title: "미저장 새 편집" }))}>현재 편집</button>
    <button type="button" onClick={() => state.undo()}>원고 실행 취소</button>
    <button type="button" onClick={() => state.retryStorage()}>저장 재시도</button>
    <LayeredStageLegacyImportControls actorId="actor-a" documentId={state.document.documentId}
      documentIdentity={state.documentIdentity} revision={state.revision}
      disabled={state.hydrating || state.importing || !state.canRetryLoad} buttonClass="min-h-11"
      onImportDocument={state.importDocument} onRestoreRecipes={() => undefined} />
  </>;
}
const current = () => screen.getByLabelText("현재 원고").textContent;
const read = () => fireEvent.click(screen.getByRole("button", { name: "이전 기기 원고 가져오기" }));
const confirm = () => fireEvent.click(screen.getByRole("button", { name: "확인 후 가져와 저장" }));
const success = () => screen.queryByText(/새 기기 저장소에 저장했어요/u);
const canonicalWrites = () => deviceCompareAndSet.mock.calls.filter(([namespace]) => namespace === LAYERED_WORKBENCH_NAMESPACE);
async function ready() {
  render(<Harness />);
  await waitFor(() => expect(current()).toBe("현재 원고 원문"));
  expect(screen.getByRole("button", { name: "이전 기기 원고 가져오기" }).hasAttribute("disabled")).toBe(false);
}
beforeEach(async () => {
  await saveWorkbenchToLocalDb({ ...createInitialWorkbenchState(), title: "현재 원고 원문" }, "actor-a");
  vi.spyOn(reader, "readLegacyLayeredStageDocument").mockResolvedValue({ ...createInitialWorkbenchState(), title: "이전 기기 원문" });
  deviceCompareAndSet.mockClear();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("명시 가져오기 미리보기와 저장 ACK", () => {
  it("부팅에서는 이전 저장소를 읽지 않으며 미리보기·취소도 현재 원고를 바꾸지 않는다", async () => {
    await ready();
    expect(reader.readLegacyLayeredStageDocument).not.toHaveBeenCalled();
    read();
    await screen.findByRole("region", { name: "이전 데이터 확인" });
    expect(reader.readLegacyLayeredStageDocument).toHaveBeenCalledExactlyOnceWith("actor-a", "local-layered-document");
    expect(current()).toBe("현재 원고 원문");
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("region", { name: "이전 데이터 확인" })).toBeNull();
    expect(current()).toBe("현재 원고 원문");
  });

  it("실제 SQLite 저장 ACK 뒤에만 원고·성공 표시가 바뀌고 이전 작업을 실행 취소로 복원한다", async () => {
    await ready(); read();
    await screen.findByRole("region", { name: "이전 데이터 확인" });
    const gate = deferred<void>();
    deviceCompareAndSet.mockImplementation(async (...args) => {
      if (args[0] === LAYERED_WORKBENCH_NAMESPACE) await gate.promise;
      return layeredTestDatabase().kvCompareAndSet(...args);
    });
    confirm();
    await waitFor(() => expect(canonicalWrites()).toHaveLength(1));
    expect(current()).toBe("현재 원고 원문");
    expect(success()).toBeNull();
    await act(async () => gate.resolve());
    await waitFor(() => expect(current()).toBe("이전 기기 원문"));
    expect(success()).toBeTruthy();
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("이전 기기 원문");
    fireEvent.click(screen.getByRole("button", { name: "원고 실행 취소" }));
    expect(current()).toBe("현재 원고 원문");
  });

  it("미리보기 뒤 편집한 원문은 덮어쓰지 않고 재검토를 요구한다", async () => {
    await ready(); read();
    await screen.findByRole("region", { name: "이전 데이터 확인" });
    fireEvent.click(screen.getByRole("button", { name: "현재 편집" }));
    confirm();
    expect((await screen.findByRole("alert")).textContent).toMatch(/현재 작업은 보존/u);
    expect(current()).toBe("미저장 새 편집");
    expect(success()).toBeNull();
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });

  it("읽기 중 A→B→A 인증 전환은 오래된 미리보기와 쓰기를 거절한다", async () => {
    const gate = deferred<WorkbenchDocumentState>();
    vi.mocked(reader.readLegacyLayeredStageDocument).mockReturnValueOnce(gate.promise);
    await ready(); read();
    await waitFor(() => expect(reader.readLegacyLayeredStageDocument).toHaveBeenCalledOnce());
    act(() => {
      useApp.setState({ userId: "actor-b", authGeneration: 1 });
      useApp.setState({ userId: null, authGeneration: 2 });
    });
    await act(async () => gate.resolve({ ...createInitialWorkbenchState(), title: "늦은 이전 원고" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/계정이나 현재 원고/u);
    expect(screen.queryByRole("region", { name: "이전 데이터 확인" })).toBeNull();
    expect(current()).toBe("현재 원고 원문");
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });

  it("저장 거절 때 현재 원고와 미리보기를 남기고 성공을 표시하지 않는다", async () => {
    await ready(); read();
    await screen.findByRole("region", { name: "이전 데이터 확인" });
    deviceCompareAndSet.mockImplementation(async (...args) => {
      if (args[0] === LAYERED_WORKBENCH_NAMESPACE) throw new DOMException("공간 부족", "QuotaExceededError");
      return layeredTestDatabase().kvCompareAndSet(...args);
    });
    confirm();
    expect((await screen.findByRole("alert")).textContent).toMatch(/저장 공간이 부족/u);
    expect(current()).toBe("현재 원고 원문");
    expect(screen.getByRole("region", { name: "이전 데이터 확인" })).toBeTruthy();
    expect(success()).toBeNull();
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("현재 원고 원문");
  });

  it("ACK가 유실된 가져오기는 현재 화면을 유지하고 후속 자동 저장·재시도를 중단한다", async () => {
    await ready(); read();
    await screen.findByRole("region", { name: "이전 데이터 확인" });
    deviceCompareAndSet.mockImplementation(async (...args) => {
      const committed = await layeredTestDatabase().kvCompareAndSet(...args);
      if (args[0] === LAYERED_WORKBENCH_NAMESPACE) throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("lost ACK"));
      return committed;
    });
    confirm();
    await screen.findByRole("alert");
    expect(current()).toBe("현재 원고 원문");
    expect(success()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "현재 편집" }));
    fireEvent.click(screen.getByRole("button", { name: "저장 재시도" }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 420)));
    expect(canonicalWrites()).toHaveLength(1);
    expect((await loadWorkbenchFromLocalDb("actor-a"))?.title).toBe("이전 기기 원문");
    expect(current()).toBe("미저장 새 편집");
  });

  it("읽기 실패를 이전 자료 없음으로 숨기지 않는다", async () => {
    vi.mocked(reader.readLegacyLayeredStageDocument).mockRejectedValueOnce(new Error("다른 탭으로 읽기 차단"));
    await ready(); read();
    expect((await screen.findByRole("alert")).textContent).toMatch("읽기 차단");
    expect(screen.queryByText(/이전 기기 원고가 없어요/u)).toBeNull();
    expect(current()).toBe("현재 원고 원문");
    expect(deviceCompareAndSet).not.toHaveBeenCalled();
  });
});
