/**
 * 2D 스튜디오 인터랙티브 소품(요가 매트·체조 매트·에스프레소 바·턴테이블·타블렛·3D 리뷰 보드) 및
 * 비동기 컷 메모/피드백 큐 순수 상태 헬퍼.
 */
import type {
  Office2dAvatarExpressionId,
  Office2dAvatarPoseId,
} from "./office2d-avatar-sprite-system";

export type StudioInteractivePropId =
  | "yoga-mat"
  | "gymnastics-pad"
  | "espresso-bar"
  | "dj-turntable"
  | "tablet-desk"
  | "pd-review-board";

export interface StudioInteractivePropSpec {
  readonly id: StudioInteractivePropId;
  readonly labelKo: string;
  readonly summaryKo: string;
  readonly pose: Office2dAvatarPoseId;
  readonly altPose?: Office2dAvatarPoseId;
  readonly expression: Office2dAvatarExpressionId;
  readonly buffNoticeKo: string;
  readonly studioRoute?: "/studio" | "/studio/bg3d";
  readonly studioRouteLabelKo?: string;
}

export const STUDIO_INTERACTIVE_PROPS: readonly StudioInteractivePropSpec[] = Object.freeze([
  {
    id: "yoga-mat",
    labelKo: "요가 매트 존",
    summaryKo: "나무·전사 포즈 전환 + 호흡 평온 오라",
    pose: "yoga-tree",
    altPose: "yoga-warrior",
    expression: "meditate-calm",
    buffNoticeKo: "요가 매트 존 활성화: 명상 호흡으로 어깨 긴장을 풀었어요.",
  },
  {
    id: "gymnastics-pad",
    labelKo: "체조 스트레칭 매트",
    summaryKo: "점프·물구나무 루틴 + 활력 회복",
    pose: "gymnastics-jump",
    altPose: "gymnastics-handstand",
    expression: "sparkle-joy",
    buffNoticeKo: "체조 매트 루틴 완료: 활력이 100% 충전됐어요.",
  },
  {
    id: "espresso-bar",
    labelKo: "에스프레소 간식 바",
    summaryKo: "커피 모션 + 집중 스태미나 버프",
    pose: "sip-coffee",
    expression: "cheer-fire",
    buffNoticeKo: "에스프레소 바: 카페인 집중 버프(+25%)가 켜졌어요.",
  },
  {
    id: "dj-turntable",
    labelKo: "턴테이블 리듬 부스",
    summaryKo: "팀 댄스 그루브 동기화",
    pose: "dance-groove",
    expression: "wink-playful",
    buffNoticeKo: "스튜디오 턴테이블: 리듬 그루브 싱크가 시작됐어요.",
  },
  {
    id: "tablet-desk",
    labelKo: "액정 타블렛 데스크",
    summaryKo: "착석 작화 자세 + /studio 바로 연결",
    pose: "draw-at-tablet",
    expression: "deep-focus",
    buffNoticeKo: "액정 타블렛 데스크: /studio 드로잉 캔버스와 연결됐어요.",
    studioRoute: "/studio",
    studioRouteLabelKo: "/studio 작화 열기",
  },
  {
    id: "pd-review-board",
    labelKo: "3D 컷 · PD 리뷰 보드",
    summaryKo: "3D 배경·컷 핀 검수 (/studio/bg3d)",
    pose: "high-five-wave",
    expression: "amazed",
    buffNoticeKo: "PD 리뷰 보드: /studio/bg3d 3D 배경 컷 리뷰를 준비했어요.",
    studioRoute: "/studio/bg3d",
    studioRouteLabelKo: "/studio/bg3d 3D 리뷰",
  },
]);

export interface Office2dAsyncCutFeedbackNote {
  readonly id: string;
  readonly cutLabel: string;
  readonly messageKo: string;
  readonly targetRoute: "/studio" | "/studio/bg3d";
  readonly authorKo: string;
  readonly resolved: boolean;
}

export function createInitialCutFeedbackNotes(): readonly Office2dAsyncCutFeedbackNote[] {
  return Object.freeze([
    {
      id: "cut-note-1",
      cutLabel: "42화 #18컷",
      messageKo: "대성당 창문 역광 각도 +12° 보정 후 2D 선화와 합성 검수 요청",
      targetRoute: "/studio/bg3d",
      authorKo: "테오(3D)",
      resolved: false,
    },
    {
      id: "cut-note-2",
      cutLabel: "42화 #14컷",
      messageKo: "인물 턱선 펜터치 두께 0.2pt 통일 및 명암 레이어 확인",
      targetRoute: "/studio",
      authorKo: "도윤(선화)",
      resolved: false,
    },
  ]);
}

export function appendAsyncCutFeedbackNote(
  notes: readonly Office2dAsyncCutFeedbackNote[],
  input: {
    readonly cutLabel: string;
    readonly messageKo: string;
    readonly targetRoute: "/studio" | "/studio/bg3d";
    readonly authorKo?: string;
  },
): readonly Office2dAsyncCutFeedbackNote[] {
  const trimmed = input.messageKo.trim();
  if (!trimmed) return notes;
  const next: Office2dAsyncCutFeedbackNote = {
    id: `cut-note-${notes.length + 1}`,
    cutLabel: input.cutLabel.trim() || "42화 신규컷",
    messageKo: trimmed,
    targetRoute: input.targetRoute,
    authorKo: input.authorKo?.trim() || "나(스튜디오)",
    resolved: false,
  };
  return [next, ...notes].slice(0, 12);
}

export function toggleAsyncCutFeedbackResolved(
  notes: readonly Office2dAsyncCutFeedbackNote[],
  noteId: string,
): readonly Office2dAsyncCutFeedbackNote[] {
  return notes.map((item) => (item.id === noteId ? { ...item, resolved: !item.resolved } : item));
}
