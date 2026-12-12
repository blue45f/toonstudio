/* Extracted from StudioBackground3D. Closures keep original identifiers via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { commitStudioBg3dMeasurementEditorDocument } from "./studio-bg3d-measurement-editor-host";
import type { StudioBg3dMeasurementDocument } from "./studio-bg3d-measurement";
import type { BgCustomModelInstance, BgPrimitive, ResolveStudioBg3dSurfaceSnapInput, StudioBg3dMeasurementInferenceReference, StudioBg3dMeasurementInferenceSuccess, StudioBg3dMeasurementVec3, StudioBg3dWorldMeasurement, ThreeEvent } from "./studio-bg3d-editor-runtime-bindings";

export function attachStudioBg3dEditorMeasureHost(h: Record<string, any>) {
  const {
    readStudioBg3dObjectWorldBounds, readStudioBg3dWorldSurfaceHit, STUDIO_BG3D_MEASUREMENT_MAX_REFERENCES,
    classifyStudioBg3dMeasurementInference, formatStudioBg3dMeasurementLength, lockStudioBg3dMeasurementLength,
    measureStudioBg3dWorldPoints, resolveStudioBg3dMeasurementError, resolveStudioBg3dMeasurementGuide,
    readStudioBg3dMeasurementPointFromThreeEvent, isBgObjectTransformBlocked,
    collectStudioBg3dSurfaceSelectionSubtreeIds, collectStudioBg3dSurfaceTargetPathIds,
    planStudioBg3dMultiSurfaceSnap, STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS, primitives, setPrimitives,
    selectedIds, error, setError, setMeasurementActive, setMeasurementStatus, measurementActiveRef,
    setSurfaceSnapArmed, surfaceSnapAlignNormal, setSurfaceSnapStatus, customModels, setCustomModels,
    sceneBaseDocument, primitiveObjectsRef, surfaceSnapArmedRef, cancelSurfaceSnap,
    commitImmediateHistoryTransition, handlePanelTabChange, selectedEntities, sceneHierarchy,
    effectivelyVisibleLayerIds, surfaceSnapDisabledReason, measurementDisabledReason, measurementDocument,
    measurementDraft, measurementLockedLengthMeters, measurementStartWorld, setMeasurementDraft,
    setMeasurementInference, setMeasurementLockedLengthMeters, setMeasurementStartWorld,
  } = readStudioBg3dEditorBindings(R, h);
  h.setMeasurementDocument = (next: StudioBg3dMeasurementDocument, expectedCurrent: StudioBg3dMeasurementDocument) =>
    commitStudioBg3dMeasurementEditorDocument(h, next, expectedCurrent);

  function cancelMeasurement(message = "줄자를 켠 뒤 첫 번째 점을 선택하세요."): void {
    measurementActiveRef.current = false;
    setMeasurementActive(false);
    setMeasurementStartWorld(null);
    setMeasurementDraft(null);
    setMeasurementInference(null);
    setMeasurementStatus(message);
  }
  h.cancelMeasurement = cancelMeasurement;
  function measurementInferenceReferences(): StudioBg3dMeasurementInferenceReference[] {
    const references: StudioBg3dMeasurementInferenceReference[] = [];
    for (const guide of measurementDocument.guides) {
      if (references.length >= STUDIO_BG3D_MEASUREMENT_MAX_REFERENCES) break;
      const resolved = resolveStudioBg3dMeasurementGuide(guide, measurementDocument.unit);
      const direction = resolved.ok
        ? resolved.resolved.measurement.directionWorld
        : null;
      if (!direction) continue;
      references.push({ id: guide.id, directionWorld: direction });
    }
    return references;
  }
  h.measurementInferenceReferences = measurementInferenceReferences;
  function resolveMeasurementCandidate(
    point: StudioBg3dMeasurementVec3,
    lockedLengthMeters = measurementLockedLengthMeters,
  ): {
    readonly measurement: StudioBg3dWorldMeasurement;
    readonly inference: StudioBg3dMeasurementInferenceSuccess | null;
  } | null {
    if (!measurementStartWorld) return null;
    const measured = lockedLengthMeters === null
      ? measureStudioBg3dWorldPoints(measurementStartWorld, point)
      : lockStudioBg3dMeasurementLength({
          startWorld: measurementStartWorld,
          proposedEndWorld: point,
          lockedLengthMeters,
          fallbackDirectionWorld: measurementDraft?.directionWorld ?? [1, 0, 0],
        });
    if (!measured.ok) {
      setMeasurementStatus(resolveStudioBg3dMeasurementError(measured));
      return null;
    }
    const measurement = measured.measurement;
    const inferred = classifyStudioBg3dMeasurementInference({
      startWorld: measurement.startWorld,
      endWorld: measurement.endWorld,
      references: measurementInferenceReferences(),
    });
    return {
      measurement,
      inference: inferred.ok ? inferred : null,
    };
  }
  h.resolveMeasurementCandidate = resolveMeasurementCandidate;
  function updateMeasurementPreview(rawPoint: StudioBg3dMeasurementVec3): void {
    if (!measurementActiveRef.current || !measurementStartWorld) return;
    // 추론 서비스가 방금 같은 위치에서 끝점·축 정렬 등을 찾았다면 그 점으로 바꿔 받는다.
    const point = h.inferenceService ? h.inferenceService.resolveFreshPoint(rawPoint).point : rawPoint;
    const candidate = resolveMeasurementCandidate(point);
    if (!candidate) return;
    setMeasurementDraft(candidate.measurement);
    setMeasurementInference(candidate.inference);
    const label = formatStudioBg3dMeasurementLength(
      candidate.measurement.distanceMeters,
      measurementDocument.unit,
    );
    setMeasurementStatus(
      `${label ?? "측정 중"} · 두 번째 점을 클릭해 확정하세요.`,
    );
  }
  h.updateMeasurementPreview = updateMeasurementPreview;
  function pickMeasurementPoint(
    rawPoint: StudioBg3dMeasurementVec3,
    lockedLengthMeters?: number,
  ): void {
    if (!measurementActiveRef.current) return;
    // 길이 입력(lockedLengthMeters)은 이미 정확한 끝점이라 추론으로 바꾸지 않는다.
    const point = lockedLengthMeters === undefined && h.inferenceService
      ? h.inferenceService.resolveFreshPoint(rawPoint).point
      : rawPoint;
    if (!measurementStartWorld) {
      setMeasurementStartWorld(point);
      setMeasurementDraft(null);
      setMeasurementInference(null);
      setMeasurementStatus("시작점을 잡았어요. 두 번째 점을 움직여 거리와 방향을 확인하세요.");
      return;
    }
    const candidate = resolveMeasurementCandidate(point, lockedLengthMeters);
    if (!candidate) return;
    measurementActiveRef.current = false;
    setMeasurementActive(false);
    setMeasurementDraft(candidate.measurement);
    setMeasurementInference(candidate.inference);
    const label = formatStudioBg3dMeasurementLength(
      candidate.measurement.distanceMeters,
      measurementDocument.unit,
    );
    setMeasurementStatus(
      `${label ?? "측정"} 확정 · 길이를 잠그거나 영구 가이드로 고정할 수 있어요.`,
    );
  }
  h.pickMeasurementPoint = pickMeasurementPoint;
  // Esc: 시작점이 있으면 시작점만 취소하고(도구는 유지), 없으면 줄자를 끈다.
  function cancelMeasurementStep(): void {
    if (!measurementActiveRef.current) return;
    if (measurementStartWorld) {
      setMeasurementStartWorld(null);
      setMeasurementDraft(null);
      setMeasurementInference(null);
      setMeasurementStatus("시작점을 취소했어요. 첫 번째 점을 다시 선택하세요.");
      return;
    }
    cancelMeasurement("줄자 측정을 취소했어요.");
  }
  h.cancelMeasurementStep = cancelMeasurementStep;
  function handleMeasurementSurfacePreview(event: ThreeEvent<PointerEvent>): void {
    if (!measurementActiveRef.current || !measurementStartWorld) return;
    const point = readStudioBg3dMeasurementPointFromThreeEvent(event);
    if (point) updateMeasurementPreview(point);
  }
  h.handleMeasurementSurfacePreview = handleMeasurementSurfacePreview;
  function handleMeasurementLengthLockChange(lockedLengthMeters: number | null): void {
    setMeasurementLockedLengthMeters(lockedLengthMeters);
    if (lockedLengthMeters === null || !measurementStartWorld || !measurementDraft) return;
    const candidate = resolveMeasurementCandidate(
      measurementDraft.endWorld,
      lockedLengthMeters,
    );
    if (!candidate) return;
    setMeasurementDraft(candidate.measurement);
    setMeasurementInference(candidate.inference);
    const label = formatStudioBg3dMeasurementLength(
      candidate.measurement.distanceMeters,
      measurementDocument.unit,
    );
    setMeasurementStatus(`${label ?? "측정"} 길이를 정확히 잠갔어요.`);
  }
  h.handleMeasurementLengthLockChange = handleMeasurementLengthLockChange;
  function toggleMeasurement(): void {
    if (measurementActiveRef.current) {
      cancelMeasurement("줄자 측정을 취소했어요.");
      return;
    }
    if (measurementDisabledReason) {
      setMeasurementStatus(measurementDisabledReason);
      return;
    }
    if (surfaceSnapArmedRef.current) cancelSurfaceSnap();
    measurementActiveRef.current = true;
    setMeasurementActive(true);
    setMeasurementStartWorld(null);
    setMeasurementDraft(null);
    setMeasurementInference(null);
    setMeasurementStatus("첫 번째 점을 선택하세요. 객체 표면과 바닥을 모두 찍을 수 있어요.");
    handlePanelTabChange("view");
    setError(null);
  }
  h.toggleMeasurement = toggleMeasurement;
  function toggleSurfaceSnap(): void {
    if (surfaceSnapArmedRef.current) {
      cancelSurfaceSnap("표면 붙이기를 취소했어요.");
      return;
    }
    if (measurementActiveRef.current) {
      cancelMeasurement("표면 붙이기로 전환해 줄자 측정을 취소했어요.");
    }
    if (surfaceSnapDisabledReason) {
      setSurfaceSnapStatus({ tone: "error", message: surfaceSnapDisabledReason });
      return;
    }
    surfaceSnapArmedRef.current = true;
    setSurfaceSnapArmed(true);
    setSurfaceSnapStatus({
      tone: "info",
      message: "붙일 표면을 클릭하세요. 선택은 유지되며 Esc로 취소할 수 있어요.",
    });
    setError(null);
  }
  h.toggleSurfaceSnap = toggleSurfaceSnap;
  function handleSurfaceSnapPick(
    targetId: string,
    event: ThreeEvent<MouseEvent>,
  ): boolean {
    if (measurementActiveRef.current) {
      const point = readStudioBg3dMeasurementPointFromThreeEvent(event);
      if (point) pickMeasurementPoint(point);
      else setMeasurementStatus("클릭한 표면의 안전한 world 좌표를 읽지 못했어요.");
      return true;
    }
    if (!surfaceSnapArmedRef.current) return false;
    if (surfaceSnapDisabledReason || selectedEntities.length === 0) {
      cancelSurfaceSnap();
      setSurfaceSnapStatus({
        tone: "error",
        message: surfaceSnapDisabledReason ?? "표면 붙이기 상태가 만료되어 다시 시작해야 해요.",
      });
      return true;
    }
    if (!effectivelyVisibleLayerIds.has(targetId)) {
      setSurfaceSnapStatus({ tone: "error", message: "숨겨진 객체의 표면에는 붙일 수 없어요." });
      return true;
    }

    const worldHit = readStudioBg3dWorldSurfaceHit(event);
    const targetPathIds = collectStudioBg3dSurfaceTargetPathIds(
      targetId,
      sceneHierarchy.parentById,
    );
    if (!worldHit || !targetPathIds) {
      setSurfaceSnapStatus({
        tone: "error",
        message: "클릭한 표면의 위치·법선 또는 객체 계층을 확인하지 못했어요. 다른 면을 클릭해 주세요.",
      });
      return true;
    }

    // Multi-select: shared hit normal/point; each object keeps individual world bounds + subtree.
    // Single-select still goes through planStudioBg3dMultiSurfaceSnap (1 input) for one code path.
    const snapInputs: ResolveStudioBg3dSurfaceSnapInput[] = [];
    const snapEntities: Array<BgPrimitive | BgCustomModelInstance> = [];
    for (const entity of selectedEntities) {
      if (snapInputs.length >= STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS) break;
      const selectionObject = primitiveObjectsRef.current.get(entity.id);
      const worldBounds = readStudioBg3dObjectWorldBounds(selectionObject);
      const selectionSubtreeIds = collectStudioBg3dSurfaceSelectionSubtreeIds(
        entity.id,
        sceneHierarchy.childrenByParent,
      );
      selectionObject?.parent?.updateWorldMatrix(true, false);
      if (!selectionObject || !worldBounds || !selectionSubtreeIds) continue;
      snapEntities.push(entity);
      snapInputs.push({
        // Per-object single-selection contract required by resolveStudioBg3dSurfaceSnap.
        selectedIds: [entity.id],
        selectionId: entity.id,
        selectionSubtreeIds,
        locked: isBgObjectTransformBlocked(entity),
        localPosition: entity.position,
        rotation: entity.rotation,
        worldBounds,
        ...(selectionObject.parent
          ? { parentWorldMatrix: [...selectionObject.parent.matrixWorld.elements] }
          : {}),
        hit: {
          targetPathIds,
          point: worldHit.point,
          normal: worldHit.normal,
        },
        surfaceOffset: 0.01,
        alignRotationToNormal: surfaceSnapAlignNormal,
      });
    }

    if (snapInputs.length === 0) {
      setSurfaceSnapStatus({
        tone: "error",
        message: "선택한 객체의 지오메트리를 준비하지 못했어요. 준비가 끝난 뒤 다시 시도해 주세요.",
      });
      return true;
    }

    const plan = planStudioBg3dMultiSurfaceSnap(snapInputs);
    if (!plan.ok) {
      const firstReason = plan.results?.find((result: any) => !result.ok && "reason" in result);
      const reason = firstReason && !firstReason.ok ? firstReason.reason : plan.reason;
      setSurfaceSnapStatus({
        tone: "error",
        message: reason === "self-hit"
          ? "선택한 객체나 그 자식 표면에는 붙일 수 없어요. 다른 객체의 면을 클릭해 주세요."
          : "이 표면에는 객체를 안전하게 배치할 수 없어요. 다른 면을 클릭해 주세요.",
      });
      return true;
    }

    const positionById = new Map<string, [number, number, number]>();
    const rotationById = new Map<string, [number, number, number]>();
    let successCount = 0;
    let selfHitCount = 0;
    let lockedCount = 0;
    for (let index = 0; index < plan.results.length; index += 1) {
      const result = plan.results[index]!;
      const entity = snapEntities[index];
      if (!entity) continue;
      if (!result.ok) {
        if (result.reason === "self-hit") selfHitCount += 1;
        if (result.reason === "locked") lockedCount += 1;
        continue;
      }
      successCount += 1;
      positionById.set(entity.id, [...result.localPosition] as [number, number, number]);
      if (surfaceSnapAlignNormal) {
        rotationById.set(entity.id, [...result.rotation] as [number, number, number]);
      }
    }

    if (successCount === 0) {
      setSurfaceSnapStatus({
        tone: "error",
        message: selfHitCount > 0
          ? "선택한 객체나 그 자식 표면에는 붙일 수 없어요. 다른 객체의 면을 클릭해 주세요."
          : lockedCount > 0
            ? "선택한 객체의 잠금을 먼저 해제해 주세요."
            : "이 표면에는 객체를 안전하게 배치할 수 없어요. 다른 면을 클릭해 주세요.",
      });
      return true;
    }

    const nextPrimitives = primitives.map((primitive: BgPrimitive) => {
      const nextPosition = positionById.get(primitive.id);
      if (!nextPosition) return primitive;
      const nextRotation = rotationById.get(primitive.id);
      return {
        ...primitive,
        position: nextPosition,
        ...(nextRotation ? { rotation: nextRotation } : {}),
      };
    });
    const nextCustomModels = customModels.map((model: BgCustomModelInstance) => {
      const nextPosition = positionById.get(model.id);
      if (!nextPosition) return model;
      const nextRotation = rotationById.get(model.id);
      return {
        ...model,
        position: nextPosition,
        ...(nextRotation ? { rotation: nextRotation } : {}),
      };
    });
    surfaceSnapArmedRef.current = false;
    setSurfaceSnapArmed(false);
    commitImmediateHistoryTransition(nextPrimitives, nextCustomModels, sceneBaseDocument);
    setPrimitives(nextPrimitives);
    setCustomModels(nextCustomModels);
    const failedCount = snapInputs.length - successCount;
    const multi = snapInputs.length > 1;
    setSurfaceSnapStatus({
      tone: "success",
      message: multi
        ? surfaceSnapAlignNormal
          ? `${successCount}개 객체를 표면에 붙이고 법선에 맞춰 회전했어요.${failedCount > 0 ? ` (${failedCount}개는 건너뜀)` : ""}`
          : `${successCount}개 객체를 클릭한 표면에 붙였어요.${failedCount > 0 ? ` (${failedCount}개는 건너뜀)` : ""}`
        : surfaceSnapAlignNormal
          ? "표면에 붙이고 법선에 맞춰 회전했어요."
          : "선택한 객체를 클릭한 표면에 붙였어요. 회전은 그대로 유지했어요.",
    });
    setError(null);
    return true;
  }
  h.handleSurfaceSnapPick = handleSurfaceSnapPick;
}
