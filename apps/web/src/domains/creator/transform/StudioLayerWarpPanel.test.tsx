// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import type { ImageEl } from "../studio-element-model";
import { StudioLayerWarpPanel } from "./StudioLayerWarpPanel";

vi.mock("./studio-layer-warp-browser", () => ({
  readWarpPreview: vi.fn(async () => ({ width: 2, height: 2, data: new Uint8ClampedArray(16) })),
  paintWarpPreview: vi.fn(),
}));

const ink: ImageEl = {
  id: "ink", type: "image", x: 10, y: 12, width: 110, height: 180, rotation: 0,
  src: "data:image/png;base64,AA==",
};
const tone = { ...ink, id: "tone", src: "data:image/png;base64,AQ==" };

function showPanel(elements: ImageEl[], selectedIds: string[] = [], viewport?: HTMLElement) {
  const commitPages = vi.fn(() => true);
  const view = render(<StudioLayerWarpPanel onActivity={vi.fn()} onCancel={vi.fn()} canvas={{
    projectId: "test", documentTitleKo: "원고", currentPageId: "cut", commitPages,
    pages: [{ id: "cut", elements, canvasH: 800, bg: "#fff", bgGrad: null }],
    warp: { selectedIds, readOnly: false, scope: "test" },
  }} />, viewport ? { container: viewport } : undefined);
  return { ...view, commitPages };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: "ko" });
});

describe("변형할 그림 선택", () => {
  it("이름 없는 레이어도 실제 그림으로 구별하고 접었을 때 선택한 그림을 표시한다", async () => {
    const { container, commitPages } = showPanel([ink, tone], [tone.id]);
    const summary = container.querySelector("summary");
    if (!summary) throw new Error("레이어 목록을 찾지 못했어요.");
    expect(summary.querySelector("img")?.getAttribute("src")).toBe(tone.src);
    expect(container.querySelectorAll("label img")).toHaveLength(0);
    fireEvent.click(summary);
    const list = screen.getByRole("group", { name: "그림 레이어" });
    await waitFor(() => expect(list.querySelectorAll("img")).toHaveLength(2));
    const first = within(list).getByRole("checkbox", { name: "그림 1" });
    const thumbnail = first.closest("label")?.querySelector("img");
    if (!thumbnail) throw new Error("첫 그림의 미리보기가 없어요.");
    expect(thumbnail.getAttribute("src")).toBe(ink.src);
    expect(thumbnail.alt).toBe("");
    fireEvent.click(thumbnail);
    expect(screen.getByText("레이어 2개 선택")).toBeTruthy();
    fireEvent.click(summary);
    await waitFor(() => expect(list.querySelectorAll("img")).toHaveLength(0));
    expect(Array.from(summary.querySelectorAll("img"), (img) => img.src)).toEqual([ink.src, tone.src]);
    await screen.findByRole("button", { name: "격자" });
    expect(commitPages).not.toHaveBeenCalled();
  });

  it("외부 주소를 목록에서 내려받지 않고 이미지 오류 뒤에도 이름으로 고를 수 있다", async () => {
    const external = { ...tone, name: "배경", src: "https://example.org/art.png" };
    const { container, commitPages } = showPanel([ink, external]);
    const list = screen.getByRole("group", { name: "그림 레이어" });
    const image = list.querySelector("img");
    if (!image) throw new Error("레이어 미리보기가 없어요.");
    expect(image.src).toBe(ink.src);
    fireEvent.error(image);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(within(list).getByRole("checkbox", { name: "배경" })).toBeTruthy();
    fireEvent.click(within(list).getByRole("checkbox", { name: "그림 1" }));
    await screen.findByRole("button", { name: "격자" });
    expect(commitPages).not.toHaveBeenCalled();
  });

  it("전체 선택은 편집 가능한 레이어에만 적용하고 해제해도 원고를 바꾸지 않는다", async () => {
    const { commitPages } = showPanel([ink, tone, { ...ink, id: "locked", locked: true }]);
    fireEvent.click(screen.getByRole("button", { name: "모두 선택" }));
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    await screen.findByRole("button", { name: "격자" });
    fireEvent.click(screen.getByRole("button", { name: "선택 해제" }));
    expect(screen.getAllByRole("checkbox", { checked: false })).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "변형 적용" })).toBeNull();
    expect(commitPages).not.toHaveBeenCalled();
  });

  it("세로 원고의 격자를 남은 높이에 맞추고 목록을 접으면 다시 넓힌다", async () => {
    let resize: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(measure: () => void) { resize = measure; }
      observe = vi.fn();
      disconnect = vi.fn();
    });
    const container = document.body.appendChild(document.createElement("div"));
    container.style.overflowY = "auto";
    const { commitPages } = showPanel([ink, tone], [ink.id, tone.id], container);
    const panel = container.querySelector("[data-studio-layer-warp]");
    const preview = await screen.findByRole("img", { name: "선택한 그림 미리보기" });
    const frame = preview.parentElement;
    if (!frame || !panel || !resize) throw new Error("미리보기 크기를 확인할 수 없어요.");
    const measure = resize;
    const editor = frame.closest("[aria-busy]");
    if (!editor) throw new Error("그림 변형 도구가 없어요.");
    container.style.padding = "12px";
    Object.defineProperty(container, "clientHeight", { value: 747 });
    Object.defineProperty(editor, "clientWidth", { value: 351 });
    Object.defineProperty(frame, "offsetHeight", { get: () => Math.round(parseFloat(frame.style.height)) });
    let controls = 493;
    Object.defineProperty(panel, "offsetHeight", { get: () => controls + frame.offsetHeight });
    act(measure);
    expect(frame.style.height).toBe("230px");
    controls -= 88;
    act(measure);
    expect(frame.style.height).toBe("284px");
    expect(commitPages).not.toHaveBeenCalled();
  });

  it("영어로도 네 모서리 조절과 원근 아치 효과의 이름이 겹치지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    const { container } = showPanel([ink]);
    await screen.findByRole("button", { name: "Mesh" });
    expect(screen.getAllByRole("button", { name: "Perspective" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Corner pin" }));
    expect(container.querySelectorAll("[data-corner-handle]")).toHaveLength(4);
  });

  it("격자와 원근은 모양이 다르고 선택 상태가 실제 제어점과 일치한다", async () => {
    const { container, commitPages } = showPanel([ink]);
    const mesh = await screen.findByRole("button", { name: "격자", pressed: true });
    const perspective = screen.getByRole("button", { name: "원근", pressed: false });
    const symbol = (target: HTMLElement) => target.querySelector("[data-icon-art]")?.getAttribute("data-icon-art")
      ?? target.querySelector("svg[aria-hidden=true] path")?.getAttribute("d");
    expect(symbol(mesh)).toBeTruthy();
    expect(symbol(perspective)).toBeTruthy();
    expect(symbol(mesh)).not.toBe(symbol(perspective));
    fireEvent.click(perspective);
    expect(perspective.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll("[data-corner-handle]")).toHaveLength(4);
    expect(commitPages).not.toHaveBeenCalled();
  });
});
