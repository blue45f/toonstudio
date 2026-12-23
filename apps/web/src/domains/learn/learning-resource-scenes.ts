import type { SceneId } from "@/shared/components/scene/scene-media";

import type { LearningResource, LearningResourceFormat } from "./learning-resources";

/** 자료마다 다른 장면 하나. 머리의 "shelf"와도 겹치지 않는다. */
const RESOURCE_SCENES: Readonly<Record<string, SceneId>> = {
  "toonstudio-three-panels": "panel",
  "toonstudio-perspective": "vanish",
  "webtoon-academy-home": "lesson",
  "webtoon-academy-publish": "share",
  "kocca-character-2026": "figure",
  "kocca-storyboard": "story",
  "clip-perspective-ruler": "model",
  "clip-webtoon-scroll": "scroll",
  "clip-layer-mask": "layer",
  "toonstudio-lettering": "balloon",
  "toonstudio-publish-check": "check",
};

/** 목록에 새로 들어와 아직 장면이 없는 자료는 형식 그림을 쓴다. */
const FORMAT_SCENES: Readonly<Record<LearningResourceFormat, SceneId>> = {
  course: "desk",
  video: "film",
  article: "reading",
  guide: "guide",
  worksheet: "keep",
};

export function learningResourceScene(resource: Pick<LearningResource, "id" | "format">): SceneId {
  return RESOURCE_SCENES[resource.id] ?? FORMAT_SCENES[resource.format];
}
