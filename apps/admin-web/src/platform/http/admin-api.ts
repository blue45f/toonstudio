import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";

import {
  sanitizeAdminDiagnosticText,
  sanitizeAdminResponseValue,
} from "./admin-response-whitelist";

interface AdminRequestOptions {
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

export class AdminApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

export function buildAdminHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers);
  if (typeof init?.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return headers;
}

export async function requestAdminJson<T>(path: string, options: AdminRequestOptions = {}): Promise<T> {
  const hasBody = options.body !== undefined;
  const response = await fetch(path, {
    method: hasBody ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: options.signal,
    headers: hasBody
      ? {
          "Content-Type": "application/json",
          [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE,
        }
      : {},
    body: hasBody ? JSON.stringify(options.body) : undefined,
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    let rawMessage = "설정을 처리하지 못했어요. 관리자 로그인과 연결을 확인해 주세요.";
    if (payload && typeof payload === "object") {
      const { message, error } = payload as { message?: unknown; error?: unknown };
      if (typeof message === "string" && message.trim()) {
        rawMessage = message.trim();
      } else if (Array.isArray(message)) {
        const joined = message
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .map((item) => item.trim())
          .join("\n");
        if (joined) rawMessage = joined;
      } else if (typeof error === "string" && error.trim()) {
        rawMessage = error.trim();
      }
    }
    throw new AdminApiError(response.status, sanitizeAdminDiagnosticText(rawMessage));
  }
  if (!payload || typeof payload !== "object") {
    throw new AdminApiError(
      502,
      "관리자 API 응답 형식이 올바르지 않아요. API 서버 연결과 관리자 인증 상태를 확인해 주세요.",
    );
  }
  return sanitizeAdminResponseValue(payload) as T;
}

export const centsToWon = (cents: number): number =>
  Math.round((Number(cents) || 0) / 100);

export const wonToCents = (won: number): number =>
  Math.round((Number(won) || 0) * 100);

export const formatWon = (cents: number, locale = "ko-KR"): string =>
  `₩${centsToWon(cents).toLocaleString(locale)}`;

export const formatNum = (n: number, locale = "ko-KR"): string =>
  (Number(n) || 0).toLocaleString(locale);

export const formatDate = (
  value: string | null | undefined,
  locale = "ko-KR",
): string => (value ? new Date(value).toLocaleDateString(locale) : "—");
