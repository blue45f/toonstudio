// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useApp } from "@/shared/lib/store";
import { StudioLocalDatabaseCommitOutcomeUnknownError } from "../../workspace/local-database-commit-outcome";
import { getCharacterDocumentV3Repository } from "../document/character-document-repository";
import { fixtureDocument } from "../project/character-project.test-fixture";
import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { useCharacterAuthoringAuthority } from "../ui/use-character-authoring-authority";
import { CharacterAssetLibraryControls } from "./CharacterAssetLibraryControls";
import { useStudioCharacterAssets } from "./use-studio-character-assets";

import type { CharacterDocumentV3 } from "../document/character-document-document";

const device = vi.hoisted(() => ({ acquire: vi.fn(), retry: vi.fn() }));
vi.mock("../../workspace/local-database-runtime", () => ({
  acquireStudioLocalDatabase: device.acquire,
  retryFailedStudioLocalDatabaseOpen: device.retry,
}));
vi.mock("@/shared/lib/store", async () => {
  const { create } = await import("zustand");
  return { useApp: create(() => ({ userId: "a", authGeneration: 1 })) };
});

beforeEach(() => {
  useApp.setState({ userId: "a", authGeneration: 1 });
  device.acquire.mockReset();
  device.retry.mockReset().mockResolvedValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function library() {
  const source = fixtureDocument("hero");
  const host = vrmPoserHostFixture({
    activeModelId: "hero",
    libraryEntries: [{ id: "hero", source: "sample", name: "기본 인물", createdAt: 0, updatedAt: 0, thumbnail: null }],
  });
  const select = vi.fn();
  const documents = new Map<string, CharacterDocumentV3>();
  const repository = getCharacterDocumentV3Repository();
  const load = vi.spyOn(repository, "load").mockImplementation(async id => documents.get(id) ?? null);
  const save = vi.spyOn(repository, "save").mockImplementation(async document => {
    documents.set(document.documentId, document);
    return { documentId: document.documentId, byteLength: 1, revision: document.revision, status: "saved" as const };
  });
  const remove = vi.spyOn(repository, "remove").mockImplementation(async id => { documents.delete(id); });
  const lists = new Map<string, string>();
  const read = vi.fn(async (namespace: string) => lists.get(namespace) ?? null);
  const compare = vi.fn(async (namespace: string, key: string, expected: string | null, next: string) => {
    if (key !== "characters" || (lists.get(namespace) ?? null) !== expected) return false;
    lists.set(namespace, next);
    return true;
  });
  device.acquire.mockResolvedValue({
    asAsyncKeyValueStore: (namespace: string) => ({
      get: (key: string) => key === "characters" ? read(namespace) : Promise.resolve(null),
    }),
    kvCompareAndSet: compare,
  });
  function Shelf({ open = true }: { open?: boolean }) {
    const authoring = useCharacterAuthoringAuthority(source, "fixture", { autosave: false, synchronizeProjection: false });
    const assets = useStudioCharacterAssets(host, authoring, undefined, select, open);
    return <CharacterAssetLibraryControls assets={assets} disabled={!authoring.hydrated} query="" />;
  }
  return { Shelf, documents, lists, save, load, remove, compare, read, select };
}

const input = () => screen.getByRole("textbox", { name: "새 캐릭터 이름" });
const submit = () => screen.getByRole("button", { name: "현재 외형을 새 원고로 저장" });
const reload = () => screen.getByRole("button", { name: "목록 다시 읽기" });
async function typeName(name: string) {
  fireEvent.change(input(), { target: { value: name } });
  await waitFor(() => expect(submit()).toHaveProperty("disabled", false));
}

describe("캐릭터 보관함 저장과 다시 읽기", () => {
  it("목록 개방 실패 후 사용자가 다시 읽을 때만 연결을 복구하고 쓰기는 하지 않는다", async () => {
    const f = library();
    device.acquire.mockRejectedValueOnce(new Error("DedicatedWorker startup failure"));
    render(<f.Shelf />);
    expect((await screen.findByRole("alert")).textContent).toContain("보관함에 연결하지 못했어요");
    expect(device.retry).not.toHaveBeenCalled();
    fireEvent.click(reload());
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(device.retry).toHaveBeenCalledOnce();
    expect(f.read).toHaveBeenCalledOnce();
    expect(f.save).not.toHaveBeenCalled();
    expect(f.compare).not.toHaveBeenCalled();
  });

  it("목록이 기록된 뒤 응답만 잃으면 같은 이름으로 다시 저장해도 새 문서를 만들지 않는다", async () => {
    const f = library();
    f.compare.mockImplementationOnce(async (namespace, _key, _expected, next) => {
      f.lists.set(namespace, next);
      throw new StudioLocalDatabaseCommitOutcomeUnknownError("kvCompareAndSet", new Error("worker lost"));
    });
    render(<f.Shelf />);
    await typeName("시안");
    fireEvent.click(submit());
    expect((await screen.findByRole("alert")).textContent).toContain("저장 결과를 확인하지 못했어요");
    expect(input()).toHaveProperty("value", "시안");
    expect(f.select).not.toHaveBeenCalled();
    expect(f.remove).not.toHaveBeenCalled();
    expect(device.retry).not.toHaveBeenCalled();
    fireEvent.click(reload());
    await screen.findByRole("button", { name: "시안" });
    expect(f.save).toHaveBeenCalledOnce();
    fireEvent.click(submit());
    await waitFor(() => expect(f.select).toHaveBeenCalledOnce());
    const id = f.save.mock.calls[0][0].documentId;
    expect(f.select).toHaveBeenCalledWith({ documentId: id, name: "시안", modelId: "hero" }, "save-as");
    expect(f.load).toHaveBeenCalledWith(id);
    expect(f.save).toHaveBeenCalledOnce();
    expect(f.compare).toHaveBeenCalledOnce();
    expect(f.documents.size).toBe(1);
    expect(input()).toHaveProperty("value", "");
  });

  it("목록이 먼저 바뀌면 다른 원문을 덮지 않고 다음 명시 저장에서 이름을 다시 계산한다", async () => {
    const f = library();
    const other = { documentId: "character:00000000-0000-4000-8000-000000000001", modelId: "hero", name: "은하" };
    const raw = JSON.stringify([other], null, 2);
    f.compare.mockImplementationOnce(async namespace => { f.lists.set(namespace, raw); return false; });
    render(<f.Shelf />);
    await typeName("은하");
    fireEvent.click(submit());
    expect((await screen.findByRole("alert")).textContent).toContain("목록이 바뀌었어요");
    expect([...f.lists.values()]).toEqual([raw]);
    expect(f.select).not.toHaveBeenCalled();
    fireEvent.click(submit());
    await screen.findByRole("button", { name: "은하 (2)" });
    expect(f.compare.mock.calls[1][2]).toBe(raw);
    expect(JSON.parse([...f.lists.values()][0])).toEqual([other, expect.objectContaining({ name: "은하 (2)" })]);
    expect(f.save.mock.calls[1][0].documentId).toBe(f.save.mock.calls[0][0].documentId);
  });

  it("계정이 바뀌면 이전 목록과 미완료 저장의 선택·오류·잠금이 새 작업에 닿지 않는다", async () => {
    const f = library();
    const first = Promise.withResolvers<boolean>();
    const second = Promise.withResolvers<boolean>();
    f.compare.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<f.Shelf />);
    await typeName("첫 계정");
    fireEvent.click(submit());
    await waitFor(() => expect(f.compare).toHaveBeenCalledOnce());
    act(() => { useApp.setState({ userId: "b", authGeneration: 2 }); });
    await typeName("새 계정");
    fireEvent.click(submit());
    await waitFor(() => expect(f.compare).toHaveBeenCalledTimes(2));
    expect(f.compare.mock.calls[0][0]).not.toBe(f.compare.mock.calls[1][0]);
    await act(async () => { first.reject(new Error("이전 저장 실패")); });
    expect(f.remove).not.toHaveBeenCalled();
    expect(f.select).not.toHaveBeenCalled();
    expect(submit()).toHaveProperty("disabled", true);
    expect(screen.queryByRole("alert")).toBeNull();
    await act(async () => { second.resolve(true); });
    expect(f.select).toHaveBeenCalledTimes(1);
    expect(f.select).toHaveBeenCalledWith(expect.objectContaining({ name: "새 계정" }), "save-as");
  });

  it("계정을 바꾸면 새 목록이 오기 전에도 이전 인물의 이름을 보여주지 않는다", async () => {
    const f = library();
    const previous = { documentId: "character:00000000-0000-4000-8000-000000000002", modelId: "hero", name: "이전 인물" };
    const next = Promise.withResolvers<string | null>();
    f.read.mockResolvedValueOnce(JSON.stringify([previous])).mockReturnValueOnce(next.promise);
    render(<f.Shelf />);
    await screen.findByRole("button", { name: "이전 인물" });
    act(() => { useApp.setState({ userId: "b", authGeneration: 2 }); });
    expect(screen.queryByRole("button", { name: "이전 인물" })).toBeNull();
    await waitFor(() => expect(f.read).toHaveBeenCalledTimes(2));
    await act(async () => { next.resolve(null); });
    expect(f.read.mock.calls[0][0]).not.toBe(f.read.mock.calls[1][0]);
  });

  it("보관함을 닫았다 다시 열면 뒤늦은 목록 원문이 현재 목록을 덮지 않는다", async () => {
    const f = library();
    const late = Promise.withResolvers<string | null>();
    f.read.mockReturnValueOnce(late.promise);
    const view = render(<f.Shelf />);
    await waitFor(() => expect(f.read).toHaveBeenCalledOnce());
    view.rerender(<f.Shelf open={false} />);
    view.rerender(<f.Shelf />);
    await waitFor(() => expect(f.read).toHaveBeenCalledTimes(2));
    await act(async () => { late.resolve("이전 목록의 오류"); });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
