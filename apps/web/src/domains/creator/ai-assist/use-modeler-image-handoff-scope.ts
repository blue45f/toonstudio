import { useSyncExternalStore } from "react";
import { getAuthSessionRevision, getAuthUserId, listeners } from "@/domains/auth/public/session/auth-session-state";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useApp } from "@/shared/lib/store";
import type { ModelerImageHandoffScope } from "./modeler-image-handoff";

function subscribeRevision(notify: () => void): () => void {
  const listener = () => notify(); listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function currentModelerImageHandoffScope(projectId: string): ModelerImageHandoffScope {
  return { ownerId: getAuthUserId() ?? "local", projectId, authGeneration: useApp.getState().authGeneration, authSessionRevision: getAuthSessionRevision() };
}

export function useModelerImageHandoffScope(projectId: string): ModelerImageHandoffScope {
  const ownerId = useAuthActorId() ?? "local";
  const authGeneration = useApp((state) => state.authGeneration);
  const authSessionRevision = useSyncExternalStore(subscribeRevision, getAuthSessionRevision, () => 0);
  return { ownerId, projectId, authGeneration, authSessionRevision };
}
