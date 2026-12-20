/**
 * 툰스튜디오 데스크톱 셸(Electron) 메인 프로세스.
 *
 * 운영 웹 앱(https://www.toonstudio.cloud)을 창에 띄우고, 딥링크(toonstudio://)와
 * 자동 업데이트(electron-updater, generic provider)를 연결한다. 오프라인이면
 * 로컬 안내 페이지를 보여주고 다시 연결할 수 있게 한다.
 *
 * 서명·공증·Steam 키 같은 비밀값은 코드에 두지 않는다. 빌드·서명·공증은
 * electron-builder 설정과 환경 변수로만 다룬다.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  shell,
} from "electron";
import electronUpdater from "electron-updater";

import {
  DESKTOP_DEFAULT_WINDOW,
  DESKTOP_MIN_WINDOW,
  DESKTOP_PROTOCOL,
  DESKTOP_UPDATE_CHECK_DELAY_MS,
  DESKTOP_UPDATE_FEED_URL,
  DESKTOP_WEB_APP_URL,
  isDesktopDeepLink,
  resolveDesktopWebAppUrl,
} from "./config.js";
import { detectSteamRuntime, SteamworksClient } from "./steam/steamworks.js";
import { DESKTOP_WINDOW_OPACITY_RESET_SHORTCUT, readDesktopWindowOpacity, restoreDesktopWindowOpacity,
  setDesktopWindowOpacity, type DesktopWindowOpacityHost } from "./window-opacity.js";

import type { DesktopUpdateStatus } from "./preload.cjs";

// electron-updater is CommonJS and exposes autoUpdater as a lazy getter.
const { autoUpdater } = electronUpdater;
const preloadPath = fileURLToPath(new URL("./preload.cjs", import.meta.url));

let mainWindow: BrowserWindow | null = null;
const pendingDeepLinks: string[] = [];
let updateCheckTimer: NodeJS.Timeout | null = null;
const windowOpacityHost: DesktopWindowOpacityHost = { platform: process.platform, appUrl: webAppUrl, window: () => mainWindow };

function restoreWindowOpacity(): void {
  try { restoreDesktopWindowOpacity(windowOpacityHost); }
  catch { console.warn("창 투명도를 복원하지 못했습니다. 창을 다시 열어 주세요."); }
}

function setWindowOpacityFromMenu(opacity: number): void {
  const window = mainWindow;
  if (!window || window.isDestroyed()) return;
  try { setDesktopWindowOpacity(windowOpacityHost, { sender: window.webContents, senderFrame: window.webContents.mainFrame }, opacity); }
  catch { console.warn("현재 창에서는 투명도를 변경할 수 없습니다."); }
}

function webAppUrl(): string {
  return resolveDesktopWebAppUrl(process.env.TOONSTUDIO_DESKTOP_URL);
}

function offlinePagePath(): string {
  return path.join(app.getAppPath(), "assets", "offline.html");
}

function sendUpdateStatus(status: DesktopUpdateStatus): void {
  mainWindow?.webContents.send("desktop:update-status", status);
}

function handleDeepLink(url: string): void {
  if (!isDesktopDeepLink(url)) return;
  if (mainWindow) {
    mainWindow.webContents.send("desktop:deep-link", url);
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
    return;
  }
  pendingDeepLinks.push(url);
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: DESKTOP_DEFAULT_WINDOW.width,
    height: DESKTOP_DEFAULT_WINDOW.height,
    minWidth: DESKTOP_MIN_WINDOW.width,
    minHeight: DESKTOP_MIN_WINDOW.height,
    title: "툰스튜디오",
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.on("did-fail-load", (_event, _code, _description, url) => {
    if (url.startsWith(webAppUrl())) {
      void window.loadFile(offlinePagePath());
    }
  });
  window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace && mainWindow === window) restoreWindowOpacity();
  });
  window.webContents.on("render-process-gone", () => { if (mainWindow === window) restoreWindowOpacity(); });
  window.on("closed", () => { if (mainWindow === window) mainWindow = null; });
  void window.loadURL(webAppUrl());
  const queued = pendingDeepLinks.splice(0);
  for (const url of queued) {
    window.webContents.send("desktop:deep-link", url);
  }
  return window;
}

async function checkForUpdates(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!app.isPackaged) {
    return {
      ok: false,
      message: "개발 실행에서는 자동 업데이트를 확인하지 않습니다",
    };
  }
  try {
    sendUpdateStatus({ state: "checking" });
    await autoUpdater.checkForUpdates();
    return { ok: true, message: "업데이트를 확인했습니다" };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "업데이트 확인에 실패했습니다";
    sendUpdateStatus({ state: "error", message });
    return { ok: false, message };
  }
}

function setupAutoUpdater(): void {
  if (!app.isPackaged) return;
  autoUpdater.logger = console;
  autoUpdater.setFeedURL({ provider: "generic", url: DESKTOP_UPDATE_FEED_URL });
  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({ state: "available", version: info.version });
  });
  autoUpdater.on("update-not-available", () => {
    sendUpdateStatus({ state: "not-available" });
  });
  autoUpdater.on("download-progress", (progress) => {
    sendUpdateStatus({ state: "downloading", progress: progress.percent });
  });
  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateStatus({ state: "downloaded", version: info.version });
    void dialog
      .showMessageBox({
        type: "info",
        title: "업데이트 준비 완료",
        message: `툰스튜디오 ${info.version} 업데이트를 받았습니다. 지금 다시 시작해 설치할까요?`,
        buttons: ["지금 설치", "나중에"],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0) autoUpdater.quitAndInstall();
      });
  });
  autoUpdater.on("error", (error) => {
    sendUpdateStatus({ state: "error", message: error.message });
  });
  updateCheckTimer = setTimeout(() => {
    void checkForUpdates();
  }, DESKTOP_UPDATE_CHECK_DELAY_MS);
}

function buildMenu(): void {
  const updateItem = {
    label: "업데이트 확인",
    click: (): void => {
      void checkForUpdates();
    },
  };
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(process.platform === "darwin"
      ? [
          {
            label: "툰스튜디오",
            submenu: [
              {
                label: "툰스튜디오 정보",
                click: (): void => {
                  void dialog.showMessageBox({
                    type: "info",
                    title: "툰스튜디오",
                    message: `툰스튜디오 데스크톱 ${app.getVersion()}`,
                    detail: "웹툰 창작 스튜디오",
                  });
                },
              },
              { type: "separator" as const },
              updateItem,
              { type: "separator" as const },
              { role: "quit" as const, label: "툰스튜디오 종료" },
            ],
          },
        ]
      : []),
    {
      label: "보기",
      submenu: [
        { role: "reload" as const, label: "새로 고침" },
        { role: "forceReload" as const, label: "강제 새로 고침" },
        { type: "separator" as const },
        { role: "zoomIn" as const, label: "확대" },
        { role: "zoomOut" as const, label: "축소" },
        { role: "resetZoom" as const, label: "실제 크기" },
        { type: "separator" as const },
        { role: "togglefullscreen" as const, label: "전체 화면" },
        ...(process.platform === "darwin" || process.platform === "win32" ? [
          { type: "separator" as const },
          { label: "창 투명도", submenu: [
            ...[100, 80, 60, 40, 20].map((percent) => ({ label: `${percent}%`, click: () => setWindowOpacityFromMenu(percent / 100) })),
            { type: "separator" as const },
            { label: "불투명 창으로 복원", accelerator: DESKTOP_WINDOW_OPACITY_RESET_SHORTCUT, click: restoreWindowOpacity },
          ] },
        ] : []),
      ],
    },
    {
      label: "도움말",
      submenu: [
        updateItem,
        {
          label: "툰스튜디오 웹사이트 열기",
          click: (): void => {
            void shell.openExternal(DESKTOP_WEB_APP_URL);
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function registerIpc(): void {
  ipcMain.handle("desktop:get-window-opacity", (event) => readDesktopWindowOpacity(windowOpacityHost, event));
  ipcMain.handle("desktop:set-window-opacity", (event, opacity: unknown) => setDesktopWindowOpacity(windowOpacityHost, event, opacity));
  ipcMain.handle("desktop:app-version", () => app.getVersion());
  ipcMain.handle("desktop:reload-app", () => {
    if (mainWindow) void mainWindow.loadURL(webAppUrl());
  });
  ipcMain.handle("desktop:check-for-updates", () => checkForUpdates());
  ipcMain.handle("desktop:quit-and-install", () => {
    autoUpdater.quitAndInstall();
  });
}

void app.whenReady().then(() => {
  const steamworks = new SteamworksClient(detectSteamRuntime());
  if (steamworks.status().runningUnderSteam) {
    console.info(
      `Steam 클라이언트에서 실행 중입니다 (App ID: ${steamworks.status().appId})`,
    );
  }
  if (process.platform === "darwin" || process.platform === "win32") {
    try {
      app.setAsDefaultProtocolClient(DESKTOP_PROTOCOL);
    } catch {
      // 이미 등록됐거나 권한이 없으면 무시하고 계속 실행한다.
    }
  }
  registerIpc();
  buildMenu();
  mainWindow = createWindow();
  if ((process.platform === "darwin" || process.platform === "win32")
    && !globalShortcut.register(DESKTOP_WINDOW_OPACITY_RESET_SHORTCUT, restoreWindowOpacity)) {
    console.warn("창 투명도 복원 단축키를 등록하지 못했습니다. 보기 메뉴에서 복원할 수 있습니다.");
  }
  setupAutoUpdater();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("second-instance", (_event, argv) => {
  const link = argv.find((argument) => isDesktopDeepLink(argument));
  if (link) handleDeepLink(link);
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("open-url", (event, url) => {
  event.preventDefault();
  handleDeepLink(url);
});

app.on("before-quit", () => {
  if (updateCheckTimer) clearTimeout(updateCheckTimer);
  globalShortcut.unregister(DESKTOP_WINDOW_OPACITY_RESET_SHORTCUT);
});

// Windows 첫 실행 때 전달된 딥링크를 창이 생긴 뒤 처리한다.
const firstLaunchLink = process.argv.find((argument) =>
  isDesktopDeepLink(argument),
);
if (firstLaunchLink) pendingDeepLinks.push(firstLaunchLink);
