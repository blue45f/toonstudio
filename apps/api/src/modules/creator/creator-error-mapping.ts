// 창작 서비스의 도메인 오류 → HTTP 예외 변환. 메시지와 응답 형태는 클라이언트 계약이므로 그대로 유지한다.
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  type HttpException,
} from "@nestjs/common";

import { StudioRevisionCrdtRestoreConflict } from "./studio-revision-crdt-restore-fence";
import { isStudioRolePipelineBoundaryError } from "./studio-role-pipeline-full-write";
import { CreatorWorkRevisionConflictError, CreatorWorkRevisionNotFoundError } from "../../server/creator-work-revisions";
import { StudioLinked3dPassAssetFenceError } from "@toonstudio/contracts/studio-linked-3d-pass-asset-fence";
import {
  CREATOR_DRAFT_COLLABORATION_STATUS_LOCKED_CODE,
  CreatorDraftCollaborationStatusLockedError,
} from "../../server/creator-provisional-work-status";
import {
  CreatorCollaborationConflictError,
  CreatorCollaborationCrdtSequenceConflictError,
  CreatorCollaborationForbiddenError,
  CreatorCollaborationInvalidTargetError,
  CreatorCollaborationNotFoundError,
  CreatorCollaborationRevisionConflictError,
} from "./creator-collaboration.repository";
import { CreatorPublicationMediaInputError } from "./creator-publication-media.contract";
import { CreatorPublicationMediaForbiddenError } from "./creator-publication-media.repository";
import {
  CreatorPublicationMediaIntegrityError,
  CreatorPublicationMediaStorageUnavailableError,
} from "./creator-publication-media.service";

export function creatorLinked3dPassAssetFenceConflict(
  error: StudioLinked3dPassAssetFenceError
): ConflictException {
  return new ConflictException({
    code: "creator_linked_3d_pass_asset_fence_failed",
    message: "연결된 3D 패스와 작품의 immutable PNG 자산이 일치하지 않아요.",
    assetFenceCode: error.code,
  });
}

export function creatorDraftCollaborationStatusLockedConflict(): ConflictException {
  return new ConflictException({
    code: CREATOR_DRAFT_COLLABORATION_STATUS_LOCKED_CODE,
    message: "임시 작업실의 게시 상태는 저장 승격 단계에서만 변경할 수 있어요.",
  });
}

export function creatorPublicationMediaUnavailable(
  recoverableWorkId?: string,
): ServiceUnavailableException {
  return new ServiceUnavailableException({
    code: "creator_publication_media_unavailable",
    message: recoverableWorkId
      ? "이미지는 공개되지 않았고 복구 가능한 임시 저장본만 남았어요. 잠시 후 다시 시도해 주세요."
      : "작품 이미지를 안전한 저장소에 보관하지 못했어요. 잠시 후 다시 시도해 주세요.",
    ...(recoverableWorkId ? { recoverableWorkId } : {}),
  });
}

export function creatorPublicationMediaInputInvalid(
  error: CreatorPublicationMediaInputError,
): BadRequestException {
  return new BadRequestException({
    code: "creator_publication_media_invalid",
    message: error.reason === "mutation-too-large"
      ? "한 번에 저장하는 작품 이미지의 총 용량은 96MB 이하여야 해요."
      : "지원하지 않거나 손상된 작품 이미지 데이터가 포함되어 있어요.",
  });
}

export function rethrowCreatorPublicationMediaError(
  error: unknown,
  recoverableWorkId?: string,
): never {
  if (error instanceof CreatorPublicationMediaInputError) {
    throw creatorPublicationMediaInputInvalid(error);
  }
  if (
    error instanceof CreatorPublicationMediaStorageUnavailableError
    || error instanceof CreatorPublicationMediaIntegrityError
  ) {
    throw creatorPublicationMediaUnavailable(recoverableWorkId);
  }
  if (error instanceof CreatorPublicationMediaForbiddenError) {
    throw new ForbiddenException({
      code: "creator_publication_media_forbidden",
      message: "작성자만 작품 이미지를 저장하거나 확인할 수 있어요.",
    });
  }
  throw error;
}

/**
 * 팀 협업 저장소 오류를 HTTP 예외로 변환한다.
 * 알려진 도메인 오류가 아니면 null을 돌려 호출자가 로깅 후 503으로 정화하게 한다.
 */
export function mapCreatorCollaborationError(error: unknown): HttpException | null {
  if (error instanceof CreatorCollaborationNotFoundError) {
    return new NotFoundException(
      error.code === "work_not_found"
        ? "작품을 찾을 수 없어요."
        : error.code === "member_not_found"
          ? "팀원을 찾을 수 없어요."
          : "대기 중인 초대를 찾을 수 없어요."
    );
  }
  if (error instanceof CreatorCollaborationForbiddenError) {
    const messages: Record<typeof error.code, string> = {
      team_access_denied: "이 작품의 팀 목록을 볼 권한이 없어요.",
      member_management_denied: "팀원을 관리할 권한이 없어요.",
      document_access_denied: "이 작품의 원본 문서를 볼 권한이 없어요.",
      document_edit_denied: "이 작품의 원본 문서를 저장할 권한이 없어요.",
      document_owner_fields_denied: "게시 상태와 연결 작품은 작품 소유자만 변경할 수 있어요.",
    };
    return new ForbiddenException(messages[error.code]);
  }
  if (error instanceof CreatorCollaborationRevisionConflictError) {
    return new ConflictException({
      code: "creator_work_revision_conflict",
      message: "다른 팀원이 먼저 저장했어요. 최신 문서를 불러온 뒤 변경 내용을 다시 확인해 주세요.",
      currentRevision: error.currentRevision,
    });
  }
  if (error instanceof CreatorCollaborationCrdtSequenceConflictError) {
    return new ConflictException({
      code: "creator_crdt_sequence_conflict",
      message:
        "동기화 확인 후 다른 팀 편집이 먼저 저장됐어요. 최신 원고를 맞춘 뒤 다시 저장해 주세요.",
      currentCrdtServerSequence: error.currentServerSequence.toString(),
    });
  }
  if (error instanceof CreatorDraftCollaborationStatusLockedError) {
    return creatorDraftCollaborationStatusLockedConflict();
  }
  if (error instanceof StudioLinked3dPassAssetFenceError) {
    return creatorLinked3dPassAssetFenceConflict(error);
  }
  if (error instanceof CreatorCollaborationConflictError) {
    const messages: Record<typeof error.code, string> = {
      member_already_active: "이미 참여 중인 팀원이에요.",
      invitation_already_pending: "이미 응답을 기다리는 초대가 있어요.",
      invitation_not_pending: "이미 처리되었거나 더 이상 응답할 수 없는 초대예요.",
      invitation_changed: "초대 내용이 변경됐어요. 최신 팀 정보를 불러온 뒤 다시 선택해 주세요.",
      member_limit_reached: "팀 정원이 가득 찼어요. 기존 팀원을 정리한 뒤 다시 시도해 주세요.",
      reinvite_cooldown: "최근 처리된 초대예요. 잠시 후 다시 시도해 주세요.",
    };
    return new ConflictException({ code: error.code, message: messages[error.code] });
  }
  if (error instanceof CreatorCollaborationInvalidTargetError) {
    return new BadRequestException(
      error.code === "invalid_cursor"
        ? "공유 작품 페이지 커서가 올바르지 않아요."
        : error.code === "owner_or_self_target"
          ? "작품 소유자 또는 본인은 초대할 수 없어요."
          : error.code === "target_user_unavailable"
            ? "초대할 수 있는 활성 회원을 찾지 못했어요."
            : "팀 요청 내용이 올바르지 않아요."
    );
  }
  return null;
}


/** 복원 경계의 실패를 기존 revision 응답 계약으로 보낸다. */
export function mapCreatorWorkRevisionRestoreError(error: unknown): HttpException {
  if (error instanceof StudioRevisionCrdtRestoreConflict) return error;
  if (error instanceof CreatorWorkRevisionConflictError) {
    return new ConflictException({
      code: "creator_work_revision_conflict",
      message: "다른 저장이 먼저 반영됐어요. 작품을 다시 불러온 뒤 복원을 다시 시도해 주세요.",
      currentRevision: error.currentRevision,
    });
  }
  if (error instanceof CreatorWorkRevisionNotFoundError) return new NotFoundException("작품 revision을 찾을 수 없어요.");
  if (error instanceof StudioLinked3dPassAssetFenceError) return creatorLinked3dPassAssetFenceConflict(error);
  return isStudioRolePipelineBoundaryError(error) ? error : new BadRequestException("작품 revision을 복원할 수 없어요.");
}
