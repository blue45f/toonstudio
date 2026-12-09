import { useEffect, useMemo, useRef, useState } from "react";
import type { StudioComicWorldDocument } from "@toonstudio/contracts/studio-comic-world";

import { useApp } from "@/shared/lib/store";
import { studioComicAuthScopeIsCurrent } from "../studio-comic-auth-scope";
import { browserStudioComicWorldStore } from "./studio-comic-world-store";
import { initialStudioComicWorldState, StudioComicWorldSyncSession, type StudioComicWorldState } from "./studio-comic-world-sync";
import { createStudioComicWorldTransport } from "./studio-comic-world-transport";

export interface StudioComicWorldLibraryController {
  readonly state: StudioComicWorldState;
  saveDocument(next: StudioComicWorldDocument, expectedLocalRevision: number): Promise<void>;
  sync(): Promise<void>;
  retry(): Promise<void>;
  resolveConflict(choice: "local" | "server"): Promise<void>;
  resolveDeviceConflict(choice: "local" | "device"): Promise<void>;
}

export function useStudioComicWorldLibrary(): StudioComicWorldLibraryController {
  const ownerId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const [view, setView] = useState<{ scope: object; state: StudioComicWorldState } | null>(null);
  const scope = useMemo(() => ({ userId: ownerId, authGeneration, sessionToken }), [ownerId, authGeneration, sessionToken]);
  const active = useRef<{ scope: object; controller: StudioComicWorldSyncSession } | null>(null);
  useEffect(() => {
    const controller = new StudioComicWorldSyncSession({
      ownerId, store: browserStudioComicWorldStore,
      transport: ownerId === null ? null : createStudioComicWorldTransport(ownerId, sessionToken),
      isCurrent: () => studioComicAuthScopeIsCurrent(scope),
      onChange: state => setView({ scope, state }),
    });
    active.current = { scope, controller };
    void controller.initialize();
    return () => { controller.dispose(); if (active.current?.controller === controller) active.current = null; };
  }, [ownerId, scope, sessionToken]);
  function current() {
    if (active.current?.scope !== scope || !studioComicAuthScopeIsCurrent(scope)) throw new Error("자료실을 불러오는 중이거나 계정이 바뀌었어요.");
    return active.current.controller;
  }
  async function sync() {
    await current().sync();
    if (current().getState().status === "pending") await current().sync();
    const saved = current().getState();
    if (saved.ownerId !== null && (saved.dirty || saved.localError || saved.conflict || saved.deviceConflict || saved.status === "error")) {
      throw new Error(saved.error ?? "계정 저장이 끝나지 않았어요. 입력을 보존했으니 저장을 다시 시도해 주세요.");
    }
  }
  return { state: view?.scope === scope ? view.state : initialStudioComicWorldState(ownerId),
    saveDocument: async (next, expected) => current().saveDocument(next, expected), sync,
    retry: async () => current().retry(), resolveConflict: async choice => current().resolveConflict(choice),
    resolveDeviceConflict: async choice => current().resolveDeviceConflict(choice) };
}
