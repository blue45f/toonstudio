import type { FirstRunChecklistStep } from "@/shared/components/feedback/first-run-checklist";
import {
  deriveFirstRunProgress,
  type FirstRunSignals,
  type FirstRunStepState,
} from "@/shared/components/feedback/first-run-progress";

type Localize = (ko: string, en: string) => string;

const STEP_COPY: Record<
  FirstRunStepState["id"],
  { readonly label: readonly [string, string]; readonly description: readonly [string, string] }
> = {
  "create-work": {
    label: ["작품 만들기", "Create a work"],
    description: [
      "이 기기에 작품이 있으면 자동으로 체크돼요.",
      "Checked automatically once a work exists on this device.",
    ],
  },
  "add-cut": {
    label: ["컷·페이지 늘리기", "Add cuts or pages"],
    description: [
      "문서가 두 쪽 이상이거나 문서가 둘 이상이면 자동으로 체크돼요.",
      "Checked automatically at two or more pages or documents.",
    ],
  },
  "invite-collaborator": {
    label: ["협업자 초대하기", "Invite a collaborator"],
    description: [
      "초대 기록은 이 화면에서 확인할 수 없어 직접 체크해 주세요.",
      "Invites cannot be verified here, so check this yourself.",
    ],
  },
  "request-review": {
    label: ["검토 요청하기", "Request a review"],
    description: [
      "제출 기록이 심사 중이거나 게시되면 자동으로 체크돼요.",
      "Checked automatically when a submission is in review or published.",
    ],
  },
  "publish-work": {
    label: ["출고하기", "Publish or export"],
    description: [
      "내보내기·제출·게시 기록이 있으면 자동으로 체크돼요.",
      "Checked automatically once an export, submission or publication exists.",
    ],
  },
};

const STEP_HREFS: Record<FirstRunStepState["id"], string> = {
  "create-work": "/studio/new",
  "add-cut": "/studio",
  "invite-collaborator": "/team",
  "request-review": "/studio?view=exports",
  "publish-work": "/studio?view=publications",
};

/** 실제 진행 신호를 체크리스트 단계로 바꾼다. 컷 단계는 최근 작품으로 바로 잇는다. */
export function buildFirstRunChecklistSteps(
  bt: Localize,
  signals: FirstRunSignals,
  resumeHref?: string,
): readonly FirstRunChecklistStep[] {
  return deriveFirstRunProgress(signals).map((state) => {
    const copy = STEP_COPY[state.id];
    return {
      id: state.id,
      label: bt(copy.label[0], copy.label[1]),
      description: bt(copy.description[0], copy.description[1]),
      href: state.id === "add-cut" && resumeHref ? resumeHref : STEP_HREFS[state.id],
      done: state.done,
      source: state.source,
    };
  });
}
