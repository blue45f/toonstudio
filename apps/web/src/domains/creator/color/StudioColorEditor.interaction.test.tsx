// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioPaletteWorkbench } from "./StudioPaletteWorkbench";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function setup() {
  const committed = vi.fn(); const preview = vi.fn();
  render(<><StudioPaletteWorkbench value="#112233" recentColors={[]} onPreviewColor={preview}
    onCommitColor={committed} libraryContent={null} />
    <button type="button" data-studio-color-cancel="true">대상 변경</button><button type="button">계속</button></>);
  fireEvent.click(screen.getByText("정밀 수치 · RGB / HSV / HSL"));
  const field = screen.getByRole("spinbutton", { name: "빨강 수치 입력" });
  fireEvent.focus(field); fireEvent.change(field, { target: { value: "128" } });
  return { committed, preview, field };
}
it("does not commit numeric edits when focus moves to a cancel or target-change control", () => {
  const { committed, preview, field } = setup();
  fireEvent.blur(field, { relatedTarget: screen.getByRole("button", { name: "대상 변경" }) });
  expect(committed).not.toHaveBeenCalled(); expect(preview).not.toHaveBeenCalled();
});
it("commits a numeric Enter once and does not add another record on blur", () => {
  const { committed, field } = setup();
  fireEvent.keyDown(field, { key: "Enter" });
  fireEvent.blur(field, { relatedTarget: screen.getByRole("button", { name: "계속" }) });
  expect(committed).toHaveBeenCalledExactlyOnceWith("#802233");
});

it("화면 스포이트로 옮길 때 숫자 초안을 먼저 확정하지 않고 선택한 색만 한 번 반영한다", async () => {
  const pending = Promise.withResolvers<{ sRGBHex: string }>();
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("EyeDropper", class { open() { return pending.promise; } });
  const { committed, preview, field } = setup();
  const pick = screen.getByRole("button", { name: "화면에서 색 가져오기" });
  fireEvent.blur(field, { relatedTarget: pick });
  fireEvent.click(pick);
  expect(committed).not.toHaveBeenCalled();
  await act(async () => pending.resolve({ sRGBHex: "#AABBCC" }));
  expect(preview).toHaveBeenCalledExactlyOnceWith("#aabbcc");
  expect(committed).toHaveBeenCalledExactlyOnceWith("#aabbcc");
});

it("선택 탭에서 나갔다 돌아와도 앞서 요청한 색은 적용하지 않는다", async () => {
  const pending = Promise.withResolvers<{ sRGBHex: string }>();
  const open = vi.fn((_options: { signal: AbortSignal }) => pending.promise);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("EyeDropper", class { open = open; });
  const { committed, preview } = setup();
  fireEvent.click(screen.getByRole("button", { name: "화면에서 색 가져오기" }));
  fireEvent.click(screen.getByRole("tab", { name: "배색" }));
  expect(open.mock.calls[0][0].signal.aborted).toBe(true);
  expect(screen.queryByRole("button", { name: "화면에서 색 가져오기" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "선택" }));
  await act(async () => pending.resolve({ sRGBHex: "#AABBCC" }));
  expect(committed).not.toHaveBeenCalled();
  expect(preview).not.toHaveBeenCalled();
});
