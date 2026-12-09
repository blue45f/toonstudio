import {
  CharacterCanonSnapshotSchema,
  emptyCharacterCanonDocument,
  type CharacterCanonDocument,
  type CharacterCanonSnapshot,
} from "@toonstudio/contracts/studio-character-canon";
import type { Pool } from "pg";

import { dbPool } from "../../platform/database";

export const ME_CHARACTER_CANON_REPOSITORY = Symbol("ME_CHARACTER_CANON_REPOSITORY");

export interface MeCharacterCanonRepository {
  get(ownerId: string): Promise<CharacterCanonSnapshot>;
  save(ownerId: string, baseRevision: number, document: CharacterCanonDocument): Promise<CharacterCanonSnapshot | null>;
}

interface CanonRow {
  ownerId: string;
  revision: number;
  document: unknown;
  updatedAt: Date;
}

function snapshot(row: CanonRow): CharacterCanonSnapshot {
  return CharacterCanonSnapshotSchema.parse({ ...row, updatedAt: row.updatedAt.toISOString() });
}

/** 사용자 식별자는 세션에서만 받으며 기존 행의 소유자는 갱신하지 않는다. */
export class PostgresMeCharacterCanonRepository implements MeCharacterCanonRepository {
  constructor(private readonly pool: Pick<Pool, "query"> = dbPool) {}

  async get(ownerId: string): Promise<CharacterCanonSnapshot> {
    const result = await this.pool.query<CanonRow>(
      'SELECT "ownerId", revision, document, "updatedAt" FROM public.character_canon_library WHERE "ownerId" = $1',
      [ownerId],
    );
    return result.rows[0] ? snapshot(result.rows[0]) : {
      ownerId, revision: 0, document: emptyCharacterCanonDocument(), updatedAt: null,
    };
  }

  async save(ownerId: string, baseRevision: number, document: CharacterCanonDocument): Promise<CharacterCanonSnapshot | null> {
    // 생성과 수정을 분리한다. baseRevision > 0인 수정을 INSERT의 WHERE로 걸러 버리면
    // ON CONFLICT UPDATE 자체가 실행되지 않으므로 명시적인 조건부 UPDATE가 필요하다.
    const result = baseRevision === 0
      ? await this.pool.query<CanonRow>(
        `INSERT INTO public.character_canon_library ("ownerId", revision, document)
         VALUES ($1, 1, $2::jsonb) ON CONFLICT ("ownerId") DO NOTHING
         RETURNING "ownerId", revision, document, "updatedAt"`,
        [ownerId, JSON.stringify(document)],
      )
      : await this.pool.query<CanonRow>(
        `UPDATE public.character_canon_library
         SET revision = revision + 1, document = $3::jsonb, "updatedAt" = clock_timestamp()
         WHERE "ownerId" = $1 AND revision = $2
         RETURNING "ownerId", revision, document, "updatedAt"`,
        [ownerId, baseRevision, JSON.stringify(document)],
      );
    return result.rows[0] ? snapshot(result.rows[0]) : null;
  }
}

export const meCharacterCanonRepositoryProvider = {
  provide: ME_CHARACTER_CANON_REPOSITORY,
  useFactory: () => new PostgresMeCharacterCanonRepository(),
};
