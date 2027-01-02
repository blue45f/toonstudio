import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PrivateObjectStoragePort } from "../../platform/adapters/private-object-storage/private-object-storage.port";
import {
  InMemoryStudioChunkedUploadStore,
  type StudioUploadSessionChunkRecord,
} from "./studio-chunked-upload.store";
import { StudioChunkedUploadService } from "./studio-chunked-upload.service";
import { STUDIO_CHUNK_SIZE_BYTES } from "./studio-chunked-upload.types";

const OWNER = "user-owner-1";
const OTHER = "user-other-2";

function makeFile(totalBytes: number): Buffer {
  const bytes = Buffer.alloc(totalBytes);
  for (let i = 0; i < totalBytes; i += 1) bytes[i] = i % 251;
  return bytes;
}

function chunkOf(file: Buffer, index: number): Buffer {
  const start = index * STUDIO_CHUNK_SIZE_BYTES;
  return file.subarray(start, Math.min(start + STUDIO_CHUNK_SIZE_BYTES, file.byteLength));
}

describe("StudioChunkedUploadService", () => {
  let store: InMemoryStudioChunkedUploadStore;
  let service: StudioChunkedUploadService;
  let storedObjects: Map<string, Buffer>;
  let deletedObjects: string[];
  let storage: PrivateObjectStoragePort;

  beforeEach(() => {
    store = new InMemoryStudioChunkedUploadStore();
    storedObjects = new Map<string, Buffer>();
    deletedObjects = [];
    storage = {
      verifyPrivatePurposeBuckets: vi.fn(async () => ({
        ready: true as const,
        privatePurposeBuckets: 3,
      })),
      uploadImmutable: vi.fn(async (input: {
        purpose: string;
        contentType: string;
        bytes: Uint8Array;
      }) => {
        const hash = createHash("sha256").update(input.bytes).digest("hex");
        storedObjects.set(`sha256:${hash}`, Buffer.from(input.bytes));
        return {
          contractVersion: "toonspectrum.private-object-storage.v2" as const,
          providerId: "cloudflare-r2" as const,
          purpose: input.purpose as "source" | "derived" | "export",
          digest: `sha256:${hash}`,
          objectPath: `sha256/${hash.slice(0, 2)}/${hash}`,
          byteLength: input.bytes.byteLength,
          contentType: input.contentType,
        };
      }),
      createSignedReadUrl: vi.fn(async (input: {
        object: { digest: string };
      }) => ({
        url: `https://storage.example.test/${input.object.digest}`,
        expiresAtEpochMs: Date.now() + 3_600_000,
      })),
      deleteGeneratedObject: vi.fn(async (input: {
        object: { digest: string };
      }) => {
        storedObjects.delete(input.object.digest);
        deletedObjects.push(input.object.digest);
      }),
    } as unknown as PrivateObjectStoragePort;
    service = new StudioChunkedUploadService(store, storage);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const digest = url.split("/").pop() ?? "";
        const bytes = storedObjects.get(digest);
        if (!bytes) {
          return {
            ok: false,
            status: 404,
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        }
        return {
          ok: true,
          status: 200,
          body: (async function* () {
            yield new Uint8Array(bytes);
          })(),
        };
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("세션을 만들고 청크 수·만료 시간을 계산한다", async () => {
    const file = makeFile(STUDIO_CHUNK_SIZE_BYTES * 2 + 100);
    const session = await service.createSession(OWNER, {
      fileName: "large-video.mp4",
      contentType: "video/mp4",
      totalBytes: file.byteLength,
      expectedSha256: `sha256:${createHash("sha256").update(file).digest("hex")}`,
    });
    expect(session.totalChunks).toBe(3);
    expect(session.chunkSizeBytes).toBe(STUDIO_CHUNK_SIZE_BYTES);
    expect(session.state).toBe("uploading");
    expect(session.receivedChunkIndexes).toEqual([]);
    expect(session.percent).toBe(0);
    expect(session.nextMissingChunkIndex).toBe(0);
    expect(
      Date.parse(session.expiresAt) - Date.now(),
    ).toBeGreaterThan(23 * 60 * 60 * 1000);
  });

  it("상한을 넘는 파일은 세션을 만들지 않는다", async () => {
    await expect(
      service.createSession(OWNER, {
        fileName: "huge.bin",
        contentType: "application/octet-stream",
        totalBytes: 512 * 1024 * 1024 + 1,
      }),
    ).rejects.toThrowError(/512MB/);
  });

  it("타인의 세션은 조회·청크·완료 모두 403이다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    await expect(
      service.getSession(OTHER, session.sessionId),
    ).rejects.toThrowError("본인의 업로드 세션만 이용할 수 있어요.");
    await expect(
      service.putChunk(OTHER, session.sessionId, 0, Buffer.alloc(10)),
    ).rejects.toThrowError("본인의 업로드 세션만 이용할 수 있어요.");
    await expect(
      service.completeSession(OTHER, session.sessionId),
    ).rejects.toThrowError("본인의 업로드 세션만 이용할 수 있어요.");
  });

  it("청크 해시가 다르면 400이고 저장하지 않는다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    const bytes = Buffer.alloc(10, 7);
    await expect(
      service.putChunk(
        OWNER,
        session.sessionId,
        0,
        bytes,
        "deadbeef".repeat(8),
      ),
    ).rejects.toThrowError("청크 해시가 일치하지 않아요.");
    const status = await service.getSession(OWNER, session.sessionId);
    expect(status.receivedChunkIndexes).toEqual([]);
    expect(storedObjects.size).toBe(0);
  });

  it("같은 청크를 다시 보내면 멱등하게 alreadyReceived를 반환한다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    const bytes = Buffer.alloc(10, 3);
    const first = await service.putChunk(OWNER, session.sessionId, 0, bytes);
    expect(first.alreadyReceived).toBe(false);
    const second = await service.putChunk(OWNER, session.sessionId, 0, bytes);
    expect(second.alreadyReceived).toBe(true);
    expect(second.receivedChunks).toBe(1);
    expect(storedObjects.size).toBe(1);
    const chunks = await store.listChunks(session.sessionId);
    expect(chunks).toHaveLength(1);
  });

  it("같은 번호로 다른 바이트를 다시 보내면 충돌로 거부한다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    await service.putChunk(OWNER, session.sessionId, 0, Buffer.alloc(10, 3));
    await expect(
      service.putChunk(OWNER, session.sessionId, 0, Buffer.alloc(10, 4)),
    ).rejects.toThrowError(/다른 내용으로 저장/);
  });

  it("동시 청크 기록 경쟁에서 다른 바이트를 거부하고 공유 객체를 삭제하지 않는다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "race.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    const winnerBytes = Buffer.alloc(10, 3);
    const loserBytes = Buffer.alloc(10, 4);
    const record = store.recordChunk.bind(store);
    let releaseWinner: () => void = () => undefined;
    const winnerRecorded = new Promise<void>((resolve) => { releaseWinner = resolve; });
    let releaseBoth: () => void = () => undefined;
    const bothRecording = new Promise<void>((resolve) => { releaseBoth = resolve; });
    let entered = 0;
    const winnerHash = createHash("sha256").update(winnerBytes).digest("hex");
    vi.spyOn(store, "recordChunk").mockImplementation(async (input) => {
      entered += 1;
      if (entered === 2) releaseBoth();
      await bothRecording;
      if (input.sha256 === winnerHash) {
        const result = await record(input);
        releaseWinner();
        return result;
      }
      await winnerRecorded;
      return record(input);
    });

    const results = await Promise.allSettled([
      service.putChunk(OWNER, session.sessionId, 0, winnerBytes),
      service.putChunk(OWNER, session.sessionId, 0, loserBytes),
    ]);
    expect(entered).toBe(2);
    expect(results[0]).toMatchObject({ status: "fulfilled", value: { sha256: winnerHash } });
    expect(results[1]).toMatchObject({
      status: "rejected",
      reason: { response: { code: "chunk_hash_conflict" } },
    });
    expect(await store.listChunks(session.sessionId)).toEqual([
      expect.objectContaining({ sha256: winnerHash, byteLength: 10 }),
    ]);
    expect(storedObjects.get(`sha256:${winnerHash}`)).toEqual(winnerBytes);
    expect(deletedObjects).toEqual([]);
  });

  it("동시 동일 청크 재전송은 둘 다 같은 바이트를 확인하고 한 행만 남긴다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "same.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    const bytes = Buffer.alloc(10, 3);
    const hash = createHash("sha256").update(bytes).digest("hex");
    const record = store.recordChunk.bind(store);
    let releaseBoth: () => void = () => undefined;
    const bothRecording = new Promise<void>((resolve) => { releaseBoth = resolve; });
    let entered = 0;
    vi.spyOn(store, "recordChunk").mockImplementation(async (input) => {
      entered += 1;
      if (entered === 2) releaseBoth();
      await bothRecording;
      return record(input);
    });
    const results = await Promise.all([
      service.putChunk(OWNER, session.sessionId, 0, bytes),
      service.putChunk(OWNER, session.sessionId, 0, bytes),
    ]);
    expect(entered).toBe(2);
    expect(results).toEqual([
      expect.objectContaining({ sha256: hash, byteLength: 10, receivedChunks: 1 }),
      expect.objectContaining({ sha256: hash, byteLength: 10, receivedChunks: 1 }),
    ]);
    expect(await store.listChunks(session.sessionId)).toHaveLength(1);
    expect(storedObjects.size).toBe(1);
    expect(deletedObjects).toEqual([]);
  });

  it("해시가 같아도 기록된 크기가 다르면 성공으로 확인하지 않는다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "length.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    const bytes = Buffer.alloc(10, 3);
    const record = store.recordChunk.bind(store);
    vi.spyOn(store, "recordChunk").mockImplementation((input) =>
      record({ ...input, byteLength: 9 }),
    );
    const touch = vi.spyOn(store, "touchSession");
    await expect(service.putChunk(OWNER, session.sessionId, 0, bytes)).rejects.toMatchObject({
      response: { code: "chunk_hash_conflict" },
    });
    await expect(service.putChunk(OWNER, session.sessionId, 0, bytes)).rejects.toMatchObject({
      response: { code: "chunk_hash_conflict" },
    });
    expect(touch).not.toHaveBeenCalled();
    expect(deletedObjects).toEqual([]);
  });

  it("마지막 청크가 아니면 8MiB가 아니면 400이다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: STUDIO_CHUNK_SIZE_BYTES * 2,
    });
    await expect(
      service.putChunk(OWNER, session.sessionId, 0, Buffer.alloc(100)),
    ).rejects.toThrowError("청크 0번 크기가 올바르지 않아요.");
  });

  it("중단 후 이어 올리기: 받은 청크를 확인하고 나머지만 보내 완료한다", async () => {
    const file = makeFile(STUDIO_CHUNK_SIZE_BYTES * 2 + 500);
    const expectedDigest = `sha256:${createHash("sha256").update(file).digest("hex")}`;
    const session = await service.createSession(OWNER, {
      fileName: "resume.mp4",
      contentType: "video/mp4",
      totalBytes: file.byteLength,
      expectedSha256: expectedDigest,
    });
    // 첫 청크만 올리고 중단한 것처럼 상태를 확인한다.
    await service.putChunk(OWNER, session.sessionId, 0, chunkOf(file, 0));
    const resumed = await service.getSession(OWNER, session.sessionId);
    expect(resumed.receivedChunkIndexes).toEqual([0]);
    expect(resumed.nextMissingChunkIndex).toBe(1);
    expect(resumed.percent).toBe(
      Math.floor((STUDIO_CHUNK_SIZE_BYTES / file.byteLength) * 100),
    );
    // 남은 청크만 보낸다.
    await service.putChunk(OWNER, session.sessionId, 1, chunkOf(file, 1));
    await service.putChunk(OWNER, session.sessionId, 2, chunkOf(file, 2));
    const done = await service.completeSession(OWNER, session.sessionId);
    expect(done.digest).toBe(expectedDigest);
    expect(done.byteLength).toBe(file.byteLength);
    // 최종 source 객체가 등록되고 임시 청크 객체가 정리됐다.
    expect(store.registeredSourceObjects).toHaveLength(1);
    expect(store.registeredSourceObjects[0]?.digest).toBe(expectedDigest);
    expect(store.registeredSourceObjects[0]?.purpose).toBe("source");
    expect(storedObjects.has(expectedDigest)).toBe(true);
    expect(deletedObjects).toHaveLength(3);
    const after = await service.getSession(OWNER, session.sessionId);
    expect(after.state).toBe("completed");
    expect(after.receivedChunkIndexes).toEqual([]);
  });

  it.each([8, 12])("기록된 청크 합계가 세션 10바이트와 다른 %i바이트이면 최종 저장을 거부한다", async (length) => {
    const session = await service.createSession(OWNER, {
      fileName: "inconsistent.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    // Inject an inconsistent historical row while keeping the stored bytes and
    // chunk digest exact. Neither a zero-padded tail nor a truncated prefix can
    // be published as the final object.
    const bytes = Buffer.alloc(length, 7);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    await store.recordChunk({
      sessionId: session.sessionId, chunkIndex: 0, byteLength: length,
      sha256, providerId: "cloudflare-r2",
    });
    storedObjects.set(`sha256:${sha256}`, bytes);
    await expect(service.completeSession(OWNER, session.sessionId)).rejects.toThrowError(/조립한 파일 크기/);
    expect(storage.uploadImmutable).not.toHaveBeenCalled();
    expect(store.registeredSourceObjects).toHaveLength(0);
    expect(deletedObjects).toEqual([]);
    expect((await service.getSession(OWNER, session.sessionId)).state).toBe("uploading");
  });

  it("빠진 청크가 있으면 complete는 409와 빠진 목록을 반환한다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: STUDIO_CHUNK_SIZE_BYTES * 2,
    });
    await service.putChunk(
      OWNER,
      session.sessionId,
      0,
      Buffer.alloc(STUDIO_CHUNK_SIZE_BYTES, 1),
    );
    try {
      await service.completeSession(OWNER, session.sessionId);
      expect.unreachable("complete는 실패해야 한다");
    } catch (error) {
      expect((error as { response?: unknown }).response).toMatchObject({
        code: "chunks_missing",
        missingChunkIndexes: [1],
      });
    }
  });

  it("기대 해시와 다르면 complete는 409 digest_mismatch를 반환한다", async () => {
    const file = makeFile(100);
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: file.byteLength,
      expectedSha256: `sha256:${"0".repeat(64)}`,
    });
    await service.putChunk(OWNER, session.sessionId, 0, file);
    try {
      await service.completeSession(OWNER, session.sessionId);
      expect.unreachable("complete는 실패해야 한다");
    } catch (error) {
      expect((error as { response?: unknown }).response).toMatchObject({
        code: "digest_mismatch",
      });
    }
  });

  it("완료된 세션에 청크를 보내면 409이다", async () => {
    const file = makeFile(10);
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: file.byteLength,
    });
    await service.putChunk(OWNER, session.sessionId, 0, file);
    await service.completeSession(OWNER, session.sessionId);
    await expect(
      service.putChunk(OWNER, session.sessionId, 0, file),
    ).rejects.toThrowError("이미 완료·중단된 업로드 세션");
  });

  it("중단하면 청크 객체가 정리되고 상태가 aborted가 된다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: STUDIO_CHUNK_SIZE_BYTES,
    });
    await service.putChunk(
      OWNER,
      session.sessionId,
      0,
      Buffer.alloc(STUDIO_CHUNK_SIZE_BYTES, 9),
    );
    const aborted = await service.abortSession(OWNER, session.sessionId);
    expect(aborted.state).toBe("aborted");
    expect(storedObjects.size).toBe(0);
    expect(deletedObjects).toHaveLength(1);
    await expect(
      service.completeSession(OWNER, session.sessionId),
    ).rejects.toThrowError("이미 완료·중단된 업로드 세션");
  });

  it("만료된 세션은 정리되고 상태가 expired가 된다", async () => {
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: STUDIO_CHUNK_SIZE_BYTES,
    });
    await service.putChunk(
      OWNER,
      session.sessionId,
      0,
      Buffer.alloc(STUDIO_CHUNK_SIZE_BYTES, 5),
    );
    // 만료 시각을 과거로 당긴다.
    const record = await store.findSessionById(session.sessionId);
    expect(record).not.toBeNull();
    const stored = store as unknown as {
      sessions: Map<string, { expiresAt: Date }>;
    };
    const mutable = stored.sessions.get(session.sessionId);
    if (mutable) mutable.expiresAt = new Date(Date.now() - 1000);
    const purged = await service.purgeExpiredSessions(new Date());
    expect(purged.purgedSessionIds).toEqual([session.sessionId]);
    expect(purged.purgedChunkCount).toBe(1);
    expect(storedObjects.size).toBe(0);
    const after = await service.getSession(OWNER, session.sessionId);
    expect(after.state).toBe("expired");
    await expect(
      service.putChunk(
        OWNER,
        session.sessionId,
        0,
        Buffer.alloc(STUDIO_CHUNK_SIZE_BYTES, 5),
      ),
    ).rejects.toThrowError("업로드 세션이 만료됐어요.");
  });

  it("저장소가 없으면 청크 업로드는 fail-closed로 503이다", async () => {
    const noStorageService = new StudioChunkedUploadService(store, null);
    const session = await noStorageService.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: 10,
    });
    await expect(
      noStorageService.putChunk(OWNER, session.sessionId, 0, Buffer.alloc(10)),
    ).rejects.toThrowError("파일 저장소가 준비되지 않았어요.");
  });

  it("손상된 청크는 기록을 지우고 409로 다시 올리게 한다", async () => {
    const file = makeFile(STUDIO_CHUNK_SIZE_BYTES * 2);
    const session = await service.createSession(OWNER, {
      fileName: "a.bin",
      contentType: "application/octet-stream",
      totalBytes: file.byteLength,
    });
    await service.putChunk(OWNER, session.sessionId, 0, chunkOf(file, 0));
    await service.putChunk(OWNER, session.sessionId, 1, chunkOf(file, 1));
    // 저장된 1번 청크 바이트를 망가뜨린다.
    const chunks = await store.listChunks(session.sessionId);
    const second = chunks.find(
      (chunk: StudioUploadSessionChunkRecord) => chunk.chunkIndex === 1,
    );
    expect(second).toBeDefined();
    const digest = `sha256:${second?.sha256 ?? ""}`;
    storedObjects.set(digest, Buffer.alloc(STUDIO_CHUNK_SIZE_BYTES, 0));
    try {
      await service.completeSession(OWNER, session.sessionId);
      expect.unreachable("complete는 실패해야 한다");
    } catch (error) {
      expect((error as { response?: unknown }).response).toMatchObject({
        code: "chunk_corrupt",
        missingChunkIndexes: [1],
      });
    }
    const remaining = await store.listChunks(session.sessionId);
    expect(remaining.map((chunk) => chunk.chunkIndex)).toEqual([0]);
  });

  it("SEC-001: 타 테넌트 활성 세션이 동일 sha256 청크를 참조 중이면 중단·완료·만료 정리 시 공유 derived 객체를 삭제하지 않는다", async () => {
    const sharedChunk = Buffer.alloc(STUDIO_CHUNK_SIZE_BYTES, 0x2a);
    const uniqueTailA = Buffer.alloc(128, 0x11);
    const uniqueTailB = Buffer.alloc(256, 0x22);

    // 1) abortSession: OTHER가 세션을 중단해도 OWNER의 동일 sha256 청크 객체는 보존된다
    const ownerSession = await service.createSession(OWNER, {
      fileName: "owner.bin",
      contentType: "application/octet-stream",
      totalBytes: sharedChunk.byteLength + uniqueTailA.byteLength,
    });
    const otherSession = await service.createSession(OTHER, {
      fileName: "other.bin",
      contentType: "application/octet-stream",
      totalBytes: sharedChunk.byteLength + uniqueTailB.byteLength,
    });
    const uploadedOwner = await service.putChunk(OWNER, ownerSession.sessionId, 0, sharedChunk);
    await service.putChunk(OTHER, otherSession.sessionId, 0, sharedChunk);
    await service.abortSession(OTHER, otherSession.sessionId);

    const sharedDigest = `sha256:${uploadedOwner.sha256}`;
    expect(storedObjects.has(sharedDigest)).toBe(true);
    expect(deletedObjects).not.toContain(sharedDigest);

    // 2) completeSession: 다른 활성 세션(thirdSession)이 같은 청크를 들고 있을 때 OWNER가 완료해도 공유 청크를 지우지 않는다
    const thirdSession = await service.createSession(OTHER, {
      fileName: "other-active.bin",
      contentType: "application/octet-stream",
      totalBytes: sharedChunk.byteLength + uniqueTailB.byteLength,
    });
    await service.putChunk(OTHER, thirdSession.sessionId, 0, sharedChunk);
    await service.putChunk(OWNER, ownerSession.sessionId, 1, uniqueTailA);
    const ownerDone = await service.completeSession(OWNER, ownerSession.sessionId);
    expect(ownerDone.byteLength).toBe(sharedChunk.byteLength + uniqueTailA.byteLength);
    expect(storedObjects.has(sharedDigest)).toBe(true);

    // 3) purgeExpiredSessions: 만료된 세션 정리 중에도 활성 thirdSession의 공유 청크는 보존된다
    const expiredSession = await service.createSession(OWNER, {
      fileName: "expired.bin",
      contentType: "application/octet-stream",
      totalBytes: sharedChunk.byteLength,
    });
    await service.putChunk(OWNER, expiredSession.sessionId, 0, sharedChunk);
    const mutable = (
      store as unknown as { sessions: Map<string, { expiresAt: Date }> }
    ).sessions.get(expiredSession.sessionId);
    if (mutable) mutable.expiresAt = new Date(Date.now() - 1_000);
    await service.purgeExpiredSessions(new Date());
    expect(storedObjects.has(sharedDigest)).toBe(true);

    // 마지막 활성 세션이 완료되면 비로소 공유 청크 derived 객체가 정리된다
    await service.putChunk(OTHER, thirdSession.sessionId, 1, uniqueTailB);
    const thirdDone = await service.completeSession(OTHER, thirdSession.sessionId);
    expect(thirdDone.byteLength).toBe(sharedChunk.byteLength + uniqueTailB.byteLength);
    expect(storedObjects.has(sharedDigest)).toBe(false);
    expect(deletedObjects).toContain(sharedDigest);
  });
});
