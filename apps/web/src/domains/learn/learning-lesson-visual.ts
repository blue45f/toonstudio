import { getLessonMeta, type SkillId } from "./learning-paths";

import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";

/** 주제 안내용 그림이며 실제 수강 결과나 진행 상태를 대신하지 않는다. */
const LESSON_VISUAL: Readonly<Record<SkillId, WorkflowVisual>> = {
  story: "plan",
  direction: "storyboard",
  drawing: "create",
  color: "create",
  lettering: "storyboard",
  workflow: "publish",
};

export function learningLessonVisual(lessonId: string): WorkflowVisual {
  return LESSON_VISUAL[getLessonMeta(lessonId).skills[0] ?? "workflow"];
}
