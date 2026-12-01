// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioUiPreferencesRepository } from "../studio-ui-preferences-sqlite";

import { StudioFilterDialog } from "./StudioFilterDialog";

import type { StudioFilterDraft } from "./studio-filter-menu";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  document.body.replaceChildren();
});

// 캔버스 뷰포트 사각형 300,200 ~ 1200,700(너비 900) — jsdom 에는 레이아웃이 없어 직접 둔다.
const CANVAS_RECT = { bottom: 700, height: 500, left: 300, right: 1200, top: 200, width: 900, x: 300, y: 200 } as const;

function renderWithCanvas(initialDraft: StudioFilterDraft) {
  const root = document.createElement("div");
  const viewport = document.createElement("div");
  viewport.setAttribute("data-studio-canvas-viewport", "");
  const rect = { ...CANVAS_RECT, toJSON: () => ({}) } as DOMRect;
  viewport.getBoundingClientRect = () => rect;
  root.append(viewport);
  document.body.append(root);
  const values = new Map<string, string>();
  const repository = createStudioUiPreferencesRepository({
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => { values.set(key, value); },
    delete: async (key) => { values.delete(key); },
  });
  const onClose = vi.fn();
  const onApply = vi.fn();
  render(
    <StudioFilterDialog
      activeKey={`filter:${initialDraft.kind}`}
      kind={initialDraft.kind}
      image={{}}
      initialDraft={initialDraft}
      rootRef={{ current: root }}
      acquireUiPreferences={async () => repository}
      onPreview={vi.fn()}
      onApply={onApply}
      onClose={onClose}
    />,
  );
  const scrim = document.querySelector<HTMLElement>("[data-studio-modal-backdrop='true']");
  if (!scrim) throw new Error("스크림이 없습니다");
  return { onApply, onClose, scrim };
}

const rangeValue = (label: string): string => (screen.getByLabelText(label) as HTMLInputElement).value;
const hint = (): HTMLElement | null => document.querySelector<HTMLElement>("[data-studio-filter-canvas-scrub-hint]");

function drag(scrim: HTMLElement, from: readonly [number, number], to: readonly [number, number]) {
  fireEvent.pointerDown(scrim, { pointerId: 7, button: 0, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(scrim, { pointerId: 7, clientX: (from[0] + to[0]) / 2, clientY: (from[1] + to[1]) / 2 });
  fireEvent.pointerMove(scrim, { pointerId: 7, clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(scrim, { pointerId: 7, clientX: to[0], clientY: to[1] });
  fireEvent.click(scrim);
}

describe("필터 대화상자 캔버스 끌기 조절(Procreate Slide to adjust)", () => {
  it("캔버스를 가로로 끌면 가우시안 반지름이 바뀌고, 끈 뒤의 클릭으로는 닫히지 않는다", () => {
    const { onClose, scrim } = renderWithCanvas({ kind: "gaussian-blur", radius: 10 });
    expect(hint()?.textContent).toBe("캔버스를 가로로 끌어 조절해요 · 반지름");
    fireEvent.pointerDown(scrim, { pointerId: 7, button: 0, clientX: 400, clientY: 300 });
    fireEvent.pointerMove(scrim, { pointerId: 7, clientX: 625, clientY: 300 });
    expect(rangeValue("반지름")).toBe("20");
    expect(hint()?.textContent).toBe("반지름 20px");
    fireEvent.pointerUp(scrim, { pointerId: 7, clientX: 625, clientY: 300 });
    fireEvent.click(scrim);
    expect(onClose).not.toHaveBeenCalled();
    // 끌지 않고 누른 뒤 떼면 예전처럼 닫는다.
    fireEvent.pointerDown(scrim, { pointerId: 8, button: 0, clientX: 400, clientY: 300 });
    fireEvent.pointerMove(scrim, { pointerId: 8, clientX: 403, clientY: 302 });
    fireEvent.pointerUp(scrim, { pointerId: 8, clientX: 403, clientY: 302 });
    fireEvent.click(scrim);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(rangeValue("반지름")).toBe("20");
  });

  it("모션 블러는 끄는 방향과 길이로 각도·거리를 정하고, 한 번 끈 것은 되돌리기 한 번에 돌아간다", () => {
    const { scrim } = renderWithCanvas({ kind: "motion-blur", distance: 12, angle: -45 });
    drag(scrim, [400, 300], [700, 600]);
    expect([rangeValue("거리"), rangeValue("각도")]).toEqual(["19", "45"]);
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect([rangeValue("거리"), rangeValue("각도")]).toEqual(["12", "-45"]);
  });

  it("캔버스 구멍 밖에서 누르면 끌지 않고, 여러 값을 고르는 보정은 안내도 끌기도 없다", () => {
    const first = renderWithCanvas({ kind: "gaussian-blur", radius: 10 });
    drag(first.scrim, [100, 100], [600, 100]);
    expect(rangeValue("반지름")).toBe("10");
    expect(first.onClose).toHaveBeenCalledTimes(1);
    cleanup();
    document.body.replaceChildren();
    const second = renderWithCanvas({ kind: "brightness-contrast", brightness: 0, contrast: 0 });
    expect(hint()).toBeNull();
    drag(second.scrim, [400, 300], [700, 300]);
    expect(second.onClose).toHaveBeenCalledTimes(1);
  });
});
