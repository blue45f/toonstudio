import { useApp } from "@/shared/lib/store";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import type { StudioComicEditorContext } from "./studio-comic-session-context";

/** 늦게 남은 미리보기가 다른 계정·작품의 새 요청에 쓰이지 않도록 실행 직전에 확인한다. */
export function studioComicEditorContextIsCurrent(context?: StudioComicEditorContext): boolean {
  if (!context) return true;
  if (typeof window === "undefined" || context.deviceSession.actorId !== useApp.getState().userId) return false;
  const route = parseStudioWorkspaceRoute(new URL(window.location.href));
  return route.valid && route.workId === context.deviceSession.workId && route.remixSourceWorkId === context.deviceSession.remixSourceWorkId;
}
