// @vitest-environment jsdom
import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import { createEasyComicLibraryController } from "./easy-comic-project-controller";
import { readEasyComicLibrary, saveEasyComicProject, type EasyComicLibraryStorage } from "./easy-comic-project-library";
import { createStarterEasyComicProject } from "./easy-comic-director";
import { createEasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import { exportPortableEasyComicProject } from "./easy-comic-portable-project";
import { useEasyComicProject } from "./use-easy-comic-project";

let storage: EasyComicLibraryStorage;
const current = () => true;
function library(actorId = "actor-a", initialProjectId?: string) {
  return createEasyComicLibraryController({ actorId, initialProjectId, storage, isCurrent: current });
}

beforeEach(() => {
  const data = new Map<string, string>();
  storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Blob", NodeBlob);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("현재 이벤트의 대사 편집을 보관함에 저장한 뒤 훅을 다시 열면 같은 작품을 복원한다", async () => {
  const first = library();
  const hook = renderHook(() => useEasyComicProject(first));
  await waitFor(() => expect(hook.result.current.state.phase).toBe("ready"));
  const projectId = hook.result.current.state.project.id;
  await act(async () => {
    first.editProject(project => ({ ...project, title: "저장과 재열기 확인", panels: project.panels.map((panel, index) =>
      index === 2 ? { ...panel, bubble: { ...panel.bubble, text: "보존할 세 번째 컷 대사" } } : panel) }));
    expect(await first.save()).toBe(true);
  });
  expect(hook.result.current.state.dirty).toBe(false);
  hook.unmount();
  const next = library("actor-a", projectId);
  const reopened = renderHook(() => useEasyComicProject(next));
  await waitFor(() => expect(reopened.result.current.state.phase).toBe("ready"));
  expect(reopened.result.current.state.project.title).toBe("저장과 재열기 확인");
  expect(reopened.result.current.state.project.panels[2]?.bubble.text).toBe("보존할 세 번째 컷 대사");
  expect(reopened.result.current.state.revision).toBe(1);
});

it("계정 변경 후 같은 URL의 다른 계정 작품을 읽거나 덮어쓰지 않는다", async () => {
  const project = createStarterEasyComicProject("four-cut-grid");
  await saveEasyComicProject("actor-a", project, "", null, current, storage);
  const first = library("actor-a", project.id);
  const second = library("actor-b", project.id);
  const hook = renderHook(({ controller }) => useEasyComicProject(controller), { initialProps: { controller: first } });
  await waitFor(() => expect(hook.result.current.state.revision).toBe(1));
  hook.rerender({ controller: second });
  await waitFor(() => expect(hook.result.current.state.phase).toBe("failed"));
  expect(first.isActive()).toBe(false);
  expect(hook.result.current.state.project.id).not.toBe(project.id);
  expect(await second.save()).toBe(false);
  expect((await readEasyComicLibrary("actor-b", current, storage)).entries).toHaveLength(0);
  expect((await readEasyComicLibrary("actor-a", current, storage)).entries[0]?.project).toEqual(project);
});

it("다른 탭의 새 revision은 현재 편집을 보존하며 자동 저장과 인계를 잠근다", async () => {
  const project = createStarterEasyComicProject("four-cut-grid");
  await saveEasyComicProject("actor-a", project, "", null, current, storage);
  const controller = library("actor-a", project.id);
  const hook = renderHook(() => useEasyComicProject(controller));
  await waitFor(() => expect(hook.result.current.state.revision).toBe(1));
  await saveEasyComicProject("actor-a", { ...project, title: "다른 탭의 새 제목" }, "", 1, current, storage);
  act(() => controller.editProject(value => ({ ...value, title: "이 탭에 남길 제목" })));
  await waitFor(() => expect(hook.result.current.state.error).toBe("conflict"));
  expect(hook.result.current.state.project.title).toBe("이 탭에 남길 제목");
  expect(hook.result.current.state.dirty).toBe(true);
  expect((await readEasyComicLibrary("actor-a", current, storage)).entries[0]?.project.title).toBe("다른 탭의 새 제목");
});

it("저장 실패는 현재 편집과 오류를 남기고 명시적 재시도 후에만 저장 완료로 바뀐다", async () => {
  const controller = library();
  const hook = renderHook(() => useEasyComicProject(controller));
  await waitFor(() => expect(hook.result.current.state.phase).toBe("ready"));
  await act(async () => { expect(await controller.save()).toBe(true); });
  const original = (await readEasyComicLibrary("actor-a", current, storage)).entries[0];
  const put = vi.spyOn(storage, "setItem").mockImplementation(() => { throw new DOMException("공간 부족", "QuotaExceededError"); });
  act(() => controller.editProject(project => ({ ...project, title: "공간 부족 중에도 보존" })));
  await waitFor(() => expect(hook.result.current.state.error).toBe("unavailable"));
  expect(hook.result.current.state.project.title).toBe("공간 부족 중에도 보존");
  expect(hook.result.current.state.dirty).toBe(true);
  expect((await readEasyComicLibrary("actor-a", current, storage)).entries[0]).toEqual(original);
  put.mockRestore();
  await act(async () => { expect(await controller.retrySave()).toBe(true); });
  expect(hook.result.current.state.dirty).toBe(false);
  expect((await readEasyComicLibrary("actor-a", current, storage)).entries[0]?.project.title).toBe("공간 부족 중에도 보존");
});

it("그림을 포함한 JSON을 새 작품으로 가져오고 SQLite 참조와 실제 그림을 함께 다시 연다", async () => {
  const asset = await createEasyComicArtworkAsset(new Blob([Uint8Array.from(atob(LAYERED_TEST_PNG), part => part.charCodeAt(0))], { type: "image/png" }));
  const source = createStarterEasyComicProject();
  const raw = await exportPortableEasyComicProject({ ...source, panels: source.panels.map((panel, index) => index === 0
    ? { ...panel, artwork: { assetId: asset.id, sourceDocumentId: "cut-doc", handoffId: "result-one" } } : panel) }, [asset]);
  const first = library();
  const hook = renderHook(() => useEasyComicProject(first));
  await waitFor(() => expect(hook.result.current.state.phase).toBe("ready"));
  await act(async () => { expect(await first.importJson(raw)).toBe(true); });
  await waitFor(() => expect(hook.result.current.assets).toHaveLength(1));
  const importedId = hook.result.current.state.project.id;
  expect(importedId).not.toBe(source.id);
  expect(hook.result.current.assets[0]?.id).not.toBe(asset.id);
  hook.unmount();
  const second = library("actor-a", importedId);
  const reopened = renderHook(() => useEasyComicProject(second));
  await waitFor(() => expect(reopened.result.current.assets).toHaveLength(1));
  expect(reopened.result.current.assets[0]?.bytes).toEqual(asset.bytes);
  expect(reopened.result.current.state.project.panels[0]?.bubble).toEqual(source.panels[0]?.bubble);
});
