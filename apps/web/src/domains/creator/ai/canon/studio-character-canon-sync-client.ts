import {
  CHARACTER_CANON_SERVER_PATH, CharacterCanonSnapshotSchema,
  type CharacterCanonDocument, type CharacterCanonSnapshot,
} from "@toonstudio/contracts/studio-character-canon";

import { apiPath } from "@/platform/api";
import { withCsrfProtection } from "@/shared/lib/csrf";

export type CanonSyncErrorKind = "network" | "auth" | "invalid" | "conflict";

export class CanonSyncError extends Error {
  constructor(readonly kind: CanonSyncErrorKind, readonly latest?: CharacterCanonSnapshot) {
    super(kind);
    this.name = "CanonSyncError";
  }
}

export interface CharacterCanonTransport {
  get(signal: AbortSignal): Promise<CharacterCanonSnapshot>;
  save(baseRevision: number, document: CharacterCanonDocument, signal: AbortSignal): Promise<CharacterCanonSnapshot>;
}

export function createCharacterCanonTransport(ownerId: string): CharacterCanonTransport {
  async function request(signal: AbortSignal, body?: unknown): Promise<CharacterCanonSnapshot> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 30_000);
    try {
      // 공용 apiFetch의 전역 401 로그아웃은 이전 계정의 늦은 응답에도 실행된다.
      // 이 계정 세션은 응답을 직접 판정하되 같은 API 경로·쿠키·CSRF 경계를 지킨다.
      const response = await fetch(apiPath(CHARACTER_CANON_SERVER_PATH), withCsrfProtection({
        credentials: "include", cache: "no-store",
        method: body === undefined ? "GET" : "PUT",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }));
      if (controller.signal.aborted) throw new CanonSyncError("network");
      if (response.status === 401 || response.status === 403) throw new CanonSyncError("auth");
      const payload: unknown = await response.json();
      if (controller.signal.aborted) throw new CanonSyncError("network");
      if (response.status === 409 && payload && typeof payload === "object" && "latest" in payload) {
        const latest = CharacterCanonSnapshotSchema.safeParse(payload.latest);
        if (latest.success && latest.data.ownerId === ownerId) throw new CanonSyncError("conflict", latest.data);
        throw new CanonSyncError("invalid");
      }
      if (!response.ok) throw new CanonSyncError(response.status === 400 || response.status === 413 ? "invalid" : "network");
      const parsed = CharacterCanonSnapshotSchema.safeParse(payload);
      if (!parsed.success) throw new CanonSyncError("invalid");
      if (parsed.data.ownerId !== ownerId) throw new CanonSyncError("auth");
      return parsed.data;
    } catch (error) {
      if (error instanceof CanonSyncError) throw error;
      throw new CanonSyncError("network");
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
    }
  }
  return {
    get: (signal) => request(signal),
    save: (baseRevision, document, signal) => request(signal, { expectedOwnerId: ownerId, baseRevision, document }),
  };
}
