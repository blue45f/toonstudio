/*
 * 고급 채우기(Advanced Fill) 실행 어댑터 — 기준점·프레임으로 채우기 계획을 실행한다.
 * StudioCuttoonEditorHost에서 추출한 어댑터 — 호스트가 상태·핸들러 가방을 넘기고,
 * 이 모듈은 그 가방에만 의존한다(추출 전 클로저와 동일 의미).
 */
import { shouldClipToExistingAlpha } from "../selection/alpha-lock";
import { collectOverlappingStudioFillReferenceLayers, composeStudioFillReferenceImageWithPageReferences } from "../fill/fill-reference";
import type { StudioFillPageReference, StudioFillReferenceLayer  } from "../fill/fill-reference";
import type { StudioAdvancedFillSettings } from "../fill/advanced-fill-settings";
import { fillText } from "../fill/advanced-fill-text";
import { isStudioFillLayer, studioFillBoundaryScope } from "../fill/studio-fill-layer";
import { flipNormalizedPoint } from "../studio-magic-wand";
import { canvasPointToNormalized } from "../studio-selection-tools";
import type { SelectionFrame } from "../studio-selection-tools";
import { describeStudioAdvancedFillVectorReferenceExclusion, planStudioAdvancedFillVectorTarget, renderStudioAdvancedFillVectorReference, StudioVectorReferenceError } from "../drawing/vector-fill-reference";
import { resolveStudioVectorFillExclusionNotice, resolveStudioVectorReferenceErrorFromCause } from "../status-i18n/studio-producer-error-i18n-vector";

// The host is a mutable runtime bag by design; keep the dynamic seam isolated to this adapter.
type StudioAdvancedFillRunHost = Record<string, unknown>;

export function bindStudioAdvancedFillRun(h: StudioAdvancedFillRunHost) {
  // This adapter intentionally preserves the host's runtime bag typing across the extraction seam.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const host = h as Record<string, any>;
  const {
    advancedFillAbortRef,
    advancedFillBusy,
    advancedFillArmed,
    advancedFillRasterArmed,
    selected,
    advancedFillVirtualTarget,
    setAdvancedFillStatus,
    captureStudioMutationTicket,
    pagesHiRef,
    advancedFillPreview,
    advancedFillRunIdRef,
    setAdvancedFillBusy,
    currentAdvancedFillVectorInput,
    setAdvancedFillVirtualTarget,
    advancedFillVirtualReferenceRef,
    advancedFillSettings,
    advancedFillRasterLayers: advancedFillRasterLayersRaw,
    color,
    createAdvancedFillSelectionMask,
    canApplyStudioMutation,
    activeElementsRef,
    setError,
    setAdvancedFillPreview,
    setAdvancedFillActive,
    // ColorDrop 드래그 미리보기 전용: 미리보기가 끝나도 도구를 무장 해제하지 않는다.
    // 제스처가 계속되는 동안 손을 뗄 때의 커밋 실행이 무장 상태를 그대로 필요로 한다.
    advancedFillKeepArmed,
  } = host;
  // The host bag is intentionally untyped across the extraction seam, but the layers we consume
  // must stay typed: they flow into the raster projection helper, which preserves extra fields.
  const advancedFillRasterLayers = advancedFillRasterLayersRaw as StudioFillReferenceLayer[];
  // Same seam, same reason: element identity is compared against raster targets below.
  const activeElements = activeElementsRef.current as Array<{ readonly id: string; readonly type: string; readonly src?: string }>;
  return async function runAdvancedFillAt(pos: { x: number; y: number }, frame: SelectionFrame) {
    if (advancedFillAbortRef.current || advancedFillBusy || !advancedFillArmed) return;
    const rasterTarget = advancedFillRasterArmed && selected?.type === "image" ? selected : null;
    const referenceScope = studioFillBoundaryScope(advancedFillSettings.referenceScope, rasterTarget?.id ?? null);
    let vectorTarget = rasterTarget ? null : advancedFillVirtualTarget;
    if (!rasterTarget && !vectorTarget) return;
    // 가상 채색 레이어는 그리기 대상에 들어간다. 그 레이어가 잠겼거나 숨겨져 있으면 경계 계산부터 하지 않는다.
    if (vectorTarget && host.refuseBlockedFillTarget()) return;
    // 계산하거나 적용을 기다리는 동안 다른 레이어를 골라도 지금 레이어에 칠한 것이다.
    const fillLayerId: string | null = vectorTarget ? host.fillLayerId() : null;
    const targetFrame = vectorTarget?.frame ?? frame;
    const displayPoint = canvasPointToNormalized(pos.x, pos.y, targetFrame);
    if (displayPoint.x < 0 || displayPoint.x > 1 || displayPoint.y < 0 || displayPoint.y > 1) {
      // 채우기를 켜 둔 사이에 색 레이어가 컷과 함께 옮겨졌다. 페이지를 덮는 색 레이어로 바꾸고 다시 탭하게 한다.
      if (rasterTarget && isStudioFillLayer(rasterTarget.id)) return host.moveAdvancedFillToChosenLayer();
      setAdvancedFillStatus(
        vectorTarget
          ? vectorTarget.sourceElementCount > 0
            ? fillText("페이지 안쪽의 닫힌 선화 영역을 탭하세요.", "Tap a closed line-art area inside the page.")
            : fillText("페이지 안쪽을 탭하세요.", "Tap inside the page.")
          : fillText("선택한 래스터 레이어 안쪽을 탭하세요.", "Tap inside the selected image layer."),
      );
      return;
    }
    let settings: StudioAdvancedFillSettings = advancedFillSettings;
    const mutationTicket = captureStudioMutationTicket();
    const historyIndex = pagesHiRef.current;
    const sourcePoint = rasterTarget
      ? flipNormalizedPoint(displayPoint, rasterTarget.flipped ?? false, rasterTarget.flippedY ?? false)
      : displayPoint;
    const targetId = rasterTarget?.id ?? vectorTarget!.id;
    const originalSrc = rasterTarget?.src ?? vectorTarget!.blankSrc;
    const previousPreview =
      advancedFillPreview?.targetId === targetId &&
      advancedFillPreview.originalSrc === originalSrc &&
      advancedFillPreview.historyIndex === historyIndex &&
      (!vectorTarget || (
        advancedFillPreview.virtualTarget?.sourceFingerprint === vectorTarget.sourceFingerprint &&
        advancedFillPreview.layerId === fillLayerId
      ))
        ? advancedFillPreview
        : null;
    const workingSrc = previousPreview?.resultSrc ?? originalSrc;
    const runId = ++advancedFillRunIdRef.current;
    const controller = new AbortController();
    advancedFillAbortRef.current = controller;
    setAdvancedFillBusy(true);
    setAdvancedFillStatus(fillText("경계와 누수 가능성을 분석하고 있어요…", "Checking edges and gaps…"));
    try {
      // The browser raster engine is only needed after an explicit fill gesture. Start loading it
      // beside the busy-state paint/reference preparation instead of charging every Studio launch.
      const advancedFillBrowserModulePromise = import("../fill/advanced-fill-browser");
      // Give React one paint opportunity so large source scans do not hide the busy state.
      await new Promise<void>((resolve) => globalThis.requestAnimationFrame(() => resolve()));
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      let referenceSrc: string | undefined;
      // 래스터 경로에서 벡터 선화 참조를 빼고 진행했을 때 결과 문구 뒤에 붙일 사유.
      let vectorReferenceExclusion: string | null = null;
      const withVectorExclusionNotice = (message: string) =>
        vectorReferenceExclusion === null ? message : `${message} · ${vectorReferenceExclusion}`;
      if (vectorTarget) {
        const vectorInput = currentAdvancedFillVectorInput();
        const vectorPlan = planStudioAdvancedFillVectorTarget(vectorInput);
        if (!vectorPlan.ok) throw new StudioVectorReferenceError(vectorPlan.code, vectorPlan.detail, vectorPlan.params);
        vectorTarget = vectorPlan.target;
        setAdvancedFillVirtualTarget(vectorTarget);
        const cachedReference = advancedFillVirtualReferenceRef.current;
        if (cachedReference?.fingerprint === vectorTarget.sourceFingerprint) {
          referenceSrc = cachedReference.dataUrl;
        } else {
          setAdvancedFillStatus(fillText("벡터 선화를 채우기 경계로 변환하고 있어요…", "Turning line art into fill edges…"));
          const renderedReference = await renderStudioAdvancedFillVectorReference(vectorInput, {
            rasterExecutionBackend: "offscreen-worker",
            signal: controller.signal,
          });
          if (renderedReference.fingerprint !== vectorTarget.sourceFingerprint) {
            throw new Error(fillText("벡터 선화가 변환 중 바뀌었어요. 캔버스를 다시 탭해 주세요.", "The line art changed meanwhile. Tap the canvas again."));
          }
          advancedFillVirtualReferenceRef.current = {
            fingerprint: renderedReference.fingerprint,
            dataUrl: renderedReference.dataUrl,
          };
          referenceSrc = renderedReference.dataUrl;
        }
      } else if (rasterTarget && referenceScope !== "current") {
        const layers = advancedFillRasterLayers.map((layer) =>
          layer.id === rasterTarget.id ? { ...layer, src: workingSrc } : layer
        );
        const vectorInput = currentAdvancedFillVectorInput();
        const vectorPlan = planStudioAdvancedFillVectorTarget(vectorInput);
        const pageReferences: StudioFillPageReference[] = [];
        if (vectorPlan.ok && vectorPlan.target.sourceElementCount > 0) {
          const cachedReference = advancedFillVirtualReferenceRef.current;
          let vectorReferenceSrc: string;
          if (cachedReference?.fingerprint === vectorPlan.target.sourceFingerprint) {
            vectorReferenceSrc = cachedReference.dataUrl;
          } else {
            setAdvancedFillStatus(fillText("래스터와 벡터 선화를 하나의 채우기 경계로 합성하고 있어요…", "Combining images and line art into fill edges…"));
            const renderedReference = await renderStudioAdvancedFillVectorReference(vectorInput, {
              rasterExecutionBackend: "offscreen-worker",
              signal: controller.signal,
            });
            if (renderedReference.fingerprint !== vectorPlan.target.sourceFingerprint) {
              throw new Error(fillText("벡터 선화가 변환 중 바뀌었어요. 캔버스를 다시 탭해 주세요.", "The line art changed meanwhile. Tap the canvas again."));
            }
            advancedFillVirtualReferenceRef.current = {
              fingerprint: renderedReference.fingerprint,
              dataUrl: renderedReference.dataUrl,
            };
            vectorReferenceSrc = renderedReference.dataUrl;
          }
          pageReferences.push({
            id: `advanced-fill-page-reference-${vectorPlan.target.sourceFingerprint}`,
            name: "표시 벡터 선화",
            src: vectorReferenceSrc,
            pageWidth: vectorInput.width,
            pageHeight: vectorInput.height,
            fillReference: true,
          });
        } else if (!vectorPlan.ok) {
          // 여기서 벡터 선화 참조는 래스터 경계 위에 얹는 추가 경계일 뿐이다. 구조 손상,
          // 미지원 합성 또는 예산 초과로 참조를 못 만든 경우에도 채우기 전체를 막지 않는다.
          // 참조만 빼고 진행하고 무엇을 왜 뺐는지 결과에 붙인다. 적용 전까지는 미리보기라
          // 경계 하나 빠진 결과를 눈으로 확인할 수 있다.
          const exclusionNotice = describeStudioAdvancedFillVectorReferenceExclusion(vectorPlan);
          vectorReferenceExclusion = exclusionNotice ? resolveStudioVectorFillExclusionNotice(exclusionNotice) : null;
        }
        const scopedRasterReferences = collectOverlappingStudioFillReferenceLayers(
          layers,
          rasterTarget.id,
          referenceScope,
        );
        if (pageReferences.length === 0 && scopedRasterReferences.length === 0) {
          // 합성할 참조가 하나도 남지 않았다. 이 상태로 합성기를 부르면 "참조할 표시 래스터
          // 레이어가 없습니다"로 던져 채우기가 그대로 멈추고, 정작 벡터 선화를 왜 뺐는지는
          // catch 로 흘러가 사라진다 — 축소해서 진행한다는 계약이 무너진다.
          //
          // 참조가 비는 건 대상 하나만 있는 페이지에서 흔하다. 참조 범위는 대상 자신을 늘
          // 제외하므로(studio-fill-reference.ts `collectStudioFillReferenceLayers`), 선화가
          // 유일한 참조였다가 빠지면 곧바로 0이 된다. 대상 레이어 자체를 경계로 삼아
          // 진행하고(현재 레이어 범위와 같은 동작) 두 사실을 모두 문구에 싣는다.
          referenceSrc = undefined;
          if (vectorReferenceExclusion === null && isStudioFillLayer(rasterTarget.id)) {
            // 선이 하나도 없는 페이지에 채우기가 깐 색이다. 샐 선이 없으니 배경 전체를 다시 칠하는 것도 막지 않는다.
            settings = { ...settings, leakGuard: false };
          } else {
            const emptyReferenceNotice = fillText("참조로 남은 레이어가 없어 대상 레이어만 경계로 사용했어요.", "No reference layers were left, so only this layer's edges were used.");
            vectorReferenceExclusion = vectorReferenceExclusion === null
              ? emptyReferenceNotice
              : `${vectorReferenceExclusion} ${emptyReferenceNotice}`;
          }
        } else {
          const projectedLayerIds = new Set([
            rasterTarget.id,
            ...scopedRasterReferences.map(({ id }) => id),
          ]);
          const { withStudioRasterSourceProjection } = await import("../render/studio-raster-source-projection"
          );
          const composed = await withStudioRasterSourceProjection({
            consumer: "studio-advanced-fill-reference",
            signal: controller.signal,
            values: layers.filter(({ id }) => projectedLayerIds.has(id)),
            run: async (projectedLayers) => {
              const projectedById = new Map(
                projectedLayers.map((layer) => [layer.id, layer] as const),
              );
              return composeStudioFillReferenceImageWithPageReferences(
                layers.map((layer) => projectedById.get(layer.id) ?? layer),
                rasterTarget.id,
                referenceScope,
                pageReferences,
                undefined,
                controller.signal,
              );
            },
          });
          referenceSrc = composed.dataUrl;
        }
      }
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      const {
        runStudioAdvancedFillInBrowser,
        studioAdvancedFillResultMessage,
        summarizeStudioAdvancedFillPreview,
      } = await advancedFillBrowserModulePromise;
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      const result = await runStudioAdvancedFillInBrowser({
        targetSrc: workingSrc,
        referenceSrc,
        alphaLockSrc: rasterTarget && shouldClipToExistingAlpha(rasterTarget) ? rasterTarget.src : undefined,
        intentionalWholeCanvasFill: vectorTarget?.sourceElementCount === 0,
        xRatio: sourcePoint.x,
        yRatio: sourcePoint.y,
        fillColor: color,
        settings,
        createSelectionMask: rasterTarget
          ? (width, height) => createAdvancedFillSelectionMask(rasterTarget, width, height)
          : undefined,
        abort: controller.signal,
      });
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (rasterTarget) {
        const current = activeElements.find((element) => element.id === rasterTarget.id);
        if (!current || current.type !== "image" || current.src !== rasterTarget.src) return;
      } else if (vectorTarget) {
        const currentPlan = planStudioAdvancedFillVectorTarget(currentAdvancedFillVectorInput());
        if (
          !currentPlan.ok ||
          currentPlan.target.pageId !== vectorTarget.pageId ||
          currentPlan.target.sourceFingerprint !== vectorTarget.sourceFingerprint ||
          currentPlan.target.id !== vectorTarget.id
        ) return;
      }
      const message = studioAdvancedFillResultMessage(result);
      if (!result.changed) {
        // 빠진 경계가 곧 누수 보호가 막은 이유일 수 있다 — 배너에도 사유를 함께 싣는다.
        const blockedMessage = withVectorExclusionNotice(message);
        setAdvancedFillStatus(blockedMessage);
        if (result.blockedReason) setError(blockedMessage);
        return;
      }
      const diagnostics = result.diagnostics;
      const previewSummary = summarizeStudioAdvancedFillPreview(message, diagnostics, previousPreview);
      // 누적 미리보기는 요약 문구가 원본 문구를 대체하므로 제외 사유는 요약 뒤에 붙인다.
      // 앞이 아니라 뒤인 것도 계약이다 — 패널이 "누적 미리보기"(Combined preview) 접두사로 누적 여부를 읽는다.
      const previewMessage = withVectorExclusionNotice(previewSummary.message);
      setAdvancedFillPreview({
        targetId: rasterTarget?.id ?? vectorTarget!.id,
        originalSrc: rasterTarget?.src ?? vectorTarget!.blankSrc,
        historyIndex,
        resultSrc: result.dataUrl,
        diagnostics,
        message: previewMessage,
        paintedPixelCount: previewSummary.paintedPixelCount,
        regionCount: previewSummary.regionCount,
        ...(vectorTarget ? { virtualTarget: vectorTarget, layerId: fillLayerId } : null),
      });
      setAdvancedFillStatus(previewMessage);
      if (!advancedFillSettings.continuousFill && !advancedFillKeepArmed) setAdvancedFillActive(false);
      setError(null);
    } catch (err) {
      if (runId !== advancedFillRunIdRef.current || controller.signal.aborted) return;
      const message = resolveStudioVectorReferenceErrorFromCause(err) ?? (err instanceof Error ? err.message : fillText("고급 채우기에 실패했어요.", "Fill failed. Try again."));
      setAdvancedFillStatus(message);
      setError(message);
    } finally {
      if (runId === advancedFillRunIdRef.current) {
        setAdvancedFillBusy(false);
        advancedFillAbortRef.current = null;
      }
    }
  }
}

/**
 * 둘러싸기(래소) 채우기 실행 어댑터 — 탭 실행과 같은 호스트 가방·미리보기 계약을 공유한다.
 * 차이는 둘뿐이다: (1) 시드 1점 대신 드래그 경로(정규화 좌표 목록)를 받고,
 * (2) 브라우저 실행기가 `runStudioLassoFillInBrowser`로 바뀐다. 참조 합성·가상 벡터 타깃·
 * 미리보기 누적·연속 채우기 규칙은 탭 경로와 동일하게 유지해 두 채우기가 공존한다.
 */
export function bindStudioLassoFillRun(h: StudioAdvancedFillRunHost) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const host = h as Record<string, any>;
  const {
    advancedFillAbortRef,
    advancedFillBusy,
    advancedFillArmed,
    advancedFillRasterArmed,
    selected,
    advancedFillVirtualTarget,
    setAdvancedFillStatus,
    captureStudioMutationTicket,
    pagesHiRef,
    advancedFillPreview,
    advancedFillRunIdRef,
    setAdvancedFillBusy,
    currentAdvancedFillVectorInput,
    setAdvancedFillVirtualTarget,
    advancedFillVirtualReferenceRef,
    advancedFillSettings,
    advancedFillRasterLayers: advancedFillRasterLayersRaw,
    color,
    canApplyStudioMutation,
    activeElementsRef,
    setError,
    setAdvancedFillPreview,
    setAdvancedFillActive,
  } = host;
  const advancedFillRasterLayers = advancedFillRasterLayersRaw as StudioFillReferenceLayer[];
  const activeElements = activeElementsRef.current as Array<{ readonly id: string; readonly type: string; readonly src?: string }>;
  return async function runAdvancedFillLassoPath(
    path: readonly { x: number; y: number }[],
    frame: SelectionFrame,
  ) {
    if (advancedFillAbortRef.current || advancedFillBusy || !advancedFillArmed) return;
    if (!advancedFillSettings.lassoFill) return;
    const scope = advancedFillSettings.lassoFill;
    if (scope === "erase-current" || scope === "erase-visible") {
      if (!advancedFillRasterArmed || selected?.type !== "image" || host.activeSurfaceReviewLockedRef.current) {
        setAdvancedFillStatus(host.t("studio.lassoEraser.selectRaster", "편집할 래스터 레이어를 선택하세요."));
        return;
      }
      const ticket = captureStudioMutationTicket();
      const historyIndex = pagesHiRef.current;
      const snapshot = activeElementsRef.current;
      const groups = host.activeGroupsRef.current;
      const hidden = host.localHiddenElementIdsRef.current;
      const runId = ++advancedFillRunIdRef.current;
      const controller = new AbortController();
      advancedFillAbortRef.current = controller;
      setAdvancedFillBusy(true);
      try {
        const { prepareStudioLassoErasure } = await import("../fill/studio-lasso-eraser");
        const next = await prepareStudioLassoErasure({
          elements: snapshot, groups, locallyHidden: hidden, selectedId: selected.id,
          scope, path, signal: controller.signal,
        });
        if (controller.signal.aborted || runId !== advancedFillRunIdRef.current ||
          host.pendingStrokeCommitsRef.current || !canApplyStudioMutation(ticket) || host.activeSurfaceReviewLockedRef.current) return;
        if (pagesHiRef.current !== historyIndex || activeElementsRef.current !== snapshot ||
          host.activeGroupsRef.current !== groups || host.localHiddenElementIdsRef.current !== hidden) {
          setAdvancedFillStatus(host.t("studio.lassoEraser.stale", "원고나 레이어가 바뀌어 지우기를 취소했어요. 다시 둘러싸 주세요."));
          return;
        }
        if (!next) {
          setAdvancedFillStatus(host.t("studio.lassoEraser.noPixels", "둘러싼 영역에 지울 수 있는 래스터 픽셀이 없어요."));
          return;
        }
        host.advancedFillApplyingRef.current = true;
        try {
          if (!host.commit(next)) return;
        } finally {
          host.advancedFillApplyingRef.current = false;
        }
        setAdvancedFillPreview(null);
        setAdvancedFillStatus(host.t("studio.lassoEraser.applied", "둘러싼 영역을 지웠어요. 한 번에 실행 취소할 수 있어요."));
        setError(null);
      } catch (err) {
        if (controller.signal.aborted || runId !== advancedFillRunIdRef.current) return;
        const message = err instanceof Error ? err.message : host.t("studio.lassoEraser.failed", "올가미 지우기에 실패했어요.");
        setAdvancedFillStatus(message);
        setError(message);
      } finally {
        if (runId === advancedFillRunIdRef.current) {
          setAdvancedFillBusy(false);
          advancedFillAbortRef.current = null;
        }
      }
      return;
    }
    const rasterTarget = advancedFillRasterArmed && selected?.type === "image" ? selected : null;
    const referenceScope = studioFillBoundaryScope(advancedFillSettings.referenceScope, rasterTarget?.id ?? null);
    let vectorTarget = rasterTarget ? null : advancedFillVirtualTarget;
    if (!rasterTarget && !vectorTarget) return;
    // 가상 채색 레이어는 그리기 대상에 들어간다. 그 레이어가 잠겼거나 숨겨져 있으면 경계 계산부터 하지 않는다.
    if (vectorTarget && host.refuseBlockedFillTarget()) return;
    // 계산하거나 적용을 기다리는 동안 다른 레이어를 골라도 지금 레이어에 칠한 것이다.
    const fillLayerId: string | null = vectorTarget ? host.fillLayerId() : null;
    const targetFrame = vectorTarget?.frame ?? frame;
    const displayPath = path.map((pos) => canvasPointToNormalized(pos.x, pos.y, targetFrame));
    if (displayPath.some((point) => point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1)) {
      setAdvancedFillStatus(fillText("둘러싼 경로가 대상 영역을 벗어났어요. 안쪽을 둘러싸 주세요.", "The loop left the fill area. Draw it inside."));
      return;
    }
    const mutationTicket = captureStudioMutationTicket();
    const historyIndex = pagesHiRef.current;
    const sourcePath = rasterTarget
      ? displayPath.map((point) => flipNormalizedPoint(point, rasterTarget.flipped ?? false, rasterTarget.flippedY ?? false))
      : displayPath;
    const targetId = rasterTarget?.id ?? vectorTarget!.id;
    const originalSrc = rasterTarget?.src ?? vectorTarget!.blankSrc;
    const previousPreview =
      advancedFillPreview?.targetId === targetId &&
      advancedFillPreview.originalSrc === originalSrc &&
      advancedFillPreview.historyIndex === historyIndex &&
      (!vectorTarget || (
        advancedFillPreview.virtualTarget?.sourceFingerprint === vectorTarget.sourceFingerprint &&
        advancedFillPreview.layerId === fillLayerId
      ))
        ? advancedFillPreview
        : null;
    const workingSrc = previousPreview?.resultSrc ?? originalSrc;
    const runId = ++advancedFillRunIdRef.current;
    const controller = new AbortController();
    advancedFillAbortRef.current = controller;
    setAdvancedFillBusy(true);
    setAdvancedFillStatus(fillText("둘러싼 영역의 경계와 누수 가능성을 분석하고 있어요…", "Checking edges and gaps in the loop…"));
    try {
      const lassoBrowserModulePromise = import("../selection/lasso-fill-browser");
      const advancedFillBrowserModulePromise = import("../fill/advanced-fill-browser");
      await new Promise<void>((resolve) => globalThis.requestAnimationFrame(() => resolve()));
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      let referenceSrc: string | undefined;
      let vectorReferenceExclusion: string | null = null;
      const withVectorExclusionNotice = (message: string) =>
        vectorReferenceExclusion === null ? message : `${message} · ${vectorReferenceExclusion}`;
      if (vectorTarget) {
        const vectorInput = currentAdvancedFillVectorInput();
        const vectorPlan = planStudioAdvancedFillVectorTarget(vectorInput);
        if (!vectorPlan.ok) throw new StudioVectorReferenceError(vectorPlan.code, vectorPlan.detail, vectorPlan.params);
        vectorTarget = vectorPlan.target;
        setAdvancedFillVirtualTarget(vectorTarget);
        const cachedReference = advancedFillVirtualReferenceRef.current;
        if (cachedReference?.fingerprint === vectorTarget.sourceFingerprint) {
          referenceSrc = cachedReference.dataUrl;
        } else {
          setAdvancedFillStatus(fillText("벡터 선화를 채우기 경계로 변환하고 있어요…", "Turning line art into fill edges…"));
          const renderedReference = await renderStudioAdvancedFillVectorReference(vectorInput, {
            rasterExecutionBackend: "offscreen-worker",
            signal: controller.signal,
          });
          if (renderedReference.fingerprint !== vectorTarget.sourceFingerprint) {
            throw new Error(fillText("벡터 선화가 변환 중 바뀌었어요. 다시 둘러싸 주세요.", "The line art changed meanwhile. Draw the loop again."));
          }
          advancedFillVirtualReferenceRef.current = {
            fingerprint: renderedReference.fingerprint,
            dataUrl: renderedReference.dataUrl,
          };
          referenceSrc = renderedReference.dataUrl;
        }
      } else if (rasterTarget && referenceScope !== "current") {
        const layers = advancedFillRasterLayers.map((layer) =>
          layer.id === rasterTarget.id ? { ...layer, src: workingSrc } : layer
        );
        const vectorInput = currentAdvancedFillVectorInput();
        const vectorPlan = planStudioAdvancedFillVectorTarget(vectorInput);
        const pageReferences: StudioFillPageReference[] = [];
        if (vectorPlan.ok && vectorPlan.target.sourceElementCount > 0) {
          const cachedReference = advancedFillVirtualReferenceRef.current;
          let vectorReferenceSrc: string;
          if (cachedReference?.fingerprint === vectorPlan.target.sourceFingerprint) {
            vectorReferenceSrc = cachedReference.dataUrl;
          } else {
            setAdvancedFillStatus(fillText("래스터와 벡터 선화를 하나의 채우기 경계로 합성하고 있어요…", "Combining images and line art into fill edges…"));
            const renderedReference = await renderStudioAdvancedFillVectorReference(vectorInput, {
              rasterExecutionBackend: "offscreen-worker",
              signal: controller.signal,
            });
            if (renderedReference.fingerprint !== vectorTarget.sourceFingerprint) {
              throw new Error(fillText("벡터 선화가 변환 중 바뀌었어요. 다시 둘러싸 주세요.", "The line art changed meanwhile. Draw the loop again."));
            }
            advancedFillVirtualReferenceRef.current = {
              fingerprint: renderedReference.fingerprint,
              dataUrl: renderedReference.dataUrl,
            };
            vectorReferenceSrc = renderedReference.dataUrl;
          }
          pageReferences.push({
            id: `advanced-fill-page-reference-${vectorPlan.target.sourceFingerprint}`,
            name: "표시 벡터 선화",
            src: vectorReferenceSrc,
            pageWidth: vectorInput.width,
            pageHeight: vectorInput.height,
            fillReference: true,
          });
        } else if (!vectorPlan.ok) {
          const exclusionNotice = describeStudioAdvancedFillVectorReferenceExclusion(vectorPlan);
          vectorReferenceExclusion = exclusionNotice ? resolveStudioVectorFillExclusionNotice(exclusionNotice) : null;
        }
        const scopedRasterReferences = collectOverlappingStudioFillReferenceLayers(
          layers,
          rasterTarget.id,
          referenceScope,
        );
        if (pageReferences.length === 0 && scopedRasterReferences.length === 0) {
          referenceSrc = undefined;
          const emptyReferenceNotice = fillText("참조로 남은 레이어가 없어 대상 레이어만 경계로 사용했어요.", "No reference layers were left, so only this layer's edges were used.");
          vectorReferenceExclusion = vectorReferenceExclusion === null
            ? emptyReferenceNotice
            : `${vectorReferenceExclusion} ${emptyReferenceNotice}`;
        } else {
          const projectedLayerIds = new Set([
            rasterTarget.id,
            ...scopedRasterReferences.map(({ id }) => id),
          ]);
          const { withStudioRasterSourceProjection } = await import("../render/studio-raster-source-projection"
          );
          const composed = await withStudioRasterSourceProjection({
            consumer: "studio-advanced-fill-reference",
            signal: controller.signal,
            values: layers.filter(({ id }) => projectedLayerIds.has(id)),
            run: async (projectedLayers) => {
              const projectedById = new Map(
                projectedLayers.map((layer) => [layer.id, layer] as const),
              );
              return composeStudioFillReferenceImageWithPageReferences(
                layers.map((layer) => projectedById.get(layer.id) ?? layer),
                rasterTarget.id,
                referenceScope,
                pageReferences,
                undefined,
                controller.signal,
              );
            },
          });
          referenceSrc = composed.dataUrl;
        }
      }
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      const { runStudioLassoFillInBrowser } = await lassoBrowserModulePromise;
      const { studioAdvancedFillResultMessage, summarizeStudioAdvancedFillPreview } =
        await advancedFillBrowserModulePromise;
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      const result = await runStudioLassoFillInBrowser({
        targetSrc: workingSrc,
        referenceSrc,
        pathRatios: sourcePath,
        fillColor: color,
        settings: advancedFillSettings,
        abort: controller.signal,
      });
      if (
        runId !== advancedFillRunIdRef.current ||
        controller.signal.aborted ||
        pagesHiRef.current !== historyIndex
      ) return;
      if (!canApplyStudioMutation(mutationTicket)) return;
      if (rasterTarget) {
        const current = activeElements.find((element) => element.id === rasterTarget.id);
        if (!current || current.type !== "image" || current.src !== rasterTarget.src) return;
      } else if (vectorTarget) {
        const currentPlan = planStudioAdvancedFillVectorTarget(currentAdvancedFillVectorInput());
        if (
          !currentPlan.ok ||
          currentPlan.target.pageId !== vectorTarget.pageId ||
          currentPlan.target.sourceFingerprint !== vectorTarget.sourceFingerprint ||
          currentPlan.target.id !== vectorTarget.id
        ) return;
      }
      const message = studioAdvancedFillResultMessage(result);
      if (!result.changed) {
        const blockedMessage = withVectorExclusionNotice(message);
        setAdvancedFillStatus(blockedMessage);
        if (result.blockedReason) setError(blockedMessage);
        return;
      }
      const diagnostics = result.diagnostics;
      const previewSummary = summarizeStudioAdvancedFillPreview(message, diagnostics, previousPreview);
      const previewMessage = withVectorExclusionNotice(previewSummary.message);
      setAdvancedFillPreview({
        targetId: rasterTarget?.id ?? vectorTarget!.id,
        originalSrc: rasterTarget?.src ?? vectorTarget!.blankSrc,
        historyIndex,
        resultSrc: result.dataUrl,
        diagnostics,
        message: previewMessage,
        paintedPixelCount: previewSummary.paintedPixelCount,
        regionCount: previewSummary.regionCount,
        ...(vectorTarget ? { virtualTarget: vectorTarget, layerId: fillLayerId } : null),
      });
      setAdvancedFillStatus(previewMessage);
      if (!advancedFillSettings.continuousFill) setAdvancedFillActive(false);
      setError(null);
    } catch (err) {
      if (runId !== advancedFillRunIdRef.current || controller.signal.aborted) return;
      const message = resolveStudioVectorReferenceErrorFromCause(err) ?? (err instanceof Error ? err.message : fillText("둘러싸기 채우기에 실패했어요.", "Fill failed. Draw the loop again."));
      setAdvancedFillStatus(message);
      setError(message);
    } finally {
      if (runId === advancedFillRunIdRef.current) {
        setAdvancedFillBusy(false);
        advancedFillAbortRef.current = null;
      }
    }
  }
}
