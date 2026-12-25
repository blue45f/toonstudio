/**
 * 에이전트 단일 진입 모델.
 *
 * 흩어진 AI 패널을 없애지 않는다. 한 줄 지시를 받아 어느 기존 표면으로
 * 보낼지 한곳에서 정하고, 못 보내는 이유와 대신 갈 곳을 함께 적는다.
 * 실제 실행은 각 패널이 그대로 맡는다.
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type StudioAgentRouteId =
  | "episode-production"
  | "comic-director"
  | "background"
  | "character"
  | "composition"
  | "dialogue"
  | "palette"
  | "colorize"
  | "review-queue";

export interface StudioAgentRoute {
  readonly id: StudioAgentRouteId;
  readonly labelKo: string;
  readonly hintKo: string;
  /** 여정 단계: 1 기획·콘티, 2 소재·캐릭터, 3 작화, 4 검수·협업 */
  readonly stage: 1 | 2 | 3 | 4;
  readonly requires: "text" | "image" | "none";
  readonly keywords: readonly string[];
}

export const STUDIO_AGENT_ROUTES: readonly StudioAgentRoute[] = Object.freeze([
  Object.freeze({
    id: "episode-production",
    labelKo: "회차 제작",
    hintKo: "대본에서 컷·생성·검수까지 한 묶음",
    stage: 1,
    requires: "text",
    keywords: ["회차", "대본", "한 번에", "자동완성", "전부 만들어", "에피소드"],
  }),
  Object.freeze({
    id: "comic-director",
    labelKo: "콘티·구성",
    hintKo: "이야기에서 편집 가능한 컷으로",
    stage: 1,
    requires: "text",
    keywords: ["콘티", "스토리", "줄거리", "장면 구성", "컷 나누", "기획"],
  }),
  Object.freeze({
    id: "background",
    labelKo: "배경 생성",
    hintKo: "텍스트로 배경 이미지",
    stage: 2,
    requires: "image",
    keywords: ["배경", "장소", "풍경", "실내", "거리"],
  }),
  Object.freeze({
    id: "character",
    labelKo: "캐릭터",
    hintKo: "참고 이미지를 이어서 그리기",
    stage: 2,
    requires: "image",
    keywords: ["캐릭터", "인물", "표정", "의상", "헤어"],
  }),
  Object.freeze({
    id: "composition",
    labelKo: "구도 제안",
    hintKo: "카메라·배치 힌트",
    stage: 3,
    requires: "text",
    keywords: ["구도", "카메라", "앵글", "배치"],
  }),
  Object.freeze({
    id: "dialogue",
    labelKo: "대사 제안",
    hintKo: "말풍선 대사 받기",
    stage: 3,
    requires: "text",
    keywords: ["대사", "말풍선", "대화", "멘트"],
  }),
  Object.freeze({
    id: "palette",
    labelKo: "팔레트",
    hintKo: "분위기에 맞는 색 조합",
    stage: 3,
    requires: "text",
    keywords: ["팔레트", "색 조합", "색감 추천"],
  }),
  Object.freeze({
    id: "colorize",
    labelKo: "자동채색",
    hintKo: "선화에 색 입히기",
    stage: 3,
    requires: "image",
    keywords: ["채색", "색칠", "색 입히", "밑색", "컬러링"],
  }),
  Object.freeze({
    id: "review-queue",
    labelKo: "검토·승인",
    hintKo: "후보 비교와 채택안 승인",
    stage: 4,
    requires: "none",
    keywords: ["검토", "승인", "후보 비교", "채택"],
  }),
]);

export interface StudioAgentEntryContext {
  readonly textConfigured: boolean;
  readonly imageConfigured: boolean;
  /** 지금 화면에서 실제로 열 수 있는 경로. 비우면 전부 열 수 있는 것으로 본다. */
  readonly availableRouteIds?: readonly StudioAgentRouteId[];
}

export interface StudioAgentRouteState {
  readonly route: StudioAgentRoute;
  readonly available: boolean;
  readonly blockedReasonKo: string | null;
}

export function buildStudioAgentRouteStates(
  context: StudioAgentEntryContext,
): readonly StudioAgentRouteState[] {
  const availableIds = context.availableRouteIds
    ? new Set(context.availableRouteIds)
    : null;
  return Object.freeze(
    STUDIO_AGENT_ROUTES.map((route) => {
      let blockedReasonKo: string | null = null;
      if (availableIds && !availableIds.has(route.id)) {
        blockedReasonKo = "이 화면에서는 열 수 없어요. 해당 패널에서 여세요.";
      } else if (route.requires === "text" && !context.textConfigured) {
        blockedReasonKo = "텍스트 AI 연결이 필요해요.";
      } else if (route.requires === "image" && !context.imageConfigured) {
        blockedReasonKo = route.id === "colorize"
          ? "이미지 AI 연결이 필요해요. 그림 레이어의 자동 채색 힌트는 연결 없이 돼요."
          : "이미지 AI 연결이 필요해요.";
      }
      return Object.freeze({
        route,
        available: blockedReasonKo === null,
        blockedReasonKo,
      });
    }),
  );
}

export interface StudioAgentEntryResolution {
  readonly routeState: StudioAgentRouteState | null;
  readonly matchedBy: "choice" | "keyword" | "none";
  /** 막힌 경로 대신 갈 수 있는 첫 경로. */
  readonly alternative: StudioAgentRouteState | null;
  readonly summaryKo: string;
}

/**
 * 지시 한 줄을 경로 하나로 정한다. 직접 고른 경로가 키워드보다 먼저다.
 * 맞는 경로가 없으면 고르라고 하고, 막힌 경로면 대안을 함께 준다.
 */
export function resolveStudioAgentEntry(input: {
  readonly prompt: string;
  readonly chosenRouteId?: StudioAgentRouteId | null;
  readonly context: StudioAgentEntryContext;
}): StudioAgentEntryResolution {
  const states = buildStudioAgentRouteStates(input.context);
  const prompt = input.prompt.trim();
  let matched: StudioAgentRouteState | null = null;
  let matchedBy: StudioAgentEntryResolution["matchedBy"] = "none";

  if (input.chosenRouteId) {
    matched = states.find((item) => item.route.id === input.chosenRouteId) ?? null;
    if (matched) matchedBy = "choice";
  }
  if (!matched && prompt) {
    let bestScore = 0;
    for (const item of states) {
      const score = item.route.keywords.filter((keyword) =>
        prompt.includes(keyword),
      ).length;
      if (score > bestScore) {
        bestScore = score;
        matched = item;
      }
    }
    if (matched) matchedBy = "keyword";
  }

  if (!matched) {
    return Object.freeze({
      routeState: null,
      matchedBy,
      alternative: states.find((item) => item.available) ?? null,
      summaryKo: prompt
        ? "어디로 보낼지 정하지 못했어요. 아래에서 골라 주세요."
        : "한 줄로 지시하거나 아래에서 골라 주세요.",
    });
  }
  const alternative = matched.available
    ? null
    : (states.find(
        (item) => item.available && item.route.stage === matched.route.stage,
      ) ??
      states.find((item) => item.available) ??
      null);
  return Object.freeze({
    routeState: matched,
    matchedBy,
    alternative,
    summaryKo: matched.available
      ? resolveJosa`${matched.route.labelKo}(으)로 보낼게요.`
      : resolveJosa`${matched.route.labelKo}은(는) 지금 열 수 없어요. ${matched.blockedReasonKo ?? ""}`.trim(),
  });
}
