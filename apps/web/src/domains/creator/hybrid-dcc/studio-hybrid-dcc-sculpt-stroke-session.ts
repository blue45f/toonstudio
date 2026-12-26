/** 한 gesture의 임시 메시만 소유한다. 문서·저널·bridge에는 접근하지 않는다. */
import {
  hashStudioEditableMesh,
  validateStudioEditableMeshSerializableAuthority,
  type StudioEditableMesh,
  type StudioMeshVec3,
} from "../studio-editable-half-edge-mesh";
import { STUDIO_MESH_SURFACE_INTERACTIVE_BUDGET } from "../mesh-surface/studio-mesh-surface-interactive-budget";
import { planStudioMeshSurface } from "../mesh-surface/studio-mesh-surface-plan";
import { getReadyScene3dWasmKernel, type Scene3dWasmKernel } from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

import {
  applyStudioSculptStroke,
  createStudioHybridSculptArenaSession,
  type StudioHybridSculptArenaSession,
  type StudioSculptBrushKind,
  type StudioSculptStroke,
} from "./studio-hybrid-sculpt-kernel";

export type StudioSculptStrokeBrush = Omit<StudioSculptStroke, "center">;

export interface StudioSculptStrokeSource {
  readonly documentId: string;
  /** 동일 내용으로 다시 열린 작업대나 다른 편집 상태에 receipt를 재사용하지 않는다. */
  readonly workspaceIdentity: object;
  readonly documentStateIdentity: object;
  readonly assetId: string;
  readonly mesh: StudioEditableMesh;
  readonly meshHash: string;
  readonly meshRevision: number;
}

export interface StudioSculptGeometryPreview {
  readonly assetId: string;
  readonly sourceMesh: StudioEditableMesh;
  readonly sourceMeshHash: string;
  readonly sourceMeshRevision: number;
  readonly mesh: StudioEditableMesh;
  readonly meshHash: string;
  readonly strokeRevision: number;
}

const sessionBrand = Symbol("studio-sculpt-session");
const receiptBrand = Symbol("studio-sculpt-receipt");
export interface StudioSculptStrokeSession { readonly [sessionBrand]: true }
export interface StudioSculptStrokeReceipt { readonly [receiptBrand]: true }
export type StudioSculptStrokeStepResult =
  | { readonly ok: true; readonly preview: StudioSculptGeometryPreview | null }
  | { readonly ok: false; readonly detail: string };

interface StrokeState {
  readonly source: StudioSculptStrokeSource;
  readonly brush: StudioSculptStrokeBrush;
  readonly mask: Float32Array | undefined;
  readonly arenaSession: StudioHybridSculptArenaSession;
  readonly basePositions: Float32Array;
  readonly samples: StudioMeshVec3[];
  phase: "drawing" | "sealed" | "committing" | "committed" | "cancelled" | "failed";
  mesh: StudioEditableMesh;
  meshHash: string;
  materializedRevision: number;
  materializedKernel: Scene3dWasmKernel | null;
  sampleCount: number;
  positionsDirty: boolean;
  preview: StudioSculptGeometryPreview | null;
  receipt: StudioSculptStrokeReceipt | null;
}

export interface StudioSculptStrokeCommitData {
  readonly source: StudioSculptStrokeSource;
  readonly mesh: StudioEditableMesh;
  readonly meshHash: string;
  readonly sampleCount: number;
}

const sessions = new WeakMap<StudioSculptStrokeSession, StrokeState>();
const receipts = new WeakMap<StudioSculptStrokeReceipt, StrokeState>();
const kinds: readonly StudioSculptBrushKind[] = ["grab", "smooth", "inflate", "clay", "crease", "flatten", "scrape", "snakeHook"];

function finitePoint(point: StudioMeshVec3): boolean {
  return Boolean(point) && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
}

/** 시작·최종 반영에서 화면과 같은 surface 예산·Float32 표현 한계를 확인한다. */
export function validateStudioSculptStrokeMesh(mesh: StudioEditableMesh): void {
  const authority = validateStudioEditableMeshSerializableAuthority(mesh);
  if (!authority.ok) throw new Error(`조형 메시의 정본을 확인할 수 없어요: ${authority.detail}`);
  const surface = planStudioMeshSurface(mesh, STUDIO_MESH_SURFACE_INTERACTIVE_BUDGET, {
    allowCreaseMetadata: true, topologyPolicy: "editable",
  });
  if (!surface.ok) throw new Error(`조형 메시를 표시할 수 없어요: ${surface.issue.detail}`);
}

function arePositionsEqual(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function arePositionsFinite(positions: Float32Array): boolean {
  for (let i = 0; i < positions.length; i += 1) {
    if (!Number.isFinite(positions[i]!)) return false;
  }
  return true;
}

function materializeCurrentMesh(state: StrokeState): { readonly mesh: StudioEditableMesh; readonly meshHash: string } {
  if (state.materializedRevision === state.sampleCount) {
    return { mesh: state.mesh, meshHash: state.meshHash };
  }
  if (!state.positionsDirty) {
    state.mesh = state.source.mesh;
    state.meshHash = state.source.meshHash;
    state.materializedRevision = state.sampleCount;
    state.materializedKernel = null;
    return { mesh: state.mesh, meshHash: state.meshHash };
  }
  // 정본은 아레나가 아니라 기존 kernel 직접 순회로 만든다. 이미 공개한 revision의
  // hash가 그대로이고 backend도 같을 때만 그 결과에서 이어서 진행한다.
  // TS→WASM 전환은 근사치가 달라질 수 있어 기존 전체 순회와 동일하도록 다시 계산한다.
  const kernel = getReadyScene3dWasmKernel();
  let checkpointValid = false;
  if (state.materializedRevision > 0 && state.materializedRevision <= state.samples.length
    && state.materializedKernel === kernel) {
    try { checkpointValid = hashStudioEditableMesh(state.mesh) === state.meshHash; }
    catch { /* 이전 공개 preview가 무효이면 원본부터 다시 순회한다. */ }
  }
  let working = checkpointValid ? state.mesh : state.source.mesh;
  const begin = checkpointValid ? state.materializedRevision : 0;
  for (let i = begin; i < state.samples.length; i += 1) {
    const step = applyStudioSculptStroke(working, { ...state.brush, center: state.samples[i]! }, state.mask ?? null);
    if (!step.ok) throw new Error(step.detail);
    working = step.mesh;
  }
  if (state.mask && working.vertices.length !== state.mask.length) {
    throw new Error("조형 mask의 원본 정점 대응이 바뀌었어요.");
  }
  validateStudioSculptStrokeMesh(working);
  const meshHash = hashStudioEditableMesh(working);
  state.mesh = working;
  state.meshHash = meshHash;
  state.materializedRevision = state.sampleCount;
  state.materializedKernel = kernel;
  return { mesh: working, meshHash };
}

function validateSource(state: StrokeState): void {
  if (hashStudioEditableMesh(state.source.mesh) !== state.source.meshHash) {
    throw new Error("조형을 시작한 원본 메시가 바뀌었어요. 다시 시작하세요.");
  }
  if (state.materializedRevision === state.sampleCount && hashStudioEditableMesh(state.mesh) !== state.meshHash) {
    throw new Error("조형 미리보기의 메시가 발급된 내용과 달라요.");
  }
}

function discard(state: StrokeState, phase: "cancelled" | "failed" | "committed"): void {
  state.phase = phase;
  state.mesh = state.source.mesh;
  state.meshHash = state.source.meshHash;
  state.materializedRevision = state.sampleCount;
  state.materializedKernel = null;
  state.positionsDirty = false;
  state.samples.length = 0;
  state.preview = null;
  state.receipt = null;
  state.arenaSession.dispose();
}

function frozenBrush(brush: StudioSculptStrokeBrush): StudioSculptStrokeBrush {
  if (!brush || !kinds.includes(brush.kind) || !Number.isFinite(brush.radius) || brush.radius <= 0
    || !Number.isFinite(brush.strength) || (brush.direction !== undefined && !finitePoint(brush.direction))) {
    throw new Error("조형 브러시 종류·양의 반경·유한한 강도와 방향을 확인하세요.");
  }
  const hasSymmetry = Boolean(brush.symmetry?.x || brush.symmetry?.y || brush.symmetry?.z);
  return Object.freeze({ kind: brush.kind, radius: brush.radius, strength: brush.strength,
    ...(brush.direction === undefined ? {} : { direction: Object.freeze({
      x: brush.direction.x, y: brush.direction.y, z: brush.direction.z,
    }) }),
    ...(hasSymmetry ? { symmetry: Object.freeze({
      x: Boolean(brush.symmetry?.x), y: Boolean(brush.symmetry?.y), z: Boolean(brush.symmetry?.z),
    }) } : {}),
  });
}

function createLazyPreview(state: StrokeState, revision: number): StudioSculptGeometryPreview {
  let cached: { readonly mesh: StudioEditableMesh; readonly meshHash: string } | null = null;
  const resolve = () => {
    if (cached) return cached;
    if (state.phase === "cancelled" || state.phase === "failed" || state.phase === "committed") {
      throw new Error("이미 종료된 조형 gesture의 미실체화 미리보기는 조회할 수 없어요.");
    }
    if (state.materializedRevision === revision) {
      cached = { mesh: state.mesh, meshHash: state.meshHash };
      return cached;
    }
    if (state.phase !== "drawing" || state.sampleCount !== revision) {
      throw new Error("만료되었거나 이미 다음 단계로 넘어간 조형 미리보기는 조회할 수 없어요.");
    }
    cached = materializeCurrentMesh(state);
    return cached;
  };
  const preview = {
    assetId: state.source.assetId,
    sourceMesh: state.source.mesh,
    sourceMeshHash: state.source.meshHash,
    sourceMeshRevision: state.source.meshRevision,
    strokeRevision: revision,
  } as unknown as StudioSculptGeometryPreview;
  Object.defineProperties(preview, {
    mesh: { enumerable: true, get: () => resolve().mesh },
    meshHash: { enumerable: true, get: () => resolve().meshHash },
  });
  return Object.freeze(preview);
}

export function createStudioSculptStrokeSession(
  source: StudioSculptStrokeSource,
  brush: StudioSculptStrokeBrush,
  mask?: Float32Array | null,
): StudioSculptStrokeSession {
  if (!source || typeof source.documentId !== "string" || source.documentId.length === 0
    || typeof source.assetId !== "string" || source.assetId.length === 0
    || typeof source.workspaceIdentity !== "object" || source.workspaceIdentity === null
    || typeof source.documentStateIdentity !== "object" || source.documentStateIdentity === null
    || !Number.isSafeInteger(source.meshRevision) || source.meshRevision < 1) {
    throw new Error("조형 원본의 작업대, 문서, 오브젝트, 편집 버전을 확인하세요.");
  }
  const snapshotBrush = frozenBrush(brush);
  validateStudioSculptStrokeMesh(source.mesh);
  if (hashStudioEditableMesh(source.mesh) !== source.meshHash) throw new Error("조형 원본 메시의 해시가 현재 내용과 달라요.");
  if (mask !== undefined && mask !== null && (!(mask instanceof Float32Array)
    || mask.length !== source.mesh.vertices.length || mask.some((value) => !Number.isFinite(value)))) {
    throw new Error("조형 mask는 원본 정점 순서와 같은 길이의 유한 Float32 배열이어야 해요.");
  }
  const snapshotMask = mask?.slice();
  const arenaRes = createStudioHybridSculptArenaSession(source.mesh, { mask: snapshotMask });
  if (!arenaRes.ok) throw new Error(arenaRes.detail);
  const basePositions = arenaRes.session.readPositionsView().slice();
  const session: StudioSculptStrokeSession = { [sessionBrand]: true };
  Object.freeze(session);
  sessions.set(session, {
    source: Object.freeze({ ...source }), brush: snapshotBrush, mask: snapshotMask,
    arenaSession: arenaRes.session, basePositions, samples: [], phase: "drawing",
    mesh: source.mesh, meshHash: source.meshHash, materializedRevision: 0, materializedKernel: null,
    sampleCount: 0, positionsDirty: false, preview: null, receipt: null,
  });
  return session;
}

/** 받은 점을 상주 아레나에 제자리 적용한다(정본 순회·해싱은 조회/seal 시 필요한 만큼 수행). */
export function appendStudioSculptStrokeSample(
  session: StudioSculptStrokeSession,
  localPoint: StudioMeshVec3,
): StudioSculptStrokeStepResult {
  const state = sessions.get(session);
  if (!state || state.phase !== "drawing") return { ok: false, detail: "이미 끝났거나 발급되지 않은 조형 gesture예요." };
  try {
    if (!finitePoint(localPoint)) throw new Error("조형 위치는 유한한 로컬 좌표여야 해요.");
    if (!Number.isSafeInteger(state.sampleCount + 1)) throw new Error("조형 sample 순서의 표현 범위를 넘었어요.");
    const step = state.arenaSession.applyStroke({
      ...state.brush,
      center: { x: localPoint.x, y: localPoint.y, z: localPoint.z },
    });
    if (!step.ok) throw new Error(step.detail);
    const livePositions = state.arenaSession.readPositionsView();
    if (!arePositionsFinite(livePositions)) {
      throw new Error("조형 결과 좌표가 Float32 표현 범위를 넘었어요.");
    }
    state.samples.push({ x: localPoint.x, y: localPoint.y, z: localPoint.z });
    state.sampleCount += 1;
    state.positionsDirty = !arePositionsEqual(livePositions, state.basePositions);
    state.preview = state.positionsDirty ? createLazyPreview(state, state.sampleCount) : null;
    return { ok: true, preview: state.preview };
  } catch (error) {
    discard(state, "failed");
    return { ok: false, detail: error instanceof Error ? error.message : "조형 gesture를 완료하지 못해 전체 미리보기를 취소했어요." };
  }
}

/** 드래그 프리뷰의 GPU `BufferAttribute` 제자리 갱신용 라이브 좌표 뷰(해시/UV 재계산 0회). */
export function readStudioSculptStrokePositionsView(session: StudioSculptStrokeSession): Float32Array | null {
  const state = sessions.get(session);
  if (!state || state.phase !== "drawing") return null;
  return state.positionsDirty ? state.arenaSession.readPositionsView() : null;
}

export function readStudioSculptStrokePreview(session: StudioSculptStrokeSession): StudioSculptGeometryPreview | null {
  return sessions.get(session)?.preview ?? null;
}

export function sealStudioSculptStrokeSession(session: StudioSculptStrokeSession): StudioSculptStrokeReceipt | null {
  const state = sessions.get(session);
  if (!state) throw new Error("발급되지 않은 조형 gesture예요.");
  if (state.phase === "sealed") return state.receipt;
  if (state.phase !== "drawing") return null;
  try {
    validateSource(state);
    const { meshHash } = materializeCurrentMesh(state);
    validateStudioSculptStrokeMesh(state.mesh);
    if (meshHash === state.source.meshHash) { discard(state, "committed"); return null; }
    state.arenaSession.dispose();
    const receipt: StudioSculptStrokeReceipt = { [receiptBrand]: true };
    Object.freeze(receipt);
    state.phase = "sealed";
    state.receipt = receipt;
    receipts.set(receipt, state);
    return receipt;
  } catch (error) { discard(state, "failed"); throw error; }
}

/** seal 뒤 취소도 receipt를 무효화한다. 이미 확정한 문서를 undo하지 않는다. */
export function cancelStudioSculptStrokeSession(session: StudioSculptStrokeSession): void {
  const state = sessions.get(session);
  if (state && state.phase !== "committed") discard(state, "cancelled");
}

/** 최종 workspace adapter 전용 단일 소비 경계. callback 실패 시 원본은 그대로이고 receipt는 폐기된다. */
export function consumeStudioSculptStrokeReceipt<T>(
  receipt: StudioSculptStrokeReceipt,
  commit: (data: StudioSculptStrokeCommitData) => T,
): T {
  const state = receipts.get(receipt);
  if (!state || state.phase !== "sealed" || state.receipt !== receipt) throw new Error("조형 결과가 발급되지 않았거나 취소·사용된 결과예요.");
  try {
    validateSource(state);
    validateStudioSculptStrokeMesh(state.mesh);
    state.phase = "committing";
    const result = commit(Object.freeze({ source: state.source, mesh: state.mesh, meshHash: state.meshHash, sampleCount: state.sampleCount }));
    if (state.phase !== "committing") throw new Error("조형 결과를 확정하는 동안 gesture가 취소됐어요.");
    discard(state, "committed");
    return result;
  } catch (error) { discard(state, "failed"); throw error; }
}
