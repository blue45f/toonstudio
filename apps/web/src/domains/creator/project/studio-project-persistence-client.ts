import {
  CharacterIdentityAnchorBibleDocumentSchema,
  StudioCandidateDecisionDocumentSchema,
  type CharacterIdentityAnchor,
  type CharacterIdentityAnchorBibleDocument,
  type StudioCandidateDecision,
  type StudioCandidateDecisionDocument,
} from "@toonstudio/contracts/studio-creation-persistence";
import {
  SceneCardDocumentSchema,
  StoryStagePipelineDocumentSchema,
  StoryStructureMapDocumentSchema,
  type SceneCardDocument,
  type StoryStagePipelineDocument,
  type StoryStructureMapDocument,
} from "@toonstudio/contracts/studio-planning-persistence";
import {
  StudioStoryContiDocumentSchema,
  StudioStoryContiImageRefSchema,
  type StudioStoryContiDocument,
  type StudioStoryContiImageRef,
} from "@toonstudio/contracts/studio-story-conti-persistence";
import {
  StudioProjectAccessSchema,
  StudioProjectMemberSchema,
  StudioProjectPermissionsSchema,
  StudioProjectRoleSchema,
  type SaveStudioProjectMember,
  type StudioProjectAccessView,
  type StudioProjectMember,
  type StudioProjectPermissions,
  type StudioProjectRole,
} from "@toonstudio/contracts/studio-project-access";
import { z } from "zod";

import { apiPath } from "@/platform/api";
import { withCsrfProtection } from "@/shared/lib/csrf";
import { idbKvGet, idbKvSet } from "@/shared/lib/idb-kv";

import {
  decodeStudioStoryContiImageDataUrl,
  encodeStudioStoryContiImageDataUrl,
  externalizeStudioStoryContiDocument,
  hasInlineStudioStoryContiImage,
  hydrateStudioStoryContiDocument,
  studioStoryContiImageDigest,
  type StudioStoryContiImageCandidate,
} from "./studio-story-conti-image-sync";

/**
 * 프로젝트 기획·생성 문서의 서버 저장 클라이언트.
 *
 * 구조 지도, 장면 카드, 단계 파이프라인, 후보 결정, 정체성 앵커 바이블을
 * 프로젝트 단위로 읽고 쓴다. 저장은 기준 리비전이 맞을 때만 반영되며,
 * 어긋나면 최신 스냅샷을 담은 conflict 오류로 알려 호출 쪽이 보관할
 * 버전을 고르게 한다. ownerId는 문서 이름공간 소유자이고 행위자는 세션이
 * 정한다. 편집·검토 멤버는 소유자 이름공간을 지정해 같은 문서를 연다.
 * 계정 없는 게스트는 이 클라이언트를 쓰지 않고 공유 링크로 검토한다.
 */

export const StudioProjectDocumentKinds = [
  "story-structure-map",
  "scene-cards",
  "story-stage-pipeline",
  "candidate-decisions",
  "identity-anchor-bible",
  "story-conti",
] as const;
export type StudioProjectDocumentKind =
  (typeof StudioProjectDocumentKinds)[number];

export interface StudioProjectDocuments {
  "story-structure-map": StoryStructureMapDocument;
  "scene-cards": SceneCardDocument;
  "story-stage-pipeline": StoryStagePipelineDocument;
  "candidate-decisions": StudioCandidateDecisionDocument;
  "identity-anchor-bible": CharacterIdentityAnchorBibleDocument;
  "story-conti": StudioStoryContiDocument;
}

export interface StudioProjectDocumentSnapshot<
  Kind extends StudioProjectDocumentKind,
> {
  readonly ownerId: string;
  readonly projectId: string;
  readonly revision: number;
  readonly document: StudioProjectDocuments[Kind];
  readonly updatedAt: string | null;
  readonly role: StudioProjectRole;
  readonly permissions: StudioProjectPermissions;
}

const DOCUMENT_SCHEMAS: {
  readonly [Kind in StudioProjectDocumentKind]: z.ZodType<
    StudioProjectDocuments[Kind]
  >;
} = {
  "story-structure-map": StoryStructureMapDocumentSchema,
  "scene-cards": SceneCardDocumentSchema,
  "story-stage-pipeline": StoryStagePipelineDocumentSchema,
  "candidate-decisions": StudioCandidateDecisionDocumentSchema,
  "identity-anchor-bible": CharacterIdentityAnchorBibleDocumentSchema,
  "story-conti": StudioStoryContiDocumentSchema,
};

function snapshotSchema<Kind extends StudioProjectDocumentKind>(kind: Kind) {
  return z
    .object({
      ownerId: z.string().min(1),
      projectId: z.string().min(1),
      revision: z.number().int().min(0),
      document: DOCUMENT_SCHEMAS[kind],
      updatedAt: z.string().nullable(),
      role: StudioProjectRoleSchema,
      permissions: StudioProjectPermissionsSchema,
    })
    .strict();
}

export type StudioProjectPersistenceErrorKind =
  | "network"
  | "auth"
  | "invalid"
  | "conflict";

export class StudioProjectPersistenceError extends Error {
  constructor(
    readonly kind: StudioProjectPersistenceErrorKind,
    readonly latest?: StudioProjectDocumentSnapshot<StudioProjectDocumentKind>,
  ) {
    super(kind);
    this.name = "StudioProjectPersistenceError";
  }
}

export interface StudioProjectPersistenceClient {
  load<Kind extends StudioProjectDocumentKind>(
    kind: Kind,
    signal?: AbortSignal,
  ): Promise<StudioProjectDocumentSnapshot<Kind>>;
  save<Kind extends StudioProjectDocumentKind>(
    kind: Kind,
    baseRevision: number,
    document: StudioProjectDocuments[Kind],
    signal?: AbortSignal,
  ): Promise<StudioProjectDocumentSnapshot<Kind>>;
}

export function studioProjectDocumentPath(
  projectId: string,
  kind: StudioProjectDocumentKind,
  ownerId?: string,
): string {
  const base = `/api/studio/projects/${encodeURIComponent(projectId)}/${kind}`;
  return ownerId ? `${base}?ownerId=${encodeURIComponent(ownerId)}` : base;
}

export type {
  SaveStudioProjectMember,
  StudioProjectAccessView,
  StudioProjectMember,
  StudioProjectPermissions,
  StudioProjectRole,
};

export function createStudioProjectPersistenceClient(input: {
  readonly ownerId: string;
  readonly projectId: string;
  readonly fetchImpl?: typeof fetch;
}): StudioProjectPersistenceClient {
  const fetchImpl = input.fetchImpl ?? fetch;

  async function request<Kind extends StudioProjectDocumentKind>(
    kind: Kind,
    signal: AbortSignal | undefined,
    body?: unknown,
  ): Promise<StudioProjectDocumentSnapshot<Kind>> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 30_000);
    try {
      const response = await fetchImpl(
        apiPath(studioProjectDocumentPath(input.projectId, kind, body === undefined ? input.ownerId : undefined)),
        withCsrfProtection({
          credentials: "include",
          cache: "no-store",
          method: body === undefined ? "GET" : "PUT",
          signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      if (controller.signal.aborted) {
        throw new StudioProjectPersistenceError("network");
      }
      if (response.status === 401 || response.status === 403) {
        throw new StudioProjectPersistenceError("auth");
      }
      const payload: unknown = await response.json();
      if (controller.signal.aborted) {
        throw new StudioProjectPersistenceError("network");
      }
      const schema = snapshotSchema(kind);
      if (
        response.status === 409 &&
        payload &&
        typeof payload === "object" &&
        "latest" in payload
      ) {
        const latest = schema.safeParse(
          (payload as { latest: unknown }).latest,
        );
        if (
          latest.success &&
          latest.data.ownerId === input.ownerId &&
          latest.data.projectId === input.projectId
        ) {
          throw new StudioProjectPersistenceError(
            "conflict",
            latest.data as StudioProjectDocumentSnapshot<StudioProjectDocumentKind>,
          );
        }
        throw new StudioProjectPersistenceError("invalid");
      }
      if (!response.ok) {
        throw new StudioProjectPersistenceError(
          response.status === 400 || response.status === 413
            ? "invalid"
            : "network",
        );
      }
      const parsed = schema.safeParse(payload);
      if (!parsed.success) {
        throw new StudioProjectPersistenceError("invalid");
      }
      if (
        parsed.data.ownerId !== input.ownerId ||
        parsed.data.projectId !== input.projectId
      ) {
        throw new StudioProjectPersistenceError("auth");
      }
      return parsed.data as StudioProjectDocumentSnapshot<Kind>;
    } catch (error) {
      if (error instanceof StudioProjectPersistenceError) throw error;
      throw new StudioProjectPersistenceError("network");
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }

  /* 기획 콘티 이미지 외부화·수화. 기기 문서는 dataUrl을 유지하고
     이 경계에서만 참조 문서로 바꾼다. */

  const contiImageCache = new Map<string, string>();
  const contiImagesBase =
    `/api/studio/projects/${encodeURIComponent(input.projectId)}/story-conti/images`;
  const ownerQuery = `?ownerId=${encodeURIComponent(input.ownerId)}`;

  function contiImageError(status: number): StudioProjectPersistenceError {
    if (status === 401 || status === 403) {
      return new StudioProjectPersistenceError("auth");
    }
    return new StudioProjectPersistenceError(
      status === 400 || status === 413 ? "invalid" : "network",
    );
  }

  async function fetchContiImageDataUrl(
    ref: StudioStoryContiImageRef,
  ): Promise<string> {
    const cached = contiImageCache.get(ref.digest);
    if (cached) return cached;
    const stored = await idbKvGet(`story-conti-image:${ref.digest}`);
    if (stored) {
      try {
        const decoded = decodeStudioStoryContiImageDataUrl(stored);
        if (
          decoded.contentType === ref.contentType
          && decoded.bytes.byteLength === ref.byteLength
          && await studioStoryContiImageDigest(decoded.bytes) === ref.digest
        ) {
          contiImageCache.set(ref.digest, stored);
          return stored;
        }
      } catch {
        // 캐시가 깨졌으면 서버에서 다시 가져온다.
      }
    }
    let response: Response;
    try {
      response = await fetchImpl(
        apiPath(
          `${contiImagesBase}/${encodeURIComponent(ref.digest)}${ownerQuery}`,
        ),
        { credentials: "include", cache: "no-store" },
      );
    } catch {
      throw new StudioProjectPersistenceError("network");
    }
    if (!response.ok) throw contiImageError(response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (
      bytes.byteLength !== ref.byteLength
      || await studioStoryContiImageDigest(bytes) !== ref.digest
    ) {
      throw new StudioProjectPersistenceError("invalid");
    }
    const dataUrl = encodeStudioStoryContiImageDataUrl(ref.contentType, bytes);
    contiImageCache.set(ref.digest, dataUrl);
    void idbKvSet(`story-conti-image:${ref.digest}`, dataUrl);
    return dataUrl;
  }

  async function uploadMissingContiImages(
    images: ReadonlyMap<string, StudioStoryContiImageCandidate>,
  ): Promise<void> {
    for (const candidate of images.values()) {
      contiImageCache.set(candidate.ref.digest, candidate.dataUrl);
      void idbKvSet(
        `story-conti-image:${candidate.ref.digest}`,
        candidate.dataUrl,
      );
    }
    if (images.size === 0) return;
    const missingDigests: string[] = [];
    const allDigests = [...images.keys()];
    for (let offset = 0; offset < allDigests.length; offset += 1_000) {
      const checkResponse = await fetchImpl(
        apiPath(`${contiImagesBase}/check${ownerQuery}`),
        withCsrfProtection({
          credentials: "include",
          cache: "no-store",
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            digests: allDigests.slice(offset, offset + 1_000),
          }),
        }),
      ).catch(() => {
        throw new StudioProjectPersistenceError("network");
      });
      if (!checkResponse.ok) throw contiImageError(checkResponse.status);
      const checkPayload: unknown = await checkResponse
        .json()
        .catch(() => null);
      const missing = z
        .object({ missingDigests: z.array(z.string()).max(4_000) })
        .safeParse(checkPayload);
      if (!missing.success) {
        throw new StudioProjectPersistenceError("invalid");
      }
      missingDigests.push(...missing.data.missingDigests);
    }
    // 중복 참조는 후보 맵에서 이미 digest당 하나로 합쳐져 있다.
    for (const digest of missingDigests) {
      const candidate = images.get(digest);
      if (!candidate) throw new StudioProjectPersistenceError("invalid");
      const form = new FormData();
      form.append(
        "file",
        new Blob([candidate.bytes as BlobPart], {
          type: candidate.ref.contentType,
        }),
        `conti-image.${candidate.ref.contentType.slice("image/".length)}`,
      );
      const uploadResponse = await fetchImpl(
        apiPath(`${contiImagesBase}${ownerQuery}`),
        withCsrfProtection({
          credentials: "include",
          cache: "no-store",
          method: "POST",
          body: form,
        }),
      ).catch(() => {
        throw new StudioProjectPersistenceError("network");
      });
      if (!uploadResponse.ok) throw contiImageError(uploadResponse.status);
      const uploadPayload: unknown = await uploadResponse
        .json()
        .catch(() => null);
      const uploaded = z
        .object({ image: StudioStoryContiImageRefSchema, created: z.boolean() })
        .safeParse(uploadPayload);
      if (!uploaded.success || uploaded.data.image.digest !== digest) {
        throw new StudioProjectPersistenceError("invalid");
      }
    }
  }

  async function hydrateContiSnapshot(
    snapshot: StudioProjectDocumentSnapshot<"story-conti">,
  ): Promise<StudioProjectDocumentSnapshot<"story-conti">> {
    return {
      ...snapshot,
      document: await hydrateStudioStoryContiDocument(
        snapshot.document,
        fetchContiImageDataUrl,
      ),
    };
  }

  return {
    load: async (kind, signal) => {
      const snapshot = await request(kind, signal);
      if (kind !== "story-conti") return snapshot;
      const conti = snapshot as StudioProjectDocumentSnapshot<"story-conti">;
      const hydrated = await hydrateContiSnapshot(conti);
      if (
        conti.permissions.writeDocuments
        && hasInlineStudioStoryContiImage(conti.document)
      ) {
        // 레거시 저장 문서의 이미지를 미리 올려 다음 저장이 참조
        // 문서로 전환되게 한다. 실패해도 읽기는 막지 않는다. 저장
        // 경계가 어차피 없는 이미지를 다시 올린다.
        void externalizeStudioStoryContiDocument(conti.document)
          .then(({ images }) => uploadMissingContiImages(images))
          .catch(() => undefined);
      }
      return hydrated as typeof snapshot;
    },
    save: async (kind, baseRevision, document, signal) => {
      if (kind !== "story-conti") {
        return request(kind, signal, {
          expectedOwnerId: input.ownerId,
          baseRevision,
          document,
        });
      }
      const { document: referenceDocument, images } =
        await externalizeStudioStoryContiDocument(
          document as StudioStoryContiDocument,
        ).catch(() => {
          throw new StudioProjectPersistenceError("invalid");
        });
      await uploadMissingContiImages(images);
      try {
        const saved = await request(kind, signal, {
          expectedOwnerId: input.ownerId,
          baseRevision,
          document: referenceDocument,
        });
        return await hydrateContiSnapshot(
          saved as StudioProjectDocumentSnapshot<"story-conti">,
        ) as typeof saved;
      } catch (error) {
        if (
          error instanceof StudioProjectPersistenceError
          && error.kind === "conflict"
          && error.latest
        ) {
          // 충돌 최신본도 수화해 넘긴다. 수화가 실패하면 충돌
          // 선택으로 넘기지 않고 동기화 오류로 멈춘다.
          const latest = await hydrateContiSnapshot(
            error.latest as StudioProjectDocumentSnapshot<"story-conti">,
          );
          throw new StudioProjectPersistenceError(
            "conflict",
            latest as StudioProjectDocumentSnapshot<StudioProjectDocumentKind>,
          );
        }
        throw error;
      }
    },
  };
}

/* 웹 모델 모양과 저장 문서 사이의 얇은 변환 */

export type StudioCandidateDecisionMap = Readonly<
  Record<string, StudioCandidateDecision>
>;

/** 후보 비교 화면의 결정 맵을 저장 문서의 한 묶음으로 바꾼다. */
export function candidateDecisionGroupFromMap(
  document: StudioCandidateDecisionDocument,
  groupId: string,
  decisions: StudioCandidateDecisionMap,
): StudioCandidateDecisionDocument {
  const groups = document.groups.filter((group) => group.groupId !== groupId);
  if (Object.keys(decisions).length > 0) {
    groups.push({ groupId, decisions: { ...decisions } });
  }
  return { version: 1, groups };
}

export function candidateDecisionMapFromDocument(
  document: StudioCandidateDecisionDocument,
  groupId: string,
): StudioCandidateDecisionMap {
  const group = document.groups.find((entry) => entry.groupId === groupId);
  return group ? { ...group.decisions } : {};
}

export function identityAnchorBibleFromAnchors(
  anchors: readonly CharacterIdentityAnchor[],
): CharacterIdentityAnchorBibleDocument {
  return { version: 1, anchors: [...anchors] };
}

/* 팀 멤버·공유 프로젝트 */

const memberListSchema = z.array(StudioProjectMemberSchema).max(200);

async function memberRequest<T>(
  path: string,
  schema: z.ZodType<T>,
  init: { readonly method: string; readonly body?: unknown },
  fetchImpl: typeof fetch,
): Promise<T> {
  const response = await fetchImpl(
    apiPath(path),
    withCsrfProtection({
      credentials: "include",
      cache: "no-store",
      method: init.method,
      headers: { "Content-Type": "application/json" },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    }),
  );
  if (response.status === 401 || response.status === 403) {
    throw new StudioProjectPersistenceError("auth");
  }
  if (!response.ok) {
    throw new StudioProjectPersistenceError(
      response.status === 400 || response.status === 404 ? "invalid" : "network",
    );
  }
  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) throw new StudioProjectPersistenceError("invalid");
  return parsed.data;
}

export interface StudioProjectMemberClient {
  access(): Promise<StudioProjectAccessView>;
  listMembers(): Promise<readonly StudioProjectMember[]>;
  saveMember(
    memberId: string,
    input: SaveStudioProjectMember,
  ): Promise<StudioProjectMember>;
  revokeMember(memberId: string): Promise<StudioProjectMember>;
  respondInvite(accept: boolean): Promise<StudioProjectMember>;
  listSharedProjects(): Promise<readonly StudioProjectMember[]>;
}

export function createStudioProjectMemberClient(input: {
  readonly ownerId: string;
  readonly projectId: string;
  readonly fetchImpl?: typeof fetch;
}): StudioProjectMemberClient {
  const fetchImpl = input.fetchImpl ?? fetch;
  const base = `/api/studio/projects/${encodeURIComponent(input.projectId)}`;
  const ownerQuery = `?ownerId=${encodeURIComponent(input.ownerId)}`;
  return {
    access: () =>
      memberRequest(`${base}/access${ownerQuery}`, StudioProjectAccessSchema, { method: "GET" }, fetchImpl),
    listMembers: () =>
      memberRequest(`${base}/members${ownerQuery}`, memberListSchema, { method: "GET" }, fetchImpl),
    saveMember: (memberId, memberInput) =>
      memberRequest(
        `${base}/members/${encodeURIComponent(memberId)}`,
        StudioProjectMemberSchema,
        { method: "PUT", body: memberInput },
        fetchImpl,
      ),
    revokeMember: (memberId) =>
      memberRequest(
        `${base}/members/${encodeURIComponent(memberId)}`,
        StudioProjectMemberSchema,
        { method: "DELETE" },
        fetchImpl,
      ),
    respondInvite: (accept) =>
      memberRequest(
        `${base}/members/respond`,
        StudioProjectMemberSchema,
        { method: "POST", body: { ownerId: input.ownerId, accept } },
        fetchImpl,
      ),
    listSharedProjects: () =>
      memberRequest("/api/studio/shared-projects", memberListSchema, { method: "GET" }, fetchImpl),
  };
}
