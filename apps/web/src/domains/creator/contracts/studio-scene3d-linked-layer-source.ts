import { isStandardBase64 } from "@/shared/lib/standard-base64";
import {
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { bakeStudioBg3dTagVisibilityIntoDocument } from "./studio-bg3d-hierarchy";
import { studioBg3dFocalLengthToFovDegrees } from "./studio-bg3d-lens-math";
import { isStudioLinked3dPassRevisionForScene } from "../workspace/linked-3d-pass-transaction";
import {
  ensureStudioLinked3dRenderShot,
  parseStudioLinked3dRenderDocument,
  validateStudioLinked3dRenderDocumentAgainstPage,
  validateStudioLinked3dReservedPageState,
  type StudioLinked3dRenderElementLike,
} from "../workspace/linked-3d-render-document";
import {
  stageEntryAsV1Document,
  studioShared3dStageCollectionEntries,
  type StudioShared3dStageEntry,
  type StudioShared3dStagePersistedState,
} from "./studio-shared-3d-stage-collection-normalize";
import { resolveStudioShared3dStageDocument, type StudioShared3dStageElementSource } from "../workspace/shared-3d-stage-document";

type LinkedLayerElement = StudioLinked3dRenderElementLike & StudioShared3dStageElementSource;

/** 단일 PNG와 예전 bundle도 편집 중 원고의 승인 원본 객체를 직접 바꾸지 않는다. */
export function snapshotStudioScene3dLinkedLayerEditSource(
  scene: StudioBg3dSceneDocument,
): StudioBg3dSceneDocument | null {
  const serialized = serializeStudioBg3dSceneDocument(scene);
  return serialized ? parseStudioBg3dSceneDocument(serialized) : null;
}

export interface StudioScene3dLinkedLayerReviewState {
  readonly pinnedCutId: string | null;
  readonly pinnedSourceHash: string | null;
  readonly pinnedCutRevision: number | null;
  readonly pinnedApproval: "draft" | "approved" | "needs-review" | null;
  readonly cameraNeedsReview: boolean;
  readonly sceneNeedsReview: boolean;
  readonly screenSpaceReviewElementIds: readonly string[];
  readonly surfaceReviewElementIds: readonly string[];
  readonly automaticSurfaceReprojection: false;
  readonly message: string;
}

function sameRenderValues(left: unknown, right: unknown): boolean {
  if (typeof left === "number" && typeof right === "number") return Math.abs(left - right) <= 1e-8;
  if (left === right) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => sameRenderValues(value, right[index]));
  }
  if (left === null || right === null || typeof left !== "object" || typeof right !== "object") return false;
  const entries = Object.entries(left);
  const other = new Map(Object.entries(right));
  return entries.length === other.size && entries.every(([key, value]) => other.has(key) && sameRenderValues(value, other.get(key)));
}

/**
 * 화면 결과에 영향을 주는 값만 남긴 장면 본문. 태그·컴포넌트 참조·장면 이름·메모는 보이는 결과를 바꾸지 않으므로 빼되,
 * 숨긴 태그가 가리는 오브젝트는 `visible` 에 구워 비교한다(태그를 숨기거나 보이면 결과가 달라지므로 재검토 대상이다).
 */
function renderBody(scene: StudioBg3dSceneDocument, aspectRatio: number) {
  const {
    camera: _camera, shots: _shots, activeShotId: _activeShot, pinnedVersionedCut: _pin, meta: _meta, ...visibleBody
  } = bakeStudioBg3dTagVisibilityIntoDocument(scene);
  const body = {
    ...visibleBody,
    nodes: visibleBody.nodes.map(({ tags: _tags, componentRef: _componentRef, ...node }) => node),
  };
  const direction = (values: readonly number[]) => {
    const length = Math.hypot(...values);
    return length > 1e-9 ? values.map((value) => value / length) : values;
  };
  return {
    ...body,
    lighting: {
      ...body.lighting,
      key: { ...body.lighting.key, direction: direction(body.lighting.key.direction) },
      fill: { ...body.lighting.fill, direction: direction(body.lighting.fill.direction) },
    },
    output: {
      ...body.output,
      // projection에서 자동 비율을 현재 픽셀 비율로 고정하는 것은 화면 변경이 아니다.
      exportAspectRatio: Math.round(body.output.exportHeight * (body.output.exportAspectRatio ?? aspectRatio)) / body.output.exportHeight,
      transparentBackground: body.output.transparentBackground || body.background.mode === "transparent",
    },
  };
}

interface RenderSize {
  readonly width: number;
  readonly height: number;
}

/** 모바일 출력은 예산에 따라 작아진다. 두 래스터의 반올림 전 비율이 겹치는지 확인한다. */
function matchesApprovedFrame(approved: RenderSize, requestedHeight: number, pass: RenderSize): boolean {
  // Scene3D는 긴 변에 맞춰 축소할 때 높이를, 그 외에는 선화와 마찬가지로 폭을 반올림한다.
  const fitWidth = approved.height < requestedHeight;
  const minimum = fitWidth ? approved.width / (approved.height + 0.5) : (approved.width - 0.5) / approved.height;
  const maximum = fitWidth ? approved.width / (approved.height - 0.5) : (approved.width + 0.5) / approved.height;
  return (pass.width + 0.5) / pass.height > minimum && (pass.width - 0.5) / pass.height < maximum;
}

/** 원본 승인과 새 화면의 보정 검토를 구분한다. 이 읽기 모델은 승인 상태를 바꾸지 않는다. */
export function describeStudioScene3dLinkedLayerReview(input: {
  readonly scene: StudioBg3dSceneDocument;
  readonly bundleId?: string;
  readonly linked3dRender?: unknown;
}): StudioScene3dLinkedLayerReviewState | null {
  const cut = input.scene.pinnedVersionedCut;
  const sameNumbers = (left: readonly number[], right: readonly number[]) => left.length === right.length
    && left.every((value, index) => Math.abs(value - right[index]) <= 1e-8);
  const camera = input.scene.camera;
  const cameraNeedsReview = cut !== undefined && (
    !sameNumbers(camera.position, cut.camera.position)
    || !sameNumbers(camera.target, cut.camera.target)
    || !sameNumbers(camera.up ?? [0, 1, 0], cut.camera.up)
    || !sameNumbers(camera.lensShift ?? [0, 0], cut.camera.lensShift)
    || Math.abs(camera.fovDegrees - studioBg3dFocalLengthToFovDegrees(cut.camera.focalLengthMm)) > 1e-8
    || (camera.projection ?? "perspective") !== cut.camera.projection
    || Math.abs((camera.nearClip ?? 0.03) - cut.camera.near) > 1e-8
    || (cut.camera.projection === "orthographic"
      && (camera.orthographicHeight === undefined
        ? Math.abs((camera.zoom ?? 1) - 5 / cut.camera.orthoScale) > 1e-8
        : Math.abs(camera.orthographicHeight / (camera.zoom ?? 1) - cut.camera.orthoScale)
          > 1e-8 * Math.max(camera.orthographicHeight / (camera.zoom ?? 1), cut.camera.orthoScale)))
  );
  const aspectRatio = cut ? cut.source.scene.output.width / cut.source.scene.output.height : 1;
  const document = parseStudioLinked3dRenderDocument(input.linked3dRender);
  const link = document?.links.find((entry) => entry.bundleId === input.bundleId);
  const sceneNeedsReview = cut !== undefined && (!cut.source.legacyBg3d
    || (link !== undefined && !matchesApprovedFrame(
      cut.source.scene.output, cut.source.legacyBg3d.output.exportHeight, link.passRevision.artifact,
    ))
    || !sameRenderValues(renderBody(input.scene, aspectRatio), renderBody(cut.source.legacyBg3d, aspectRatio)));
  const screenSpaceReviewElementIds = new Set(
    link?.corrections.filter((entry) => cameraNeedsReview || sceneNeedsReview || entry.status === "conflict"
      || entry.sourcePassRevision !== link.passRevision.revision).map((entry) => entry.elementId) ?? [],
  );
  const surfaceReviewElementIds = new Set<string>();
  for (const correction of cut?.corrections ?? []) {
    if (correction.status !== "needs-review" && !cameraNeedsReview && !sceneNeedsReview) continue;
    if (correction.kind === "screen-space") screenSpaceReviewElementIds.add(correction.elementId);
    else surfaceReviewElementIds.add(correction.elementId);
  }
  if (!cut && screenSpaceReviewElementIds.size === 0 && surfaceReviewElementIds.size === 0) return null;
  const approval = cut?.status === "approved" ? "승인" : cut?.status === "needs-review" ? "재검토 필요" : "초안";
  const messages = [
    ...(cut ? [`고정 컷 ${cut.name} · 버전 ${cut.revision} · 원본 ${approval}`] : []),
    ...(cameraNeedsReview ? ["현재 화면의 카메라가 고정 컷과 달라 재검토 필요"] : []),
    ...(sceneNeedsReview ? ["현재 장면·모델·포즈가 고정 컷 원본과 달라 재검토 필요"] : []),
    ...(screenSpaceReviewElementIds.size > 0
      ? [`화면 좌표 보정 ${screenSpaceReviewElementIds.size}개 재검토 필요`]
      : []),
    ...(surfaceReviewElementIds.size > 0
      ? [`표면 부착 보정 ${surfaceReviewElementIds.size}개 재부착 검토 필요 · 자동 재투영 미지원`]
      : []),
  ];
  return Object.freeze({
    pinnedCutId: cut?.id ?? null,
    pinnedSourceHash: cut?.sourceHash ?? null,
    pinnedCutRevision: cut?.revision ?? null,
    pinnedApproval: cut?.status ?? null,
    cameraNeedsReview,
    sceneNeedsReview,
    screenSpaceReviewElementIds: Object.freeze([...screenSpaceReviewElementIds]),
    surfaceReviewElementIds: Object.freeze([...surfaceReviewElementIds]),
    automaticSurfaceReprojection: false as const,
    message: messages.join(" · "),
  });
}

export type StudioScene3dCanonicalSceneLookup =
  | { readonly ok: true; readonly scene: StudioBg3dSceneDocument }
  | { readonly ok: false; readonly reason: "missing" | "diverged" };

/** 2D 재편집과 Scene3D bridge가 같은 검증 및 독립 원본 스냅샷을 사용한다. */
export function resolveCanonicalStudioBg3dSceneForBundle(
  elements: readonly StudioLinked3dRenderElementLike[],
  bundleId: string,
): StudioScene3dCanonicalSceneLookup {
  const scenes = elements.flatMap((element) =>
    element.type === "image"
    && element.bg3dLtBundleId === bundleId
    && element.bg3dScene !== undefined
      ? [element.bg3dScene]
      : []);
  if (scenes.length === 0) return { ok: false, reason: "missing" };
  const serialized = scenes.map(serializeStudioBg3dSceneDocument);
  const first = serialized[0];
  if (!first || serialized.some((candidate) => candidate !== first)) {
    return { ok: false, reason: "diverged" };
  }
  // 저장 복원 직후의 page 객체는 가변일 수 있다. 편집 세션이 원본 참조를 공유하지 않는다.
  const scene = parseStudioBg3dSceneDocument(first);
  return scene ? { ok: true, scene } : { ok: false, reason: "diverged" };
}

interface LinkedLayerEditRequest {
  readonly bundleId: string;
  readonly linked3dRender: unknown;
  readonly shared3dStage: StudioShared3dStagePersistedState;
  readonly elements: readonly LinkedLayerElement[];
  readonly allowIndependentBundle?: boolean;
}

/** 실시간 병합과 선을 끄고 저장한 단일 채색만 별도 선화 원본 없이 무대에 남는다. */
function hasStandaloneStageRaster(
  elements: readonly LinkedLayerElement[], entry: StudioShared3dStageEntry, scene: StudioBg3dSceneDocument,
): boolean {
  const { bundleId } = entry.background;
  const layers = elements.filter((element) => element.bg3dLtBundleId === bundleId);
  const layer = layers[0];
  if (layers.length !== 1 || !layer || layer.type !== "image" || layer.vrmScene
    || ![layer.id, layer.groupId].every((id) => typeof id === "string" && /^\S{1,256}$/u.test(id))
    || !("bg3dLtRenderMode" in layer) || ("bg3dLtBundleReference" in layer && layer.bg3dLtBundleReference !== undefined)
    || scene.output.sixPassLt || scene.pinnedVersionedCut?.source.linkedVrm
    || ![layer.x, layer.y, layer.width, layer.height, layer.rotation ?? 0, layer.skewX ?? 0, layer.skewY ?? 0].every(Number.isFinite)
    || (layer.width ?? 0) <= 0 || (layer.height ?? 0) <= 0
    || [layer.flipped, layer.flippedY].some((flag) => flag !== undefined && typeof flag !== "boolean")
    || elements.some((other) => other !== layer && (other.id === layer.id || other.groupId === layer.groupId))
  ) return false;
  // LT 삽입과 같은 PNG 형식·상한을 확인하되 편집기 진입 시 렌더러를 불러오지 않는다.
  const prefix = "data:image/png;base64,";
  if (typeof layer.src !== "string" || !layer.src.startsWith(prefix) || layer.src.length <= prefix.length
    || layer.src.length > 96 * 1024 * 1024 || !isStandardBase64(layer.src.slice(prefix.length))) return false;

  if (layer.bg3dLtRenderMode === "combined") {
    if (layer.bg3dLtRole !== "main-line") return false;
  } else {
    const { line, tone } = scene.output;
    if (layer.bg3dLtRenderMode !== "separated" || (line.enabled && line.strength > 0)
      || tone.mode === "none" || tone.opacity <= 0 || layer.bg3dLtRole !== (tone.type === "color" ? "color" : "tone")
      || ensureStudioLinked3dRenderShot(scene, { allowCreate: false }) !== scene) return false;
  }
  // 여기서는 배경과 인물 원본의 일치만 확인한다. 숨김 복원 권한은 원고의 기존 무대에 남긴다.
  const stage = resolveStudioShared3dStageDocument(stageEntryAsV1Document(entry), elements);
  return (stage.phase === "ready" || stage.phase === "live-update") && stage.backgroundElementId === layer.id;
}

/** 선화가 처음 연결되면 같은 원고의 다른 무대도 재개방 경로가 바뀐다. 원고 전체 검사는 한 번만 한다. */
export function canReopenStudioScene3dLayers(input: Pick<LinkedLayerEditRequest, "elements" | "shared3dStage" | "linked3dRender"> & {
  readonly bundleIds: readonly string[];
  readonly firstLink: boolean;
}): boolean {
  const { elements, shared3dStage, linked3dRender } = input;
  const links = validateStudioLinked3dRenderDocumentAgainstPage({ value: linked3dRender, shared3dStage, elements });
  if (!links.ok) return false;
  const stages = studioShared3dStageCollectionEntries(shared3dStage);
  if (!stages) return false;
  const byId = new Map(stages.map(stage => [stage.background.bundleId, stage]));
  const pending = new Set(input.bundleIds);
  if (input.firstLink) {
    for (const el of elements) {
      if (el.type === "image" && el.bg3dScene && el.bg3dLtBundleId && byId.has(el.bg3dLtBundleId)) pending.add(el.bg3dLtBundleId);
    }
  }
  // 원고의 연결 정보뿐 아니라 편집기에 건넬 독립 스냅샷도 같은 구도여야 한다.
  for (const link of links.document.links) {
    if (!pending.delete(link.bundleId)) continue;
    const source = resolveCanonicalStudioBg3dSceneForBundle(elements, link.bundleId);
    if (!source.ok || source.scene.activeShotId !== link.shotId
      || !isStudioLinked3dPassRevisionForScene(link.passRevision, source.scene)) return false;
  }
  if (!pending.size) return true;
  if (!validateStudioLinked3dReservedPageState({ value: linked3dRender, elements }).ok) return false;
  for (const id of pending) {
    const source = resolveCanonicalStudioBg3dSceneForBundle(elements, id);
    const stage = byId.get(id);
    if (!source.ok || (stage && !hasStandaloneStageRaster(elements, stage, source.scene))) return false;
  }
  return true;
}

/** 2D 편집기는 원본만 확인하고 Scene3D 실행 환경은 따로 불러온다. */
export function resolveStudioScene3dLinkedLayerEditSource(input: LinkedLayerEditRequest): StudioBg3dSceneDocument | null {
  const pageDocument = parseStudioLinked3dRenderDocument(input.linked3dRender);
  if (!pageDocument) return null;
  const link = pageDocument.links.find(({ bundleId }) => bundleId === input.bundleId);
  if (!link && !input.allowIndependentBundle) return null;
  const sceneLookup = resolveCanonicalStudioBg3dSceneForBundle(input.elements, input.bundleId);
  if (!sceneLookup.ok) return null;
  const scene = sceneLookup.scene;
  if (link) {
    if (scene.activeShotId !== link.shotId) return null;
    if (!isStudioLinked3dPassRevisionForScene(link.passRevision, scene)) return null;
  } else {
    const stages = studioShared3dStageCollectionEntries(input.shared3dStage);
    if (!stages) return null;
    const stage = stages.find(entry => entry.background.bundleId === input.bundleId);
    if (!stage) return scene;
    if (!hasStandaloneStageRaster(input.elements, stage, scene)
      || !validateStudioLinked3dReservedPageState({ value: input.linked3dRender, elements: input.elements }).ok) return null;
  }
  const crossReference = validateStudioLinked3dRenderDocumentAgainstPage({
    value: pageDocument,
    elements: input.elements,
    shared3dStage: input.shared3dStage,
  });
  return crossReference.ok ? scene : null;
}
