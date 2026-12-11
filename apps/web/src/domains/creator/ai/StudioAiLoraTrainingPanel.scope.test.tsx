// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioAiLoraTrainingPanel } from "./StudioAiLoraTrainingPanel";

const state = vi.hoisted(() => ({
  scope: "account-a",
  manager: { start: vi.fn<() => Promise<boolean>>(), stopWaiting: vi.fn() },
}));
vi.mock("./use-studio-lora-jobs", () => ({
  useStudioLoraJobs: () => ({ scope: state.scope, manager: state.manager, configured: true, jobs: [], busy: false, error: null }),
}));
vi.mock("./studio-lora-job-scope", () => ({ currentStudioLoraAccountScope: () => state.scope }));
const png = (seed: number) => `data:image/png;base64,${btoa(String.fromCharCode(137, 80, 78, 71, seed, 2, 3, 4))}`;
afterEach(cleanup);

describe("LoRA 패널의 계정 전환 후 지연 접수", () => {
  it("A→B→A 새 관리자에 늦은 이전 접수가 도착해도 현재 이미지와 안내를 지우지 않는다", async () => {
    let finish = (_accepted: boolean) => {};
    const pending = new Promise<boolean>((resolve) => { finish = resolve; });
    state.scope = "account-a"; state.manager = { start: vi.fn(() => pending), stopWaiting: vi.fn() };
    const renderPanel = (seed: number) => <MemoryRouter><StudioAiLoraTrainingPanel selectedImageSrc={png(seed)} onInsertImage={vi.fn()} /></MemoryRouter>;
    const view = render(renderPanel(1));
    fireEvent.change(screen.getByLabelText(/캐릭터\(또는 화풍\) 이름/), { target: { value: "인물" } });
    for (const seed of [1, 2, 3, 4]) {
      view.rerender(renderPanel(seed));
      fireEvent.click(screen.getByRole("button", { name: /선택한 이미지 담기/ }));
    }
    fireEvent.click(screen.getByRole("button", { name: /학습 시작/ }));
    expect(state.manager.start).toHaveBeenCalledTimes(1);
    state.scope = "account-b"; state.manager = { start: vi.fn(async () => false), stopWaiting: vi.fn() };
    view.rerender(renderPanel(5));
    state.scope = "account-a"; state.manager = { start: vi.fn(async () => false), stopWaiting: vi.fn() };
    view.rerender(renderPanel(5));
    // 범위 변경 때 이전 네 장은 비운다. 돌아온 관리자에 새로 담은 다섯 장을 늦은 접수로 지우면 안 된다.
    expect(screen.queryByAltText("학습 이미지 1")).toBeNull();
    for (const seed of [5, 6, 7, 8, 9]) {
      view.rerender(renderPanel(seed));
      fireEvent.click(screen.getByRole("button", { name: /선택한 이미지 담기/ }));
    }
    expect(screen.getByText(/학습 이미지 5장/)).toBeTruthy();
    await act(async () => { finish(true); await pending; });
    expect(screen.getByText(/학습 이미지 5장/)).toBeTruthy();
    expect(screen.queryByText(/학습을 접수했어요/)).toBeNull();
  });
});
