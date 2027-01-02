import { isValidAdminMe, type AdminMe } from "@toonstudio/contracts/admin-me";
import { createContext, createElement, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { useSession } from "../auth/admin-session";

import { adminFetch, type AdminApiError } from "./admin-console-client";

export type AdminGate =
  | { kind: "loading" }
  | { kind: "guest" }
  | { kind: "forbidden" }
  | { kind: "error"; message: string; retry?: () => void }
  | { kind: "admin"; me: AdminMe };

export interface AdminGateState {
  gate: AdminGate;
  uid: string | undefined;
}

const AdminGateOverrideContext = createContext<AdminGateState | null>(null);

export function AdminGateOverrideProvider({
  value,
  children,
}: {
  value: AdminGateState;
  children: ReactNode;
}) {
  return createElement(AdminGateOverrideContext.Provider, { value }, children);
}

export function useAdminGate(): AdminGateState {
  const override = useContext(AdminGateOverrideContext);
  const { data: session, ready, status, error: sessionError, update } = useSession();
  const uid = session?.user?.id;
  const [gate, setGate] = useState<AdminGate>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const retrySession = useCallback(() => { void update(); }, [update]);

  useEffect(() => {
    if (override) return;
    // 브라우저 캐시는 아직 확인된 세션이 아니다. 세션 확인이 먼저 끝나야
    // 같은 계정을 갱신하며 이전 리비전의 권한 조회를 취소하는 경합이 없다.
    if (!ready) {
      setGate({ kind: "loading" });
      return;
    }
    if (sessionError) {
      setGate({ kind: "error", message: sessionError, retry: retrySession });
      return;
    }
    if (status === "unauthenticated") {
      setGate({ kind: "guest" });
      return;
    }
    if (status !== "authenticated" || !uid) {
      setGate({ kind: "loading" });
      return;
    }
    return startAdminMeCheck(uid, setGate, retry);
  }, [attempt, override, ready, retry, retrySession, session, sessionError, status, uid]);

  if (override) return override;
  // Never expose the previously verified console while identity is being refreshed.
  if (!ready) return { gate: { kind: "loading" }, uid };
  if (sessionError) return { gate: { kind: "error", message: sessionError, retry: retrySession }, uid };
  return { gate, uid };
}

/** Only the server-verified administrator may edit global or financial settings. */
export function useAdminMutationAllowed(uid: string): boolean {
  const { gate, uid: verifiedUid } = useAdminGate();
  return gate.kind === "admin" && gate.me.role === "admin" && gate.me.id === uid && verifiedUid === uid;
}

/** A committed authority epoch prevents an old response updating a new actor's UI. */
export function useAdminMutationEpoch(uid: string) {
  const canWrite = useAdminMutationAllowed(uid);
  const epoch = useRef<{ uid: string } | null>(null);
  useLayoutEffect(() => {
    epoch.current = canWrite ? { uid } : null;
    return () => { epoch.current = null; };
  }, [canWrite, uid]);
  return { canWrite, epoch };
}

function startAdminMeCheck(
  uid: string,
  setGate: React.Dispatch<React.SetStateAction<AdminGate>>,
  retry: () => void,
): () => void {
  let alive = true;
  setGate({ kind: "loading" });
  adminFetch<AdminMe>("/me", uid)
    .then((me) => {
      if (!alive) return;
      setGate(isValidAdminMe(me) ? { kind: "admin", me } : { kind: "forbidden" });
    })
    .catch((error: AdminApiError) => {
      if (!alive) return;
      setGate(
        error.status === 401 || error.status === 403
          ? { kind: "forbidden" }
          : { kind: "error", message: error.message, retry },
      );
    });
  return () => {
    alive = false;
  };
}

export type ToastType = "success" | "error" | "info" | "warning";

export interface ToastMessage {
  id: string;
  type: ToastType;
  title: string;
  message?: string;
}

export interface ToastContextValue {
  showToast: (title: string, message?: string, type?: ToastType) => void;
}

export const ToastContext = createContext<ToastContextValue>({ showToast: () => {} });

export const useAdminToast = () => useContext(ToastContext);
