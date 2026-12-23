/** 장르 그림 — genre-color 와 같은 장르 이름을 키로 쓴다. 글을 읽지 않고 그림으로 고르게 한다. */
const GENRE_ART: Readonly<Record<string, string>> = {
  로맨스: "romance",
  로판: "ballroom",
  BL: "earphones",
  판타지: "fantasy",
  현판: "portal",
  SF: "scifi",
  게임판타지: "treasure",
  미스터리: "mystery",
  스릴러: "thriller",
  공포: "horror",
  일상: "daily",
  스포츠: "sports",
  코미디: "comedy",
  학원: "classroom",
  역사: "historical",
  드라마: "drama",
  무협: "wuxia",
  액션: "action",
};

/** 정사각 480px 그림 주소. 그림이 없는 장르는 undefined — 부르는 쪽이 색으로 대신한다. */
export function genreArt(genre: string): string | undefined {
  const name = Object.hasOwn(GENRE_ART, genre) ? GENRE_ART[genre] : undefined;
  return name ? `/brand/ink-tide/genres/${name}.webp` : undefined;
}
