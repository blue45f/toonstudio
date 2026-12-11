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
    expect(DIRECTION_TERMS).toHaveLength(166);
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

  it("152개 연출 검색어가 각각 올바른 표제와 실제 강좌로 이어진다", () => {
    const queries: readonly [string, string][] = [
      ["180도 법칙", "action-axis"],
      ["캐릭터 아크", "arc"],
      ["버즈아이뷰", "bird-eye-view"],
      ["바스트샷", "bust-shot"],
      ["절단신공", "cliffhanger"],
      ["클로즈업", "close-up"],
      ["완결성", "closure"],
      ["30도 규칙", "continuity-angle"],
      ["20% 규칙", "dir-20-percent-rule"],
      ["분리병치", "dir-alternating-singles"],
      ["앤트 롱샷", "dir-ant-long-shot"],
      ["아크 앵글", "dir-arc-angle"],
      ["빅 클로즈업", "dir-big-close-up"],
      ["블랙아웃", "dir-blackout"],
      ["무칸", "dir-borderless-panel"],
      ["박스대사", "dir-boxed-dialogue"],
      ["앵글", "dir-camera-angle"],
      ["기폭제", "dir-catalyst"],
      ["컬러 코렉션", "dir-color-correction"],
      ["컬러 그레이딩", "dir-color-grading"],
      ["연속성", "dir-continuity-and-discontinuity"],
      ["디졸브컷", "dir-cross-dissolve"],
      ["크로스 샷", "dir-cross-shot"],
      ["인터컷", "dir-cut-in"],
      ["컷어웨이", "dir-cutaway-cutback"],
      ["더치 컷선", "dir-diagonal-panel-borders"],
      ["얼굴대사", "dir-dialogue-with-a-speaker-icon"],
      ["디제시스", "dir-diegesis"],
      ["연출", "dir-direction"],
      ["디자인대사", "dir-display-lettering"],
      ["뒤센 미소", "dir-duchenne-smile"],
      ["장면 전환 여덟 가지", "dir-eight-scene-transitions"],
      ["엘리베이터 피치", "dir-elevator-pitch"],
      ["건너뛰기 컷", "dir-ellipsis-and-supplementary-panels"],
      ["설정 컷", "dir-establishing-and-key-panels"],
      ["마주보기 샷", "dir-face-to-face-shot"],
      ["얼굴 음영", "dir-facial-shading"],
      ["같은 앵글의 연속 컷", "dir-fixed-angle-sequence"],
      ["회상", "dir-flashback"],
      ["풋룸", "dir-foot-room"],
      ["기승전결", "dir-four-part-narrative-structure"],
      ["화면 속 프레임", "dir-frame-within-a-frame"],
      ["프레이밍", "dir-framing"],
      ["풀컷", "dir-full-width-panel"],
      ["황금분할점", "dir-golden-ratio-intersections"],
      ["그러데이션 인", "dir-gradient-fade-in-and-fade-out"],
      ["간백대사", "dir-gutter-dialogue-and-sound-effects"],
      ["손글씨대사", "dir-hand-lettered-dialogue"],
      ["하이 콘셉트", "dir-high-concept"],
      ["하이키 조명", "dir-high-key-lighting"],
      ["칸새", "dir-horizontal-gutter"],
      ["인아웃인", "dir-in-out-in-movement"],
      ["인서트", "dir-insert-shot"],
      ["아이리스 샷", "dir-iris-shot"],
      ["니샷", "dir-knee-shot"],
      ["사이대사", "dir-lettering-across-panel-borders"],
      ["롱샷", "dir-long-shot"],
      ["롱스크롤컷", "dir-long-vertical-panel"],
      ["루킹룸", "dir-looking-room"],
      ["루스샷", "dir-loose-framing"],
      ["루스컷", "dir-loose-panel"],
      ["로우키 조명", "dir-low-key-lighting"],
      ["맥거핀", "dir-macguffin"],
      ["매스킹 샷", "dir-masking-shot"],
      ["매치컷", "dir-match-cut"],
      ["매체성", "dir-media-specificity"],
      ["메타포", "dir-metaphor"],
      ["미메시스", "dir-mimesis"],
      ["의태어", "dir-mimetic-word"],
      ["미장센", "dir-mise-en-scene"],
      ["독백", "dir-monologue"],
      ["몽타주", "dir-montage"],
      ["모티브", "dir-motive"],
      ["내레이션", "dir-narration"],
      ["내러티브", "dir-narrative"],
      ["좁은컷", "dir-narrow-panel-short-panel"],
      ["노즈룸", "dir-nose-room"],
      ["의성어", "dir-onomatopoeia"],
      ["단숨에 붙잡기", "dir-opening-hook"],
      ["오버더컷", "dir-over-panel-and-under-panel-effects"],
      ["직부감", "dir-overhead-shot"],
      ["팬암 미소", "dir-pan-am-smile"],
      ["칸", "dir-panel"],
      ["아웃오버", "dir-panel-breakout"],
      ["컷 전환", "dir-panel-transition"],
      ["평행 구조", "dir-parallel-action"],
      ["핀치 플래시", "dir-pinch-flash"],
      ["플롯", "dir-plot"],
      ["초두효과", "dir-primacy-effect"],
      ["풀백 샷", "dir-pull-back-shot"],
      ["버티컬컷", "dir-quarter-turn-panel"],
      ["환기 장면", "dir-reorienting-shot"],
      ["리버스 앵글", "dir-reverse-angle"],
      ["역콘티", "dir-reverse-storyboarding"],
      ["회전 방향 연출", "dir-rotated-panel"],
      ["씬", "dir-scene"],
      ["스크래치 인", "dir-scratch-in-and-scratch-out"],
      ["시퀀스", "dir-sequence"],
      ["샷 리버스 샷", "dir-shot-reverse-shot"],
      ["원스크롤컷", "dir-single-screen-panel"],
      ["점진노출", "dir-slow-disclosure"],
      ["소컷", "dir-small-panel"],
      ["스낵 컬처", "dir-snack-culture"],
      ["천천히 끌어들이기", "dir-sneak-in"],
      ["말풍선", "dir-speech-balloon"],
      ["성게 연결", "dir-spiky-panel-transition"],
      ["만화의 3요소", "dir-story-art-and-direction"],
      ["주관적 앵글", "dir-subjective-angle"],
      ["보조컷", "dir-supporting-action-and-emphasis-panels"],
      ["틸 앤 오렌지", "dir-teal-and-orange"],
      ["망원", "dir-telephoto-and-wide-angle"],
      ["템포", "dir-tempo"],
      ["3막 구조", "dir-three-act-structure"],
      ["타이트샷", "dir-tight-shot"],
      ["투샷", "dir-two-shot"],
      ["바탕대사", "dir-unballooned-dialogue"],
      ["반어법", "dir-verbal-irony"],
      ["컷새", "dir-vertical-gutter"],
      ["화면", "dir-viewport"],
      ["웨이스트샷", "dir-waist-shot"],
      ["시네마컷", "dir-widescreen-panel"],
      ["웜즈아이뷰", "dir-worms-eye-view"],
      ["글콘티", "dir-written-storyboard"],
      ["더치 앵글", "dutch-angle"],
      ["효과선", "effect-lines"],
      ["설정샷", "establishing-shot"],
      ["익스트림 클로즈업", "extreme-close-up"],
      ["익스트림 롱샷", "extreme-long-shot"],
      ["풀샷", "full-shot"],
      ["홈통", "gutter"],
      ["헤드룸", "headroom"],
      ["하이앵글", "high-angle"],
      ["아이레벨", "horizon"],
      ["리드룸", "lead-room"],
      ["로그라인", "logline"],
      ["로우앵글", "low-angle"],
      ["미디엄샷", "medium-shot"],
      ["오버 더 숄더", "over-shoulder"],
      ["컷", "panel"],
      ["시점 샷", "point-of-view"],
      ["리액션컷", "reaction-shot"],
      ["3분할 구도", "rule-of-thirds"],
      ["스크롤 공개", "scroll-reveal"],
      ["효과음", "sfx-lettering"],
      ["샷", "shot"],
      ["꼬리", "speech-tail"],
      ["스토리보드", "storyboard"],
      ["콘티", "storyboard"],
      ["썸네일 콘티", "thumbnail"],
      ["밸류", "value"],
      ["소실점", "vanishing-point"],
      ["모티프", "visual-motif"],
    ];
    expect(new Set(queries.map(([query]) => query)).size).toBe(152);
    const termsById = new Map(TERMS.map((term) => [term.id, term]));
    const lessons = new Set(LESSONS.map((lesson) => lesson.id));
    for (const [query, id] of queries) {
      const term = termsById.get(id);
      if (!term) throw new Error(query + "의 사전 항목을 찾을 수 없어요.");
      expect(matchesSearch(query, [term.name, term.english, ...term.aliases]), query).toBe(true);
      expect(lessons.has(term.lesson), query).toBe(true);
    }
    const bookmarks = [...new Set(queries.map(([, id]) => id))];
    const progress = { ...emptyProgress(), bookmarks };
    expect(parseProgress(JSON.stringify(progress), LESSONS, termIds).bookmarks).toEqual(bookmarks);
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
