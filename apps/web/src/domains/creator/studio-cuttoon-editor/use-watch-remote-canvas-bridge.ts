import { useEffect, useRef } from "react";

const WATCH_REMOTE_CHANNEL_NAME = "toonstudio:watch-remote:v1";
const WATCH_REMOTE_COMMAND_STORAGE_KEY = "toonstudio:watch-remote-command";

interface WatchRemotePayload {
  readonly action?: string;
}

export interface WatchRemoteCanvasHandlers {
  readonly undo: () => void;
  readonly save: () => void;
  readonly togglePalette: () => void;
  readonly announce?: (message: string) => void;
}

function dispatchCommand(payload: unknown, handlers: WatchRemoteCanvasHandlers): void {
  if (!payload || typeof payload !== "object") return;
  const action = (payload as WatchRemotePayload).action;
  if (action === "undo") {
    handlers.undo();
    handlers.announce?.("워치 원격 실행 · 되돌리기");
  } else if (action === "save") {
    handlers.save();
    handlers.announce?.("워치 원격 실행 · 원고 저장");
  } else if (action === "quick-palette") {
    handlers.togglePalette();
    handlers.announce?.("워치 원격 실행 · 대표 팔레트");
  }
}

export function useWatchRemoteCanvasBridge(handlers: WatchRemoteCanvasHandlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let channel: BroadcastChannel | null = null;
    if (typeof window.BroadcastChannel === "function") {
      try {
        channel = new window.BroadcastChannel(WATCH_REMOTE_CHANNEL_NAME);
        channel.onmessage = (event) => dispatchCommand(event.data, ref.current);
      } catch {
        channel = null;
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== WATCH_REMOTE_COMMAND_STORAGE_KEY || !event.newValue) return;
      try {
        dispatchCommand(JSON.parse(event.newValue), ref.current);
      } catch {
        // ignore malformed cross-tab payload
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("storage", onStorage);
      try {
        channel?.close();
      } catch {
        // ignore close errors
      }
    };
  }, []);
}
