import {
  COMIC_WORLD_SERVER_PATH, StudioComicWorldSnapshotSchema, SaveStudioComicWorldSchema,
  type StudioComicWorldDocument, type StudioComicWorldSnapshot,
} from "@toonstudio/contracts/studio-comic-world";

import { apiPath } from "@/platform/api";
import { withCsrfProtection } from "@/shared/lib/csrf";

export class StudioComicWorldSyncError extends Error {
  constructor(readonly kind: "network" | "auth" | "invalid" | "conflict", readonly latest?: StudioComicWorldSnapshot) {
    super(kind === "auth" ? "계정 인증이 바뀌었어요. 현재 계정에서 다시 열어 주세요."
      : kind === "invalid" ? "세계관 자료의 형식과 용량을 확인해 주세요."
        : kind === "conflict" ? "다른 기기의 세계관 변경이 있어요. 두 저장본을 비교해 주세요."
          : "세계관 서버에 연결하지 못했어요. 기기 초안을 보존했어요.");
    this.name = "StudioComicWorldSyncError";
  }
}

export interface StudioComicWorldTransport {
  get(signal: AbortSignal): Promise<StudioComicWorldSnapshot>;
  save(baseRevision: number, document: StudioComicWorldDocument, signal: AbortSignal): Promise<StudioComicWorldSnapshot>;
}

export function createStudioComicWorldTransport(ownerId: string, sessionToken?: string | null): StudioComicWorldTransport {
  async function request(signal: AbortSignal, body?: unknown): Promise<StudioComicWorldSnapshot> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(abort, 30_000);
    try {
      const response = await fetch(apiPath(COMIC_WORLD_SERVER_PATH), withCsrfProtection({
        method: body === undefined ? "GET" : "PUT", credentials: "include", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", ...(sessionToken ? { "x-user-id": sessionToken } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }));
      if (controller.signal.aborted) throw new StudioComicWorldSyncError("network");
      if (response.status === 401 || response.status === 403) throw new StudioComicWorldSyncError("auth");
      const payload: unknown = await response.json();
      if (controller.signal.aborted) throw new StudioComicWorldSyncError("network");
      if (response.status === 409 && payload && typeof payload === "object" && "latest" in payload) {
        const latest = StudioComicWorldSnapshotSchema.safeParse(payload.latest);
        if (latest.success && latest.data.ownerId === ownerId) throw new StudioComicWorldSyncError("conflict", latest.data);
        throw new StudioComicWorldSyncError("invalid");
      }
      if (!response.ok) throw new StudioComicWorldSyncError(response.status === 400 || response.status === 413 ? "invalid" : "network");
      const parsed = StudioComicWorldSnapshotSchema.safeParse(payload);
      if (!parsed.success) throw new StudioComicWorldSyncError("invalid");
      if (parsed.data.ownerId !== ownerId) throw new StudioComicWorldSyncError("auth");
      return parsed.data;
    } catch (cause) {
      if (cause instanceof StudioComicWorldSyncError) throw cause;
      throw new StudioComicWorldSyncError("network");
    } finally { clearTimeout(timer); signal.removeEventListener("abort", abort); }
  }
  return { get: signal => request(signal), save: (baseRevision, document, signal) => {
    const body = SaveStudioComicWorldSchema.safeParse({ expectedOwnerId: ownerId, baseRevision, document });
    if (!body.success) return Promise.reject(new StudioComicWorldSyncError("invalid"));
    return request(signal, body.data);
  } };
}
