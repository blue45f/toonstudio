import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { adminFetch, type AdminApiError, type AdminMe } from "./admin-client";

import { useSession } from "@/domains/auth/public/session/auth-session-store";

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

const VALID_ADMIN_ROLES = new Set(["admin", "operator"]);

function isValidAdminMe(value: unknown): value is AdminMe {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<AdminMe>;
  return (
    typeof candidate.id === "string"
    && candidate.id.trim().length > 0
    && typeof candidate.role === "string"
    && VALID_ADMIN_ROLES.has(candidate.role.toLowerCase())
  );
}

const AdminGateOverrideContext = createContext<AdminGateState | null>(null);

/**
 * Reuses an already verified gate inside the routed Admin shell. Legacy member
 * and community pages continue to work standalone, but no longer repeat the
 * database-backed `/admin/me` check when embedded in AdminRouter.
 */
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
  const { data: session, status } = useSession();
  const uid = session?.user?.id;
  const [gate, setGate] = useState<AdminGate>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setAttempt((value) => value + 1);
  }, []);

  useEffect(() => {
    if (override) return;
    if (status === "unauthenticated") {
      setGate({ kind: "guest" });
      return;
    }
    if (status !== "authenticated" || !uid) {
      setGate({ kind: "loading" });
      return;
    }

    let alive = true;
    setGate({ kind: "loading" });
    adminFetch<AdminMe>("/me", uid)
      .then((me) => {
        if (!alive) return;
        if (!isValidAdminMe(me)) {
          setGate({ kind: "forbidden" });
          return;
        }
        setGate({ kind: "admin", me });
      })
      .catch((error: AdminApiError) => {
        if (!alive) return;
        if (error.status === 401 || error.status === 403) {
          setGate({ kind: "forbidden" });
        } else {
          setGate({ kind: "error", message: error.message, retry });
        }
      });
    return () => {
      alive = false;
    };
  }, [attempt, override, retry, status, uid]);

  return override ?? { gate, uid };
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

export const ToastContext = createContext<ToastContextValue>({
  showToast: () => {},
});

export const useAdminToast = () => useContext(ToastContext);
