/**
 * 사용자 웹(auth 메뉴, collaboration 신고 검토 등)이 관리자 권한 확인과
 * 게이트 상태 훅을 사용할 때 거치는 최소 공개 경계.
 */
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { AdminMe } from "@toonstudio/contracts/admin-me";

import { getAuthSessionRevision } from "@/domains/auth/public/session/auth-session-state";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { api, apiPath, HTTPError } from "@/platform/api";

export type { AdminMe };
export const ADMIN_READ_TIMEOUT_MS = 30_000;
const VALID_ADMIN_ROLES = new Set(["admin", "operator"]);

export class AdminApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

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
function errorMessage(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!Array.isArray(value)) return undefined;
  const parts = value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  return parts.length ? parts.map((item) => item.trim()).join("\n") : undefined;
}

function toAdminApiError(error: HTTPError): AdminApiError {
  let message = `요청 실패 (${error.response.status})`;
  const data = error.data;
  if (data && typeof data === "object") {
    const record = data as { error?: unknown; message?: unknown };
    message = errorMessage(record.message) ?? errorMessage(record.error) ?? message;
  }
  return new AdminApiError(error.response.status, message);
}

function buildAdminHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}
async function parseAdminJson<T>(response: Response, revision: number): Promise<T> {
  if (getAuthSessionRevision() !== revision) {
    throw new DOMException("관리자 조회가 취소됐어요.", "AbortError");
  }
  const text = response.status === 204 ? "" : await response.text();
  if (!text.trim()) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new AdminApiError(502, "서버 응답을 해석하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}

export async function adminFetch<T>(path: string, _uid: string, init?: RequestInit): Promise<T> {
  const revision = getAuthSessionRevision();
  const method = (init?.method ?? "GET").toUpperCase();
  try {
    const response = await api.raw(apiPath(`/api/admin${path}`), {
      method: method as never,
      cache: "no-store",
      body: init?.body as BodyInit | null | undefined,
      headers: buildAdminHeaders(init),
      signal: init?.signal ?? undefined,
      ...(method === "GET" ? { timeout: ADMIN_READ_TIMEOUT_MS, totalTimeout: ADMIN_READ_TIMEOUT_MS } : {}),
      retry: 0,
    });
    return await parseAdminJson<T>(response, revision);
  } catch (error) {
    if (error instanceof HTTPError) throw toAdminApiError(error);
    throw error;
  }
}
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

export function AdminGateOverrideProvider({
  value,
  children,
}: {
  value: AdminGateState;
  children: ReactNode;
}) {
  return createElement(AdminGateOverrideContext.Provider, { value }, children);
}
function subscribeAdminGateCheck(
  uid: string,
  setGate: (gate: AdminGate) => void,
  retry: () => void,
): () => void {
  let alive = true;
  setGate({ kind: "loading" });
  adminFetch<AdminMe>("/me", uid)
    .then((me) => {
      if (alive) setGate(isValidAdminMe(me) ? { kind: "admin", me } : { kind: "forbidden" });
    })
    .catch((error: AdminApiError) => {
      if (!alive) return;
      if (error.status === 401 || error.status === 403) setGate({ kind: "forbidden" });
      else setGate({ kind: "error", message: error.message, retry });
    });
  return () => { alive = false; };
}

export function useAdminGate(): AdminGateState {
  const override = useContext(AdminGateOverrideContext);
  const { data: session, status } = useSession();
  const uid = session?.user?.id;
  const [gate, setGate] = useState<AdminGate>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setAttempt((value) => value + 1); }, []);

  useEffect(() => {
    if (override) return;
    if (status === "unauthenticated") { setGate({ kind: "guest" }); return; }
    if (status !== "authenticated" || !uid) { setGate({ kind: "loading" }); return; }
    return subscribeAdminGateCheck(uid, setGate, retry);
  }, [attempt, override, retry, status, uid]);

  return override ?? { gate, uid };
}
