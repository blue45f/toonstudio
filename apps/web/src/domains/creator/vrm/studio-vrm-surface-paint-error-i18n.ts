/**
 * 표면 채색을 저장하거나 다시 열지 못한 까닭. 저장 모듈은 한국어 정본으로 오류를 내고, 화면에 알릴 때 여기서 고른 언어로
 * 바꾼다. 저장 모듈은 필요할 때 따로 받는 묶음이라 이 파일이 끌어오지 않는다.
 */
import { resolveStudioVrmTexturePaintArtifactErrorFromCause } from "../status-i18n/studio-producer-error-i18n-vrm-paint-artifact";

import { defineStudioVrmTexts } from "./studio-vrm-i18n";

const ERRORS_KO = {
  libraryAborted: "VRM 표면 페인팅 로컬 저장 작업이 취소됐어요.",
  artifactInvalid: "저장할 VRM 표면 페인팅 PNG artifact가 올바르지 않아요.",
  artifactMissing: "요청한 VRM 표면 페인팅 PNG가 로컬 저장소에 없어요.",
  contentHashInvalid: "VRM 표면 페인팅 PNG SHA-256 식별자가 올바르지 않아요.",
  limitInvalid: "VRM 표면 페인팅 로컬 저장 안전 한도가 올바르지 않아요.",
  storageCorrupt: "로컬에 저장된 VRM 표면 페인팅 PNG 또는 무결성 receipt가 손상됐어요.",
  storageUnavailable: "VRM 표면 페인팅 SQLite/OPFS 저장소를 사용할 수 없어요. 현재 편집은 이 탭 메모리에만 남으며 새로고침하면 사라져요.",
  transactionFailed: "VRM 표면 페인팅 로컬 저장 트랜잭션을 완료하지 못했어요.",
  aborted: "VRM 표면 페인팅 저장·복원 작업을 취소했어요.",
  bindingConflict: "VRM 표면 페인팅 재질 결합 정보가 서로 충돌해요.",
  budgetExceeded: "VRM 표면 페인팅 PNG가 장면 문서의 안전 예산을 초과해요.",
  restoreFailed: "저장된 VRM 표면 페인팅을 현재 모델 재질에 복원하지 못했어요.",
  exportFailed: "VRM 표면 페인팅을 저장 가능한 픽셀로 내보내지 못했어요.",
  receiptMismatch: "VRM 표면 페인팅 PNG의 저장 무결성 정보가 장면과 달라요.",
  materialMissing: "저장된 채색에 대응하는 모델 재질을 찾지 못했어요.",
  sizeMismatch: "저장된 채색과 원래 모델 텍스처의 크기가 달라요.",
  surfaceConflict: "같은 모델 표면에 서로 다른 채색이 저장되어 있어요.",
  memoryLimit: "현재 기기의 메모리 한도에서 이 채색을 열 수 없어요.",
  materialChanged: "채색을 여는 동안 모델 재질이 바뀌었어요. 다시 열어 주세요.",
};

const { textNow } = defineStudioVrmTexts("studio.vrmSurfacePaintError.", ERRORS_KO, {
  libraryAborted: "Saving the surface painting on this device was canceled.",
  artifactInvalid: "The surface painting PNG to save is not valid.",
  artifactMissing: "The surface painting PNG is not in the storage of this device.",
  contentHashInvalid: "The SHA-256 identifier of the surface painting PNG is not valid.",
  limitInvalid: "The safety limit for saving surface painting on this device is not valid.",
  storageCorrupt: "The surface painting PNG saved on this device, or its integrity record, is damaged.",
  storageUnavailable:
    "The storage for surface painting (SQLite/OPFS) is not available. Your edits stay only in this tab and disappear when you refresh the page.",
  transactionFailed: "Saving the surface painting on this device could not be completed.",
  aborted: "Saving or restoring the surface painting was canceled.",
  bindingConflict: "The material links of the surface painting conflict with each other.",
  budgetExceeded: "The surface painting PNGs are over the size limit of the scene document.",
  restoreFailed: "The saved surface painting could not be restored to the materials of this model.",
  exportFailed: "The surface painting could not be exported as pixels to save.",
  receiptMismatch: "The integrity record of the surface painting PNG does not match the scene.",
  materialMissing: "No material of the model matches the saved painting.",
  sizeMismatch: "The saved painting and the original texture of the model are different sizes.",
  surfaceConflict: "Different paintings are saved for the same surface of the model.",
  memoryLimit: "This painting cannot be opened within the memory limit of this device.",
  materialChanged: "The materials of the model changed while the painting was opening. Open it again.",
});

type ErrorTextId = keyof typeof ERRORS_KO;
const errorIds = new Map(Object.entries(ERRORS_KO).map(([id, message]) => [message, id as ErrorTextId]));

/** 채색을 다루다 난 오류를 고른 언어로 읽는다. 모르는 오류면 null이라, 부르는 쪽이 자기 문구를 쓴다. */
export function surfacePaintErrorNow(cause: unknown): string | null {
  const artifactError = resolveStudioVrmTexturePaintArtifactErrorFromCause(cause);
  if (artifactError !== null) return artifactError;
  const id = cause instanceof Error ? errorIds.get(cause.message) : undefined;
  return id === undefined ? null : textNow(id);
}
