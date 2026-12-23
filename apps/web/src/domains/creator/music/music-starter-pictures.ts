import type { SceneId } from "@/shared/components/scene/scene-media";

export interface StarterPicture {
  readonly ko: string;
  readonly en: string;
  readonly scene?: SceneId;
  /** `public/brand/ink-tide/genres`의 그림 이름. */
  readonly image?: string;
}

export const MUSIC_STARTER_PICTURES: Readonly<Record<string, StarterPicture>> = {
  "opening-youth": { ko: "청춘 오프닝", en: "Youth OP", scene: "leap" },
  "ending-afterglow": { ko: "감성 엔딩", en: "Soft ED", scene: "sunset" },
  "fantasy-theme": { ko: "판타지", en: "Fantasy", image: "fantasy" },
  "romance-theme": { ko: "로맨스", en: "Romance", image: "romance" },
  "battle-theme": { ko: "액션", en: "Action", image: "action" },
  "creator-theme": { ko: "창작", en: "Creator", scene: "draw" },
  "city-pop-character": { ko: "시티팝", en: "City pop", scene: "lantern" },
};

export const MUSIC_THEME_PICTURES: Readonly<Record<string, StarterPicture>> = {
  "first-confession": { ko: "첫 고백", en: "Confession", image: "romance" },
  "royal-ball": { ko: "궁정의 밤", en: "Royal ball", image: "ballroom" },
  "regression-awakening": { ko: "회귀", en: "Regression", image: "portal" },
  "hunter-raid": { ko: "헌터", en: "Hunter", image: "treasure" },
  "martial-duel": { ko: "무협", en: "Martial", image: "wuxia" },
  "fantasy-discovery": { ko: "판타지", en: "Fantasy", image: "fantasy" },
  "mystery-reveal": { ko: "반전", en: "Twist", image: "mystery" },
  "vertical-horror": { ko: "공포", en: "Horror", image: "horror" },
  "campus-youth": { ko: "학교", en: "Campus", image: "classroom" },
  "office-tension": { ko: "오피스", en: "Office", image: "drama" },
  "healing-day": { ko: "힐링", en: "Healing", image: "daily" },
  "ending-afterglow": { ko: "여운", en: "Afterglow", scene: "sunset" },
};
