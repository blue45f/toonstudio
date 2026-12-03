/**
 * 데스크톱 셸 preload.
 *
 * 렌더러(웹 앱)에는 최소한의 API만 노출한다. Node API를 직접 주지 않고
 * contextBridge + ipcRenderer로만 주고받는다.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

export interface DesktopUpdateStatus {
  state:
    | "checking"
    | "available"
    | "not-available"
    | "downloading"
    | "downloaded"
    | "error";
  version?: string;
  progress?: number;
  message?: string;
}

export interface DesktopCheckResult {
  ok: boolean;
  message: string;
}

const api = {
  getAppVersion: (): Promise<string> =>
    ipcRenderer.invoke("desktop:app-version") as Promise<string>,
  reloadApp: (): Promise<void> =>
    ipcRenderer.invoke("desktop:reload-app") as Promise<void>,
  checkForUpdates: (): Promise<DesktopCheckResult> =>
    ipcRenderer.invoke(
      "desktop:check-for-updates",
    ) as Promise<DesktopCheckResult>,
  quitAndInstall: (): Promise<void> =>
    ipcRenderer.invoke("desktop:quit-and-install") as Promise<void>,
  onUpdateStatus: (
    listener: (status: DesktopUpdateStatus) => void,
  ): (() => void) => {
    const handler = (
      _event: IpcRendererEvent,
      status: DesktopUpdateStatus,
    ): void => {
      listener(status);
    };
    ipcRenderer.on("desktop:update-status", handler);
    return () => {
      ipcRenderer.removeListener("desktop:update-status", handler);
    };
  },
  onDeepLink: (listener: (url: string) => void): (() => void) => {
    const handler = (_event: IpcRendererEvent, url: string): void => {
      listener(url);
    };
    ipcRenderer.on("desktop:deep-link", handler);
    return () => {
      ipcRenderer.removeListener("desktop:deep-link", handler);
    };
  },
};

contextBridge.exposeInMainWorld("toonstudioDesktop", api);

export type ToonstudioDesktopApi = typeof api;
