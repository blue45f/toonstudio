// 조치 문장은 리졸버가 소유하고, 생산자는 조치 코드만 고른다 (A4 D4, R15).
// 매칭 입력은 SVG skip의 매칭 토큰(구조화 라벨은 코드, 문자열 라벨은 원문)과
// 구조 사유 문자열이다 — 코드 매칭이 문자열 매칭보다 먼저다.
const FIDELITY_ACTIONS: readonly { readonly match: RegExp; readonly actionCode: string }[] = [
  { match: /자동 줄바꿈/u, actionCode: "wrap" },
  { match: /세로쓰기/u, actionCode: "vertical" },
  { match: /외부 주소/u, actionCode: "external" },
  { match: /혼합 모드|클리핑 마스크|아래 레이어로 자르기/u, actionCode: "blend" },
  { match: /픽셀 필터·색보정/u, actionCode: "filterEffect" },
  { match: /중복 요소 id|연결된 컷|연결되지 않은 레이어 그룹|레이어 그룹 변형|올바르지 않(?:습니다|아요)/u, actionCode: "structure" },
];

const FIDELITY_ACTION_BY_SKIP_CODE: Readonly<Record<string, string>> = {
  manualWrapOnly: "wrap",
  verticalLatinApprox: "vertical",
  verticalBubbleLatinApprox: "vertical",
  blendModeUnsupported: "blend",
  blendModeApproximated: "blend",
  clipMaskUnsupported: "blend",
};

/** 그대로 옮기지 못한 까닭 하나에 맞는 조치 코드. */
export function fidelityActionCode(label: string): string {
  return FIDELITY_ACTION_BY_SKIP_CODE[label]
    ?? FIDELITY_ACTIONS.find((entry) => entry.match.test(label))?.actionCode
    ?? "fallback";
}
