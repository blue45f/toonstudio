import {
  isCsrfProtectedMethod,
  TOONSPECTRUM_CSRF_HEADER,
  TOONSPECTRUM_CSRF_HEADER_VALUE,
} from "@toonstudio/contracts/security/csrf";
import { useEffect, useState } from "react";

import { getAuthSessionRevision, persistSession } from "../auth/admin-session";

import {
  createHttpClient,
  HTTPError,
  TimeoutError,
  type HttpClientOptions,
  type HttpResponsePromise,
} from "./http-client";

export class AppApiError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null, cause?: unknown) {
    super(message, { cause });
    this.name = "AppApiError";
    this.status = status;
  }
}

export class NotFoundError extends Error {
  constructor() {
    super("not-found");
    this.name = "NotFoundError";
  }
}

export class ReadRequestScope {
  private current: AbortController | null = null;

  begin(): Readonly<{ signal: AbortSignal; isCurrent: () => boolean }> {
    this.cancel();
    const controller = new AbortController();
    this.current = controller;
    return {
      signal: controller.signal,
      isCurrent: () => this.current === controller && !controller.signal.aborted,
    };
  }

  cancel(): void {
    const previous = this.current;
    this.current = null;
    previous?.abort();
  }
}

function apiBase(): string {
  const env = import.meta.env?.VITE_API_BASE?.trim().replace(/\/+$/u, "");
  return env || "";
}

export function apiPath(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  const rooted = /^\/api(?:$|[/?#])/u.test(clean) ? clean : `/api${clean}`;
  return `${apiBase()}${rooted}`;
}

function resolveBaseUrl(): string {
  return typeof window !== "undefined" && globalThis.location?.origin
    ? globalThis.location.origin
    : "http://localhost";
}

function extractMessageField(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as { message?: unknown; error?: unknown };
  if (typeof record.message === "string" && record.message.trim()) return record.message.trim();
  if (Array.isArray(record.message)) {
    const joined = record.message
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim())
      .join("\n");
    if (joined) return joined;
  }
  return typeof record.error === "string" && record.error.trim() ? record.error.trim() : null;
}

export function httpStatus(error: unknown): number | null {
  if (error instanceof HTTPError) return error.response.status;
  if (error instanceof AppApiError) return error.status;
  return null;
}

export async function getApiErrorMessage(error: unknown, fallback: string): Promise<string> {
  if (error instanceof HTTPError) {
    const payload = (error.data ?? (await error.response.clone().json().catch(() => null))) as unknown;
    return extractMessageField(payload) ?? fallback;
  }
  if (error instanceof TimeoutError) return "서버 응답 시간이 초과됐어요. 잠시 후 다시 시도해 주세요.";
  if (error instanceof AppApiError && error.message) return error.message;
  if (error instanceof Error && error.message && error.name !== "TypeError") return error.message;
  return fallback;
}

export async function toAppApiError(error: unknown, fallback: string): Promise<AppApiError> {
  if (error instanceof AppApiError) return error;
  const message = await getApiErrorMessage(error, fallback);
  return new AppApiError(message, httpStatus(error), error);
}

const requestAuthRevisions = new WeakMap<object, number>();

const client = createHttpClient({
  baseUrl: resolveBaseUrl(),
  cache: "no-store",
  credentials: "include",
  timeout: false,
  retry: 0,
  hooks: {
    beforeRequest: [
      ({ request, options }) => {
        requestAuthRevisions.set(options.context, getAuthSessionRevision());
        if (isCsrfProtectedMethod(request.method)) {
          request.headers.set(TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE);
        }
      },
    ],
    afterResponse: [
      ({ response, options }) => {
        if (response.status === 401 && requestAuthRevisions.get(options.context) === getAuthSessionRevision()) {
          persistSession(null);
        }
      },
    ],
  },
});

async function parseJsonOrThrow<T>(promise: HttpResponsePromise): Promise<T> {
  const response = await promise;
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text.trim() ? JSON.parse(text) : undefined) as T;
}

export type ApiOptions = Omit<HttpClientOptions, "method" | "json" | "body"> & {
  params?: Record<string, string | number | boolean | null | undefined>;
};

function toOptions(opts?: ApiOptions): HttpClientOptions {
  if (!opts) return {};
  const { params, ...rest } = opts;
  if (!params) return rest;
  const searchParams = Object.fromEntries(
    Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null && value !== "")
      .map(([key, value]) => [key, String(value)]),
  );
  return { ...rest, searchParams };
}

function writeOptions(options?: ApiOptions): HttpClientOptions {
  return { timeout: 75_000, totalTimeout: 90_000, ...toOptions(options), retry: 0 };
}

export const api = {
  raw: client,
  get: <T>(path: string, options?: ApiOptions): Promise<T> =>
    parseJsonOrThrow<T>(client.get(apiPath(path), { timeout: 12_000, totalTimeout: 30_000, ...toOptions(options) })),
  post: <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
    parseJsonOrThrow<T>(client.post(apiPath(path), { ...writeOptions(options), json: body })),
  patch: <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
    parseJsonOrThrow<T>(client.patch(apiPath(path), { ...writeOptions(options), json: body })),
  put: <T>(path: string, body?: unknown, options?: ApiOptions): Promise<T> =>
    parseJsonOrThrow<T>(client.put(apiPath(path), { ...writeOptions(options), json: body })),
  delete: <T = void>(path: string, options?: ApiOptions): Promise<T> =>
    parseJsonOrThrow<T>(client.delete(apiPath(path), writeOptions(options))),
};

export { HTTPError, toAppApiError as toApiError };

export type RemoteDataPhase = "idle" | "loading" | "success" | "empty" | "stale" | "error" | "not-found";

export function useApiResource<T>(url: string | null, errorMessage: string, identityKey = "", externalReloadKey = 0) {
  const [reloadToken, setReloadToken] = useState(0);
  const [state, setState] = useState<{ phase: RemoteDataPhase; data: T | null; error: string | null; key: string }>({
    phase: url ? "loading" : "idle",
    data: null,
    error: null,
    key: `${url ?? ""}::${identityKey}`,
  });

  useEffect(() => {
    const scopeKey = `${url ?? ""}::${identityKey}`;
    if (!url) {
      setState({ phase: "idle", data: null, error: null, key: scopeKey });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({ phase: "loading", data: prev.key === scopeKey ? prev.data : null, error: null, key: scopeKey }));
    void fetchWebResource<T>(url, errorMessage, controller.signal, scopeKey, setState);
    return () => controller.abort();
  }, [errorMessage, externalReloadKey, identityKey, reloadToken, url]);

  const currentKey = `${url ?? ""}::${identityKey}`;
  const visible = state.key === currentKey ? state : { phase: "loading" as const, data: null, error: null };
  return {
    data: visible.data,
    state: visible.phase,
    loading: visible.phase === "loading",
    error: visible.error,
    appError: visible.error ? new AppApiError(visible.error) : null,
    notFound: visible.phase === "not-found",
    stale: visible.phase === "stale",
    staleSavedAt: null as number | null,
    staleError: null as string | null,
    reload: () => setReloadToken((value) => value + 1),
  };
}

async function fetchWebResource<T>(
  url: string,
  errorMessage: string,
  signal: AbortSignal,
  key: string,
  setState: React.Dispatch<React.SetStateAction<{ phase: RemoteDataPhase; data: T | null; error: string | null; key: string }>>,
): Promise<void> {
  try {
    const data = await api.get<T>(url, { signal });
    if (signal.aborted) return;
    const isEmpty = data == null || (Array.isArray(data) && data.length === 0);
    setState({ phase: isEmpty ? "empty" : "success", data, error: null, key });
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
    const status = httpStatus(error);
    if (status === 404) {
      setState({ phase: "not-found", data: null, error: null, key });
      return;
    }
    const message = await getApiErrorMessage(error, errorMessage);
    setState((prev) =>
      prev.key === key && prev.data !== null
        ? { phase: "stale", data: prev.data, error: null, key }
        : { phase: "error", data: null, error: message, key },
    );
  }
}
