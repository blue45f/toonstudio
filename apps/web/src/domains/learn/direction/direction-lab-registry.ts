export const DIRECTION_MODES = [
  "reading", "shots", "angles", "framing", "panels", "transitions", "time",
  "space", "scroll", "emotion", "lettering", "expression", "color", "story",
] as const;

export type DirectionMode = (typeof DIRECTION_MODES)[number];

export function directionMode(lessonId: string): DirectionMode | null {
  return DIRECTION_MODES.find((mode) => lessonId === `direction-${mode}`) ?? null;
}

export function directionLessonLink(mode: DirectionMode, practice = false): string {
  const lessonId = `direction-${mode}`;
  return `/learn/lessons/${lessonId}?from=direction-practice${practice ? `&lesson-step=practice#${lessonId}-lab` : ""}`;
}
