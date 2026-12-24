import { assertStudioAuthoringDocument } from "@toonstudio/contracts/studio-authoring-reader";
import { assertStudioAutoColorLayerPairElement } from "@toonstudio/contracts/studio-auto-color-layer-pair";
import { STUDIO_CANVAS_MIN_WIDTH, STUDIO_CANVAS_MAX_WIDTH } from "@toonstudio/contracts/studio-authoring-geometry";
import { isStudioPrintFrames } from "@toonstudio/contracts/studio-print-frame";
import { assertStudioNormalLightingElement } from "../shading/studio-normal-lighting-document";
import { STUDIO_PROJECT_MAX_PAGES } from "../page/studio-page-constants";
import { assertStudioLegacyPigmentArchiveElement } from "@toonstudio/contracts/studio-legacy-pigment-archive";
import { hasStudioBg3dSixPassImageMarker } from "../studio-cuttoon-editor/runtime/bg3d-six-pass/studio-bg3d-six-pass-persistence-markers";
import { parseStudioPsdSource } from "../export/studio-psd-source";
import { canonicalizeStudioBundleCreditElement } from "../catalog/studio-bundle-source-credit";
import { parseStudioSavedSelectionLibrary } from "../workspace/saved-selections";
import { canonicalizeStudioLiveAdjustmentElement } from "../contracts/studio-live-adjustment-contract";
import { parseStudioColorProofDocument } from "../color/studio-color-proof-document";
import { z } from "zod";
import { hasStudioBg3dSixPassBundleStateEnvelope } from "@toonstudio/contracts/studio-bg3d-six-pass-reference";

import { hydrateStudioAiImageReferenceDocument } from "../ai/studio-ai-image-reference-roles";
import {
  normalizeStudioAiProvenanceDocument,
  type StudioAiProvenanceDocument,
} from "../ai/studio-ai-provenance";
import {
  STUDIO_BG3D_SCENE_DOCUMENT_KIND,
  migrateStudioBg3dSceneDocument,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "../contracts/studio-bg3d-scene-document";
import { parseStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { parseStudioDrawingPracticeDocument } from "../drawing/drawing-practice-document";
import {
  parseStudioLinked3dRenderDocument,
  parseStudioLinked3dCorrectionProvenance,
  validateStudioLinked3dRenderDocumentAgainstPage,
  validateStudioLinked3dReservedPageState,
  type StudioLinked3dRenderElementLike,
} from "../workspace/linked-3d-render-document";
import { resolveStudioLinked3dError } from "../status-i18n/studio-producer-error-i18n-linked3d";
import { normalizePageReviewState } from "../studio-page-review";
import { parseStudioLayerComps } from "../layer/studio-layer-comps-document";
import { studioPageToCrdtPage } from "../live/studio-crdt-page-payload";
import { hasStudioSixPassBundleProjectContent } from "../studio-project-version";
import { resolveStudioProjectFileVersion } from "../save-first/studio-project-reader-version";
import { parseStudioReferenceBoardDocument } from "../studio-reference-board";
import { migrateStudioShared3dStageCollectionDocument } from "../contracts/studio-shared-3d-stage-collection-normalize";
import {
  STUDIO_VRM_SCENE_DOCUMENT_KIND,
  migrateStudioVrmSceneDocument,
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
} from "../contracts/studio-vrm-scene-document";

export const STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER = 10_000;

export { STUDIO_PROJECT_MAX_PAGES };
export const STUDIO_PROJECT_MAX_CANVAS_HEIGHT = 100_000;

const OptionalAiProvenanceSchema = z
  .unknown()
  .optional()
  .transform((value): StudioAiProvenanceDocument | undefined =>
    value === undefined ? undefined : normalizeStudioAiProvenanceDocument(value)
  );

const ProjectPageSchema = z
  .object({
    id: z.string().min(1),
    elements: z.array(z.unknown()).max(STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER),
    bg: z.string(),
    bgGrad: z.array(z.string()).nullable(),
    canvasW: z.number().int().min(STUDIO_CANVAS_MIN_WIDTH).max(STUDIO_CANVAS_MAX_WIDTH).optional(),
    canvasH: z.number().finite().positive().max(STUDIO_PROJECT_MAX_CANVAS_HEIGHT),
    shared3dStage: z.unknown().optional(),
    linked3dRender: z.unknown().optional(),
  })
  .passthrough();

const CommonProjectSchema = z.object({
  title: z.string().max(200).default(""),
  description: z.string().max(10_000).default(""),
  tagsText: z.string().max(2_000).default(""),
  currentPageId: z.string().optional(),
  webtoonTheme: z.enum(["classic", "soft", "vivid"]).default("classic"),
  panelGutter: z.number().finite().min(0).max(500).default(24),
  master: z.unknown().optional(),
  characterBible: z.unknown().optional(),
  writerRoom: z.unknown().optional(),
  comments: z.unknown().optional(),
  releaseSchedule: z.unknown().optional(),
  publicationAnalytics: z.unknown().optional(),
  /** Project-owned pose/reference board. Binary bytes live in the asset archive, never here. */
  referenceBoard: z.unknown().optional(),
  /** Metadata-only AI role references. Binary bytes stay in the content-addressed asset store. */
  aiImageReferences: z
    .unknown()
    .optional()
    .transform((value) =>
      value === undefined ? undefined : hydrateStudioAiImageReferenceDocument(value)
    ),
  /** Private operation history; hydration always strips raw prompt fields by default. */
  aiProvenance: OptionalAiProvenanceSchema,
  // 목적지 정책은 자주 바뀌므로 프로젝트 파서는 느슨하게 보존하고, UI에서 별도 정규화한다.
  publishPack: z.unknown().optional(),
});

const CurrentProjectSchema = CommonProjectSchema.extend({
  version: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6), z.literal(7), z.literal(8)]),
  savedAt: z.string().optional(),
  pagesList: z.array(ProjectPageSchema).min(1).max(STUDIO_PROJECT_MAX_PAGES),
}).passthrough();

const LegacyProjectSchema = z
  .object({
    version: z.union([z.literal("1.0"), z.literal(1)]).optional(),
    title: z.string().max(200).default(""),
    pages: z.array(ProjectPageSchema).min(1).max(STUDIO_PROJECT_MAX_PAGES),
    master: z.unknown().optional(),
    writerRoom: z.unknown().optional(),
    aiProvenance: OptionalAiProvenanceSchema,
  })
  .passthrough();

export type StudioProjectFile = z.infer<typeof CurrentProjectSchema>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * `elements` intentionally remains open-ended for the large Studio element union, but canonical
 * BG3D metadata is a persistence/security boundary of its own. Validate that one optional field
 * without cloning or narrowing unrelated element data. Invalid current/future versions fail the
 * project import rather than silently removing a scene the creator expects to re-edit.
 */
function canonicalizeBg3dSceneElement(value: unknown): unknown {
  if (!isRecord(value) || value.type !== "image" || value.bg3dScene === undefined) {
    return value;
  }
  const migrated =
    isRecord(value.bg3dScene) &&
    value.bg3dScene.kind === STUDIO_BG3D_SCENE_DOCUMENT_KIND
      ? migrateStudioBg3dSceneDocument(value.bg3dScene)
      : null;
  const serialized = serializeStudioBg3dSceneDocument(migrated);
  const scene = serialized ? parseStudioBg3dSceneDocument(serialized) : null;
  if (!scene) {
    throw new Error("3D 배경 장면 데이터가 손상되었거나 지원하지 않는 버전이에요.");
  }
  return { ...value, bg3dScene: scene };
}

function canonicalizeVrmSceneElement(value: unknown): unknown {
  if (!isRecord(value) || value.type !== "image" || value.vrmScene === undefined) {
    return value;
  }
  const migrated =
    isRecord(value.vrmScene)
    && value.vrmScene.kind === STUDIO_VRM_SCENE_DOCUMENT_KIND
      ? migrateStudioVrmSceneDocument(value.vrmScene)
      : null;
  const serialized = serializeStudioVrmSceneDocument(migrated);
  const scene = serialized ? parseStudioVrmSceneDocument(serialized) : null;
  if (!scene) {
    throw new Error("3D 데생 인형 장면 데이터가 손상되었거나 지원하지 않는 버전이에요.");
  }
  return { ...value, vrmScene: scene };
}

function canonicalizeStudio3dSceneElement(value: unknown): unknown {
  assertStudioNormalLightingElement(value);
  assertStudioAutoColorLayerPairElement(value);
  assertStudioLegacyPigmentArchiveElement(value);
  if (isRecord(value) && value.legacyPigmentArchive !== undefined && value.linked3dCorrection !== undefined
    && !parseStudioLinked3dCorrectionProvenance(value.linked3dCorrection)) throw new Error("보관 원본의 3D 보정 출처가 올바르지 않아요.");
  value = canonicalizeStudioBundleCreditElement(value);
  if (isRecord(value) && value.psdSource !== undefined) {
    const source = parseStudioPsdSource(value.psdSource);
    if (!source) throw new Error("PSD 원본 참조가 손상되어 프로젝트를 열 수 없어요.");
    value = { ...value, psdSource: source };
  }
  if (isRecord(value) && value.type === "image" && value.savedSelections !== undefined) {
    value = { ...value, savedSelections: parseStudioSavedSelectionLibrary(value.savedSelections) };
  }
  return canonicalizeStudioLiveAdjustmentElement(canonicalizeVrmSceneElement(canonicalizeBg3dSceneElement(value)));
}

function canonicalizeBg3dSceneElements(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  if (value.length > STUDIO_PROJECT_MAX_ELEMENTS_PER_PAGE_OR_MASTER) {
    throw new Error("마스터 요소 수가 프로젝트 안전 한도를 넘었어요.");
  }
  return value.map(canonicalizeStudio3dSceneElement);
}

function canonicalizeProjectBg3dScenes(project: StudioProjectFile): StudioProjectFile {
  const pagesList = project.pagesList.map((page) => {
    if (page.elements.some(hasStudioBg3dSixPassImageMarker) && !hasStudioSixPassBundleProjectContent([page], null)) {
      throw new Error("6패스 묶음 레이어에 보존된 v5 manifest가 없어요.");
    }
    if (page.bg3dLtBundles !== undefined && !hasStudioBg3dSixPassBundleStateEnvelope(page.bg3dLtBundles)) {
      throw new Error("6패스 묶음의 보존 계약이 손상되었거나 지원하지 않는 버전이에요.");
    }
    const elements = page.elements.map(canonicalizeStudio3dSceneElement);
    const review = "review" in page
      ? normalizePageReviewState(page.review)
      : undefined;
    const drawingAssist = page.drawingAssist === undefined
      ? undefined
      : parseStudioDrawingAssistDocument(page.drawingAssist);
    if (page.drawingAssist !== undefined && !drawingAssist) {
      throw new Error("페이지 드로잉 보조 설정이 손상되었거나 지원하지 않는 버전이에요.");
    }
    const drawingPractice = page.drawingPractice === undefined
      ? undefined
      : parseStudioDrawingPracticeDocument(page.drawingPractice);
    if (page.drawingPractice !== undefined && !drawingPractice) {
      throw new Error("페이지 따라 그리기 설정이 손상되었거나 지원하지 않는 버전이에요.");
    }
    const colorProof = page.colorProof === undefined ? undefined : parseStudioColorProofDocument(page.colorProof);
    if (colorProof === null) throw new Error("페이지 ICC 설정이 손상되었거나 지원하지 않는 버전이에요.");
    if (page.printFrames !== undefined && !isStudioPrintFrames(page.printFrames)) throw new Error("페이지 재단선이 손상되었거나 허용 범위를 벗어났어요.");
    const layerComps = page.layerComps === undefined ? undefined : parseStudioLayerComps(page.layerComps);
    if (layerComps === null) throw new Error("페이지 레이어 보기 정보가 손상되었거나 허용 범위를 벗어났어요.");
    const shared3dStage = page.shared3dStage === undefined
      ? undefined
      : migrateStudioShared3dStageCollectionDocument(page.shared3dStage);
    if (page.shared3dStage !== undefined && !shared3dStage) {
      throw new Error("페이지 공유 3D Stage 연결이 손상되었거나 지원하지 않는 버전이에요.");
    }
    const linked3dRender = page.linked3dRender === undefined
      ? undefined
      : parseStudioLinked3dRenderDocument(page.linked3dRender);
    if (page.linked3dRender !== undefined && !linked3dRender) {
      throw new Error("페이지 연결형 3D 렌더 인덱스가 손상되었거나 지원하지 않는 버전이에요.");
    }
    const reservedState = validateStudioLinked3dReservedPageState({
      value: linked3dRender,
      elements: elements as readonly StudioLinked3dRenderElementLike[],
    });
    if (!reservedState.ok) {
      throw new Error(`페이지 연결형 3D reserved 상태가 Canvas 권위와 달라요: ${resolveStudioLinked3dError(reservedState)}`);
    }
    if (linked3dRender) {
      const validation = validateStudioLinked3dRenderDocumentAgainstPage({
        value: linked3dRender,
        elements: elements as readonly StudioLinked3dRenderElementLike[],
        shared3dStage: shared3dStage ?? undefined,
      });
      if (!validation.ok) {
        throw new Error(`페이지 연결형 3D 렌더 인덱스가 Canvas 권위와 달라요: ${resolveStudioLinked3dError(validation)}`);
      }
    }
    const canonicalPage = {
      ...page,
      ...(review === undefined ? {} : { review }),
      elements,
      ...(drawingAssist ? { drawingAssist } : {}),
      ...(drawingPractice ? { drawingPractice } : {}),
      ...(layerComps ? { layerComps } : {}),
      ...(colorProof ? { colorProof } : {}),
      ...(shared3dStage ? { shared3dStage } : {}),
      ...(linked3dRender ? { linked3dRender } : {}),
    };
    if (layerComps !== undefined || colorProof !== undefined || drawingPractice !== undefined) {
      try {
        // Use the same normalized, aggregate page envelope as collaboration.
        studioPageToCrdtPage(canonicalPage);
      } catch (cause) {
        throw new Error("페이지 보기와 따라 그리기 설정이 저장 가능한 범위를 벗어났어요.", { cause });
      }
    }
    return canonicalPage;
  });
  const master = isRecord(project.master) && Array.isArray(project.master.elements)
    ? (() => {
        const elements = canonicalizeBg3dSceneElements(project.master.elements);
        const reservedState = validateStudioLinked3dReservedPageState({
          value: undefined,
          elements: elements as readonly StudioLinked3dRenderElementLike[],
        });
        if (!reservedState.ok) {
          throw new Error("문서 마스터에 page-owned 연결형 3D locator나 correction이 있어요.");
        }
        return { ...project.master, elements };
      })()
    : project.master;
  if (isRecord(master) && master.bg3dLtBundles !== undefined) {
    throw new Error("6패스 묶음은 문서 마스터에 저장할 수 없어요.");
  }
  const referenceBoard = project.referenceBoard === undefined
    ? undefined
    : parseStudioReferenceBoardDocument(project.referenceBoard);
  if (project.referenceBoard !== undefined && !referenceBoard) {
    throw new Error("레퍼런스 캔버스 데이터가 손상되었거나 지원하지 않는 버전이에요.");
  }
  return {
    ...project,
    // Old readers accept arbitrary V2 elements and would discard the unknown V4 brush program.
    // Upgrade only documents carrying that program; keep historical V2/V3 stroke files intact.
    version: resolveStudioProjectFileVersion(pagesList, master, project.version),
    pagesList,
    master,
    ...(referenceBoard ? { referenceBoard } : {}),
  };
}

export function parseStudioProjectFile(value: unknown): StudioProjectFile {
  assertStudioAuthoringDocument(value);
  const current = CurrentProjectSchema.safeParse(value);
  if (current.success) return canonicalizeProjectBg3dScenes(current.data);
  const legacy = LegacyProjectSchema.safeParse(value);
  if (!legacy.success) throw new Error("올바르지 않은 ToonStudio 프로젝트 파일이에요.");
  const { pages, version: _legacyVersion, ...restLegacy } = legacy.data;
  const upgraded = CurrentProjectSchema.parse({
    ...restLegacy,
    version: 2,
    title: legacy.data.title,
    description: typeof restLegacy.description === "string" ? restLegacy.description : "",
    tagsText: typeof restLegacy.tagsText === "string" ? restLegacy.tagsText : "",
    pagesList: pages,
    master: legacy.data.master,
    writerRoom: legacy.data.writerRoom,
    aiProvenance: legacy.data.aiProvenance,
    currentPageId:
      typeof restLegacy.currentPageId === "string" && restLegacy.currentPageId.trim().length > 0
        ? restLegacy.currentPageId
        : pages[0].id,
    webtoonTheme:
      restLegacy.webtoonTheme === "soft" || restLegacy.webtoonTheme === "vivid"
        ? restLegacy.webtoonTheme
        : "classic",
    panelGutter:
      typeof restLegacy.panelGutter === "number" && Number.isFinite(restLegacy.panelGutter)
        ? restLegacy.panelGutter
        : 24,
  });
  return canonicalizeProjectBg3dScenes(upgraded);
}

/** Serializes an importable project using the same bounded, hash-only provenance policy. */
export function serializeStudioProjectFile(value: unknown, space?: number): string {
  return JSON.stringify(parseStudioProjectFile(value), null, space);
}

/**
 * A remix is a new authorship context. It must not inherit the source creator's private prompt
 * hashes, provider request identifiers, target IDs, or usage log. New remix operations are
 * recorded into this fresh document after the remix opens.
 */
export function resetStudioAiProvenanceForRemix(): StudioAiProvenanceDocument {
  return normalizeStudioAiProvenanceDocument(undefined);
}
