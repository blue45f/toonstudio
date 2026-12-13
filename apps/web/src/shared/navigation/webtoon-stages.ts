/** 작품을 설명하는 화면과 실제 작업 도구가 같은 이름, 그림, 순서를 사용한다. */
export const WEBTOON_STAGES = {
  plan: { ko: "기획", en: "Plan", art: "plan", href: "/story-lab" },
  world: { ko: "캐릭터·세계", en: "Cast & world", art: "assets", href: "/studio/assets/characters/new" },
  script: { ko: "대본·콘티", en: "Script & board", art: "storyboard", href: "/studio/comic" },
  art: { ko: "작화", en: "Art", art: "create", href: "/create" },
  review: { ko: "검수·협업", en: "Review", art: "review", href: "/production/projects/sample-project/review" },
  save: { ko: "저장·내보내기", en: "Save & export", art: "recovery", href: "/studio/publish" },
  release: { ko: "연재 관리", en: "Series", art: "publish", href: "/production" },
} as const;

export type WebtoonStageId = keyof typeof WEBTOON_STAGES;
