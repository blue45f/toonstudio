/**
 * 모바일 3단계 작품 시작 스텝퍼와 서브라우터 탐색 패널의 정본 데이터 정의.
 * React Fast Refresh 경계를 지키기 위해 순수 상수·헬퍼를 TSX 컴포넌트와 분리한다.
 */

import type { NavigationDirection } from "./view-transition-policy";

export type CreateStepperStepId = "format" | "template" | "launch";

export interface CreateStepperStepMeta {
  readonly id: CreateStepperStepId;
  readonly stepNumber: 1 | 2 | 3;
  readonly routePath: "/create/format" | "/create/template" | "/create/launch";
  readonly label: string;
  readonly subtitle: string;
}

export const CREATE_STEPPER_STEPS: readonly CreateStepperStepMeta[] = [
  {
    id: "format",
    stepNumber: 1,
    routePath: "/create/format",
    label: "판형 선택",
    subtitle: "연재나 발행 규격 하나만 고르면 캔버스 비율이 바로 맞춰집니다.",
  },
  {
    id: "template",
    stepNumber: 2,
    routePath: "/create/template",
    label: "시작 방식",
    subtitle: "빈 원고, 3D 배경 세트, 4컷 콘티 가운데 원하는 출발점을 선택하세요.",
  },
  {
    id: "launch",
    stepNumber: 3,
    routePath: "/create/launch",
    label: "바로 시작",
    subtitle: "설정을 확인한 뒤 하단 버튼으로 작업실을 즉시 엽니다.",
  },
];

export type MobileFormatOptionId = "webtoon-vertical" | "insta-cuttoon" | "print-b5";

export interface MobileFormatOption {
  readonly id: MobileFormatOptionId;
  readonly label: string;
  readonly spec: string;
  readonly note: string;
}

export const DEFAULT_MOBILE_FORMAT_OPTION: MobileFormatOption = {
  id: "webtoon-vertical",
  label: "세로 웹툰",
  spec: "800 × 1280px",
  note: "세로 스크롤 연재 기본 규격",
};

/** 1단계(판형 선택) — 모바일 인지 부하를 줄이기 위해 최대 3개 선택지만 제공한다. */
export const MOBILE_FORMAT_OPTIONS: readonly MobileFormatOption[] = [
  DEFAULT_MOBILE_FORMAT_OPTION,
  {
    id: "insta-cuttoon",
    label: "인스타 4:5 컷툰",
    spec: "1080 × 1350px",
    note: "SNS 슬라이드·카드형 연재 최적화",
  },
  {
    id: "print-b5",
    label: "단행본 B5",
    spec: "257 × 182mm · 350dpi",
    note: "출판·인쇄 재단 여백과 안전선 포함",
  },
];

export type MobileStarterOptionId = "blank-canvas" | "bg3d-starter" | "four-cut-conti";

export interface MobileStarterOption {
  readonly id: MobileStarterOptionId;
  readonly label: string;
  readonly spec: string;
  readonly note: string;
  readonly targetWorkspacePath: "/studio/canvas" | "/studio/bg3d" | "/studio/comic";
}

export const DEFAULT_MOBILE_STARTER_OPTION: MobileStarterOption = {
  id: "blank-canvas",
  label: "빈 원고",
  spec: "선화·스케치 2레이어",
  note: "불필요한 설정 없이 즉시 드로잉 시작",
  targetWorkspacePath: "/studio/canvas",
};

/** 2단계(시작 방식) — 최대 3개 출발점만 제공한다. */
export const MOBILE_STARTER_OPTIONS: readonly MobileStarterOption[] = [
  DEFAULT_MOBILE_STARTER_OPTION,
  {
    id: "bg3d-starter",
    label: "3D 배경 세트 시작",
    spec: "실내·거리 3D 스테이지",
    note: "카메라 구도와 조명을 먼저 잡은 뒤 작화",
    targetWorkspacePath: "/studio/bg3d",
  },
  {
    id: "four-cut-conti",
    label: "4컷 콘티 템플릿",
    spec: "컷 분할 · 말풍선 가이드",
    note: "컷 흐름과 대사 배치를 빠르게 구성",
    targetWorkspacePath: "/studio/comic",
  },
];

export function findMobileFormatOption(id: MobileFormatOptionId): MobileFormatOption {
  return (
    MOBILE_FORMAT_OPTIONS.find((option) => option.id === id)
    ?? DEFAULT_MOBILE_FORMAT_OPTION
  );
}

export function findMobileStarterOption(id: MobileStarterOptionId): MobileStarterOption {
  return (
    MOBILE_STARTER_OPTIONS.find((option) => option.id === id)
    ?? DEFAULT_MOBILE_STARTER_OPTION
  );
}

export function buildMobileCreateLaunchHref(input: {
  readonly formatId: MobileFormatOptionId;
  readonly starterId: MobileStarterOptionId;
  readonly title?: string;
}): string {
  const format = findMobileFormatOption(input.formatId);
  const starter = findMobileStarterOption(input.starterId);
  const params = new URLSearchParams();
  params.set("format", format.id);
  params.set("starter", starter.id);
  const trimmedTitle = input.title?.trim().slice(0, 64);
  if (trimmedTitle) {
    params.set("title", trimmedTitle);
  }
  return `${starter.targetWorkspacePath}?${params.toString()}`;
}

export interface TransitionSimulationPreset {
  readonly id: string;
  readonly label: string;
  readonly fromPath: string;
  readonly toPath: string;
  readonly direction: NavigationDirection;
}

export const VIEW_TRANSITION_SIMULATION_PRESETS: readonly TransitionSimulationPreset[] = [
  {
    id: "discovery-morph",
    label: "탐색 → 작품 상세 (모프)",
    fromPath: "/discover",
    toPath: "/titles/starlight-01",
    direction: "push",
  },
  {
    id: "studio-instant",
    label: "캔버스 ↔ 3D 배경 (즉시 0ms)",
    fromPath: "/studio/canvas",
    toPath: "/studio/bg3d",
    direction: "replace",
  },
  {
    id: "production-review",
    label: "조직 현황 → 회차 검수룸",
    fromPath: "/org/atelier-seoul/overview",
    toPath: "/production/proj-01/episodes/ep-12/review",
    direction: "push",
  },
  {
    id: "guide-devices",
    label: "기능 챕터 → 기기 안내",
    fromPath: "/features/drawing",
    toPath: "/devices",
    direction: "push",
  },
  {
    id: "stepper-push",
    label: "모바일 시작 1 → 2단계",
    fromPath: "/create/format",
    toPath: "/create/template",
    direction: "push",
  },
];

export const SIMULATOR_ROUTE_OPTIONS: readonly { readonly path: string; readonly label: string }[] = [
  { path: "/", label: "/ · 홈 (발견)" },
  { path: "/discover", label: "/discover · 작품 탐색" },
  { path: "/titles/starlight-01", label: "/titles/starlight-01 · 작품 상세" },
  { path: "/ranking", label: "/ranking · 랭킹" },
  { path: "/showcase", label: "/showcase · 쇼케이스" },
  { path: "/create/format", label: "/create/format · 시작 1단계" },
  { path: "/create/template", label: "/create/template · 시작 2단계" },
  { path: "/create/launch", label: "/create/launch · 시작 3단계" },
  { path: "/studio/canvas", label: "/studio/canvas · 2D 캔버스" },
  { path: "/studio/comic", label: "/studio/comic · 만화 편집" },
  { path: "/studio/bg3d", label: "/studio/bg3d · 3D 배경" },
  { path: "/studio/space", label: "/studio/space · 가상 공간" },
  { path: "/studio/companion/navigator", label: "/studio/companion/navigator · 컴패니언" },
  { path: "/org/atelier-seoul/overview", label: "/org/:id/overview · 조직 현황" },
  { path: "/org/atelier-seoul/vault", label: "/org/:id/vault · 에셋 보관함" },
  { path: "/production/proj-01/episodes/ep-12/review", label: "/production/:id/episodes/:ep/review · 검수룸" },
  { path: "/about/workflow", label: "/about/workflow · 제작 흐름 안내" },
  { path: "/features/drawing", label: "/features/drawing · 기능 2D 작화" },
  { path: "/devices", label: "/devices · 기기·펜 호환" },
  { path: "/ir/moat", label: "/ir/moat · IR 기술 해자" },
  { path: "/labs/motion", label: "/labs/motion · 모션 랩" },
];
