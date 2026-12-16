import { z } from "zod";

/**
 * 기획 단계 문서의 서버 저장 계약.
 *
 * 웹 기획 모듈(구조 지도, 장면 카드, 단계 파이프라인)이 쓰는 데이터 모양을
 * 그대로 옮긴 것이다. 웹 모델이 순수 함수로 지키는 규칙(부모 순환 없음,
 * 장면 번호 연속, 승인 전 단계 건너뛰기 금지)을 서버 경계에서도 같은
 * 기준으로 검사해, 깨진 문서가 저장소에 들어가지 않게 한다.
 */

export const STUDIO_PLANNING_DOCUMENT_VERSION = 1;
export const STUDIO_PLANNING_DOCUMENT_MAX_BYTES = 2 * 1024 * 1024;

const id = z.string().trim().min(1).max(160);
const shortId = z.string().trim().min(1).max(120);

function documentBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function refineDocumentSize(
  value: unknown,
  context: z.RefinementCtx,
  label: string,
): void {
  if (documentBytes(value) > STUDIO_PLANNING_DOCUMENT_MAX_BYTES) {
    context.addIssue({
      code: "custom",
      message: `${label} 문서는 2 MiB 이하로 저장할 수 있어요.`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* 구조 지도                                                           */
/* ------------------------------------------------------------------ */

export const STORY_STRUCTURE_MAP_NODE_KINDS = [
  "work",
  "episode",
  "scene",
  "character",
  "place",
  "memo",
] as const;
export type StoryStructureMapNodeKind =
  (typeof STORY_STRUCTURE_MAP_NODE_KINDS)[number];

export const STORY_STRUCTURE_MAP_NODE_STATUSES = [
  "idea",
  "draft",
  "fixed",
] as const;
export type StoryStructureMapNodeStatus =
  (typeof STORY_STRUCTURE_MAP_NODE_STATUSES)[number];

export const STORY_STRUCTURE_MAP_NODE_COLORS = [
  "slate",
  "rose",
  "amber",
  "emerald",
  "sky",
  "violet",
] as const;
export type StoryStructureMapNodeColor =
  (typeof STORY_STRUCTURE_MAP_NODE_COLORS)[number];

export interface StoryStructureMapNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly kind: StoryStructureMapNodeKind;
  readonly title: string;
  readonly memo: string;
  readonly status: StoryStructureMapNodeStatus;
  readonly color: StoryStructureMapNodeColor;
  readonly x: number | null;
  readonly y: number | null;
  readonly collapsed: boolean;
}

export interface StoryStructureMapRelation {
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly label: string;
}

export interface StoryStructureMapDocument {
  readonly version: typeof STUDIO_PLANNING_DOCUMENT_VERSION;
  readonly nodes: readonly StoryStructureMapNode[];
  readonly relations: readonly StoryStructureMapRelation[];
}

export const STORY_STRUCTURE_MAP_MAX_NODES = 2_000;
export const STORY_STRUCTURE_MAP_MAX_RELATIONS = 4_000;

const storyMapNodeSchema = z
  .object({
    id: shortId,
    parentId: shortId.nullable(),
    kind: z.enum(STORY_STRUCTURE_MAP_NODE_KINDS),
    title: z.string().max(120),
    memo: z.string().max(2_000),
    status: z.enum(STORY_STRUCTURE_MAP_NODE_STATUSES),
    color: z.enum(STORY_STRUCTURE_MAP_NODE_COLORS),
    x: z.number().int().min(-1_000_000).max(1_000_000).nullable(),
    y: z.number().int().min(-1_000_000).max(1_000_000).nullable(),
    collapsed: z.boolean(),
  })
  .strict();

const storyMapRelationSchema = z
  .object({
    id: shortId,
    fromId: shortId,
    toId: shortId,
    label: z.string().max(60),
  })
  .strict();

export const StoryStructureMapDocumentSchema: z.ZodType<StoryStructureMapDocument> =
  z
    .object({
      version: z.literal(STUDIO_PLANNING_DOCUMENT_VERSION),
      nodes: z.array(storyMapNodeSchema).max(STORY_STRUCTURE_MAP_MAX_NODES),
      relations: z
        .array(storyMapRelationSchema)
        .max(STORY_STRUCTURE_MAP_MAX_RELATIONS),
    })
    .strict()
    .superRefine((document, context) => {
      refineDocumentSize(document, context, "구조 지도");
      const nodeIds = new Set<string>();
      for (const node of document.nodes) {
        if (nodeIds.has(node.id)) {
          context.addIssue({
            code: "custom",
            message: "구조 지도 노드 식별자가 중복됐어요.",
            path: ["nodes"],
          });
          return;
        }
        nodeIds.add(node.id);
      }
      const parentOf = new Map(
        document.nodes.map((node) => [node.id, node.parentId] as const),
      );
      for (const node of document.nodes) {
        if (node.parentId === null) continue;
        if (!nodeIds.has(node.parentId) || node.parentId === node.id) {
          context.addIssue({
            code: "custom",
            message: "구조 지도 노드의 부모를 찾을 수 없어요.",
            path: ["nodes"],
          });
          return;
        }
        const visited = new Set<string>([node.id]);
        let cursor: string | null = node.parentId;
        while (cursor !== null) {
          if (visited.has(cursor)) {
            context.addIssue({
              code: "custom",
              message: "구조 지도 노드 부모가 순환해요.",
              path: ["nodes"],
            });
            return;
          }
          visited.add(cursor);
          cursor = parentOf.get(cursor) ?? null;
        }
      }
      const relationIds = new Set<string>();
      const relationPairs = new Set<string>();
      for (const relation of document.relations) {
        if (relationIds.has(relation.id)) {
          context.addIssue({
            code: "custom",
            message: "구조 지도 연결 식별자가 중복됐어요.",
            path: ["relations"],
          });
          return;
        }
        relationIds.add(relation.id);
        if (
          relation.fromId === relation.toId ||
          !nodeIds.has(relation.fromId) ||
          !nodeIds.has(relation.toId)
        ) {
          context.addIssue({
            code: "custom",
            message: "구조 지도 연결의 양끝 노드를 찾을 수 없어요.",
            path: ["relations"],
          });
          return;
        }
        const pair = `${relation.fromId}\n${relation.toId}`;
        if (relationPairs.has(pair)) {
          context.addIssue({
            code: "custom",
            message: "같은 노드 쌍을 두 번 연결할 수 없어요.",
            path: ["relations"],
          });
          return;
        }
        relationPairs.add(pair);
      }
    });

export function emptyStoryStructureMapDocument(): StoryStructureMapDocument {
  return { version: STUDIO_PLANNING_DOCUMENT_VERSION, nodes: [], relations: [] };
}

/* ------------------------------------------------------------------ */
/* 장면 카드                                                           */
/* ------------------------------------------------------------------ */

export interface StructureSceneCard {
  readonly id: string;
  readonly templateId: string | null;
  readonly beatKey: string | null;
  readonly order: number;
  readonly sceneNumber: number;
  readonly title: string;
  readonly guide: string;
  readonly goal: string;
  readonly conflict: string;
  readonly turn: string;
  readonly characterIds: readonly string[];
  readonly locationId: string | null;
  readonly episodeId: string | null;
  readonly position: number | null;
}

export interface SceneCardDocument {
  readonly version: typeof STUDIO_PLANNING_DOCUMENT_VERSION;
  readonly cards: readonly StructureSceneCard[];
}

export const SCENE_CARD_MAX_CARDS = 1_000;

const sceneCardSchema = z
  .object({
    id,
    templateId: shortId.nullable(),
    beatKey: shortId.nullable(),
    order: z.number().int().min(0).max(SCENE_CARD_MAX_CARDS),
    sceneNumber: z.number().int().min(1).max(SCENE_CARD_MAX_CARDS + 1),
    title: z.string().max(200),
    guide: z.string().max(1_000),
    goal: z.string().max(2_000),
    conflict: z.string().max(2_000),
    turn: z.string().max(2_000),
    characterIds: z.array(id).max(50),
    locationId: id.nullable(),
    episodeId: id.nullable(),
    position: z.number().finite().min(0).max(1).nullable(),
  })
  .strict();

export const SceneCardDocumentSchema: z.ZodType<SceneCardDocument> = z
  .object({
    version: z.literal(STUDIO_PLANNING_DOCUMENT_VERSION),
    cards: z.array(sceneCardSchema).max(SCENE_CARD_MAX_CARDS),
  })
  .strict()
  .superRefine((document, context) => {
    refineDocumentSize(document, context, "장면 카드");
    const cardIds = new Set<string>();
    const templateBeats = new Set<string>();
    document.cards.forEach((card, index) => {
      if (card.order !== index || card.sceneNumber !== index + 1) {
        context.addIssue({
          code: "custom",
          message: "장면 카드 순서와 장면 번호는 0/1부터 연속이어야 해요.",
          path: ["cards", index],
        });
      }
      if (cardIds.has(card.id)) {
        context.addIssue({
          code: "custom",
          message: "장면 카드 식별자가 중복됐어요.",
          path: ["cards", index],
        });
      }
      cardIds.add(card.id);
      if ((card.templateId === null) !== (card.beatKey === null)) {
        context.addIssue({
          code: "custom",
          message: "템플릿 장면 카드는 템플릿과 비트를 함께 가져야 해요.",
          path: ["cards", index],
        });
      }
      if (card.templateId !== null && card.beatKey !== null) {
        const beat = `${card.templateId}\n${card.beatKey}`;
        if (templateBeats.has(beat)) {
          context.addIssue({
            code: "custom",
            message: "같은 템플릿 비트의 장면 카드가 중복됐어요.",
            path: ["cards", index],
          });
        }
        templateBeats.add(beat);
      }
      if (new Set(card.characterIds).size !== card.characterIds.length) {
        context.addIssue({
          code: "custom",
          message: "장면 카드 등장인물이 중복됐어요.",
          path: ["cards", index, "characterIds"],
        });
      }
    });
  });

export function emptySceneCardDocument(): SceneCardDocument {
  return { version: STUDIO_PLANNING_DOCUMENT_VERSION, cards: [] };
}

/* ------------------------------------------------------------------ */
/* 단계 파이프라인: 키워드 → 로그라인 → 시놉시스 → 트리트먼트 → 시나리오 */
/* ------------------------------------------------------------------ */

export const STORY_STAGE_IDS = [
  "keywords",
  "logline",
  "synopsis",
  "treatment",
  "scenario",
] as const;
export type StoryStageId = (typeof STORY_STAGE_IDS)[number];

export const STORY_STAGE_MAX_LENGTH: Readonly<Record<StoryStageId, number>> =
  Object.freeze({
    keywords: 500,
    logline: 200,
    synopsis: 2_000,
    treatment: 8_000,
    scenario: 12_000,
  });

export const STORY_STAGE_STATUSES = [
  "empty",
  "draft",
  "in-review",
  "approved",
  "changes-requested",
] as const;
export type StoryStageStatus = (typeof STORY_STAGE_STATUSES)[number];

export interface StoryStageDecision {
  readonly kind: "approved" | "changes-requested";
  readonly decidedBy: string;
  readonly decidedAt: number;
  readonly note: string;
}

export interface StoryStageState {
  readonly stageId: StoryStageId;
  readonly status: StoryStageStatus;
  readonly text: string;
  readonly revision: number;
  readonly stale: boolean;
  readonly updatedAt: number;
  readonly decisions: readonly StoryStageDecision[];
}

export interface StoryStagePipelineDocument {
  readonly version: typeof STUDIO_PLANNING_DOCUMENT_VERSION;
  readonly workId: string;
  readonly stages: Readonly<Record<StoryStageId, StoryStageState>>;
}

const storyStageDecisionSchema = z
  .object({
    kind: z.enum(["approved", "changes-requested"]),
    decidedBy: z.string().trim().min(1).max(160),
    decidedAt: z.number().int().min(0),
    note: z.string().max(2_000),
  })
  .strict()
  .superRefine((decision, context) => {
    if (decision.kind === "changes-requested" && !decision.note.trim()) {
      context.addIssue({
        code: "custom",
        message: "수정 요청에는 사유가 필요해요.",
        path: ["note"],
      });
    }
  });

function storyStageStateSchema(stageId: StoryStageId) {
  return z
    .object({
      stageId: z.literal(stageId),
      status: z.enum(STORY_STAGE_STATUSES),
      text: z.string().max(STORY_STAGE_MAX_LENGTH[stageId]),
      revision: z.number().int().min(0).max(1_000_000),
      stale: z.boolean(),
      updatedAt: z.number().int().min(0),
      decisions: z.array(storyStageDecisionSchema).max(500),
    })
    .strict()
    .superRefine((stage, context) => {
      if (stage.status === "empty" && stage.text !== "") {
        context.addIssue({
          code: "custom",
          message: "비어 있는 단계는 본문을 가질 수 없어요.",
          path: ["text"],
        });
      }
      if (stage.status !== "empty" && !stage.text.trim()) {
        context.addIssue({
          code: "custom",
          message: "초안 이상 단계는 본문이 필요해요.",
          path: ["text"],
        });
      }
    });
}

export const StoryStagePipelineDocumentSchema: z.ZodType<StoryStagePipelineDocument> =
  z
    .object({
      version: z.literal(STUDIO_PLANNING_DOCUMENT_VERSION),
      workId: id,
      stages: z
        .object({
          keywords: storyStageStateSchema("keywords"),
          logline: storyStageStateSchema("logline"),
          synopsis: storyStageStateSchema("synopsis"),
          treatment: storyStageStateSchema("treatment"),
          scenario: storyStageStateSchema("scenario"),
        })
        .strict(),
    })
    .strict()
    .superRefine((document, context) => {
      refineDocumentSize(document, context, "단계 파이프라인");
      // 앞 단계가 승인 전이면 뒤 단계 본문은 근거가 낡은(stale) 상태로만 남을 수 있다.
      // 승인된 단계를 다시 쓰면 웹 모델이 뒤 단계를 stale로 표시하기 때문이다.
      for (let index = 1; index < STORY_STAGE_IDS.length; index += 1) {
        const stageId = STORY_STAGE_IDS[index] as StoryStageId;
        const previousId = STORY_STAGE_IDS[index - 1] as StoryStageId;
        const stage = document.stages[stageId];
        const previous = document.stages[previousId];
        if (
          stage.status !== "empty" &&
          previous.status !== "approved" &&
          !stage.stale
        ) {
          context.addIssue({
            code: "custom",
            message: "앞 단계가 승인되기 전에는 다음 단계를 쓸 수 없어요.",
            path: ["stages", stageId],
          });
        }
      }
    });

function emptyStoryStageState(stageId: StoryStageId): StoryStageState {
  return {
    stageId,
    status: "empty",
    text: "",
    revision: 0,
    stale: false,
    updatedAt: 0,
    decisions: [],
  };
}

export function emptyStoryStagePipelineDocument(
  workId: string,
): StoryStagePipelineDocument {
  return {
    version: STUDIO_PLANNING_DOCUMENT_VERSION,
    workId,
    stages: {
      keywords: emptyStoryStageState("keywords"),
      logline: emptyStoryStageState("logline"),
      synopsis: emptyStoryStageState("synopsis"),
      treatment: emptyStoryStageState("treatment"),
      scenario: emptyStoryStageState("scenario"),
    },
  };
}
