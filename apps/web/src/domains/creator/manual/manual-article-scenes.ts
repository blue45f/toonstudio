/**
 * 매뉴얼 문서의 그림 배정: 쪽 머리 장면, 먼저 펼쳐 둘 따라 하기, 단계마다 붙는 장면.
 * 본문(studio-manual-data)과 나누어 두어, 장면이 늘면 이 파일만 고친다. 단계 수와 길이가 같아야 한다(테스트로 확인).
 */
import type { SceneId } from "@/shared/components/scene/scene-media";

import type { ManualArticle, ManualSection } from "./studio-manual-data";

interface ArticleScenes {
  /** 쪽 머리 그림. hero·page 장면만 쓴다. */
  readonly head: SceneId;
  /** 먼저 펼쳐 둘 섹션. 없으면 단계가 있는 첫 섹션이다. */
  readonly lead?: string;
  readonly steps: Readonly<Record<string, readonly SceneId[]>>;
}

export const MANUAL_ARTICLE_SCENES: Readonly<Record<string, ArticleScenes>> = {
  "episode-flow": {
    head: "scroll",
    steps: {
      "five-stage-serial-route": ["story", "model", "draw", "note", "post"],
      "plan-storyboard": ["desk", "calendar", "story", "seek"],
      "next-episode": ["story", "note", "guide", "panel", "adjust", "move", "select", "keep"],
      "episode-sequence": ["calendar", "story", "note", "select", "panel"],
      "draw-color": ["model", "draw", "fill", "balloon"],
      "finish-publish": ["note", "press", "post"],
    },
  },
  "getting-started": {
    head: "draw",
    steps: {
      "beginner-four-step": ["shelf", "trace", "balloon", "press"],
      "add-cuts": ["guide", "panel", "speed", "chase"],
      "page-cut-count": ["guide", "panel", "undo"],
      "first-panel": ["brush", "layer", "fill", "balloon", "share"],
    },
  },
  workspace: { head: "guide", steps: { navigation: ["move", "zoom", "select"] } },
  brushes: { head: "drawer", steps: { basics: ["eraser", "brush", "draw", "steady", "seek"] } },
  "selection-fill": { head: "slice", steps: { fill: ["layer", "fill", "adjust", "zoom"] } },
  layers: { head: "trace", steps: { check: ["layer", "lock", "move", "select"] } },
  filters: {
    head: "weigh",
    lead: "compare",
    steps: {
      "optical-and-nondestructive": ["press", "adjust", "burst", "blend"],
      compare: ["layer", "adjust", "mirror", "keep", "share"],
    },
  },
  lettering: { head: "story", steps: { dialogue: ["note", "guide", "balloon", "scroll"] } },
  assets: {
    head: "shelf",
    steps: {
      place: ["warp", "zoom", "vanish", "layer"],
      "charm-bar": ["drawer", "stamp", "map", "move", "guide"],
    },
  },
  "character-3d": {
    head: "figure",
    steps: {
      setup: ["key", "model", "pose", "crop"],
      "vrm-generate": ["note", "lock", "gallery", "press", "screens"],
    },
  },
  "background-3d": {
    head: "model",
    steps: {
      compose: ["panel", "shelf", "vanish", "move", "weigh"],
      inference: ["guide", "lock", "adjust", "undo", "map"],
      sketchup: ["note", "drawer", "weigh", "seek"],
    },
  },
  "ai-director": { head: "relay", steps: { "ask-luna": ["map", "note", "letters", "seek", "drawer"] } },
  "music-ost": { head: "bell", steps: { flow: ["map", "stamp", "note", "key", "keep", "post"] } },
  "production-tools": {
    head: "screens",
    steps: {
      connect: ["key", "lock", "seek", "press", "keep"],
      "cli-mcp-plugins": ["drawer", "note", "lock", "seek"],
    },
  },
  "save-recovery": { head: "lock", steps: { backup: ["keep", "layer", "press", "history"] } },
  export: {
    head: "share",
    lead: "review",
    steps: {
      "platform-slicer-rights-bom": ["slice", "seek", "weigh"],
      review: ["keep", "crop", "zoom", "slice", "screens"],
    },
  },
  shortcuts: { head: "guide", steps: { focus: ["note", "move", "seek", "map"] } },
  troubleshooting: { head: "storm", steps: { isolate: ["layer", "brush", "adjust", "model", "lock"] } },
};

export function manualLeadSection(article: ManualArticle): ManualSection | undefined {
  const lead = MANUAL_ARTICLE_SCENES[article.id]?.lead;
  return article.sections.find((section) => section.id === lead)
    ?? article.sections.find((section) => (section.steps?.length ?? 0) > 0);
}

export function manualStepScene(articleId: string, sectionId: string, index: number): SceneId | undefined {
  return MANUAL_ARTICLE_SCENES[articleId]?.steps[sectionId]?.[index];
}

/** "3D 배경: 구도를 잡아요"처럼 이름이 앞에 붙은 단계는 이름과 설명으로 나눈다. 글자는 그대로 둔다. */
export function splitManualStep(text: string): { readonly name: string | null; readonly body: string } {
  const at = text.indexOf(": ");
  return at > 0 && at <= 44 ? { name: text.slice(0, at), body: text.slice(at + 2) } : { name: null, body: text };
}
