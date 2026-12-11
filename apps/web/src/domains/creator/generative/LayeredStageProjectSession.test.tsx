// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { deviceCompareAndSet, deviceRead, layeredTestDatabase } from "./__tests__/layered-stage-storage-fixture";
import { createInitialWorkbenchState } from "./layered-stage-canvas-engine";
import { LAYERED_WORKBENCH_NAMESPACE } from "./layered-stage-storage-authority";
import { loadWorkbenchFromLocalDb, saveWorkbenchToLocalDb, workbenchStorageKey } from "./layered-stage-storage-and-psd";
import { StudioLayeredStageWorkbench, type LayeredStageWorkbenchActivity } from "./StudioLayeredStageWorkbench";
import { layeredProjectDocumentId } from "./use-layered-stage-document";

const session = vi.hoisted(() => ({
  actor: "actor-a" as string | null,
  processing: false,
  discardPending: vi.fn(),
}));
vi.mock("@/domains/auth/public/session/use-auth-actor-id", () => ({ useAuthActorId: () => session.actor }));
vi.mock(import("@/shared/lib/i18n-bilingual-copy"), async (importOriginal) => ({
  ...await importOriginal(),
  useBilingual: () => (ko: string) => ko,
}));
vi.mock("./use-layered-stage-generation", () => ({
  useLayeredStageGeneration: () => ({ busy: session.processing, discardPending: session.discardPending }),
}));

const activity = vi.fn<(value: LayeredStageWorkbenchActivity) => void>();
const workbench = (projectId: string, file?: File) =>
  <StudioLayeredStageWorkbench projectId={projectId} onActivityChange={activity}
    incomingPsd={file ? { id: projectId, file } : undefined} />;

async function seed(projectId: string, name: string, actor: string | null = "actor-a") {
  const source = createInitialWorkbenchState(4, 4);
  await saveWorkbenchToLocalDb({
    ...source,
    documentId: layeredProjectDocumentId(projectId),
    layers: source.layers.map((layer, index) => index === 0 ? { ...layer, name } : layer),
  }, actor);
}

async function openAndEdit() {
  const view = render(workbench("A"));
  await screen.findByText("작품 A의 원본");
  const add = screen.getByRole("button", { name: "새 레이어" });
  await waitFor(() => expect(add.hasAttribute("disabled")).toBe(false));
  fireEvent.click(add);
  expect(screen.getByText("레이어 (5)")).toBeTruthy();
  expect(activity.mock.lastCall?.[0].saving).toBe(true);
  return view;
}

// 실제 메모리 SQLite의 첫 원고 쓰기만 보류한다. 새 작품의 읽기·기존 원고의 저장은 제품 코드를 거친다.
function holdWrite() {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  deviceCompareAndSet.mockImplementationOnce(async (...args) => {
    entered.resolve();
    await release.promise;
    return layeredTestDatabase().kvCompareAndSet(...args);
  });
  return { entered: entered.promise, release };
}

beforeEach(async () => {
  session.actor = "actor-a";
  session.processing = false;
  activity.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  await seed("A", "작품 A의 원본");
  await seed("B", "작품 B의 원본");
  await seed("C", "작품 C의 원본");
  deviceRead.mockClear();
  deviceCompareAndSet.mockClear();
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("레이어 원고의 작품 전환과 저장", () => {
  it("A 저장 중 B와 C를 연달아 요청하면 A 저장 완료 뒤 C만 열고 C의 PSD를 전달한다", async () => {
    const write = holdWrite();
    const view = await openAndEdit();
    await write.entered;
    const oldStatus = screen.getByRole("status", { name: "원고 저장 상태" });
    view.rerender(workbench("B", new File(["B"], "B.psd")));
    expect(screen.queryByText("B.psd")).toBeNull();
    view.rerender(workbench("C", new File(["C"], "C.psd")));
    expect(screen.queryByText("C.psd")).toBeNull();
    expect(screen.getByRole("status", { name: "원고 저장 상태" })).toBe(oldStatus);
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
    await act(async () => { write.release.resolve(); });
    await screen.findByText("작품 C의 원본");
    expect(screen.getByText("C.psd")).toBeTruthy();
    expect(screen.queryByText("작품 A의 원본")).toBeNull();
    expect(deviceRead).not.toHaveBeenCalledWith(LAYERED_WORKBENCH_NAMESPACE, workbenchStorageKey("actor-a", layeredProjectDocumentId("B")));
    expect(deviceCompareAndSet).toHaveBeenCalledTimes(1);
    expect((await loadWorkbenchFromLocalDb("actor-a", layeredProjectDocumentId("A")))?.layers).toHaveLength(5);
    expect((await loadWorkbenchFromLocalDb("actor-a", layeredProjectDocumentId("C")))?.layers).toHaveLength(4);
  });

  it("자동 저장 실패 시 A의 편집본을 유지하고 재시도가 실제로 저장된 뒤 최신 요청으로 이동한다", async () => {
    deviceCompareAndSet.mockRejectedValueOnce(new DOMException("가득 참", "QuotaExceededError"));
    const view = await openAndEdit();
    view.rerender(workbench("B"));
    const retry = await screen.findByRole("button", { name: "저장소 다시 확인" });
    view.rerender(workbench("C"));
    expect(screen.getByText("작품 A의 원본")).toBeTruthy();
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
    expect(activity.mock.lastCall?.[0].storageError).toContain("저장 공간");
    const retryWrite = holdWrite();
    fireEvent.click(retry);
    expect(retry.hasAttribute("disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: "저장하지 않고 작품 전환" })).toBeNull();
    await retryWrite.entered;
    expect(screen.getByText("작품 A의 원본")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "저장하지 않고 작품 전환" })).toBeNull();
    await act(async () => { retryWrite.release.resolve(); });
    await screen.findByText("작품 C의 원본");
    expect(activity.mock.lastCall?.[0].storageError).toBeNull();
    expect((await loadWorkbenchFromLocalDb("actor-a", layeredProjectDocumentId("A")))?.layers).toHaveLength(5);
  });

  it("저장을 포기하는 확인창을 취소하면 편집본을 유지하고 명시적으로 동의한 경우만 닫는다", async () => {
    deviceCompareAndSet.mockRejectedValueOnce(new Error("기기 저장 오류"));
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const view = await openAndEdit();
    view.rerender(workbench("B"));
    const discard = await screen.findByRole("button", { name: "저장하지 않고 작품 전환" });
    fireEvent.click(discard);
    expect(screen.getByText("레이어 (5)")).toBeTruthy();
    expect(screen.getByText("작품 A의 원본")).toBeTruthy();
    fireEvent.click(discard);
    await screen.findByText("작품 B의 원본");
    expect(confirm).toHaveBeenCalledTimes(2);
    expect((await loadWorkbenchFromLocalDb("actor-a", layeredProjectDocumentId("A")))?.layers).toHaveLength(4);
  });

  it("작업 시작과 작품 변경이 같은 렌더에 들어와도 기존 원고를 닫지 않는다", async () => {
    const view = render(workbench("A"));
    await screen.findByText("작품 A의 원본");
    session.processing = true;
    view.rerender(workbench("B"));
    expect(screen.getByText("작품 A의 원본")).toBeTruthy();
    expect(activity.mock.lastCall?.[0].processing).toBe(true);
    session.processing = false;
    view.rerender(workbench("B"));
    await screen.findByText("작품 B의 원본");
  });

  it.each([
    { change: "계정 변경", actor: "actor-b", name: "다른 계정의 원본" },
    { change: "로그아웃", actor: null, name: "게스트 원본" },
    { change: "같은 계정 재인증", actor: "actor-a", name: "작품 B의 원본" },
  ])("$change 시 대기 중이던 이전 원고와 뒤늦게 실패한 저장 상태를 분리한다", async ({ actor, name }) => {
    if (actor !== "actor-a") await seed("B", name, actor);
    const write = holdWrite();
    const view = await openAndEdit();
    await write.entered;
    view.rerender(workbench("B"));
    expect(screen.getByText("작품 A의 원본")).toBeTruthy();
    const previous = activity.mock.lastCall?.[0].documentIdentity;
    session.actor = actor;
    if (actor === "actor-a") act(() => { useApp.setState({ authGeneration: 1 }); });
    else view.rerender(workbench("B"));
    expect(screen.queryByText("작품 A의 원본")).toBeNull();
    expect(screen.queryByText("레이어 (5)")).toBeNull();
    await screen.findByText(name);
    const active = activity.mock.lastCall?.[0].documentIdentity;
    expect(active).not.toBe(previous);
    await act(async () => { write.release.reject(new Error("이전 세션의 저장 오류")); });
    expect(activity.mock.lastCall?.[0]).toMatchObject({ documentIdentity: active, saving: false, storageError: null });
    expect(screen.queryByText("이전 세션의 저장 오류")).toBeNull();
    expect((await loadWorkbenchFromLocalDb(actor, layeredProjectDocumentId("B")))?.layers).toHaveLength(4);
  });
});
