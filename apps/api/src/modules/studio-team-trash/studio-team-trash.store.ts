/**
 * studio-team-trash.store.ts — 작품 휴지통 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다.
 */
import { and, desc, eq, isNotNull, isNull, lte, notLike, or } from "drizzle-orm";

import { db } from "../../platform/database";
import { creatorWorks } from "../../platform/database/schema/creator.schema";

import { STUDIO_TRASH_RETENTION_MS } from "./studio-team-trash.types";

export const STUDIO_TEAM_TRASH_STORE = Symbol("STUDIO_TEAM_TRASH_STORE");

export interface StudioTrashWorkRecord {
  readonly id: string;
  readonly userId: string;
  readonly title: string;
  readonly status: string;
  readonly deletedAt: Date | null;
  readonly deletedBy: string | null;
  readonly updatedAt: Date | null;
}

export interface StudioTeamTrashStore {
  findWorkById(id: string): Promise<StudioTrashWorkRecord | null>;
  listTrashByOwner(
    ownerUserId: string,
  ): Promise<readonly StudioTrashWorkRecord[]>;
  listExpiredTrash(now: Date): Promise<readonly StudioTrashWorkRecord[]>;
  moveToTrash(
    id: string,
    deletedBy: string,
  ): Promise<StudioTrashWorkRecord | null>;
  restore(id: string): Promise<StudioTrashWorkRecord | null>;
  /** 완전삭제 시작을 조건부로 클레임한다. 클레임 중에는 복원이 막힌다. */
  claimPurge(id: string): Promise<string | null>;
  releasePurge(id: string, claim: string): Promise<void>;
}

export const PURGE_CLAIM_PREFIX = "purge-claim:";

function toRecord(
  row: typeof creatorWorks.$inferSelect,
): StudioTrashWorkRecord {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    status: row.status,
    deletedAt: row.deletedAt,
    deletedBy: row.deletedBy,
    updatedAt: row.updatedAt,
  };
}

export class PostgresStudioTeamTrashStore implements StudioTeamTrashStore {
  async findWorkById(id: string): Promise<StudioTrashWorkRecord | null> {
    const [row] = await db
      .select()
      .from(creatorWorks)
      .where(eq(creatorWorks.id, id))
      .limit(1);
    return row ? toRecord(row) : null;
  }

  async listTrashByOwner(
    ownerUserId: string,
  ): Promise<readonly StudioTrashWorkRecord[]> {
    const rows = await db
      .select()
      .from(creatorWorks)
      .where(
        and(
          eq(creatorWorks.userId, ownerUserId),
          isNotNull(creatorWorks.deletedAt),
        ),
      )
      .orderBy(desc(creatorWorks.deletedAt));
    return rows.map(toRecord);
  }

  async listExpiredTrash(now: Date): Promise<readonly StudioTrashWorkRecord[]> {
    const cutoff = new Date(now.getTime() - STUDIO_TRASH_RETENTION_MS);
    const rows = await db
      .select()
      .from(creatorWorks)
      .where(
        and(
          isNotNull(creatorWorks.deletedAt),
          lte(creatorWorks.deletedAt, cutoff),
        ),
      )
      .orderBy(desc(creatorWorks.deletedAt));
    return rows.map(toRecord);
  }

  async moveToTrash(
    id: string,
    deletedBy: string,
  ): Promise<StudioTrashWorkRecord | null> {
    const [row] = await db
      .update(creatorWorks)
      .set({ deletedAt: new Date(), deletedBy, updatedAt: new Date() })
      .where(and(eq(creatorWorks.id, id), isNull(creatorWorks.deletedAt)))
      .returning();
    return row ? toRecord(row) : null;
  }

  async restore(id: string): Promise<StudioTrashWorkRecord | null> {
    const [row] = await db
      .update(creatorWorks)
      .set({ deletedAt: null, deletedBy: null, updatedAt: new Date() })
      .where(and(
        eq(creatorWorks.id, id),
        isNotNull(creatorWorks.deletedAt),
        or(isNull(creatorWorks.deletedBy), notLike(creatorWorks.deletedBy, `${PURGE_CLAIM_PREFIX}%`)),
      ))
      .returning();
    return row ? toRecord(row) : null;
  }

  async claimPurge(id: string): Promise<string | null> {
    const claim = `${PURGE_CLAIM_PREFIX}${crypto.randomUUID()}`;
    const [row] = await db
      .update(creatorWorks)
      .set({ deletedBy: claim, updatedAt: new Date() })
      .where(and(
        eq(creatorWorks.id, id),
        isNotNull(creatorWorks.deletedAt),
        or(isNull(creatorWorks.deletedBy), notLike(creatorWorks.deletedBy, `${PURGE_CLAIM_PREFIX}%`)),
      ))
      .returning();
    return row ? claim : null;
  }

  async releasePurge(id: string, claim: string): Promise<void> {
    await db
      .update(creatorWorks)
      .set({ deletedBy: null, updatedAt: new Date() })
      .where(and(eq(creatorWorks.id, id), eq(creatorWorks.deletedBy, claim)));
  }
}

export class InMemoryStudioTeamTrashStore implements StudioTeamTrashStore {
  private readonly works = new Map<string, StudioTrashWorkRecord>();

  seed(work: StudioTrashWorkRecord): void {
    this.works.set(work.id, work);
  }

  remove(id: string): void {
    this.works.delete(id);
  }

  async findWorkById(id: string): Promise<StudioTrashWorkRecord | null> {
    return this.works.get(id) ?? null;
  }

  async listTrashByOwner(
    ownerUserId: string,
  ): Promise<readonly StudioTrashWorkRecord[]> {
    return [...this.works.values()]
      .filter((work) => work.userId === ownerUserId && work.deletedAt)
      .sort(
        (a, b) =>
          (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0),
      );
  }

  async listExpiredTrash(now: Date): Promise<readonly StudioTrashWorkRecord[]> {
    const cutoff = new Date(now.getTime() - STUDIO_TRASH_RETENTION_MS);
    return [...this.works.values()]
      .filter((work) => work.deletedAt && work.deletedAt <= cutoff)
      .sort(
        (a, b) =>
          (b.deletedAt?.getTime() ?? 0) - (a.deletedAt?.getTime() ?? 0),
      );
  }

  async moveToTrash(
    id: string,
    deletedBy: string,
  ): Promise<StudioTrashWorkRecord | null> {
    const work = this.works.get(id);
    if (!work || work.deletedAt) return null;
    const updated: StudioTrashWorkRecord = {
      ...work,
      deletedAt: new Date(),
      deletedBy,
      updatedAt: new Date(),
    };
    this.works.set(id, updated);
    return updated;
  }

  async restore(id: string): Promise<StudioTrashWorkRecord | null> {
    const work = this.works.get(id);
    if (!work || !work.deletedAt) return null;
    if (work.deletedBy?.startsWith(PURGE_CLAIM_PREFIX)) return null;
    const updated: StudioTrashWorkRecord = {
      ...work,
      deletedAt: null,
      deletedBy: null,
      updatedAt: new Date(),
    };
    this.works.set(id, updated);
    return updated;
  }

  async claimPurge(id: string): Promise<string | null> {
    const work = this.works.get(id);
    if (!work || !work.deletedAt) return null;
    if (work.deletedBy?.startsWith(PURGE_CLAIM_PREFIX)) return null;
    const claim = `${PURGE_CLAIM_PREFIX}${crypto.randomUUID()}`;
    this.works.set(id, { ...work, deletedBy: claim, updatedAt: new Date() });
    return claim;
  }

  async releasePurge(id: string, claim: string): Promise<void> {
    const work = this.works.get(id);
    if (!work || work.deletedBy !== claim) return;
    this.works.set(id, { ...work, deletedBy: null, updatedAt: new Date() });
  }
}
