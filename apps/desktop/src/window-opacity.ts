/** 창 투명도는 현재 앱의 최상위 프레임에서만 변경한다. */
export interface DesktopWindowOpacityStatus {
  readonly supported: boolean;
  readonly opacity: number;
}

export interface DesktopWindowOpacityFrame { readonly url: string }
export interface DesktopWindowOpacityContents {
  readonly mainFrame: DesktopWindowOpacityFrame;
  send(channel: string, value: DesktopWindowOpacityStatus): void;
}
export interface DesktopWindowOpacityWindow {
  readonly webContents: DesktopWindowOpacityContents;
  isDestroyed(): boolean;
  getOpacity(): number;
  setOpacity(value: number): void;
}
export interface DesktopWindowOpacityEvent {
  readonly sender: DesktopWindowOpacityContents;
  readonly senderFrame: DesktopWindowOpacityFrame | null;
}
export interface DesktopWindowOpacityHost {
  readonly platform: string;
  readonly appUrl: () => string;
  readonly window: () => DesktopWindowOpacityWindow | null;
}

export const DESKTOP_WINDOW_OPACITY_MIN = 0.2;
export const DESKTOP_WINDOW_OPACITY_RESET_SHORTCUT = "CommandOrControl+Alt+0";
export const DESKTOP_WINDOW_OPACITY_CHANNEL = "desktop:window-opacity-changed";

function supportsOpacity(platform: string): boolean { return platform === "darwin" || platform === "win32"; }

function trustedFrame(host: DesktopWindowOpacityHost, event: DesktopWindowOpacityEvent): DesktopWindowOpacityWindow {
  const window = host.window();
  if (!window || window.isDestroyed() || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
    throw new Error("앱의 주 창에서만 창 투명도를 변경할 수 있습니다.");
  }
  let trusted: boolean;
  try {
    const sender = new URL(event.senderFrame.url), app = new URL(host.appUrl());
    trusted = (app.protocol === "https:" || app.protocol === "http:") && sender.origin === app.origin;
  } catch { trusted = false; }
  if (!trusted) throw new Error("현재 페이지에서는 창 투명도를 변경할 수 없습니다.");
  return window;
}

/** 플랫폼이 지원하지 않을 때는 불투명 창으로 표시하고 네이티브 메서드를 호출하지 않는다. */
export function readDesktopWindowOpacity(host: DesktopWindowOpacityHost, event: DesktopWindowOpacityEvent): DesktopWindowOpacityStatus {
  const window = trustedFrame(host, event);
  if (!supportsOpacity(host.platform)) return { supported: false, opacity: 1 };
  const opacity = window.getOpacity();
  if (!Number.isFinite(opacity) || opacity < DESKTOP_WINDOW_OPACITY_MIN || opacity > 1) {
    window.setOpacity(1);
    return { supported: true, opacity: 1 };
  }
  return { supported: true, opacity };
}

export function setDesktopWindowOpacity(host: DesktopWindowOpacityHost, event: DesktopWindowOpacityEvent, value: unknown): DesktopWindowOpacityStatus {
  const window = trustedFrame(host, event);
  if (typeof value !== "number" || !Number.isFinite(value) || value < DESKTOP_WINDOW_OPACITY_MIN || value > 1) {
    throw new RangeError("창 투명도는 20%부터 100% 사이의 숫자여야 합니다.");
  }
  if (!supportsOpacity(host.platform)) return { supported: false, opacity: 1 };
  window.setOpacity(value);
  const result = readDesktopWindowOpacity(host, event);
  window.webContents.send(DESKTOP_WINDOW_OPACITY_CHANNEL, result);
  return result;
}

/** 메뉴·복구 단축키·페이지 전환은 렌더러의 응답과 무관하게 불투명 창으로 복원한다. */
export function restoreDesktopWindowOpacity(host: DesktopWindowOpacityHost): void {
  const window = host.window();
  if (!window || window.isDestroyed() || !supportsOpacity(host.platform)) return;
  window.setOpacity(1);
  window.webContents.send(DESKTOP_WINDOW_OPACITY_CHANNEL, { supported: true, opacity: 1 });
}
