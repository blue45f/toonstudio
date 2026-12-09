// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAiSettings } from "../ai/studio-ai-client";
import type {
  CreativeImageBatchOptions, CreativeImageBatchSummary, CreativeImageRequest, CreativeImageResult,
} from "./creative-image-engine";
import type { CreativeImageInput } from "./creative-image-files";
import type { CreativeImageScope } from "./creative-image-history";
import { createCreativeImagePendingStore } from "./creative-image-pending";
import { StudioCreativeImageWorkspace } from "./StudioCreativeImageWorkspace";

const mocks = vi.hoisted(() => ({
  connected: true,
  revision: 1,
  list: vi.fn<(scope: { ownerId: string; projectId: string }) => Promise<CreativeImageResult[]>>(),
  save: vi.fn<(scope: { ownerId: string; projectId: string }, result: CreativeImageResult) => Promise<void>>(),
  remove: vi.fn<(scope: { ownerId: string; projectId: string }, id: string) => Promise<void>>(),
  run: vi.fn<(settings: StudioAiSettings, request: CreativeImageRequest, options: CreativeImageBatchOptions) => Promise<CreativeImageBatchSummary>>(),
  validate: vi.fn(),
  read: vi.fn<(file: File) => Promise<CreativeImageInput>>(),
  download: vi.fn(),
  kits: vi.fn(),
  palettes: vi.fn(),
}));
const pending = vi.hoisted(() => {
  const state: { store?: ReturnType<typeof createCreativeImagePendingStore> } = {};
  return { state, listeners: new Set<() => void>() };
});

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
  translateBilingualPair: (_scope: string, ko: string) => ko,
}));
vi.mock("@/shared/ai/user-ai-store", () => ({
  useUserAi: () => ({ configuration: {}, revision: mocks.revision }),
}));
vi.mock("../ai/studio-ai-personal-image-route", () => ({
  studioPersonalImageRoutes: () => mocks.connected ? [{
    baseUrl: "https://example.test/v1", apiKey: "fixture-only", imageModel: "fixture-model", textModel: "",
    imageGenerationPath: "/images/generations", imageEditPath: "/images/edits", chatCompletionsPath: "/chat/completions",
  }] : [],
}));
vi.mock("../studio-brand-kit-sqlite-repository", () => ({
  getProductStudioBrandKitSqliteRepository: () => ({ list: mocks.kits }),
}));
vi.mock("../studio-palette-sqlite-repository", () => ({
  getProductStudioPaletteSqliteRepository: () => ({ list: mocks.palettes }),
}));
vi.mock("./creative-image-engine", () => ({
  runCreativeImageBatch: mocks.run,
  validateCreativeImageRequest: mocks.validate,
  creativeImageUsesRequestedSize: (request: CreativeImageRequest) => request.operation === "generate" && request.references.length === 0,
}));
vi.mock("./creative-image-files", () => ({
  readCreativeImageFile: mocks.read,
  downloadCreativeImage: mocks.download,
}));
vi.mock("./creative-image-history", () => ({
  creativeImageHistoryStore: { list: mocks.list, save: mocks.save, remove: mocks.remove },
  CREATIVE_IMAGE_HISTORY_LIMITS: { maxResults: 16, maxBytes: 32 * 1024 * 1024, imageBytes: 12 * 1024 * 1024, manifestChars: 256 * 1024, edge: 8192, pixels: 16_777_216 },
}));
vi.mock("./creative-image-pending", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./creative-image-pending")>();
  const current = () => {
    if (!pending.state.store) throw new Error("Pending store is not initialized");
    return pending.state.store;
  };
  return { ...actual, creativeImagePendingStore: {
    get: (scope: CreativeImageScope) => current().get(scope),
    acknowledgeSaved: (scope: CreativeImageScope, result: CreativeImageResult) => current().acknowledgeSaved(scope, result),
    reserve: (scope: CreativeImageScope) => current().reserve(scope),
    discard: (scope: CreativeImageScope, id: string) => current().discard(scope, id),
  } };
});

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yCVgAAAAASUVORK5CYII=";
const result: CreativeImageResult = {
  id: "00000000-0000-4000-8000-000000000001", operation: "generate", dataUrl: PNG,
  prompt: "Create a new image. A small cat.", userPrompt: "작은 고양이", model: "fixture-model",
  width: 1, height: 1, createdAt: 1_800_000_000_000,
};
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
function page(ownerId = "owner", projectId = "project") {
  return <MemoryRouter><StudioCreativeImageWorkspace ownerId={ownerId} projectId={projectId} onUseForVideo={() => undefined} /></MemoryRouter>;
}
function createButton(): HTMLButtonElement {
  const button = screen.getByRole("button", { name: "이미지 만들기" });
  if (!(button instanceof HTMLButtonElement)) throw new Error("Create button not found");
  return button;
}
async function preparePrompt() {
  await waitFor(() => expect(mocks.list).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText("무엇을 만들까요?"), { target: { value: "작은 고양이" } });
  await waitFor(() => expect(createButton().disabled).toBe(false));
}

beforeEach(() => {
  pending.state.store = createCreativeImagePendingStore({
    listenBeforeUnload(handler) {
      window.addEventListener("beforeunload", handler);
      const stop = () => { window.removeEventListener("beforeunload", handler); pending.listeners.delete(stop); };
      pending.listeners.add(stop);
      return stop;
    },
  });
  mocks.connected = true; mocks.revision = 1;
  mocks.list.mockReset().mockResolvedValue([]);
  mocks.save.mockReset().mockResolvedValue();
  mocks.remove.mockReset().mockResolvedValue();
  mocks.run.mockReset().mockResolvedValue({ completed: 0, cancelled: false });
  mocks.validate.mockReset();
  mocks.read.mockReset().mockResolvedValue({ dataUrl: PNG, name: "reference.png", width: 1, height: 1 });
  mocks.download.mockReset();
  mocks.kits.mockReset().mockResolvedValue([]);
  mocks.palettes.mockReset().mockResolvedValue([]);
});
afterEach(() => { cleanup(); for (const stop of pending.listeners) stop(); vi.restoreAllMocks(); });

describe("이미지 작업공간의 실제 요청·저장 경계", () => {
  it("이미지 연결이 없어도 저장 결과는 읽고 내려받되 새 요청은 보내지 않는다", async () => {
    mocks.connected = false;
    mocks.list.mockResolvedValue([result]);
    render(page());
    await screen.findByAltText("생성된 이미지");
    fireEvent.change(screen.getByLabelText("무엇을 만들까요?"), { target: { value: "새 장면" } });
    expect(createButton().disabled).toBe(true);
    fireEvent.click(createButton());
    expect(mocks.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이미지 저장" }));
    expect(mocks.download).toHaveBeenCalledWith(PNG, "toonstudio-image-" + result.id);
  });

  it("명시한 후보 수·비율을 한 번 전달하고 연속 클릭은 중복 제출하지 않는다", async () => {
    const pending = deferred<CreativeImageBatchSummary>();
    mocks.run.mockReturnValue(pending.promise);
    render(page());
    await preparePrompt();
    fireEvent.change(screen.getByLabelText("후보 수"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("요청 비율"), { target: { value: "1024x1792" } });
    const button = createButton();
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.run.mock.calls[0]?.[1]).toMatchObject({
      operation: "generate", prompt: "작은 고양이", batchCount: 3, size: "1024x1792", references: [],
    });
    await act(async () => { pending.resolve({ completed: 0, cancelled: false }); await pending.promise; });
  });

  it("생성 후 저장 실패에서 원본을 남기고 저장만 재시도한다", async () => {
    mocks.save.mockRejectedValueOnce(new Error("OPFS 저장 실패")).mockResolvedValue();
    mocks.run.mockImplementation(async (_settings, _request, options) => {
      await options.onResult(result);
      return { completed: 1, cancelled: false };
    });
    render(page());
    await preparePrompt();
    fireEvent.click(createButton());
    await screen.findByText("OPFS 저장 실패");
    expect(screen.getByAltText("생성된 이미지").getAttribute("src")).toBe(PNG);
    expect(createButton().disabled).toBe(true);
    expect(mocks.run).toHaveBeenCalledTimes(1);
    const retry = screen.getByRole("button", { name: "보관함 저장 재시도" });
    act(() => { fireEvent.click(retry); fireEvent.click(retry); });
    await waitFor(() => expect(screen.queryByRole("button", { name: "보관함 저장 재시도" })).toBeNull());
    expect(mocks.save).toHaveBeenCalledTimes(2);
    expect(mocks.save).toHaveBeenLastCalledWith({ ownerId: "owner", projectId: "project" }, result);
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText("생성된 이미지")).toBeTruthy();
  });

  it("계정·작품 전환 뒤 도착한 결과를 새 화면이나 저장소에 전달하지 않는다", async () => {
    const pending = deferred<CreativeImageBatchSummary>();
    let active: CreativeImageBatchOptions | undefined;
    mocks.run.mockImplementation((_settings, _request, options) => { active = options; return pending.promise; });
    const view = render(page("old-owner", "old-project"));
    await preparePrompt();
    fireEvent.click(createButton());
    view.rerender(page("new-owner", "new-project"));
    const previous = active;
    if (!previous) throw new Error("Request options missing");
    expect(previous.signal.aborted).toBe(true);
    await expect(previous.onResult(result)).rejects.toMatchObject({ name: "AbortError" });
    await act(async () => { pending.resolve({ completed: 0, cancelled: true }); await pending.promise; });
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ ownerId: "new-owner", projectId: "new-project" }));
    expect(mocks.save).not.toHaveBeenCalled();
    expect(screen.queryByAltText("생성된 이미지")).toBeNull();
    const prompt = screen.getByLabelText("무엇을 만들까요?");
    expect(prompt instanceof HTMLTextAreaElement && prompt.value).toBe("");
  });

  it("AI 설정 revision 변경으로 진행 요청을 중단하고 늦은 결과를 버린다", async () => {
    const pending = deferred<CreativeImageBatchSummary>();
    let active: CreativeImageBatchOptions | undefined;
    mocks.run.mockImplementation((_settings, _request, options) => { active = options; return pending.promise; });
    const view = render(page());
    await preparePrompt();
    fireEvent.click(createButton());
    mocks.revision += 1;
    view.rerender(page());
    const previous = active;
    if (!previous) throw new Error("Request options missing");
    expect(previous.signal.aborted).toBe(true);
    await expect(previous.onResult(result)).rejects.toMatchObject({ name: "AbortError" });
    await act(async () => { pending.resolve({ completed: 0, cancelled: true }); await pending.promise; });
    expect(mocks.save).not.toHaveBeenCalled();
    expect(screen.queryByAltText("생성된 이미지")).toBeNull();
  });

  it("참조 생성·편집에는 비율 선택을 끄고 편집에 숨겨진 역할 참조를 보내지 않는다", async () => {
    render(page());
    await preparePrompt();
    fireEvent.change(screen.getByTestId("creative-reference-files"), { target: { files: [new File(["fixture"], "reference.png", { type: "image/png" })] } });
    await screen.findByLabelText("참고 이미지 1 역할");
    const aspect = screen.getByLabelText("요청 비율");
    expect(aspect instanceof HTMLSelectElement && aspect.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("작업"), { target: { value: "background" } });
    expect(createButton().disabled).toBe(true);
    fireEvent.change(screen.getByTestId("creative-source-file"), { target: { files: [new File(["fixture"], "source.png", { type: "image/png" })] } });
    await screen.findByAltText("수정 전 원본");
    await waitFor(() => expect(createButton().disabled).toBe(false));
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    expect(mocks.run.mock.calls[0]?.[1]).toMatchObject({
      operation: "background", sourceDataUrl: PNG, references: [],
    });
    await waitFor(() => expect(createButton().disabled).toBe(false));
    fireEvent.change(screen.getByLabelText("작업"), { target: { value: "generate" } });
    expect(screen.getByLabelText("참고 이미지 1 역할")).toBeTruthy();
    expect(aspect instanceof HTMLSelectElement && aspect.disabled).toBe(true);
  });

  it("참고 파일 합계가 50MiB를 넘으면 파일을 읽거나 유료 요청을 보내기 전에 거부한다", async () => {
    render(page());
    await preparePrompt();
    const files = Array.from({ length: 5 }, (_, index) => {
      const file = new File(["fixture"], "reference-" + index + ".png", { type: "image/png" });
      Object.defineProperty(file, "size", { value: 11 * 1024 * 1024 });
      return file;
    });
    fireEvent.change(screen.getByTestId("creative-reference-files"), { target: { files } });
    await screen.findByText("참고 이미지의 전체 파일 크기는 50MiB 이하로 선택해 주세요.");
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.run).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("참고 이미지 1 역할")).toBeNull();
    expect(createButton().disabled).toBe(false);
  });

  it("보관함 읽기 실패를 복구하기 전에는 유료 요청을 시작하지 않는다", async () => {
    mocks.list.mockRejectedValueOnce(new Error("보관함 손상")).mockResolvedValue([]);
    render(page());
    await screen.findByText("보관함 손상");
    fireEvent.change(screen.getByLabelText("무엇을 만들까요?"), { target: { value: "작은 고양이" } });
    expect(createButton().disabled).toBe(true);
    fireEvent.click(createButton());
    expect(mocks.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "보관함 다시 열기" }));
    await waitFor(() => expect(createButton().disabled).toBe(false));
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("보관함 상한에서는 유료 생성을 막고 명시한 삭제 뒤에만 공간을 다시 쓴다", async () => {
    const results = Array.from({ length: 16 }, (_value, index) => ({
      ...result, id: "00000000-0000-4000-8000-" + String(index + 1).padStart(12, "0"),
    }));
    mocks.list.mockResolvedValue(results);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(page());
    await screen.findByText("보관함이 가득 찼어요. 필요한 이미지를 내려받고 이전 결과를 지우면 계속 만들 수 있어요.");
    fireEvent.change(screen.getByLabelText("무엇을 만들까요?"), { target: { value: "새 장면" } });
    expect(createButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "보관함에서 지우기" }));
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(createButton().disabled).toBe(true);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "보관함에서 지우기" }));
    await waitFor(() => expect(createButton().disabled).toBe(false));
    expect(mocks.remove).toHaveBeenCalledOnce();
    expect(mocks.remove).toHaveBeenCalledWith({ ownerId: "owner", projectId: "project" }, result.id);
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("저장하지 못한 후보는 사용자가 버리기를 확인해야만 화면에서 지운다", async () => {
    mocks.save.mockRejectedValue(new Error("OPFS 저장 실패"));
    mocks.run.mockImplementation(async (_settings, _request, options) => {
      await options.onResult(result);
      return { completed: 1, cancelled: false };
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(page());
    await preparePrompt();
    fireEvent.click(createButton());
    await screen.findByText("OPFS 저장 실패");
    const video = screen.getByRole("button", { name: "영상으로 만들기" });
    expect(video instanceof HTMLButtonElement && video.disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "보관함에서 지우기" }));
    expect(screen.getByAltText("생성된 이미지")).toBeTruthy();
    expect(createButton().disabled).toBe(true);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: "보관함에서 지우기" }));
    await waitFor(() => expect(screen.queryByAltText("생성된 이미지")).toBeNull());
    expect(createButton().disabled).toBe(false);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it("화면을 떠났다 돌아와도 미저장 후보와 새로고침 경고를 복구하고 저장만 재시도한다", async () => {
    mocks.save.mockRejectedValueOnce(new Error("OPFS 저장 실패")).mockResolvedValue();
    mocks.run.mockImplementation(async (_settings, _request, options) => {
      await options.onResult(result);
      return { completed: 1, cancelled: false };
    });
    const first = render(page());
    await preparePrompt();
    fireEvent.click(createButton());
    await screen.findByText("OPFS 저장 실패");
    first.unmount();
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    render(page());
    await screen.findByAltText("생성된 이미지");
    expect(screen.getByAltText("생성된 이미지").getAttribute("src")).toBe(PNG);
    expect(createButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "보관함 저장 재시도" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "보관함 저장 재시도" })).toBeNull());
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledTimes(2);
    const safeClosing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(safeClosing);
    expect(safeClosing.defaultPrevented).toBe(false);
  });

  it("보관함을 읽지 못해도 임시 결과는 복구하고 다른 계정·프로젝트에는 노출하지 않는다", async () => {
    const store = pending.state.store;
    if (!store) throw new Error("Pending store missing");
    const lease = store.reserve({ ownerId: "owner", projectId: "project" });
    lease.remember(result); lease.release();
    const view = render(page("another", "project"));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ ownerId: "another", projectId: "project" }));
    expect(screen.queryByAltText("생성된 이미지")).toBeNull();
    view.rerender(page("owner", "another"));
    await waitFor(() => expect(mocks.list).toHaveBeenLastCalledWith({ ownerId: "owner", projectId: "another" }));
    expect(screen.queryByAltText("생성된 이미지")).toBeNull();
    mocks.list.mockRejectedValueOnce(new Error("보관함 읽기 실패"));
    view.rerender(page());
    await screen.findByText("보관함 읽기 실패");
    expect(screen.getByAltText("생성된 이미지").getAttribute("src")).toBe(PNG);
    fireEvent.click(screen.getByRole("button", { name: "이미지 저장" }));
    expect(mocks.download).toHaveBeenCalledWith(PNG, "toonstudio-image-" + result.id);
    expect(createButton().disabled).toBe(true);
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("임시 보관 예약이 가득 차면 유료 요청 전에 멈추고 빈 자리를 만든 뒤에만 시작한다", async () => {
    const store = pending.state.store;
    if (!store) throw new Error("Pending store missing");
    const leases = Array.from({ length: 8 }, (_, index) => store.reserve({ ownerId: "owner", projectId: "reserved-" + index }));
    render(page());
    await preparePrompt();
    fireEvent.click(createButton());
    await screen.findByText("다른 프로젝트의 미저장 결과를 먼저 저장하거나 정리해 주세요.");
    expect(mocks.run).not.toHaveBeenCalled();
    leases[0]?.release();
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(createButton().disabled).toBe(false));
    for (const lease of leases) lease.release();
  });

  it("화면 이동 뒤 원래 저장 ACK가 도착하면 임시 결과를 남기지 않는다", async () => {
    const save = deferred<void>();
    mocks.save.mockReturnValue(save.promise);
    mocks.run.mockImplementation(async (_settings, _request, options) => {
      await options.onResult(result);
      return { completed: 1, cancelled: false };
    });
    const view = render(page());
    await preparePrompt();
    fireEvent.click(createButton());
    await screen.findByAltText("생성된 이미지");
    view.unmount();
    expect(pending.state.store?.get({ ownerId: "owner", projectId: "project" })).toEqual(result);
    await act(async () => { save.resolve(); await save.promise; });
    await waitFor(() => expect(pending.state.store?.get({ ownerId: "owner", projectId: "project" })).toBeUndefined());
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.save).toHaveBeenCalledTimes(1);
  });

  it("저장은 끝났지만 ACK를 잃은 결과는 보관함 내용 대조 뒤 예약을 풀고 중복 저장하지 않는다", async () => {
    const store = pending.state.store;
    if (!store) throw new Error("Pending store missing");
    const lease = store.reserve({ ownerId: "owner", projectId: "project" });
    lease.remember(result); lease.release();
    mocks.list.mockResolvedValue([result]);
    render(page());
    await waitFor(() => expect(screen.queryByRole("button", { name: "보관함 저장 재시도" })).toBeNull());
    await preparePrompt();
    expect(store.get({ ownerId: "owner", projectId: "project" })).toBeUndefined();
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    expect(mocks.save).not.toHaveBeenCalled();
    await waitFor(() => expect(createButton().disabled).toBe(false));
  });

  it("같은 식별자의 보관함 내용이 다르면 임시 원본을 미저장 상태로 남긴다", async () => {
    const store = pending.state.store;
    if (!store) throw new Error("Pending store missing");
    const lease = store.reserve({ ownerId: "owner", projectId: "project" });
    lease.remember(result); lease.release();
    const list = deferred<CreativeImageResult[]>();
    mocks.list.mockReturnValue(list.promise);
    render(page());
    await screen.findByRole("button", { name: "보관함 저장 재시도" });
    await act(async () => { list.resolve([{ ...result, userPrompt: "다른 이미지의 지시" }]); await list.promise; });
    expect(screen.getByRole("button", { name: "보관함 저장 재시도" })).toBeTruthy();
    expect(store.get({ ownerId: "owner", projectId: "project" })).toEqual(result);
    expect(createButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "이미지 저장" }));
    expect(mocks.download).toHaveBeenCalledWith(PNG, "toonstudio-image-" + result.id);
    expect(mocks.run).not.toHaveBeenCalled();
  });

});
