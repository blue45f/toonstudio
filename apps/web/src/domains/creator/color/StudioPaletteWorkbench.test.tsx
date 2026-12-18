// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioPaletteWorkbench } from "./StudioPaletteWorkbench";

const mocks = vi.hoisted(() => ({
  save: vi.fn(async (_palette: unknown) => []),
}));

vi.mock("./palette-library", () => ({
  createPalette: (name: string, colors: string[]) => ({
    id: "palette-test",
    name,
    colors,
    createdAt: 1,
    updatedAt: 1,
  }),
}));

vi.mock("./palette-sqlite-repository", () => ({
  getProductStudioPaletteSqliteRepository: () => ({ save: mocks.save }),
}));

vi.mock("./StudioColorQuickPicker", () => ({
  StudioColorQuickPicker: ({
    onPreview,
    onCommit,
  }: {
    onPreview: (hex: string) => void;
    onCommit?: (hex: string) => void;
  }) => (
    <div data-testid="quick-picker">
      <button type="button" onClick={() => onPreview("#123456")}>빠른 미리보기</button>
      <button type="button" onClick={() => onCommit?.("#654321")}>빠른 확정</button>
    </div>
  ),
}));

vi.mock("./StudioColorDiscPicker", () => ({
  StudioColorDiscPicker: ({ onChange }: { onChange: (hex: string) => void }) => (
    <button type="button" data-testid="disc-picker" onClick={() => onChange("#abcdef")}>
      색상환 미리보기
    </button>
  ),
}));

vi.mock("./StudioColorHarmoniesPanel", () => ({
  StudioColorHarmoniesPanel: ({
    onSelectColor,
    onSaveAsPalette,
  }: {
    onSelectColor: (hex: string) => void;
    onSaveAsPalette?: (name: string, colors: string[]) => void;
  }) => (
    <div data-testid="harmony-panel">
      <button type="button" onClick={() => onSelectColor("#1122aa")}>조화 색 선택</button>
      <button type="button" onClick={() => onSaveAsPalette?.("테스트 조화", ["#1122aa", "#ffee00"])}>
        조화 저장
      </button>
    </div>
  ),
}));

vi.mock("../workspace/StudioWebtoonCelShadePanel", () => ({
  StudioWebtoonCelShadePanel: () => <div data-testid="webtoon-panel">웹툰 음영 패널</div>,
}));

afterEach(cleanup);
beforeEach(() => {
  mocks.save.mockClear();
});

function renderWorkbench(overrides: Partial<ComponentProps<typeof StudioPaletteWorkbench>> = {}) {
  const onPreviewColor = vi.fn();
  const onCommitColor = vi.fn();
  render(
    <StudioPaletteWorkbench
      value="#112233"
      recentColors={["#445566", "#445566", "#abc", "invalid"]}
      onPreviewColor={onPreviewColor}
      onCommitColor={onCommitColor}
      libraryContent={<div data-testid="palette-library">팔레트 라이브러리</div>}
      {...overrides}
    />,
  );
  return { onPreviewColor, onCommitColor };
}

describe("StudioPaletteWorkbench", () => {
  it("keeps normalized recent colors visible and applies them in one step", () => {
    const { onPreviewColor, onCommitColor } = renderWorkbench();

    expect(screen.getByRole("heading", { name: "최근 선택 색" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "최근 선택 색 #445566 적용" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "최근 선택 색 #aabbcc 적용" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /invalid/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "최근 선택 색 #445566 적용" }));
    expect(onPreviewColor).toHaveBeenCalledWith("#445566");
    expect(onCommitColor).toHaveBeenCalledWith("#445566");
  });

  it("moves between quick, wheel, harmony, webtoon, and library workflows without leaving the popover", () => {
    const { onPreviewColor } = renderWorkbench();

    expect(screen.getByTestId("quick-picker")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "색상 선택 방식" }), { target: { value: "wheel" } });
    expect(screen.getByTestId("disc-picker")).toBeTruthy();
    fireEvent.click(screen.getByTestId("disc-picker"));
    expect(onPreviewColor).not.toHaveBeenCalled();
    fireEvent.keyUp(screen.getByTestId("disc-picker"), { key: "ArrowRight" });
    expect(onPreviewColor).toHaveBeenCalledExactlyOnceWith("#abcdef");

    fireEvent.click(screen.getByRole("tab", { name: "배색" }));
    expect(screen.getByTestId("harmony-panel")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox", { name: "배색 방식" }), { target: { value: "cel" } });
    expect(screen.getByTestId("webtoon-panel")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "팔레트" }));
    expect(screen.getByTestId("palette-library")).toBeTruthy();
  });

  it("previews valid direct input, commits it on Enter, and rejects invalid hex values", () => {
    const { onPreviewColor, onCommitColor } = renderWorkbench();
    const input = screen.getByRole("textbox", { name: "헥스 색상 코드" });

    fireEvent.change(input, { target: { value: "#ABC" } });
    expect(onPreviewColor).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommitColor).toHaveBeenCalledWith("#aabbcc");

    fireEvent.change(input, { target: { value: "not-a-color" } });
    fireEvent.blur(input);
    expect(screen.getByRole("alert").textContent).toContain("#RRGGBB");
  });

  it("saves the current flow and generated harmony sets through the shared palette repository", async () => {
    renderWorkbench();

    fireEvent.click(screen.getByRole("tab", { name: "팔레트" }));
    fireEvent.click(screen.getByRole("button", { name: "현재 색 모음을 이 기기의 내 팔레트에 저장" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save.mock.calls[0]?.[0]).toMatchObject({
      name: "작업 색 #112233",
      colors: ["#112233", "#445566", "#aabbcc"],
    });

    fireEvent.click(screen.getByRole("tab", { name: "배색" }));
    fireEvent.click(screen.getByRole("button", { name: "조화 저장" }));
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save.mock.calls[1]?.[0]).toMatchObject({
      name: "테스트 조화",
      colors: ["#1122aa", "#ffee00"],
    });
  });
});


it("preserves a six-digit HEX draft through controlled short-hex previews and commits once", () => {
  const commit = vi.fn();
  function ControlledWorkbench() {
    const [value, setValue] = useState("#ffffff");
    return <StudioPaletteWorkbench value={value} recentColors={[]} onPreviewColor={setValue}
      onCommitColor={commit} libraryContent={null} />;
  }
  render(<ControlledWorkbench />);
  const input = screen.getByRole("textbox", { name: "헥스 색상 코드" }) as HTMLInputElement;
  for (const draft of ["#1", "#12", "#123", "#1234", "#12345", "#123456"]) {
    fireEvent.change(input, { target: { value: draft } });
    expect(input.value).toBe(draft);
  }
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);
  expect(commit).toHaveBeenCalledExactlyOnceWith("#123456");
});


it("rolls back only a pending HEX edit, without undoing unrelated colors on Escape", () => {
  const { onPreviewColor, onCommitColor } = renderWorkbench();
  const input = screen.getByRole("textbox", { name: "헥스 색상 코드" });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(onPreviewColor).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "#ABC" } });
  fireEvent.keyDown(input, { key: "Escape" });
  expect(onPreviewColor).not.toHaveBeenCalled();
  fireEvent.blur(input);
  expect(onCommitColor).not.toHaveBeenCalled();
});
