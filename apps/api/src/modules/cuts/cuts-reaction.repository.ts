import type { Pool } from "pg";

import { dbPool } from "../../platform/database";

export const CUTS_REACTION_REPOSITORY = Symbol("CUTS_REACTION_REPOSITORY");

export interface CutsReactionState {
  readonly clipId: string;
  /** 서버에 기록된 고유 조회 회원 수. 시드 표시 기준값과는 별개다. */
  readonly views: number;
  /** 서버에 기록된 고유 좋아요 회원 수. */
  readonly likes: number;
  readonly liked: boolean;
  readonly viewed: boolean;
}

export interface CutsReactionRepository {
  setViewed(userId: string, clipId: string): Promise<CutsReactionState>;
  setLiked(userId: string, clipId: string, liked: boolean): Promise<CutsReactionState>;
  list(userId: string, clipIds: readonly string[]): Promise<readonly CutsReactionState[]>;
}

interface ReactionRow {
  clipId: string;
  views: string;
  likes: string;
  liked: boolean;
  viewed: boolean;
}

const STATE_QUERY = `
  SELECT $2::text AS "clipId",
    (SELECT count(*) FROM public.cuts_clip_view WHERE "clipId" = $2) AS views,
    (SELECT count(*) FROM public.cuts_clip_like WHERE "clipId" = $2) AS likes,
    EXISTS (SELECT 1 FROM public.cuts_clip_like WHERE "clipId" = $2 AND "userId" = $1) AS liked,
    EXISTS (SELECT 1 FROM public.cuts_clip_view WHERE "clipId" = $2 AND "userId" = $1) AS viewed`;

function toState(row: ReactionRow): CutsReactionState {
  return {
    clipId: row.clipId,
    views: Number(row.views),
    likes: Number(row.likes),
    liked: row.liked,
    viewed: row.viewed,
  };
}

/** 사용자 식별자는 세션에서만 받는다. 조회·좋아요는 회원당 한 번만 센다. */
export class PostgresCutsReactionRepository implements CutsReactionRepository {
  constructor(private readonly pool: Pick<Pool, "query"> = dbPool) {}

  private async state(userId: string, clipId: string): Promise<CutsReactionState> {
    const result = await this.pool.query<ReactionRow>(STATE_QUERY, [userId, clipId]);
    return toState(result.rows[0]);
  }

  async setViewed(userId: string, clipId: string): Promise<CutsReactionState> {
    await this.pool.query(
      `INSERT INTO public.cuts_clip_view ("clipId", "userId") VALUES ($1, $2)
       ON CONFLICT ("clipId", "userId") DO NOTHING`,
      [clipId, userId],
    );
    return this.state(userId, clipId);
  }

  async setLiked(userId: string, clipId: string, liked: boolean): Promise<CutsReactionState> {
    if (liked) {
      await this.pool.query(
        `INSERT INTO public.cuts_clip_like ("clipId", "userId") VALUES ($1, $2)
         ON CONFLICT ("clipId", "userId") DO NOTHING`,
        [clipId, userId],
      );
    } else {
      await this.pool.query(
        `DELETE FROM public.cuts_clip_like WHERE "clipId" = $1 AND "userId" = $2`,
        [clipId, userId],
      );
    }
    return this.state(userId, clipId);
  }

  async list(userId: string, clipIds: readonly string[]): Promise<readonly CutsReactionState[]> {
    if (clipIds.length === 0) return [];
    const result = await this.pool.query<ReactionRow>(
      `SELECT ids."clipId",
         (SELECT count(*) FROM public.cuts_clip_view v WHERE v."clipId" = ids."clipId") AS views,
         (SELECT count(*) FROM public.cuts_clip_like l WHERE l."clipId" = ids."clipId") AS likes,
         EXISTS (SELECT 1 FROM public.cuts_clip_like l WHERE l."clipId" = ids."clipId" AND l."userId" = $1) AS liked,
         EXISTS (SELECT 1 FROM public.cuts_clip_view v WHERE v."clipId" = ids."clipId" AND v."userId" = $1) AS viewed
       FROM unnest($2::text[]) AS ids("clipId")`,
      [userId, [...clipIds]],
    );
    return result.rows.map(toState);
  }
}

export const cutsReactionRepositoryProvider = {
  provide: CUTS_REACTION_REPOSITORY,
  useFactory: () => new PostgresCutsReactionRepository(),
};
