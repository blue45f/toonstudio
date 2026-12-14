import type { BilingualLabel } from "./production-labels";
import {
  productionManuscriptCurrentRecords,
  type ProductionManuscriptCurrentRecordInput,
} from "./production-manuscript-model";

export type ProductionManuscriptFlowDestination = "versions" | "feedback" | "delivery" | "workbench";
type ActionCopy = Readonly<{ title: BilingualLabel; detail: BilingualLabel; label: BilingualLabel }>;
export type ProductionManuscriptNextAction = ActionCopy & (
  | Readonly<{ kind: "editor" }>
  | Readonly<{ kind: ProductionManuscriptFlowDestination }>
);
export type ProductionManuscriptFlowStageId = "work" | "submission" | "approval" | "release";
export type ProductionManuscriptFlowStageState = "current" | "preserved" | "missing";

interface FlowStage {
  readonly id: ProductionManuscriptFlowStageId;
  readonly label: BilingualLabel;
  readonly state: ProductionManuscriptFlowStageState;
  readonly status: BilingualLabel;
}

function nextAction(
  process: ProductionManuscriptCurrentRecordInput,
  current: ReturnType<typeof productionManuscriptCurrentRecords>,
): ProductionManuscriptNextAction {
  if (!process.headRevision) return {
    title: { ko: "첫 작업본을 시작하세요", en: "Start the first working version" },
    detail: { ko: "편집기에서 원고를 만든 뒤 체크포인트 또는 검수 제출본으로 저장해요.", en: "Create the manuscript in the editor, then save a checkpoint or a review submission." },
    kind: "editor",
    label: { ko: "편집기에서 시작", en: "Start in the editor" },
  };
  if (process.openRequiredFeedbackCount > 0) return {
    title: { ko: `필수 수정 ${process.openRequiredFeedbackCount}개를 처리하세요`, en: `Resolve ${process.openRequiredFeedbackCount} required changes` },
    detail: { ko: "검수본의 정확한 위치와 담당자를 확인한 뒤 새 수정본으로 보완해요.", en: "Check the marked location and assignee, then make the changes in a new revision." },
    kind: "feedback",
    label: { ko: "필수 수정 확인", en: "View required changes" },
  };
  if (process.latestReview?.status === "changes-requested") return {
    title: { ko: "수정 요청을 확인하고 재검수를 준비하세요", en: "Review the requested changes and prepare another review" },
    detail: { ko: "필수 댓글을 해결해도 수정 요청 결정은 남아 있어요. 요청 내용을 확인한 뒤 새 수정본을 제출해요.", en: "Resolving required comments does not close a change request. Check the decision, then submit the revised version." },
    kind: "feedback",
    label: { ko: "수정 요청 확인", en: "View requested changes" },
  };
  if (process.openReviewCount > 0 || process.latestReview?.status === "open") return {
    title: { ko: "진행 중인 검수를 확인하세요", en: "Continue the open review" },
    detail: { ko: "검수 대상 버전과 의견을 확인한 뒤 담당자가 승인 또는 수정 요청을 기록해요.", en: "Check the review version and feedback before the responsible reviewer approves it or requests changes." },
    kind: "feedback",
    label: { ko: "검수 계속", en: "Continue review" },
  };
  if (current.release) return {
    title: { ko: "전달 기록과 수신 상태를 확인하세요", en: "Check the delivery record and receipt status" },
    detail: { ko: "전달 기준본과 수신 완료는 구분해요. 후속 수정은 새 작업본의 제출·검수·승인으로 이어가요.", en: "A release record and a confirmed receipt are separate. Further changes need a new submission, review and approval." },
    kind: "delivery",
    label: { ko: "전달·수신 확인", en: "Check delivery and receipt" },
  };
  if (current.approval) return {
    title: { ko: "현재 승인본을 출력하거나 공식 전달하세요", en: "Export or deliver the current approved version" },
    detail: { ko: "이전 전달 기록은 보존돼요. 현재 승인본과 수신자를 확인하고 새 전달을 준비해요.", en: "Previous delivery records stay intact. Confirm the current approved version and recipient before preparing delivery." },
    kind: "delivery",
    label: { ko: "출력·전달", en: "Export and deliver" },
  };
  if (!current.submission) return {
    title: { ko: "지금 작업본을 검수 제출본으로 고정하세요", en: "Submit the current working version for review" },
    detail: { ko: "기존 제출·승인·전달 기록은 보존돼요. 편집기에서 지금 원고를 새 검수 제출본으로 저장해요.", en: "Existing submissions, approvals and releases stay intact. Save the current manuscript as a new review submission in the editor." },
    kind: "editor",
    label: { ko: "검수 제출 준비", en: "Prepare review submission" },
  };
  return {
    title: { ko: "현재 제출본의 승인 여부를 확인하세요", en: "Check approval of the current submission" },
    detail: { ko: "고정된 제출본의 의견과 담당자를 확인해요. 이전 승인본을 현재 제출본의 승인으로 대신하지 않아요.", en: "Check feedback and reviewers on the pinned submission. An earlier approval does not approve the current submission." },
    kind: "feedback",
    label: { ko: "검수 결정 확인", en: "Check review decision" },
  };
}

function stageState(exists: boolean, current: boolean): ProductionManuscriptFlowStageState {
  return current ? "current" : exists ? "preserved" : "missing";
}

/** 방문 횟수나 과거 승인본의 존재를 현재 작업본의 완료로 세지 않는다. */
export function productionManuscriptFlow(process: ProductionManuscriptCurrentRecordInput): {
  readonly action: ProductionManuscriptNextAction;
  readonly stages: readonly FlowStage[];
  readonly activeStepIndex: number;
  readonly currentApproval: boolean;
  readonly currentRelease: boolean;
  readonly hasPreservedRecords: boolean;
} {
  const current = productionManuscriptCurrentRecords(process);
  const stages: readonly FlowStage[] = [
    { id: "work", label: { ko: "작업본", en: "Working version" }, state: process.headRevision ? "current" : "missing", status: process.headRevision ? { ko: "최근 작업", en: "Latest work" } : { ko: "시작 전", en: "Not started" } },
    { id: "submission", label: { ko: "검수 제출", en: "Review submission" }, state: stageState(Boolean(process.reviewSnapshotRevision || process.submissionRevision), current.submission), status: { ko: "제출됨", en: "Submitted" } },
    { id: "approval", label: { ko: "최종 승인본", en: "Approved version" }, state: stageState(Boolean(process.approvedRevision), current.approval), status: { ko: "승인됨", en: "Approved" } },
    { id: "release", label: { ko: "전달 기준본", en: "Release version" }, state: stageState(Boolean(process.releaseRevision), current.release), status: { ko: "기록 있음", en: "Recorded" } },
  ];
  const reviewPending = process.openReviewCount > 0 || process.openRequiredFeedbackCount > 0
    || process.latestReview?.status === "open" || process.latestReview?.status === "changes-requested";
  return {
    action: nextAction(process, current),
    stages,
    activeStepIndex: current.release ? 3 : current.approval ? 2 : current.submission || reviewPending ? 1 : 0,
    currentApproval: current.approval,
    currentRelease: current.release,
    hasPreservedRecords: stages.some((stage) => stage.state === "preserved"),
  };
}
