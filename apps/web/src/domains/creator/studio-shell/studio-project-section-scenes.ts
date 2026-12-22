import type { SceneId } from "@/shared/components/scene/scene-media";

import type { StudioProjectSection } from "../studio-project-views";

/** 갈래마다 정해 둔 장면. 작품의 집에서 고른 그림이 그 갈래의 머리에 그대로 나온다. */
export const STUDIO_PROJECT_SECTION_SCENES: Readonly<Record<StudioProjectSection, SceneId>> = {
  overview: "desk",
  story: "story",
  production: "draw",
  assets: "drawer",
  review: "note",
  export: "press",
  settings: "adjust",
};
