/* Extracted stage pointer handlers from StudioCuttoonEditor.
 * Closures keep the original editor typing envelope via an `any` host bag. */
"use no memo";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { resolveStudioCapturedBrushDynamicsPresetId } from "../brush/studio-brush-dynamics";
import { studioStrokeUsesBrushInput } from "../brush/studio-brush-erase-stroke";
import { advanceStudioBrushVelocityPressure } from "../brush/studio-brush-velocity-pressure";
import { studioInkFallbackPressure } from "../brush/studio-ink-pressure-model";
import { normalizeCalligraphyStylusInput, strokeSampleDistanceForScale } from "../brush/brush";
import { applyStudioStylusTiltHandedness } from "../brush/studio-stylus-tilt-mouse-policy";
import { shouldAppendStudioCausalInkSample } from "../workspace/causal-ink";
import {
  quantizeFixedRateStrokeSample,
  transitionFixedRateStrokeFilter,
} from "../workspace/fixed-rate-stroke-filter";
import {
  resolveIsometricAxisRay,
  shouldSnapStrokeToIsometricAxis,
  snapStrokePointToIsometricGrid,
} from "../studio-isometric-grid";
import { normalizeStudioPersistedPointerChannels } from "../workspace/persisted-pointer-channels";
import { resolvePerspectiveRay, snapStrokePointToPerspective } from "../studio-perspective-guide";
import {
  createPerspectivePenSnapSession,
  snapPerspectivePenPoint,
} from "../drawing/studio-perspective-pen-snap";
import {
  isStudioPixelPencilRenderMode,
  planStudioPixelPencilSampleUpdate,
} from "../workspace/pixel-pencil";
import {
  createStudioPointerVelocityState,
  createStudioStrokeStabilizerBridge,
  createStudioStrokeStabilizerState,
  sampleStudioPointerVelocity,
  stabilizeStudioStrokeSample,
} from "../brush/studio-stroke-stabilizer";
import { resolveStudioStabilizerOptionsForState } from "../brush/studio-stroke-stabilizer-presets";
import {
  filterStudioThinLineInkInput,
  shouldFilterStudioThinLineInkInput,
} from "../workspace/thin-line-ink-input";
import type { DrawEl } from "../studio-element-model";

import { isStudioInkInputContractV2 } from "@/shared/lib/studio-ink-input-contract";

import {
  appendDirectFreehandSample,
  buildNextFreehandDrawEl,
  buildShiftConstrainedFreehandStroke,
} from "./studio-cuttoon-freehand-guards";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";
import type { StudioCuttoonStagePointersApi } from "./studio-cuttoon-stage-pointers-api";

export function bindStudioCuttoonStagePointersFreehand(
  h: StudioCuttoonStagePointersHost,
  api: StudioCuttoonStagePointersApi,
) {
  const {
    drawMode,
    drawingFixedRateFilterRef,
    drawingFixedRateOwnedPointsRef,
    drawingImmediateBatchMutationRef,
    drawingImmediateCausalInputRef,
    drawingInkTimeOriginRef,
    drawingInputSettingsRef,
    drawingPrecisionStabilizerBridgeRef,
    drawingPredictionBatchMutationRef,
    drawingPredictionPreviewRef,
    drawingRef,
    drawingStabilizerRef,
    drawingThinLineInkInputRef,
    drawingVelocityPressureRef,
    drawingVelocityRef,
    gpuLiveInkPinnedRef,
    gpuLiveSourceJournalRef,
    isometricAxisRayRef,
    liveDraftDirectRef,
    liveDynamicBrushDraftDirectRef,
    liveDynamicBrushOverlayRendererRef,
    liveRetainedMediaDraftDirectRef,
    liveRetainedMediaOverlayRendererRef,
    liveInkOverlayRendererRef,
    liveStampDraftDirectRef,
    liveStampOverlayRendererRef,
    liveWetInkDraftDirectRef,
    liveWetInkOverlayRendererRef,
    perspectiveRayRef,
    perspectiveGuideSnapRef,
    pressureCurve,
    pressureMinSize,
    stabilizer,
    stabilizerMode,
    stopFixedRateStrokePump,
    useVelocityPressure,
    velocitySensitivity,
    effScale,
    exitDirectLiveDraft,
    isometricAngleDeg,
    isometricGridActive,
    perspectiveRulerActive,
    drawingPerspectiveGuide,
    scheduleDraft,
    scheduleLiveDrawPressure,
    vanishingPoints,
  } = h;
  const localOwnedDraftPointsRef: { current: number[] | null } = { current: null };
  const ownedDraftPointsRef = drawingFixedRateOwnedPointsRef ?? localOwnedDraftPointsRef;
  const timingScratch = { clientX: 0, clientY: 0, timeStamp: 0 };
  const vpSampleScratch = { x: 0, y: 0, timeMs: 0, pointerType: "", pressure: 0 };
  const vpOptionsScratch = { brushId: "", rawMaterialPressure: false, pressureCurve: 1, pressureMinSize: 0, useVelocityPressure: false, velocitySensitivity: 0, fallbackPressure: 0.5 };
  const thinSampleScratch = { x: 0, y: 0, timeStamp: 0 };
  const quantizeScratch = { x: 0, y: 0, positionScale: 1, pressure: 0.5, tiltX: 0, tiltY: 0, timeStamp: 0 };
  const persistedOptScratch = { timeOriginMilliseconds: 0, previousTimeOffsetMilliseconds: 0, sourceTimeMilliseconds: 0 };
  const appendFixedRateStrokeSamples: StudioCuttoonStagePointersApi["appendFixedRateStrokeSamples"] = (...args) => api.appendFixedRateStrokeSamples(...args);
  const applyStrokeObjectSnapToPoint: StudioCuttoonStagePointersApi["applyStrokeObjectSnapToPoint"] = (x, y, options) => api.applyStrokeObjectSnapToPoint(x, y, options);
  const snapPointToAdvancedRuler: StudioCuttoonStagePointersApi["snapPointToAdvancedRuler"] = (...args) => api.snapPointToAdvancedRuler(...args);
  function appendFreehandStrokePoint(
    pos: { x: number; y: number },
    pointerSample: PointerEvent,
    pressureOverride?: number,
    canonicalTimeStamp?: number
  ) {
    const current = drawingRef.current;
    if (!current) return;
    const brushInput = studioStrokeUsesBrushInput(current);
    const inputSettings = drawingInputSettingsRef.current;
    const rawLastX = current.points[current.points.length - 2] ?? pos.x;
    const rawLastY = current.points[current.points.length - 1] ?? pos.y;
    const sampleTimeStamp = typeof canonicalTimeStamp === "number" && Number.isFinite(canonicalTimeStamp)
      ? canonicalTimeStamp
      : pointerSample.timeStamp;
    timingScratch.clientX = pointerSample.clientX;
    timingScratch.clientY = pointerSample.clientY;
    timingScratch.timeStamp = sampleTimeStamp;
    const previousVelocity = drawingVelocityRef.current ?? createStudioPointerVelocityState(timingScratch);
    const velocitySample = sampleStudioPointerVelocity(previousVelocity, timingScratch);
    drawingVelocityRef.current = velocitySample.state;
    vpSampleScratch.x = pointerSample.clientX; vpSampleScratch.y = pointerSample.clientY;
    vpSampleScratch.timeMs = sampleTimeStamp; vpSampleScratch.pointerType = pointerSample.pointerType;
    vpSampleScratch.pressure = pointerSample.pressure;
    vpOptionsScratch.brushId = current.brush;
    vpOptionsScratch.rawMaterialPressure = brushInput && Boolean(current.brushEnginePrograms?.material);
    vpOptionsScratch.pressureCurve = inputSettings?.pressureCurve ?? pressureCurve;
    vpOptionsScratch.pressureMinSize = inputSettings?.pressureMinSize ?? pressureMinSize;
    vpOptionsScratch.useVelocityPressure = inputSettings?.useVelocityPressure ?? useVelocityPressure;
    vpOptionsScratch.velocitySensitivity = inputSettings?.velocitySensitivity ?? velocitySensitivity;
    vpOptionsScratch.fallbackPressure = studioInkFallbackPressure(current.pressureModel);
    const velocityPressure = advanceStudioBrushVelocityPressure(drawingVelocityPressureRef.current, vpSampleScratch, vpOptionsScratch);
    drawingVelocityPressureRef.current = velocityPressure.state;
    let pressure = typeof pressureOverride === "number" && Number.isFinite(pressureOverride)
      ? Math.min(1, Math.max(0, pressureOverride))
      : velocityPressure.pressure;
    let targetX = pos.x;
    let targetY = pos.y;
    if (
      drawingThinLineInkInputRef.current
      && shouldFilterStudioThinLineInkInput({
        brushId: current.brush,
        immediateCausalInput: drawingImmediateCausalInputRef.current,
      })
    ) {
      thinSampleScratch.x = targetX; thinSampleScratch.y = targetY; thinSampleScratch.timeStamp = sampleTimeStamp;
      const filtered = filterStudioThinLineInkInput(drawingThinLineInkInputRef.current, thinSampleScratch, inputSettings?.coordinateScale ?? effScale);
      if (!drawingPredictionPreviewRef.current) {
        drawingThinLineInkInputRef.current = filtered.state;
      }
      targetX = filtered.x;
      targetY = filtered.y;
    }
    let cachedStylus: ReturnType<typeof applyStudioStylusTiltHandedness> | null = null;
    if (
      drawingImmediateCausalInputRef.current
      || drawingFixedRateFilterRef.current !== null
    ) {
      const stylus = (cachedStylus = applyStudioStylusTiltHandedness(normalizeCalligraphyStylusInput(pointerSample)));
      quantizeScratch.x = targetX; quantizeScratch.y = targetY;
      quantizeScratch.positionScale = inputSettings?.coordinateScale ?? effScale;
      quantizeScratch.pressure = pressure; quantizeScratch.tiltX = stylus.tiltX;
      quantizeScratch.tiltY = stylus.tiltY; quantizeScratch.timeStamp = sampleTimeStamp;
      const quantized = quantizeFixedRateStrokeSample(quantizeScratch);
      targetX = quantized.x;
      targetY = quantized.y;
      pressure = quantized.pressure;
    }
    if (!drawingPredictionPreviewRef.current) scheduleLiveDrawPressure(pressure);

    // Commercial freehand + Shift: force a clean straight line from stroke origin (0/45/90°).
    // Applied before perspective/isometric so the artist's explicit Shift intent wins.
    if (pointerSample.shiftKey && brushInput && current.points.length >= 2) {
      const { nextShift, stabilizerState } = buildShiftConstrainedFreehandStroke({
        current,
        pointerSample,
        timeOriginMilliseconds: drawingInkTimeOriginRef.current,
        targetX,
        targetY,
        pressure,
        speed: velocitySample.speed,
      });
      // Shift replaces the endpoint instead of appending samples. Retained Canvas/WebGPU surfaces
      // cannot erase the previous preview safely, so hand this gesture to the replaceable draft
      // layer before publishing its first constrained line.
      if (
        (liveDraftDirectRef.current || liveStampDraftDirectRef.current)
        && !drawingPredictionPreviewRef.current
      ) exitDirectLiveDraft();
      // The Shift gesture replaces the whole freehand suffix. A pre-constraint stabilizer still
      // points at the old raw sample and would be flushed after the snapped endpoint on pointer-up,
      // making the stroke run backwards. Recreate it lazily only if a later unconstrained move
      // resumes the freehand gesture.
      drawingStabilizerRef.current = stabilizerState;
      drawingThinLineInkInputRef.current = null;
      drawingPrecisionStabilizerBridgeRef.current?.reset();
      drawingPrecisionStabilizerBridgeRef.current = null;
      // A replace-in-place Shift gesture cannot retain the old fixed-clock history. If the artist
      // releases Shift within the same contact, continue on the causal immediate path instead of
      // silently switching to the unrelated legacy stabilizer engine.
      if (drawingFixedRateFilterRef.current) drawingImmediateCausalInputRef.current = true;
      drawingFixedRateFilterRef.current = null;
      stopFixedRateStrokePump();
      drawingRef.current = nextShift;
      if (!drawingPredictionPreviewRef.current) scheduleDraft(nextShift);
      return;
    }
    const strokeVanishingPoints = inputSettings?.vanishingPoints ?? vanishingPoints;
    const strokeAdvancedRuler = inputSettings?.advancedRuler;
    if (strokeAdvancedRuler && brushInput) {
      const snapped = snapPointToAdvancedRuler(
        strokeAdvancedRuler,
        {
          x: current.points[0] ?? pos.x,
          y: current.points[1] ?? pos.y,
        },
        { x: targetX, y: targetY }
      );
      if (snapped) {
        targetX = snapped.x;
        targetY = snapped.y;
      }
    } else if (
      (inputSettings?.perspectiveActive ?? perspectiveRulerActive)
      && brushInput
      && strokeVanishingPoints.length > 0
    ) {
      // 스트로크 시작점 기준으로 소실점 하나를 골라(가장 가까운 방향) 락을 걸고, 이후 포인트를
      // 그 직선 위로 투영한다. 락은 onStageDown/onStageUp에서 스트로크 경계마다 초기화된다.
      if (!perspectiveRayRef.current) {
        const startX = current.points[0] ?? pos.x;
        const startY = current.points[1] ?? pos.y;
        perspectiveRayRef.current = resolvePerspectiveRay(strokeVanishingPoints, startX, startY, pos.x, pos.y);
      }
      [targetX, targetY] = snapStrokePointToPerspective(targetX, targetY, perspectiveRayRef.current);
    } else if (
      brushInput
      && drawingPerspectiveGuide?.enabled
      && drawingPerspectiveGuide.snapEnabled
      && drawingPerspectiveGuide.guide
    ) {
      // drawing 레인 원근 가이드(StudioRulersPanel 토글) 스냅. 이 else-if 체인에서는
      // 고급 자 → creator 원근자 순으로 먼저 이기므로 두 원근 체계가 한 샘플에 겹치지
      // 않는다. 가이드가 꺼져 있으면 상태 자체가 null/비활성이라 이 분기에 들어오지
      // 않고, 세션도 열리지 않아 기존 동작과 완전히 동일하다. 세션은 스트로크
      // 시작점에서 소실점 하나를 확정하는 studio-perspective-pen-snap 계약을 따른다
      // (down-draw 에서 스트로크마다 null 로 초기화).
      if (!perspectiveGuideSnapRef.current) {
        const startX = current.points[0] ?? pos.x;
        const startY = current.points[1] ?? pos.y;
        perspectiveGuideSnapRef.current = createPerspectivePenSnapSession(
          drawingPerspectiveGuide,
          { x: startX, y: startY }
        );
      }
      const guideSnapped = snapPerspectivePenPoint(perspectiveGuideSnapRef.current, {
        x: targetX, y: targetY,
      }, pointerSample.altKey ? "alt" : pointerSample.ctrlKey && pointerSample.shiftKey ? "ctrl-shift" : pointerSample.ctrlKey || pointerSample.metaKey ? "ctrl" : "none");
      perspectiveGuideSnapRef.current = guideSnapped.session;
      targetX = guideSnapped.point.x;
      targetY = guideSnapped.point.y;
    } else if (
      shouldSnapStrokeToIsometricAxis({
        active: inputSettings?.isometricActive ?? isometricGridActive,
        mode: current.mode,
        kind: current.kind ?? "freehand",
      })
    ) {
      if (!isometricAxisRayRef.current) {
        const startX = current.points[0] ?? pos.x;
        const startY = current.points[1] ?? pos.y;
        isometricAxisRayRef.current = resolveIsometricAxisRay(
          inputSettings?.isometricAngleDeg ?? isometricAngleDeg,
          startX,
          startY,
          pos.x,
          pos.y
        );
      }
      [targetX, targetY] = snapStrokePointToIsometricGrid(targetX, targetY, isometricAxisRayRef.current);
    } else if (brushInput && !pointerSample.shiftKey) {
      // Freehand uses latch-based object-edge following when snap and/or alignment guides are on.
      // Guide-only mode paints overlays without rewriting ink coordinates.
      const sampleIndex = Math.max(0, Math.floor(current.points.length / 2));
      const snapped = applyStrokeObjectSnapToPoint(targetX, targetY, {
        mode: "pen",
        kind: current.kind ?? "freehand",
        sampleIndex,
        directionalRulerActive: false,
        excludeId: current.id,
      });
      targetX = snapped.x;
      targetY = snapped.y;
    }
    const fixedRateState = drawingFixedRateFilterRef.current;
    if (fixedRateState) {
      const stylus = applyStudioStylusTiltHandedness(normalizeCalligraphyStylusInput(pointerSample));
      const transition = transitionFixedRateStrokeFilter(fixedRateState, {
        type: "append",
        samples: [{
          x: targetX,
          y: targetY,
          positionScale: inputSettings?.coordinateScale ?? effScale,
          pressure,
          tiltX: stylus.tiltX,
          tiltY: stylus.tiltY,
          timeStamp: sampleTimeStamp,
        }],
      });
      drawingFixedRateFilterRef.current = transition.state;
      appendFixedRateStrokeSamples(transition.emitted, pointerSample, velocitySample.speed);
      return;
    }
    // Pixel pencil is a raw grid tool: stabilizer strength must never bend or trail its cells.
    // `null` at pointerdown means intentionally disabled for pixel, not "lazy-create on move".
    if (drawMode !== "pixel" && !drawingImmediateCausalInputRef.current) {
      const strokeStabilizerStrength = inputSettings?.stabilizer ?? stabilizer;
      const strokeStabilizerMode = inputSettings?.stabilizerMode ?? stabilizerMode;
      const strokeCoordinateScale = inputSettings?.coordinateScale ?? effScale;
      const liveStabilizerState = drawingStabilizerRef.current
        ?? createStudioStrokeStabilizerState({
          x: rawLastX,
          y: rawLastY,
          timeStamp: sampleTimeStamp,
        });
      let stabilized: ReturnType<typeof stabilizeStudioStrokeSample>;
      if (strokeStabilizerMode === "precision" && strokeStabilizerStrength > 0) {
        const precisionBridgeOptions = {
          strength: strokeStabilizerStrength,
          mode: "precision" as const,
          coordinateScale: strokeCoordinateScale,
          useLazyPrecision: true,
          lazyPointerPolicy: "all" as const,
        };
        const precisionPointerType =
          pointerSample.pointerType === "mouse"
          || pointerSample.pointerType === "pen"
          || pointerSample.pointerType === "touch"
            ? pointerSample.pointerType
            : "unknown";
        let precisionBridge = drawingPrecisionStabilizerBridgeRef.current;
        if (!precisionBridge && !drawingPredictionPreviewRef.current) {
          // Shift replacement deliberately resets the provider. If freehand resumes within the
          // same contact, re-anchor once at the retained endpoint before committing actual input.
          precisionBridge = createStudioStrokeStabilizerBridge();
          const first = precisionBridge.commit(
            {
              x: rawLastX,
              y: rawLastY,
              timeStamp: liveStabilizerState.timeStamp,
              pointerType: precisionPointerType,
              pointerId: pointerSample.pointerId,
            },
            precisionBridgeOptions
          );
          drawingStabilizerRef.current = first.state;
          drawingPrecisionStabilizerBridgeRef.current = precisionBridge;
        }
        stabilized = precisionBridge
          ? drawingPredictionPreviewRef.current
            ? precisionBridge.preview(
                {
                  x: targetX,
                  y: targetY,
                  timeStamp: sampleTimeStamp,
                  pointerType: precisionPointerType,
                  pointerId: pointerSample.pointerId,
                },
                precisionBridgeOptions
              )
            : precisionBridge.commit(
                {
                  x: targetX,
                  y: targetY,
                  timeStamp: sampleTimeStamp,
                  pointerType: precisionPointerType,
                  pointerId: pointerSample.pointerId,
                },
                precisionBridgeOptions
              )
          : stabilizeStudioStrokeSample(
              liveStabilizerState,
              { x: targetX, y: targetY, timeStamp: sampleTimeStamp },
              resolveStudioStabilizerOptionsForState(
                strokeStabilizerMode,
                strokeStabilizerStrength,
                strokeCoordinateScale
              )
            );
      } else {
        stabilized = stabilizeStudioStrokeSample(
          liveStabilizerState,
          { x: targetX, y: targetY, timeStamp: sampleTimeStamp },
          resolveStudioStabilizerOptionsForState(
            strokeStabilizerMode,
            strokeStabilizerStrength,
            strokeCoordinateScale
          )
        );
      }
      if (!drawingPredictionPreviewRef.current) {
        drawingStabilizerRef.current = stabilized.state;
        // Weighted 모드의 추 테이퍼: 도출 필압을 속도 필압(velocityPressure)이 만든
        // pressure에 곱해 합성한다. weighted가 아닌 모드는 derivedPressure가 없어
        // 계수 1이라 기존 획과 동일하다. 미리보기 샘플은 커밋이 아니라 제외한다.
        pressure = pressure * (stabilized.derivedPressure ?? 1);
      }
      [targetX, targetY] = stabilized.point;
    }

    const lastX = current.points[current.points.length - 2] ?? targetX;
    const lastY = current.points[current.points.length - 1] ?? targetY;
    const lastPressure = current.pressures?.at(-1)
      ?? studioInkFallbackPressure(current.pressureModel);
    // Repeated browser samples that collapse to the same 1/32 coordinate and 10-bit pressure add
    // no information. A pressure-only change is retained so the incremental dab walker can update
    // interpolation state without repainting the stationary prefix.
    const pixelSampleUpdate = isStudioPixelPencilRenderMode(current.brush)
      ? planStudioPixelPencilSampleUpdate({
          points: current.points,
          nextX: targetX,
          nextY: targetY,
          strokeWidth: current.strokeWidth,
        })
      : null;
    const shouldAppend = pixelSampleUpdate !== null
      ? pixelSampleUpdate !== "ignore"
      : shouldAppendStudioCausalInkSample({
          lastX,
          lastY,
          lastPressure,
          nextX: targetX,
          nextY: targetY,
          nextPressure: pressure,
          minDistance: current.sampleSpacing
            ?? strokeSampleDistanceForScale(inputSettings?.coordinateScale ?? effScale),
          pressureModel: current.pressureModel,
        });
    if (!shouldAppend) return;
    if (pixelSampleUpdate === "replace-tail") {
      const points = current.points.slice();
      points[points.length - 2] = targetX;
      points[points.length - 1] = targetY;
      const pressures = current.pressures?.slice() ?? [1];
      pressures[pressures.length - 1] = 1;
      const nextPixelPerfect: DrawEl = { ...current, points, pressures };
      // Direct retained surfaces can append but cannot erase B from A→B→C. Hand the one
      // corrected corner back to the replaceable draft layer, exactly like Shift-line replacement.
      if (
        (liveDraftDirectRef.current || liveStampDraftDirectRef.current)
        && !drawingPredictionPreviewRef.current
      ) exitDirectLiveDraft();
      drawingRef.current = nextPixelPerfect;
      if (!drawingPredictionPreviewRef.current) scheduleDraft(nextPixelPerfect);
      return;
    }
    const capturePointerDynamics = brushInput && resolveStudioCapturedBrushDynamicsPresetId(current) !== null;
    const captureInkSensorChannels = brushInput && current.inkInput !== undefined;
    const captureExtendedInkSensorChannels = brushInput && isStudioInkInputContractV2(current.inkInput);
    const captureStylus = brushInput && (
      current.brush === "calligraphy"
      || capturePointerDynamics
      || captureInkSensorChannels
    );
    const captureMotionChannels =
      capturePointerDynamics || captureInkSensorChannels;
    const previousPointCount = Math.floor(current.points.length / 2);
    const stylus = captureStylus ? (cachedStylus ?? applyStudioStylusTiltHandedness(normalizeCalligraphyStylusInput(pointerSample))) : null;
    const tangentialPressure = captureMotionChannels && Number.isFinite(pointerSample.tangentialPressure) ? Math.min(1, Math.max(-1, pointerSample.tangentialPressure)) : 0;
    let persistedPointerChannels: ReturnType<typeof normalizeStudioPersistedPointerChannels> | null = null;
    if (captureExtendedInkSensorChannels) {
      persistedOptScratch.timeOriginMilliseconds = drawingInkTimeOriginRef.current ?? pointerSample.timeStamp;
      persistedOptScratch.previousTimeOffsetMilliseconds = current.sampleTimeOffsets?.at(-1) ?? 0;
      persistedOptScratch.sourceTimeMilliseconds = pointerSample.timeStamp;
      persistedPointerChannels = normalizeStudioPersistedPointerChannels(pointerSample, persistedOptScratch);
    }
    // Canvas2D authoritative overlay와 compact GPU journal은 ref 전용 draft를 소비한다. GPU도
    // 동결한 접미사만 큐에 넘기므로 원본 배열 참조는 외부에 게시되지 않는다. 두 경로 모두 새
    // 샘플을 제자리 추가해 긴 획의 매 포인트 전체 points/pressure 복사(O(N²))를 없앤다.
    const canAppendDirectly = (
      (
        (
          (liveDraftDirectRef.current && liveInkOverlayRendererRef.current.isActive)
          || (liveDraftDirectRef.current && isStudioPixelPencilRenderMode(current.brush))
          || (liveStampDraftDirectRef.current && liveStampOverlayRendererRef.current.isActive)
          || (
            liveDynamicBrushDraftDirectRef.current
            && liveDynamicBrushOverlayRendererRef.current.isActive
          )
          || (
            liveRetainedMediaDraftDirectRef.current
            && liveRetainedMediaOverlayRendererRef.current.isActive
          )
          || (
            liveWetInkDraftDirectRef.current
            && liveWetInkOverlayRendererRef.current.isActive
          )
          || (
            liveDraftDirectRef.current
            && gpuLiveInkPinnedRef.current
            && gpuLiveSourceJournalRef.current !== null
          )
        )
      )
      // These batches already cloned one private draft before their loop. Reusing that owned
      // array turns N coalesced hardware samples into one prefix copy for non-journal paths.
      || drawingImmediateBatchMutationRef.current
      || drawingPredictionBatchMutationRef.current
    )
      && (
        !drawingPredictionPreviewRef.current
        || drawingPredictionBatchMutationRef.current
      );
    if (canAppendDirectly) {
      appendDirectFreehandSample({
        current,
        targetX,
        targetY,
        pressure,
        previousPointCount,
        stylus,
        captureMotionChannels,
        speed: velocitySample.speed,
        tangentialPressure,
        captureExtendedInkSensorChannels,
        persistedPointerChannels,
      });
      drawingRef.current = current;
      // A predicted batch owns this private mutable clone only for the replaceable prediction
      // surface below. Publishing it through scheduleDraft would leave liveDraftPendingRef/rAF
      // pointing at future samples and append those estimates to the authoritative live overlay.
      if (
        !drawingImmediateBatchMutationRef.current
        && !drawingPredictionPreviewRef.current
      ) scheduleDraft(current);
      return;
    }
    const ownsDraftArrays = !drawingPredictionPreviewRef.current
      && current.points === ownedDraftPointsRef.current;
    const { next, nextPoints } = buildNextFreehandDrawEl({
      current,
      targetX,
      targetY,
      pressure,
      previousPointCount,
      ownsDraftArrays,
      stylus,
      captureMotionChannels,
      speed: velocitySample.speed,
      tangentialPressure,
      persistedPointerChannels,
    });
    if (!drawingPredictionPreviewRef.current) ownedDraftPointsRef.current = nextPoints;
    drawingRef.current = next;
    if (!drawingPredictionPreviewRef.current) scheduleDraft(next);
  }
  api.appendFreehandStrokePoint = appendFreehandStrokePoint;
}
