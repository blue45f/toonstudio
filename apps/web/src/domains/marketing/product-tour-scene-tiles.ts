import type { SceneId } from "@/shared/components/scene/scene-media";

import type { ProductTourChapterId } from "./product-tour-content";

export interface ProductTourSceneTile {
  readonly scene: SceneId;
  readonly ko: string;
  readonly en: string;
}

/** 투어 장면의 그림과 짧은 이름. 전체 제목과 설명은 PRODUCT_TOUR.chapters에 있다. */
export const PRODUCT_TOUR_SCENE_TILES: Readonly<Record<ProductTourChapterId, ProductTourSceneTile>> = {
  overview: { scene: "desk", ko: "소개", en: "Intro" },
  plan: { scene: "story", ko: "기획", en: "Plan" },
  draw: { scene: "draw", ko: "그리기", en: "Draw" },
  comic: { scene: "slice", ko: "컷", en: "Panels" },
  "three-d": { scene: "pose", ko: "3D", en: "3D" },
  space: { scene: "together", ko: "작업실", en: "Studio" },
  assist: { scene: "engine", ko: "AI", en: "AI" },
  production: { scene: "note", ko: "검토", en: "Review" },
  learn: { scene: "lesson", ko: "배우기", en: "Learn" },
  finish: { scene: "press", ko: "게시", en: "Publish" },
};
