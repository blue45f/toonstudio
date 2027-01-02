/**
 * studio-chunked-upload.service.ts — 대용량 업로드 이어 올리기.
 *
 * 청크 바이트는 private object storage에 콘텐츠 주소 지정 derived 객체로 저장한다
 * (8MiB 단위, uploadImmutable — 같은 바이트는 같은 경로라 재전송이 안전하다).
 * 최종 조립은 청크를 순서대로 읽어 sha256을 계산한 뒤 source 객체로 등록한다.
 *
 * 1차 상한은 512MiB이다. 조립이 전체 바이트를 메모리에 적재하므로 저장소 상한
 * 5GB까지의 스트리밍 조립은 S3 multipart 포트 확장이 필요하며 후속 작업이다.
 */
import { createHash, randomUUID } from "node:crypto";

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from "@nestjs/common";

import {
  PRIVATE_OBJECT_STORAGE_PORT,
  type PrivateObjectStoragePort,
} from "../../platform/adapters/private-object-storage/private-object-storage.port";
import {
  locatePrivateObjectReference,
  LocatedPrivateObjectReferenceSchema,
  type LocatedPrivateObjectReference,
  type PrivateObjectReference,
} from "../../platform/adapters/private-object-storage/private-object-storage.contract";

import {
  STUDIO_CHUNKED_UPLOAD_STORE,
  type StudioChunkedUploadStore,
  type StudioUploadSessionChunkRecord,
  type StudioUploadSessionRecord,
} from "./studio-chunked-upload.store";
import {
  STUDIO_CHUNK_SIZE_BYTES,
  STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
  STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE,
  STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS,
  STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES,
  STUDIO_CHUNKED_UPLOAD_TTL_MS,
  type StudioChunkedUploadChunkResponse,
  type StudioChunkedUploadCompleteResponse,
  type StudioChunkedUploadSessionResponse,
} from "./studio-chunked-upload.types";

export const STUDIO_CHUNKED_UPLOAD_SERVICE = Symbol(
  "STUDIO_CHUNKED_UPLOAD_SERVICE",
);

export class StudioChunkedUploadStorageUnavailableError extends Error {
  constructor() {
    super("파일 저장소를 사용할 수 없어요.");
    this.name = "StudioChunkedUploadStorageUnavailableError";
  }
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertChunkMatches(
  recorded: StudioUploadSessionChunkRecord,
  sha256: string,
  byteLength: number,
): void {
  if (recorded.sha256 !== sha256 || recorded.byteLength !== byteLength) {
    throw new ConflictException({
      code: "chunk_hash_conflict",
      message: `${recorded.chunkIndex}번 청크가 이미 다른 내용으로 저장돼 있어요. 세션을 새로 만들어 다시 올려주세요.`,
    });
  }
}

function chunkReference(
  chunk: StudioUploadSessionChunkRecord,
  contentType: string,
): PrivateObjectReference {
  return locatePrivateObjectReference(
    chunk.providerId as "supabase" | "cloudflare-r2" | "backblaze-b2",
    {
      contractVersion: "toonspectrum.supabase-object-storage.v1",
      purpose: STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
      digest: `sha256:${chunk.sha256}`,
      objectPath: `sha256/${chunk.sha256.slice(0, 2)}/${chunk.sha256}`,
      byteLength: chunk.byteLength,
      contentType,
    },
  );
}

const MAX_CONCURRENT_ASSEMBLIES = 2;

@Injectable()
export class StudioChunkedUploadService {
  private readonly completingSessions = new Set<string>();
  private activeAssemblies = 0;

  constructor(
    @Inject(STUDIO_CHUNKED_UPLOAD_STORE)
    private readonly store: StudioChunkedUploadStore,
    @Optional()
    @Inject(PRIVATE_OBJECT_STORAGE_PORT)
    private readonly storage: PrivateObjectStoragePort | null,
  ) {}

  private requireStorage(): PrivateObjectStoragePort {
    if (!this.storage) {
      throw new ServiceUnavailableException(
        "파일 저장소가 준비되지 않았어요. 잠시 뒤 다시 시도하세요.",
      );
    }
    return this.storage;
  }

  private async loadOwnedSession(
    ownerUserId: string,
    sessionId: string,
  ): Promise<StudioUploadSessionRecord> {
    const session = await this.store.findSessionById(sessionId);
    if (!session) {
      throw new NotFoundException("업로드 세션을 찾을 수 없습니다.");
    }
    if (session.ownerUserId !== ownerUserId) {
      throw new ForbiddenException("본인의 업로드 세션만 이용할 수 있어요.");
    }
    return session;
  }

  /** 만료된 uploading 세션은 조회 시점에 expired로 접는다. */
  private async refreshExpiry(
    session: StudioUploadSessionRecord,
  ): Promise<StudioUploadSessionRecord> {
    if (session.state !== "uploading") return session;
    if (session.expiresAt.getTime() > Date.now()) return session;
    const expired = await this.store.markSessionState(session.id, "expired");
    return expired ?? { ...session, state: "expired" };
  }

  /**
   * 다른 활성(uploading) 세션이 같은 콘텐츠 주소(providerId + sha256) 청크를 참조하지 않을 때만
   * derived 객체를 삭제한다. 교차 테넌트/동시 업로드 청크 조기 삭제를 방지한다.
   */
  private async deleteUnreferencedChunks(
    sessionId: string,
    contentType: string,
    chunks: readonly StudioUploadSessionChunkRecord[],
    storage: PrivateObjectStoragePort,
    excludeSessionId?: string,
  ): Promise<void> {
    const uniqueChunks = new Map<string, StudioUploadSessionChunkRecord>();
    for (const chunk of chunks) {
      const key = `${chunk.providerId}:${chunk.sha256}`;
      if (!uniqueChunks.has(key)) uniqueChunks.set(key, chunk);
    }
    await Promise.allSettled(
      [...uniqueChunks.values()].map(async (chunk) => {
        const activeReferences = await this.store.countActiveChunkReferences({
          sha256: chunk.sha256,
          providerId: chunk.providerId,
          excludeSessionId: excludeSessionId ?? sessionId,
        });
        if (activeReferences > 0) return;
        await storage.deleteGeneratedObject({
          object: chunkReference(chunk, contentType),
        });
      }),
    );
  }

  private async sessionResponse(
    session: StudioUploadSessionRecord,
  ): Promise<StudioChunkedUploadSessionResponse> {
    const chunks = await this.store.listChunks(session.id);
    const receivedChunkIndexes = chunks.map((chunk) => chunk.chunkIndex);
    const receivedBytes = chunks.reduce(
      (sum, chunk) => sum + chunk.byteLength,
      0,
    );
    let nextMissingChunkIndex: number | null = null;
    for (let index = 0; index < session.totalChunks; index += 1) {
      if (!receivedChunkIndexes.includes(index)) {
        nextMissingChunkIndex = index;
        break;
      }
    }
    return {
      sessionId: session.id,
      fileName: session.fileName,
      contentType: session.contentType,
      totalBytes: session.totalBytes,
      chunkSizeBytes: session.chunkSizeBytes,
      totalChunks: session.totalChunks,
      receivedChunkIndexes,
      receivedBytes,
      percent:
        session.totalBytes > 0
          ? Math.floor((receivedBytes / session.totalBytes) * 100)
          : 0,
      nextMissingChunkIndex,
      state: session.state,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  async createSession(
    ownerUserId: string,
    input: {
      fileName: string;
      contentType: string;
      totalBytes: number;
      expectedSha256?: string;
    },
  ): Promise<StudioChunkedUploadSessionResponse> {
    if (input.totalBytes > STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES) {
      throw new BadRequestException(
        `이어 올리기는 ${STUDIO_CHUNKED_UPLOAD_MAX_TOTAL_BYTES / 1024 / 1024}MB까지 지원해요. 더 큰 파일은 나눠서 올려주세요.`,
      );
    }
    const totalChunks = Math.ceil(input.totalBytes / STUDIO_CHUNK_SIZE_BYTES);
    if (totalChunks > STUDIO_CHUNKED_UPLOAD_MAX_CHUNKS) {
      throw new BadRequestException("청크 수가 상한을 넘었어요.");
    }
    const now = new Date();
    const session = await this.store.createSession({
      id: randomUUID(),
      ownerUserId,
      fileName: input.fileName,
      contentType: input.contentType,
      totalBytes: input.totalBytes,
      chunkSizeBytes: STUDIO_CHUNK_SIZE_BYTES,
      totalChunks,
      expectedSha256: input.expectedSha256 ?? null,
      expiresAt: new Date(now.getTime() + STUDIO_CHUNKED_UPLOAD_TTL_MS),
    });
    return this.sessionResponse(session);
  }

  async getSession(
    ownerUserId: string,
    sessionId: string,
  ): Promise<StudioChunkedUploadSessionResponse> {
    const session = await this.refreshExpiry(
      await this.loadOwnedSession(ownerUserId, sessionId),
    );
    return this.sessionResponse(session);
  }

  async putChunk(
    ownerUserId: string,
    sessionId: string,
    chunkIndex: number,
    bytes: Uint8Array<ArrayBuffer>,
    clientChunkSha256?: string,
  ): Promise<StudioChunkedUploadChunkResponse> {
    const session = await this.refreshExpiry(
      await this.loadOwnedSession(ownerUserId, sessionId),
    );
    if (session.state === "expired") {
      throw new ConflictException(
        "업로드 세션이 만료됐어요. 새로 만들어 다시 올려주세요.",
      );
    }
    if (session.state !== "uploading") {
      throw new ConflictException(
        "이미 완료·중단된 업로드 세션이에요. 새로 만들어 다시 올려주세요.",
      );
    }
    if (chunkIndex < 0 || chunkIndex >= session.totalChunks) {
      throw new BadRequestException("청크 번호가 올바르지 않아요.");
    }
    const expectedByteLength =
      chunkIndex === session.totalChunks - 1
        ? session.totalBytes - chunkIndex * STUDIO_CHUNK_SIZE_BYTES
        : STUDIO_CHUNK_SIZE_BYTES;
    if (bytes.byteLength !== expectedByteLength) {
      throw new BadRequestException(
        `청크 ${chunkIndex}번 크기가 올바르지 않아요. ${expectedByteLength}바이트여야 해요.`,
      );
    }
    const chunkHash = sha256Hex(bytes);
    if (clientChunkSha256 && clientChunkSha256 !== chunkHash) {
      throw new BadRequestException(
        "청크 해시가 일치하지 않아요. 해당 청크를 다시 보내주세요.",
      );
    }
    const existing = await this.store.findChunk(sessionId, chunkIndex);
    if (existing) {
      assertChunkMatches(existing, chunkHash, expectedByteLength);
      // 멱등 재전송: 이미 받은 청크는 그대로 두고 저장하지 않는다.
      const chunks = await this.store.listChunks(sessionId);
      return {
        sessionId,
        chunkIndex,
        byteLength: existing.byteLength,
        sha256: existing.sha256,
        alreadyReceived: true,
        receivedChunks: chunks.length,
        totalChunks: session.totalChunks,
      };
    }
    const storage = this.requireStorage();
    let reference: LocatedPrivateObjectReference;
    try {
      reference = LocatedPrivateObjectReferenceSchema.parse(
        await storage.uploadImmutable({
          purpose: STUDIO_CHUNKED_UPLOAD_CHUNK_PURPOSE,
          contentType: session.contentType,
          bytes,
          controlMetadata: {
            documentId: `chunked-upload-${session.id}`,
            operationId: `chunk-${chunkIndex}-${chunkHash.slice(0, 12)}`,
            labels: { purpose: "chunk" },
          },
        }),
      );
    } catch {
      throw new ServiceUnavailableException(
        "청크를 저장소에 올리지 못했어요. 잠시 뒤 같은 청크를 다시 보내주세요.",
      );
    }
    const recorded = await this.store.recordChunk({
      sessionId,
      chunkIndex,
      byteLength: bytes.byteLength,
      sha256: chunkHash,
      providerId: reference.providerId,
    });
    // A concurrent insert may have won after the initial lookup. Verify the
    // actual row returned by the store before acknowledging these bytes.
    // Never delete the uploaded content here: another session may share it.
    assertChunkMatches(recorded, chunkHash, expectedByteLength);
    await this.store.touchSession(
      sessionId,
      new Date(Date.now() + STUDIO_CHUNKED_UPLOAD_TTL_MS),
    );
    const chunks = await this.store.listChunks(sessionId);
    return {
      sessionId,
      chunkIndex,
      byteLength: recorded.byteLength,
      sha256: recorded.sha256,
      alreadyReceived: false,
      receivedChunks: chunks.length,
      totalChunks: session.totalChunks,
    };
  }

  async completeSession(
    ownerUserId: string,
    sessionId: string,
  ): Promise<StudioChunkedUploadCompleteResponse> {
    if (this.completingSessions.has(sessionId)) {
      throw new ConflictException("이미 완료를 처리 중인 업로드 세션이에요.");
    }
    if (this.activeAssemblies >= MAX_CONCURRENT_ASSEMBLIES) {
      throw new ServiceUnavailableException(
        "지금 파일 조립이 몰려 있어요. 잠시 뒤 다시 시도하세요.",
      );
    }
    this.completingSessions.add(sessionId);
    this.activeAssemblies += 1;
    try {
      return await this.completeSessionInner(ownerUserId, sessionId);
    } finally {
      this.completingSessions.delete(sessionId);
      this.activeAssemblies -= 1;
    }
  }

  private async completeSessionInner(
    ownerUserId: string,
    sessionId: string,
  ): Promise<StudioChunkedUploadCompleteResponse> {
    const session = await this.refreshExpiry(
      await this.loadOwnedSession(ownerUserId, sessionId),
    );
    if (session.state === "expired") {
      throw new ConflictException(
        "업로드 세션이 만료됐어요. 새로 만들어 다시 올려주세요.",
      );
    }
    if (session.state !== "uploading") {
      throw new ConflictException(
        "이미 완료·중단된 업로드 세션이에요. 새로 만들어 다시 올려주세요.",
      );
    }
    const chunks = await this.store.listChunks(sessionId);
    const received = new Set(chunks.map((chunk) => chunk.chunkIndex));
    const missing: number[] = [];
    for (let index = 0; index < session.totalChunks; index += 1) {
      if (!received.has(index)) missing.push(index);
    }
    if (missing.length > 0) {
      throw new ConflictException({
        code: "chunks_missing",
        message: `아직 안 받은 청크가 있어요. ${missing.join(", ")}번 청크를 먼저 올려주세요.`,
        missingChunkIndexes: missing,
      });
    }
    const storage = this.requireStorage();
    const finalHash = createHash("sha256");
    // 전체 복사본을 두 벌 만들지 않도록 최종 버퍼에 바로 채운다.
    const assembled = Buffer.alloc(session.totalBytes);
    let assembledOffset = 0;
    for (const chunk of chunks) {
      const reference = chunkReference(chunk, session.contentType);
      let bytes: Buffer;
      try {
        const signed = await storage.createSignedReadUrl({
          object: reference,
          expiresInSeconds: 3600,
        });
        const response = await globalThis.fetch(signed.url, {
          redirect: "error",
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok || !response.body) {
          throw new Error(`청크 읽기 실패: ${response.status}`);
        }
        // 선언된 청크 크기를 넘는 본문은 메모리에 다 쌓기 전에 끊는다.
        const parts: Uint8Array[] = [];
        let receivedBytes = 0;
        for await (const part of response.body as AsyncIterable<Uint8Array>) {
          receivedBytes += part.byteLength;
          if (receivedBytes > chunk.byteLength) {
            throw new Error("청크 본문이 기록된 크기를 초과했어요.");
          }
          parts.push(part);
        }
        bytes = Buffer.concat(parts);
      } catch {
        throw new ServiceUnavailableException(
          "저장소에서 청크를 읽지 못했어요. 잠시 뒤 다시 시도하세요.",
        );
      }
      if (bytes.byteLength !== chunk.byteLength) {
        throw new ServiceUnavailableException(
          "저장된 청크 크기가 기록과 달라요. 해당 청크를 다시 올려주세요.",
        );
      }
      if (sha256Hex(bytes) !== chunk.sha256) {
        // 저장된 청크가 손상됐다. 기록을 지워 클라이언트가 다시 올리게 하되
        // 타 활성 세션 참조 중인 공유 객체는 함부로 지우지 않는다.
        await this.store.removeChunk(sessionId, chunk.chunkIndex);
        const remainingRefs = await this.store.countActiveChunkReferences({
          sha256: chunk.sha256,
          providerId: chunk.providerId,
        });
        if (remainingRefs === 0) {
          await Promise.allSettled([
            storage.deleteGeneratedObject({ object: reference }),
          ]);
        }
        throw new ConflictException({
          code: "chunk_corrupt",
          message: `${chunk.chunkIndex}번 청크가 손상돼 기록을 지웠어요. 해당 청크를 다시 올려주세요.`,
          missingChunkIndexes: [chunk.chunkIndex],
        });
      }
      if (bytes.byteLength > session.totalBytes - assembledOffset) {
        throw new ServiceUnavailableException(
          "조립한 파일 크기가 세션 기록과 달라요. 처음부터 다시 올려주세요.",
        );
      }
      finalHash.update(bytes);
      bytes.copy(assembled, assembledOffset);
      assembledOffset += bytes.byteLength;
    }
    if (assembledOffset !== session.totalBytes) {
      throw new ServiceUnavailableException(
        "조립한 파일 크기가 세션 기록과 달라요. 처음부터 다시 올려주세요.",
      );
    }
    const finalDigest = `sha256:${finalHash.digest("hex")}`;
    if (session.expectedSha256 && session.expectedSha256 !== finalDigest) {
      throw new ConflictException({
        code: "digest_mismatch",
        message:
          "조립한 파일 해시가 세션 생성 시 알린 해시와 달라요. 파일을 확인한 뒤 다시 올려주세요.",
        expectedSha256: session.expectedSha256,
        actualSha256: finalDigest,
      });
    }
    let finalObject: LocatedPrivateObjectReference;
    try {
      finalObject = LocatedPrivateObjectReferenceSchema.parse(
        await storage.uploadImmutable({
          purpose: STUDIO_CHUNKED_UPLOAD_FINAL_PURPOSE,
          contentType: session.contentType,
          bytes: assembled,
          controlMetadata: {
            documentId: `chunked-upload-${session.id}`,
            operationId: `complete-${finalDigest.slice(7, 23)}`,
            labels: { purpose: "source" },
          },
        }),
      );
    } catch {
      throw new ServiceUnavailableException(
        "최종 파일을 저장소에 올리지 못했어요. 잠시 뒤 다시 시도하세요.",
      );
    }
    // 최종 객체를 source로 등록한다. 같은 바이트가 이미 있으면 그대로 둔다.
    await this.store.registerSourceObject({
      purpose: finalObject.purpose,
      digest: finalObject.digest,
      contractVersion: finalObject.contractVersion,
      providerId: finalObject.providerId,
      objectPath: finalObject.objectPath,
      byteLength: finalObject.byteLength,
      contentType: finalObject.contentType,
    });
    await this.store.markSessionState(sessionId, "completed");
    await this.store.removeChunks(sessionId);
    // 임시 청크 객체를 정리한다. 타 활성 세션 참조가 남아 있으면 삭제하지 않고, 정리 실패는 완료를 막지 않는다.
    await this.deleteUnreferencedChunks(
      sessionId,
      session.contentType,
      chunks,
      storage,
    );
    return {
      sessionId,
      fileName: session.fileName,
      contentType: session.contentType,
      digest: finalDigest,
      byteLength: session.totalBytes,
    };
  }

  async abortSession(
    ownerUserId: string,
    sessionId: string,
  ): Promise<StudioChunkedUploadSessionResponse> {
    const session = await this.loadOwnedSession(ownerUserId, sessionId);
    if (session.state === "completed") {
      throw new ConflictException("이미 완료된 업로드 세션은 중단할 수 없어요.");
    }
    if (session.state === "expired") {
      throw new ConflictException("이미 만료된 업로드 세션이에요.");
    }
    if (session.state === "aborted") {
      return this.sessionResponse(session);
    }
    const chunks = await this.store.listChunks(sessionId);
    await this.store.removeChunks(sessionId);
    const aborted = await this.store.markSessionState(sessionId, "aborted");
    const storage = this.storage;
    if (storage) {
      await this.deleteUnreferencedChunks(
        sessionId,
        session.contentType,
        chunks,
        storage,
      );
    }
    return this.sessionResponse(aborted ?? { ...session, state: "aborted" });
  }

  async purgeExpiredSessions(now: Date): Promise<{
    purgedSessionIds: readonly string[];
    purgedChunkCount: number;
  }> {
    const expired = await this.store.listExpiredSessions(now);
    const storage = this.storage;
    const purgedSessionIds: string[] = [];
    let purgedChunkCount = 0;
    for (const session of expired) {
      const chunks = await this.store.listChunks(session.id);
      purgedChunkCount += chunks.length;
      await this.store.removeChunks(session.id);
      await this.store.markSessionState(session.id, "expired");
      if (storage) {
        await this.deleteUnreferencedChunks(
          session.id,
          session.contentType,
          chunks,
          storage,
        );
      }
      purgedSessionIds.push(session.id);
    }
    return { purgedSessionIds, purgedChunkCount };
  }
}
