import type { StudioToCanvasConfig } from "../canvas/studio-stage-handle-types";
import type { StudioDocumentViewStage } from "../canvas/studio-stage-document-view";
import type { PageGrade } from "../project/page-grade";

export interface StudioEyedropperSurfaceNode {
  getAttr(name: string): unknown;
  setAttr(name: string, value: unknown): unknown;
  visible(): boolean;
  visible(value: boolean): unknown;
  isVisible(): boolean;
  isDragging(): boolean;
  getClassName(): string;
  getParent(): StudioEyedropperSurfaceNode | null;
  getLayer(): StudioEyedropperSurfaceLayer | null;
}

export interface StudioEyedropperSurfaceLayer extends StudioEyedropperSurfaceNode {
  getChildren(): readonly StudioEyedropperSurfaceNode[];
}

export interface StudioEyedropperSurfaceStage extends StudioDocumentViewStage {
  findOne(selector: string): StudioEyedropperSurfaceNode | undefined;
  find(predicate: (node: StudioEyedropperSurfaceNode) => boolean): readonly StudioEyedropperSurfaceNode[];
  getLayers(): readonly StudioEyedropperSurfaceLayer[];
  toCanvas(config?: StudioToCanvasConfig): HTMLCanvasElement;
}

/** 현재 화면을 소유한 트리와 표시용 투영의 커밋 스냅샷. 문서 데이터에 저장하지 않는다. */
export interface StudioCanvasEyedropperSurface {
  readonly stage: StudioEyedropperSurfaceStage | null;
  readonly pageId: string;
  readonly generation: number;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly effectiveScale: number;
  readonly grade: PageGrade;
  readonly requiresCompatibility: boolean;
  readonly unsupportedReason: string | null;
  readonly unavailableReason: string | null;
  readonly compatibilityReason: string | null;
  readonly projectionRevision: readonly unknown[];
  readonly hasPendingInk: () => boolean;
}

export interface StudioCanvasEyedropperSurfaceRegistry {
  readonly publishSurface: (owner: object, surface: StudioCanvasEyedropperSurface) => void;
  readonly releaseSurface: (owner: object) => void;
}

export function isStudioCanvasEyedropperSurfaceCurrent(
  source: StudioCanvasEyedropperSurface | null,
  current: StudioCanvasEyedropperSurface | null,
): boolean {
  if (!source || !current) return source === current;
  return source.stage === current.stage && source.pageId === current.pageId
    && source.generation === current.generation && source.canvasW === current.canvasW && source.canvasH === current.canvasH
    && source.effectiveScale === current.effectiveScale
    && source.requiresCompatibility === current.requiresCompatibility
    && source.unsupportedReason === current.unsupportedReason
    && source.unavailableReason === current.unavailableReason
    && source.compatibilityReason === current.compatibilityReason
    && source.projectionRevision.length === current.projectionRevision.length
    && source.projectionRevision.every((value, index) => value === current.projectionRevision[index]);
}
