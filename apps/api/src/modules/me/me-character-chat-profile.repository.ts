import {
  CHARACTER_CHAT_PROFILE_LIMIT,
  CharacterChatProfileSchema,
  type CharacterChatProfileRecord,
} from "@toonstudio/contracts/character-chat-profile";
import type { Pool } from "pg";

import { dbPool } from "../../platform/database";

export const ME_CHARACTER_CHAT_PROFILE_REPOSITORY = Symbol(
  "ME_CHARACTER_CHAT_PROFILE_REPOSITORY",
);

export interface MeCharacterChatProfileRepository {
  list(ownerId: string): Promise<readonly CharacterChatProfileRecord[]>;
  /** 저장하면 true, 프로필 상한에 걸리면 false. */
  save(ownerId: string, profile: CharacterChatProfileRecord): Promise<boolean>;
  remove(ownerId: string, profileId: string): Promise<void>;
}

interface ProfileRow {
  document: unknown;
}

function parseDocument(document: unknown): CharacterChatProfileRecord | null {
  const parsed = CharacterChatProfileSchema.safeParse(document);
  return parsed.success ? parsed.data : null;
}

/** 사용자 식별자는 세션에서만 받으며 기존 행의 소유자는 갱신하지 않는다. */
export class PostgresMeCharacterChatProfileRepository
  implements MeCharacterChatProfileRepository
{
  constructor(private readonly pool: Pick<Pool, "query"> = dbPool) {}

  async list(ownerId: string): Promise<readonly CharacterChatProfileRecord[]> {
    const result = await this.pool.query<ProfileRow>(
      `SELECT document FROM public.character_chat_profile
       WHERE "ownerId" = $1 ORDER BY "updatedAt" DESC LIMIT $2`,
      [ownerId, CHARACTER_CHAT_PROFILE_LIMIT],
    );
    return result.rows
      .map((row) => parseDocument(row.document))
      .filter((profile): profile is CharacterChatProfileRecord => profile !== null);
  }

  async save(
    ownerId: string,
    profile: CharacterChatProfileRecord,
  ): Promise<boolean> {
    // 신규 프로필은 상한 안에서만 만들고, 기존 프로필 갱신은 상한과 무관하게 허용한다.
    const result = await this.pool.query(
      `INSERT INTO public.character_chat_profile ("ownerId", "profileId", document)
       SELECT $1, $2, $3::jsonb
       WHERE EXISTS (
         SELECT 1 FROM public.character_chat_profile
         WHERE "ownerId" = $1 AND "profileId" = $2
       ) OR (
         SELECT count(*) FROM public.character_chat_profile WHERE "ownerId" = $1
       ) < $4
       ON CONFLICT ("ownerId", "profileId")
       DO UPDATE SET document = EXCLUDED.document, "updatedAt" = clock_timestamp()
       RETURNING "profileId"`,
      [ownerId, profile.id, JSON.stringify(profile), CHARACTER_CHAT_PROFILE_LIMIT],
    );
    return result.rows.length > 0;
  }

  async remove(ownerId: string, profileId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM public.character_chat_profile
       WHERE "ownerId" = $1 AND "profileId" = $2`,
      [ownerId, profileId],
    );
  }
}

export const meCharacterChatProfileRepositoryProvider = {
  provide: ME_CHARACTER_CHAT_PROFILE_REPOSITORY,
  useFactory: () => new PostgresMeCharacterChatProfileRepository(),
};
