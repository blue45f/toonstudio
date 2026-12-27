// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { createHost } from "./studio-bg3d-assistant-test-host";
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
