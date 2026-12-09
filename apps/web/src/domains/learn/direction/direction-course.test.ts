import { describe, expect, it } from "vitest";

import { readLearningBackup, writeLearningBackup } from "../learning-backup";
import { LESSONS, READINGS, TERMS } from "../learning-content";
import { resolveLessonNavigation } from "../learning-lesson-navigation";
import { emptyProgress, matchesSearch, parseProgress } from "../learning-model";
import { LEARNING_PATHS, getLessonMeta, getPathStats } from "../learning-paths";
import { buildStudioPracticeUrl, getPracticeMission, parsePracticeProgress } from "../learning-practice";
import { DIRECTION_LESSONS, DIRECTION_LESSON_IDS } from "./direction-course";
import { DIRECTION_TERMS } from "./direction-terms";

const termIds = TERMS.map((term) => term.id);

describe("컷 연출 과정의 학습 체계 연결", () => {
  it("14개 수업을 실제 전체 강좌와 경로 순서에 연결하고 마지막에서 과정을 마친다", () => {
    expect(DIRECTION_LESSON_IDS).toHaveLength(14);
    expect(DIRECTION_LESSONS.map((lesson) => lesson.id)).toEqual(DIRECTION_LESSON_IDS);
    const path = LEARNING_PATHS.find((item) => item.id === "direction-practice");
    expect(path?.lessonIds).toEqual(DIRECTION_LESSON_IDS);

    DIRECTION_LESSONS.forEach((lesson, index) => {
      expect(LESSONS.find((item) => item.id === lesson.id)).toBe(lesson);
      expect(getLessonMeta(lesson.id).skills).toContain("direction");
      const navigation = resolveLessonNavigation(lesson.id, "direction-practice");
      expect(navigation.backUrl).toBe("/learn/paths/direction-practice");
      expect(navigation.previous?.id).toBe(DIRECTION_LESSON_IDS[index - 1]);
      expect(navigation.next?.id).toBe(DIRECTION_LESSON_IDS[index + 1]);
      if (index === DIRECTION_LESSON_IDS.length - 1) expect(navigation.nextUrl).toBeNull();
    });
    expect(READINGS["direction-reference"].url).toBe("https://1toon.net/lesson/");
  });

  it("새 용어가 기존 사전과 충돌하지 않고 실제 수업에서 검색·복습할 수 있다", () => {
    expect(DIRECTION_TERMS).toHaveLength(51);
    expect(new Set(termIds).size).toBe(TERMS.length);
    for (const term of DIRECTION_TERMS) {
      expect(TERMS.find((item) => item.id === term.id)).toBe(term);
      expect(DIRECTION_LESSONS.some((lesson) => lesson.id === term.lesson && lesson.terms.includes(term.id))).toBe(true);
    }
    const axis = DIRECTION_TERMS.find((term) => term.id === "action-axis");
    expect(axis).toBeDefined();
    if (!axis) throw new Error("행동축 용어가 연결되어야 해요.");
    expect(matchesSearch("180 도", [axis.name, ...axis.aliases])).toBe(true);
    expect(matchesSearch("AXIS OF ACTION", [axis.english])).toBe(true);
  });

  it("새 수업과 기존 수업의 완료·메모·용어 북마크를 같은 백업에서 보존한다", () => {
    const progress = emptyProgress();
    for (const lesson of [LESSONS[0], ...DIRECTION_LESSONS]) {
      progress.lessons[lesson.id] = {
        checks: lesson.checks.map((_, index) => index),
        answer: lesson.quiz.answer,
        notes: `${lesson.title}: 비교한 두 안에서 고른 이유`,
        completed: true,
      };
    }
    progress.bookmarks = ["panel", "action-axis", "speech-padding"];
    const backup = writeLearningBackup(progress, LESSONS, termIds, "2026-12-09T00:00:00.000Z");
    const restored = readLearningBackup(backup, LESSONS, termIds);
    expect(restored.ignoredEntries).toBe(0);
    expect(restored.correctedCompletions).toBe(0);
    expect(restored.data).toEqual(progress);
    const path = LEARNING_PATHS.find((item) => item.id === "direction-practice");
    if (!path) throw new Error("연출 과정이 전체 경로에 연결되어야 해요.");
    expect(getPathStats(path, restored.data)).toMatchObject({ total: 14, completed: 14, percent: 100, remainingMinutes: 0 });
  });

  it("새 수업도 체크와 정답 없이 저장된 완료 표시는 받아들이지 않는다", () => {
    const progress = emptyProgress();
    for (const lesson of DIRECTION_LESSONS) {
      progress.lessons[lesson.id] = { checks: [], answer: null, notes: "비교 실습 중", completed: true };
    }
    const restored = parseProgress(JSON.stringify(progress), LESSONS, termIds);
    expect(Object.keys(restored.lessons)).toHaveLength(14);
    expect(Object.values(restored.lessons).every((lesson) => !lesson.completed)).toBe(true);
  });

  it("기존 Studio 실습 진입 계약과 기록 복원이 새 수업 14개를 모두 받는다", () => {
    const missions: Record<string, { startedAt: string; completedAt: null }> = {};
    for (const lesson of DIRECTION_LESSONS) {
      const mission = getPracticeMission(lesson.id);
      if (!mission) throw new Error(`${lesson.id}의 실습 미션이 누락됐어요.`);
      const url = new URL(buildStudioPracticeUrl(mission), "https://www.toonstudio.cloud");
      expect(url.pathname).toBe("/studio/canvas");
      expect(url.searchParams.get("practice")).toBe("lesson");
      expect(url.searchParams.get("lesson")).toBe(lesson.id);
      expect(url.searchParams.get("mission")).toBe(mission.id);
      expect(mission.steps).toEqual(lesson.checks);
      missions[lesson.id] = { startedAt: "2026-12-09T00:00:00.000Z", completedAt: null };
    }
    expect(parsePracticeProgress(JSON.stringify({ version: 1, missions })).missions).toEqual(missions);
  });
});
