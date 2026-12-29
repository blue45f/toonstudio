import {
  Brain,
  ChevronDown,
  Copy,
  Download,
  Eraser,
  Filter,
  ListChecks,
  MessagesSquare,
  Play,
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
import type { LabKind, Lesson } from "./learning-model";
import { getLessonState, type LessonState } from "./learning-paths";
import type { LearningStore } from "./use-learning-progress";
import { LEARN_NAV_GROUPS } from "./learn-nav-groups";
import { useLearnShareActions } from "./use-learn-share-actions";

import "./learn-scene-home.css";

const FEATURED_TILES = 3;
const MORE_TILES_STEP = 8;

/** 실습 종류마다 쓰는 표지 장면. 같은 종류가 이어져도 그림이 겹치지 않게 돌려 쓴다. */
const LAB_SCENES: Readonly<Record<LabKind, readonly SceneId[]>> = {
  pacing: ["panel", "lesson", "chase", "wall", "story"],
  perspective: ["scroll", "map", "harbor"],
  strokes: ["brush", "draw"],
  layers: ["layer", "select", "move"],
  lettering: ["balloon", "speed"],
  values: ["tone", "dusk", "fill", "color", "sunset"],
};

function lessonCoverScene(lesson: Lesson): SceneId {
  const pool = LAB_SCENES[lesson.lab];
  const order = LESSONS.filter((item) => item.lab === lesson.lab).findIndex((item) => item.id === lesson.id);
  return pool[Math.max(0, order) % pool.length] ?? "lesson";
}

type TileFilter = "all" | "foundation" | "studio" | "doing" | "done";
const TILE_FILTERS: readonly TileFilter[] = ["all", "foundation", "studio", "doing", "done"];

function matchesFilter(filter: TileFilter, lesson: Lesson, state: LessonState): boolean {
  if (filter === "foundation" || filter === "studio") return lesson.track === filter;
  if (filter === "doing") return state === "in-progress";
  if (filter === "done") return state === "completed";
  return true;
}

/** 추천 경로의 컷이 하나씩 채워지는 진행 그림. */
function PathCuts({ lessons, store, label }: { readonly lessons: readonly Lesson[]; readonly store: LearningStore; readonly label: string }) {
  const states = lessons.map((lesson) => getLessonState(store.progress, lesson.id));
  const nextIndex = states.findIndex((state) => state !== "completed");
  const done = states.filter((state) => state === "completed").length;
  return (
    <span className="learn-scene-cuts" role="img" aria-label={label} title={label}>
      <span className="learn-scene-cuts__strip" aria-hidden="true">
        {lessons.map((lesson, index) => (
          <span key={lesson.id} data-state={states[index]} data-next={index === nextIndex ? "" : undefined} />
        ))}
      </span>
      <span className="learn-scene-cuts__count" aria-hidden="true">{done}/{lessons.length}</span>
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
  const resuming = nextState === "in-progress";
  const completed = pathLessons.filter((lesson) => getLessonState(store.progress, lesson.id) === "completed").length;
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

  const featuredLessons = LESSONS.slice(0, FEATURED_TILES);
  const remainingLessons = LESSONS.slice(FEATURED_TILES);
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
    return (
      <PictureTile
        key={lesson.id}
        to={lessonHref(lesson)}
        scene={lessonCoverScene(lesson)}
        label={lesson.title}
        selected={state === "completed"}
        note={minutes}
        description={`${minutes}${state === "completed" ? bt(", 완료", ", done") : state === "in-progress" ? bt(", 하는 중", ", in progress") : ""}`}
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
        scene="lesson"
        title={bt("배우기", "Learn")}
        action={{ label: resuming ? bt("이어서 배우기", "Continue") : bt("첫 강의 시작", "Start the first lesson"), to: nextHref, icon: Play }}
        more={more}
        moreLabel={bt("더보기", "More")}
      >
        <span className="learn-scene-next">
          {resuming ? <span className="learn-scene-next__title">{nextLesson.title}</span> : null}
          <PathCuts
            lessons={pathLessons}
            store={store}
            label={bt(`추천 경로 ${pathLessons.length}컷 중 ${completed}컷 완료`, `${completed} of ${pathLessons.length} lessons done in your path`)}
          />
        </span>
      </SceneHead>

      <section className="learn-scene-tiles" aria-labelledby="learn-scene-tiles-title">
        {isFiltered ? (
          <h2 id="learn-scene-tiles-title" className="sr-only">{bt("강의", "Lessons")}</h2>
        ) : (
          <>
            <div className="learn-scene-tiles__bar">
              <h2 id="learn-scene-tiles-title">{bt("강의", "Lessons")}</h2>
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
