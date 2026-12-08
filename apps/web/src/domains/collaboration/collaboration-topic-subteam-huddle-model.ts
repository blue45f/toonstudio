/**
 * 회차·공정별 토픽 폴더 구조 · 직무 그룹(@subteam) 멘션 · 실시간 컷 화면공유 허들 ·
 * 준회원(외주 어시스턴트) 권한 격리 및 읽음 확인·할일 트래커 모델.
 */

export type StudioTopicAccessScope = "regular-member-only" | "associate-guest-allowed";

export interface StudioCollaborationTopic {
  readonly id: string;
  readonly folderNameKo: string;
  readonly folderNameEn: string;
  readonly topicTitleKo: string;
  readonly topicTitleEn: string;
  readonly subteamHandle: string;
  readonly accessScope: StudioTopicAccessScope;
  readonly huddleActive: boolean;
  readonly huddleCutCode: string;
  readonly totalMembers: number;
  readonly readReceiptCount: number;
  readonly todoCompletedCount: number;
  readonly todoTotalCount: number;
  readonly associateLeakBlocked: boolean;
}

export interface TopicSubteamHuddleSummary {
  readonly topics: readonly StudioCollaborationTopic[];
  readonly activeHuddleCount: number;
  readonly totalUnreadReceipts: number;
  readonly overallTodoCompletionRatePct: number;
  readonly associateSafeCount: number;
  readonly allReceiptsAcknowledged: boolean;
}

export const DEFAULT_STUDIO_COLLABORATION_TOPICS: readonly StudioCollaborationTopic[] = [
  {
    id: "topic-ep12-storyboard",
    folderNameKo: "[EP.12] 01_연출·콘티 본부",
    folderNameEn: "[EP.12] 01_Storyboard & Direction",
    topicTitleKo: "#ep12-글그림콘티-연출확정",
    topicTitleEn: "#ep12-storyboard-lock",
    subteamHandle: "@storyboard-crew",
    accessScope: "regular-member-only",
    huddleActive: true,
    huddleCutCode: "EP12-C014",
    totalMembers: 4,
    readReceiptCount: 4,
    todoCompletedCount: 5,
    todoTotalCount: 5,
    associateLeakBlocked: true,
  },
  {
    id: "topic-ep12-lineart-bg3d",
    folderNameKo: "[EP.12] 02_선화·3D배경 분업방",
    folderNameEn: "[EP.12] 02_Lineart & 3D BG Division",
    topicTitleKo: "#ep12-펜선-스케치업-블렌더-동기화",
    topicTitleEn: "#ep12-lineart-bg3d-sync",
    subteamHandle: "@lineart-bg3d-crew",
    accessScope: "associate-guest-allowed",
    huddleActive: true,
    huddleCutCode: "EP12-C027",
    totalMembers: 6,
    readReceiptCount: 5,
    todoCompletedCount: 7,
    todoTotalCount: 8,
    associateLeakBlocked: true,
  },
  {
    id: "topic-ep12-color-fx",
    folderNameKo: "[EP.12] 03_밑색·명암·후보정 외주방",
    folderNameEn: "[EP.12] 03_Color & FX Associate Room",
    topicTitleKo: "#ep12-밑색-조명LUT-준회원전용",
    topicTitleEn: "#ep12-color-lut-associate",
    subteamHandle: "@color-fx-crew",
    accessScope: "associate-guest-allowed",
    huddleActive: false,
    huddleCutCode: "EP12-C041",
    totalMembers: 5,
    readReceiptCount: 3,
    todoCompletedCount: 4,
    todoTotalCount: 6,
    associateLeakBlocked: true,
  },
  {
    id: "topic-ep12-editorial-qa",
    folderNameKo: "[EP.12] 04_식자·최종검수·유통 데스크",
    folderNameEn: "[EP.12] 04_Lettering & Final QA Desk",
    topicTitleKo: "#ep12-말풍선-식자-마스터검수",
    topicTitleEn: "#ep12-lettering-master-qa",
    subteamHandle: "@editorial-qa-crew",
    accessScope: "regular-member-only",
    huddleActive: false,
    huddleCutCode: "EP12-C068",
    totalMembers: 3,
    readReceiptCount: 3,
    todoCompletedCount: 4,
    todoTotalCount: 4,
    associateLeakBlocked: true,
  },
];

export function evaluateTopicSubteamHuddleSummary(
  topics: readonly StudioCollaborationTopic[],
): TopicSubteamHuddleSummary {
  let activeHuddleCount = 0;
  let totalUnreadReceipts = 0;
  let completedTodos = 0;
  let totalTodos = 0;
  let associateSafeCount = 0;

  for (const topic of topics) {
    if (topic.huddleActive) activeHuddleCount += 1;
    totalUnreadReceipts += Math.max(0, topic.totalMembers - topic.readReceiptCount);
    completedTodos += topic.todoCompletedCount;
    totalTodos += topic.todoTotalCount;
    if (topic.associateLeakBlocked) associateSafeCount += 1;
  }

  const overallTodoCompletionRatePct =
    totalTodos > 0 ? Math.round((completedTodos / totalTodos) * 100) : 100;

  return {
    topics,
    activeHuddleCount,
    totalUnreadReceipts,
    overallTodoCompletionRatePct,
    associateSafeCount,
    allReceiptsAcknowledged: totalUnreadReceipts === 0,
  };
}

export function acknowledgeTopicReadAndTodos(
  topics: readonly StudioCollaborationTopic[],
  topicId: string,
): readonly StudioCollaborationTopic[] {
  return topics.map((topic) => {
    if (topic.id !== topicId) return topic;
    return {
      ...topic,
      readReceiptCount: topic.totalMembers,
      todoCompletedCount: topic.todoTotalCount,
    };
  });
}

export function toggleTopicLiveHuddle(
  topics: readonly StudioCollaborationTopic[],
  topicId: string,
  cutCode?: string,
): readonly StudioCollaborationTopic[] {
  return topics.map((topic) => {
    if (topic.id !== topicId) return topic;
    const nextCode = cutCode?.trim() ? cutCode.trim() : topic.huddleCutCode;
    return {
      ...topic,
      huddleActive: !topic.huddleActive,
      huddleCutCode: nextCode,
    };
  });
}
