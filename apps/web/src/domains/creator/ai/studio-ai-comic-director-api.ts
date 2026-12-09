import {
  hydrateStudioAiComicDirectorSession,
  type StudioAiComicDirectorApproval,
  type StudioAiComicDirectorJob,
  type StudioAiComicDirectorSessionDocument,
  type StudioAiVisualBibleDocument,
} from "./studio-ai-comic-director-session";
import { aiErrorText } from "./studio-ai-error-i18n-t4t5";

import { withCsrfProtection } from "@/shared/lib/csrf";
import { useApp } from "@/shared/lib/store";
import type { StudioAiVisualBiblePublicationRequest, StudioAiVisualBiblePublicationResponse } from "@toonstudio/contracts/studio-ai-comic-director-publication";

export type StudioAiComicDirectorApiResult<T> =
  | { readonly ok: true; readonly data: T }
  | {
      readonly ok: false;
      readonly code:
        | "not_authenticated"
        | "conflict"
        | "not_found"
        | "network_error"
        | "http_error"
        | "parse_error";
      readonly message: string;
      readonly currentRevision?: number;
    };

export interface StudioAiComicDirectorApiClient {
  knownSessionRevision(sessionId: string): number | undefined;
  createSession(
    session: StudioAiComicDirectorSessionDocument,
  ): Promise<StudioAiComicDirectorApiResult<StudioAiComicDirectorSessionDocument>>;
  getSession(
    sessionId: string,
  ): Promise<StudioAiComicDirectorApiResult<StudioAiComicDirectorSessionDocument>>;
  updateSession(
    session: StudioAiComicDirectorSessionDocument,
    previousRevision: number,
  ): Promise<StudioAiComicDirectorApiResult<StudioAiComicDirectorSessionDocument>>;
  publishVisualBibleRevision(
    sessionId: string,
    bible: StudioAiVisualBibleDocument,
    expectedSessionRevision: number,
  ): Promise<StudioAiComicDirectorApiResult<{ readonly bible: StudioAiVisualBibleDocument; readonly session: StudioAiComicDirectorSessionDocument }>>;
  createJob(
    sessionId: string,
    input: {
      readonly operationId: string;
      readonly kind: StudioAiComicDirectorJob["kind"];
      readonly progressTotal: number;
      readonly payload?: Readonly<Record<string, unknown>>;
    },
  ): Promise<StudioAiComicDirectorApiResult<StudioAiComicDirectorJob>>;
  updateJob(
    sessionId: string,
    jobId: string,
    patch: Partial<StudioAiComicDirectorJob> & {
      readonly eventType?: string;
      readonly eventPayload?: Readonly<Record<string, unknown>>;
    },
  ): Promise<StudioAiComicDirectorApiResult<StudioAiComicDirectorJob>>;
  createArtifact(
    sessionId: string,
    input: Readonly<Record<string, unknown>>,
  ): Promise<StudioAiComicDirectorApiResult<Readonly<Record<string, unknown>>>>;
  createApproval(
    sessionId: string,
    expectedRevision: number,
    candidateDigest: string,
  ): Promise<StudioAiComicDirectorApiResult<StudioAiComicDirectorApproval>>;
}

interface ServerSessionRecord {
  readonly id: string;
  readonly workId: string | null;
  readonly remixSourceWorkId: string | null;
  readonly title: string;
  readonly stage: StudioAiComicDirectorSessionDocument["stage"];
  readonly status: StudioAiComicDirectorSessionDocument["status"];
  readonly revision: number;
  readonly baseDocumentRevision: string | null;
  readonly payload: Record<string, unknown>;
  readonly updatedAt: string;
}

interface ServerVisualBibleRevision {
  readonly id: string;
  readonly revision: number;
  readonly status: StudioAiVisualBibleDocument["status"];
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
}

interface ServerSessionBundle {
  readonly session: ServerSessionRecord;
  readonly visualBibleRevisions?: readonly ServerVisualBibleRevision[];
  readonly jobs?: readonly StudioAiComicDirectorJob[];
  readonly approval?: StudioAiComicDirectorApproval | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function serverMessage(value: unknown, fallback: string): string {
  const body = record(value);
  if (!body) return fallback;
  const message = body.message;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message)) {
    const text = message
      .filter((item): item is string => typeof item === "string")
      .join(" ");
    if (text) return text;
  }
  return fallback;
}

function sessionFromServer(
  bundle: ServerSessionBundle,
): StudioAiComicDirectorApiResult<StudioAiComicDirectorSessionDocument> {
  const sourcePayload = record(bundle.session.payload) ?? {};
  const local = hydrateStudioAiComicDirectorSession({
    version: 1,
    id: bundle.session.id,
    workId: bundle.session.workId,
    remixSourceWorkId: bundle.session.remixSourceWorkId,
    title: bundle.session.title,
    entrySource: sourcePayload.entrySource,
    stage: bundle.session.stage,
    status: bundle.session.status,
    revision: bundle.session.revision,
    baseDocumentRevision: bundle.session.baseDocumentRevision,
    storyText: sourcePayload.storyText,
    characterDescription: sourcePayload.characterDescription, creationSettings: sourcePayload.creationSettings, planningProvenance: sourcePayload.planningProvenance,
    previousEpisodeContext: sourcePayload.previousEpisodeContext, cover: sourcePayload.cover, imageReferences: sourcePayload.imageReferences, worldSelection: sourcePayload.worldSelection,
    scenes: sourcePayload.scenes,
    visualBible:
      sourcePayload.visualBible
      ?? bundle.visualBibleRevisions?.[0]?.payload,
    automation: sourcePayload.automation,
    jobs: bundle.jobs ?? sourcePayload.jobs,
    approval: bundle.approval ?? sourcePayload.approval,
    updatedAt: bundle.session.updatedAt,
  });
  return local ? { ok: true, data: local } : { ok: false, code: "parse_error", message: aiErrorText("studio.aiError.comicApi.savedContextUnparseable", "저장된 콘티 문맥을 읽지 못했어요. 현재 기기의 초안을 보존했어요.") };
}

function sessionPayload(session: StudioAiComicDirectorSessionDocument) {
  return {
    entrySource: session.entrySource,
    storyText: session.storyText,
    characterDescription: session.characterDescription, creationSettings: session.creationSettings, planningProvenance: session.planningProvenance,
    previousEpisodeContext: session.previousEpisodeContext, cover: session.cover, imageReferences: session.imageReferences, worldSelection: session.worldSelection,
    scenes: session.scenes,
    visualBible: session.visualBible,
    automation: session.automation,
  };
}

export function createStudioAiComicDirectorApiClient(input: {
  /** Signed ToonStudio session token accepted through x-user-id. */
  readonly sessionToken?: string | null;
  readonly baseUrl?: string;
  readonly fetchImpl?: typeof fetch;
} = {}): StudioAiComicDirectorApiClient {
  const baseUrl = (input.baseUrl ?? "/api/studio-ai/comic-director").replace(/\/$/u, "");
  const fetchImpl = input.fetchImpl ?? globalThis.fetch.bind(globalThis);
  // Local edits can advance the client session revision several times before one cloud save. Keep
  // the last acknowledged server revision separately so optimistic locking never compares against
  // a client-only revision.
  const remoteRevisions = new Map<string, number>();

  async function request<T>(
    path: string,
    init: RequestInit = {},
  ): Promise<StudioAiComicDirectorApiResult<T>> {
    const sessionToken = input.sessionToken?.trim()
      || useApp.getState().sessionToken?.trim()
      || null;
    let response: Response;
    try {
      response = await fetchImpl(
        `${baseUrl}${path}`,
        withCsrfProtection({
          credentials: "include",
          ...init,
          headers: {
            "Content-Type": "application/json",
            ...(sessionToken ? { "x-user-id": sessionToken } : {}),
            ...(init.headers ?? {}),
          },
        }),
      );
    } catch {
      return {
        ok: false,
        code: "network_error",
        message: aiErrorText("studio.aiError.comicApi.serverUnreachable", "AI 코믹 디렉터 저장 서버에 연결하지 못했어요."),
      };
    }
    if (response.status === 401) {
      return {
        ok: false,
        code: "not_authenticated",
        message: aiErrorText("studio.aiError.comicApi.loginRequired", "로그인하면 AI 코믹 디렉터 세션을 클라우드에 저장할 수 있어요."),
      };
    }
    let body: unknown;
    try {
      const text = await response.text();
      body = text ? JSON.parse(text) : null;
    } catch {
      return {
        ok: false,
        code: "parse_error",
        message: aiErrorText("studio.aiError.comicApi.responseUnparseable", "AI 코믹 디렉터 서버 응답을 해석하지 못했어요."),
      };
    }
    if (!response.ok) {
      const parsed = record(body);
      return {
        ok: false,
        code:
          response.status === 409
            ? "conflict"
            : response.status === 404
              ? "not_found"
              : "http_error",
        message: serverMessage(
          body,
          aiErrorText("studio.aiError.comicApi.requestFailedWithStatus", { status: response.status }, "요청이 실패했어요 (HTTP {status})."),
        ),
        ...(typeof parsed?.currentRevision === "number"
          ? { currentRevision: parsed.currentRevision }
          : {}),
      };
    }
    return { ok: true, data: body as T };
  }

  return {
    knownSessionRevision: sessionId => remoteRevisions.get(sessionId),
    async createSession(session) {
      const result = await request<ServerSessionRecord>("/sessions", {
        method: "POST",
        body: JSON.stringify({
          id: session.id,
          workId: session.workId,
          remixSourceWorkId: session.remixSourceWorkId,
          title: session.title,
          stage: session.stage,
          status: session.status,
          baseDocumentRevision: session.baseDocumentRevision,
          payload: sessionPayload(session),
        }),
      });
      if (!result.ok) return result;
      remoteRevisions.set(result.data.id, result.data.revision);
      return sessionFromServer({ session: result.data });
    },

    async getSession(sessionId) {
      const result = await request<ServerSessionBundle>(
        `/sessions/${encodeURIComponent(sessionId)}`,
      );
      if (!result.ok) return result;
      remoteRevisions.set(sessionId, result.data.session.revision);
      return sessionFromServer(result.data);
    },

    async updateSession(session, previousRevision) {
      const expectedRevision = remoteRevisions.get(session.id) ?? previousRevision;
      const result = await request<ServerSessionRecord>(
        `/sessions/${encodeURIComponent(session.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            expectedRevision,
            title: session.title,
            stage: session.stage,
            status: session.status,
            baseDocumentRevision: session.baseDocumentRevision,
            payload: sessionPayload(session),
          }),
        },
      );
      if (!result.ok) return result;
      remoteRevisions.set(session.id, result.data.revision);
      return sessionFromServer({ session: result.data });
    },

    async publishVisualBibleRevision(sessionId, bible, previousRevision) {
      const expectedSessionRevision = previousRevision;
      const body: StudioAiVisualBiblePublicationRequest<StudioAiVisualBibleDocument> = { expectedSessionRevision, status: bible.status, payload: bible };
      const result = await request<StudioAiVisualBiblePublicationResponse<Record<string, unknown>, ServerSessionRecord>>(
        `/sessions/${encodeURIComponent(sessionId)}/visual-bible`,
        {
          method: "POST",
          body: JSON.stringify(body),
        },
      );
      if (!result.ok) return result;
      if (!record(result.data.session) || result.data.session.id !== sessionId) return { ok: false, code: "parse_error", message: aiErrorText("studio.aiError.comicApi.savedBibleVersionUnverified", "작품 기준의 저장 버전을 확인하지 못했어요.") };
      const restored = sessionFromServer({ session: result.data.session });
      if (!restored.ok) return restored;
      remoteRevisions.set(sessionId, restored.data.revision);
      return { ok: true, data: { bible: restored.data.visualBible, session: restored.data } };
    },

    createJob(sessionId, job) {
      return request<StudioAiComicDirectorJob>(
        `/sessions/${encodeURIComponent(sessionId)}/jobs`,
        { method: "POST", body: JSON.stringify(job) },
      );
    },

    updateJob(sessionId, jobId, patch) {
      return request<StudioAiComicDirectorJob>(
        `/sessions/${encodeURIComponent(sessionId)}/jobs/${encodeURIComponent(jobId)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            status: patch.status,
            progressDone: patch.progressDone,
            progressTotal: patch.progressTotal,
            result: patch.result,
            error: patch.error,
            leaseMs:
              patch.status === "running"
                ? 120_000
                : patch.status
                  ? null
                  : undefined,
            eventType: patch.eventType,
            eventPayload: patch.eventPayload,
          }),
        },
      );
    },

    createArtifact(sessionId, artifact) {
      return request<Readonly<Record<string, unknown>>>(
        `/sessions/${encodeURIComponent(sessionId)}/artifacts`,
        { method: "POST", body: JSON.stringify(artifact) },
      );
    },

    createApproval(sessionId, expectedRevision, candidateDigest) {
      return request<StudioAiComicDirectorApproval>(
        `/sessions/${encodeURIComponent(sessionId)}/approval`,
        {
          method: "POST",
          body: JSON.stringify({
            expectedRevision: remoteRevisions.get(sessionId) ?? expectedRevision,
            candidateDigest,
            payload: { source: "studio-ai-comic-director" },
          }),
        },
      );
    },
  };
}
