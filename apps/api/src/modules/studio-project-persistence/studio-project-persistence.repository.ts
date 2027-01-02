import {
  emptyCharacterIdentityAnchorBibleDocument,
  emptyStudioCandidateDecisionDocument,
} from "@toonstudio/contracts/studio-creation-persistence";
import {
  emptySceneCardDocument,
  emptyStoryStagePipelineDocument,
  emptyStoryStructureMapDocument,
} from "@toonstudio/contracts/studio-planning-persistence";
import { emptyStudioStoryContiDocument } from "@toonstudio/contracts/studio-story-conti-persistence";
import {
  StudioProjectMemberSchema,
  type SaveStudioProjectMember,
  type StudioProjectMember,
} from "@toonstudio/contracts/studio-project-access";
import type { Pool } from "pg";

import { dbPool } from "../../platform/database";

import {
  StudioProjectPersistenceDocumentSchemas,
  type StudioProjectDocumentSnapshot,
  type StudioProjectPersistenceDocument,
  type StudioProjectPersistenceDocuments,
  type StudioProjectPersistenceKind,
} from "./studio-project-persistence.dto";

export const STUDIO_PROJECT_PERSISTENCE_REPOSITORY = Symbol(
  "STUDIO_PROJECT_PERSISTENCE_REPOSITORY",
);

/** 문서 종류별 테이블. 이름은 이 목록 밖에서 만들지 않는다. */
const TABLES: Readonly<Record<StudioProjectPersistenceKind, string>> = {
  "story-structure-map": "studio_story_structure_map",
  "scene-cards": "studio_scene_card_document",
  "story-stage-pipeline": "studio_story_stage_pipeline",
  "candidate-decisions": "studio_candidate_decision_document",
  "identity-anchor-bible": "studio_identity_anchor_bible",
  "story-conti": "studio_story_conti_document",
};

export interface StudioProjectPersistenceRepository {
  get<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    ownerId: string,
    projectId: string,
  ): Promise<StudioProjectDocumentSnapshot<Kind>>;
  save<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    ownerId: string,
    projectId: string,
    baseRevision: number,
    document: StudioProjectPersistenceDocuments[Kind],
  ): Promise<StudioProjectDocumentSnapshot<Kind> | null>;
  getMember(
    ownerId: string,
    projectId: string,
    userId: string,
  ): Promise<StudioProjectMember | null>;
  listMembers(
    ownerId: string,
    projectId: string,
  ): Promise<readonly StudioProjectMember[]>;
  saveMember(
    ownerId: string,
    projectId: string,
    userId: string,
    invitedBy: string,
    input: SaveStudioProjectMember,
  ): Promise<StudioProjectMember>;
  revokeMember(
    ownerId: string,
    projectId: string,
    userId: string,
  ): Promise<StudioProjectMember | null>;
  respondMemberInvite(
    ownerId: string,
    projectId: string,
    userId: string,
    accept: boolean,
  ): Promise<StudioProjectMember | null>;
  listSharedProjects(
    userId: string,
  ): Promise<readonly StudioProjectMember[]>;
}

interface MemberRow {
  owner_id: string;
  project_id: string;
  user_id: string;
  role: string;
  status: string;
  invited_by: string | null;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const MEMBER_COLUMNS =
  "owner_id, project_id, user_id, role, status, invited_by, expires_at, created_at, updated_at";

function member(row: MemberRow): StudioProjectMember {
  return StudioProjectMemberSchema.parse({
    ownerId: row.owner_id,
    projectId: row.project_id,
    userId: row.user_id,
    role: row.role,
    status: row.status,
    invitedBy: row.invited_by,
    expiresAt: row.expires_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  });
}

interface DocumentRow {
  owner_id: string;
  project_id: string;
  revision: number;
  document: unknown;
  updated_at: Date;
}

function emptyDocument<Kind extends StudioProjectPersistenceKind>(
  kind: Kind,
  projectId: string,
): StudioProjectPersistenceDocuments[Kind] {
  switch (kind) {
    case "story-structure-map":
      return emptyStoryStructureMapDocument() as StudioProjectPersistenceDocuments[Kind];
    case "scene-cards":
      return emptySceneCardDocument() as StudioProjectPersistenceDocuments[Kind];
    case "story-stage-pipeline":
      return emptyStoryStagePipelineDocument(
        projectId,
      ) as StudioProjectPersistenceDocuments[Kind];
    case "candidate-decisions":
      return emptyStudioCandidateDecisionDocument() as StudioProjectPersistenceDocuments[Kind];
    case "identity-anchor-bible":
      return emptyCharacterIdentityAnchorBibleDocument() as StudioProjectPersistenceDocuments[Kind];
    case "story-conti":
      return emptyStudioStoryContiDocument(projectId) as StudioProjectPersistenceDocuments[Kind];
  }
}

function snapshot<Kind extends StudioProjectPersistenceKind>(
  kind: Kind,
  row: DocumentRow,
): StudioProjectDocumentSnapshot<Kind> {
  return {
    ownerId: row.owner_id,
    projectId: row.project_id,
    revision: row.revision,
    document: StudioProjectPersistenceDocumentSchemas[kind].parse(
      row.document,
    ) as StudioProjectPersistenceDocuments[Kind],
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * 소유자와 프로젝트를 함께 키로 쓰는 문서·멤버 저장소.
 * 사용자 식별자는 세션에서만 받으며 기존 행의 소유자는 갱신하지 않는다.
 * 저장은 기준 리비전이 맞을 때만 반영되는 낙관적 동시성 방식이다.
 */
export class PostgresStudioProjectPersistenceRepository
  implements StudioProjectPersistenceRepository
{
  constructor(private readonly pool: Pick<Pool, "query"> = dbPool) {}

  async get<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    ownerId: string,
    projectId: string,
  ): Promise<StudioProjectDocumentSnapshot<Kind>> {
    const result = await this.pool.query<DocumentRow>(
      `SELECT owner_id, project_id, revision, document, updated_at
       FROM public.${TABLES[kind]}
       WHERE owner_id = $1 AND project_id = $2`,
      [ownerId, projectId],
    );
    const row = result.rows[0];
    if (row) return snapshot(kind, row);
    return {
      ownerId,
      projectId,
      revision: 0,
      document: emptyDocument(kind, projectId),
      updatedAt: null,
    };
  }

  async save<Kind extends StudioProjectPersistenceKind>(
    kind: Kind,
    ownerId: string,
    projectId: string,
    baseRevision: number,
    document: StudioProjectPersistenceDocuments[Kind],
  ): Promise<StudioProjectDocumentSnapshot<Kind> | null> {
    const table = TABLES[kind];
    const payload = JSON.stringify(document as StudioProjectPersistenceDocument);
    // 생성과 수정을 분리한다. baseRevision > 0인 수정을 INSERT의 WHERE로 걸러 버리면
    // ON CONFLICT UPDATE 자체가 실행되지 않으므로 명시적인 조건부 UPDATE가 필요하다.
    const result =
      baseRevision === 0
        ? await this.pool.query<DocumentRow>(
            `INSERT INTO public.${table} (owner_id, project_id, revision, document)
             VALUES ($1, $2, 1, $3::jsonb)
             ON CONFLICT (owner_id, project_id) DO NOTHING
             RETURNING owner_id, project_id, revision, document, updated_at`,
            [ownerId, projectId, payload],
          )
        : await this.pool.query<DocumentRow>(
            `UPDATE public.${table}
             SET revision = revision + 1, document = $4::jsonb,
                 updated_at = clock_timestamp()
             WHERE owner_id = $1 AND project_id = $2 AND revision = $3
             RETURNING owner_id, project_id, revision, document, updated_at`,
            [ownerId, projectId, baseRevision, payload],
          );
    const row = result.rows[0];
    return row ? snapshot(kind, row) : null;
  }
  async getMember(ownerId: string, projectId: string, userId: string) {
    const result = await this.pool.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS} FROM public.studio_project_member
       WHERE owner_id = $1 AND project_id = $2 AND user_id = $3`,
      [ownerId, projectId, userId],
    );
    const row = result.rows[0];
    return row ? member(row) : null;
  }

  async listMembers(ownerId: string, projectId: string) {
    const result = await this.pool.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS} FROM public.studio_project_member
       WHERE owner_id = $1 AND project_id = $2
       ORDER BY created_at, user_id LIMIT 200`,
      [ownerId, projectId],
    );
    return result.rows.map(member);
  }

  async saveMember(
    ownerId: string,
    projectId: string,
    userId: string,
    invitedBy: string,
    input: SaveStudioProjectMember,
  ) {
    // 역할 변경은 기존 상태를 유지하고, 거절·철회된 멤버를 다시 부르면
    // 초대 대기로 되돌린다. 활성 멤버의 역할만 바꾸는 경우 재수락은 없다.
    const result = await this.pool.query<MemberRow>(
      `INSERT INTO public.studio_project_member
         (owner_id, project_id, user_id, role, status, invited_by, expires_at)
       VALUES ($1, $2, $3, $4, 'pending', $5, $6)
       ON CONFLICT (owner_id, project_id, user_id) DO UPDATE SET
         role = EXCLUDED.role,
         status = CASE
           WHEN studio_project_member.status IN ('declined', 'revoked')
             THEN 'pending'
           ELSE studio_project_member.status
         END,
         invited_by = EXCLUDED.invited_by,
         expires_at = EXCLUDED.expires_at,
         updated_at = clock_timestamp()
       RETURNING ${MEMBER_COLUMNS}`,
      [
        ownerId,
        projectId,
        userId,
        input.role,
        invitedBy,
        input.role === "guest" ? (input.expiresAt ?? null) : null,
      ],
    );
    return member(result.rows[0] as MemberRow);
  }

  async revokeMember(ownerId: string, projectId: string, userId: string) {
    const result = await this.pool.query<MemberRow>(
      `UPDATE public.studio_project_member
       SET status = 'revoked', updated_at = clock_timestamp()
       WHERE owner_id = $1 AND project_id = $2 AND user_id = $3
         AND status <> 'revoked'
       RETURNING ${MEMBER_COLUMNS}`,
      [ownerId, projectId, userId],
    );
    const row = result.rows[0];
    return row ? member(row) : null;
  }

  async respondMemberInvite(
    ownerId: string,
    projectId: string,
    userId: string,
    accept: boolean,
  ) {
    const result = await this.pool.query<MemberRow>(
      `UPDATE public.studio_project_member
       SET status = $4, updated_at = clock_timestamp()
       WHERE owner_id = $1 AND project_id = $2 AND user_id = $3
         AND status = 'pending'
       RETURNING ${MEMBER_COLUMNS}`,
      [ownerId, projectId, userId, accept ? "active" : "declined"],
    );
    const row = result.rows[0];
    return row ? member(row) : null;
  }

  async listSharedProjects(userId: string) {
    const result = await this.pool.query<MemberRow>(
      `SELECT ${MEMBER_COLUMNS} FROM public.studio_project_member
       WHERE user_id = $1 AND status IN ('pending', 'active')
       ORDER BY updated_at DESC LIMIT 200`,
      [userId],
    );
    return result.rows.map(member);
  }
}

export const studioProjectPersistenceRepositoryProvider = {
  provide: STUDIO_PROJECT_PERSISTENCE_REPOSITORY,
  useFactory: () => new PostgresStudioProjectPersistenceRepository(),
};
