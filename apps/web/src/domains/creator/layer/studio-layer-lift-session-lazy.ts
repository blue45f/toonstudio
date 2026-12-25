/**
 * 컷 레이어 분리 세션 팩토리 및 가용성 판정의 지연 진입 경계.
 * 실제 이미지 레이어를 선택하거나 레이어 분리를 실행할 때만 `studio-layer-lift-session`을 동적 로드한다.
 */
import { useEffect, useState } from "react";

import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";
import { closedStudioLayerLiftUiState } from "../project/page-shell-runtime";

import type { StudioLayerLiftDisabledReasonInput } from "./studio-layer-lift-disabled-reason";
import type { StudioLayerLiftSessionContext } from "./studio-layer-lift-session";

export type { StudioLayerLiftDisabledReasonInput };

type StudioLayerLiftSessionModule = typeof import("./studio-layer-lift-session");

const layerLiftSessionLoader = createStudioIntentLazyLoader<StudioLayerLiftSessionModule>(
  () => import("./studio-layer-lift-session"),
);

let loadedSessionModule: StudioLayerLiftSessionModule | null = null;

function resolveFastLayerLiftDisabledReason(
  input: StudioLayerLiftDisabledReasonInput,
): string | null | undefined {
  if (input.workId) {
    return "저장된 팀 원고에 소재를 함께 저장하는 기능은 아직 연결하고 있어요. 지금 베타는 새 로컬 원고에서 쓸 수 있어요.";
  }
  if (input.collaborationDocumentLocked) return input.collaborationLockMessage();
  if (input.activeSurfaceReviewLocked || (input.pageEditLocked && !input.masterEditMode)) {
    return "작업면 검토 잠금을 해제한 뒤 레이어를 복원하세요.";
  }
  if (input.masterEditMode) {
    return "현재 베타는 페이지 이미지 레이어에서만 사용할 수 있어요. 마스터 편집을 종료해 주세요.";
  }
  if (input.timelinePlaying) return "타임라인 재생을 멈춘 뒤 레이어를 복원하세요.";
  if (input.timelapseCapturing) return "타임랩스 캡처가 끝난 뒤 레이어를 복원하세요.";
  if (input.saving) return "저장이 끝난 뒤 레이어를 복원하세요.";
  if (input.selectedIds.length === 0) return "레이어로 분리할 이미지 하나를 선택해 주세요.";
  return undefined;
}

/**
 * 잠금·재생·저장·미선택 게이트는 동기 리프로 즉시 답하고, 실제 이미지 선택 시에만
 * 기존 지연 청크(`studio-layer-lift-session`)를 재사용해 상세 가용성·지문 검사를 로드한다.
 */
export function useStudioLayerLiftDisabledReason(
  input: StudioLayerLiftDisabledReasonInput,
): string | null {
  const fastReason = resolveFastLayerLiftDisabledReason(input);
  const [sessionMod, setSessionMod] = useState<StudioLayerLiftSessionModule | null>(
    () => loadedSessionModule,
  );
  const needsDetailedCheck = fastReason === undefined;

  useEffect(() => {
    if (!needsDetailedCheck || sessionMod !== null) return;
    let active = true;
    void layerLiftSessionLoader.load().then(
      (mod) => {
        loadedSessionModule = mod;
        if (active) setSessionMod(mod);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [needsDetailedCheck, sessionMod]);

  if (fastReason !== undefined) return fastReason;
  return sessionMod
    ? sessionMod.resolveStudioLayerLiftDisabledReason(input)
    : "컷 레이어 분리 도구를 준비하고 있어요. 잠시 후 다시 시도해 주세요.";
}

export function createStudioLayerLiftSessionLazy(
  ctx: StudioLayerLiftSessionContext,
  disabledReasonInput?: StudioLayerLiftDisabledReasonInput,
) {
  function closeStudioLayerLift() {
    ctx.studioLayerLiftRunIdRef.current += 1;
    ctx.studioLayerLiftAbortRef.current?.abort();
    ctx.studioLayerLiftAbortRef.current = null;
    ctx.studioLayerLiftRegistryRef.current?.invalidate();
    const previous = ctx.studioLayerLiftPreviewResourceRef.current;
    if (previous) {
      ctx.studioLayerLiftPreviewResourceRef.current = null;
      previous.revoke();
    }
    ctx.setStudioLayerLiftUi(closedStudioLayerLiftUiState());
  }

  return {
    applyStudioLayerLift: async () =>
      (await layerLiftSessionLoader.load()).createStudioLayerLiftSession(ctx).applyStudioLayerLift(),
    closeStudioLayerLift,
    correctStudioLayerLift: async (stroke: Parameters<ReturnType<StudioLayerLiftSessionModule["createStudioLayerLiftSession"]>["correctStudioLayerLift"]>[0]) =>
      (await layerLiftSessionLoader.load()).createStudioLayerLiftSession(ctx).correctStudioLayerLift(stroke),
    openStudioLayerLift: () => {
      const runId = ctx.studioLayerLiftRunIdRef.current;
      const expectedSelectedId = ctx.selectedIdRef.current;
      void layerLiftSessionLoader.load().then(
        (mod) => {
          loadedSessionModule = mod;
          if (
            !ctx.editorMountedRef.current
            || ctx.studioLayerLiftRunIdRef.current !== runId
            || ctx.selectedIdRef.current !== expectedSelectedId
          ) {
            return;
          }
          const resolvedCtx = disabledReasonInput
            ? {
                ...ctx,
                studioLayerLiftDisabledReason: mod.resolveStudioLayerLiftDisabledReason({
                  ...disabledReasonInput,
                  elements: ctx.activeElementsRef.current,
                  groups: ctx.activeGroupsRef.current,
                  selectedIds: ctx.selectedIdRef.current ? [ctx.selectedIdRef.current] : [],
                  masterEditMode: ctx.masterEditModeRef.current,
                }),
              }
            : ctx;
          mod.createStudioLayerLiftSession(resolvedCtx).openStudioLayerLift();
        },
        () => {
          if (ctx.editorMountedRef.current && ctx.studioLayerLiftRunIdRef.current === runId) {
            ctx.setError("컷 레이어 분리 도구를 불러오지 못했어요. 다시 시도해 주세요.");
          }
        },
      );
    },
    runStudioLayerLiftAnalysis: async (
      sourceId: string,
      options: Parameters<ReturnType<StudioLayerLiftSessionModule["createStudioLayerLiftSession"]>["runStudioLayerLiftAnalysis"]>[1],
    ) =>
      (await layerLiftSessionLoader.load())
        .createStudioLayerLiftSession(ctx)
        .runStudioLayerLiftAnalysis(sourceId, options),
  };
}
