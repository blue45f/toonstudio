/*
 * 3D 배경 렌더 이미지를 캔버스 요소로 적용하는 삽입 어댑터.
 * StudioCuttoonEditorHost에서 추출한 어댑터 — 호스트가 상태·핸들러 가방을 넘기고,
 * 이 모듈은 그 가방에만 의존한다(추출 전 클로저와 동일 의미).
 */
import { planStudioBg3dLtDetachComposite, planStudioBg3dLtDrawingAssist, planStudioBg3dRealtimeMergedApply, planStudioBg3dSharedCharacterVisibility, planStudioBg3dSharedStageMutation, resolveStudioBg3dCapturedCharacterPlacements, resolveStudioBg3dLinkedRenderState, resolveStudioBg3dLtLinkedScene } from "../bg3d/studio-bg3d-lt-apply";
import { preserveStudioBg3dSixPassArtistLayers, preserveStudioBg3dSixPassArtistGroups } from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-recapture";
import { planStudioBg3dLtLayers } from "../bg3d/studio-bg3d-lt-layer-plan";
import { attachStudioBg3dMagicFilterMaskToLtPlan } from "../bg3d/studio-bg3d-magic-layer-attach";
import type { StudioBg3dSixPassBundleManifest, StudioBg3dSixPassBundleState } from "@toonstudio/contracts/studio-bg3d-six-pass-bundle";
import type { StudioBg3dSceneDocument } from "../contracts/studio-bg3d-scene-document";
import { expectStudioRasterImagePresentation } from "../render/studio-raster-image-presentation";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import { mapStudioBg3dPerspectiveGuidesToAnchor } from "../contracts/studio-3d-insert-controller";
import { canReopenStudioScene3dLayers } from "../contracts/studio-scene3d-linked-layer-source";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { uid } from "../workspace/studio-id";
import { describeStudioBg3dCutCopy, describeStudioBg3dInsertion, placeStudioBg3dImage, planStudioBg3dInsertion } from "../bg3d/studio-bg3d-cut-placement";
import { isEffectivelyLocked } from "../layer/layers";
import { commitStudioLinked3dPreparedPass, prepareStudioLinked3dLinePass } from "../workspace/linked-3d-pass-transaction";
import { detachStudioLinked3dCorrections, materializeStudioLinked3dLinePassLocator, removeStudioLinked3dRenderLinks, upsertStudioLinked3dRenderLink } from "../workspace/linked-3d-render-document";
import { resolveStudioBg3dDetachError, resolveStudioBg3dLtLayerPlanError, resolveStudioBg3dSnapshotChangedError, resolveStudioShared3dVisibilityError } from "../status-i18n/studio-producer-error-i18n-bg3d-lt";
import { studioCutVrmDocumentScope, studioTeamCutVrmDocumentScope } from "../workspace/shared-3d-scene-runtime";
import { studioShared3dStageEntryAsDocument } from "../workspace/shared-3d-stage-collection";

// The host is a mutable runtime bag by design; keep the dynamic seam isolated to this adapter.
type StudioBg3dInsertHost = Record<string, unknown>;

export function bindStudioBg3dRenderedImage(h: StudioBg3dInsertHost) {
  // This adapter intentionally preserves the host's runtime bag typing across the extraction seam.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const host = h as Record<string, any>;
  const {
    setError,
    setStatusNotice,
    elementById,
    groups: sourceGroups,
    patchEl,
    canvasW,
    canvasH: sourceHeight,
    addEl,
    isRealtimeTeamSession,
    scopedWriteRuntime, workId, canStoreLocalVrmCut, cutDocumentKey,
    elements: sourceElements,
    activePage,
    bg3dDccSourceRef,
    commit,
    setSelectedId,
    setTool,
    announceDrawingShortcut,
    masterEditMode,
    pageEditLocked,
    currentStudioDrawingAssistDocument,
    bg3dDccShotMappingsRef,
    bg3dMutationTicketRef,
    canApplyStudioMutation,
    currentPageIdRef,
    authorizedWorkAssetScopeId,
    studioAuthUserId,
    studioCrdtDocumentRef,
    studioCrdtSceneRuntimeRef,
    studioCrdtOperationSyncReady,
    collaborationDocumentLocked,
    studioFilterMaskPublicationClockRef,
    studioFilterMaskPublicationGenerationRef,
    queueStudioBg3dMagicFilterMaskPublication,
    collaborationAccessRef,
    setDrawingAssistPreview,
  } = host;
  return async function applyBg3dRenderedImage(
    result: StudioBackground3DInsertResult,
    targetElementId?: string
  ): Promise<boolean> {
    setError(null);
    setStatusNotice(null);
    const sixPass = !!result.bg3dScene.output.sixPassLt;
    const originalTargetId = targetElementId;
    const cutTicket = bg3dMutationTicketRef?.current ?? null;
    // 캡처와 CAS 저장은 원고 편집보다 늦게 끝날 수 있다. 계획에 쓴 페이지에서만 결과를 반영한다.
    const snapshotIsCurrent = () => Boolean(cutTicket && bg3dMutationTicketRef?.current === cutTicket && canApplyStudioMutation?.(cutTicket)
      && currentPageIdRef?.current === activePage?.id && host.activeElementsRef?.current === sourceElements && host.readCurrentPage?.() === activePage);
    const cutAccessCurrent = () => Boolean(snapshotIsCurrent() && !masterEditMode && !collaborationDocumentLocked && !pageEditLocked
      && (workId ? studioAuthUserId && workId === authorizedWorkAssetScopeId && studioCrdtOperationSyncReady
        : canStoreLocalVrmCut?.() && !scopedWriteRuntime?.authority && !authorizedWorkAssetScopeId));
    const request = result.cutCopy;
    const canCopy = () => !workId && !bg3dDccSourceRef?.current && cutAccessCurrent()
      && sourceElements === activePage.elements && sourceHeight === activePage.canvasH;
    let copy: Awaited<ReturnType<typeof import("../bg3d/studio-bg3d-panel-copy").planStudioBg3dCutCopy>> = null;
    if ("cutCopy" in result) {
      if (!request || !canCopy()) {
        setError("다른 컷에 복사할 수 있는 개인 원고인지 확인해 주세요.");
        return false;
      }
      const { planStudioBg3dCutCopy } = await import("../bg3d/studio-bg3d-panel-copy");
      const planned = canCopy() && bg3dMutationTicketRef?.current === cutTicket
        ? await planStudioBg3dCutCopy(activePage, targetElementId, result) : null;
      copy = canCopy() && bg3dMutationTicketRef?.current === cutTicket ? planned : null;
      if (!copy) {
        setError("원본과 빈 컷, 연결된 인물을 확인할 수 없어 원고에 넣지 않았어요.");
        return false;
      }
      result = copy.render;
      targetElementId = undefined;
    }
    const elements: El[] = copy?.elements ?? sourceElements;
    const groups: NonNullable<PageState["groups"]> = copy?.groups ?? sourceGroups;
    const canvasH: number = copy?.canvasH ?? sourceHeight;
    const pageSize = canvasH === sourceHeight ? {} : { canvasH };
    const canReopen = (bundleId: string, layers: readonly El[], shared3dStage: PageState["shared3dStage"],
      linked3dRender: PageState["linked3dRender"]) => {
      if (!shared3dStage) return false;
      if (!linked3dRender) return true;
      return canReopenStudioScene3dLayers({
        elements: layers, shared3dStage, linked3dRender, firstLink: !activePage.linked3dRender,
        bundleIds: request ? [request.source.bundleId, bundleId] : [bundleId],
      });
    };
    const showCopy = () => {
      if (!copy) return;
      host.revealInsertedCut?.(copy.bounds);
      setStatusNotice(describeStudioBg3dCutCopy(request?.frameId === null, !!result.linkedCharacterCapture?.elementIds.length));
    };
    // 새로 넣을 때만 자리를 정한다. 이미 넣은 배경을 고치면 작가가 옮겨 둔 자리를 지킨다.
    const insertion = copy?.insertion ?? (targetElementId || !host.nextAssetInsertionPlacement ? undefined
      : planStudioBg3dInsertion(host.selected, elements, groups, host.nextAssetInsertionPlacement));
    const pinnedVrm = result.bg3dScene.pinnedVersionedCut?.source.linkedVrm;
    if (pinnedVrm) {
      const expectedCastScope = workId ? studioTeamCutVrmDocumentScope(workId, activePage.id) : studioCutVrmDocumentScope(cutDocumentKey, activePage.id);
      if (pinnedVrm.documentScope !== expectedCastScope) {
        setError("고정한 VRM 컷과 현재 원고·페이지가 달라 적용하지 않았어요.");
        return false;
      }
    }
    if (pinnedVrm && workId && !sixPass) {
      const ticket = bg3dMutationTicketRef?.current ?? null;
      const current = () => Boolean(ticket && bg3dMutationTicketRef?.current === ticket && canApplyStudioMutation?.(ticket)
        && currentPageIdRef?.current === activePage?.id && studioAuthUserId && authorizedWorkAssetScopeId === workId
        && studioCrdtOperationSyncReady && !collaborationDocumentLocked && !pageEditLocked && !masterEditMode);
      if (!current()) { setError("작품 편집 권한과 원고 동기화를 확인한 뒤 팀 컷을 저장하세요."); return false; }
      const previous = targetElementId ? elementById.get(targetElementId) : undefined;
      if (targetElementId && (previous?.type !== "image" || isEffectivelyLocked(previous, groups))) { setError("원본 레이어를 찾을 수 없거나 잠겨 있어요."); return false; }
      try {
        const scoped = scopedWriteRuntime?.authority;
        const writeContext = scoped && (!scoped.snapshot?.fullEdit || scoped.mappedFullEdit) ? scoped.purposeContext() : undefined;
        const { publishTeamVrmCutLayer } = await import("../scene-3d/core-runtime/studio-team-vrm-cut-publish");
        const added = await publishTeamVrmCutLayer({ workId, pageId: activePage.id, session: ticket, canvasWidth: canvasW, canvasHeight: canvasH,
          current, existing: id => host.activeElementsRef.current.find((el: { id: string }) => el.id === id), add: addEl, result, writeContext, previous,
          // 저장을 다시 시도할 때 같은 레이어로 알아보도록, 컷을 고르지 않았으면 화면 위치와 상관없이 페이지 가운데에 둔다.
          place: insertion?.cut && (image => placeStudioBg3dImage(image, result, insertion, elements)) });
        if (added) setStatusNotice(["모델과 채색을 작품에 저장하고 고정 컷 레이어를 추가했어요.", describeStudioBg3dInsertion(insertion, false)].filter(Boolean).join(" "));
        return added;
      } catch (cause) {
        const error = cause instanceof Error ? cause : new Error("팀 컷을 저장하지 못했어요. 권한과 연결을 확인하고 다시 시도하세요.");
        setError(error.message);
        throw error;
      }
    }
    if (pinnedVrm && sixPass) {
      const previous = targetElementId ? elementById.get(targetElementId) : undefined;
      if (!cutAccessCurrent() || (targetElementId && (previous?.type !== "image" || isEffectivelyLocked(previous, groups)))) {
        setError("고정 컷을 저장할 원고의 편집 권한과 레이어 잠금을 확인하세요."); return false;
      }
      try {
        const { assertStudioFrozenSixPassResult } = await import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-vrm-source");
        assertStudioFrozenSixPassResult(result);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "고정 배우의 6패스를 확인하지 못했어요."); return false; }
      // 컬러 원본에서 분리 패스를 만들 때에는 원래 레이어와 불변 서버 앵커를 보존한다.
      if (previous && !previous.bg3dLtBundleReference) targetElementId = undefined;
    }
    if (pinnedVrm && !sixPass && (!canStoreLocalVrmCut?.() || workId || scopedWriteRuntime?.authority || authorizedWorkAssetScopeId)) {
      setError("고정 컷을 저장할 수 있는 개인 원고나 편집 권한이 있는 작품을 열어 주세요.");
      return false;
    }
    if (sixPass && (masterEditMode || result.bg3dScene.attachments.length || result.bg3dScene.nodes.some((node) => node.kind !== "primitive"))) {
      setError("6패스 묶음 v1은 일반 원고의 기본 도형 장면을 지원해요. 문서 마스터와 외부 모델 원본은 아직 지원하지 않아요.");
      return false;
    }
    const canCommitSnapshot = () => {
      if (copy ? canCopy() : snapshotIsCurrent()) return true;
      setError(resolveStudioBg3dSnapshotChangedError());
      return false;
    };
    if (!canCommitSnapshot()) return false;
    let nativeState: StudioBg3dSixPassBundleState | undefined = activePage.bg3dLtBundles;
    let previousBundle = targetElementId ? nativeState?.bundles.find((bundle) => bundle.bundleId === elementById.get(targetElementId)?.bg3dLtBundleId) : undefined;
    if (previousBundle && (!sixPass || result.sharedStageMutation?.kind === "unlink")) {
      setError("봉인된 6패스 묶음의 일반 LT 전환·연결 해제는 아직 지원하지 않아요. 원본을 유지한 정적 이미지 복사본을 사용해 주세요.");
      return false;
    }
    const anchorLayer = result.layers.at(-1);
    if (!anchorLayer) {
      setError("삽입할 3D LT 레이어가 없어요.");
      return false;
    }
    /**
     * 문서 마스터용 자기완결 이미지 레이어. 마스터에는 분리 번들을 담을 그룹도 페이지별 Shared
     * Stage도 없으므로 래스터와 장면 원본만 남긴다. 실시간 페이지는 아래의 별도 원자 계획에서
     * 같은 병합 레이어에 안정적인 배경 앵커와 Shared Stage를 함께 결박한다.
     */
    function materializeBg3dMergedComposite(magicMaskMessage: string): boolean {
      if (result.magicFilterMask) {
        setError(magicMaskMessage);
        return false;
      }
      if (targetElementId) {
        const target = elementById.get(targetElementId);
        if (!target || target.type !== "image") {
          setError("다시 적용할 3D 배경 이미지를 찾지 못했어요.");
          return false;
        }
        if (isEffectivelyLocked(target, groups)) {
          setError("잠긴 레이어예요. 레이어 잠금을 해제한 뒤 3D 장면을 다시 적용해 주세요.");
          return false;
        }
        if (!patchEl(targetElementId, {
          src: result.compositePngDataUrl,
          height: Math.max(1, Math.round(target.width * (result.height / result.width))),
          bg3dScene: result.bg3dScene,
          bg3dLtBundleId: undefined,
          bg3dLtRole: undefined,
          bg3dLtRenderMode: undefined,
          name: target.name ?? "3D LT 배경 · 병합",
        })) return false;
        // Match the other destructive raster replacements: browser verification must be able to
        // distinguish a successful document commit from the exact new PNG reaching the visible
        // Konva layer. The probe is absent in production, so this is otherwise a no-op.
        expectStudioRasterImagePresentation({
          elementId: targetElementId,
          src: result.compositePngDataUrl,
        });
        return true;
      }
      const mergedImage = placeStudioBg3dImage({ id: uid(), src: result.compositePngDataUrl, canvasWidth: canvasW, canvasHeight: canvasH }, result, insertion, elements);
      if (!addEl({
        ...mergedImage,
        name: "3D LT 배경 · 병합",
        bg3dScene: result.bg3dScene,
      })) return false;
      expectStudioRasterImagePresentation({
        elementId: mergedImage.id,
        src: result.compositePngDataUrl,
      });
      setStatusNotice(describeStudioBg3dInsertion(insertion, false));
      return true;
    }

    if (pinnedVrm && !sixPass) {
      if (targetElementId && elementById.get(targetElementId)?.bg3dLtBundleId) {
        setError("고정 VRM을 기존 분리 레이어 묶음에 덮어쓸 수 없어요. 원고에서 새 배경으로 열어 컬러 레이어로 보관하세요.");
        return false;
      }
      return materializeBg3dMergedComposite("고정 VRM 컬러 레이어에는 매직 마스크를 함께 저장할 수 없어요.");
    }
    // 6패스는 봉인된 분리 본문 경로를 사용하고, 일반 LT의 기존 병합 동작을 유지한다.
    const localId = copy ? originalTargetId : targetElementId;
    const localTarget = localId ? elementById.get(localId) : undefined;
    const keepLocalPasses = isRealtimeTeamSession && !sixPass && !masterEditMode && !workId
      && localTarget?.type === "image" && localTarget.bg3dLtRenderMode === "separated"
      && result.sharedStageMutation?.kind !== "unlink" && canStoreLocalVrmCut?.() === true;
    const detachComposite = !masterEditMode && result.materialization?.kind === "detached-editable-composite";
    if (isRealtimeTeamSession && !sixPass && !keepLocalPasses && !detachComposite) {
      const realtimePlan = planStudioBg3dRealtimeMergedApply({
        result,
        elements,
        groups,
        shared3dStage: activePage.shared3dStage,
        targetElementId,
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        newElementId: uid(),
        allocatedBundleId: uid(),
        allocatedGroupId: uid(),
        dccSource: bg3dDccSourceRef.current,
        insertion,
      });
      if (!realtimePlan.ok) {
        setError("code" in realtimePlan
          ? realtimePlan.code === "captureReceiptInvalid" || realtimePlan.code === "capturedLayerChanged"
            ? resolveStudioShared3dVisibilityError({ code: realtimePlan.code, params: realtimePlan.params })
            : resolveStudioBg3dLtLayerPlanError({ ok: false, code: realtimePlan.code, params: realtimePlan.params })
          : realtimePlan.message);
        return false;
      }
      if (copy && (realtimePlan.hiddenElementIds.length || realtimePlan.restoredElementIds.length)) {
        setError("인물의 원래 표시 상태가 바뀌어 복사하지 않았어요.");
        return false;
      }
      if (copy && !canReopen(realtimePlan.bundleId, realtimePlan.nextElements,
        realtimePlan.nextShared3dStage, activePage.linked3dRender)) {
        setError("원본과 복사본을 함께 다시 열 수 없어 원고에 넣지 않았어요.");
        return false;
      }
      if (!commit([...realtimePlan.nextElements], {
        ...pageSize,
        groups: [...realtimePlan.nextGroups],
        shared3dStage: realtimePlan.nextShared3dStage,
      })) return false;
      setSelectedId(realtimePlan.anchorElementId);
      setTool("select");
      expectStudioRasterImagePresentation({
        elementId: realtimePlan.anchorElementId,
        src: result.compositePngDataUrl,
      });
      if (copy) { showCopy(); return true; }
      const sharedStageNotice = realtimePlan.sharedStageMutationKind === "unlink"
        ? " 캐릭터 공유 연결은 해제했어요."
        : realtimePlan.hiddenElementIds.length > 0
          ? ` 캐릭터 ${realtimePlan.hiddenElementIds.length}명과의 공유 연결도 함께 저장했어요.`
          : " 배경 전용 공유 장면으로 저장했어요.";
      setStatusNotice(
        `실시간 공동 편집이라 컬러·톤·선화를 한 레이어로 합쳐 추가했어요. 3D 장면 원본은 그대로 남아 다시 편집할 수 있어요.${sharedStageNotice}${insertion?.cut ? ` ${describeStudioBg3dInsertion(insertion)}` : ""}`,
      );
      if (realtimePlan.restoredElementIds.length > 0) {
        announceDrawingShortcut(
          `공유 캐릭터 원본 ${realtimePlan.restoredElementIds.length}명 복원`,
        );
      } else if (realtimePlan.hiddenElementIds.length > 0) {
        announceDrawingShortcut(
          `공유 캐릭터 ${realtimePlan.hiddenElementIds.length}명 합성 · 원본 레이어는 숨김 상태로 보존`,
        );
      }
      return true;
    }

    // 문서 마스터는 의도적으로 그룹을 지원하지 않는다. 이 표면에서는 분리 레이어를 거짓으로
    // 그룹화하지 않고 같은 LT 결과의 투명 합성 PNG를 사용하며, 장면 원본은 계속 재편집 가능하다.
    if (masterEditMode) {
      return materializeBg3dMergedComposite(
        "매직 레이어 마스크는 일반 페이지의 분리된 컬러·톤 레이어에서만 안전하게 만들 수 있어요. 문서 마스터를 닫고 새 3D 배경으로 추가해 주세요.",
      );
    }

    const linkedSceneResolution = resolveStudioBg3dLtLinkedScene({
      activePage,
      result,
      targetElementId,
      dccSource: bg3dDccSourceRef.current,
    });
    if (!linkedSceneResolution.ok) {
      setError(linkedSceneResolution.message);
      return false;
    }
    const { linkedScene, renderResult } = linkedSceneResolution;

    if (targetElementId && renderResult.magicFilterMask) {
      setError(
        "매직 레이어 마스크는 기존 3D 배경 업데이트에 합성하지 않아요. 새 3D 배경으로 추가해 주세요.",
      );
      return false;
    }

    let restoredManifests: readonly StudioBg3dSixPassBundleManifest[] = [];
    const recoveryTarget = targetElementId ? elementById.get(targetElementId) : undefined;
    if (sixPass && authorizedWorkAssetScopeId && recoveryTarget?.type === "image" && recoveryTarget.bg3dLtBundleId && recoveryTarget.groupId) {
      try {
        const [bundleModule, lineModule, api] = await Promise.all([
          import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-product-authority"),
          import("../workspace/linked-3d-pass-product-authority"), import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-api"),
        ]);
        const [authority, lineAuthority] = await Promise.all([bundleModule.acquireStudioBg3dSixPassBundleProductAuthority(), lineModule.acquireStudioLinked3dPassProductAuthority()]);
        const recovered = await api.recoverStudioBg3dSixPassRemoteBundleState({ workId: authorizedWorkAssetScopeId,
          pageId: activePage.id, bundleId: recoveryTarget.bg3dLtBundleId, groupId: recoveryTarget.groupId,
          previousState: nativeState, elements, authority, lineAuthority });
        nativeState = recovered.state; restoredManifests = recovered.restoredManifests;
        previousBundle = nativeState?.bundles.find(({ bundleId }) => bundleId === recoveryTarget.bg3dLtBundleId);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "이전 6패스 봉인 원본을 복구하지 못해 원고를 변경하지 않았어요.");
        return false;
      }
    }

    const template = placeStudioBg3dImage({ id: uid(), src: anchorLayer.pngDataUrl, canvasWidth: canvasW, canvasHeight: canvasH }, renderResult, insertion, elements);
    const previousManifest = previousBundle?.revisions.find((revision: { renderRevisionId: string }) => revision.renderRevisionId === previousBundle.activeRevisionId) ?? restoredManifests.at(-1);
    const cutRevisionKey = pinnedVrm && sixPass && workId
      ? await (await import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-vrm-source")).studioFrozenSixPassRevisionKey(result,
          { workId, pageId: activePage.id, targetId: originalTargetId, parent: previousManifest?.renderRevisionId })
      : undefined;
    if (cutRevisionKey && !cutAccessCurrent()) { setError("원고나 편집 권한이 바뀌어 저장을 중단했어요."); return false; }
    if (cutRevisionKey && !targetElementId) {
      const published = nativeState?.bundles.find(bundle => bundle.bundleId === cutRevisionKey && bundle.revisions.some(rev => rev.renderRevisionId === cutRevisionKey));
      if (published) { setSelectedId(published.revisions[0].anchorElementId); setStatusNotice("이 고정 컷의 6패스를 이미 원고에 저장했어요."); return true; }
    }
    const plan = planStudioBg3dLtLayers<El, StudioBg3dSceneDocument>({
      elements,
      groups,
      render: renderResult,
      targetElementId,
      pageLocked: pageEditLocked,
      allocations: {
        bundleId: cutRevisionKey ?? uid(),
        groupId: cutRevisionKey ? `${cutRevisionKey}-group` : uid(),
        elementIds: {
          color: uid(),
          tone: uid(),
          shadow: uid(),
          depth: uid(),
          "texture-line": uid(),
          "main-line": uid(),
          ...(cutRevisionKey ? Object.fromEntries(renderResult.layers.map(layer => [layer.role, `${cutRevisionKey}-${layer.role}`])) : {}),
          ...(previousManifest ? Object.fromEntries(previousManifest.layers.map((layer: { role: string; elementId: string }) => [layer.role, layer.elementId])) : {}),
        },
      },
      newElementTemplate: template,
      insertAt: insertion?.at,
    });
    if (!plan.ok) {
      setError(resolveStudioBg3dLtLayerPlanError(plan));
      return false;
    }
    const detachResolution = planStudioBg3dLtDetachComposite({
      renderResult,
      plan,
      targetElementId,
      pageLocked: pageEditLocked,
    });
    if (!detachResolution.ok) {
      setError("code" in detachResolution ? resolveStudioBg3dDetachError(detachResolution) : detachResolution.message);
      return false;
    }
    const { detachEditableComposite, detachPlan } = detachResolution;
    const magicAttachment = detachPlan?.ok
      ? {
          ok: true as const,
          applied: false as const,
          targetElementId: null,
          nextElements: detachPlan.nextElements,
        }
      : attachStudioBg3dMagicFilterMaskToLtPlan({
          plan,
          insertResult: renderResult,
        });
    if (!magicAttachment.ok) {
      setError(magicAttachment.message);
      return false;
    }
    const plannedGroups = detachPlan?.ok ? detachPlan.nextGroups : plan.nextGroups;
    const materializedGroups = previousBundle ? preserveStudioBg3dSixPassArtistGroups(plannedGroups, groups, plan.groupId) : plannedGroups;
    const capturedPlacements = resolveStudioBg3dCapturedCharacterPlacements({ renderResult });
    if (!capturedPlacements.ok) {
      setError(capturedPlacements.message);
      return false;
    }
    const { capturedCharacterElementIds, capturedCharacterPlacements } = capturedPlacements;
    const visibilityResolution = planStudioBg3dSharedCharacterVisibility({
      shared3dStage: activePage.shared3dStage,
      elements: magicAttachment.nextElements,
      capturedCharacterElementIds,
      groups,
    });
    if (!visibilityResolution.ok) {
      setError("code" in visibilityResolution ? resolveStudioShared3dVisibilityError(visibilityResolution) : visibilityResolution.message);
      return false;
    }
    const { currentStageCollection, sharedCharacterVisibility } = visibilityResolution;
    let nextElements = previousBundle ? preserveStudioBg3dSixPassArtistLayers(sharedCharacterVisibility.nextElements, elements, plan.bundleId) : [...sharedCharacterVisibility.nextElements];
    const anchor = nextElements.find((element) => element.id === plan.anchorElementId);
    const mappedGuides = anchor?.type === "image"
      ? mapStudioBg3dPerspectiveGuidesToAnchor(renderResult.perspectiveGuides, anchor)
      : [];
    // 원고 전체에 쓰는 투시 자는 원래 컷에 맞춘 상태로 남긴다.
    const nextDrawingAssist = copy ? null : planStudioBg3dLtDrawingAssist({
      mappedGuides,
      activePageId: activePage.id,
      currentStudioDrawingAssistDocument,
    });
    const stageMutationResolution = planStudioBg3dSharedStageMutation({
      currentStageCollection,
      bundleId: plan.bundleId,
      requestedMutationKind: renderResult.sharedStageMutation?.kind,
      nextElements,
      capturedCharacterElementIds,
      capturedCharacterPlacements,
      hiddenElementIds: sharedCharacterVisibility.hiddenElementIds,
      dccSource: bg3dDccSourceRef.current,
    });
    if (!stageMutationResolution.ok) {
      setError(stageMutationResolution.message);
      return false;
    }
    const { sharedStageMutationKind, stageMutation } = stageMutationResolution;
    if (copy && (sharedCharacterVisibility.hiddenElementIds.length || stageMutation.restoredElementIds.length)) {
      setError("인물의 원래 표시 상태가 바뀌어 복사하지 않았어요.");
      return false;
    }
    nextElements = [...stageMutation.nextElements];
    const linkedRenderResolution = resolveStudioBg3dLinkedRenderState({
      linked3dRender: activePage.linked3dRender,
      activeShotId: linkedScene.activeShotId,
      dccShotMappings: bg3dDccShotMappingsRef.current,
    });
    if (!linkedRenderResolution.ok) {
      setError(linkedRenderResolution.message);
      return false;
    }
    const { currentLinkedRender, sourceShotId } = linkedRenderResolution;
    if (sharedStageMutationKind === "unlink") {
      const detachedElements = detachStudioLinked3dCorrections(nextElements, [plan.bundleId]);
      if (!detachedElements) {
        setError("연결 해제할 artist correction provenance가 손상되어 적용하지 않았어요.");
        return false;
      }
      nextElements = detachedElements;
      const nextLinkedRender = removeStudioLinked3dRenderLinks(
        currentLinkedRender,
        [plan.bundleId],
      );
      if (nextLinkedRender === null || !commit(nextElements, {
        ...pageSize,
        groups: materializedGroups,
        shared3dStage: stageMutation.nextState,
        linked3dRender: nextLinkedRender,
        ...(nextDrawingAssist ? { drawingAssist: nextDrawingAssist } : {}),
      })) return false;
    } else if (!renderResult.layers.some(({ role }) => role === "main-line")) {
      // Tone/color-only LT output has no canonical line raster to persist. Preserve the visible
      // DrawEls, but explicitly detach their retired 3D provenance before removing the sidecar.
      const detachedElements = detachStudioLinked3dCorrections(nextElements, [plan.bundleId]);
      if (!detachedElements) {
        setError("line pass에서 분리할 artist correction provenance가 손상되어 적용하지 않았어요.");
        return false;
      }
      nextElements = detachedElements;
      const nextLinkedRender = removeStudioLinked3dRenderLinks(
        currentLinkedRender,
        [plan.bundleId],
      );
      // 단색 면만 담으면 선을 켜도 잉크가 없을 수 있다. 다른 선화가 남는 원고는 현재 컷도 연결 검사를 거친다.
      const { line } = linkedScene.output;
      if ((copy || nextLinkedRender) && line.enabled && line.strength > 0) {
        setError("지금 구도에 보이는 선이 없어요. 선을 끄거나 구도를 바꿔 다시 찍어 주세요.");
        return false;
      }
      if (nextLinkedRender === null || !canReopen(plan.bundleId, nextElements, stageMutation.nextState, nextLinkedRender)) {
        setError("채색 컷의 연결을 다시 열 수 없어 원고에 넣지 않았어요.");
        return false;
      }
      if (!commit(nextElements, {
        ...pageSize,
        groups: materializedGroups,
        shared3dStage: stageMutation.nextState,
        linked3dRender: nextLinkedRender,
        ...(nextDrawingAssist ? { drawingAssist: nextDrawingAssist } : {}),
      })) return false;
    } else {
      const linkedStage = studioShared3dStageEntryAsDocument(
        stageMutation.nextState,
        plan.bundleId,
      );
      if (!linkedStage) {
        setError("canonical 3D Stage revision을 찾지 못해 line pass를 저장하지 않았어요.");
        return false;
      }
      try {
        const { acquireStudioLinked3dPassProductAuthority } = await import("../workspace/linked-3d-pass-product-authority"
        );
        const authority = await acquireStudioLinked3dPassProductAuthority();
        const previousPass = currentLinkedRender?.links.find(
          ({ bundleId }) => bundleId === plan.bundleId,
        )?.passRevision;
        let prepared = await prepareStudioLinked3dLinePass({
          authority,
          sourceHash: linkedStage.background.sourceHash,
          scene: linkedScene,
          layers: renderResult.layers,
          previous: previousPass,
        });
        let durableElements = materializeStudioLinked3dLinePassLocator(
          nextElements,
          plan.bundleId,
          prepared.descriptor,
        );
        if (!durableElements) {
          setError("canonical line pass를 실제 Canvas main-line 레이어에 결박하지 못했어요.");
          return false;
        }
        let bundleState = nativeState;
        let sealBundle: ((nextPage: PageState) => Promise<void>) | undefined;
        let commitBundle = (apply: () => Promise<boolean>): Promise<boolean> => apply();
        if (sixPass) {
          const [{ acquireStudioBg3dSixPassBundleProductAuthority }, transaction] = await Promise.all([
            import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-product-authority"), import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-transaction"),
          ]);
          const bundleAuthority = await acquireStudioBg3dSixPassBundleProductAuthority();
          const scoped = scopedWriteRuntime?.authority;
          const writeContext = scoped && (!scoped.snapshot?.fullEdit || scoped.mappedFullEdit) ? scoped.purposeContext() : undefined;
          const source = pinnedVrm && workId ? await (await import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-vrm-source")).sealStudioSixPassVrmSource({
            workId, pageId: activePage.id, result, current: cutAccessCurrent, writeContext,
            previous: previousManifest?.version === 2 ? previousManifest.workVrmCut : originalTargetId?.startsWith("vrmcut-") ? originalTargetId : undefined,
          }) : undefined;
          const bundle = await transaction.prepareStudioBg3dSixPassBundle({ authority: bundleAuthority, result: renderResult,
            scene: linkedScene, elements: durableElements, pageId: activePage.id, bundleId: plan.bundleId,
            groupId: plan.groupId, anchorElementId: plan.anchorElementId, renderRevisionId: cutRevisionKey ?? uid(), linePassRevision: prepared.descriptor.revision, previousState: nativeState, ...(source ? { workVrmCut: source } : {}) });
          prepared = transaction.alignStudioBg3dSixPassPreparedLinePass(prepared, bundle.manifest, linkedScene);
          sealBundle = async (nextPage) => {
            await transaction.preflightStudioBg3dSixPassPageCommit({ document: studioCrdtDocumentRef?.current ?? null,
              pages: [activePage], nextPage });
            if (authorizedWorkAssetScopeId) {
              const api = await import("../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-api");
              await api.sealStudioBg3dSixPassRemoteBundle({ workId: authorizedWorkAssetScopeId, prepared: bundle, authority: bundleAuthority, writeContext,
                current: pinnedVrm ? cutAccessCurrent : snapshotIsCurrent, signal: result.cutWorkSignal });
            }
          };
          durableElements = bundle.elements; bundleState = bundle.state;
          commitBundle = (apply) => transaction.commitStudioBg3dSixPassPreparedBundle({ authority: bundleAuthority, prepared: bundle, restoredManifests, apply });
        }
        const nextLinkedRender = upsertStudioLinked3dRenderLink({
          value: currentLinkedRender,
          bundleId: plan.bundleId,
          shotId: linkedScene.activeShotId!,
          ...(sourceShotId ? { sourceShotId } : {}),
          passRevision: prepared.descriptor,
          elements: durableElements,
          shared3dStage: stageMutation.nextState!,
        });
        if (!nextLinkedRender) {
          setError("Canvas line pass·3D Shot·artist correction 교차참조를 검증하지 못했어요.");
          return false;
        }
        if ((copy || (!currentLinkedRender && activePage.shared3dStage))
          && !canReopen(plan.bundleId, durableElements, stageMutation.nextState, nextLinkedRender)) {
          setError("기존 컷의 선화 연결을 확인해 주세요. 선이 없는 컷은 선을 끄고 다시 적용해 주세요.");
          return false;
        }
        await sealBundle?.({ ...activePage, elements: durableElements, bg3dLtBundles: bundleState, groups: materializedGroups,
          shared3dStage: stageMutation.nextState, linked3dRender: nextLinkedRender, ...(nextDrawingAssist ? { drawingAssist: nextDrawingAssist } : {}) });
        const accepted = await commitBundle(() => commitStudioLinked3dPreparedPass({
          authority,
          ownerId: `studio-linked-3d-pass:${activePage.id}:${plan.bundleId}`,
          prepared,
          apply: () => {
            if (keepLocalPasses && !canStoreLocalVrmCut()) {
              throw new Error("공동 편집이 시작되어 분리 레이어를 유지한 채 갱신을 멈췄어요. 원고에서 컷을 다시 확인해 주세요.");
            }
            if (!canCommitSnapshot() || (pinnedVrm && !cutAccessCurrent())) return false;
            // LT layers, Scene/Shot, Stage, correction reapplication/conflict projection, and CAS
            // receipt enter the existing pagesHistory/CRDT bridge as one undoable transition.
            return commit(durableElements, {
              ...pageSize,
              ...(sixPass ? { bg3dLtBundles: bundleState } : {}),
              groups: materializedGroups,
              shared3dStage: stageMutation.nextState,
              linked3dRender: nextLinkedRender,
              ...(nextDrawingAssist ? { drawingAssist: nextDrawingAssist } : {}),
            });
          },
        }));
        if (!accepted) return false;
        nextElements = durableElements;
      } catch (cause) {
        if (pinnedVrm && sixPass) {
          const error = cause instanceof Error ? cause : new Error("고정 컷의 6패스 원본을 저장하지 못했어요.");
          setError(error.message);
          throw error;
        }
        setError(
          cause instanceof Error
            ? `연결형 3D 선화 결과를 이 기기 저장소에 저장하지 못했어요: ${cause.message}`
            : "연결형 3D 선화 결과를 이 기기 저장소에 저장하지 못했어요.",
        );
        return false;
      }
    }
    const magicMask = renderResult.magicFilterMask;
    const magicTarget = magicAttachment.applied
      ? nextElements.find((element) => element.id === magicAttachment.targetElementId)
      : null;
    const rasterWorkId = authorizedWorkAssetScopeId;
    const rasterActorId = studioAuthUserId;
    const rasterDocument = studioCrdtDocumentRef.current;
    const rasterRuntime = studioCrdtSceneRuntimeRef.current;
    if (
      magicAttachment.applied
      && magicMask
      && magicTarget?.type === "image"
      && rasterWorkId
      && rasterActorId
      && rasterDocument
      && rasterRuntime
      && studioCrdtOperationSyncReady
      && !collaborationDocumentLocked
    ) {
      const publicationGeneration = studioFilterMaskPublicationClockRef.current + 1;
      studioFilterMaskPublicationClockRef.current = publicationGeneration;
      studioFilterMaskPublicationGenerationRef.current.set(
        magicAttachment.targetElementId,
        publicationGeneration
      );
      queueStudioBg3dMagicFilterMaskPublication({
        pageId: activePage.id,
        layerId: magicTarget.groupId ?? "page-root",
        targetElementId: magicAttachment.targetElementId,
        mask: magicMask,
        workId: rasterWorkId,
        actorId: rasterActorId,
        document: rasterDocument,
        runtime: rasterRuntime,
        accessGeneration: collaborationAccessRef.current.accessGeneration,
        publicationGeneration,
      });
    }
    if (nextDrawingAssist) {
      setDrawingAssistPreview(null);
    }
    setSelectedId(plan.anchorElementId);
    setTool("select");
    if (copy) showCopy();
    else if (insertion?.cut) setStatusNotice(describeStudioBg3dInsertion(insertion));
    if (detachEditableComposite) {
      announceDrawingShortcut(
        `3D 배경을 한 장으로 정리했어요. 3D 원본은 그대로 두고 캐릭터 원본 ${stageMutation.restoredElementIds.length}명을 되살렸어요`,
      );
    } else if (sharedCharacterVisibility.hiddenElementIds.length > 0) {
      announceDrawingShortcut(
        `공유 캐릭터 ${sharedCharacterVisibility.hiddenElementIds.length}명 합성 · 원본 레이어는 숨김 상태로 보존`,
      );
    }
    return true;
  }
}
