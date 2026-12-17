/**
 * 홈 히어로 아래 네 밴드(시작 · 10초 체험 · 증거 · 마지막 한 번 더)의 문구와 그림.
 * 그림은 직접 그린 원고 카드(정적 SVG, scripts/generate-home-scene-stage.mjs가 만든다)를 쓴다.
 */

export interface HomeBandCopy {
  readonly ko: string;
  readonly en: string;
}

export type HomeStartPathId = "draw" | "story" | "together";

/** 원고 카드 그림 이름. `/create` 시작 카드도 같은 파일을 쓴다. */
export type ManuscriptCardArt = "start" | "story" | "together";

export interface HomeStartPath {
  readonly id: HomeStartPathId;
  /** 스크립트가 늦게 뜨거나 새 탭으로 열 때 가는 주소. "바로 그리기"는 누르는 순간 새 원고를 만든다. */
  readonly href: string;
  readonly art: ManuscriptCardArt;
  readonly pigment: "draw" | "character" | "collab";
  readonly destination: HomeBandCopy;
  readonly badge: HomeBandCopy;
  readonly title: HomeBandCopy;
  readonly line: HomeBandCopy;
}

export const HOME_START_PATHS: readonly HomeStartPath[] = [
  {
    id: "together",
    href: "/production",
    art: "together",
    pigment: "collab",
    destination: { ko: "검토·승인 인박스", en: "Review inbox" },
    badge: { ko: "회차 협업", en: "Team flow" },
    title: { ko: "팀 협업·승인", en: "Team review & approval" },
    line: { ko: "팀 마감과 수정 요청을 챙겨요. 완성작은 출고 후 독자 발견에서 소개돼요.", en: "Track deadlines and team notes. Finished episodes are featured in reader discovery after release." },
  },
  {
    id: "draw",
    href: "/create",
    art: "start",
    pigment: "draw",
    destination: { ko: "새 캔버스", en: "New canvas" },
    badge: { ko: "즉시 작화", en: "Instant canvas" },
    title: { ko: "바로 그리기", en: "Start drawing" },
    line: { ko: "빈 원고에 첫 선을 긋고 3D 배경과 소재를 바로 얹어요.", en: "Draw your first line and layer 3D sets and assets right on the page." },
  },
  {
    id: "story",
    href: "/create?intent=my-story",
    art: "story",
    pigment: "character",
    destination: { ko: "콘티·대사", en: "Storyboard & dialogue" },
    badge: { ko: "장면 구성", en: "Scene draft" },
    title: { ko: "이야기부터 만들기", en: "Start with a story" },
    line: { ko: "아이디어를 장면과 대사로 엮고 3D 캐릭터 구도를 잡아요.", en: "Shape ideas into scenes, dialogue, and 3D character framing." },
  },
];

/**
 * 첫 화면 샘플 회차 체험 동선. 샘플 프로젝트(production-sample-journey의
 * PRODUCTION_SAMPLE_STEPS가 정본 여정)의 기존 화면으로만 잇는다. 라우터는 건드리지 않는다.
 * 샘플에서는 실제 초대·공유 링크를 발급하지 않으므로(ProductionTeamInviteAndGuideSection 가드)
 * 세 번째 단계는 링크가 놓이는 원고·버전 화면 확인까지로 적는다.
 */
export interface HomeSampleReviewStep {
  readonly id: "open" | "mark" | "share";
  readonly href: string;
  readonly title: HomeBandCopy;
  readonly line: HomeBandCopy;
}

export const HOME_SAMPLE_REVIEW_STEPS: readonly HomeSampleReviewStep[] = [
  {
    id: "open",
    href: "/production/projects/sample-project/overview",
    title: { ko: "샘플 회차 열기", en: "Open the sample episode" },
    line: { ko: "가입 없이 예시 팀의 12화 진행 상황을 그대로 열어 봐요.", en: "Open a sample team's episode 12 progress, no sign-up needed." },
  },
  {
    id: "mark",
    href: "/production/projects/sample-project/episodes/episode-12",
    title: { ko: "컷에 수정 의견 남기기", en: "Mark a cut for revision" },
    line: { ko: "검수 룸에서 고칠 컷을 골라 의견을 붙이고 승인 상태를 확인해요.", en: "In the review room, pick a cut, leave a note, and check its approval status." },
  },
  {
    id: "share",
    href: "/production/projects/sample-project/manuscripts",
    title: { ko: "버전과 공유 링크 확인", en: "Check versions and share links" },
    line: { ko: "원고·버전에서 최신본과 최종본을 구분해요. 실제 공유 링크 발급은 내 프로젝트에서 해요.", en: "Tell the latest draft from the final version. Real share links are issued from your own project." },
  },
];

export type HomeProofId = "browser" | "local" | "psd";

export interface HomeProofItem {
  readonly id: HomeProofId;
  readonly pigment: "draw" | "market" | "3d";
  readonly chip: HomeBandCopy;
  readonly title: HomeBandCopy;
  readonly line: HomeBandCopy;
}

/**
 * 증거 밴드의 세 줄. 코드로 확인한 사실만 쓴다.
 * - browser: 설치 없이 웹 주소에서 편집기가 열린다.
 * - local: "바로 그리기"는 로그인 없이 이 브라우저 저장소에 새 원고를 만든다(studio-quick-start-launch).
 * - psd: PSD 레이어·마스크 가져오기(studio-psd-import, studio-interchange-capabilities의 psd import).
 *   원고를 PSD로 내보내는 길은 확인하지 못해 "가져오기"만 쓴다.
 */
export const HOME_PROOFS: readonly HomeProofItem[] = [
  {
    id: "browser",
    pigment: "draw",
    chip: { ko: "WEB · 무설치", en: "WEB · Instant" },
    title: { ko: "설치 없이 브라우저에서", en: "Nothing to install" },
    line: { ko: "앱을 받지 않고 2D 작화부터 3D 배경, 팀 검수·승인까지 바로 열어요.", en: "Open 2D drawing, 3D backgrounds, and team review and approval right in your browser." },
  },
  {
    id: "local",
    pigment: "market",
    chip: { ko: "LOCAL · 자동저장", en: "LOCAL · Auto-save" },
    title: { ko: "이 브라우저에 먼저 저장", en: "Saved in this browser first" },
    line: { ko: "로그인하지 않아도 이 브라우저에 저장돼요. 브라우저 저장 공간을 지우면 사라질 수 있어요.", en: "Saved in this browser even without an account. Clearing browser storage can remove it." },
  },
  {
    id: "psd",
    pigment: "3d",
    chip: { ko: "PSD · 레이어 가져오기", en: "PSD · Layer import" },
    title: { ko: "PSD 레이어째 불러오기", en: "Bring in PSD layers" },
    line: { ko: "쓰던 PSD 파일을 레이어 단위로 가져와 바로 이어 그려요.", en: "Import your existing PSD files layer by layer and keep drawing." },
  },
];

/** 폰(밴드가 한 줄 행으로 바뀌는 폭)에서는 세로 판(4:5), 그 밖에는 가로 판(16:10)을 쓴다. */
export const MANUSCRIPT_CARD_TALL_QUERY = "(max-width: 767px)";

export function manuscriptCardArt(art: ManuscriptCardArt) {
  return {
    tall: `/brand/manuscript-cards/${art}-tall.svg`,
    wide: `/brand/manuscript-cards/${art}-wide.svg`,
  } as const;
}

/** 마무리 밴드 그림: 리마스터 2x WebP(가로 1600×900 · 모바일 세로 900×1200). */
export const HOME_FINALE_ART = {
  tall: "/brand/home/finale-tall.webp",
  wide: "/brand/home/finale-wide.webp",
  wideWidth: 1600,
  wideHeight: 900,
} as const;
