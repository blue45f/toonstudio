import type { CompetitorPlatformId } from "./webtoon-platform-rea-ledger";

/** 작품 찾기의 첫 화면에서는 다른 화면의 라우팅 정보와 무관하게 이 목록만 읽는다. */
export type DiscoverSerializationTrackId =
  | "all"
  | "originals"
  | "canvas"
  | "wait-free"
  | "cuts-short";

export interface DiscoverSerializationTrack {
  readonly id: DiscoverSerializationTrackId;
  readonly label: string;
  readonly badge: string;
  readonly description: string;
  readonly primaryRoute: string;
  readonly secondaryRoute: string;
  readonly secondaryLabel: string;
  readonly derivedFrom: readonly CompetitorPlatformId[];
}

export const DISCOVER_SERIALIZATION_TRACKS: readonly DiscoverSerializationTrack[] = Object.freeze([
  {
    id: "all",
    label: "전체 통합 트랙",
    badge: "ALL TRACKS",
    description: "정식 요일연재, 오픈 캔버스·베스트도전, 기다무, 숏폼 컷츠를 한곳에서 둘러봐요.",
    primaryRoute: "/explore",
    secondaryRoute: "/ranking",
    secondaryLabel: "실시간 랭킹",
    derivedFrom: ["naver-webtoon", "kakaopage", "webtoons-global", "mangaplus"],
  },
  {
    id: "originals",
    label: "정식 연재 (ORIGINALS)",
    badge: "ORIGINALS",
    description: "요일별 정기 연재작과 이번 주 화제작을 둘러봐요.",
    primaryRoute: "/calendar",
    secondaryRoute: "/ranking",
    secondaryLabel: "오리지널 랭킹",
    derivedFrom: ["naver-webtoon", "webtoons-global", "kakao-webtoon"],
  },
  {
    id: "canvas",
    label: "오픈 연재 (CANVAS · 베스트도전)",
    badge: "CANVAS",
    description: "창작자가 자유롭게 연재하고 독자 반응으로 정식 승격하는 오픈 리그예요.",
    primaryRoute: "/community",
    secondaryRoute: "/create",
    secondaryLabel: "캔버스 연재 시작",
    derivedFrom: ["naver-best-challenge", "webtoons-canvas", "postype"],
  },
  {
    id: "wait-free",
    label: "기다무 · 무료 공개 (WUF)",
    badge: "WUF · FREE",
    description: "일정 시간마다 무료로 열리는 작품과 전 회차 무료 작품을 모아 봐요.",
    primaryRoute: "/calendar",
    secondaryRoute: "/explore",
    secondaryLabel: "기다무 작품 탐색",
    derivedFrom: ["kakaopage", "kakao-webtoon", "mrblue-webtoon", "tapas"],
  },
  {
    id: "cuts-short",
    label: "숏폼 컷츠 · 무빙 예고편",
    badge: "SHORT-VOD",
    description: "1분 안팎의 컷츠 애니메이션과 무빙툰 예고편으로 취향에 맞는 작품을 바로 찾아요.",
    primaryRoute: "/promo-library",
    secondaryRoute: "/cuts",
    secondaryLabel: "컷츠 피드 열기",
    derivedFrom: ["naver-webtoon", "kakaopage", "bomtoon"],
  },
]);
