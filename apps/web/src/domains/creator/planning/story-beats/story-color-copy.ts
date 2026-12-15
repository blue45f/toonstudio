import { ZodError } from "zod";
import { translateNow } from "@/shared/lib/i18n";
import { isStoryColorCopyKey } from "./story-color-errors";

/** UI 경계 전용. Worker에는 이 모듈을 import하지 않는다. */
export function storyColorCopy(value: string): string { return isStoryColorCopyKey(value) ? translateNow(value) : value; }
export function storyColorErrorText(cause: unknown): string {
  if (cause instanceof ZodError) {
    const issue = cause.issues.find(value => isStoryColorCopyKey(value.message));
    if (issue) return storyColorCopy(issue.message);
  }
  return cause instanceof Error ? storyColorCopy(cause.message) : translateNow("studio.imageAdjustments.storyColor.error.shadingFailed");
}
