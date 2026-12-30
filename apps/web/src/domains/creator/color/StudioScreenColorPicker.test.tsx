// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { beginStudioColorSession, editStudioColorSession } from "./studio-color-session";
import { StudioScreenColorPicker } from "./StudioScreenColorPicker";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  showStudioIn("ko");
});

function setup() {
  const pending = Promise.withResolvers<{ sRGBHex: string }>();
  const open = vi.fn((_options: { signal: AbortSignal }) => pending.promise);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("EyeDropper", class { open = open; });
  const onPick = vi.fn();
  const session = beginStudioColorSession("primary", "#112233");
  const view = render(<StudioScreenColorPicker session={session} onPick={onPick} />);
  return { ...view, onPick, pending, open, session, button: screen.getByRole("button") };
}

it("비보안 환경에서는 화면 스포이트를 표시하지 않는다", () => {
  vi.stubGlobal("isSecureContext", false);
  vi.stubGlobal("EyeDropper", class {});
  render(<StudioScreenColorPicker session={beginStudioColorSession("primary", "#112233")} onPick={vi.fn()} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("클릭 전에는 열지 않고 연속 클릭은 하나의 색 선택으로 처리한다", async () => {
  const { button, open, pending, onPick } = setup();
  expect(button.textContent).toBe("화면에서 색 가져오기");
  expect(button.querySelector('[data-icon-art="screen"]')).toBeTruthy();
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent.click(button);
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(open).toHaveBeenCalledOnce();
  await act(async () => pending.resolve({ sRGBHex: "#ABCDEF" }));
  expect(onPick).toHaveBeenCalledExactlyOnceWith("#abcdef");
  expect(button.hasAttribute("aria-busy")).toBe(false);
});

it.each(["target", "input", "hidden", "pagehide", "unmount"])("%s 뒤 늦게 도착한 색을 버린다", async (change) => {
  const { button, session, pending, open, onPick, rerender, unmount } = setup();
  fireEvent.click(button);
  const { signal } = open.mock.calls[0][0];
  if (change === "unmount") unmount();
  else if (change === "hidden") {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
  } else if (change === "pagehide") fireEvent(window, new Event("pagehide"));
  else {
    const next = change === "target" ? beginStudioColorSession("secondary", session.color)
      : editStudioColorSession(session, "#12");
    rerender(<StudioScreenColorPicker session={next} onPick={onPick} />);
  }
  expect(signal.aborted).toBe(true);
  await act(async () => pending.resolve({ sRGBHex: "#ABCDEF" }));
  expect(onPick).not.toHaveBeenCalled();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("Esc로 중단한 뒤 새 요청을 시작하면 지난 응답은 새 요청에 영향을 주지 않는다", async () => {
  const { button, open, pending, onPick } = setup();
  const next = Promise.withResolvers<{ sRGBHex: string }>();
  fireEvent.click(button);
  fireEvent.keyDown(button, { key: "Escape" });
  open.mockReturnValueOnce(next.promise);
  fireEvent.click(button);
  await act(async () => pending.resolve({ sRGBHex: "#334455" }));
  expect(onPick).not.toHaveBeenCalled();
  expect(button.getAttribute("aria-busy")).toBe("true");
  await act(async () => next.resolve({ sRGBHex: "#667788" }));
  expect(onPick).toHaveBeenCalledExactlyOnceWith("#667788");
});

it("영어 화면에서 실패를 알리고 같은 단추로 다시 시도할 수 있다", async () => {
  showStudioIn("en");
  const { button, open, pending, onPick } = setup();
  expect(button.textContent).toBe("Pick a color from the screen");
  fireEvent.click(button);
  await act(async () => pending.reject(new DOMException("", "NotAllowedError")));
  expect(screen.getByRole("alert").textContent).toContain("Couldn't pick a screen color.");
  expect(onPick).not.toHaveBeenCalled();
  open.mockResolvedValueOnce({ sRGBHex: "#778899" });
  await act(async () => { fireEvent.click(button); });
  expect(onPick).toHaveBeenCalledExactlyOnceWith("#778899");
  expect(screen.queryByRole("alert")).toBeNull();
});
