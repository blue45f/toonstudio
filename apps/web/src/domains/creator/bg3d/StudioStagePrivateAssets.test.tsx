// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dSceneAssistantWorkspace } from "./StudioBg3dSceneAssistantWorkspace";
import { createHost } from "./studio-bg3d-assistant-test-host";
import type { StagePropSwapOffer } from "./studio-stage-prop-swap-offer";

vi.mock("./StudioBg3dEditorViewport", () => ({
  StudioBg3dEditorViewport: () => <div data-testid="mock-scene-viewport" />,
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function openShelf(blocked?: string) {
  const mug = { id: "mug", name: "흰 잔", thumbnail: null, canUse: true };
  const bowl = { id: "bowl", name: "파란 그릇", thumbnail: null, canUse: true };
  const replace = vi.fn<StagePropSwapOffer["replace"]>().mockResolvedValue(true);
  const host = createHost({
    modelLibrary: [mug, bowl], genericModelClassifications: new Map([[mug.id, "prop"], [bowl.id, "prop"]]),
    readPropSwap: () => ({
      name: "누나의 컵", blocked, accepts: asset => !blocked && asset.id !== mug.id, restricted: () => true, replace,
    }),
  });
  const view = render(<StudioBg3dSceneAssistantWorkspace h={host} onOpenProfessional={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /^놓을 것/ }));
  fireEvent.click(screen.getByRole("button", { name: /^소품$/u }));
  const grid = within(screen.getByTestId("scene-assistant-private-asset-grid"));
  return { grid, host, bowl, replace, view };
}

describe("개인 소품 타일 교체와 추가", () => {
  it("좁은 화면에서도 교체할 대상과 새 소품을 함께 읽고 권리 안내 옆에서 교체만 실행한다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 1023px)", addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const { grid, host, bowl, replace } = openShelf();
    const button = grid.getByRole("button", { name: /누나의 컵.*교체.*파란 그릇/u });
    expect(button.textContent).toContain("누나의 컵");
    expect(button.classList.contains("min-h-11")).toBe(true);
    expect(button.classList.contains("min-w-11")).toBe(true);
    expect(grid.getByText(/상업 이용 권한/u)).toBeTruthy();
    expect(grid.queryByRole("button", { name: /교체.*흰 잔/u })).toBeNull();
    button.focus();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(replace).toHaveBeenCalledWith(bowl, expect.any(AbortSignal));
    expect(host.addCustomModelToScene).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange"));
  });

  it("손에서 분리해야 하는 소품의 안내와 기존 추가 동작을 유지한다", async () => {
    const { grid, host, bowl, replace } = openShelf("손에서 분리하세요.");
    expect(screen.getByText("손에서 분리하세요.")).toBeTruthy();
    expect(grid.queryByRole("button", { name: /교체/u })).toBeNull();
    fireEvent.click(grid.getByRole("button", { name: /^파란 그릇/u }));
    expect(host.addCustomModelToScene).toHaveBeenCalledWith(bowl.id);
    expect(replace).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("studio-bg3d-scene-assistant").dataset.step).toBe("arrange"));
  });

  it("겹친 클릭을 막고 창을 닫으면 준비 중인 교체를 취소한다", async () => {
    const { grid, replace, view } = openShelf();
    replace.mockImplementationOnce((_, signal) => new Promise(resolve => {
      signal.addEventListener("abort", () => resolve(false), { once: true });
    }));
    const button = grid.getByRole("button", { name: /누나의 컵.*교체.*파란 그릇/u });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(replace).toHaveBeenCalledTimes(1);
    const signal = replace.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    view.unmount();
    expect(signal.aborted).toBe(true);
    await expect(replace.mock.results[0].value).resolves.toBe(false);
  });
});
