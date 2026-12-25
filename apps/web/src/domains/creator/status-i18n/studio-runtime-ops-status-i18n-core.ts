/**
 * 런타임 작업 상태 문구 사전 6 (frozen6) — 진입 그래프 코어.
 *
 * Studio 첫 청크 그래프에 정적으로 닿는 소비 파일이 쓰는 키와 해석 헬퍼(`frozenStatus6Text`)만
 * 등록한다. 지연 표면 전용 키는 본문 모듈(`studio-runtime-ops-status-i18n`)이 등록하며
 * 본문이 이 코어를 함께 불러오므로 지연 소비 파일의 import는 그대로 유지된다.
 */
import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";
import { formatJosaTemplate } from "@/shared/lib/resolve-josa";

registerI18nLocaleEntries("ko", {
  "studio.frozenStatus6.pointersRelease.physicsFrameUnverified": "최종 물리 프레임을 검증하지 못했어요.",
  "studio.frozenStatus6.pointersRelease.textureResultUnverified": "최종 질감 결과를 검증하지 못했어요.",
  "studio.frozenStatus6.downArmed.dragInsideLineart": "선화 이미지 안을 드래그해 시드를 찍어 주세요.",
  "studio.frozenStatus6.downArmed.runHintPlanFirst": "먼저 자동 채색 힌트 계획을 한 번 실행해 선화 크기를 맞춰 주세요.",
  "studio.frozenStatus6.downArmed.unlockForTailTarget": "말풍선 또는 상위 그룹의 잠금을 해제한 뒤 꼬리 대상을 지정해 주세요.",
  "studio.frozenStatus6.downArmed.selfTailTarget": "말풍선 자기 자신은 부착 대상으로 고를 수 없어요.",
  "studio.frozenStatus6.layerOps.alreadyGrouped": "기존 그룹이 포함된 선택이에요. 먼저 그룹을 해제한 뒤 다시 그룹화해 주세요.",
  "studio.frozenStatus6.layerOps.masterMergeBlocked": "마스터 편집 중에는 레이어 병합을 사용할 수 없어요.",
  "studio.frozenStatus6.layerOps.reviewLockedEdit": "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 레이어를 편집해 주세요.",
  "studio.frozenStatus6.layerOps.imageLayersOnly": "이미지 레이어끼리만 확장 블렌드로 합칠 수 있어요.",
  "studio.frozenStatus6.layerOps.blendApplyFailed": "확장 블렌드를 적용하지 못했어요(이미지 픽셀 읽기/인코딩 실패).",
  "studio.frozenStatus6.layerOps.frameNotFound": "컷 폴더로 묶을 프레임을 찾지 못했어요.",
  "studio.frozenStatus6.layerOps.selectOtherLayers": "컷 폴더에 묶을 다른 레이어를 먼저 선택해 주세요.",
  "studio.frozenStatus6.layerOps.reviewLockedDelete": "이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 레이어를 삭제해 주세요.",
  "studio.frozenStatus6.layerOps.stageLinkCleanupFailed": "삭제할 3D 배경의 원본 연결을 안전하게 정리하지 못했어요. 연결 상태를 확인한 뒤 다시 시도해 주세요.",
  "studio.frozenStatus6.vectorOps.engineStartFailed": "벡터 경로 엔진을 시작하지 못했어요. 다시 시도해 주세요.",
  "studio.frozenStatus6.deferred.saveInProgress": "저장 중에는 원고를 변경할 수 없어요. 저장이 끝난 뒤 다시 시도해 주세요.",
  "studio.frozenStatus6.deferred.dccShotMasterOnly": "DCC Shot 연결은 일반 페이지에서만 만들 수 있어요. 문서 마스터를 닫고 다시 추가해 주세요.",
  "studio.frozenStatus6.deferred.masterLocatorForbidden": "문서 마스터에는 연결형 3D pass locator나 correction을 둘 수 없어요.",
  "studio.frozenStatus6.deferred.reviewLocked": "이 페이지는 검토 잠금 상태예요. 페이지 검토에서 잠금을 해제한 뒤 편집해 주세요.",
  "studio.frozenStatus6.deferred.shotMisaligned": "연결된 3D Shot과 Canvas 레이어가 어긋나 변경을 적용하지 않았어요.",
  "studio.frozenStatus6.deferred.receiptCorrupt": "연결된 3D render receipt가 손상되어 변경을 적용하지 않았어요.",
  "studio.frozenStatus6.deferred.provenanceCorrupt": "분리할 3D artist correction provenance가 손상되어 변경을 적용하지 않았어요.",
  "studio.frozenStatus6.deferred.locatorReceiptMismatch": "연결된 3D pass locator나 correction이 receipt와 달라 변경을 적용하지 않았어요.",
  "studio.frozenStatus6.deferred.stageLayerMismatch": "연결된 3D Stage·Shot·Canvas layer가 달라 변경을 적용하지 않았어요.",
  "studio.frozenStatus6.deferred.pageNotFound": "현재 페이지를 찾지 못해 연속 편집을 적용하지 않았어요.",
  "studio.frozenStatus6.deferred.strokeInProgressPageLayout": "현재 획을 마친 뒤 페이지 구성을 변경할 수 있어요.",
  "studio.frozenStatus6.deferred.lockedPageIncluded": "잠긴 페이지가 포함된 변경이에요. 페이지 검토에서 잠금을 해제한 뒤 다시 시도해 주세요.",
  "studio.frozenStatus6.deferred.commitFirstPageOp": "마지막 획을 원고에 확정하지 못해 페이지 작업을 실행하지 않았어요. 잠금·동기화 상태를 확인한 뒤 다시 시도해 주세요.",
  "studio.frozenStatus6.deferred.canvasHeightRange": "페이지 높이는 1–{max}px 범위여야 저장할 수 있어요.",
  "studio.frozenStatus6.deferred.pageCountRange": "프로젝트는 1–{max}페이지 범위에서 편집할 수 있어요.",
});

registerI18nLocaleEntries("en", {
  "studio.frozenStatus6.pointersRelease.physicsFrameUnverified": "Could not verify the final physics frame.",
  "studio.frozenStatus6.pointersRelease.textureResultUnverified": "Could not verify the final texture result.",
  "studio.frozenStatus6.downArmed.dragInsideLineart": "Drag inside the line-art image to place a seed.",
  "studio.frozenStatus6.downArmed.runHintPlanFirst": "Run the auto-color hint plan once first to fit the line-art size.",
  "studio.frozenStatus6.downArmed.unlockForTailTarget": "Unlock the speech balloon or its parent group, then choose a tail target.",
  "studio.frozenStatus6.downArmed.selfTailTarget": "A speech balloon cannot be its own attachment target.",
  "studio.frozenStatus6.layerOps.alreadyGrouped": "The selection includes an existing group. Ungroup it first, then group again.",
  "studio.frozenStatus6.layerOps.masterMergeBlocked": "Layer merging is unavailable during master editing.",
  "studio.frozenStatus6.layerOps.reviewLockedEdit": "This page is review-locked. Unlock it before editing layers.",
  "studio.frozenStatus6.layerOps.imageLayersOnly": "Only image layers can be merged with extended blending.",
  "studio.frozenStatus6.layerOps.blendApplyFailed": "Could not apply the extended blend (image pixel read/encode failed).",
  "studio.frozenStatus6.layerOps.frameNotFound": "Could not find a cut to make a cut folder for.",
  "studio.frozenStatus6.layerOps.selectOtherLayers": "First select the other layers to put in the cut folder.",
  "studio.frozenStatus6.layerOps.reviewLockedDelete": "This page is review-locked. Unlock it before deleting layers.",
  "studio.frozenStatus6.layerOps.stageLinkCleanupFailed": "Could not safely clean up the original links of the 3D background to delete. Check the link state and try again.",
  "studio.frozenStatus6.vectorOps.engineStartFailed": "Could not start the vector path engine. Please try again.",
  "studio.frozenStatus6.deferred.saveInProgress": "You cannot change the document while it is saving. Try again after the save finishes.",
  "studio.frozenStatus6.deferred.dccShotMasterOnly": "DCC Shot links can only be created on regular pages. Close the document master and add it again.",
  "studio.frozenStatus6.deferred.masterLocatorForbidden": "Linked 3D pass locators or corrections cannot be placed on a document master.",
  "studio.frozenStatus6.deferred.reviewLocked": "This page is review-locked. Unlock it in page review before editing.",
  "studio.frozenStatus6.deferred.shotMisaligned": "The linked 3D Shot and Canvas layer are out of alignment, so the change was not applied.",
  "studio.frozenStatus6.deferred.receiptCorrupt": "The linked 3D render receipt is corrupted, so the change was not applied.",
  "studio.frozenStatus6.deferred.provenanceCorrupt": "The 3D artist correction provenance to detach is corrupted, so the change was not applied.",
  "studio.frozenStatus6.deferred.locatorReceiptMismatch": "The linked 3D pass locator or correction differs from the receipt, so the change was not applied.",
  "studio.frozenStatus6.deferred.stageLayerMismatch": "The linked 3D Stage, Shot, or Canvas layer differs, so the change was not applied.",
  "studio.frozenStatus6.deferred.pageNotFound": "Could not find the current page, so the continuous edit was not applied.",
  "studio.frozenStatus6.deferred.strokeInProgressPageLayout": "You can change the page layout after finishing the current stroke.",
  "studio.frozenStatus6.deferred.lockedPageIncluded": "This change includes a locked page. Unlock it in page review and try again.",
  "studio.frozenStatus6.deferred.commitFirstPageOp": "Could not commit the last stroke to the document, so the page operation was not run. Check the lock and sync state and try again.",
  "studio.frozenStatus6.deferred.canvasHeightRange": "The page height must be within 1–{max}px to save.",
  "studio.frozenStatus6.deferred.pageCountRange": "The project can be edited within 1–{max} pages.",
});

export function frozenStatus6Text(key: string, koFallback: string): string;
export function frozenStatus6Text(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function frozenStatus6Text(
  key: string,
  paramsOrFallback: Readonly<Record<string, string | number>> | string,
  koFallback?: string,
): string {
  const params = typeof paramsOrFallback === "string" ? undefined : paramsOrFallback;
  const fallback = typeof paramsOrFallback === "string" ? paramsOrFallback : koFallback ?? "";
  const text = resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, fallback);
  if (!params) return text;
  return formatJosaTemplate(text, /\{([A-Za-z0-9_]+)\}/gu, (token) =>
    Object.hasOwn(params, token) ? params[token] : undefined,
  );
}

