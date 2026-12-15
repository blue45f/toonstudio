// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { StudioShared3dCharacterRuntimeStatus } from "../workspace/shared-3d-scene-bridge";
import { StudioStageCastArrival } from "./StudioStageCastArrival";
import { placeStageGuests } from "./studio-stage-guest-placement";

vi.mock("./studio-stage-guest-placement", () => ({ placeStageGuests: vi.fn() }));

const cast = {
  lead: { position: [0, 0, 0], rotationY: 0 },
  guests: [{ modelId: "partner", position: [1, 0, 0], rotationY: 0, poseId: "relaxed-stand" }],
} as const;
const host = {
  sharedCharacters: [{ elementId: "lead", stageTransform: cast.lead, label: "주연", runtimeKey: "lead", placementHash: "sha256:test" }],
  sharedCharacterStatuses: { lead: "ready" },
} as const;

const dialogPrototype = HTMLDialogElement.prototype;
const modalMethod = Object.getOwnPropertyDescriptor(dialogPrototype, "showModal");
const closeMethod = Object.getOwnPropertyDescriptor(dialogPrototype, "close");
beforeEach(() => {
  Object.defineProperties(dialogPrototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
  vi.mocked(placeStageGuests).mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  if (modalMethod) Object.defineProperty(dialogPrototype, "showModal", modalMethod);
  else Reflect.deleteProperty(dialogPrototype, "showModal");
  if (closeMethod) Object.defineProperty(dialogPrototype, "close", closeMethod);
  else Reflect.deleteProperty(dialogPrototype, "close");
});

it("주연을 기다리고 복원과 업로드 중에는 중복 요청 없이 한 번만 배치한다", async () => {
  const work = Promise.withResolvers<boolean>();
  vi.mocked(placeStageGuests).mockReturnValue(work.promise);
  const ui = (lead: StudioShared3dCharacterRuntimeStatus, busy: boolean) =>
    <StrictMode><StudioStageCastArrival leadId="lead" cast={{ ...cast }}
      host={{ ...host, sharedCharacterStatuses: { lead }, isUploadingModel: busy }} /></StrictMode>;
  const view = render(ui("loading", false));
  expect(screen.getByRole("status")).toBeTruthy();
  view.rerender(ui("ready", true));
  await act(async () => {});
  expect(placeStageGuests).not.toHaveBeenCalled();
  view.rerender(ui("ready", false));
  await act(async () => {});
  view.rerender(ui("ready", true));
  view.rerender(ui("ready", false));
  expect(vi.mocked(placeStageGuests).mock.calls[0]?.[3].aborted).toBe(false);
  await act(async () => work.resolve(true));
  view.rerender(ui("ready", false));
  expect(placeStageGuests).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("상대역을 불러오지 못하면 재시도할 때만 새 작업을 시작한다", async () => {
  vi.mocked(placeStageGuests).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(true);
  render(<StudioStageCastArrival leadId="lead" cast={cast} host={host} />);
  expect(await screen.findByRole("alert")).toBeTruthy();
  const signal = vi.mocked(placeStageGuests).mock.calls[0]?.[3];
  fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
  await act(async () => {});
  expect(signal?.aborted).toBe(true);
  expect(placeStageGuests).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["주연만 편집", "Escape", "시간 초과", "장면 닫기"])("%s 시 대기 중인 작업과 늦은 응답을 폐기한다", async action => {
  vi.useFakeTimers();
  const work = Promise.withResolvers<boolean>();
  vi.mocked(placeStageGuests).mockReturnValue(work.promise);
  const view = render(<StudioStageCastArrival leadId="lead" cast={cast} host={host} />);
  await act(async () => {});
  if (action === "주연만 편집") fireEvent.click(screen.getByRole("button", { name: action }));
  if (action === "Escape") fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
  if (action === "시간 초과") act(() => { vi.advanceTimersByTime(45_000); });
  if (action === "장면 닫기") view.unmount();
  expect(vi.mocked(placeStageGuests).mock.calls[0]?.[3].aborted).toBe(true);
  await act(async () => work.resolve(true));
  if (action === "시간 초과") expect(screen.getByRole("alert")).toBeTruthy();
  else expect(screen.queryByRole("dialog")).toBeNull();
});

it("그래픽 전환을 막지 않고, WebGL2를 선택하면 새 제한 시간으로 원래 요청을 잇는다", async () => {
  vi.useFakeTimers();
  vi.mocked(placeStageGuests).mockResolvedValueOnce(true);
  const ui = (phase: string, status: string) => <StudioStageCastArrival leadId="lead" cast={cast}
    host={{ ...host, readinessState: { phase }, engineRuntime: { plan: { status } } }} />;
  const view = render(ui("error", "unavailable"));
  expect(screen.queryByRole("dialog")).toBeNull();
  act(() => { vi.advanceTimersByTime(60_000); });
  view.rerender(ui("initializing", "available"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(placeStageGuests).not.toHaveBeenCalled();
  view.rerender(ui("ready", "available"));
  expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
  await act(async () => {});
  expect(placeStageGuests).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(host), cast, "lead", expect.any(AbortSignal));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("잠긴 주연은 안내하고 실제 주연 로딩 오류는 주연만 다시 불러올 수 있게 한다", async () => {
  const retry = vi.fn();
  const view = render(<StudioStageCastArrival leadId="lead" host={host} onRetryLead={retry} />);
  expect(screen.getByRole("alert").textContent).toContain("함께 배치할 수 없어요");
  expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
  view.rerender(<StudioStageCastArrival leadId="lead" host={{ ...host, sharedCharacterStatuses: { lead: "unavailable" } }}
    cast={cast} onRetryLead={retry} />);
  fireEvent.click(screen.getByRole("button", { name: "주연 다시 불러오기" }));
  expect(retry).toHaveBeenCalledExactlyOnceWith("lead");
  expect(placeStageGuests).not.toHaveBeenCalled();
  vi.mocked(placeStageGuests).mockResolvedValueOnce(true);
  view.rerender(<StudioStageCastArrival leadId="lead" host={host} cast={cast} onRetryLead={retry} />);
  await act(async () => {});
  expect(placeStageGuests).toHaveBeenCalledTimes(1);
});
