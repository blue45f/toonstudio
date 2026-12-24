/**
 * Editor-side glue for rejected-stroke recovery, kept out of StudioCuttoonEditorHost so the host
 * ratchet keeps shrinking. The host only calls `salvageRejectedStroke` at its three cancellation
 * sites and passes `queueDeferredStrokeCommit`; everything else (restorer registration, fresh-id
 * restore through the ordinary deferred commit, user-facing copy) lives here and is unit-testable
 * without the 30k-line component.
 */

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { getLang, registerI18nEnglishSourceEntries, registerI18nLocaleEntries, translateNow } from "@/shared/lib/i18n";
import { useLayoutEffect, useRef } from "react";

import { uid } from "./studio-id";
import {
  recordStudioRejectedStroke,
  checkpointStudioPendingStroke,
  releaseStudioPendingStrokeCheckpoint,
  activateStudioRejectedStrokeRecovery,
  hydrateStudioRejectedStrokeRecords,
  setStudioRejectedStrokeStorageError,
  setStudioRejectedStrokeRestorer,
  studioStrokeEngineLabel,
  type StudioRejectedStrokeRecord,
  type StudioRejectedStrokeRestorer,
  type StudioRejectedStrokeSalvagePlan,
} from "./rejected-stroke-recovery";
import {
  acquireStudioRejectedStrokeRecoveryRepository,
  studioRejectedStrokeRecoveryScopeKey,
} from "../live/studio-rejected-stroke-recovery-persistence";
import { isStudioLocalDatabaseSoftDegradeError } from "./local-database-ownership";

import type { DrawEl } from "../studio-element-model";
import type { StudioLiveStrokeUnavailableReason } from "../live/studio-live-stroke-render-backend";
import type {
  StudioRejectedStrokeRecoveryRepository,
  StudioRejectedStrokeRecoveryScope,
} from "../live/studio-rejected-stroke-recovery-persistence";

export const STUDIO_GPU_LIVE_INK_PROVIDER_LABEL = "WebGPU 라이브 잉크";

registerI18nLocaleEntries("ko", {
  "studio.strokeRecovery.budgetSalvaged": "이 획이 라이브 미리보기의 처리 한도에 도달해 미리보기를 중단했어요. 보관된 획은 상태 레일의 '획 복구'에서 복구할 수 있어요. 펜을 뗀 뒤 짧은 획으로 나누거나 대칭 수를 줄여 다시 그려 주세요.",
  "studio.strokeRecovery.budgetCancelled": "이 획이 라이브 미리보기의 처리 한도에 도달해 현재 획을 취소했어요. 펜을 뗀 뒤 짧은 획으로 나누거나 대칭 수를 줄여 다시 그려 주세요.",
});
registerI18nEnglishSourceEntries({
  "studio.strokeRecovery.budgetSalvaged": "This stroke reached the live preview limit, so its preview was stopped. The retained stroke is available in Stroke Recovery on the status rail. Lift the pen, then draw shorter strokes or reduce the symmetry count.",
  "studio.strokeRecovery.budgetCancelled": "This stroke reached the live preview limit and was cancelled. Lift the pen, then draw shorter strokes or reduce the symmetry count.",
});

/** Banner copy for a provider rejection; tells the user whether the finished mark survived. */
export function studioRejectedLiveSurfaceMessage(
  providerLabel: string,
  detail: string,
  salvaged: boolean,
  reason?: StudioLiveStrokeUnavailableReason,
): string {
  if (reason === "stroke-budget-exceeded") {
    return salvaged
      ? translateNow("studio.strokeRecovery.budgetSalvaged", "이 획이 라이브 미리보기의 처리 한도에 도달해 미리보기를 중단했어요. 보관된 획은 상태 레일의 '획 복구'에서 복구할 수 있어요. 펜을 뗀 뒤 짧은 획으로 나누거나 대칭 수를 줄여 다시 그려 주세요.")
      : translateNow("studio.strokeRecovery.budgetCancelled", "이 획이 라이브 미리보기의 처리 한도에 도달해 현재 획을 취소했어요. 펜을 뗀 뒤 짧은 획으로 나누거나 대칭 수를 줄여 다시 그려 주세요.");
  }
  const message = salvaged
    ? translateBilingualPair("studio.strokeRecovery", "{engine} 엔진을 더 이상 사용할 수 없어 현재 획의 미리보기를 중단했어요. 완성된 획은 상태 레일의 '획 복구'로 되살릴 수 있어요. {detail}", "{engine} isn't available anymore, so this stroke's preview stopped. Bring the finished stroke back with Restore stroke. {detail}")
    : translateBilingualPair("studio.strokeRecovery", "{engine} 엔진을 더 이상 사용할 수 없어 현재 획을 취소했어요. {detail}", "{engine} isn't available anymore, so this stroke was canceled. {detail}");
  // 렌더러가 한국어로만 적은 설명은 다른 언어의 화면에 붙이지 않는다.
  const shown = getLang().startsWith("ko") || !/[가-힣]/u.test(detail) ? detail : "";
  return formatI18nTemplate(message, { engine: studioStrokeEngineLabel(providerLabel), detail: shown }).trimEnd();
}

/**
 * The explicit restore. The rejected id was tombstoned in the CRDT draft and its GPU receipt
 * bookkeeping was cleared, so the geometry re-enters under a fresh id through the ordinary deferred
 * commit (Konva document layer). The record holds a frozen snapshot; clone before the document takes
 * ownership. Pages must match — a record from another page is refused and kept.
 */
export function restoreStudioRejectedStrokeIntoDocument(
  record: StudioRejectedStrokeRecord,
  activePageId: string,
  queueDeferredStrokeCommit: (finished: DrawEl) => boolean,
  nextId: () => string = uid,
  context?: Readonly<{
    scopeKey: string;
    hasRestoredStroke?: (pageId: string, strokeId: string) => boolean;
  }>,
): ReturnType<StudioRejectedStrokeRestorer> {
  if (record.scopeKey !== context?.scopeKey) {
    return { status: "refused", recordId: record.id, reason: translateBilingualPair("studio.strokeRecovery", "다른 프로젝트에서 그린 획이에요. 원래 문서에서 복구하세요.", "This stroke is from another project. Restore it there.") };
  }
  if (record.pageId !== activePageId) {
    return {
      status: "refused",
      recordId: record.id,
      reason: translateBilingualPair("studio.strokeRecovery", "다른 페이지에서 그린 획이에요. 그 페이지로 이동한 뒤 복구하세요.", "This stroke is from another page. Go to that page and restore it there."),
    };
  }
  const restoredId = record.restoredStrokeId ?? nextId();
  if (context?.hasRestoredStroke?.(record.pageId, restoredId)
    || (record.admissionCheckpoint && context?.hasRestoredStroke?.(record.pageId, record.id))) {
    return { status: "restored", recordId: record.id, restoredStrokeId: restoredId };
  }
  const restored: DrawEl = { ...structuredClone(record.stroke), id: restoredId };
  if (!queueDeferredStrokeCommit(restored)) {
    return {
      status: "refused",
      recordId: record.id,
      reason: translateBilingualPair("studio.strokeRecovery", "이전 페이지의 획이 아직 저장 대기 중이에요. 동기화가 끝난 뒤 다시 복구하세요.", "Strokes from the last page are still saving. Try again when that finishes."),
    };
  }
  return { status: "restored", recordId: record.id, restoredStrokeId: restored.id };
}

export type StudioSalvageRejectedStroke = (
  stroke: DrawEl | null | undefined,
  providerLabel: string,
  reason: string,
  pageId?: string,
  sourceGeneration?: number,
) => StudioRejectedStrokeSalvagePlan;

export interface StudioRejectedStrokeRecoveryHostInput {
  readonly activePageId: string;
  readonly queueDeferredStrokeCommit: (finished: DrawEl) => boolean;
  readonly recoveryScope?: StudioRejectedStrokeRecoveryScope;
  readonly getDocumentGeneration?: () => number;
  readonly hasRestoredStroke?: (pageId: string, strokeId: string) => boolean;
  readonly acquireRepository?: (
    scope: StudioRejectedStrokeRecoveryScope,
    options: Readonly<{ retryOpen: boolean }>,
  ) => Promise<StudioRejectedStrokeRecoveryRepository>;
}

/**
 * Registers this editor instance as the restorer for the lifetime of the mount and returns the
 * salvage entry point the cancellation sites call. Inputs are read through a ref inside callbacks
 * only, so the latest page and commit queue are used without re-registering on every render.
 */
export function useStudioRejectedStrokeRecoveryHost(
  input: StudioRejectedStrokeRecoveryHostInput,
): {
  readonly salvageRejectedStroke: StudioSalvageRejectedStroke;
  readonly checkpointPendingStroke: (stroke: DrawEl, pageId: string, sourceGeneration: number) => void;
  readonly releasePendingStrokeCheckpoint: (strokeId: string, accepted: boolean) => void;
} {
  const latest = useRef(input);
  const scopeKey = input.recoveryScope ? studioRejectedStrokeRecoveryScopeKey(input.recoveryScope) : undefined;
  useLayoutEffect(() => {
    latest.current = input;
  });
  useLayoutEffect(() => {
    const scope = latest.current.recoveryScope;
    if (!scope || !scopeKey) return;
    let current = true;
    const acquire = latest.current.acquireRepository ?? acquireStudioRejectedStrokeRecoveryRepository;
    let repository: Promise<StudioRejectedStrokeRecoveryRepository> | null = null;
    const getRepository = (retryOpen = false) => {
      if (repository && !retryOpen) return repository;
      const opening = acquire(scope, { retryOpen });
      repository = opening;
      void opening.catch(() => {
        if (repository === opening) repository = null;
      });
      return opening;
    };
    const deactivate = activateStudioRejectedStrokeRecovery(scopeKey, {
      load: async () => (await getRepository(true)).load(scopeKey),
      save: async (record) => (await getRepository()).save(record),
      delete: async (record) => (await getRepository()).delete(record),
      confirmRestored: async (record) => (await getRepository()).confirmRestored(record),
    });
    void getRepository().then((store) => store.load(scopeKey)).then((records) => {
      // 프로젝트 변경 또는 StrictMode 재마운트 뒤 도착한 이전 세대의 읽기를 적용하지 않는다.
      if (current) hydrateStudioRejectedStrokeRecords(scopeKey, records);
    }).catch((cause: unknown) => {
      if (!current) return;
      if (isStudioLocalDatabaseSoftDegradeError(cause)) {
        hydrateStudioRejectedStrokeRecords(scopeKey, []);
        setStudioRejectedStrokeStorageError(scopeKey, null);
        return;
      }
      setStudioRejectedStrokeStorageError(scopeKey, translateBilingualPair("studio.recoveryNotice", "이 원고의 획 복구 목록을 읽지 못했어요.", "Could not read the stroke recovery list for this manuscript."));
    });
    return () => {
      current = false;
      deactivate();
    };
  }, [scopeKey]);
  useLayoutEffect(() => {
    const unregister = setStudioRejectedStrokeRestorer((record) =>
      restoreStudioRejectedStrokeIntoDocument(
        record,
        latest.current.activePageId,
        latest.current.queueDeferredStrokeCommit,
        uid,
        latest.current.recoveryScope ? {
          scopeKey: studioRejectedStrokeRecoveryScopeKey(latest.current.recoveryScope),
          hasRestoredStroke: latest.current.hasRestoredStroke,
        } : undefined,
      ));
    return () => {
      unregister();
    };
  }, []);
  return {
    checkpointPendingStroke: (stroke, pageId, sourceGeneration) => checkpointStudioPendingStroke({
      stroke, pageId, sourceGeneration, scopeKey, restoredStrokeId: uid(),
      provider: "선택한 렌더러 입력 준비", reason: "준비 중 보관한 원본 입력이에요.",
    }),
    releasePendingStrokeCheckpoint: (strokeId, accepted) => releaseStudioPendingStrokeCheckpoint(scopeKey, strokeId, accepted),
    salvageRejectedStroke: (stroke, providerLabel, reason, pageId, sourceGeneration) =>
      recordStudioRejectedStroke({
        stroke,
        pageId: pageId ?? input.activePageId,
        provider: providerLabel,
        reason,
        ...(scopeKey === undefined ? {} : {
          scopeKey,
          sourceGeneration: sourceGeneration ?? latest.current.getDocumentGeneration?.() ?? 0,
          restoredStrokeId: uid(),
        }),
      }),
  };
}
