// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_SELECTION_INNER_FLASH_I18N_EN, STUDIO_SELECTION_INNER_FLASH_I18N_KO } from "./studio-selection-inner-flash-i18n";
import { STUDIO_SELECTION_INNER_FLASH_DEFAULTS } from "./studio-selection-inner-flash-options";

import { StudioSelectionWorkbenchPanel } from "../StudioSelectionWorkbenchPanel";
import { emptyPixelSelection, rectSelectionPolygon, type PixelSelection } from "../studio-selection-tools";

import type { StudioSelectionBorderDrawOutcome } from "./studio-selection-border-draw-apply";

afterEach(cleanup);

const selection: PixelSelection = {
  ...emptyPixelSelection(),
  subpaths: [{ mode: "add", points: rectSelectionPolygon({ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }) }],
};
const base = {
  selection,
  operation: "replace" as const,
  imageSource: "data:image/png;base64,AAA",
  scopeKey: "image",
  storage: null,
  displayWidth: 320,
  displayHeight: 160,
  onCommitSelection: vi.fn(),
};

const FLASH_DRAW = "현재 색으로 안쪽 플래시 그리기 (#7c5cfc)";
const BORDER_DRAW = "선택 테두리를 현재 색 #7c5cfc로 그리기";
const REROLL = "다른 모양 고르기 (무작위)";
const RESET = "안쪽 플래시 설정을 기본값으로 되돌리기";

function flashBox(container: HTMLElement) {
  const element = container.querySelector<HTMLElement>("[data-studio-selection-inner-flash]");
  if (!element) throw new Error("안쪽 플래시 상자가 없어요");
  return within(element);
}

/** 그리기를 붙잡아 두고 결과를 시험이 정하게 하는 처리기. */
function pendingDraw() {
  const signals: AbortSignal[] = [];
  let finish: (outcome: StudioSelectionBorderDrawOutcome) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const onDrawBorder = vi.fn((_request: unknown, signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<StudioSelectionBorderDrawOutcome>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
  });
  return {
    onDrawBorder,
    signals,
    finish: (outcome: StudioSelectionBorderDrawOutcome) => finish(outcome),
    fail: (error: Error) => fail(error),
  };
}

describe("안쪽 플래시 컨트롤", () => {
  it("처리기와 색이 연결된 호출부에서만 상자를 보인다", () => {
    const { container } = render(<StudioSelectionWorkbenchPanel {...base} />);
    expect(container.querySelector("[data-studio-selection-inner-flash]")).toBeNull();
    expect(screen.queryByText("현재 색으로 안쪽 플래시 그리기")).toBeNull();
  });

  it("접힌 설정을 펼쳐 바꾼 값으로 그리고, 그리는 동안 다른 선택 작업을 잠갔다가 결과를 알린다", async () => {
    const draw = pendingDraw();
    const { container } = render(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />);
    const box = flashBox(container);
    expect(box.getByRole("button", { name: FLASH_DRAW })).toHaveProperty("disabled", false);
    expect(box.queryAllByRole("slider")).toHaveLength(0);

    const toggle = box.getByRole("button", { name: "안쪽 플래시 설정" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(box.getAllByRole("slider")).toHaveLength(7);
    const settings = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(settings && within(settings).getAllByRole("slider")).toHaveLength(7);
    for (const name of [/^선 길이 \(/, /^길이 무작위 \(/, /^선 굵기 \(/, /^간격 무작위 \(/, /^시작 위치 무작위 \(/, /^가장 굵은 곳 \(/]) {
      expect(box.getByRole("slider", { name })).toBeTruthy();
    }
    fireEvent.change(box.getByRole("slider", { name: /^밀도 \(/ }), { target: { value: "20" } });

    fireEvent.click(box.getByRole("button", { name: FLASH_DRAW }));
    expect(draw.onDrawBorder).toHaveBeenCalledWith(
      { kind: "inner-flash", color: "#7c5cfc", flash: { ...STUDIO_SELECTION_INNER_FLASH_DEFAULTS, density: 20 } },
      expect.any(AbortSignal),
    );
    expect(screen.getByText("현재 색으로 안쪽 플래시를 그리고 있어요.")).toBeTruthy();
    const lockedWhileDrawing = () => [
      screen.getByRole("button", { name: BORDER_DRAW }),
      box.getByRole("button", { name: FLASH_DRAW }),
      box.getByRole("button", { name: REROLL }),
      box.getByRole("button", { name: RESET }),
      ...box.getAllByRole("slider"),
    ];
    for (const control of lockedWhileDrawing()) expect(control).toHaveProperty("disabled", true);
    await act(async () => draw.finish("applied"));
    expect(screen.getByText("안쪽 플래시(모양 1번)를 현재 색으로 그렸어요. 실행 취소로 되돌릴 수 있어요.")).toBeTruthy();
    for (const control of lockedWhileDrawing()) expect(control).toHaveProperty("disabled", false);
  });

  it("테두리를 그리는 동안에는 안쪽 플래시를 시작할 수 없다", async () => {
    const draw = pendingDraw();
    const { container } = render(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />);
    const box = flashBox(container);
    fireEvent.click(screen.getByRole("button", { name: BORDER_DRAW }));
    expect(box.getByRole("button", { name: FLASH_DRAW })).toHaveProperty("disabled", true);
    await act(async () => draw.finish("applied"));
    expect(box.getByRole("button", { name: FLASH_DRAW })).toHaveProperty("disabled", false);
    expect(draw.onDrawBorder).toHaveBeenCalledTimes(1);
  });

  it("다른 모양은 모양 번호를 올리고, 기본값으로는 설정만 되돌리고 모양 번호는 둔다", async () => {
    const draw = pendingDraw();
    const { container } = render(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />);
    const box = flashBox(container);
    fireEvent.click(box.getByRole("button", { name: "안쪽 플래시 설정" }));
    const density = () => box.getByRole("slider", { name: /^밀도 \(/ });
    fireEvent.change(density(), { target: { value: "30" } });
    expect(box.getByText("모양 1번")).toBeTruthy();
    fireEvent.click(box.getByRole("button", { name: REROLL }));
    expect(box.getByText("모양 2번")).toBeTruthy();

    fireEvent.click(box.getByRole("button", { name: FLASH_DRAW }));
    expect(draw.onDrawBorder).toHaveBeenLastCalledWith(
      { kind: "inner-flash", color: "#7c5cfc", flash: { ...STUDIO_SELECTION_INNER_FLASH_DEFAULTS, density: 30, seed: 2 } },
      expect.any(AbortSignal),
    );
    await act(async () => draw.finish("applied"));
    expect(screen.getByText("안쪽 플래시(모양 2번)를 현재 색으로 그렸어요. 실행 취소로 되돌릴 수 있어요.")).toBeTruthy();

    fireEvent.click(box.getByRole("button", { name: RESET }));
    expect(density()).toHaveProperty("value", "12");
    expect(box.getByText("모양 2번")).toBeTruthy();
  });

  it("결과마다 맞는 문구를 알린다", async () => {
    const draw = pendingDraw();
    const { container } = render(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />);
    const box = flashBox(container);
    const cases: [() => void, string][] = [
      [() => draw.finish("empty"), "그릴 선이 없어요. 선택을 넓히거나 선 길이·밀도를 바꿔 보세요."],
      [() => draw.finish("stale"), "그리는 동안 그림이나 선택이 바뀌어서 반영하지 않았어요. 다시 시도해 주세요."],
      [() => draw.finish("failed"), "안쪽 플래시를 그리지 못했어요. 다시 시도해 주세요."],
      [() => draw.finish("refused"), "지금은 이 레이어를 바꿀 수 없어 안쪽 플래시를 그리지 않았어요."],
      [() => draw.fail(new Error("Worker 가 멈췄어요")), "안쪽 플래시를 그리지 못했어요. 다시 시도해 주세요."],
    ];
    for (const [settle, message] of cases) {
      fireEvent.click(box.getByRole("button", { name: FLASH_DRAW }));
      expect(screen.getByText("현재 색으로 안쪽 플래시를 그리고 있어요.")).toBeTruthy();
      await act(async () => settle());
      expect(screen.getByText(message)).toBeTruthy();
    }
    expect(draw.onDrawBorder).toHaveBeenCalledTimes(cases.length);
  });

  it("선택이 바뀌면 진행 중인 그리기를 취소하고 알림을 남기지 않는다", async () => {
    const draw = pendingDraw();
    const { container, rerender } = render(<StudioSelectionWorkbenchPanel {...base} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />);
    fireEvent.click(flashBox(container).getByRole("button", { name: FLASH_DRAW }));
    expect(draw.signals[0].aborted).toBe(false);
    rerender(<StudioSelectionWorkbenchPanel {...base} selection={{ ...selection }} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />);
    expect(draw.signals[0].aborted).toBe(true);
    await act(async () => draw.finish("cancelled"));
    expect(screen.queryByText(/그렸어요/)).toBeNull();
    expect(flashBox(container).getByRole("button", { name: FLASH_DRAW })).toHaveProperty("disabled", false);
  });

  it("그림이 바뀌어도 취소하고, 취소한 뒤 늦게 온 결과나 오류는 알리지 않는다", async () => {
    for (const [name, settle] of [
      ["empty", (draw: ReturnType<typeof pendingDraw>) => draw.finish("empty")],
      ["throw", (draw: ReturnType<typeof pendingDraw>) => draw.fail(new Error("Worker 가 멈췄어요"))],
    ] as const) {
      const draw = pendingDraw();
      const panel = (imageSource: string) => (
        <StudioSelectionWorkbenchPanel {...base} imageSource={imageSource} onDrawBorder={draw.onDrawBorder} drawColor="#7c5cfc" />
      );
      const { container, rerender, unmount } = render(panel(base.imageSource));
      fireEvent.click(flashBox(container).getByRole("button", { name: FLASH_DRAW }));
      rerender(panel("data:image/png;base64,BBB"));
      expect(draw.signals[0].aborted, name).toBe(true);
      expect(flashBox(container).getByRole("button", { name: FLASH_DRAW }), name).toHaveProperty("disabled", false);
      await act(async () => settle(draw));
      expect(screen.queryByText(/그릴 선이 없어요|그리지 못했어요/), name).toBeNull();
      unmount();
    }
  });

  it("쓸 선택이나 그림이 없으면 그리기를 잠근다", () => {
    for (const props of [{ selection: null }, { imageSource: null }]) {
      const { container, unmount } = render(<StudioSelectionWorkbenchPanel {...base} {...props} onDrawBorder={vi.fn()} drawColor="#7c5cfc" />);
      expect(flashBox(container).getByRole("button", { name: FLASH_DRAW }), JSON.stringify(props)).toHaveProperty("disabled", true);
      unmount();
    }
  });

  it("두 로케일 모두 단추의 읽는 이름이 보이는 문구를 담는다", () => {
    for (const copy of [STUDIO_SELECTION_INNER_FLASH_I18N_KO, STUDIO_SELECTION_INNER_FLASH_I18N_EN]) {
      for (const [label, name] of [
        [copy["studio.selectionInnerFlash.settings"], copy["studio.selectionInnerFlash.settingsAria"]],
        [copy["studio.selectionInnerFlash.reroll"], copy["studio.selectionInnerFlash.rerollAria"]],
        [copy["studio.selectionInnerFlash.reset"], copy["studio.selectionInnerFlash.resetAria"]],
        [copy["studio.selectionInnerFlash.draw"], copy["studio.selectionInnerFlash.drawAria"]],
      ]) {
        expect(name.toLowerCase()).toContain(label.toLowerCase());
      }
    }
  });

  it("두 로케일의 문구 키·자리표시가 같고 영어 문구에 한글이 없다", () => {
    const placeholders = (value: string) => (value.match(/\{[^}]+\}/gu) ?? []).sort();
    const ko: Readonly<Record<string, string>> = STUDIO_SELECTION_INNER_FLASH_I18N_KO;
    const en: Readonly<Record<string, string>> = STUDIO_SELECTION_INNER_FLASH_I18N_EN;
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort());
    for (const [key, value] of Object.entries(en)) {
      expect(/[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/u.test(value), key).toBe(false);
      expect(placeholders(value), key).toEqual(placeholders(ko[key]));
    }
  });
});
