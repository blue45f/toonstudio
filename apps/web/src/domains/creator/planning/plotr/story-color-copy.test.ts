import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import ko from "../../../../../public/i18n/studio/imageAdjustments/ko.json";
import en from "../../../../../public/i18n/studio/imageAdjustments/en.json";
import { STORY_COLOR_ERROR_KEYS, STORY_COLOR_LAYER_KEYS } from "./story-color-errors";
import { storyColorCopy, storyColorErrorText } from "./story-color-copy";

vi.mock("@/shared/lib/i18n", () => ({ translateNow: (key: string) => (ko as Readonly<Record<string, string>>)[key] ?? key }));
describe("Worker 코드의 UI 정본 문구 해소", () => {
  it("모든 신규 오류·층 이름은 같은 ko/en 정본 키를 가지며 UI에서 키를 노출하지 않는다", () => {
    for (const key of [...Object.values(STORY_COLOR_ERROR_KEYS), ...Object.values(STORY_COLOR_LAYER_KEYS)]) {
      expect((ko as Readonly<Record<string, string>>)[key]).toBeTruthy(); expect((en as Readonly<Record<string, string>>)[key]).toBeTruthy(); expect(storyColorCopy(key)).not.toBe(key);
    }
    expect(storyColorErrorText(new Error(STORY_COLOR_ERROR_KEYS.memoryAdmission))).toBe(ko["studio.imageAdjustments.storyColor.error.memoryAdmission"]);
    expect(storyColorCopy("기존 보관 층 이름")).toBe("기존 보관 층 이름");
  });
  it("archive·입력 schema의 Zod issue도 UI 경계에서 해소하고 기존 오류 문구는 보존한다", () => {
    const schema = z.string().superRefine((_value, context) => context.addIssue({ code: "custom", message: STORY_COLOR_ERROR_KEYS.archiveContract }));
    const parsed = schema.safeParse("fixture"); if (parsed.success) throw new Error("거절 fixture 누락");
    expect(storyColorErrorText(parsed.error)).toBe(ko["studio.imageAdjustments.storyColor.error.archiveContract"]);
    expect(storyColorErrorText(new Error("기존 처리 오류"))).toBe("기존 처리 오류");
  });
});
