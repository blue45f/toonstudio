import type { PlatformId } from "@/shared/lib/types";

/** 장르의 영어 이름. 한국어는 GENRES가 정본이다. */
const GENRE_EN: Readonly<Record<string, string>> = {
  로맨스: "Romance",
  로판: "Romance fantasy",
  판타지: "Fantasy",
  현판: "Modern fantasy",
  무협: "Martial arts",
  액션: "Action",
  스릴러: "Thriller",
  미스터리: "Mystery",
  드라마: "Drama",
  일상: "Slice of life",
  코미디: "Comedy",
  학원: "School",
  스포츠: "Sports",
  공포: "Horror",
  SF: "Sci-fi",
  역사: "Historical",
  BL: "BL",
  게임판타지: "Game fantasy",
};

/** 표에 없는 장르는 받은 이름을 그대로 돌려준다. */
export function genreEn(genre: string): string {
  return GENRE_EN[genre] ?? genre;
}

/** 플랫폼의 영어 이름. 한국어는 PLATFORMS가 정본이다. */
export const PLATFORM_EN: Readonly<Record<PlatformId, string>> = {
  "naver-webtoon": "Naver Webtoon",
  "naver-series": "Naver Series",
  "kakao-page": "KakaoPage",
  "kakao-webtoon": "Kakao Webtoon",
  ridi: "RIDI",
  munpia: "Munpia",
  joara: "Joara",
  novelpia: "Novelpia",
  lezhin: "Lezhin Comics",
  bomtoon: "Bomtoon",
  toptoon: "Toptoon",
  postype: "Postype",
  mrblue: "Mr.Blue",
  comico: "Comico",
  toomics: "Toomics",
  bookcube: "Bookcube",
  onestory: "Onestory",
  kyobo: "Kyobo Book",
  yes24: "YES24",
  kmas: "KMAS Archive",
};
