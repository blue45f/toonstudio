import {
  Brain,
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
import { useState } from "react";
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

const FIRST_TILES = 8;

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

/** 걸리는 시간 점: 5분에 한 점. 숫자는 화면 읽기와 이름 풍선이 말한다. */
function MinuteDots({ minutes, label }: { readonly minutes: number; readonly label: string }) {
  const count = Math.min(5, Math.max(1, Math.round(minutes / 5)));
  return (
    <span className="learn-scene-dots" role="img" aria-label={label} title={label}>
      {Array.from({ length: count }, (_, index) => <span key={index} />)}
    </span>
  );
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

/** `/learn` 첫 화면: 장면 한 장과 시작 하나, 아래는 강의 그림 타일. 나머지 학습 화면은 ⋯ 안에 있다. */
export function LearnSceneHome({ store, nextLesson, nextState, nextHref, pathLessons, lessonHref }: LearnSceneHomeProps) {
  const bt = useBilingual("LearnSceneHome");
  const t = useT();
  const share = useLearnShareActions();
  const [params, setParams] = useSearchParams();
  const [limit, setLimit] = useState(FIRST_TILES);
  const rawFilter = params.get("show") ?? "all";
  const filter: TileFilter = TILE_FILTERS.includes(rawFilter as TileFilter) ? (rawFilter as TileFilter) : "all";
  const resuming = nextState === "in-progress";
  const completed = pathLessons.filter((lesson) => getLessonState(store.progress, lesson.id) === "completed").length;

  const lessons = LESSONS.filter((lesson) => matchesFilter(filter, lesson, getLessonState(store.progress, lesson.id)));
  const shown = lessons.slice(0, limit);

  const pickFilter = (next: TileFilter) => {
    const updated = new URLSearchParams(params);
    if (next === "all") updated.delete("show");
    else updated.set("show", next);
    setParams(updated, { replace: true });
    setLimit(FIRST_TILES);
  };

  const filterLabels: Readonly<Record<TileFilter, string>> = {
    all: bt("전체", "All"),
    foundation: bt("기초", "Basics"),
    studio: bt("스튜디오", "Studio"),
    doing: bt("하는 중", "In progress"),
    done: bt("끝냄", "Done"),
  };

  const hubItems: readonly { readonly label: string; readonly to: string; readonly icon: LucideIcon }[] = [
    { label: bt("학습 설정", "Learning plan"), to: "/learn?view=today#learn-plan", icon: Settings2 },
    { label: bt("강좌 찾기", "Find courses"), to: "/learn?view=library", icon: ListChecks },
    { label: bt("역량 지도", "Skill map"), to: "/learn?view=skills", icon: Brain },
    { label: bt("문장 연습", "Sentence practice"), to: "/learn?view=today#learn-practice", icon: TextCursorInput },
    { label: bt("창작 멘토", "Creative mentors"), to: "/learn?view=today#learn-mentor", icon: MessagesSquare },
  ];
  const more: MoreItem[] = [
    ...hubItems,
    ...LEARN_NAV_GROUPS.flatMap((group) => group.items)
      .filter((item) => item.path !== "/learn")
      .map((item) => ({ label: t(item.label), to: item.path, icon: item.icon })),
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
        title={resuming ? bt("이어 배우기", "Keep going") : bt("배우기", "Learn")}
        action={{ label: resuming ? bt("이어서", "Continue") : bt("시작", "Start"), to: nextHref, icon: Play }}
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
        <div className="learn-scene-tiles__bar">
          <h2 id="learn-scene-tiles-title">{bt("강의", "Lessons")}</h2>
          {filter === "all" ? null : <span className="learn-scene-tiles__filter">{filterLabels[filter]}</span>}
          <MoreMenu
            label={bt("거르기", "Filter")}
            icon={Filter}
            items={TILE_FILTERS.map((value) => ({ label: filterLabels[value], active: filter === value, onSelect: () => pickFilter(value) }))}
          />
        </div>
        {shown.length > 0 ? (
          <PictureGrid min="clamp(9.5rem, 21vw, 16rem)" label={bt("강의 목록", "Lesson list")}>
            {shown.map((lesson) => {
              const state = getLessonState(store.progress, lesson.id);
              const minutes = bt(`약 ${lesson.minutes}분`, `About ${lesson.minutes} min`);
              return (
                <PictureTile
                  key={lesson.id}
                  to={lessonHref(lesson)}
                  scene={lessonCoverScene(lesson)}
                  label={lesson.title}
                  selected={state === "completed"}
                  note={<MinuteDots minutes={lesson.minutes} label={minutes} />}
                  description={`${minutes}${state === "completed" ? bt(", 완료", ", done") : state === "in-progress" ? bt(", 하는 중", ", in progress") : ""}`}
                />
              );
            })}
          </PictureGrid>
        ) : (
          <div className="learn-scene-empty">
            <ScenePanel scene="lost" ratio="wide" decorative className="learn-scene-empty__art" />
            <p>{bt("없어요", "None yet")}</p>
            <SceneAction tone="line" label={bt("전체 보기", "Show all")} onSelect={() => pickFilter("all")} />
          </div>
        )}
        {lessons.length > shown.length ? (
          <SceneAction
            tone="line"
            className="learn-scene-tiles__more"
            label={bt(`더 보기 ${lessons.length - shown.length}`, `Show ${lessons.length - shown.length} more`)}
            onSelect={() => setLimit((value) => value + FIRST_TILES)}
          />
        ) : null}
      </section>
    </div>
  );
}
