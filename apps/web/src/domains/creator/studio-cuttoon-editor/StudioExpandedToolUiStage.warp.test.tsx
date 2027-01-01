// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PageState } from "../project/page-state";
import type { ImageEl } from "../studio-element-model";
import { StudioExpandedToolUiStage } from "./StudioExpandedToolUiStage";
import { getEcosystemLazyEntry, isDeferredEcosystemModule, loadEcosystemModule } from "./studio-ecosystem-lazy-registry";
import { renderWarpEdits } from "../transform/studio-layer-warp-browser";
import { StudioLiveCanvasBridgeContext, type StudioLiveCanvasBridgeValue } from "./studio-live-canvas-bridge-context";

vi.mock("../transform/studio-layer-warp-browser", () => ({
  readWarpPreview: vi.fn(async () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) })),
  paintWarpPreview: vi.fn(),
  renderWarpEdits: vi.fn(async (layers: readonly ImageEl[]) => layers.map((original) => ({
    original, nextSrc: "data:image/png;base64,AQ==", natural: { width: 2, height: 2 },
    padding: { left: 0, top: 0, right: 0, bottom: 0 },
  }))),
}));

const art: ImageEl = {
  id: "ink", name: "선화", type: "image", x: 10, y: 12, width: 110, height: 180, rotation: 0,
  src: "data:image/png;base64,AA==",
};
const page: PageState = { id: "cut", elements: [art], canvasH: 800, bg: "#fff", bgGrad: null };

async function openWarp(bridge: StudioLiveCanvasBridgeValue | null) {
  const loaderId = "mesh-warp-overlay";
  const entry = getEcosystemLazyEntry(loaderId);
  const loadedModule = await loadEcosystemModule(loaderId);
  if (!entry || isDeferredEcosystemModule(loadedModule)) throw new Error("레이어 변형 도구가 없어요.");
  const onActivity = vi.fn();
  const view = render(
    <StudioLiveCanvasBridgeContext.Provider value={bridge}>
      <StudioExpandedToolUiStage loaderId={loaderId} loadedModule={loadedModule}
        primaryExportName={entry.primaryExportName} onBack={vi.fn()} onActivity={onActivity} />
    </StudioLiveCanvasBridgeContext.Provider>,
  );
  return { ...view, onActivity };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("전체 도구에서 여는 레이어 변형", () => {
  it("원고가 없을 때 임의의 두 레이어를 만들거나 적용을 제안하지 않는다", async () => {
    const { onActivity } = await openWarp(null);
    expect(screen.queryByRole("button", { name: "변형 적용" })).toBeNull();
    expect(screen.getByText(/원고를 열어/)).toBeTruthy();
    expect(screen.queryByText(/확정 .*회|레이어 2개/)).toBeNull();
    expect(onActivity).not.toHaveBeenCalled();
  });

  it("잠긴 그림만 있으면 다른 원고를 대신 쓰지 않는다", async () => {
    const commitPages = vi.fn(() => true);
    await openWarp({
      projectId: "test", documentTitleKo: "원고", currentPageId: page.id, commitPages,
      pages: [{ ...page, id: "other" }, { ...page, elements: [{ ...art, locked: true }] }],
    });
    expect(screen.queryByRole("button", { name: "변형 적용" })).toBeNull();
    expect(screen.getByText(/잠금/)).toBeTruthy();
    expect(commitPages).not.toHaveBeenCalled();
  });

  it("물결의 선택 표시와 제어점이 함께 바뀌고 수동 조절·초기화는 원고를 쓰지 않는다", async () => {
    const commitPages = vi.fn(() => true);
    const { container } = await openWarp({
      projectId: "test", documentTitleKo: "원고", currentPageId: page.id, commitPages, pages: [page],
    });
    const wave = await screen.findByRole("button", { name: "깃발 물결" });
    const apply = screen.getByRole<HTMLButtonElement>("button", { name: "변형 적용" });
    fireEvent.click(wave);
    expect(container.querySelectorAll('[data-mesh-handle][data-moved="true"]').length).toBeGreaterThan(0);
    expect(wave.getAttribute("aria-pressed")).toBe("true");
    expect(apply.disabled).toBe(false);
    fireEvent.keyDown(screen.getByRole("button", { name: /메쉬 제어점 2행 2열/ }), { key: "ArrowDown" });
    expect(wave.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "초기화" }));
    expect(apply.disabled).toBe(true);
    expect(container.querySelectorAll("[data-mesh-handle]")).toHaveLength(9);
    expect(commitPages).not.toHaveBeenCalled();
  });

  it("실제 두 레이어를 골라 원본 비교는 쓰지 않고 적용은 한 번만 커밋한다", async () => {
    const second = { ...art, id: "color", name: "밑색" };
    const current = { ...page, elements: [art, second] };
    const commitPages = vi.fn(() => true);
    const canvas = {
      projectId: "test", documentTitleKo: "원고", currentPageId: current.id, commitPages,
      pages: [current], readPages: () => [current],
      warp: { selectedIds: [art.id], readOnly: false, scope: "current" },
    };
    await openWarp(canvas);
    const chooser = document.querySelector("[data-studio-layer-warp] summary");
    if (!chooser) throw new Error("그림 선택을 열 수 없어요.");
    fireEvent.click(chooser);
    fireEvent.click(screen.getByRole("checkbox", { name: "밑색" }));
    expect(screen.getByText("레이어 2개 선택")).toBeTruthy();
    const preset = await screen.findByRole("button", { name: "아치" });
    fireEvent.click(preset);
    const apply = screen.getByRole("button", { name: "변형 적용" });
    await waitFor(() => expect((apply as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "원본 보기" }));
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    expect(commitPages).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "변형 보기" }));
    fireEvent.click(apply);
    await waitFor(() => expect(commitPages).toHaveBeenCalledTimes(1));
    expect(renderWarpEdits).toHaveBeenCalledWith([art, second], expect.anything(), expect.any(AbortSignal));
    expect(commitPages).toHaveBeenCalledWith([{ ...current, elements: [art, second].map((el) => ({
      ...el, src: "data:image/png;base64,AQ==",
    })) }]);
  });
});
