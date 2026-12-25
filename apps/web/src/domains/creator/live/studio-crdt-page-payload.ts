import { isStudioCanvasWidth } from "@toonstudio/contracts/studio-authoring-geometry";
import { STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES, STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES } from "@toonstudio/contracts/studio-crdt-authoring/page-properties";
import { isStudioPrintFrames, type StudioPrintFrame } from "@toonstudio/contracts/studio-print-frame";
import { parseStudioColorProofDocument, type StudioColorProofDocument } from "../color/studio-color-proof-document";
import { parseStudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import { PAPER_GRAIN_KINDS } from "../brush/studio-paper-texture";
import {
  parseStudioDrawingPracticeDocument,
  type StudioDrawingPracticeDocument,
} from "../drawing/drawing-practice-document";
import { parseStudioLayerComps } from "../layer/studio-layer-comps-document";
import { normalizePageGrade, type PageGrade } from "../project/page-grade";
import { copyStudioAdvancedRulerAsJson, type StudioAdvancedRulerDocument } from "../workspace/advanced-ruler-document";

import {
  boundedString,
  cloneJsonObject,
  finiteRange,
  jsonValue,
  type StudioCrdtJsonObject,
  type StudioCrdtJsonValue,
} from "./studio-crdt-json-value";

import type {
  StudioCrdtCompatibleElement,
  StudioCrdtCompatibleLayerGroup,
  StudioCrdtCompatiblePage,
} from "./studio-crdt-page-bridge";
import type { StudioDrawingAssistDocument } from "../brush/studio-drawing-assist-document";
import type { StudioPaperSurfaceSettings } from "../brush/studio-paper-granulation-runtime";
import type { StudioLayerComp } from "../layer/studio-layer-comps";
import type { StudioShared3dStagePersistedState } from "../workspace/shared-3d-stage-collection";

const PAGE_PAYLOAD_KEYS = [...STUDIO_CRDT_REQUIRED_PAGE_PROPERTIES, ...STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES] as const;

export const STUDIO_CRDT_PAGE_PAYLOAD_VERSION = 1 as const;

export const STUDIO_CRDT_PAGE_MAX_BYTES = 8 * 1024;

export interface StudioCrdtPagePayload {
  version: typeof STUDIO_CRDT_PAGE_PAYLOAD_VERSION;
  props: StudioCrdtJsonObject;
}

export const STUDIO_CRDT_PAGE_PROPERTY_KEYS: ReadonlySet<string> = new Set(PAGE_PAYLOAD_KEYS);

const STUDIO_CRDT_PAPER_GRAIN_KIND_SET: ReadonlySet<string> = new Set(PAPER_GRAIN_KINDS);
const STUDIO_CRDT_PAPER_SURFACE_KEYS: ReadonlySet<string> = new Set(["kind", "seed"]);
const STUDIO_CRDT_PAPER_SURFACE_MAX_SEED = 0xff_ff_ff_ff;
const MAX_COORDINATE = 10_000_000;
const TEXT_ENCODER = new TextEncoder();

export interface StudioCrdtCompatibleOrderedPage<
  TElement extends StudioCrdtCompatibleElement,
> extends StudioCrdtCompatiblePage<TElement> {
  bg3dLtBundles?: import("@toonstudio/contracts/studio-bg3d-six-pass-bundle").StudioBg3dSixPassBundleState;
  bg: string;
  bgGrad: string[] | null;
  canvasH: number;
  canvasW?: number;
  name?: string;
  note?: string;
  hideMaster?: boolean;
  shotType?: string;
  cameraAngle?: string;
  drawingAssist?: StudioDrawingAssistDocument;
  drawingPractice?: StudioDrawingPracticeDocument;
  paperSurface?: StudioPaperSurfaceSettings;
  paperGrainVisible?: boolean;
  guideColor?: string;
  guideLattice?: "isometric" | "hex";
  guideAxis?: "both" | "horizontal" | "vertical";
  printFrames?: readonly StudioPrintFrame[];
  layerComps?: readonly StudioLayerComp[];
  colorProof?: StudioColorProofDocument;
  grade?: PageGrade;
  /** Synchronized through the dedicated per-stage CRDT sidecar, never the 8 KiB page envelope. */
  shared3dStage?: StudioShared3dStagePersistedState;
  groups?: StudioCrdtCompatibleLayerGroup[];
}

export type StudioCrdtPageMetadata = Pick<
  StudioCrdtCompatibleOrderedPage<StudioCrdtCompatibleElement>,
  "id" | typeof PAGE_PAYLOAD_KEYS[number]
>;

/** Immutable metadata identity permits stroke-only edits without serializing the page again. */
export function hasSameStudioCrdtPageMetadata<TPage extends StudioCrdtPageMetadata>(
  previous: StudioCrdtPageMetadata | null | undefined,
  page: TPage,
  isEqual: (left: unknown, right: unknown) => boolean = Object.is,
): boolean {
  return previous != null && PAGE_PAYLOAD_KEYS.every((key) => isEqual(previous[key], page[key]));
}

export function studioPageToCrdtPage<TPage extends StudioCrdtPageMetadata>(
  page: TPage,
) {
  const props: StudioCrdtJsonObject = { bg: page.bg, bgGrad: page.bgGrad, canvasH: page.canvasH };
  for (const key of STUDIO_CRDT_OPTIONAL_PAGE_PROPERTIES) {
    const normalized = jsonValue(page[key]);
    if (normalized !== undefined) props[key] = normalized;
  }
  return {
    id: page.id,
    payload: validateStudioCrdtPagePayload({ version: STUDIO_CRDT_PAGE_PAYLOAD_VERSION, props }),
  };
}

function copyStudioAdvancedRulerDocument(
  document: StudioAdvancedRulerDocument
): StudioCrdtJsonObject {
  // 종별 필드 복사는 문서 모듈이 담당한다 — 새 자(ruler) 종류가 늘어도 이 스키마는 무수정.
  const rulers: StudioCrdtJsonObject[] = document.rulers.map(
    (ruler) => copyStudioAdvancedRulerAsJson(ruler) as StudioCrdtJsonObject
  );
  return {
    version: document.version,
    rulers,
    activeSnapRulerId: document.activeSnapRulerId,
    selectedRulerId: document.selectedRulerId,
  };
}

function validateOptionalPageProperties(props: StudioCrdtJsonObject): void {
  for (const key of ["name", "note", "shotType", "cameraAngle"] as const) {
    if (key in props && !boundedString(props[key], key === "note" ? 8_192 : 512)) {
      throw new Error(`페이지의 ${key} 값이 올바르지 않아요.`);
    }
  }
  if ("hideMaster" in props && typeof props.hideMaster !== "boolean") {
    throw new Error("페이지 마스터 표시 값이 올바르지 않아요.");
  }
  if ("paperGrainVisible" in props && typeof props.paperGrainVisible !== "boolean") {
    throw new Error("페이지 종이 결 표시 값이 올바르지 않아요.");
  }
  if ("guideColor" in props && (typeof props.guideColor !== "string" || !/^#[0-9a-f]{6}$/u.test(props.guideColor))) {
    throw new Error("페이지 격자 색이 올바르지 않아요.");
  }
  if ("guideLattice" in props && props.guideLattice !== "isometric" && props.guideLattice !== "hex") {
    throw new Error("페이지 격자 종류가 올바르지 않아요.");
  }
  if ("guideAxis" in props && props.guideAxis !== "both" && props.guideAxis !== "horizontal" && props.guideAxis !== "vertical") {
    throw new Error("페이지 격자 줄 방향이 올바르지 않아요.");
  }
  if ("printFrames" in props && !isStudioPrintFrames(props.printFrames)) throw new Error("페이지 재단선이 올바르지 않아요.");
}

function validatePaperSurface(paperSurface: StudioCrdtJsonValue): void {
  if (
    paperSurface === null ||
    typeof paperSurface !== "object" ||
    Array.isArray(paperSurface) ||
    Object.keys(paperSurface).length !== STUDIO_CRDT_PAPER_SURFACE_KEYS.size ||
    !Object.keys(paperSurface).every((key) => STUDIO_CRDT_PAPER_SURFACE_KEYS.has(key)) ||
    typeof paperSurface.kind !== "string" ||
    !STUDIO_CRDT_PAPER_GRAIN_KIND_SET.has(paperSurface.kind) ||
    typeof paperSurface.seed !== "number" ||
    !Number.isInteger(paperSurface.seed) ||
    paperSurface.seed < 0 ||
    paperSurface.seed > STUDIO_CRDT_PAPER_SURFACE_MAX_SEED
  ) {
    throw new Error("페이지 종이 표면 설정이 올바르지 않아요.");
  }
}

function normalizeDrawingPractice(value: StudioCrdtJsonValue): StudioCrdtJsonObject {
  const drawingPractice = parseStudioDrawingPracticeDocument(value);
  if (!drawingPractice) {
    throw new Error("페이지 따라 그리기 설정이 손상되었거나 지원하지 않는 버전이에요.");
  }
  return {
    version: drawingPractice.version,
    attemptId: drawingPractice.attemptId,
    attemptIndex: drawingPractice.attemptIndex,
    purpose: drawingPractice.purpose,
    status: drawingPractice.status,
    source: { ...drawingPractice.source },
    view: { ...drawingPractice.view },
    ...(drawingPractice.targetGroupId ? { targetGroupId: drawingPractice.targetGroupId } : {}),
  };
}

function normalizeDrawingAssist(value: StudioCrdtJsonValue): StudioCrdtJsonObject {
  const drawingAssist = parseStudioDrawingAssistDocument(value);
  if (!drawingAssist) {
    throw new Error("페이지 드로잉 보조 설정이 손상되었거나 지원하지 않는 버전이에요.");
  }
  return {
    version: drawingAssist.version,
    perspective: {
      active: drawingAssist.perspective.active,
      points: drawingAssist.perspective.points.map((point) => ({
        id: point.id,
        x: point.x,
        y: point.y,
      })),
      eyeLevelY: drawingAssist.perspective.eyeLevelY,
      lockHorizon: drawingAssist.perspective.lockHorizon,
    },
    isometric: {
      active: drawingAssist.isometric.active,
      angleDeg: drawingAssist.isometric.angleDeg,
      cellSize: drawingAssist.isometric.cellSize,
      originX: drawingAssist.isometric.originX,
      originY: drawingAssist.isometric.originY,
    },
    advanced: copyStudioAdvancedRulerDocument(drawingAssist.advanced),
  };
}

export function validateStudioCrdtPagePayload(payload: StudioCrdtPagePayload): StudioCrdtPagePayload {
  if (payload.version !== STUDIO_CRDT_PAGE_PAYLOAD_VERSION) {
    throw new Error("지원하지 않는 페이지 페이로드 버전이에요.");
  }
  const props = cloneJsonObject(payload.props);
  for (const key of Object.keys(props)) {
    if (!STUDIO_CRDT_PAGE_PROPERTY_KEYS.has(key)) {
      throw new Error(`페이지의 ${key} 속성은 동기화할 수 없어요.`);
    }
  }
  if (!boundedString(props.bg, 512)) throw new Error("페이지 배경이 올바르지 않아요.");
  finiteRange(props.canvasH, 1, MAX_COORDINATE, "canvasH");
  if ("canvasW" in props && !isStudioCanvasWidth(props.canvasW)) throw new Error("페이지 대지 폭이 올바르지 않아요.");
  const bgGrad = props.bgGrad;
  if (bgGrad !== null && (!Array.isArray(bgGrad) || bgGrad.length > 32 ||
    bgGrad.some((color) => !boundedString(color, 512)))) {
    throw new Error("페이지 그라데이션이 올바르지 않아요.");
  }
  validateOptionalPageProperties(props);
  if ("paperSurface" in props) validatePaperSurface(props.paperSurface);
  if ("layerComps" in props) {
    const layerComps = parseStudioLayerComps(props.layerComps);
    if (!layerComps) throw new Error("페이지 레이어 보기 정보가 올바르지 않아요.");
    // The document parser returns detached, finite JSON values and drops unknown fields.
    props.layerComps = layerComps as unknown as StudioCrdtJsonValue;
  }
  if ("colorProof" in props) {
    const proof = parseStudioColorProofDocument(props.colorProof);
    if (!proof) throw new Error("페이지 ICC 색상 설정이 올바르지 않아요.");
    props.colorProof = proof as unknown as StudioCrdtJsonValue;
  }
  // 화면은 빠지거나 넘친 색보정 값을 맞춰서 그린다. 옛 저장본 때문에 페이지 전체가 막히지 않게 여기서도 맞춘다.
  if ("grade" in props) props.grade = { ...normalizePageGrade(props.grade as Partial<PageGrade> | null) };
  if ("drawingAssist" in props) props.drawingAssist = normalizeDrawingAssist(props.drawingAssist);
  if ("drawingPractice" in props) {
    props.drawingPractice = normalizeDrawingPractice(props.drawingPractice);
  }
  if (TEXT_ENCODER.encode(JSON.stringify({ version: payload.version, props })).byteLength >
    STUDIO_CRDT_PAGE_MAX_BYTES) {
    throw new Error("페이지 정보가 실시간 동기화 8KiB 한도를 초과했어요.");
  }
  return { version: payload.version, props };
}
