import type { LabKind, Lesson } from "./learning-model";

const ART = "/brand/ink-tide";

/** 수업에서 실제로 손대는 도구나 맡는 일을 그림 한 장으로 보여 준다. */
const ART_BY_LAB: Readonly<Record<LabKind, string>> = {
  pacing: "tools/panels",
  perspective: "jobs/background",
  strokes: "tools/line",
  layers: "tools/layers",
  lettering: "tools/balloon",
  values: "tools/tone",
};

const ART_BY_LESSON: Readonly<Record<string, string>> = {
  "story-board": "jobs/storyboard",
  "studio-first-page": "scenes/draw-small",
  "character-silhouette": "tools/pose",
  "color-layers": "tools/fill",
  "publish-check": "tools/publish",
  "studio-episode-assembly": "jobs/storyboard",
  "serial-schedule": "jobs/manage",
  "studio-serial-calendar": "scenes/calendar-small",
  "hiatus-notice-ops": "objects/bell",
  "episode-arc": "jobs/story",
  "season-arc-design": "jobs/story",
  "character-consistency": "tools/color",
  "color-script": "tools/color",
  "background-scene": "jobs/background",
  "studio-background-practice": "scenes/vanish-small",
  "feedback-revision": "jobs/review",
  "review-approval-flow": "jobs/review",
  "studio-compare-review": "jobs/review",
  "studio-lettering-practice": "jobs/letter",
  "studio-bg3d-practice": "jobs/model",
  "studio-mannequin-pose": "tools/pose",
  "studio-ai-coloring": "jobs/shade",
  "studio-co-drawing": "tools/line",
  "team-roles-permissions": "jobs/manage",
  "classroom-operations": "scenes/artclass-small",
  "assignment-design": "scenes/planboard-small",
  "direction-reading": "jobs/storyboard",
  "direction-shots": "scenes/bigcamera-small",
  "direction-angles": "scenes/surveyor-small",
  "direction-framing": "scenes/crop-small",
  "direction-transitions": "scenes/flip-small",
  "direction-time": "scenes/clocktower-small",
  "direction-scroll": "formats/scroll",
  "direction-expression": "tools/pose",
  "direction-color": "tools/color",
  "direction-story": "jobs/story",
};

export function lessonArt(lesson: Pick<Lesson, "id" | "lab">): string {
  return `${ART}/${ART_BY_LESSON[lesson.id] ?? ART_BY_LAB[lesson.lab]}.webp`;
}

/** 직무 소개의 역할마다 그 일을 하는 사람 그림. */
const ART_BY_ROLE: Readonly<Record<string, string>> = {
  creator: "tools/panels",
  story: "jobs/story",
  storyboard: "jobs/storyboard",
  "line-art": "jobs/line",
  background: "jobs/background",
  color: "jobs/shade",
  lettering: "jobs/letter",
  producer: "jobs/manage",
};

export function careerRoleArt(roleId: string): string {
  return `${ART}/${ART_BY_ROLE[roleId] ?? "tools/pose"}.webp`;
}
