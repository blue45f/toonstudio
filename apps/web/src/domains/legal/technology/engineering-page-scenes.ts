import type { SceneId } from "@/shared/components/scene/scene-media";

import type { EngineeringPageId } from "./engineering-tech-pages";

/** 기술 문서마다 쪽 머리와 허브 타일에 함께 쓰는 장면. */
export const ENGINEERING_PAGE_SCENES: Readonly<Record<EngineeringPageId, SceneId>> = {
  architecture: "engine",
  libraries: "drawer",
  story: "story",
  playbook: "lesson",
  guides: "signpost",
  "field-notes": "storm",
  deck: "cinema",
  videos: "film",
  "drawing-compare": "weigh",
  atlas: "museum",
  references: "shelf",
  glossary: "types",
  licenses: "lock",
};
