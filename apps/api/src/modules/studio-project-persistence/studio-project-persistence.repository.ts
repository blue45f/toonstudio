import {
  emptyCharacterIdentityAnchorBibleDocument,
  emptyStudioCandidateDecisionDocument,
} from "@toonstudio/contracts/studio-creation-persistence";
import {
  emptySceneCardDocument,
  emptyStoryStagePipelineDocument,
  emptyStoryStructureMapDocument,
} from "@toonstudio/contracts/studio-planning-persistence";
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
 * 소유자와 프로젝트를 함께 키로 쓰는 문서 저장소.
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
}

export const studioProjectPersistenceRepositoryProvider = {
  provide: STUDIO_PROJECT_PERSISTENCE_REPOSITORY,
  useFactory: () => new PostgresStudioProjectPersistenceRepository(),
};
