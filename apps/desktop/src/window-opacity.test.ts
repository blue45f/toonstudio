import { describe, expect, it, vi } from "vitest";

import { readDesktopWindowOpacity, restoreDesktopWindowOpacity, setDesktopWindowOpacity,
  DESKTOP_WINDOW_OPACITY_CHANNEL, type DesktopWindowOpacityHost, type DesktopWindowOpacityWindow } from "./window-opacity.js";

function fixture(platform = "darwin") {
  let opacity = 1;
  const mainFrame = { url: "https://www.toonstudio.cloud/studio?project=scene" };
  const webContents = { mainFrame, send: vi.fn() };
  const window: DesktopWindowOpacityWindow = { webContents, isDestroyed: vi.fn(() => false),
    getOpacity: vi.fn(() => opacity), setOpacity: vi.fn((value: number) => { opacity = value; }) };
  const host: DesktopWindowOpacityHost = { platform, appUrl: () => "https://www.toonstudio.cloud", window: () => window };
  return { host, window, webContents, mainFrame, event: { sender: webContents, senderFrame: mainFrame } };
}

describe("OS 창 투명도", () => {
  it.each(["darwin", "win32"])("%s 주 프레임의 실제 값과 변경 알림을 사용한다", (platform) => {
    const f = fixture(platform);
    expect(readDesktopWindowOpacity(f.host, f.event)).toEqual({ supported: true, opacity: 1 });
    expect(setDesktopWindowOpacity(f.host, f.event, 0.35)).toEqual({ supported: true, opacity: 0.35 });
    expect(f.window.setOpacity).toHaveBeenCalledWith(0.35);
    expect(f.webContents.send).toHaveBeenLastCalledWith(DESKTOP_WINDOW_OPACITY_CHANNEL, { supported: true, opacity: 0.35 });
    restoreDesktopWindowOpacity(f.host);
    expect(readDesktopWindowOpacity(f.host, f.event).opacity).toBe(1);
    expect(f.webContents.send).toHaveBeenLastCalledWith(DESKTOP_WINDOW_OPACITY_CHANNEL, { supported: true, opacity: 1 });
  });

  it("지원하지 않는 플랫폼에서 OS 메서드를 호출하거나 지원 성공을 보고하지 않는다", () => {
    const f = fixture("linux");
    expect(setDesktopWindowOpacity(f.host, f.event, 0.4)).toEqual({ supported: false, opacity: 1 });
    expect(readDesktopWindowOpacity(f.host, f.event)).toEqual({ supported: false, opacity: 1 });
    restoreDesktopWindowOpacity(f.host);
    expect(f.window.setOpacity).not.toHaveBeenCalled(); expect(f.window.getOpacity).not.toHaveBeenCalled();
  });

  it.each([0, 0.19, 1.01, NaN, Infinity, "0.5", null, {}, undefined])("범위를 벗어나거나 잘못된 요청 %j를 거부한다", (value) => {
    const f = fixture();
    expect(() => setDesktopWindowOpacity(f.host, f.event, value)).toThrow(RangeError);
    expect(f.window.setOpacity).not.toHaveBeenCalled();
  });

  it("다른 창·iframe·null frame·외부 사이트 요청을 거부한다", () => {
    const f = fixture();
    const iframe = { url: f.mainFrame.url };
    for (const event of [{ ...f.event, senderFrame: null }, { ...f.event, senderFrame: iframe },
      { sender: { ...f.webContents }, senderFrame: f.mainFrame }]) {
      expect(() => setDesktopWindowOpacity(f.host, event, 0.5)).toThrow("주 창");
    }
    for (const url of ["https://www.toonstudio.cloud.attacker.example/studio", "http://www.toonstudio.cloud", "file:///tmp/preview.html", "about:blank"]) {
      f.mainFrame.url = url;
      expect(() => readDesktopWindowOpacity(f.host, f.event)).toThrow("현재 페이지");
    }
    expect(f.window.setOpacity).not.toHaveBeenCalled();
  });

  it("창이 닫히거나 네이티브 변경에 실패했을 때 성공값을 만들지 않는다", () => {
    const f = fixture();
    vi.mocked(f.window.setOpacity).mockImplementation(() => { throw new Error("native failed"); });
    expect(() => setDesktopWindowOpacity(f.host, f.event, 0.5)).toThrow("native failed");
    expect(f.webContents.send).not.toHaveBeenCalled();
    vi.mocked(f.window.isDestroyed).mockReturnValue(true);
    expect(() => setDesktopWindowOpacity(f.host, f.event, 0.5)).toThrow("주 창");
    expect(() => restoreDesktopWindowOpacity(f.host)).not.toThrow();
    expect(() => readDesktopWindowOpacity({ ...f.host, window: () => null }, f.event)).toThrow("주 창");
  });

  it("기존 네이티브 상태가 너무 투명하면 접근 가능한 불투명 창으로 복원한다", () => {
    const f = fixture();
    vi.mocked(f.window.getOpacity).mockReturnValue(0.05);
    expect(readDesktopWindowOpacity(f.host, f.event)).toEqual({ supported: true, opacity: 1 });
    expect(f.window.setOpacity).toHaveBeenCalledWith(1);
  });
});
