import { QueryInput } from "@/shared/components/QueryInput";
import { ArrowRight, BookOpen, Check, History, ListOrdered, MessagesSquare, Play, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  NOTEBOOKLM_ATLAS_SLIDES_4,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { LearnFilterMenu } from "../LearnFilterMenu";
import { LearnSceneHead } from "../LearnSceneHead";
import { matchesSearch } from "../learning-model";
import { TraceDirectionVisualStrip } from "../TraceDirectionVisualStrip";
import { useLearningProgress } from "../use-learning-progress";
import { DIRECTION_LESSONS } from "./direction-course";
import { DIRECTION_MODES, directionLessonLink, type DirectionMode } from "./direction-lab-registry";
import { directionStorage, readDirectionResume } from "./direction-resume";
import { DirectionArt } from "./DirectionArt";
import "./direction-learning.css";

const GROUPS = [
  { id: "camera", scene: "filming", ko: "시선과 카메라", en: "Gaze & camera", modes: ["reading", "shots", "angles", "framing"] },
  { id: "sequence", scene: "panel", ko: "컷과 스크롤", en: "Panels & scroll", modes: ["panels", "transitions", "time", "space", "scroll"] },
  { id: "expression", scene: "puppets", ko: "감정과 이야기", en: "Emotion & story", modes: ["emotion", "lettering", "expression", "color", "story"] },
] as const;

const EFFECTS: readonly { ko: string; en: string; mode: DirectionMode; methodKo: string; methodEn: string }[] = [
  { ko: "첫 시선을 정하고 싶어요", en: "Guide the first glance", mode: "reading", methodKo: "정보의 크기와 읽는 순서", methodEn: "Visual hierarchy and reading order" },
  { ko: "표정에 더 가까이 가고 싶어요", en: "Move closer to an expression", mode: "shots", methodKo: "화면 범위와 샷의 변화", methodEn: "Shot size and framing" },
  { ko: "대화 위치가 헷갈려요", en: "Clarify a conversation's layout", mode: "space", methodKo: "180도 축과 좌우 관계", methodEn: "The action axis and screen position" },
  { ko: "다음 컷을 기다리게 하고 싶어요", en: "Build anticipation for the next panel", mode: "time", methodKo: "간격과 정보 공개 시점", methodEn: "Gutters and reveal timing" },
  { ko: "세로 화면의 반전을 만들고 싶어요", en: "Stage a reveal on a phone", mode: "scroll", methodKo: "화면 밖 정보와 스크롤", methodEn: "Offscreen information and scrolling" },
  { ko: "큰 소리와 작은 소리를 나누고 싶어요", en: "Distinguish loud and quiet sounds", mode: "lettering", methodKo: "글자 크기·방향·주변 여백", methodEn: "Letter size, direction and space" },
  { ko: "색을 빼도 장면이 읽히게 해요", en: "Keep the scene readable without color", mode: "color", methodKo: "명도 비교와 조명", methodEn: "Value comparison and lighting" },
  { ko: "이야기를 컷으로 바꾸고 싶어요", en: "Turn a story into panels", mode: "story", methodKo: "상황·변화·선택의 콘티", methodEn: "Situation, change and choice" },
];

export function DirectionMiniature({ mode }: { mode: DirectionMode }) {
  const mood = mode === "expression" ? 3 : mode === "emotion" ? 2 : 0;
  const light = mode === "color" ? 2 : 1;
  const grouped = ["reading", "panels", "transitions", "time", "scroll", "story"].includes(mode);
  return <div className={`direction-miniature${grouped ? " direction-miniature--sequence" : ""}`} data-mode={mode} aria-hidden="true">
    {grouped ? [0, 1, 2].map((index) => <div key={index}><DirectionArt mood={index === 1 ? 3 : index === 2 ? 0 : 4} light={index} /></div>) : <DirectionArt mood={mood} light={light} />}
    {mode === "framing" && <div className="direction-third-grid" />}
    {mode === "angles" && <div className="direction-horizon-line" />}
    {mode === "space" && <span className="direction-miniature-glyph">A ↔ B</span>}
    {mode === "lettering" && <span className="direction-miniature-glyph">쾅!</span>}
  </div>;
}

export function DirectionLearningPage() {
  const t = useBilingual("learn.direction.home");
  const ko = useI18n((state) => state.lang.toLowerCase().startsWith("ko"));
  const dirHero = resolveAtelierUltraHeroLocale("panel-direction-study", ko ? "ko" : "en");
  const store = useLearningProgress();
  const [params, setParams] = useSearchParams();
  const query = (params.get("q") ?? "").slice(0, 120);
  const group = GROUPS.find((item) => item.id === params.get("group"))?.id ?? "all";
  const [lastMode] = useState(() => readDirectionResume(directionStorage()));
  const completed = DIRECTION_LESSONS.filter((lesson) => store.progress.lessons[lesson.id]?.completed).length;
  const next = lastMode ?? DIRECTION_MODES.find((mode) => !store.progress.lessons[`direction-${mode}`]?.completed) ?? "reading";
  const nextLesson = DIRECTION_LESSONS.find((lesson) => lesson.id === `direction-${next}`) ?? DIRECTION_LESSONS[0];
  const title = t("눈으로 익히는 컷 연출", "Learn comic direction by seeing");
  const filtered = DIRECTION_LESSONS.filter((lesson, index) => (group === "all" || GROUPS.find((item) => item.id === group)?.modes.some((mode) => mode === DIRECTION_MODES[index]))
    && matchesSearch(query, [lesson.title, lesson.summary, ...lesson.terms]));

  useEffect(() => { document.title = `${title} · ToonStudio`; }, [title]);

  const setFilter = (key: string, value: string) => {
    const updated = new URLSearchParams(params);
    if (!value || value === "all") updated.delete(key); else updated.set(key, value);
    setParams(updated, { replace: true });
  };

  return <div className="direction-learning-page">
    <LearnSceneHead
      scene="leap"
      title={t("컷 연출", "Panel direction")}
      action={{ label: lastMode ? t("이어 하기", "Resume") : t("움직여 보기", "Try a scene"), icon: Play, to: directionLessonLink(next, true) }}
      more={[
        { id: "direction-path", label: t("순서대로 배우기", "Follow the course"), icon: ListOrdered, to: "/learn/paths/direction-practice" },
        { id: "direction-terms", label: t("모르는 용어 찾아보기", "Look up a term"), icon: BookOpen, to: "/learn/glossary" },
        { id: "direction-records", label: t("학습 기록", "Records"), icon: History, to: "/learn/records" },
        { id: "direction-talk", label: t("독자·작가로 의견 나누기", "Share your view"), icon: MessagesSquare, to: "/community/participate" },
      ]}
    >
      <span className="direction-head-progress" role="img" aria-label={t(`${DIRECTION_LESSONS.length}개 실습 중 ${completed}개 완료`, `${completed} of ${DIRECTION_LESSONS.length} practices done`)}>
        {DIRECTION_LESSONS.map((lesson) => <span key={lesson.id} data-done={store.progress.lessons[lesson.id]?.completed ? "" : undefined} />)}
      </span>
    </LearnSceneHead>

    <AtelierPageVisualHero
      {...dirHero}
      testId="direction-learning-visual-hero"
      actions={
        <AtelierDockedMediaDeck
          ko={ko}
          heroPreview={{ src: dirHero.imageSrc, alt: dirHero.imageAlt }}
          overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[3]}
          visualCard={NOTEBOOKLM_ATLAS_SLIDES_4[3]}
          testIdPrefix="direction-media"
        />
      }
    />

    <PageExtra>
      <p>{t("한 장면을 움직여 보고, 내 컷에 적용하세요.", "Move one scene, then apply what you see to your own panels.")} {nextLesson?.title}</p>
      <TraceDirectionVisualStrip variant="direction" completedCount={completed} totalLessons={DIRECTION_LESSONS.length} />
      <p>{t("학습 기록은 이 브라우저에 저장되며 기록 화면에서 백업할 수 있어요.", "Records stay in this browser and can be backed up from Records.")}</p>
    </PageExtra>
    <SurfaceTelemetryAudioHud
      testId="direction-learning-telemetry-hud"
      audioButtonTestId="direction-learning-audio-btn"
      locale={t("ko", "en") === "en" ? "en" : "ko"}
      className="my-3"
      title={t("컷 연출 실습 완료·탐색 분포", "Direction practice completion split")}
      summaryBadge={`${completed}/${DIRECTION_LESSONS.length}`}
      segments={[
        { id: "done", label: t("완료 실습", "Completed"), value: completed, tone: "good" },
        { id: "left", label: t("남은 실습", "Remaining"), value: Math.max(0, DIRECTION_LESSONS.length - completed), tone: "muted" },
        { id: "filtered", label: t("필터 결과", "Filtered"), value: filtered.length, tone: "accent" },
      ]}
    />
    {store.warning && <div className="direction-storage-warning" role="status"><p>{store.warning}</p><button type="button" onClick={store.retrySave}>{t("저장 다시 시도", "Retry saving")}</button></div>}

    <section id="direction-lessons" aria-labelledby="direction-lessons-title">
      <h2 id="direction-lessons-title" className="sr-only">{t("지금 바꿔 보고 싶은 것", "What would you like to change?")}</h2>
      <div className="learn-filter-bar"><LearnFilterMenu
        label={t("실습 분류", "Practice category")}
        value={group}
        onChange={(value) => setFilter("group", value)}
        options={[{ id: "all", label: t("전체", "All") }, ...GROUPS.map((item) => ({ id: item.id, label: t(item.ko, item.en), scene: item.scene }))]}
      /><label className="direction-search"><Search size={17} aria-hidden="true" /><span className="sr-only">{t("연출 실습 검색", "Search direction practice")}</span><QueryInput type="search" maxLength={120} value={query} onChange={(event) => setFilter("q", event.currentTarget.value)} placeholder={t("샷, 스크롤, 색…", "Shot, scroll, color…")} /></label></div>
      <p className="direction-result-count sr-only" role="status">{t(`${filtered.length}개 실습`, `${filtered.length} practices`)}</p>
      <div className="direction-course-grid">{filtered.map((lesson) => {
        const index = DIRECTION_LESSONS.indexOf(lesson);
        const mode = DIRECTION_MODES[index];
        if (!mode) return null;
        const done = store.progress.lessons[lesson.id]?.completed;
        return <Link className="direction-course-card" key={lesson.id} to={directionLessonLink(mode, true)}>
          <DirectionMiniature mode={mode} />
          <div className="direction-course-card-copy"><div className="direction-course-number"><span>{String(index + 1).padStart(2, "0")}</span>{done && <span><Check size={15} aria-hidden="true" />{t("완료", "Complete")}</span>}</div><h3>{lesson.title}</h3></div>
        </Link>;
      })}</div>
      {!filtered.length && <div className="direction-empty"><p>{t("다른 단어나 분류로 찾아보세요.", "Try another word or category.")}</p><button type="button" onClick={() => setParams({})}>{t("필터 초기화", "Reset filters")}</button></div>}
    </section>

    <details className="direction-technique-map"><summary>{t("원하는 효과로 연출 찾기", "Find a technique by its effect")}</summary><table><caption className="sr-only">{t("연출 효과와 실습 연결", "Effects and practice links")}</caption><thead><tr><th scope="col">{t("장면의 목표", "Scene goal")}</th><th scope="col">{t("실험할 것", "Try changing")}</th></tr></thead><tbody>{EFFECTS.map((effect) => <tr key={effect.mode}><th scope="row">{t(effect.ko, effect.en)}</th><td><Link to={directionLessonLink(effect.mode, true)}>{t(effect.methodKo, effect.methodEn)} <ArrowRight size={14} aria-hidden="true" /></Link></td></tr>)}</tbody></table></details>

  </div>;
}

export default DirectionLearningPage;
