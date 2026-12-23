import type { CreatorRoleId } from "@/shared/lib/creator-role-contract";

type JobArt = "story" | "storyboard" | "line" | "flat" | "shade" | "background" | "model" | "effect" | "letter" | "review" | "translate" | "manage";

/** 역할마다 하는 일에 가장 가까운 분야 그림. */
const ROLE_ART: Readonly<Record<CreatorRoleId, JobArt>> = {
  story: "story",
  adaptation: "story",
  "associate-writer": "story",
  planner: "storyboard",
  storyboard: "storyboard",
  "line-art": "line",
  "associate-artist": "line",
  character: "model",
  color: "flat",
  background: "background",
  "three-d": "model",
  lettering: "letter",
  assistant: "shade",
  "line-assistant": "line",
  "flat-color-assistant": "flat",
  "shading-assistant": "shade",
  "background-assistant": "background",
  "effect-assistant": "effect",
  "lettering-assistant": "letter",
  creator: "line",
  producer: "manage",
  editor: "review",
  reviewer: "review",
  localization: "translate",
  educator: "manage",
};

export function creatorRoleArt(role: CreatorRoleId): string {
  return `/brand/ink-tide/jobs/${ROLE_ART[role]}.webp`;
}
