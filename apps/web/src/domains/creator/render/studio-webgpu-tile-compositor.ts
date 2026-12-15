import { studioHighBitSrgbToLinear } from "../workspace/highbit-transfer";

import { studioGpuStrokeFeedPointCount } from "./studio-webgpu-stroke-feed";
import {
  fingerprintStudioGpuStroke,
  planStudioGpuTileStates,
  planVisibleStudioGpuTiles,
  signatureStudioGpuStroke,
  STUDIO_GPU_TILE_BLEED,
  STUDIO_GPU_TILE_SIZE,
  type StudioGpuRect,
  type StudioGpuTile,
  type StudioGpuTileState,
} from "./studio-webgpu-tile-plan";
import {
  computeOptimalMipLevel,
  planGpuMipmapPyramid,
  StudioWebGpuTileViewportCuller,
  type StudioGpuMipmapPyramid,
  type StudioMipLevelSelection,
  type StudioTileCullFrameResult,
} from "./studio-webgpu-tile-viewport-culling";
import {
  createZeroCopyWorkerPacket,
  uploadFloat32ViewToGpuBuffer,
  type StudioGpuBufferWriteQueue,
  type StudioZeroCopyTransferResult,
} from "./studio-webgpu-zero-copy-pack";

import type {
  PlannedStudioGpuDabs,
  StudioGpuDab,
} from "./studio-webgpu-dab-plan-contract";
import type { StudioGpuStroke } from "./studio-webgpu-stroke";
import type {
  StudioGpuTileCompositeFrame,
  StudioGpuTileDocumentContract,
  StudioGpuTileRenderTask,
} from "./studio-webgpu-tile-runtime";

/** 위치(2), UV(2), 타일 단위 1:1 표본화 값(1). GPU 파이프라인과 공유하는 정본 배치. */
export const STUDIO_GPU_PRESENTATION_VERTEX_FLOATS = 5;
export const STUDIO_GPU_PRESENTATION_VERTEX_ATTRIBUTES = [
  { shaderLocation: 0, offset: 0, format: "float32x2" },
  { shaderLocation: 1, offset: 8, format: "float32x2" },
  { shaderLocation: 2, offset: 16, format: "float32" },
] as const;
/**
 * center(2) + quad radius(2) + premultiplied color(4) + nominal-radius-to-quad-radius ratio(1)
 * + 물리 픽셀 중심(2) + 물리 quad 반지름의 역수(2).
 * The quad is deliberately rasterized larger than the analytic dab radius (see writePackedTileDab)
 * so the fragment shader's antialiasing transition has real geometry to feather into on every side,
 * not just toward the instanced quad's corners; the ratio tells the shader where the true circle
 * boundary sits inside that larger quad. 추가 좌표는 래스터 정점 반올림과 무관한 원의 위치를 보존한다.
 */
export const STUDIO_GPU_DAB_INSTANCE_FLOATS = 13;
/** 위 인스턴스 배치와 vertex 셰이더 입력을 한곳에서 대응시킨다. */
export const STUDIO_GPU_DAB_VERTEX_ATTRIBUTES = [
  { shaderLocation: 0, offset: 0, format: "float32x2" },
  { shaderLocation: 1, offset: 8, format: "float32x2" },
  { shaderLocation: 2, offset: 16, format: "float32x4" },
  { shaderLocation: 3, offset: 32, format: "float32" },
  { shaderLocation: 4, offset: 36, format: "float32x4" },
] as const;

export interface StudioGpuNormalizedTileViewport {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly flipX: boolean;
}

export interface StudioGpuPlannedTileFrame {
  readonly contract: StudioGpuTileDocumentContract;
  readonly viewBox: StudioGpuRect;
  readonly visibleTiles: readonly StudioGpuTile[];
  readonly tileStates: readonly StudioGpuTileState[];
}

export interface StudioGpuResolvedTileTask<Resource> {
  readonly task: StudioGpuTileRenderTask<Resource>;
  readonly plan: PlannedStudioGpuDabs;
  readonly firstInstance: number;
}

export interface StudioGpuResolvedTileTasks<Resource> {
  readonly tasks: readonly StudioGpuResolvedTileTask<Resource>[];
  readonly dabCount: number;
}

export type StudioGpuDabPlanner = (
  strokes: readonly StudioGpuStroke[],
  clipRect: StudioGpuRect,
  maximumDabs: number
) => PlannedStudioGpuDabs;

export type StudioGpuStrokeExtensionDabPlanner = (
  stroke: StudioGpuStroke,
  previousPointCount: number,
  clipRect: StudioGpuRect,
  maximumDabs: number,
  expectedPreviousRevisionToken?: string
) => PlannedStudioGpuDabs;

export interface StudioGpuTilePresentationDraw<Resource> {
  readonly resource: Resource;
  readonly firstVertex: number;
  readonly vertexCount: 6;
  readonly tileId: string;
}

export interface StudioGpuTilePresentationPlan<Resource> {
  readonly vertices: Float32Array;
  readonly draws: readonly StudioGpuTilePresentationDraw<Resource>[];
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function visibleAxis(
  logicalExtent: number,
  scale: number,
  offset: number,
  flipped: boolean
): readonly [number, number] {
  const first = flipped
    ? logicalExtent - (0 - offset) / scale
    : (0 - offset) / scale;
  const second = flipped
    ? logicalExtent - (logicalExtent - offset) / scale
    : (logicalExtent - offset) / scale;
  const minimum = clamp(Math.min(first, second), 0, logicalExtent);
  const maximum = clamp(Math.max(first, second), 0, logicalExtent);
  return [minimum, maximum];
}

/** Inverts the normalized document transform into the logical rectangle visible on the surface. */
export function studioGpuLogicalViewBox(
  viewport: StudioGpuNormalizedTileViewport
): StudioGpuRect {
  const [minimumX, maximumX] = visibleAxis(
    viewport.logicalWidth,
    viewport.scaleX,
    viewport.offsetX,
    viewport.flipX
  );
  const [minimumY, maximumY] = visibleAxis(
    viewport.logicalHeight,
    viewport.scaleY,
    viewport.offsetY,
    false
  );
  return {
    x: minimumX,
    y: minimumY,
    width: Math.max(0, maximumX - minimumX),
    height: Math.max(0, maximumY - minimumY),
  };
}

export function planStudioGpuVisibleTileFrame(
  strokes: readonly StudioGpuStroke[],
  viewport: StudioGpuNormalizedTileViewport
): StudioGpuPlannedTileFrame {
  const contract = {
    logicalWidth: viewport.logicalWidth,
    logicalHeight: viewport.logicalHeight,
    tileSize: STUDIO_GPU_TILE_SIZE,
    bleed: STUDIO_GPU_TILE_BLEED,
  };
  const viewBox = studioGpuLogicalViewBox(viewport);
  // `planVisibleStudioGpuTiles` also serves closed paint bounds. A viewport is half-open, so avoid
  // selecting the next tile when its right/bottom edge lands exactly on a tile boundary.
  const selectionViewBox = {
    ...viewBox,
    width: Math.max(
      0,
      viewBox.width - Math.abs(viewBox.x + viewBox.width) * Number.EPSILON
    ),
    height: Math.max(
      0,
      viewBox.height - Math.abs(viewBox.y + viewBox.height) * Number.EPSILON
    ),
  };
  const visibleTiles = planVisibleStudioGpuTiles({
    ...contract,
    viewBox: selectionViewBox,
    overscanRows: 1,
    overscanColumns: 1,
  });
  return {
    contract,
    viewBox,
    visibleTiles,
    tileStates: planStudioGpuTileStates(strokes, contract, visibleTiles),
  };
}

function exactStrokeForOperation(
  operation: StudioGpuTileRenderTask<unknown>["operations"][number],
  strokesById: ReadonlyMap<string, readonly StudioGpuStroke[]>
): StudioGpuStroke | null {
  const candidates = strokesById.get(operation.id) ?? [];
  return candidates.find((stroke) => (
    fingerprintStudioGpuStroke(stroke) === operation.fingerprint
    && signatureStudioGpuStroke(stroke) === operation.signature
  )) ?? null;
}

/**
 * Resolves opaque tile log entries back to the exact immutable stroke snapshots supplied by the
 * current request. Missing/colliding entries and any incomplete dab plan fail the entire frame.
 */
export function resolveStudioGpuTileTasks<Resource>(
  tasks: readonly StudioGpuTileRenderTask<Resource>[],
  strokes: readonly StudioGpuStroke[],
  planDabs: StudioGpuDabPlanner,
  maximumDabs: number,
  planStrokeExtension?: StudioGpuStrokeExtensionDabPlanner
): StudioGpuResolvedTileTasks<Resource> | null {
  if (!Number.isSafeInteger(maximumDabs) || maximumDabs < 0) return null;
  const strokesById = new Map<string, StudioGpuStroke[]>();
  for (const stroke of strokes) {
    const candidates = strokesById.get(stroke.id) ?? [];
    candidates.push(stroke);
    strokesById.set(stroke.id, candidates);
  }

  const resolved: StudioGpuResolvedTileTask<Resource>[] = [];
  let dabCount = 0;
  for (const task of tasks) {
    const clipRect = {
      x: task.descriptor.renderX,
      y: task.descriptor.renderY,
      width: task.descriptor.renderWidth,
      height: task.descriptor.renderHeight,
    };
    let plan: PlannedStudioGpuDabs;
    if (task.strokeExtension) {
      const { previous, next } = task.strokeExtension;
      if (
        !planStrokeExtension
        || task.operations.length !== 1
        || task.operations[0]?.signature !== next.signature
        || task.operations[0]?.fingerprint !== next.fingerprint
        || previous.pointCount === undefined
        || next.pointCount === undefined
      ) {
        return null;
      }
      const exact = exactStrokeForOperation(next, strokesById);
      if (!exact || next.pointCount !== studioGpuStrokeFeedPointCount(exact)) return null;
      plan = planStrokeExtension(
        exact,
        previous.pointCount,
        clipRect,
        maximumDabs - dabCount,
        previous.feedRevisionToken
      );
    } else {
      const exactStrokes: StudioGpuStroke[] = [];
      for (const operation of task.operations) {
        const exact = exactStrokeForOperation(operation, strokesById);
        if (!exact) return null;
        exactStrokes.push(exact);
      }
      plan = planDabs(exactStrokes, clipRect, maximumDabs - dabCount);
    }
    if (!plan.complete || dabCount + plan.dabs.length > maximumDabs) return null;
    resolved.push({ task, plan, firstInstance: dabCount });
    dabCount += plan.dabs.length;
  }
  return { tasks: resolved, dabCount };
}

/**
 * Packs every resolved dab into instance floats.
 *
 * `scratch` is an optional grow-only staging array owned by the caller. When it is large enough,
 * the pack writes into it and returns a length-exact subarray view; the view stays valid only
 * until the next pack into the same scratch, so callers must upload/consume it synchronously
 * (GPUQueue.writeBuffer copies at call time). A missing or too-small scratch allocates a fresh
 * exact-size array, which the caller may retain as its next scratch. Every returned float is
 * written by this call — stale scratch content can never leak into the view.
 */
export function packStudioGpuTileDabs(
  tasks: StudioGpuResolvedTileTasks<unknown>,
  scratch?: Float32Array
): Float32Array {
  const requiredFloats = tasks.dabCount * STUDIO_GPU_DAB_INSTANCE_FLOATS;
  const packed = scratch !== undefined && scratch.length >= requiredFloats
    ? scratch.subarray(0, requiredFloats)
    : new Float32Array(requiredFloats);
  // Dabs are ordered in contiguous stroke batches, so a single-entry cache removes three
  // piecewise transfer-function evaluations from virtually every repeated dab. Keep the analytic
  // dab contract renderer-neutral/sRGB; only the WebGPU retained surface stores linear light.
  let cachedRed = Number.NaN;
  let cachedGreen = Number.NaN;
  let cachedBlue = Number.NaN;
  let linearRed = 0;
  let linearGreen = 0;
  let linearBlue = 0;
  for (const resolved of tasks.tasks) {
    const { descriptor } = resolved.task;
    for (let index = 0; index < resolved.plan.dabs.length; index += 1) {
      const dab = resolved.plan.dabs[index]!;
      if (
        dab.red !== cachedRed
        || dab.green !== cachedGreen
        || dab.blue !== cachedBlue
      ) {
        cachedRed = dab.red;
        cachedGreen = dab.green;
        cachedBlue = dab.blue;
        linearRed = studioHighBitSrgbToLinear(dab.red);
        linearGreen = studioHighBitSrgbToLinear(dab.green);
        linearBlue = studioHighBitSrgbToLinear(dab.blue);
      }
      const outputOffset = (resolved.firstInstance + index) * STUDIO_GPU_DAB_INSTANCE_FLOATS;
      writePackedTileDab(
        packed,
        outputOffset,
        dab,
        descriptor,
        linearRed,
        linearGreen,
        linearBlue
      );
    }
  }
  return packed;
}

function writePackedTileDab(
  target: Float32Array,
  offset: number,
  dab: StudioGpuDab,
  descriptor: StudioGpuTileRenderTask<unknown>["descriptor"],
  linearRed: number,
  linearGreen: number,
  linearBlue: number
): void {
  const alpha = clamp(dab.alpha, 0, 1);
  const nominalRadius = Math.max(0, dab.radius);
  // One physical tile texel, expressed in the same logical document units as dab.radius.
  const onePhysicalPixel = Math.max(
    descriptor.renderWidth / descriptor.width,
    descriptor.renderHeight / descriptor.height
  );
  const quadRadius = nominalRadius > 0 ? nominalRadius + onePhysicalPixel : 0;
  const nominalRadiusRatio = quadRadius > 0 ? nominalRadius / quadRadius : 0;

  target[offset] = ((dab.x - descriptor.renderX) / descriptor.renderWidth) * 2 - 1;
  target[offset + 1] = 1 - ((dab.y - descriptor.renderY) / descriptor.renderHeight) * 2;
  target[offset + 2] = (quadRadius / descriptor.renderWidth) * 2;
  target[offset + 3] = (quadRadius / descriptor.renderHeight) * 2;
  target[offset + 4] = linearRed * alpha;
  target[offset + 5] = linearGreen * alpha;
  target[offset + 6] = linearBlue * alpha;
  target[offset + 7] = alpha;
  target[offset + 8] = nominalRadiusRatio;
  target[offset + 9] = (dab.x - descriptor.renderX) * descriptor.width / descriptor.renderWidth;
  target[offset + 10] = (dab.y - descriptor.renderY) * descriptor.height / descriptor.renderHeight;
  target[offset + 11] = quadRadius > 0 ? descriptor.renderWidth / descriptor.width / quadRadius : 0;
  target[offset + 12] = quadRadius > 0 ? descriptor.renderHeight / descriptor.height / quadRadius : 0;
}

function logicalPointToNdc(
  x: number,
  y: number,
  viewport: StudioGpuNormalizedTileViewport
): readonly [number, number] {
  const transformedX = (
    viewport.flipX ? viewport.logicalWidth - x : x
  ) * viewport.scaleX + viewport.offsetX;
  const transformedY = y * viewport.scaleY + viewport.offsetY;
  return [
    transformedX / viewport.logicalWidth * 2 - 1,
    1 - transformedY / viewport.logicalHeight * 2,
  ];
}

/** Builds cropped tile quads; bleed texels remain sampleable but never overlap adjacent content. */
export function planStudioGpuTilePresentation<Resource>(
  frame: StudioGpuTileCompositeFrame<Resource>,
  viewport: StudioGpuNormalizedTileViewport,
  backingSize: { readonly width: number; readonly height: number },
  scratch?: Float32Array,
): StudioGpuTilePresentationPlan<Resource> {
  const drawable = frame.items.filter((item) => item.resource && item.descriptor);
  const requiredFloats = drawable.length * 6 * STUDIO_GPU_PRESENTATION_VERTEX_FLOATS;
  const vertices = scratch !== undefined && scratch.length >= requiredFloats
    ? scratch.subarray(0, requiredFloats)
    : new Float32Array(requiredFloats);
  const draws: StudioGpuTilePresentationDraw<Resource>[] = [];
  const corners = [
    [0, 0], [1, 0], [0, 1],
    [0, 1], [1, 0], [1, 1],
  ] as const;

  for (let drawIndex = 0; drawIndex < drawable.length; drawIndex += 1) {
    const item = drawable[drawIndex]!;
    const descriptor = item.descriptor!;
    const resource = item.resource!;
    const firstVertex = drawIndex * 6;
    const u0 = descriptor.contentX / descriptor.width;
    const v0 = descriptor.contentY / descriptor.height;
    const u1 = (descriptor.contentX + descriptor.contentWidth) / descriptor.width;
    const v1 = (descriptor.contentY + descriptor.contentHeight) / descriptor.height;
    // 실제 content 텍셀 수를 backing 픽셀에서의 표시 크기와 비교한다.
    // 표시 크기는 pan/flip 투영 좌표와 독립적으로 계산하고 타일마다 하나의 flat 값으로 전달한다.
    // fragment 미분의 반올림 오차로 같은 1:1 화면 안에서 자동 선예화가 달라지는 현상을 막는다.
    const displayedWidth = item.tile.width * Math.abs(viewport.scaleX)
      * backingSize.width / viewport.logicalWidth;
    const displayedHeight = item.tile.height * Math.abs(viewport.scaleY)
      * backingSize.height / viewport.logicalHeight;
    const nativeTexelGrid = Number.isFinite(displayedWidth) && displayedWidth > 0
      && Number.isFinite(displayedHeight) && displayedHeight > 0
      && descriptor.contentWidth === displayedWidth && descriptor.contentHeight === displayedHeight;
    for (let cornerIndex = 0; cornerIndex < corners.length; cornerIndex += 1) {
      const [horizontal, vertical] = corners[cornerIndex]!;
      const x = item.tile.x + item.tile.width * horizontal;
      const y = item.tile.y + item.tile.height * vertical;
      const [positionX, positionY] = logicalPointToNdc(x, y, viewport);
      const offset = (firstVertex + cornerIndex) * STUDIO_GPU_PRESENTATION_VERTEX_FLOATS;
      vertices[offset] = positionX;
      vertices[offset + 1] = positionY;
      vertices[offset + 2] = horizontal === 0 ? u0 : u1;
      vertices[offset + 3] = vertical === 0 ? v0 : v1;
      vertices[offset + 4] = nativeTexelGrid ? 1 : 0;
    }
    draws.push({ resource, firstVertex, vertexCount: 6, tileId: item.tile.id });
  }
  return { vertices, draws };
}

export interface StudioGpuMipCulledTileFrameOptions {
  readonly cameraZoom: number;
  readonly dirtyRects?: readonly StudioGpuRect[];
  readonly prefetchMarginTiles?: number;
  readonly lodBias?: number;
  readonly culler?: StudioWebGpuTileViewportCuller;
}

export interface StudioGpuMipCulledTileFramePlan {
  readonly viewBox: StudioGpuRect;
  readonly pyramid: StudioGpuMipmapPyramid;
  readonly mipSelection: StudioMipLevelSelection;
  readonly cullResult: StudioTileCullFrameResult;
}

/**
 * 대형 세로 웹툰 캔버스에서 현재 줌 배율에 맞는 최적 GPU Mip 레벨과
 * O(visible) 뷰포트·프리페치·Dirty-Rect 타일 컬링 계획을 한 번에 생성한다.
 */
export function planStudioGpuMipCulledTileFrame(
  viewport: StudioGpuNormalizedTileViewport,
  options: StudioGpuMipCulledTileFrameOptions,
): StudioGpuMipCulledTileFramePlan {
  const viewBox = studioGpuLogicalViewBox(viewport);
  const pyramid = planGpuMipmapPyramid(
    viewport.logicalWidth,
    viewport.logicalHeight,
    STUDIO_GPU_TILE_SIZE,
  );
  const mipSelection = computeOptimalMipLevel(
    options.cameraZoom,
    pyramid.maxLevel,
    options.lodBias ?? 0,
  );
  const culler = options.culler ?? new StudioWebGpuTileViewportCuller();
  const cullResult = culler.cullAndSchedule({
    documentWidth: viewport.logicalWidth,
    documentHeight: viewport.logicalHeight,
    tileSize: STUDIO_GPU_TILE_SIZE,
    cameraZoom: options.cameraZoom,
    viewport: viewBox,
    prefetchMarginTiles: options.prefetchMarginTiles ?? 1,
    dirtyRects: options.dirtyRects,
    lodBias: options.lodBias ?? 0,
  });
  return { viewBox, pyramid, mipSelection, cullResult };
}

/**
 * 컬링된 타일 인스턴스 `Float32Array` 뷰를 중간 복사 없이 WebGPU 버퍼에 직접 업로드한다.
 */
export function uploadStudioGpuCulledTilesToBuffer(
  queue: StudioGpuBufferWriteQueue,
  gpuBuffer: GPUBuffer,
  cullResult: StudioTileCullFrameResult,
  dstOffset = 0,
): number {
  return uploadFloat32ViewToGpuBuffer(
    queue,
    gpuBuffer,
    {
      data: cullResult.packedVisibleTiles,
      byteOffset: cullResult.packedVisibleTiles.byteOffset,
      byteLength: cullResult.packedVisibleTiles.byteLength,
    },
    dstOffset,
  );
}

/**
 * 컬링된 타일 인스턴스 뷰를 Web Worker `Transferable` 제로카피 패킷으로 변환한다.
 */
export function createStudioGpuTileCullTransferPacket(
  cullResult: StudioTileCullFrameResult,
  frameSequence: number,
): StudioZeroCopyTransferResult {
  return createZeroCopyWorkerPacket({
    frameSequence,
    mipLevel: cullResult.mipSelection.mipLevel,
    packedTileInstances: cullResult.packedVisibleTiles,
    packedTileInstanceCount: cullResult.visibleTileCount,
  });
}
