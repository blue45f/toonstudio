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
  readonly destination: HomeBandCopy;
  readonly title: HomeBandCopy;
  readonly line: HomeBandCopy;
}

export const HOME_START_PATHS: readonly HomeStartPath[] = [
  {
    id: "draw",
    href: "/create",
    art: "start",
    destination: { ko: "새 캔버스", en: "New canvas" },
    title: { ko: "바로 그리기", en: "Start drawing" },
    line: { ko: "탭 한 번에 새 웹툰 캔버스가 열려요.", en: "One tap opens a fresh webtoon canvas." },
  },
  {
    id: "story",
    href: "/create?intent=my-story",
    art: "story",
    destination: { ko: "콘티·대사", en: "Storyboard & dialogue" },
    title: { ko: "이야기부터 만들기", en: "Start with a story" },
    line: { ko: "아이디어를 장면과 대사로 풀어요.", en: "Turn an idea into scenes and dialogue." },
  },
  {
    id: "together",
    href: "/production",
    art: "together",
    destination: { ko: "팀 제작·검수", en: "Team production & review" },
    title: { ko: "함께 완성하기", en: "Finish it together" },
    line: { ko: "일정·검수·수정 요청을 팀과 나눠요.", en: "Share schedules, reviews and revision requests with your team." },
  },
];

export type HomeProofId = "browser" | "local" | "psd";

/**
 * 증거 밴드의 세 줄. 코드로 확인한 사실만 쓴다.
 * - browser: 설치 없이 웹 주소에서 편집기가 열린다.
 * - local: "바로 그리기"는 로그인 없이 이 브라우저 저장소에 새 원고를 만든다(studio-quick-start-launch).
 * - psd: PSD 레이어·마스크 가져오기(studio-psd-import, studio-interchange-capabilities의 psd import).
 *   원고를 PSD로 내보내는 길은 확인하지 못해 "가져오기"만 쓴다.
 */
export const HOME_PROOFS: readonly { readonly id: HomeProofId; readonly title: HomeBandCopy; readonly line: HomeBandCopy }[] = [
  {
    id: "browser",
    title: { ko: "설치 없이 브라우저에서", en: "Nothing to install" },
    line: { ko: "앱을 받지 않고 이 주소에서 바로 그려요.", en: "Open this page and start drawing in your browser." },
  },
  {
    id: "local",
    title: { ko: "이 브라우저에 먼저 저장", en: "Saved in this browser first" },
    line: { ko: "로그인하지 않아도 만든 원고가 이 기기에 남아요.", en: "Even without an account, your pages stay on this device." },
  },
  {
    id: "psd",
    title: { ko: "PSD 레이어째 불러오기", en: "Bring in PSD layers" },
    line: { ko: "쓰던 PSD 파일을 레이어 단위로 가져와요.", en: "Import your existing PSD files layer by layer." },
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

/** 마무리 밴드 그림: 완성본(휴대폰 화면의 세로 원고). 시작 카드 셋과 다른 컷이다(생성기가 만든다). */
export const HOME_FINALE_ART = {
  tall: "/brand/home/finale-tall.svg",
  wide: "/brand/home/finale-wide.svg",
} as const;
