import {
  Brain,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  Download,
  Eraser,
  Filter,
  ListChecks,
  MessagesSquare,
  Play,
  RotateCcw,
  Settings2,
  TextCursorInput,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { MoreMenu, type MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { LESSONS } from "./learning-content";
import { lessonUrlInContext } from "./learning-lesson-navigation";
import type { Lesson } from "./learning-model";
import { getLessonRequirementProgress, getLessonState, type LessonState } from "./learning-paths";
import type { LearningStore } from "./use-learning-progress";
import { LEARN_NAV_GROUPS } from "./learn-nav-groups";
import { useLearnShareActions } from "./use-learn-share-actions";

import "./learn-scene-home.css";
import "./learn-next-lesson.css";

const FEATURED_TILES = 3;
const MORE_TILES_STEP = 8;

/** 강의 순서를 바꿔도 같은 내용은 같은 장면으로 알아볼 수 있게 한다. */
const LESSON_COVERS: Readonly<Record<string, readonly [scene: SceneId, englishTitle: string]>> = {
  "story-board": ["chase", "From one sentence to three panels"],
  "scroll-rhythm": ["scroll", "Pace a scene with panel spacing"],
  "camera-perspective": ["vanish", "Eye level and vanishing points"],
  "character-silhouette": ["figure", "Silhouettes and values at a glance"],
  inking: ["brush", "Line weight and pen pressure"],
  "color-layers": ["layer", "Base colors, shadows and clipping"],
  lettering: ["balloon", "Guide readers with speech balloons"],
  "publish-check": ["check", "Check your files before publishing"],
  "studio-first-page": ["story", "Sketch three panels in Studio"],
  "studio-layer-practice": ["fill", "Edit line art and color in Studio"],
  "episode-arc": ["film", "Build an episode around a question"],
  "character-consistency": ["portrait", "Keep characters consistent with a model sheet"],
  "background-scene": ["harbor", "Set the scene with backgrounds"],
  "tone-effects": ["tone", "Texture and mood with tones and effects"],
  "feedback-revision": ["note", "Turn feedback into revisions"],
  "studio-background-practice": ["model", "Place backgrounds and frame a shot in Studio"],
  "studio-lettering-practice": ["types", "Letter a scene in Studio"],
  "studio-episode-assembly": ["slice", "Assemble an episode in Studio"],
  "serial-schedule": ["wall", "Plan a release schedule"],
  "studio-serial-calendar": ["calendar", "Schedule episodes in Studio"],
  "hiatus-notice-ops": ["post", "Write a hiatus notice"],
  "reader-data-reading": ["bars", "Use reader data to plan the next episode"],
  "team-roles-permissions": ["key", "Team roles and permissions"],
  "studio-co-drawing": ["crew", "Draw a panel together in Studio"],
  "review-approval-flow": ["seal", "Review, approve and record decisions"],
  "outsourcing-communication": ["pact", "Agree on scope and deadlines"],
  "classroom-operations": ["together", "Plan a class"],
  "assignment-design": ["pinboard", "Design a clear assignment"],
  "studio-classroom-practice": ["cards", "Build a course in Studio"],
  "assessment-rubric": ["weigh", "Give feedback with a rubric"],
  "season-arc-design": ["wall", "Connect episodes into a season arc"],
  "color-script": ["sky", "Plan color across an episode"],
  "studio-bg3d-practice": ["model", "Frame a shot with 3D backgrounds in Studio"],
  "studio-mannequin-pose": ["pose", "Pose a mannequin in Studio"],
  "studio-ai-coloring": ["color", "Review AI color suggestions in Studio"],
  "studio-compare-review": ["versus", "Compare revisions in Studio"],
  "direction-reading": ["chase", "Check the reading order"],
  "direction-shots": ["zoom", "Choose what a shot reveals"],
  "direction-angles": ["stairs", "Camera height and angle"],
  "direction-framing": ["crop", "Framing and negative space"],
  "direction-panels": ["panel", "Emphasis through panel size and borders"],
  "direction-transitions": ["bell", "Connect events across panels"],
  "direction-time": ["lapse", "Control time with repetition and omission"],
  "direction-space": ["map", "Keep a conversation easy to follow"],
  "direction-scroll": ["scroll", "Reveal the scene one screen at a time"],
  "direction-emotion": ["dusk", "Show emotion through events"],
  "direction-lettering": ["balloon", "Connect dialogue with balloon placement"],
  "direction-expression": ["speed", "Emphasize motion with lines and lettering"],
  "direction-color": ["color", "Direct the eye with color"],
  "direction-story": ["story", "Finish a story about choice and change"],
};

function lessonCover(lesson: Lesson, bt: ReturnType<typeof useBilingual>): { scene: SceneId; label: string } {
  const cover = LESSON_COVERS[lesson.id];
  return { scene: cover?.[0] ?? "lesson", label: cover ? bt(lesson.title, cover[1]) : lesson.title };
}

type TileFilter = "all" | "foundation" | "studio" | "doing" | "done";
const TILE_FILTERS: readonly TileFilter[] = ["all", "foundation", "studio", "doing", "done"];

function matchesFilter(filter: TileFilter, lesson: Lesson, state: LessonState): boolean {
  if (filter === "foundation" || filter === "studio") return lesson.track === filter;
  if (filter === "doing") return state === "in-progress";
  if (filter === "done") return state === "completed";
  return true;
}

/** 순서는 경로 그대로 둔다. 오늘 이어갈 강의는 세션 계획이 고른 위치에만 표시한다. */
function PathCuts({ lessons, store, nextId, completed }: {
  readonly lessons: readonly Lesson[];
  readonly store: LearningStore;
  readonly nextId: string;
  readonly completed: number;
}) {
  const bt = useBilingual("LearnSceneHome");
  if (!lessons.length) return null;
  const label = bt(`추천 경로 ${lessons.length}컷 중 ${completed}컷 완료`, `${completed} of ${lessons.length} lessons done in your path`);
  return (
    <span className="learn-scene-cuts" role="img" aria-label={label}>
      <span className="learn-scene-cuts__strip" aria-hidden="true">
        {lessons.map((lesson) => {
          const state = getLessonState(store.progress, lesson.id);
          const current = lesson.id === nextId && state !== "completed";
          return (
            <span key={lesson.id} data-state={state} data-next={current ? "" : undefined}>
              {state === "completed" && <Check size={14} strokeWidth={3} />}
              {state === "in-progress" && (
                <span className="learn-next-lesson__fill" style={{ inlineSize: `${getLessonRequirementProgress(lesson, store.progress)}%` }} />
              )}
            </span>
          );
        })}
      </span>
      <span className="learn-scene-cuts__count" aria-hidden="true">
        {bt(`${completed}/${lessons.length} 완료`, `${completed}/${lessons.length} done`)}
      </span>
    </span>
  );
}

export interface LearnSceneHomeProps {
  readonly store: LearningStore;
  readonly nextLesson: Lesson;
  readonly nextState: LessonState;
  readonly nextHref: string;
  readonly pathLessons: readonly Lesson[];
  readonly lessonHref: (lesson: Lesson) => string;
}

/** `/learn` 첫 화면: 장면 한 장, 주 CTA 하나, 강의 카드 3장. 나머지 강의와 거르기는 닫힌 단일 깊이 `<details>`로 접는다. */
export function LearnSceneHome({ store, nextLesson, nextState, nextHref, pathLessons, lessonHref }: LearnSceneHomeProps) {
  const bt = useBilingual("LearnSceneHome");
  const t = useT();
  const share = useLearnShareActions();
  const [params, setParams] = useSearchParams();
  const [limit, setLimit] = useState(MORE_TILES_STEP);
  const rawFilter = params.get("show") ?? "all";
  const filter: TileFilter = TILE_FILTERS.includes(rawFilter as TileFilter) ? (rawFilter as TileFilter) : "all";
  const isFiltered = filter !== "all";
  const reviewing = nextState === "completed";
  const nextCover = lessonCover(nextLesson, bt);
  const pathIndex = pathLessons.findIndex(({ id }) => id === nextLesson.id);
  const completed = pathLessons.filter((lesson) => getLessonState(store.progress, lesson.id) === "completed").length;
  const actionLabel = reviewing ? bt("복습하기", "Review")
    : nextState === "in-progress" ? bt("이어서 배우기", "Continue")
      : completed > 0 ? bt("다음 강의 시작", "Start next lesson")
        : bt("첫 강의 시작", "Start the first lesson");

  function progressNote(lesson: Lesson) {
    const saved = store.progress.lessons[lesson.id];
    if (saved && !saved.checks.length && saved.answer === null && saved.notes.trim()) {
      return bt("실습 메모 있음", "Practice notes");
    }
    const percent = getLessonRequirementProgress(lesson, store.progress);
    return percent === 100 ? bt("완료 표시만 남음", "Ready to mark complete")
      : bt(`자가 확인 ${percent}%`, `Self-check ${percent}%`);
  }

  const catalogDetailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const details = catalogDetailsRef.current;
    if (!details) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !details?.open || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }
    details.addEventListener("keydown", closeOnEscape);
    return () => details.removeEventListener("keydown", closeOnEscape);
  }, [isFiltered]);

  // 위에서 바로 열 수 있는 강의는 아래에서 반복하지 않는다. 필터는 전체 강의에 적용한다.
  const featuredLessons = pathLessons.filter(({ id }) => id !== nextLesson.id).slice(0, FEATURED_TILES);
  const visibleIds = new Set([nextLesson.id, ...featuredLessons.map(({ id }) => id)]);
  const remainingLessons = LESSONS.filter(({ id }) => !visibleIds.has(id));
  const filteredLessons = LESSONS.filter((lesson) => matchesFilter(filter, lesson, getLessonState(store.progress, lesson.id)));
  const catalogLessons = isFiltered ? filteredLessons : remainingLessons;
  const shownCatalog = catalogLessons.slice(0, limit);

  const pickFilter = (next: TileFilter) => {
    const updated = new URLSearchParams(params);
    if (next === "all") updated.delete("show");
    else updated.set("show", next);
    setParams(updated, { replace: true });
    setLimit(MORE_TILES_STEP);
  };

  const filterLabels: Readonly<Record<TileFilter, string>> = {
    all: bt("전체", "All"),
    foundation: bt("기초", "Basics"),
    studio: bt("스튜디오", "Studio"),
    doing: bt("하는 중", "In progress"),
    done: bt("끝냄", "Done"),
  };

  const renderTile = (lesson: Lesson) => {
    const state = getLessonState(store.progress, lesson.id);
    const minutes = bt(`약 ${lesson.minutes}분`, `About ${lesson.minutes} min`);
    const inPath = pathLessons.some(({ id }) => id === lesson.id);
    return (
      <PictureTile
        key={lesson.id}
        to={inPath ? lessonHref(lesson) : lessonUrlInContext(lesson.id, null)}
        {...lessonCover(lesson, bt)}
        selected={state === "completed"}
        note={state === "in-progress" ? progressNote(lesson) : minutes}
        description={state === "completed" ? bt("완료", "Done")
          : state === "in-progress" ? bt(`하는 중, ${minutes}`, `In progress, ${minutes}`)
            : bt("강의 시작", "Start lesson")}
      />
    );
  };

  const hubItems: readonly { readonly label: string; readonly to: string; readonly icon: LucideIcon }[] = [
    { label: bt("학습 설정", "Learning plan"), to: "/learn?view=today#learn-plan", icon: Settings2 },
    { label: bt("강좌 찾기", "Find courses"), to: "/learn?view=library", icon: ListChecks },
    { label: bt("역량 지도", "Skill map"), to: "/learn?view=skills", icon: Brain },
    { label: bt("문장 연습", "Sentence practice"), to: "/learn?view=today#learn-practice", icon: TextCursorInput },
    { label: bt("창작 멘토", "Creative mentors"), to: "/learn?view=today#learn-mentor", icon: MessagesSquare },
  ];
  const more: MoreItem[] = [
    ...hubItems.map((item) => ({ ...item, group: "plan", groupLabel: bt("오늘의 학습", "Today’s plan") })),
    ...LEARN_NAV_GROUPS.flatMap((group) => group.items
      .filter((item) => item.path !== "/learn")
      .map((item) => ({ group: group.id, groupLabel: t(group.label), label: t(item.label), to: item.path, icon: item.icon }))),
    { label: share.copied ? bt("주소 복사됨", "Link copied") : bt("주소 복사", "Copy link"), icon: Copy, onSelect: () => void share.copy() },
    { label: bt("학습 목차 CSV", "Curriculum CSV"), icon: Download, onSelect: share.downloadCsv },
    { label: bt("기록 지우기", "Clear records"), icon: Eraser, to: "/learn?view=today#learn-reset", danger: true },
  ];

  return (
    <div className="learn-scene-home">
      {store.warning ? <p className="learn-caution" role="status">{store.warning}</p> : null}
      {share.failed ? <p className="learn-caution" role="status">{bt("복사하지 못했어요. 주소 표시줄에서 복사하세요.", "Couldn’t copy. Copy it from the address bar.")}</p> : null}
      <SceneHead
        scene={nextCover.scene}
        title={bt("배우기", "Learn")}
        action={{ label: actionLabel, to: nextHref, icon: reviewing ? RotateCcw : Play }}
        more={more}
        moreLabel={bt("더보기", "More")}
      >
        <span className="learn-scene-next">
          <span className="learn-next-lesson__meta">
            {reviewing ? bt("오늘의 복습", "Today’s review") : bt("오늘의 강의", "Today’s lesson")}
            {pathIndex >= 0 && <span>{bt(`${pathIndex + 1}강`, `Lesson ${pathIndex + 1}`)}</span>}
            <span><Clock3 size={15} aria-hidden="true" />{bt(`약 ${nextLesson.minutes}분`, `About ${nextLesson.minutes} min`)}</span>
          </span>
          <strong className="learn-scene-next__title">{nextCover.label}</strong>
          <span className="learn-next-lesson__progress">
            <PathCuts lessons={pathLessons} store={store} nextId={nextLesson.id} completed={completed} />
            {nextState === "in-progress" && <span>{progressNote(nextLesson)}</span>}
          </span>
        </span>
      </SceneHead>

      <section className="learn-scene-tiles" aria-labelledby="learn-scene-tiles-title">
        {isFiltered || !featuredLessons.length ? (
          <h2 id="learn-scene-tiles-title" className="sr-only">{bt("강의", "Lessons")}</h2>
        ) : (
          <>
            <div className="learn-scene-tiles__bar">
              <h2 id="learn-scene-tiles-title">{bt("같은 경로의 다른 강의", "More on this path")}</h2>
            </div>
            <PictureGrid
              min="clamp(10rem, 26vw, 20rem)"
              label={bt("강의 목록", "Lesson list")}
              className="learn-scene-tiles__featured"
            >
              {featuredLessons.map(renderTile)}
            </PictureGrid>
          </>
        )}

        <details
          key={isFiltered ? "filtered" : "default"}
          ref={catalogDetailsRef}
          data-testid="learn-scene-catalog-disclosure"
          open={isFiltered || undefined}
          className="learn-scene-catalog"
        >
          <summary className="learn-scene-catalog__summary min-h-11 [word-break:keep-all]">
            <span>{bt("전체 강의 둘러보기 · 거르기", "Browse all lessons & filter")}</span>
            {isFiltered ? <span className="learn-scene-tiles__filter">{filterLabels[filter]}</span> : null}
            <span className="learn-scene-catalog__count tabular-nums">
              {isFiltered
                ? bt(`${filteredLessons.length}개`, `${filteredLessons.length}`)
                : bt(`${remainingLessons.length}개 더`, `${remainingLessons.length} more`)}
            </span>
            <ChevronDown size={15} aria-hidden="true" className="learn-scene-catalog__chevron motion-reduce:transition-none" />
          </summary>

          <div className="learn-scene-catalog__body">
            <div className="learn-scene-tiles__bar">
              <h3>{isFiltered ? filterLabels[filter] : bt("나머지 강의", "More lessons")}</h3>
              <MoreMenu
                label={bt("거르기", "Filter")}
                icon={Filter}
                items={TILE_FILTERS.map((value) => ({ label: filterLabels[value], active: filter === value, onSelect: () => pickFilter(value) }))}
              />
            </div>

            {shownCatalog.length > 0 ? (
              <PictureGrid
                min="clamp(9.5rem, 21vw, 16rem)"
                label={isFiltered ? bt("강의 목록", "Lesson list") : bt("나머지 강의 목록", "More lessons")}
              >
                {shownCatalog.map(renderTile)}
              </PictureGrid>
            ) : (
              <div className="learn-scene-empty">
                <ScenePanel scene="lost" ratio="wide" decorative className="learn-scene-empty__art" />
                <p>{bt("없어요", "None yet")}</p>
                <SceneAction tone="line" label={bt("전체 보기", "Show all")} onSelect={() => pickFilter("all")} />
              </div>
            )}

            {catalogLessons.length > shownCatalog.length ? (
              <SceneAction
                tone="line"
                className="learn-scene-tiles__more"
                label={bt(`더 보기 ${catalogLessons.length - shownCatalog.length}`, `Show ${catalogLessons.length - shownCatalog.length} more`)}
                onSelect={() => setLimit((value) => value + MORE_TILES_STEP)}
              />
            ) : null}
          </div>
        </details>
      </section>
    </div>
  );
}
