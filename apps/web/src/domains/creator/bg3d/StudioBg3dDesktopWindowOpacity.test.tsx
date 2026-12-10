// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudioBg3dDesktopWindowOpacity } from "./StudioBg3dDesktopWindowOpacity";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function bridge(supported = true) {
  let notify: ((value: unknown) => void) | undefined;
  const unsubscribe = vi.fn();
  const api = { getWindowOpacity: vi.fn(async () => ({ supported, opacity: 1 })),
    setWindowOpacity: vi.fn(async (opacity: number) => ({ supported, opacity })),
    onWindowOpacityChanged: vi.fn((listener: (value: unknown) => void) => { notify = listener; return unsubscribe; }) };
  vi.stubGlobal("toonstudioDesktop", api);
  return { api, unsubscribe, notify: (value: unknown) => notify?.(value) };
}
describe("데스크톱 창 투명도 패널", () => {
  it("늦은 초기 조회가 먼저 도착한 네이티브 변경 알림을 덮지 않는다", async () => {
    const f = bridge(); let resolve: ((value: { supported: boolean; opacity: number }) => void) | undefined;
    f.api.getWindowOpacity.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    render(<StudioBg3dDesktopWindowOpacity />); fireEvent.click(screen.getByText("창 투명도"));
    act(() => f.notify({ supported: true, opacity: 0.6 }));
    const range = screen.getByRole<HTMLInputElement>("slider"); expect(range.value).toBe("60");
    await act(async () => { resolve?.({ supported: true, opacity: 1 }); }); expect(range.value).toBe("60");
  });
  it("전역 복원 알림 뒤에 도착한 이전 슬라이더 응답을 무시하고 조작 잠금을 푼다", async () => {
    const f = bridge(); let resolve: ((value: { supported: boolean; opacity: number }) => void) | undefined;
    render(<StudioBg3dDesktopWindowOpacity />); fireEvent.click(screen.getByText("창 투명도"));
    const range = screen.getByRole<HTMLInputElement>("slider"); await waitFor(() => expect(range.disabled).toBe(false));
    f.api.setWindowOpacity.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    fireEvent.change(range, { target: { value: "40" } }); expect(range.disabled).toBe(true);
    act(() => f.notify({ supported: true, opacity: 1 })); expect(range.disabled).toBe(false);
    await act(async () => { resolve?.({ supported: true, opacity: 0.4 }); }); expect(range.value).toBe("100");
  });
  it("일반 웹과 미지원 플랫폼에서는 가짜 투명도 UI를 표시하지 않는다", async () => {
    vi.stubGlobal("toonstudioDesktop", undefined);
    const web = render(<StudioBg3dDesktopWindowOpacity />); expect(web.container.textContent).toBe(""); web.unmount();
    bridge(false);
    const unsupported = render(<StudioBg3dDesktopWindowOpacity />);
    await waitFor(() => expect(unsupported.container.textContent).toBe(""));
  });
  it("네이티브 변경과 복구 알림을 반영하고 닫을 때 100%로 복원한다", async () => {
    const f = bridge(), view = render(<StudioBg3dDesktopWindowOpacity />);
    fireEvent.click(screen.getByText("창 투명도"));
    const range = screen.getByRole<HTMLInputElement>("slider", { name: "창 불투명도" });
    await waitFor(() => expect(range.disabled).toBe(false));
    fireEvent.change(range, { target: { value: "45" } });
    await waitFor(() => expect(range.value).toBe("45"));
    expect(f.api.setWindowOpacity).toHaveBeenLastCalledWith(0.45);
    act(() => f.notify({ supported: true, opacity: 1 })); expect(range.value).toBe("100");
    fireEvent.click(screen.getByRole("button", { name: "100%로 복원" }));
    await waitFor(() => expect(f.api.setWindowOpacity).toHaveBeenLastCalledWith(1));
    view.unmount(); expect(f.unsubscribe).toHaveBeenCalledOnce();
    expect(f.api.setWindowOpacity).toHaveBeenLastCalledWith(1);
  });
  it("변경 실패를 알리고 다시 조작할 수 있게 한다", async () => {
    const f = bridge(); render(<StudioBg3dDesktopWindowOpacity />);
    fireEvent.click(screen.getByText("창 투명도"));
    const range = screen.getByRole<HTMLInputElement>("slider"); await waitFor(() => expect(range.disabled).toBe(false));
    f.api.setWindowOpacity.mockRejectedValueOnce(new Error("native rejected"));
    fireEvent.change(range, { target: { value: "50" } });
    expect((await screen.findByRole("alert")).textContent).toContain("변경하지 못했어요");
    expect(range.disabled).toBe(false); expect(range.value).toBe("100");
    fireEvent.click(screen.getByRole("button", { name: "100%로 복원" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });
});
