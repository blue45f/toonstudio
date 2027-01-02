import {
  CharacterIdentityAnchorBibleDocumentSchema,
  StudioCandidateDecisionDocumentSchema,
  type CharacterIdentityAnchorBibleDocument,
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
  type StudioStoryContiDocument,
} from "@toonstudio/contracts/studio-story-conti-persistence";
import type {
  StudioProjectPermissions,
  StudioProjectRole,
} from "@toonstudio/contracts/studio-project-access";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";

/**
 * 프로젝트 문서 저장의 전송 모양. 문서 자체의 규칙은 공유 계약이 소유하고,
 * 여기서는 저장 요청 봉투(기대 소유자, 기준 리비전)와 응답 스냅샷만 정한다.
 */

export const StudioProjectPersistenceKinds = [
  "story-structure-map",
  "scene-cards",
  "story-stage-pipeline",
  "candidate-decisions",
  "identity-anchor-bible",
  "story-conti",
] as const;
export type StudioProjectPersistenceKind =
  (typeof StudioProjectPersistenceKinds)[number];

export interface StudioProjectPersistenceDocuments {
  "story-structure-map": StoryStructureMapDocument;
  "scene-cards": SceneCardDocument;
  "story-stage-pipeline": StoryStagePipelineDocument;
  "candidate-decisions": StudioCandidateDecisionDocument;
  "identity-anchor-bible": CharacterIdentityAnchorBibleDocument;
  "story-conti": StudioStoryContiDocument;
}

export type StudioProjectPersistenceDocument =
  StudioProjectPersistenceDocuments[StudioProjectPersistenceKind];

export const StudioProjectPersistenceDocumentSchemas: {
  readonly [Kind in StudioProjectPersistenceKind]: z.ZodType<
    StudioProjectPersistenceDocuments[Kind]
  >;
} = {
  "story-structure-map": StoryStructureMapDocumentSchema,
  "scene-cards": SceneCardDocumentSchema,
  "story-stage-pipeline": StoryStagePipelineDocumentSchema,
  "candidate-decisions": StudioCandidateDecisionDocumentSchema,
  "identity-anchor-bible": CharacterIdentityAnchorBibleDocumentSchema,
  "story-conti": StudioStoryContiDocumentSchema,
};

export const STUDIO_PROJECT_PERSISTENCE_LABELS: Readonly<
  Record<StudioProjectPersistenceKind, string>
> = {
  "story-structure-map": "구조 지도",
  "scene-cards": "장면 카드",
  "story-stage-pipeline": "단계 파이프라인",
  "candidate-decisions": "후보 결정",
  "identity-anchor-bible": "정체성 앵커 바이블",
  "story-conti": "기획 콘티",
};

const ownerIdSchema = z.string().trim().min(1).max(160);
export const StudioProjectIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(
    (value) =>
      ![...value].some((character) => {
        const codePoint = character.codePointAt(0) ?? 0;
        return codePoint <= 31 || (codePoint >= 127 && codePoint <= 159);
      }),
    "프로젝트 식별자에 제어 문자를 사용할 수 없어요.",
  );

export const StudioProjectPersistenceParamsSchema = z
  .object({ projectId: StudioProjectIdSchema })
  .strict();
export class StudioProjectPersistenceParamsDto extends createZodDto(
  StudioProjectPersistenceParamsSchema,
) {}

function saveDocumentSchema<Kind extends StudioProjectPersistenceKind>(
  kind: Kind,
) {
  return z
    .object({
      expectedOwnerId: ownerIdSchema,
      baseRevision: z.number().int().min(0).max(2_147_483_646),
      document: StudioProjectPersistenceDocumentSchemas[kind],
    })
    .strict();
}

export const SaveStoryStructureMapSchema = saveDocumentSchema("story-structure-map");
export const SaveSceneCardDocumentSchema = saveDocumentSchema("scene-cards");
export const SaveStoryStagePipelineSchema = saveDocumentSchema("story-stage-pipeline");
export const SaveCandidateDecisionDocumentSchema =
  saveDocumentSchema("candidate-decisions");
export const SaveIdentityAnchorBibleSchema =
  saveDocumentSchema("identity-anchor-bible");
export const SaveStoryContiDocumentSchema = saveDocumentSchema("story-conti");

export type SaveStudioProjectDocument<Kind extends StudioProjectPersistenceKind> = {
  readonly expectedOwnerId: string;
  readonly baseRevision: number;
  readonly document: StudioProjectPersistenceDocuments[Kind];
};

export interface StudioProjectDocumentSnapshot<Kind extends StudioProjectPersistenceKind> {
  readonly ownerId: string;
  readonly projectId: string;
  readonly revision: number;
  readonly document: StudioProjectPersistenceDocuments[Kind];
  readonly updatedAt: string | null;
}

/** 응답 스냅샷. 행위자의 역할·권한을 함께 실어 화면이 같은 판정을 쓴다. */
export interface StudioProjectDocumentView<Kind extends StudioProjectPersistenceKind>
  extends StudioProjectDocumentSnapshot<Kind> {
  readonly role: StudioProjectRole;
  readonly permissions: StudioProjectPermissions;
}
