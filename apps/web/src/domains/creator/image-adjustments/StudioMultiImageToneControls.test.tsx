// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorMultiSelectionSection } from "../StudioInspectorMultiSelectionSection";
import { createStudioLiveAdjustment } from "../live/live-adjustment";

import type { ImageFilterFields } from "../render/studio-konva-filter-fields";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("../StudioInspectorBatchRenameSection", () => ({ StudioInspectorBatchRenameSection: () => null }));
vi.mock("../StudioInspectorOrderAlignSection", () => ({ StudioInspectorSelectionActions: () => null }));
vi.mock("../StudioInspectorUtilityPanels", () => ({ StudioInspectorMutationLockNotice: () => null }));

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

const image = (id: string, extra: Partial<ImageEl> & ImageFilterFields & { groupId?: string } = {}): El => ({
  id, type: "image", src: "data:image/png;base64,AA==", x: 0, y: 0, width: 40, height: 40, rotation: 0, ...extra,
});

function modelFor(elements: El[], overrides: Partial<StudioInspectorAsideModel> = {}) {
  return {
    announceDrawingShortcut: vi.fn(), commit: vi.fn(() => true), commitCoalesced: vi.fn(), elements, filterClipboard: null,
    finishPatchElCoalescing: vi.fn(), groups: [], inspectorInteractionPolicy: { selection: { disabled: false, reason: "" } },
    inspectorTransientOwners: [], marqueeIds: elements.map(({ id }) => id), recentColors: [], ...overrides,
  } as unknown as StudioInspectorAsideModel;
}

const slider = (name: string) => screen.findByRole<HTMLInputElement>("slider", { name });

describe("고른 그림 여러 장의 보정", () => {
  it("밝기·대비·채도·색조를 고른 그림에만 함께 적고, 끄는 동안을 되돌리기 한 번으로 묶는다", async () => {
    const elements = [image("hair"), image("cloth", { contrast: 10 }), image("untouched")];
    const model = modelFor(elements, { marqueeIds: ["cloth", "hair"] });
    render(<StudioInspectorMultiSelectionSection model={model} />);
    for (const [name, value, patch] of [
      ["밝기", "-0.25", { brightness: -0.25 }], ["대비", "30", { contrast: 30 }],
      ["채도", "-0.5", { saturation: -0.5 }], ["색조", "20", { hue: 20 }],
    ] as const) {
      fireEvent.change(await slider(name), { target: { value } });
      const [next, key] = vi.mocked(model.commitCoalesced!).mock.lastCall!;
      expect(next.map((element, index) => element === elements[index])).toEqual([false, false, true]);
      expect(next.slice(0, 2)).toMatchObject([patch, patch]);
      expect(key).toContain("cloth,hair");
      expect(key).toContain(Object.keys(patch)[0]);
      fireEvent.pointerUp(await slider(name));
    }
    expect(model.finishPatchElCoalescing).toHaveBeenCalledTimes(4);
    expect(model.commit).not.toHaveBeenCalled();
  });

  it("값이 서로 다르면 섞여 있다고 알린다", async () => {
    render(<StudioInspectorMultiSelectionSection model={modelFor([image("a", { hue: 40, saturation: -0.5 }), image("b", { saturation: -0.5 })])} />);
    expect((await slider("색조")).getAttribute("aria-valuetext")).toBe("서로 다른 값");
    expect((await slider("채도")).getAttribute("aria-valuetext")).toBe("-50");
    expect((await slider("밝기")).getAttribute("aria-valuetext")).toBe("0");
    expect(screen.getByText("섞임")).toBeTruthy();
  });

  it("복사한 필터를 고른 그림 모두에 되돌리기 한 번으로 붙이고, 잠긴 그림은 몇 장인지 알린다", async () => {
    const elements = [
      image("a", { sepia: true, blur: 4 }), image("locked", { locked: true }), image("in-locked-folder", { groupId: "folder" }), image("b"),
    ];
    const clipboard: Partial<ImageFilterFields> = {
      contrast: 12, smartFilters: { version: 1, entries: [{ id: "warm", engine: "brightness-contrast", enabled: true, params: {} }] },
    };
    const model = modelFor(elements, { filterClipboard: clipboard, groups: [{ id: "folder", name: "폴더", locked: true }] });
    render(<StudioInspectorMultiSelectionSection model={model} />);
    expect(await screen.findByText("잠긴 그림 2장은 바뀌지 않아요. 잠금을 풀면 함께 바꿀 수 있어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "복사한 필터 붙이기" }));
    expect(model.commit).toHaveBeenCalledTimes(1);
    const [next] = vi.mocked(model.commit).mock.lastCall!;
    expect(next[0]).toMatchObject({ ...clipboard, sepia: undefined, blur: undefined });
    expect(next[1]).toBe(elements[1]);
    expect(next[2]).toBe(elements[2]);
    expect(next[3]).toMatchObject(clipboard);
    expect(model.announceDrawingShortcut).toHaveBeenCalledWith("그림 2장에 필터를 붙였어요. 잠긴 그림 2장은 건너뛰었어요.");
  });

  it("고른 그림에 이미 같은 필터가 있으면 되돌리기 칸을 만들지 않고 알린다", async () => {
    const model = modelFor([image("a", { contrast: 12 }), image("b", { contrast: 12 })], { filterClipboard: { contrast: 12 } });
    render(<StudioInspectorMultiSelectionSection model={model} />);
    fireEvent.click(await screen.findByRole("button", { name: "복사한 필터 붙이기" }));
    expect(model.commit).not.toHaveBeenCalled();
    expect(model.announceDrawingShortcut).toHaveBeenCalledWith("고른 그림에 이미 같은 필터가 있어요.");
  });

  it("복사한 필터가 없으면 어디서 복사하는지 알려 주고, 저장이 막히면 붙였다고 말하지 않는다", async () => {
    const elements = [image("a"), image("b")];
    const { rerender } = render(<StudioInspectorMultiSelectionSection model={modelFor(elements)} />);
    const paste = await screen.findByRole<HTMLButtonElement>("button", { name: "복사한 필터 붙이기" });
    expect(paste.disabled).toBe(true);
    expect(screen.getByText("그림 하나만 골라 «필터 복사»를 누르면, 여기서 고른 그림에 한 번에 붙일 수 있어요.")).toBeTruthy();
    const blocked = modelFor(elements, { filterClipboard: { contrast: 12 }, commit: vi.fn(() => false) });
    rerender(<StudioInspectorMultiSelectionSection model={blocked} />);
    fireEvent.click(screen.getByRole("button", { name: "복사한 필터 붙이기" }));
    expect(blocked.commit).toHaveBeenCalledTimes(1);
    expect(blocked.announceDrawingShortcut).not.toHaveBeenCalled();
  });

  it("보정 레이어와 그림이 아닌 요소는 대상으로 세지 않는다", async () => {
    const adjustment = createStudioLiveAdjustment("adjustment", 40, 40);
    const elements: El[] = [image("a"), adjustment, { id: "note", type: "sticker", text: "!", x: 0, y: 0, fontSize: 20, rotation: 0 }];
    const model = modelFor(elements);
    const { rerender } = render(<StudioInspectorMultiSelectionSection model={model} />);
    fireEvent.change(await slider("대비"), { target: { value: "5" } });
    const [next] = vi.mocked(model.commitCoalesced!).mock.lastCall!;
    expect(next[0]).toMatchObject({ contrast: 5 });
    expect(next[1]).toBe(adjustment);
    expect(next[2]).toBe(elements[2]);
    rerender(<StudioInspectorMultiSelectionSection model={modelFor(elements.slice(1))} />);
    expect(screen.queryByRole("slider", { name: "대비" })).toBeNull();
  });

  it("영어 화면에는 한글을 보이지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    render(<StudioInspectorMultiSelectionSection model={modelFor([image("a", { hue: 10 }), image("b"), image("c", { locked: true })])} />);
    const section = await screen.findByTestId("studio-multi-selection-image-tone");
    expect(section.outerHTML).not.toMatch(/[가-힣]/u);
  });
});
