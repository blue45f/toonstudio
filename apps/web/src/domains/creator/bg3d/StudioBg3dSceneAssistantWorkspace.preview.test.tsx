// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { trackAssistantStageImport } from "./studio-bg3d-assistant-host";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { allocateStudioBg3dTemplateInstanceNodeIds } from "./studio-bg3d-template-instance";
import * as spawner from "./studio-stage-actor-spawner";

vi.mock("./StudioBg3dEditorViewport", () => ({ StudioBg3dEditorViewport: () => <div /> }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function startWorkshop() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(max-width: 1023px)", addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  let finish!: (placed: boolean) => void;
  let fail!: (error: Error) => void;
  const place = vi.spyOn(spawner, "importStageActors").mockImplementationOnce(() => new Promise<boolean>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  })).mockResolvedValue(true);
  const host = createHost({ importMarketplaceModelFiles: vi.fn() });
  const view = (changes: Partial<typeof host> = {}) =>
    <StudioBg3dSceneAssistantWorkspace h={{ ...host, ...changes }} onOpenProfessional={vi.fn()} />;
  const { rerender } = render(view());
  const root = screen.getByTestId("studio-bg3d-scene-assistant");
  act(() => screen.getByTestId("studio-workshop-scene").focus());
  fireEvent.click(screen.getByRole("button", { name: "장면 크게 보기" }));
  const start = screen.getByRole("button", { name: "이 장면으로 시작" });
  start.focus();
  fireEvent.click(start, { detail: 0 });
  expect(place).toHaveBeenCalledOnce();
  expect(root.dataset.sheetState).toBe("peek");
  return { root, place, finish, fail, update: (changes: Partial<typeof host>) => rerender(view(changes)) };
}

it("큰 미리보기에서 진행 상황을 한 번 알리고 실패하면 공방을 다시 놓을 수 있는 패널로 돌아온다", async () => {
  const { root, place, finish } = startWorkshop();
  const status = screen.getByText("공방에서 나눈 첫인사 배치 준비 중…");
  expect(status.hasAttribute("data-placement-feedback")).toBe(true);
  expect(status.hidden).toBe(false);
  expect(status.getAttribute("aria-live")).toBe("polite");
  await act(async () => finish(false));
  expect(root.dataset.step).toBe("choose");
  expect(root.dataset.sheetState).toBe("full");
  expect(root.querySelector("[data-placement-feedback]")).toBeNull();
  const warning = screen.getByRole("alert");
  expect(warning.textContent).toContain("배치하지 못했어요");
  expect(document.activeElement).toBe(warning);
  const retry = screen.getByRole("button", { name: "이 장면으로 시작 · 공방에서 나눈 첫인사" });
  await act(async () => { fireEvent.click(retry); });
  expect(place).toHaveBeenCalledTimes(2);
  expect(place.mock.calls[1][1]).toEqual(place.mock.calls[0][1]);
  expect(screen.queryByRole("alert")).toBeNull();
  expect(root.dataset.step).toBe("arrange");
});

it("편집기가 구체적인 원인을 알린 경우 일반 오류를 함께 읽지 않는다", async () => {
  const { root, update, fail } = startWorkshop();
  const error = "공방 모델의 크기를 확인해 주세요.";
  update({ error });
  await act(async () => fail(new Error("download failed")));
  expect(root.dataset.sheetState).toBe("full");
  expect(screen.getByRole("alert").textContent).toBe(error);
  expect(screen.queryByText(/모델을 불러오지 못했어요/u)).toBeNull();
});

it("기다리는 동안 직접 연 패널의 크기와 초점을 유지한다", async () => {
  const { root, fail } = startWorkshop();
  const handle = screen.getByRole("button", { name: "도구 패널 펼치기" });
  handle.focus();
  fireEvent.click(handle);
  await act(async () => fail(new Error("offline")));
  expect(root.dataset.sheetState).toBe("half");
  expect(screen.getByRole("alert").textContent).toContain("모델을 불러오지 못했어요");
  expect(document.activeElement).toBe(handle);
});

it("인물 고르기로 이동하면 이전 배경 오류를 표시하거나 초점을 옮기지 않는다", async () => {
  const { root, finish } = startWorkshop();
  fireEvent.click(screen.getByRole("button", { name: "도구 패널 펼치기" }));
  const toggle = screen.getByRole("button", { name: /^놓을 것/u });
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: /인물·포즈/u }));
  expect(document.activeElement).toBe(toggle);
  await act(async () => finish(false));
  expect(root.dataset.sheetState).toBe("half");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(toggle);
});

it("도우미를 닫았다 다시 열면 이전 배치 실패가 새 화면을 바꾸지 않는다", async () => {
  const { root, update, finish } = startWorkshop();
  update({ open: false });
  update({ open: true });
  const handle = screen.getByRole("button", { name: "도구 패널 접기" });
  handle.focus();
  fireEvent.click(handle);
  await act(async () => finish(false));
  expect(root.dataset.sheetState).toBe("peek");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.activeElement).toBe(handle);
});

function openClassroom() {
  const room = allocateStudioBg3dTemplateInstanceNodeIds({
    sourceKind: "catalog", sourceId: "classroom", insertionOffset: 0, nodeCount: 111,
    occupiedNodeIds: new Set(), createSeed: () => "classroom",
  });
  if (!room) throw new Error("교실을 준비할 수 없습니다.");
  const download: { current: { controller: AbortController } | null } = { current: null };
  const pending: Promise<boolean>[] = [];
  const save = vi.fn<NonNullable<spawner.StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>();
  const host = createHost({
    primitives: room.nodeIds.map(id => ({ id })), deviceQuality: { profile: "mobile" },
    captureStageTemplateSwitch: (id, models) => id === room.instanceId ? {
      imports: models,
      targets: room.nodeIds.map(instanceId => ({ instanceId })),
      destination: { hash: "sha256:" + models[0].entry.sha256, byteSize: models[0].entry.byteLength },
      isCurrent: () => true, templateScene: () => null,
    } : null,
    trackStageImport: insert => {
      const task = trackAssistantStageImport(download, insert);
      pending.push(task.pending);
      return task;
    },
    beginStageImport: () => {
      const controller = new AbortController();
      download.current = { controller };
      return { signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: false };
    },
    importMarketplaceModelFiles: save,
  });
  render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /배경 바꾸기/u }));
  const chooseCoffee = () => {
    fireEvent.change(screen.getByRole("searchbox", { name: "장면 검색" }), { target: { value: "오후의 커피" } });
    fireEvent.click(screen.getByTestId("webtoon-stage-add-coffee-break"));
    expect(screen.getByText("오후의 커피 배치 준비 중…")).toBeTruthy();
  };
  return { pending, save, chooseCoffee, root: screen.getByTestId("studio-bg3d-scene-assistant") };
}

it("다운로드 중 인물 고르기로 옮기면 이전 요청이 늦게 끝나도 다시 고른 같은 카페의 진행 상태를 지킨다", async () => {
  const responses: ((response: Response) => void)[] = [];
  const fetchFile = vi.fn<typeof fetch>(() => new Promise<Response>(resolve => { responses.push(resolve); }));
  vi.stubGlobal("fetch", fetchFile);
  const { pending, save, chooseCoffee, root } = openClassroom();
  chooseCoffee();
  const first = fetchFile.mock.calls[0][1]?.signal;
  expect(first?.aborted).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: /인물·포즈/u }));
  expect(first?.aborted).toBe(true);
  expect(root.dataset.assistantBusy).toBeUndefined();
  fireEvent.click(screen.getByRole("button", { name: /배경·구도/u }));
  chooseCoffee();
  const second = fetchFile.mock.calls[1][1]?.signal;
  await act(async () => {
    responses[0](new Response());
    await pending[0];
  });
  expect(second?.aborted).toBe(false);
  expect(root.dataset.assistantBusy).toBe("true");
  expect(screen.getByText("오후의 커피 배치 준비 중…")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2. 배치·포즈" }));
  expect(second?.aborted).toBe(true);
  await act(async () => {
    responses[1](new Response());
    await pending[1];
  });
  expect(save).not.toHaveBeenCalled();
  expect(root.dataset.step).toBe("arrange");
});

it("저장 단계에서 배치로 돌아가면 교체 요청의 저장 신호도 취소한다", async () => {
  const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
  const fetchFile = vi.fn<typeof fetch>(async input =>
    new Response(Uint8Array.from(readFileSync(join(publicDir, new URL(String(input), "https://toonstudio.test").pathname)))));
  vi.stubGlobal("fetch", fetchFile);
  const { pending, save, chooseCoffee, root } = openClassroom();
  let finish!: (placed: boolean) => void;
  save.mockImplementation(() => new Promise<boolean>(resolve => { finish = resolve; }));
  chooseCoffee();
  await waitFor(() => expect(save).toHaveBeenCalledOnce(), { timeout: 3_000 });
  expect(save.mock.calls[0][6]).toHaveProperty("templateScene");
  const signal = save.mock.calls[0][2];
  expect(signal).toBe(fetchFile.mock.calls[0][1]?.signal);
  expect(signal?.aborted).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "2. 배치·포즈" }));
  expect(signal?.aborted).toBe(true);
  await act(async () => {
    finish(false);
    await pending[0];
  });
  expect(root.dataset.step).toBe("arrange");
  expect(root.dataset.assistantBusy).toBeUndefined();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("검증에서 거절되거나 다른 세션으로 넘어간 요청은 현재 다운로드를 취소하지 않는다", async () => {
  const download = { current: { controller: new AbortController() } };
  const rejected = trackAssistantStageImport(download, async () => false);
  rejected.cancel();
  expect(download.current.controller.signal.aborted).toBe(false);
  const started = trackAssistantStageImport(download, async () => {
    download.current = { controller: new AbortController() };
    return true;
  });
  download.current = { controller: new AbortController() };
  started.cancel();
  expect(download.current.controller.signal.aborted).toBe(false);
  await Promise.all([rejected.pending, started.pending]);
});
