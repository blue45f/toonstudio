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
  {
    id: "together",
    href: "/production",
    art: "together",
    pigment: "collab",
    destination: { ko: "마감·검수", en: "Deadlines & review" },
    badge: { ko: "회차 협업", en: "Team flow" },
    title: { ko: "연재 관리", en: "Manage your series" },
    line: { ko: "팀 마감과 수정 요청을 챙기고 완성작을 독자 발견으로 이어 줘요.", en: "Track deadlines and team notes, then connect finished episodes to reader discovery." },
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
    line: { ko: "앱을 받지 않고 2D 작화부터 3D 무대·작품 발견까지 바로 열어요.", en: "Open 2D drawing, 3D staging, and story discovery right in your browser." },
  },
  {
    id: "local",
    pigment: "market",
    chip: { ko: "LOCAL · 자동저장", en: "LOCAL · Auto-save" },
    title: { ko: "이 브라우저에 먼저 저장", en: "Saved in this browser first" },
    line: { ko: "로그인하지 않아도 작업한 원고와 소재 설정이 이 기기에 남아요.", en: "Even without an account, your pages and asset setup stay on this device." },
  },
  {
    id: "psd",
    pigment: "3d",
    chip: { ko: "PSD · 레이어 유지", en: "PSD · Layers intact" },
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
