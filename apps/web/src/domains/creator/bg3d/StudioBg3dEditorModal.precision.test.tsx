// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { StudioBg3dEditorModal } from "./StudioBg3dEditorModal";
import { host } from "./studio-bg3d-editor-modal.test-fixture";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <canvas data-testid="scene" />,
}));
vi.mock("./StudioBg3dSceneAssistantWorkspace", () => ({
  StudioBg3dSceneAssistantWorkspace: ({ viewport, onOpenProfessional }: {
    viewport: ReactNode;
    onOpenProfessional: (tab: "view" | "models") => void;
  }) => (
    <div data-testid="assistant">
      {viewport}
      <input aria-label="소품 찾기" />
      <button type="button" onClick={() => onOpenProfessional("models")}>인물 상세</button>
      <button type="button" onClick={() => onOpenProfessional("view")}>구도 상세</button>
    </div>
  ),
}));

const tools = {
  StudioBg3dProfessionalWorkspace: ({ viewport, inspector }: { viewport: ReactNode; inspector: ReactNode }) =>
    <div data-testid="professional">{viewport}{inspector}</div>,
  StudioUnifiedStageInspector: ({ activeStage, initialFullTabsOpen }: {
    activeStage: string;
    initialFullTabsOpen: boolean;
  }) => <div data-testid="inspector" data-stage={activeStage} data-full={initialFullTabsOpen} />,
  StudioBg3dSceneOutliner: () => null,
  StudioBg3dEditorSidebar: () => null,
  executeShelfEntryOnHost: vi.fn(),
  supportsStageTemplatePose: vi.fn(),
  applyStageTemplatePose: vi.fn(),
};
const url = window.location.href;
afterEach(() => {
  cleanup();
  vi.doUnmock("./studio-bg3d-precision-tools");
  window.history.replaceState(null, "", url);
});

function delayTools() {
  const pending = Promise.withResolvers<typeof tools>();
  const load = vi.fn(() => pending.promise);
  vi.doMock("./studio-bg3d-precision-tools", load);
  return {
    load,
    finish: () => act(async () => {
      pending.resolve(tools);
      await vi.dynamicImportSettled();
    }),
  };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const clickPrecision = () => fireEvent.click(button(/정밀 편집/));

it("기본 편집과 구도 안내 링크에서는 정밀 모듈을 요청하지 않는다", async () => {
  window.history.replaceState(null, "", "/studio/bg3d?stage=layout");
  const load = vi.fn(() => tools);
  vi.doMock("./studio-bg3d-precision-tools", load);
  const h = host();
  const view = render(<StudioBg3dEditorModal h={h} />);
  view.rerender(<StudioBg3dEditorModal h={{ ...h, activeCutIndex: 2 }} />);
  await act(() => vi.dynamicImportSettled());
  expect(screen.getByTestId("assistant").contains(screen.getByTestId("scene"))).toBe(true);
  expect(load).not.toHaveBeenCalled();
});

it("연속으로 연 도구의 마지막 상세 탭만 반영하고 캔버스는 한 번만 만든다", async () => {
  const pending = delayTools();
  render(<StudioBg3dEditorModal h={host()} />);
  const canvas = screen.getByTestId("scene");
  clickPrecision();
  clickPrecision();
  fireEvent.click(button("인물 상세"));
  fireEvent.click(button("구도 상세"));
  await waitFor(() => expect(pending.load).toHaveBeenCalledOnce());
  expect(screen.getByTestId("assistant").contains(canvas)).toBe(true);
  expect(button("열기 취소").className).toContain("min-h-11");
  await pending.finish();
  expect(screen.getByTestId("inspector").dataset).toMatchObject({ stage: "shot", full: "true" });
  expect(screen.getByTestId("professional").contains(canvas)).toBe(true);
  fireEvent.click(button(/간편/));
  clickPrecision();
  expect(screen.getByTestId("inspector").dataset).toMatchObject({ stage: "shot", full: "false" });
  expect(screen.getByTestId("scene")).toBe(canvas);
  expect(pending.load).toHaveBeenCalledOnce();
});

it.each(["열기 취소", "다른 컷", "다른 원고", "닫고 다시 열기"])("%s 뒤에 도착한 모듈은 화면을 바꾸지 않는다", async action => {
  const pending = delayTools();
  const h = host({ cutDocumentKey: "page-a", activeCutIndex: 0 });
  const view = render(<StudioBg3dEditorModal h={h} />);
  fireEvent.click(button("인물 상세"));
  await waitFor(() => expect(pending.load).toHaveBeenCalledOnce());
  if (action === "열기 취소") fireEvent.click(button(action));
  if (action === "다른 컷") view.rerender(<StudioBg3dEditorModal h={{ ...h, activeCutIndex: 1 }} />);
  if (action === "다른 원고") view.rerender(<StudioBg3dEditorModal h={{ ...h, cutDocumentKey: "page-b" }} />);
  if (action === "닫고 다시 열기") {
    view.rerender(<StudioBg3dEditorModal h={{ ...h, open: false }} />);
    view.rerender(<StudioBg3dEditorModal h={h} />);
  }
  await pending.finish();
  expect(screen.queryByTestId("professional")).toBeNull();
  expect(screen.getByTestId("assistant").contains(screen.getByTestId("scene"))).toBe(true);
  expect(screen.queryByRole("button", { name: "열기 취소" })).toBeNull();
  expect(h.requestUserClose).not.toHaveBeenCalled();
});

it("실패해도 입력과 캔버스를 보존하고 재시도할 때 원래 요청한 인물 상세 탭을 연다", async () => {
  vi.doMock("./studio-bg3d-precision-tools", () => { throw new Error("offline"); });
  render(<StudioBg3dEditorModal h={host()} />);
  const canvas = screen.getByTestId("scene");
  const input = screen.getByRole<HTMLInputElement>("textbox", { name: "소품 찾기" });
  fireEvent.change(input, { target: { value: "사무실" } });
  fireEvent.click(button("인물 상세"));
  expect((await screen.findByRole("alert")).textContent).toContain("정밀 도구를 불러오지 못했어요");
  expect(screen.getByRole("textbox", { name: "소품 찾기" })).toBe(input);
  expect(input.value).toBe("사무실");
  const pending = delayTools();
  fireEvent.click(button("다시 시도"));
  await waitFor(() => expect(pending.load).toHaveBeenCalledOnce());
  expect(screen.getByTestId("assistant").contains(canvas)).toBe(true);
  await pending.finish();
  expect(screen.getByTestId("inspector").dataset).toMatchObject({ stage: "pose", full: "true" });
  expect(screen.getByTestId("scene")).toBe(canvas);
});

it("정밀 링크는 도우미를 거치지 않고 같은 캔버스에 선화 도구를 연다", async () => {
  window.history.replaceState(null, "", "/studio/bg3d?stage=live-ink");
  const pending = delayTools();
  render(<StudioBg3dEditorModal h={host()} />);
  const canvas = screen.getByTestId("scene");
  await waitFor(() => expect(pending.load).toHaveBeenCalledOnce());
  expect(screen.queryByTestId("assistant")).toBeNull();
  expect(canvas.isConnected).toBe(true);
  await pending.finish();
  expect(screen.getByTestId("inspector").dataset.stage).toBe("ink");
  expect(screen.getByTestId("professional").contains(canvas)).toBe(true);
});

it("정밀 링크 복구 중에도 도우미에서 입력한 검색어와 같은 캔버스를 유지한다", async () => {
  vi.doMock("./studio-bg3d-precision-tools", () => { throw new Error("offline"); });
  render(<StudioBg3dEditorModal h={host({ initialUnifiedStage: "shot" })} />);
  const canvas = screen.getByTestId("scene");
  const input = await screen.findByRole<HTMLInputElement>("textbox", { name: "소품 찾기" });
  fireEvent.change(input, { target: { value: "찻잔" } });
  const pending = delayTools();
  fireEvent.click(button("다시 시도"));
  await waitFor(() => expect(pending.load).toHaveBeenCalledOnce());
  expect(screen.getByDisplayValue("찻잔")).toBe(input);
  expect(screen.getByTestId("assistant").contains(canvas)).toBe(true);
  await pending.finish();
  expect(screen.getByTestId("inspector").dataset.stage).toBe("shot");
  expect(screen.getByTestId("scene")).toBe(canvas);
});

it("대기 도중 시작한 촬영이 끝나야 정밀 화면으로 넘어간다", async () => {
  const pending = delayTools();
  const h = host();
  const view = render(<StudioBg3dEditorModal h={h} />);
  clickPrecision();
  await waitFor(() => expect(pending.load).toHaveBeenCalledOnce());
  view.rerender(<StudioBg3dEditorModal h={{ ...h, isCapturing: true }} />);
  await pending.finish();
  expect(screen.queryByTestId("professional")).toBeNull();
  view.rerender(<StudioBg3dEditorModal h={h} />);
  expect(screen.getByTestId("professional")).toBeDefined();
});
