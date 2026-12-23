// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { LearnPage as LearnContent } from "./LearnContent";
import { LearningClassesPage } from "./LearningClassesPage";
import { LearningClassroomPage } from "./LearningClassroomPage";
import { LearningPathPage } from "./LearningHome";
import { LearningRecordsPage } from "./LearningRecordsPage";
import { LearningResourcesPage } from "./LearningResourcesPage";
import { TracePracticePage } from "./TracePracticePage";
import { WebtoonCareerPage } from "./WebtoonCareerPage";
import { WebtoonProcessPage } from "./WebtoonProcessPage";
import * as classes from "./learning-classes";
import * as classroom from "./learning-classroom";
import * as content from "./learning-content";
import * as paths from "./learning-paths";
import * as reference from "./learning-reference-data";
import * as resources from "./learning-resources";
import * as production from "./webtoon-production-guide";

// 자기 문구를 따로 갖는 이웃 화면은 이 시험의 대상이 아니다.
vi.mock("./StreakRecoveryPanel", () => ({ StreakRecoveryPanel: () => null }));
vi.mock("./LearningRecordTools", () => ({ LearningRecordTools: () => null }));
vi.mock("./ClassroomProgressVisualHud", () => ({ ClassroomProgressVisualHud: () => null }));
vi.mock("./EducationInstitutionPanel", () => ({ EducationInstitutionPanel: () => null }));
vi.mock("./ClassroomCritiqueRubricPanel", () => ({ ClassroomCritiqueRubricPanel: () => null }));
vi.mock("./ContiLearningPlatformSection", () => ({ KaistoryLearningPlatformSection: () => null }));
vi.mock("./WebtoonProcessToolchain", () => ({ WebtoonProcessToolchain: () => null }));
vi.mock("./WebtoonProductionSupportGuide", () => ({ WebtoonProductionSupportGuide: () => null }));

const HANGUL = /[가-힣]/u;

function collect(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    if (HANGUL.test(value)) into.add(value.trim());
  } else if (Array.isArray(value)) {
    value.forEach((item) => collect(item, into));
  } else if (value && typeof value === "object") {
    Object.values(value).forEach((item) => collect(item, into));
  }
}

/** 한국어로만 쓰인 강좌·직무 본문. 이름표 표(…_LABELS)는 번역 대상이라 넣지 않는다. */
const lessonBodies = new Set<string>();
collect([
  content.LESSONS, content.LESSONS.map((lesson) => lesson.title.replace(/^툰스튜디오 실습 \S+ /u, "")), classes.CLASS_PRODUCTS, classroom.CLASSROOM_TEMPLATES, paths.LEARNING_PATHS,
  Object.values(paths.LEARNING_PATHS).flatMap((path) => paths.getPathLessons(path)).map((lesson) => paths.getLessonMeta(lesson.id).outcome),
  resources.CURATED_LEARNING_RESOURCES, reference.WEBTOON_PROCESS_STEPS.map((step) => step.title),
  reference.WEBTOON_CAREER_ROLES.map(({ summary, responsibilities, skills, portfolioEvidence }) => [summary, responsibilities, skills, portfolioEvidence]),
  production.WEBTOON_LIFECYCLE_PHASES.map(({ summary, tasks, outputs, risk }) => [summary, tasks, outputs, risk]),
  production.WEBTOON_EPISODE_PIPELINE.map(({ checks, output, mayRunWith }) => [checks, output, mayRunWith.join(" · ")]),
], lessonBodies);
/** 짧은 낱말은 글 전체가 같을 때만 본문으로 본다. 아무 문장에서나 지우면 남은 한국어를 놓친다. */
const bodiesLongestFirst = [...lessonBodies].filter((body) => body.length >= 7).sort((a, b) => b.length - a.length);

function koreanLeft(root: HTMLElement): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent ?? "");
  for (const element of root.querySelectorAll("[aria-label],[title],[placeholder],[alt]")) {
    for (const name of ["aria-label", "title", "placeholder", "alt"]) texts.push(element.getAttribute(name) ?? "");
  }
  return texts
    .filter((text) => HANGUL.test(text) && !lessonBodies.has(text.replace(/^• /u, "").trim()))
    .map((text) => bodiesLongestFirst.reduce((rest, body) => rest.replaceAll(body, ""), text).trim())
    .filter((text) => HANGUL.test(text));
}

const SCREENS: readonly [name: string, url: string, element: ReactElement, english: string][] = [
  ["클래스", "/learn/classes", <LearningClassesPage key="classes" />, "Classes"],
  ["학습 기록", "/learn/records", <LearningRecordsPage key="records" />, "My records"],
  ["강좌·자료", "/learn/resources", <LearningResourcesPage key="resources" />, "Resources"],
  ["클래스룸", "/learn/classroom", <LearningClassroomPage key="classroom" />, "Classroom"],
  ["직무", "/learn/careers", <WebtoonCareerPage key="careers" />, "Webtoon roles"],
  ["제작 과정", "/learn/process", <WebtoonProcessPage key="process" />, "Production process"],
  ["제작 과정 회차", "/learn/process?view=episode", <WebtoonProcessPage key="episode" />, "One episode in 14 steps"],
  ["제작 과정 병렬", "/learn/process?view=rolling", <WebtoonProcessPage key="rolling" />, "Run several episodes together"],
  ["제작 과정 트랙", "/learn/process?view=onboarding", <WebtoonProcessPage key="onboarding" />, "Start with this track"],
  ["따라 그리기", "/learn/trace", <TracePracticePage key="trace" />, "Practice tools"],
  ["학습 경로", "/learn/paths/first-three-panels", <LearningPathPage key="path" pathId="first-three-panels" />, "Skills"],
  ["스튜디오 실습", "/learn/studio", <Routes key="studio"><Route path="/learn/*" element={<LearnContent />} /></Routes>, "Studio practice"],
];

describe("영어로 볼 때의 배우기 화면", () => {
  beforeEach(() => {
    act(() => useI18n.setState({ lang: "en" }));
  });
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    act(() => useI18n.setState({ lang: "ko" }));
  });

  it.each(SCREENS)("%s 화면의 조작과 안내에 한국어가 남지 않는다", (_name, url, element, english) => {
    const { container } = render(<MemoryRouter initialEntries={[url]}>{element}</MemoryRouter>);
    expect(container.textContent).toContain(english);
    expect(koreanLeft(container)).toEqual([]);
  });
});
