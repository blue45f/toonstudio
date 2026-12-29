import type { SceneId } from "@/shared/components/scene/scene-media";

/**
 * 공개 홈의 장면 순서와 이름표. 홈은 한 편의 짧은 웹툰이다:
 * 첫 컷(courier) → 그리기 → 이야기 → 함께 → 직접 그려 보는 칸 → 노을(연재).
 * 시작 카드 그림(HOME_START_PATHS·manuscriptCardArt)은 원고 카드 생성기와 시험이 함께 쓴다.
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

/** 폰(밴드가 한 줄 행으로 바뀌는 폭)에서는 세로 판(4:5), 그 밖에는 가로 판(16:10)을 쓴다. */
export const MANUSCRIPT_CARD_TALL_QUERY = "(max-width: 767px)";

export function manuscriptCardArt(art: ManuscriptCardArt) {
  return {
    tall: `/brand/manuscript-cards/${art}-tall.svg`,
    wide: `/brand/manuscript-cards/${art}-wide.svg`,
  } as const;
}

/** 직접 그려 보는 칸의 id. "그리기" 컷이 이 칸으로 내려간다. */
export const HOME_TRY_ANCHOR = "home-try";

/** rise: 오른쪽이 올라간 사선. fall: 오른쪽이 내려간 사선. 다음 컷의 윗변이 같은 기울기로 이어진다. */
export type HomeCutEdge = "rise" | "fall";

export interface HomeStoryCut {
  readonly id: "draw" | "story" | "crew";
  readonly scene: SceneId;
  readonly href: string;
  readonly edge: HomeCutEdge;
  /** 그림을 누르면 할 수 있는 일. */
  readonly label: HomeBandCopy;
  /** 화면 읽기에 들려줄 행선지. */
  readonly name: HomeBandCopy;
}

export const HOME_STORY_CUTS: readonly HomeStoryCut[] = [
  {
    id: "draw",
    scene: "draw",
    href: `#${HOME_TRY_ANCHOR}`,
    edge: "rise",
    label: { ko: "여기서 그려 보기", en: "Try drawing here" },
    name: { ko: "여기서 그려 보기, 아래 연습장으로 이동", en: "Try drawing here, jump to the sketchpad" },
  },
  {
    id: "story",
    scene: "story",
    href: "/create?intent=my-story",
    edge: "fall",
    label: { ko: "이야기로 시작하기", en: "Start with a story" },
    name: { ko: "이야기로 시작하기, 콘티와 대사 만들기", en: "Start with a story, plan panels and dialogue" },
  },
  {
    id: "crew",
    scene: "chase",
    href: "/production/projects/sample-project/overview",
    edge: "rise",
    label: { ko: "팀 작업 둘러보기", en: "Explore team projects" },
    name: { ko: "팀 작업 둘러보기, 예시 프로젝트 검토와 승인", en: "Explore team projects, review and approve a sample" },
  },
];

export interface HomeMoreLink {
  readonly id: "tour" | "production" | "discover";
  readonly href: string;
  readonly label: HomeBandCopy;
}

/** 마지막 컷 ⋯ 안의 길. 예전 홈의 둘째 행동(팀 협업·소개·시연·독자 발견)이 여기로 왔다. */
export const HOME_MORE_LINKS: readonly HomeMoreLink[] = [
  { id: "tour", href: "/product-tour", label: { ko: "제품 투어", en: "Product tour" } },
  { id: "production", href: "/production", label: { ko: "연재 관리", en: "Series" } },
  { id: "discover", href: "/discover", label: { ko: "작품 찾기", en: "Discover" } },
];
