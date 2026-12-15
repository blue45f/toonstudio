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
import { exportReferenceBundle, savedReference } from "./creative-reference-bundle";
import { modelerImageHandoffHref, prepareModelerImageHandoff, readModelerImageHandoff } from "../ai-assist/modeler-image-handoff";

const mocks = vi.hoisted(() => ({
  connected: true,
  revision: 1,
  authGeneration: 1,
  authSessionRevision: 1,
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
vi.mock("../ai-assist/use-modeler-image-handoff-scope", () => ({
  useModelerImageHandoffScope: (projectId: string) => ({ ownerId: "owner", projectId, authGeneration: mocks.authGeneration, authSessionRevision: mocks.authSessionRevision }),
  currentModelerImageHandoffScope: (projectId: string) => ({ ownerId: "owner", projectId, authGeneration: mocks.authGeneration, authSessionRevision: mocks.authSessionRevision }),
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
vi.mock("../workspace/brand-kit-sqlite-repository", () => ({
  getProductStudioBrandKitSqliteRepository: () => ({ list: mocks.kits }),
}));
vi.mock("../color/palette-sqlite-repository", () => ({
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
  mocks.connected = true; mocks.revision = 1; mocks.authGeneration = 1; mocks.authSessionRevision = 1;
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
    const retryAck = deferred<void>();
    mocks.save.mockReturnValueOnce(retryAck.promise);
    fireEvent.click(screen.getByRole("button", { name: "보관함 저장 재시도" }));
    const savingClosing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(savingClosing);
    expect(savingClosing.defaultPrevented).toBe(true);
    await act(async () => {
      retryAck.resolve();
      await retryAck.promise;
      // 저장 ACK 이후에는 React의 다음 렌더를 기다리지 않고 보호를 해제한다.
      const acknowledgedClosing = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(acknowledgedClosing);
      expect(acknowledgedClosing.defaultPrevented).toBe(false);
    });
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

const handoffScope = () => ({ ownerId: "owner", projectId: "project", authGeneration: mocks.authGeneration, authSessionRevision: mocks.authSessionRevision });
function pageWithBrief(href: string, ownerId = "owner", projectId = "project") {
  return <MemoryRouter initialEntries={[href]}><StudioCreativeImageWorkspace ownerId={ownerId} projectId={projectId} onUseForVideo={() => undefined} /></MemoryRouter>;
}

describe("보관함에서 참고 이미지 구성", () => {
  const add = () => screen.getByRole("button", { name: "참고 이미지로 추가" });
  const role = () => screen.getByLabelText("참고 이미지 1 역할");
  const name = () => screen.getByLabelText("참고 이미지 1 이름");
  const guidance = () => screen.getByLabelText("참고 이미지 1 지시");
  const bundle = () => exportReferenceBundle({ ownerId: "owner", projectId: "project" }, [
    savedReference(result, "style", "분필", "가벼운 선과 종이 질감"),
  ], [result]);
  function loadBundle(body: string | Promise<string>) {
    const file = new File(["fixture"], "references.json", { type: "application/json" });
    Object.defineProperty(file, "text", { value: async () => body });
    fireEvent.change(screen.getByLabelText("참고 묶음 파일"), { target: { files: [file] } });
  }

  it("새 이미지 입력으로 선택 결과와 참고 지시만 보내고 보관함 원본을 유지한다", async () => {
    mocks.list.mockResolvedValue([result]);
    render(page()); await preparePrompt();
    fireEvent.click(add());
    fireEvent.change(role(), { target: { value: "method" } });
    fireEvent.change(name(), { target: { value: "창가 구도" } });
    fireEvent.change(guidance(), { target: { value: "인물을 화면 오른쪽에" } });
    expect(screen.getByRole("button", { name: "참고 묶음 내보내기" })).toHaveProperty("disabled", false);
    expect(mocks.run).not.toHaveBeenCalled();
    fireEvent.click(createButton());
    await waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(1));
    expect(mocks.run.mock.calls[0]?.[1].references).toEqual([{
      id: expect.any(String), dataUrl: PNG, role: "method", label: "창가 구도", guidance: "인물을 화면 오른쪽에",
    }]);
    expect(result.userPrompt).toBe("작은 고양이");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("같은 역할의 중복 추가와 역할 변경을 차단하고 다른 역할의 지시는 보존한다", async () => {
    mocks.list.mockResolvedValue([result]);
    render(page()); await preparePrompt();
    fireEvent.click(add()); fireEvent.click(add());
    expect(screen.getByRole("alert").textContent).toContain("같은 역할");
    expect(screen.queryByLabelText("참고 이미지 2 역할")).toBeNull();
    fireEvent.change(screen.getByLabelText("추가할 참고 이미지 역할"), { target: { value: "style" } });
    fireEvent.click(add());
    const second = screen.getByLabelText("참고 이미지 2 역할");
    fireEvent.change(second, { target: { value: "character" } });
    expect(second).toHaveProperty("value", "style");
    expect(role()).toHaveProperty("value", "character");
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("묶음은 보관함 이미지로만 만들고, 유효성 확인과 교체 동의 뒤에만 현재 참고를 바꾼다", async () => {
    mocks.list.mockResolvedValue([result]);
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(page()); await preparePrompt();
    fireEvent.change(screen.getByTestId("creative-reference-files"), { target: { files: [new File(["fixture"], "upload.png")] } });
    await screen.findByLabelText("참고 이미지 1 이름");
    expect(screen.getByRole("button", { name: "참고 묶음 내보내기" })).toHaveProperty("disabled", true);
    loadBundle(bundle().replace(String(result.createdAt), "3"));
    await screen.findByText(/보관함에서 참고 원본을 찾을 수 없어요/u);
    expect(confirm).not.toHaveBeenCalled(); expect(name()).toHaveProperty("value", "reference.png");
    loadBundle(bundle());
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(name()).toHaveProperty("value", "reference.png");
    loadBundle(bundle());
    await screen.findByText(/참고 묶음을 불러왔어요/u);
    expect(role()).toHaveProperty("value", "style");
    expect(name()).toHaveProperty("value", "분필");
    expect(guidance()).toHaveProperty("value", "가벼운 선과 종이 질감");
    expect(screen.getByLabelText("무엇을 만들까요?")).toHaveProperty("value", "작은 고양이");
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("참고 묶음을 읽는 사이 로그인 상태가 바뀌면 적용과 생성 모두 중단한다", async () => {
    mocks.list.mockResolvedValue([result]);
    render(page()); await preparePrompt(); fireEvent.click(add());
    const reading = deferred<string>();
    loadBundle(reading.promise);
    mocks.authSessionRevision += 1;
    await act(async () => { reading.resolve(bundle()); await reading.promise; });
    expect(screen.getByRole("alert").textContent).toContain("로그인 정보가 바뀌어");
    expect(role()).toHaveProperty("value", "character");
    fireEvent.click(createButton()); expect(mocks.run).not.toHaveBeenCalled();
  });

  it("보관함에서 원본을 지우는 데 성공했을 때만 연결한 참고 이미지도 뺀다", async () => {
    mocks.list.mockResolvedValue([result]); mocks.remove.mockRejectedValueOnce(new Error("삭제 실패"));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(page()); await preparePrompt(); fireEvent.click(add());
    const remove = () => screen.getByRole("button", { name: "보관함에서 지우기" });
    fireEvent.click(remove()); await screen.findByText("삭제 실패");
    expect(role()).toHaveProperty("value", "character");
    fireEvent.click(remove());
    await waitFor(() => expect(screen.queryByLabelText("참고 이미지 1 역할")).toBeNull());
    expect(mocks.run).not.toHaveBeenCalled();
  });
});

describe("모델러 설명을 기존 이미지 생성 입력에 적용", () => {
  it("실제 생성 결과가 없는 응답을 이미지 생성·저장 완료로 표시하지 않는다", async () => {
    render(page()); await preparePrompt(); fireEvent.click(createButton());
    await screen.findByText("완료된 생성 결과를 확인하지 못했어요. 작업 상태를 확인해 주세요.");
    expect(screen.queryByText("이미지를 만들고 저장했어요.")).toBeNull(); expect(mocks.save).not.toHaveBeenCalled();
  });
  it("전달만으로 폼을 바꾸거나 생성하지 않고 명시적 적용 뒤에도 별도 생성 확인을 기다린다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "모델러에서 준비한 컷\nAvoid: text", size: "1024x1792" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief)));
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    const input = screen.getByLabelText("무엇을 만들까요?");
    expect(input instanceof HTMLTextAreaElement && input.value).toBe("");
    expect(mocks.run).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "준비한 컷 설명 적용" }));
    expect(input instanceof HTMLTextAreaElement && input.value).toBe(brief.prompt);
    const size = screen.getByLabelText("요청 비율"); expect(size instanceof HTMLSelectElement && size.value).toBe("1024x1792");
    expect(screen.getByText(/준비한 컷 설명을 입력에 적용했어요/u)).toBeTruthy();
    expect(readModelerImageHandoff(brief.id, handoffScope())).toBeNull();
    expect(mocks.run).not.toHaveBeenCalled(); expect(mocks.save).not.toHaveBeenCalled();
  });
  it("기존 프롬프트의 교체 동의를 받고 참고 이미지를 보존하며 내용 변경 시 동의를 다시 받는다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "새 컷", size: "1024x1024" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief))); await preparePrompt();
    fireEvent.change(screen.getByTestId("creative-reference-files"), { target: { files: [new File(["fixture"], "reference.png", { type: "image/png" })] } });
    await screen.findByLabelText("참고 이미지 1 역할");
    const apply = () => screen.getByRole("button", { name: "준비한 컷 설명 적용" });
    expect(apply().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText("현재 프롬프트와 크기를 바꾸는 데 동의해요"));
    expect(apply().hasAttribute("disabled")).toBe(false);
    fireEvent.change(screen.getByLabelText("무엇을 만들까요?"), { target: { value: "직접 수정한 설명" } });
    expect(apply().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText("현재 프롬프트와 크기를 바꾸는 데 동의해요")); fireEvent.click(apply());
    expect(screen.getByLabelText("참고 이미지 1 역할")).toBeTruthy();
    expect(screen.getByAltText("reference.png").getAttribute("src")).toBe(PNG);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("설명을 A→B→A로 되돌려도 이전 교체 동의를 복원하지 않는다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "모델러의 새 컷", size: "1024x1024" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief))); await preparePrompt();
    const prompt = screen.getByLabelText("무엇을 만들까요?");
    const apply = () => screen.getByRole("button", { name: "준비한 컷 설명 적용" });
    const consent = () => screen.getByLabelText("현재 프롬프트와 크기를 바꾸는 데 동의해요");
    fireEvent.click(consent()); expect(apply().hasAttribute("disabled")).toBe(false);
    fireEvent.change(prompt, { target: { value: "다른 설명" } });
    expect(consent()).toHaveProperty("checked", false);
    fireEvent.change(prompt, { target: { value: "작은 고양이" } });
    expect(consent()).toHaveProperty("checked", false); expect(apply().hasAttribute("disabled")).toBe(true);
    fireEvent.click(apply()); expect(readModelerImageHandoff(brief.id, handoffScope())).toBe(brief);
    fireEvent.click(consent()); fireEvent.click(apply());
    expect(prompt).toHaveProperty("value", brief.prompt); expect(mocks.run).not.toHaveBeenCalled();
  });
  it("참고 이미지 역할을 A→B→A로 되돌려도 다시 동의해야 적용한다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "참조와 함께 쓸 컷", size: "1024x1024" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief))); await preparePrompt();
    fireEvent.change(screen.getByTestId("creative-reference-files"), { target: { files: [new File(["fixture"], "reference.png", { type: "image/png" })] } });
    const role = await screen.findByLabelText("참고 이미지 1 역할");
    const apply = () => screen.getByRole("button", { name: "준비한 컷 설명 적용" });
    const consent = () => screen.getByLabelText("현재 프롬프트와 크기를 바꾸는 데 동의해요");
    fireEvent.click(consent());
    fireEvent.change(role, { target: { value: "style" } });
    expect(consent()).toHaveProperty("checked", false);
    fireEvent.change(role, { target: { value: "character" } });
    expect(consent()).toHaveProperty("checked", false); expect(apply().hasAttribute("disabled")).toBe(true);
    expect(readModelerImageHandoff(brief.id, handoffScope())).toBe(brief);
    fireEvent.click(consent()); fireEvent.click(apply());
    expect(role).toHaveProperty("value", "character"); expect(screen.getByAltText("reference.png").getAttribute("src")).toBe(PNG);
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("빈 폼의 기본 비율은 바로 적용하되 사용자가 고른 비율만 있어도 교체 동의를 받는다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "가로 컷", size: "1792x1024" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief)));
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    const apply = () => screen.getByRole("button", { name: "준비한 컷 설명 적용" });
    const aspect = screen.getByLabelText("요청 비율");
    expect(screen.getByLabelText("무엇을 만들까요?")).toHaveProperty("value", "");
    expect(screen.queryByLabelText("현재 프롬프트와 크기를 바꾸는 데 동의해요")).toBeNull();
    expect(apply().hasAttribute("disabled")).toBe(false);
    fireEvent.change(aspect, { target: { value: "1024x1792" } });
    expect(apply().hasAttribute("disabled")).toBe(true);
    fireEvent.change(aspect, { target: { value: "1024x1024" } });
    expect(apply().hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText("현재 프롬프트와 크기를 바꾸는 데 동의해요")); fireEvent.click(apply());
    expect(aspect).toHaveProperty("value", brief.size); expect(mocks.run).not.toHaveBeenCalled();
  });
  it.each([{ ownerId: "another", projectId: "project" }, { ownerId: "owner", projectId: "another" }])("다른 계정·작품 %j에 설명을 보여 주거나 적용하지 않는다", async ({ ownerId, projectId }) => {
    const brief = prepareModelerImageHandoff({ prompt: "비공개 준비 설명", size: "1024x1024" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief), ownerId, projectId));
    await waitFor(() => expect(mocks.list).toHaveBeenCalled());
    expect(screen.queryByText(brief.prompt)).toBeNull(); expect(screen.queryByRole("button", { name: "준비한 컷 설명 적용" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("이 계정·작품의 설명이 아니에요");
  });
  it("버튼 렌더 뒤 로그인 세션이 바뀌어도 적용 직전 재검사로 현재 입력을 유지한다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "이전 로그인 설명", size: "1024x1024" }, handoffScope());
    render(pageWithBrief(modelerImageHandoffHref(brief)));
    await waitFor(() => expect(mocks.list).toHaveBeenCalled()); mocks.authSessionRevision += 1;
    fireEvent.click(screen.getByRole("button", { name: "준비한 컷 설명 적용" }));
    expect(screen.getByRole("alert").textContent).toContain("현재 입력을 유지했어요");
    const prompt = screen.getByLabelText("무엇을 만들까요?"); expect(prompt instanceof HTMLTextAreaElement && prompt.value).toBe("");
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it("같은 계정의 새 로그인에서도 과거 설명과 늦은 생성 결과를 폐기한다", async () => {
    const brief = prepareModelerImageHandoff({ prompt: "이전 세션 설명", size: "1024x1024" }, handoffScope());
    const view = render(pageWithBrief(modelerImageHandoffHref(brief))); await preparePrompt();
    const work = deferred<CreativeImageBatchSummary>(); let options: CreativeImageBatchOptions | undefined;
    mocks.run.mockImplementation((_settings, _request, input) => { options = input; return work.promise; });
    fireEvent.click(createButton()); mocks.authSessionRevision += 1;
    view.rerender(pageWithBrief(modelerImageHandoffHref(brief)));
    if (!options) throw new Error("진행 중인 요청이 필요해요.");
    expect(options.signal.aborted).toBe(true);
    await expect(options.onResult(result)).rejects.toMatchObject({ name: "AbortError" });
    await act(async () => { work.resolve({ completed: 0, cancelled: true }); await work.promise; });
    expect(screen.queryByText(brief.prompt)).toBeNull(); expect(mocks.save).not.toHaveBeenCalled();
  });
});
