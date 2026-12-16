/**
 * 여정 밖·고비용 후속 기반 모델 색인.
 *
 * 전부 골격이다: 실행, 결제, 외부 호출, 자격 증명 보관은 포함하지 않는다.
 * 각 모델의 연결 조건은 docs/features/high-cost-foundations.md에 적는다.
 */
export * from "./character-model-training";
export * from "./external-publish";
export * from "./frame-animation";
export * from "./pose-scanner";
export * from "./print-intake";
export * from "./serial-platform";
export * from "./shortform-conversion";
export * from "./subscription-material-market";

export const HIGH_COST_FOUNDATION_MODULES = [
  { id: "character-model-training", label: "캐릭터 모델 학습", gate: "자격·비용·권리 정책 확정" },
  { id: "pose-scanner", label: "포즈 스캐너", gate: "추정 실행과 서버 전송 정책 확정" },
  { id: "subscription-material-market", label: "구독 소재 마켓", gate: "과금 결정과 사업자등록" },
  { id: "serial-platform", label: "연재 플랫폼", gate: "공개 정책과 독자 지표 범위 확정" },
  { id: "print-intake", label: "인쇄 입고", gate: "인쇄소 규격·제출 방식 확정" },
  { id: "frame-animation", label: "프레임 애니메이션", gate: "재생·렌더링 범위 확정" },
  { id: "shortform-conversion", label: "숏폼 변환", gate: "영상 렌더링 비용 확정" },
  { id: "external-publish", label: "외부 게시 연동", gate: "자격 증명 보관 방식 확정" },
] as const;
