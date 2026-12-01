/**
 * studio-chunked-upload.store.ts — 이어 올리기 세션 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다.
 */
import { and, asc, eq, lte, ne, sql } from "drizzle-orm";

import { db } from "../../platform/database";
import { creatorAssetStorageObjects } from "../../platform/database/creator-asset-object-storage.schema";
import {
  studioUploadSessionChunks,
  studioUploadSessions,
  type StudioUploadSessionState,
} from "../../platform/database/schema/studio-chunked-upload.schema";

export const STUDIO_CHUNKED_UPLOAD_STORE = Symbol(
  "STUDIO_CHUNKED_UPLOAD_STORE",
);

export interface StudioUploadSessionRecord {
  readonly id: string;
  readonly ownerUserId: string;
  readonly organizationId: string | null;
  readonly fileName: string;
  readonly contentType: string;
  readonly totalBytes: number;
  readonly chunkSizeBytes: number;
  readonly totalChunks: number;
  readonly expectedSha256: string | null;
  readonly state: StudioUploadSessionState;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly expiresAt: Date;
}

export interface StudioUploadSessionChunkRecord {
  readonly sessionId: string;
  readonly chunkIndex: number;
  readonly byteLength: number;
  readonly sha256: string;
  readonly providerId: string;
  readonly receivedAt: Date;
}

export interface CreateStudioUploadSessionInput {
  readonly id: string;
  readonly ownerUserId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly totalBytes: number;
  readonly chunkSizeBytes: number;
  readonly totalChunks: number;
  readonly expectedSha256: string | null;
  readonly expiresAt: Date;
}

export interface RecordStudioUploadSessionChunkInput {
  readonly sessionId: string;
  readonly chunkIndex: number;
  readonly byteLength: number;
  readonly sha256: string;
  readonly providerId: string;
}

export interface RegisterStudioSourceObjectInput {
  readonly purpose: string;
  readonly digest: string;
  readonly contractVersion: string;
  readonly providerId: string;
  readonly objectPath: string;
  readonly byteLength: number;
  readonly contentType: string;
}

export interface CountActiveChunkReferencesInput {
  readonly sha256: string;
  readonly providerId: string;
  readonly excludeSessionId?: string;
}

export interface StudioChunkedUploadStore {
  createSession(
    input: CreateStudioUploadSessionInput,
  ): Promise<StudioUploadSessionRecord>;
  findSessionById(id: string): Promise<StudioUploadSessionRecord | null>;
  listChunks(
    sessionId: string,
  ): Promise<readonly StudioUploadSessionChunkRecord[]>;
  findChunk(
    sessionId: string,
    chunkIndex: number,
  ): Promise<StudioUploadSessionChunkRecord | null>;
  recordChunk(
    input: RecordStudioUploadSessionChunkInput,
  ): Promise<StudioUploadSessionChunkRecord>;
  removeChunk(sessionId: string, chunkIndex: number): Promise<void>;
  removeChunks(sessionId: string): Promise<void>;
  countActiveChunkReferences(
    input: CountActiveChunkReferencesInput,
  ): Promise<number>;
  touchSession(id: string, expiresAt: Date): Promise<void>;
  markSessionState(
    id: string,
    state: StudioUploadSessionState,
  ): Promise<StudioUploadSessionRecord | null>;
  listExpiredSessions(now: Date): Promise<readonly StudioUploadSessionRecord[]>;
  registerSourceObject(input: RegisterStudioSourceObjectInput): Promise<void>;
}

function toSessionRecord(
  row: typeof studioUploadSessions.$inferSelect,
): StudioUploadSessionRecord {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    organizationId: row.organizationId,
    fileName: row.fileName,
    contentType: row.contentType,
    totalBytes: row.totalBytes,
    chunkSizeBytes: row.chunkSizeBytes,
    totalChunks: row.totalChunks,
    expectedSha256: row.expectedSha256,
    state: row.state as StudioUploadSessionState,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    expiresAt: row.expiresAt,
  };
}

function toChunkRecord(
  row: typeof studioUploadSessionChunks.$inferSelect,
): StudioUploadSessionChunkRecord {
  return {
    sessionId: row.sessionId,
    chunkIndex: row.chunkIndex,
    byteLength: row.byteLength,
    sha256: row.sha256,
    providerId: row.providerId,
    receivedAt: row.receivedAt,
  };
}

export class PostgresStudioChunkedUploadStore
  implements StudioChunkedUploadStore
{
  async createSession(
    input: CreateStudioUploadSessionInput,
  ): Promise<StudioUploadSessionRecord> {
    const [row] = await db
      .insert(studioUploadSessions)
      .values({
        id: input.id,
        ownerUserId: input.ownerUserId,
        organizationId: null,
        fileName: input.fileName,
        contentType: input.contentType,
        totalBytes: input.totalBytes,
        chunkSizeBytes: input.chunkSizeBytes,
        totalChunks: input.totalChunks,
        expectedSha256: input.expectedSha256,
        state: "uploading",
        expiresAt: input.expiresAt,
      })
      .returning();
    return toSessionRecord(row);
  }

  async findSessionById(
    id: string,
  ): Promise<StudioUploadSessionRecord | null> {
    const [row] = await db
      .select()
      .from(studioUploadSessions)
      .where(eq(studioUploadSessions.id, id))
      .limit(1);
    return row ? toSessionRecord(row) : null;
  }

  async listChunks(
    sessionId: string,
  ): Promise<readonly StudioUploadSessionChunkRecord[]> {
    const rows = await db
      .select()
      .from(studioUploadSessionChunks)
      .where(eq(studioUploadSessionChunks.sessionId, sessionId))
      .orderBy(asc(studioUploadSessionChunks.chunkIndex));
    return rows.map(toChunkRecord);
  }

  async findChunk(
    sessionId: string,
    chunkIndex: number,
  ): Promise<StudioUploadSessionChunkRecord | null> {
    const [row] = await db
      .select()
      .from(studioUploadSessionChunks)
      .where(
        and(
          eq(studioUploadSessionChunks.sessionId, sessionId),
          eq(studioUploadSessionChunks.chunkIndex, chunkIndex),
        ),
      )
      .limit(1);
    return row ? toChunkRecord(row) : null;
  }

  async recordChunk(
    input: RecordStudioUploadSessionChunkInput,
  ): Promise<StudioUploadSessionChunkRecord> {
    const [row] = await db
      .insert(studioUploadSessionChunks)
      .values({
        sessionId: input.sessionId,
        chunkIndex: input.chunkIndex,
        byteLength: input.byteLength,
        sha256: input.sha256,
        providerId: input.providerId,
      })
      .onConflictDoNothing()
      .returning();
    if (row) return toChunkRecord(row);
    const existing = await this.findChunk(input.sessionId, input.chunkIndex);
    if (!existing) throw new Error("청크 기록을 확인할 수 없습니다.");
    return existing;
  }

  async removeChunk(sessionId: string, chunkIndex: number): Promise<void> {
    await db
      .delete(studioUploadSessionChunks)
      .where(
        and(
          eq(studioUploadSessionChunks.sessionId, sessionId),
          eq(studioUploadSessionChunks.chunkIndex, chunkIndex),
        ),
      );
  }

  async removeChunks(sessionId: string): Promise<void> {
    await db
      .delete(studioUploadSessionChunks)
      .where(eq(studioUploadSessionChunks.sessionId, sessionId));
  }

  async countActiveChunkReferences(
    input: CountActiveChunkReferencesInput,
  ): Promise<number> {
    const conditions = [
      eq(studioUploadSessionChunks.sha256, input.sha256),
      eq(studioUploadSessionChunks.providerId, input.providerId),
      eq(studioUploadSessions.state, "uploading"),
    ];
    if (input.excludeSessionId) {
      conditions.push(
        ne(studioUploadSessionChunks.sessionId, input.excludeSessionId),
      );
    }
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(studioUploadSessionChunks)
      .innerJoin(
        studioUploadSessions,
        eq(studioUploadSessionChunks.sessionId, studioUploadSessions.id),
      )
      .where(and(...conditions));
    return Number(row?.count ?? 0);
  }

  async touchSession(id: string, expiresAt: Date): Promise<void> {
    await db
      .update(studioUploadSessions)
      .set({ updatedAt: new Date(), expiresAt })
      .where(eq(studioUploadSessions.id, id));
  }

  async markSessionState(
    id: string,
    state: StudioUploadSessionState,
  ): Promise<StudioUploadSessionRecord | null> {
    const [row] = await db
      .update(studioUploadSessions)
      .set({ state, updatedAt: new Date() })
      .where(eq(studioUploadSessions.id, id))
      .returning();
    return row ? toSessionRecord(row) : null;
  }

  async listExpiredSessions(
    now: Date,
  ): Promise<readonly StudioUploadSessionRecord[]> {
    const rows = await db
      .select()
      .from(studioUploadSessions)
      .where(
        and(
          eq(studioUploadSessions.state, "uploading"),
          lte(studioUploadSessions.expiresAt, now),
        ),
      )
      .orderBy(asc(studioUploadSessions.expiresAt));
    return rows.map(toSessionRecord);
  }

  async registerSourceObject(
    input: RegisterStudioSourceObjectInput,
  ): Promise<void> {
    // 제한된 runtime ACL에 맞춰 허용 열만 쓴다. 같은 바이트가 이미 있으면 그대로 둔다.
    await db.execute(sql`INSERT INTO ${creatorAssetStorageObjects}
      ("purpose","digest","contractVersion","providerId","objectPath","byteLength","contentType")
      VALUES (${input.purpose},${input.digest},${input.contractVersion},${input.providerId},
        ${input.objectPath},${input.byteLength},${input.contentType}) ON CONFLICT DO NOTHING`);
  }
}

export class InMemoryStudioChunkedUploadStore
  implements StudioChunkedUploadStore
{
  private readonly sessions = new Map<string, StudioUploadSessionRecord>();
  private readonly chunks = new Map<string, StudioUploadSessionChunkRecord>();
  readonly registeredSourceObjects: RegisterStudioSourceObjectInput[] = [];

  async createSession(
    input: CreateStudioUploadSessionInput,
  ): Promise<StudioUploadSessionRecord> {
    const now = new Date();
    const record: StudioUploadSessionRecord = {
      ...input,
      organizationId: null,
      state: "uploading",
      createdAt: now,
      updatedAt: now,
    };
    this.sessions.set(record.id, record);
    return record;
  }

  async findSessionById(
    id: string,
  ): Promise<StudioUploadSessionRecord | null> {
    return this.sessions.get(id) ?? null;
  }

  async listChunks(
    sessionId: string,
  ): Promise<readonly StudioUploadSessionChunkRecord[]> {
    return [...this.chunks.values()]
      .filter((chunk) => chunk.sessionId === sessionId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
  }

  async findChunk(
    sessionId: string,
    chunkIndex: number,
  ): Promise<StudioUploadSessionChunkRecord | null> {
    return (
      this.chunks.get(`${sessionId}:${chunkIndex}`) ?? null
    );
  }

  async recordChunk(
    input: RecordStudioUploadSessionChunkInput,
  ): Promise<StudioUploadSessionChunkRecord> {
    const key = `${input.sessionId}:${input.chunkIndex}`;
    const existing = this.chunks.get(key);
    if (existing) return existing;
    const record: StudioUploadSessionChunkRecord = {
      ...input,
      receivedAt: new Date(),
    };
    this.chunks.set(key, record);
    return record;
  }

  async removeChunk(sessionId: string, chunkIndex: number): Promise<void> {
    this.chunks.delete(`${sessionId}:${chunkIndex}`);
  }

  async removeChunks(sessionId: string): Promise<void> {
    for (const key of [...this.chunks.keys()]) {
      if (key.startsWith(`${sessionId}:`)) this.chunks.delete(key);
    }
  }

  async countActiveChunkReferences(
    input: CountActiveChunkReferencesInput,
  ): Promise<number> {
    let count = 0;
    for (const chunk of this.chunks.values()) {
      if (
        chunk.sha256 !== input.sha256 ||
        chunk.providerId !== input.providerId
      ) {
        continue;
      }
      if (input.excludeSessionId && chunk.sessionId === input.excludeSessionId) {
        continue;
      }
      const session = this.sessions.get(chunk.sessionId);
      if (session && session.state === "uploading") {
        count += 1;
      }
    }
    return count;
  }

  async touchSession(id: string, expiresAt: Date): Promise<void> {
    const session = this.sessions.get(id);
    if (session) {
      this.sessions.set(id, {
        ...session,
        updatedAt: new Date(),
        expiresAt,
      });
    }
  }

  async markSessionState(
    id: string,
    state: StudioUploadSessionState,
  ): Promise<StudioUploadSessionRecord | null> {
    const session = this.sessions.get(id);
    if (!session) return null;
    const updated = { ...session, state, updatedAt: new Date() };
    this.sessions.set(id, updated);
    return updated;
  }

  async listExpiredSessions(
    now: Date,
  ): Promise<readonly StudioUploadSessionRecord[]> {
    return [...this.sessions.values()]
      .filter(
        (session) =>
          session.state === "uploading" && session.expiresAt <= now,
      )
      .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime());
  }

  async registerSourceObject(
    input: RegisterStudioSourceObjectInput,
  ): Promise<void> {
    if (
      !this.registeredSourceObjects.some(
        (object) =>
          object.purpose === input.purpose && object.digest === input.digest,
      )
    ) {
      this.registeredSourceObjects.push(input);
    }
  }
}
