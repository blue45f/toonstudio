// @vitest-environment jsdom
import React, { useEffect, useRef, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useSearchParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreativeScope, CreativeWorkspace, IncomingCreativeAsset } from "./creative-workspace-model";
import { createCreativeBoardItem, CREATIVE_BOARD_FILE_BYTE_LIMIT, CREATIVE_LIMITS } from "./creative-workspace-model";
import type { CreativeWorkspaceReceipt, CreativeWorkspaceRepository } from "./creative-workspace-storage";
import { StudioCreativeWorkspace } from "./StudioCreativeWorkspace";

const state = vi.hoisted(() => ({
  language: "ko" as "ko" | "en",
  ko: (ko: string, _en: string) => ko,
  en: (_ko: string, en: string) => en,
  operations: [] as Promise<void>[],
  prompt: "original prompt",
  mounts: { generation: 0, editor: 0, recipe: 0 },
  unmounts: { generation: 0, editor: 0, recipe: 0 },
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => state.language === "ko" ? state.ko : state.en,
  translateBilingualPair: (_scope: string, ko: string, en: string) => state.language === "ko" ? ko : en,
}));
vi.mock("./creative-workspace-storage", () => ({
  creativeWorkspaceRepository: { load: vi.fn(), save: vi.fn() },
}));
vi.mock("./CreativeGenerationForm", () => ({
  CreativeGenerationForm: (props: { onSave?: AssetSaver }) => <MockAssetSource kind="generation" {...props} />,
}));
vi.mock("./CreativeImageEditor", () => ({
  CreativeImageEditor: (props: { onSave?: AssetSaver }) => <MockAssetSource kind="editor" {...props} />,
}));
vi.mock("./CreativeRecipeEditor", () => ({
  CreativeRecipeEditor: ({ assets, ...props }: { assets: CreativeWorkspace["assets"]; onSave?: AssetSaver }) =>
    <div><output data-testid="recipe-assets">{assets.length}</output><MockAssetSource kind="recipe" {...props} /></div>,
}));
vi.mock("./CreativeBoard", () => ({
  CreativeBoard: ({ value, busy }: { value: CreativeWorkspace; busy: boolean }) =>
    <section data-testid="mock-board" aria-busy={busy}>
      <output data-testid="board-title">{value.title}</output>
      <output data-testid="board-assets">{value.assets.map((asset) => asset.name).join(",")}</output>
      <output data-testid="board-items">{value.items.length}</output>
    </section>,
}));

type AssetSaver = (asset: IncomingCreativeAsset) => void | Promise<void>;
type SourceKind = "generation" | "editor" | "recipe";
type LoadedWorkspace = Awaited<ReturnType<CreativeWorkspaceRepository["load"]>>;
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
const DATE = "2026-12-10T00:00:00.000Z";
const SCOPE: CreativeScope = { ownerId: "owner-a", projectId: "project-a" };
const RECEIPT: CreativeWorkspaceReceipt = { revision: "11111111-1111-4111-8111-111111111111", savedAt: DATE };
const NEXT_RECEIPT: CreativeWorkspaceReceipt = { revision: "22222222-2222-4222-8222-222222222222", savedAt: DATE };
const ORIGINAL: IncomingCreativeAsset = Object.freeze({
  dataUrl: PNG, name: "original.png", width: 1, height: 1, prompt: "original prompt",
  provider: "images.example.test", model: "gpt-image-1",
});

function MockAssetSource({ kind, onSave }: { kind: SourceKind; onSave?: AssetSaver }) {
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("idle");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true; state.mounts[kind] += 1;
    return () => { alive.current = false; state.unmounts[kind] += 1; };
  }, [kind]);
  const save = () => {
    setStatus("saving");
    const operation = (async () => { await onSave?.({ ...ORIGINAL, name: kind + ".png", prompt: state.prompt }); })();
    state.operations.push(operation);
    void operation.then(
      () => { if (alive.current) setStatus("saved"); },
      (cause: unknown) => { if (alive.current) setStatus(cause instanceof Error ? cause.message : "save failed"); },
    );
  };
  return <section data-testid={kind + "-source"}>
    <label>{kind + " draft"}<input value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
    <img src={PNG} alt={kind + " original"} />
    <button type="button" onClick={save}>{kind + " save"}</button>
    <output data-testid={kind + "-status"}>{status}</output>
  </section>;
}

function deferred<T>() {
  let resolve: (value: T) => void = () => { throw new Error("Deferred is not initialized"); };
  let reject: (reason: unknown) => void = () => { throw new Error("Deferred is not initialized"); };
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
function saved(name = "original.png"): NonNullable<LoadedWorkspace> {
  return {
    ...RECEIPT,
    value: {
      schemaVersion: 1, title: "Saved board", items: [],
      assets: [{ ...ORIGINAL, name, id: "asset-original", createdAt: DATE, favorite: false }],
    },
  };
}
function savedWithPlacements(): NonNullable<LoadedWorkspace> {
  const record = saved(); const asset = record.value.assets[0];
  if (!asset) throw new Error("Expected the original asset fixture");
  record.value.items = [
    { ...createCreativeBoardItem("image", asset), id: "placement-one" },
    { ...createCreativeBoardItem("image", asset), id: "placement-two", x: 320 },
    { ...createCreativeBoardItem("note"), id: "unrelated-note", text: "Keep this note" },
  ];
  return record;
}
function repository() {
  return {
    load: vi.fn<CreativeWorkspaceRepository["load"]>().mockResolvedValue(null),
    save: vi.fn<CreativeWorkspaceRepository["save"]>().mockResolvedValue(NEXT_RECEIPT),
  };
}
function renderWorkspace(repo: CreativeWorkspaceRepository, scope = SCOPE) {
  const view = render(<MemoryRouter initialEntries={["/studio/generate?view=creative&projectId=project-a"]}>
    <StudioCreativeWorkspace repository={repo} scope={scope} />
  </MemoryRouter>);
  return {
    ...view,
    update(nextScope = scope) {
      view.rerender(<MemoryRouter initialEntries={["/studio/generate?view=creative&projectId=project-a"]}>
        <StudioCreativeWorkspace repository={repo} scope={nextScope} />
      </MemoryRouter>);
    },
  };
}
async function ready(label = "보드 내보내기") {
  await waitFor(() => expect(screen.getByRole("button", { name: label })).toHaveProperty("disabled", false));
}
function tab(name: string) { fireEvent.click(screen.getByRole("tab", { name })); }
function sourceSave(kind: SourceKind) { fireEvent.click(screen.getByRole("button", { name: kind + " save" })); }
function libraryItem(name: string) {
  const image = screen.getByRole("img", { name });
  const item = image.closest("li");
  if (!item) throw new Error("Expected a library item");
  return within(item);
}
function boardFile(text: string, reportedSize?: number) {
  const file = new File([text], "creative-board.json", { type: "application/json" });
  const read = vi.fn(async () => text);
  Object.defineProperty(file, "text", { value: read });
  // 큰 파일을 할당하지 않고 브라우저가 제공하는 크기 경계를 검증한다.
  if (reportedSize !== undefined) Object.defineProperty(file, "size", { value: reportedSize });
  return { file, read };
}
function importBoardFile(file: File) {
  fireEvent.change(screen.getByLabelText("보드 가져오기"), { target: { files: [file] } });
}
function bitmap(width = 1, height = 1): ImageBitmap { return { width, height, close: vi.fn() }; }
function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("Expected text"));
    reader.onerror = () => reject(new Error("The exported board could not be read"));
    reader.readAsText(blob);
  });
}
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}
function RoutedWorkspace({ repo }: { repo: CreativeWorkspaceRepository }) {
  const [params] = useSearchParams();
  const projectId = params.get("id") ?? params.get("projectId") ?? "local";
  return <><LocationProbe /><StudioCreativeWorkspace repository={repo} scope={{ ownerId: SCOPE.ownerId, projectId }} /></>;
}

beforeEach(() => {
  state.language = "ko"; state.operations.length = 0;
  state.prompt = "original prompt";
  vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap()));
  for (const kind of ["generation", "editor", "recipe"] as const) {
    state.mounts[kind] = 0; state.unmounts[kind] = 0;
  }
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("제작 도구에서 창작 보드로 원본 보내기", () => {
  const add = "원본과 함께 보드에 추가";
  function incoming(id = "image-1") {
    const bytes = Uint8Array.from(atob(PNG.slice(PNG.indexOf(",") + 1)), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes.buffer], { type: "image/png" });
    const read = vi.fn(async () => bytes.buffer);
    Object.defineProperty(blob, "arrayBuffer", { value: read });
    const image = { id, blob, name: "incoming.png", prompt: ORIGINAL.prompt, model: ORIGINAL.model, provider: ORIGINAL.provider };
    return { image, read };
  }
  function receive(repo: CreativeWorkspaceRepository, image = incoming().image) {
    const handled = vi.fn();
    const tree = (scope: CreativeScope, item: typeof image) => <MemoryRouter initialEntries={["/studio/generate?view=creative&projectId=project-a"]}>
      <StudioCreativeWorkspace repository={repo} scope={scope} incomingImage={item} onImageHandled={handled} />
    </MemoryRouter>;
    const view = render(tree(SCOPE, image));
    return { handled, change: (scope: CreativeScope, item: typeof image) => view.rerender(tree(scope, item)) };
  }
  function accept() { fireEvent.click(screen.getByRole("button", { name: add })); }
  it("원본을 확인한 뒤에만 한 번에 배치하고 저장이 끝나면 완료하며 한 번에 되돌린다", async () => {
    const repo = repository(); const original = savedWithPlacements(); repo.load.mockResolvedValue(original);
    const pending = deferred<CreativeWorkspaceReceipt>(); repo.save.mockReturnValueOnce(pending.promise);
    const { handled } = receive(repo); await ready(add);
    expect(screen.getByRole("img", { name: "incoming.png" }).getAttribute("src")).toBe(PNG);
    expect(repo.save).not.toHaveBeenCalled();
    accept(); accept();
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(handled).not.toHaveBeenCalled();
    const call = repo.save.mock.calls[0];
    expect(call?.[0]).toEqual(SCOPE); expect(call?.[2]).toBe(RECEIPT.revision);
    const next = call?.[1];
    expect(next?.assets.slice(0, -1)).toEqual(original.value.assets);
    expect(next?.items.slice(0, -1)).toEqual(original.value.items);
    expect(next?.assets.at(-1)).toMatchObject({ ...ORIGINAL, name: "incoming.png" });
    expect(next?.items.at(-1)).toMatchObject({ kind: "image", assetId: next?.assets.at(-1)?.id });
    await act(async () => { pending.resolve(NEXT_RECEIPT); await pending.promise; });
    expect(handled).toHaveBeenCalledExactlyOnceWith("image-1");
    expect(screen.queryByRole("button", { name: add })).toBeNull();
    expect(screen.getByTestId("board-items").textContent).toBe("4");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" })); await ready();
    expect(repo.save.mock.calls[1]?.[1]).toEqual(original.value);
    expect(repo.save.mock.calls[1]?.[2]).toBe(NEXT_RECEIPT.revision);
  });
  it("원본 검증 중 전달을 취소하면 늦게 열린 비트맵을 닫고 저장하지 않는다", async () => {
    const repo = repository(); const pending = deferred<ImageBitmap>(); const late = bitmap();
    vi.mocked(createImageBitmap).mockReturnValueOnce(pending.promise);
    const { handled } = receive(repo); await ready();
    expect(createImageBitmap).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "전달 취소" }));
    await act(async () => { pending.resolve(late); await pending.promise; });
    expect(late.close).toHaveBeenCalledTimes(1);
    expect(handled).toHaveBeenCalledExactlyOnceWith("image-1");
    expect(repo.save).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: add })).toBeNull();
  });
  it("실제 크기가 다르면 추가를 막고 다른 원본의 용량을 읽기 전에 확인한다", async () => {
    const repo = repository(); const mismatch = bitmap(2, 1);
    vi.mocked(createImageBitmap).mockResolvedValueOnce(mismatch);
    const { handled, change } = receive(repo); await screen.findByRole("alert");
    expect(mismatch.close).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: add })).toHaveProperty("disabled", true);
    const { image, read } = incoming("image-2");
    Object.defineProperty(image.blob, "size", { value: CREATIVE_LIMITS.imageBytes + 1 });
    change(SCOPE, image);
    expect((await screen.findByRole("alert")).textContent).toContain("12MiB");
    expect(read).not.toHaveBeenCalled(); expect(handled).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
  });
  it("저장 충돌 시 전달을 보류하고 최신 저장본을 다시 읽은 뒤 추가할 수 있다", async () => {
    const repo = repository(); repo.save.mockRejectedValueOnce(new Error("보드 저장 충돌"));
    const { handled } = receive(repo); await ready(add); accept();
    expect((await screen.findByRole("alert")).textContent).toContain("보드 저장 충돌");
    expect(handled).not.toHaveBeenCalled();
    repo.load.mockResolvedValueOnce(saved("other.png"));
    fireEvent.click(screen.getByRole("button", { name: "저장본 다시 읽기" }));
    await ready(add); accept(); await ready();
    expect(repo.save.mock.calls[1]?.[2]).toBe(RECEIPT.revision);
    expect(screen.getByTestId("board-assets").textContent).toBe("other.png,incoming.png");
    expect(handled).toHaveBeenCalledExactlyOnceWith("image-1");
  });
  it("프로젝트를 옮긴 뒤 도착한 이전 원본은 닫고 새 프로젝트 원본만 추가한다", async () => {
    const repo = repository(); const pending = deferred<ImageBitmap>(); const stale = bitmap();
    vi.mocked(createImageBitmap).mockReturnValueOnce(pending.promise);
    const { handled, change } = receive(repo); await ready();
    const next = { ...SCOPE, projectId: "project-b" };
    change(next, { ...incoming("image-2").image, name: "second.png" }); await ready(add);
    await act(async () => { pending.resolve(stale); await pending.promise; });
    expect(stale.close).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("img", { name: "incoming.png" })).toBeNull();
    accept(); await ready();
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(repo.save.mock.calls[0]?.[0]).toEqual(next);
    expect(repo.save.mock.calls[0]?.[1].assets.at(-1)?.name).toBe("second.png");
    expect(handled).toHaveBeenCalledExactlyOnceWith("image-2");
  });
  it("다른 도구로 이동하면 미완료 저장을 중단하고 화면 전환이나 완료 신호를 보내지 않는다", async () => {
    const repo = repository(); const pending = deferred<CreativeWorkspaceReceipt>(); repo.save.mockReturnValueOnce(pending.promise);
    const { handled } = receive(repo); await ready(add); accept();
    const signal = repo.save.mock.calls[0]?.[3];
    fireEvent.click(screen.getByRole("link", { name: "영상·타임라인·3D" }));
    await waitFor(() => expect(signal?.aborted).toBe(true));
    await act(async () => { pending.reject(new Error("aborted")); await pending.promise.catch(() => undefined); });
    expect(handled).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: add })).toBeNull();
    expect(screen.getByRole("tab", { name: "보드" }).getAttribute("aria-selected")).toBe("false");
  });
});

describe("창작 작업실 소비 경계", () => {
  it("헤더만 정상인 잘린 이미지의 디코드 실패는 현재 보드를 바꾸거나 저장하지 않는다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(saved());
    renderWorkspace(repo); await ready();
    const incoming = saved("broken.png").value;
    incoming.assets[0].dataUrl = "data:image/png;base64,iVBORw0KGgoAAAAAAAAAAAAAAAEAAAAB";
    const decode = vi.mocked(createImageBitmap).mockRejectedValueOnce(new DOMException("Invalid image", "InvalidStateError"));
    importBoardFile(boardFile(JSON.stringify(incoming)).file);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("가져온 이미지를 열 수 없어요"));
    expect(decode).toHaveBeenCalledOnce();
    expect(decode.mock.calls[0]?.[0]).toHaveProperty("size", 24);
    expect(repo.save).not.toHaveBeenCalled();
    tab("보관함");
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "broken.png" })).toBeNull();
    expect(screen.getByLabelText("보드 가져오기")).toHaveProperty("disabled", false);
  });

  it("이미지는 하나씩 검증·해제하고 마지막 이미지 실패 시 일부도 저장하지 않는다", async () => {
    const pending = deferred<ImageBitmap>(); const first = bitmap();
    const incoming = saved().value;
    incoming.assets.push({ ...incoming.assets[0], id: "second-image", name: "second.png" });
    const decode = vi.mocked(createImageBitmap).mockReturnValueOnce(pending.promise).mockImplementationOnce(async () => {
      expect(first.close).toHaveBeenCalledOnce();
      throw new DOMException("Invalid second image", "InvalidStateError");
    });
    const repo = repository(); renderWorkspace(repo); await ready();
    const file = boardFile(JSON.stringify(incoming)); importBoardFile(file.file);
    await waitFor(() => expect(decode).toHaveBeenCalledOnce());
    expect(repo.save).not.toHaveBeenCalled();
    expect(screen.getByLabelText("보드 가져오기")).toHaveProperty("disabled", true);
    importBoardFile(file.file);
    expect(file.read).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve(first); });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("가져온 이미지를 열 수 없어요"));
    expect(decode).toHaveBeenCalledTimes(2); expect(first.close).toHaveBeenCalledOnce();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("실제 디코드 치수가 원본 헤더와 다르면 비트맵을 해제하고 저장하지 않는다", async () => {
    const decoded = bitmap(2, 1); vi.mocked(createImageBitmap).mockResolvedValueOnce(decoded);
    const repo = repository(); renderWorkspace(repo); await ready();
    importBoardFile(boardFile(JSON.stringify(saved().value)).file);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("가져온 이미지를 열 수 없어요"));
    expect(decoded.close).toHaveBeenCalledOnce(); expect(repo.save).not.toHaveBeenCalled();
  });

  it("디코드 중 프로젝트가 바뀌면 늦은 비트맵을 해제하고 다음 이미지나 저장을 진행하지 않는다", async () => {
    const pending = deferred<ImageBitmap>(); const decoded = bitmap();
    const decode = vi.mocked(createImageBitmap).mockReturnValueOnce(pending.promise);
    const incoming = saved().value; incoming.assets.push({ ...incoming.assets[0], id: "second-image" });
    const repo = repository(); const view = renderWorkspace(repo); await ready();
    importBoardFile(boardFile(JSON.stringify(incoming)).file);
    await waitFor(() => expect(decode).toHaveBeenCalledOnce());
    view.update({ ...SCOPE, projectId: "other-project" }); await ready();
    await act(async () => { pending.resolve(decoded); });
    expect(decoded.close).toHaveBeenCalledOnce(); expect(decode).toHaveBeenCalledOnce();
    expect(repo.save).not.toHaveBeenCalled(); expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByLabelText("보드 가져오기")).toHaveProperty("disabled", false);
  });

  it("모든 디코드가 성공하고 비트맵을 해제한 다음 한 번 저장한다", async () => {
    const first = bitmap(); const second = bitmap(); const pending = deferred<ImageBitmap>();
    const decode = vi.mocked(createImageBitmap).mockResolvedValueOnce(first).mockReturnValueOnce(pending.promise);
    const incoming = saved().value; incoming.assets.push({ ...incoming.assets[0], id: "second-image" });
    const repo = repository(); repo.save.mockImplementationOnce(async () => {
      expect(first.close).toHaveBeenCalledOnce(); expect(second.close).toHaveBeenCalledOnce();
      return NEXT_RECEIPT;
    });
    renderWorkspace(repo); await ready();
    importBoardFile(boardFile(JSON.stringify(incoming)).file);
    await waitFor(() => expect(decode).toHaveBeenCalledTimes(2));
    expect(repo.save).not.toHaveBeenCalled(); expect(first.close).toHaveBeenCalledOnce();
    await act(async () => { pending.resolve(second); });
    await waitFor(() => expect(repo.save).toHaveBeenCalledOnce());
    expect(repo.save.mock.calls[0]?.[1].assets).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([70 * 1024 * 1024 + 1, CREATIVE_BOARD_FILE_BYTE_LIMIT])("70MiB를 넘더라도 공통 상한 안의 %s 바이트 파일을 읽고 저장한다", async (reportedSize) => {
    expect(CREATIVE_BOARD_FILE_BYTE_LIMIT).toBe(96 * 1024 * 1024);
    const repo = repository(); renderWorkspace(repo); await ready();
    const incoming = boardFile(JSON.stringify(saved().value), reportedSize);
    importBoardFile(incoming.file);
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(1));
    expect(incoming.read).toHaveBeenCalledOnce();
    expect(repo.save.mock.calls[0]?.[1].assets[0]).toMatchObject(ORIGINAL);
    await waitFor(() => expect(screen.getByRole("tab", { name: "보드" }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("공통 상한을 넘는 가져오기는 파일을 읽기 전에 거절하고 현재 자산을 보존한다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(saved());
    renderWorkspace(repo); await ready();
    const incoming = boardFile(JSON.stringify(saved("incoming.png").value), CREATIVE_BOARD_FILE_BYTE_LIMIT + 1);
    importBoardFile(incoming.file);
    expect(screen.getByRole("alert").textContent).toContain("96MiB");
    expect(incoming.read).not.toHaveBeenCalled();
    expect(repo.save).not.toHaveBeenCalled();
    tab("보관함"); expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "incoming.png" })).toBeNull();
  });

  it.each([0, 1])("내보낸 Blob이 공통 상한보다 %s 바이트 클 때 다운로드 가능 여부를 확인한다", async (extraBytes) => {
    const NativeBlob = Blob;
    vi.stubGlobal("Blob", class extends NativeBlob {
      constructor(parts: BlobPart[] = [], options?: BlobPropertyBag) {
        super(parts, options);
        Object.defineProperty(this, "size", { value: CREATIVE_BOARD_FILE_BYTE_LIMIT + extraBytes });
      }
    });
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:creative-export");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const repo = repository(); repo.load.mockResolvedValueOnce(saved());
    renderWorkspace(repo); await ready();
    fireEvent.click(screen.getByRole("button", { name: "보드 내보내기" }));
    if (extraBytes === 0) {
      expect(createUrl).toHaveBeenCalledOnce(); expect(click).toHaveBeenCalledOnce();
      expect(screen.queryByRole("alert")).toBeNull();
    } else {
      expect(createUrl).not.toHaveBeenCalled(); expect(click).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toContain("96MiB 가져오기 한도");
    }
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("작은 한국어 보드의 이미지·제어문자·댓글을 실제 JSON Blob으로 내보내고 다시 가져온다", async () => {
    const record = savedWithPlacements();
    record.value.title = "밤의 작업실";
    record.value.assets[0].name = "달빛 원본.png";
    record.value.assets[0].prompt = "반짝이는 별 🌟\n다음 장면 \u0001";
    record.value.items[0].comments = [{ id: "korean-comment", text: "대사 \\\"안녕\\\"\n다음 컷\u0000", createdAt: DATE }];
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:creative-roundtrip");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const sourceRepo = repository(); sourceRepo.load.mockResolvedValueOnce(record);
    const view = renderWorkspace(sourceRepo); await ready();
    fireEvent.click(screen.getByRole("button", { name: "보드 내보내기" }));
    const exported = createUrl.mock.calls[0]?.[0];
    if (!(exported instanceof Blob)) throw new Error("Expected an exported JSON Blob");
    expect(exported.type).toBe("application/json");
    expect(exported.size).toBeLessThan(CREATIVE_BOARD_FILE_BYTE_LIMIT);
    const text = await readBlobText(exported);
    expect(JSON.parse(text)).toEqual(record.value);
    view.unmount();
    const targetRepo = repository(); renderWorkspace(targetRepo); await ready();
    const incoming = boardFile(text); importBoardFile(incoming.file);
    await waitFor(() => expect(targetRepo.save).toHaveBeenCalledOnce());
    const copied = targetRepo.save.mock.calls[0]?.[1];
    expect(copied?.assets[0]).toMatchObject({ dataUrl: PNG, name: "달빛 원본.png", prompt: record.value.assets[0].prompt });
    expect(copied?.items[0]?.comments[0]?.text).toBe(record.value.items[0].comments[0].text);
    expect(copied?.items[0]?.assetId).toBe(copied?.assets[0]?.id);
    expect(copied?.assets[0]?.id).not.toBe(record.value.assets[0].id);
    await waitFor(() => expect(screen.getByTestId("board-items").textContent).toBe("3"));
  });

  it("보관함 삭제는 이름·배치 수를 확인하고 취소할 때 저장하지 않는다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(savedWithPlacements());
    renderWorkspace(repo); await ready(); tab("보관함");
    const remove = libraryItem("original.png").getByRole("button", { name: "이미지 삭제" });
    expect(remove.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(remove);
    const confirmation = screen.getByRole("group", { name: "이미지 삭제 확인" });
    expect(remove.getAttribute("aria-expanded")).toBe("true");
    expect(within(confirmation).getByText("original.png")).toBeTruthy();
    expect(within(confirmation).getByText("2")).toBeTruthy();
    expect(repo.save).not.toHaveBeenCalled();
    fireEvent.click(within(confirmation).getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("group", { name: "이미지 삭제 확인" })).toBeNull();
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(repo.save).not.toHaveBeenCalled();
  });

  it("삭제 commit이 성공한 뒤 자산·연결 배치만 제거하고 undo로 모두 복원한다", async () => {
    const pending = deferred<CreativeWorkspaceReceipt>();
    const repo = repository(); repo.load.mockResolvedValueOnce(savedWithPlacements()); repo.save.mockReturnValueOnce(pending.promise);
    renderWorkspace(repo); await ready(); tab("보관함");
    fireEvent.click(libraryItem("original.png").getByRole("button", { name: "이미지 삭제" }));
    fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "이미지 삭제 확인" })).toBeTruthy();
    expect(repo.save.mock.calls[0]?.[1].assets).toEqual([]);
    expect(repo.save.mock.calls[0]?.[1].items).toEqual([expect.objectContaining({ id: "unrelated-note", text: "Keep this note" })]);
    await act(async () => { pending.resolve(NEXT_RECEIPT); });
    expect(screen.queryByRole("img", { name: "original.png" })).toBeNull();
    expect(screen.queryByRole("group", { name: "이미지 삭제 확인" })).toBeNull();
    tab("보드"); expect(screen.getByTestId("board-items").textContent).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(screen.getByTestId("board-items").textContent).toBe("3"));
    expect(repo.save.mock.calls[1]?.[2]).toBe(NEXT_RECEIPT.revision);
    expect(repo.save.mock.calls[1]?.[1].items.map((item) => item.id)).toEqual(["placement-one", "placement-two", "unrelated-note"]);
    tab("보관함"); expect(screen.getByRole("img", { name: "original.png" }).getAttribute("src")).toBe(PNG);
  });

  it("삭제 실패는 자산·배치·확인 화면을 보존해 재시도할 수 있다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(savedWithPlacements());
    repo.save.mockRejectedValueOnce(new Error("remove failed")).mockResolvedValueOnce(NEXT_RECEIPT);
    renderWorkspace(repo); await ready(); tab("보관함");
    fireEvent.click(libraryItem("original.png").getByRole("button", { name: "이미지 삭제" }));
    fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("remove failed"));
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "이미지 삭제 확인" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "삭제 확인" })).toHaveProperty("disabled", false);
    tab("보드"); expect(screen.getByTestId("board-items").textContent).toBe("3");
    tab("보관함"); fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "original.png" })).toBeNull());
    expect(repo.save.mock.calls.map((call) => call[2])).toEqual([RECEIPT.revision, RECEIPT.revision]);
    expect(screen.queryByRole("group", { name: "이미지 삭제 확인" })).toBeNull();
  });

  it("48개로 찬 저장본도 명시적 삭제 뒤 기존 생성 후보를 다시 저장할 수 있다", async () => {
    const record = saved();
    record.value.assets = Array.from({ length: CREATIVE_LIMITS.assets }, (_, index) => ({ ...ORIGINAL, id: "asset-" + index, name: "asset-" + index + ".png", createdAt: DATE, favorite: false }));
    const repo = repository(); repo.load.mockResolvedValueOnce(record);
    renderWorkspace(repo); await ready(); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).not.toBe("saving"));
    expect(repo.save).not.toHaveBeenCalled();
    tab("보관함");
    fireEvent.click(libraryItem("asset-0.png").getByRole("button", { name: "이미지 삭제" }));
    fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "asset-0.png" })).toBeNull());
    expect(repo.save.mock.calls[0]?.[1].assets).toHaveLength(47);
    tab("생성"); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("saved"));
    expect(repo.save.mock.calls[1]?.[1].assets).toHaveLength(48);
    tab("보관함"); expect(screen.getByRole("img", { name: "generation.png" })).toBeTruthy();
    expect(state.mounts.generation).toBe(1);
  });

  it.each(["삭제", "되돌리기"])("저장한 생성 자산을 %s 후 같은 후보로 다시 보관할 수 있다", async (action) => {
    const repo = repository(); renderWorkspace(repo); await ready(); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("saved"));
    tab("보관함");
    if (action === "삭제") {
      fireEvent.click(libraryItem("generation.png").getByRole("button", { name: "이미지 삭제" }));
      fireEvent.click(screen.getByRole("button", { name: "삭제 확인" }));
    } else fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "generation.png" })).toBeNull());
    tab("생성"); sourceSave("generation");
    await waitFor(() => expect(repo.save).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("saved"));
    tab("보관함"); expect(screen.getByRole("img", { name: "generation.png" }).getAttribute("src")).toBe(PNG);
    expect(repo.save.mock.calls[2]?.[1].assets).toHaveLength(1);
    expect(state.mounts.generation).toBe(1);
  });

  it("생성에서 허용한 24,000자 원문을 줄이지 않고 보관함에 저장한다", async () => {
    state.prompt = "가".repeat(CREATIVE_LIMITS.promptCharacters);
    const repo = repository(); renderWorkspace(repo); await ready(); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("saved"));
    expect(repo.save.mock.calls[0]?.[1].assets[0]?.prompt).toBe(state.prompt);
    expect(repo.save.mock.calls[0]?.[1].assets[0]?.prompt).toHaveLength(24_000);
    tab("보관함"); expect(screen.getByText(state.prompt)).toBeTruthy();
  });

  it("로드 완료 전의 저장은 거절하고 실패한 보관함은 명시적 다시 읽기로 복구한다", async () => {
    const pending = deferred<LoadedWorkspace>();
    const repo = repository(); repo.load.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(saved());
    renderWorkspace(repo);
    sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toContain("불러온 뒤"));
    expect(repo.save).not.toHaveBeenCalled();
    await act(async () => { pending.reject(new Error("load failed")); });
    expect(screen.getByRole("alert").textContent).toContain("load failed");
    expect(screen.getByRole("button", { name: "보드 내보내기" })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "저장본 다시 읽기" }));
    await ready();
    expect(repo.load).toHaveBeenCalledTimes(2);
    expect(repo.load.mock.calls[0]?.[1]?.aborted).toBe(true);
    tab("보관함");
    expect(screen.getByRole("img", { name: "original.png" }).getAttribute("src")).toBe(PNG);
  });

  it("실제 원본과 현재 revision을 전달하고 저장 Promise가 끝난 후에만 결과와 undo를 게시한다", async () => {
    const pending = deferred<CreativeWorkspaceReceipt>();
    const repo = repository(); repo.load.mockResolvedValueOnce(saved()); repo.save.mockReturnValueOnce(pending.promise);
    renderWorkspace(repo); await ready();
    sourceSave("generation");
    expect(screen.getByTestId("generation-status").textContent).toBe("saving");
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveProperty("disabled", true);
    expect(repo.save).toHaveBeenCalledTimes(1);
    const call = repo.save.mock.calls[0];
    expect(call?.[0]).toEqual(SCOPE);
    expect(call?.[1].assets).toHaveLength(2);
    expect(call?.[1].assets[1]).toMatchObject({ ...ORIGINAL, name: "generation.png" });
    expect(call?.[2]).toBe(RECEIPT.revision);
    expect(call?.[3]?.aborted).toBe(false);
    tab("보관함");
    expect(screen.queryByRole("img", { name: "generation.png" })).toBeNull();
    await act(async () => { pending.resolve(NEXT_RECEIPT); });
    expect(screen.getByRole("img", { name: "generation.png" }).getAttribute("src")).toBe(PNG);
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveProperty("disabled", false);
    expect(screen.getByText("이 기기에 저장됐어요.")).toBeTruthy();
    tab("생성");
    expect(screen.getByTestId("generation-status").textContent).toBe("saved");
    expect(ORIGINAL).toEqual({ dataUrl: PNG, name: "original.png", width: 1, height: 1, prompt: "original prompt", provider: "images.example.test", model: "gpt-image-1" });
  });

  it("저장 실패는 자식 Promise에도 전달하며 기존 보드·원본·revision을 보존한 뒤 사용자가 재시도한다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(saved());
    repo.save.mockRejectedValueOnce(new Error("storage full")).mockResolvedValueOnce(NEXT_RECEIPT);
    renderWorkspace(repo); await ready(); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("storage full"));
    expect(screen.getByRole("alert").textContent).toContain("storage full");
    expect(screen.getByRole("img", { name: "generation original" }).getAttribute("src")).toBe(PNG);
    tab("보관함");
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "generation.png" })).toBeNull();
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveProperty("disabled", true);
    tab("생성"); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("saved"));
    expect(repo.save).toHaveBeenCalledTimes(2);
    expect(repo.save.mock.calls.map((call) => call[2])).toEqual([RECEIPT.revision, RECEIPT.revision]);
    tab("보관함");
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "generation.png" })).toBeTruthy();
  });

  it("탭 이동은 입력과 진행 중 저장을 유지하고 뒤따르는 동시 저장은 중복 실행하지 않는다", async () => {
    const pending = deferred<CreativeWorkspaceReceipt>();
    const repo = repository(); repo.save.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(RECEIPT);
    renderWorkspace(repo); await ready();
    fireEvent.change(screen.getByLabelText("generation draft"), { target: { value: "private prompt" } });
    sourceSave("generation"); tab("편집");
    fireEvent.change(screen.getByLabelText("editor draft"), { target: { value: "crop draft" } });
    sourceSave("editor");
    await waitFor(() => expect(screen.getByTestId("editor-status").textContent).toContain("현재 저장"));
    expect(repo.save).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve(NEXT_RECEIPT); });
    sourceSave("editor");
    await waitFor(() => expect(screen.getByTestId("editor-status").textContent).toBe("saved"));
    expect(repo.save.mock.calls[1]?.[1].assets.map((asset) => asset.name)).toEqual(["generation.png", "editor.png"]);
    expect(repo.save.mock.calls[1]?.[2]).toBe(NEXT_RECEIPT.revision);
    tab("생성");
    expect(screen.getByLabelText("generation draft")).toHaveProperty("value", "private prompt");
    expect(screen.getByTestId("generation-status").textContent).toBe("saved");
    tab("편집"); expect(screen.getByLabelText("editor draft")).toHaveProperty("value", "crop draft");
    tab("일괄 작업"); expect(screen.getByTestId("recipe-assets").textContent).toBe("2");
    expect(state.mounts).toEqual({ generation: 1, editor: 1, recipe: 1 });
    expect(state.unmounts).toEqual({ generation: 0, editor: 0, recipe: 0 });
  });

  it("일반 rerender와 언어 전환은 보드를 다시 읽거나 저장을 중단하거나 undo 기록을 지우지 않는다", async () => {
    const pending = deferred<CreativeWorkspaceReceipt>();
    const repo = repository(); repo.save.mockReturnValueOnce(pending.promise);
    const view = renderWorkspace(repo); await ready();
    fireEvent.change(screen.getByLabelText("generation draft"), { target: { value: "retained prompt" } });
    view.update({ ...SCOPE });
    expect(repo.load).toHaveBeenCalledTimes(1);
    sourceSave("generation");
    const signal = repo.save.mock.calls[0]?.[3];
    state.language = "en"; view.update({ ...SCOPE });
    expect(screen.getByRole("heading", { name: "Creative workspace" })).toBeTruthy();
    expect(repo.load).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);
    expect(screen.getByRole("button", { name: "Export board" })).toHaveProperty("disabled", true);
    await act(async () => { pending.resolve(NEXT_RECEIPT); });
    await ready("Export board");
    expect(screen.getByRole("button", { name: "Undo" })).toHaveProperty("disabled", false);
    state.language = "ko"; view.update({ ...SCOPE });
    expect(repo.load).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveProperty("disabled", false);
    expect(screen.getByLabelText("generation draft")).toHaveProperty("value", "retained prompt");
  });

  it("보관함 즐겨찾기·검색·보드 추가는 저장 완료 상태를 공유한다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(saved());
    renderWorkspace(repo); await ready(); tab("보관함");
    fireEvent.click(libraryItem("original.png").getByRole("button", { name: "즐겨찾기 전환" }));
    await waitFor(() => expect(libraryItem("original.png").getByRole("button", { name: "즐겨찾기 전환" }).getAttribute("aria-pressed")).toBe("true"));
    expect(repo.save.mock.calls[0]?.[1].assets[0]?.favorite).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "즐겨찾기" }));
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "결과 검색" }), { target: { value: "missing" } });
    expect(screen.queryByRole("img", { name: "original.png" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "결과 검색" }), { target: { value: "original prompt" } });
    fireEvent.click(libraryItem("original.png").getByRole("button", { name: "보드에 추가" }));
    await waitFor(() => expect(screen.getByTestId("board-items").textContent).toBe("1"));
    expect(screen.getByRole("tab", { name: "보드" }).getAttribute("aria-selected")).toBe("true");
    expect(repo.save.mock.calls[1]?.[1].items[0]).toMatchObject({ kind: "image", assetId: "asset-original" });
  });

  it("다른 탭 충돌은 즐겨찾기를 허위 반영하지 않고 다시 읽은 revision으로 재시도한다", async () => {
    const repo = repository(); const refreshed = { ...saved(), ...NEXT_RECEIPT };
    repo.load.mockResolvedValueOnce(saved()).mockResolvedValueOnce(refreshed);
    repo.save.mockRejectedValueOnce(new Error("다른 탭에서 보드가 바뀌었어요.")).mockResolvedValueOnce(RECEIPT);
    renderWorkspace(repo); await ready(); tab("보관함");
    fireEvent.click(libraryItem("original.png").getByRole("button", { name: "즐겨찾기 전환" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("다른 탭"));
    expect(libraryItem("original.png").getByRole("button", { name: "즐겨찾기 전환" }).getAttribute("aria-pressed")).toBe("false");
    expect(repo.save).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "저장본 다시 읽기" })); await ready();
    fireEvent.click(libraryItem("original.png").getByRole("button", { name: "즐겨찾기 전환" }));
    await waitFor(() => expect(libraryItem("original.png").getByRole("button", { name: "즐겨찾기 전환" }).getAttribute("aria-pressed")).toBe("true"));
    expect(repo.save.mock.calls[1]?.[2]).toBe(NEXT_RECEIPT.revision);
  });

  it("undo 저장 실패는 현재 보드와 기록을 보존하고 성공한 undo·redo만 게시한다", async () => {
    const repo = repository(); repo.load.mockResolvedValueOnce(saved());
    repo.save.mockResolvedValueOnce(NEXT_RECEIPT).mockRejectedValueOnce(new Error("undo failed")).mockResolvedValue(RECEIPT);
    renderWorkspace(repo); await ready(); sourceSave("generation");
    await waitFor(() => expect(screen.getByTestId("generation-status").textContent).toBe("saved"));
    tab("보관함"); fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("undo failed"));
    expect(screen.getByRole("img", { name: "generation.png" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "generation.png" })).toBeNull());
    expect(screen.getByRole("img", { name: "original.png" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다시 실행" }));
    await screen.findByRole("img", { name: "generation.png" });
    expect(repo.save).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["owner", { ownerId: "owner-b", projectId: SCOPE.projectId }],
    ["project", { ownerId: SCOPE.ownerId, projectId: "project-b" }],
  ] as const)("%s 변경은 이전 저장을 취소하고 늦은 성공을 새 보드에 게시하지 않는다", async (_kind, nextScope) => {
    const pending = deferred<CreativeWorkspaceReceipt>();
    const repo = repository();
    repo.load.mockResolvedValueOnce(saved("previous.png")).mockResolvedValueOnce(saved("current.png"));
    repo.save.mockReturnValueOnce(pending.promise);
    const view = renderWorkspace(repo); await ready();
    fireEvent.change(screen.getByLabelText("generation draft"), { target: { value: "old scope private prompt" } });
    sourceSave("generation"); const signal = repo.save.mock.calls[0]?.[3];
    view.update(nextScope); await ready();
    expect(signal?.aborted).toBe(true);
    expect(state.unmounts.generation).toBe(1);
    expect(screen.getByLabelText("generation draft")).toHaveProperty("value", "");
    expect(repo.load.mock.calls[1]?.[0]).toEqual(nextScope);
    await act(async () => { pending.resolve(NEXT_RECEIPT); });
    await expect(state.operations[0]).rejects.toBeDefined();
    expect(screen.getByTestId("generation-status").textContent).toBe("idle");
    tab("보관함");
    expect(screen.getByRole("img", { name: "current.png" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "previous.png" })).toBeNull();
    expect(screen.queryByRole("img", { name: "generation.png" })).toBeNull();
    expect(screen.queryByText("이 기기에 저장됐어요.")).toBeNull();
  });

  it("이전 계정의 늦은 load 응답은 새 계정 보드를 덮지 않는다", async () => {
    const pending = deferred<LoadedWorkspace>(); const repo = repository();
    repo.load.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(saved("new-account.png"));
    const view = renderWorkspace(repo);
    const previousSignal = repo.load.mock.calls[0]?.[1];
    view.update({ ...SCOPE, ownerId: "owner-b" }); await ready();
    expect(previousSignal?.aborted).toBe(true);
    await act(async () => { pending.resolve(saved("old-account.png")); });
    tab("보관함");
    expect(screen.getByRole("img", { name: "new-account.png" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "old-account.png" })).toBeNull();
  });

  it.each(["projectId", "id"] as const)("다른 제작 도구 링크는 %s와 기존 생성 조건을 보존한다", async (projectKey) => {
    const repo = repository();
    render(<MemoryRouter initialEntries={["/studio/generate?view=creative&" + projectKey + "=project%20A&aspect=portrait&mode=image-to-3d"]}>
      <RoutedWorkspace repo={repo} />
    </MemoryRouter>);
    await ready();
    fireEvent.change(screen.getByLabelText("generation draft"), { target: { value: "project draft" } });
    for (const [label, nextView] of [["레이어 작화", "layers"], ["영상·타임라인·3D", "media"]] as const) {
      const link = screen.getByRole("link", { name: label });
      const href = new URL(link.getAttribute("href") ?? "", "https://toonstudio.test");
      expect(href.searchParams.get(projectKey)).toBe("project A");
      expect(href.searchParams.get("aspect")).toBe("portrait");
      expect(href.searchParams.get("mode")).toBe("image-to-3d");
      expect(href.searchParams.get("view")).toBe(nextView);
      fireEvent.click(link);
      const location = new URL(screen.getByTestId("location").textContent ?? "", "https://toonstudio.test");
      expect(location.searchParams.get(projectKey)).toBe("project A");
      expect(location.searchParams.get("view")).toBe(nextView);
      expect(repo.load).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText("generation draft")).toHaveProperty("value", "project draft");
      expect(state.unmounts.generation).toBe(0);
    }
  });

  it("이미지 설정은 앱의 실제 설정 경로를 사용한다", async () => {
    const repo = repository(); renderWorkspace(repo); await ready();
    expect(screen.getByRole("link", { name: "모델 연결 설정" }).getAttribute("href")).toBe("/settings/ai");
  });
});

