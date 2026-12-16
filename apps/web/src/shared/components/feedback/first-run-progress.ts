/**
 * 첫 진입 체크리스트 진행 판정 — 화면에서 실제로 확인할 수 있는 신호만 쓴다.
 *
 * 자동 확인(auto): 이 기기의 작품·문서·제출·배포 기록으로 판정한다.
 * 직접 체크(manual): 협업 초대처럼 이 화면에서 확인할 기록이 없는 항목.
 *   완료로 단정하지 않고 사용자가 직접 체크하게 둔다.
 * 신호가 없다고 가짜로 완료 처리하지 않는다.
 */
export type FirstRunStepSource = "auto" | "manual";

export interface FirstRunSignals {
  /** 이 기기에 있는 작품 수(보관·휴지통 포함). */
  readonly projectCount: number;
  /** 작품 문서 중 가장 많은 페이지 수. 문서가 없으면 0. */
  readonly maxPageCount: number;
  /** 작품 하나의 문서 수 중 가장 많은 값. */
  readonly maxDocumentCount: number;
  /** 제출 기록 상태 목록. */
  readonly submissionStatuses: readonly string[];
  /** 저장 프로필의 배포 상태 목록. */
  readonly distributionStates: readonly string[];
}

export interface FirstRunStepState {
  readonly id: "create-work" | "add-cut" | "invite-collaborator" | "request-review" | "publish-work";
  readonly source: FirstRunStepSource;
  /** 자동 확인 항목의 완료 여부. 직접 체크 항목은 항상 false로 두고 화면 체크를 따른다. */
  readonly done: boolean;
}

const REVIEW_STATUSES = new Set(["under-review", "published"]);
const PUBLISHED_SUBMISSION_STATUSES = new Set(["uploaded-externally", "published"]);
const PUBLISHED_DISTRIBUTION_STATES = new Set(["exported", "submitted", "published"]);

export function deriveFirstRunProgress(signals: FirstRunSignals): readonly FirstRunStepState[] {
  return [
    { id: "create-work", source: "auto", done: signals.projectCount > 0 },
    {
      id: "add-cut",
      source: "auto",
      done: signals.maxPageCount > 1 || signals.maxDocumentCount > 1,
    },
    // 초대 발송 기록은 서버 팀 화면에만 있어 이 화면에서는 확인할 수 없다.
    { id: "invite-collaborator", source: "manual", done: false },
    {
      id: "request-review",
      source: "auto",
      done: signals.submissionStatuses.some((status) => REVIEW_STATUSES.has(status)),
    },
    {
      id: "publish-work",
      source: "auto",
      done:
        signals.submissionStatuses.some((status) => PUBLISHED_SUBMISSION_STATUSES.has(status)) ||
        signals.distributionStates.some((state) => PUBLISHED_DISTRIBUTION_STATES.has(state)),
    },
  ];
}
