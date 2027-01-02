import { ChevronDown, Download, FileDown, ListPlus, Search, Telescope, Upload } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SiteRail } from "@/domains/legal/public/site-rail";
import { SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { useSiteTabs } from "@/domains/legal/public/site-tabs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { MotionTimeline, MotionReveal } from "@/shared/motion-assets";
import { ClassroomProgressVisualHud } from "./ClassroomProgressVisualHud";
import { LearnSceneHead } from "./LearnSceneHead";
import { LearnUnderlineTabs, type LearnUnderlineTabItem } from "./LearnUnderlineTabs";
import { LESSONS } from "./learning-content";
import {
  CLASSROOM_TEMPLATES,
  createClassroomPlan,
  loadClassroomPlan,
  parseClassroomPlan,
  saveClassroomPlan,
  type ClassroomAssignment,
  type ClassroomPlan,
  type ClassroomTemplateId,
} from "./learning-classroom";
import {
  buildClassroomPlanCsv,
  downloadClassroomPlanCsv,
  parseClassroomAssignmentFilterParam,
  type ClassroomAssignmentFilter,
} from "./learning-classroom-csv";
import { CURATED_LEARNING_RESOURCES } from "./learning-resources";
import { getLessonState } from "./learning-paths";
import { learnStatusText } from "./learn-status-i18n";
import { useLearningProgress } from "./use-learning-progress";

const LazyClassroomCritiqueRubricPanel = lazyRetry(() =>
  import("./ClassroomCritiqueRubricPanel").then((m) => ({
    default: m.ClassroomCritiqueRubricPanel,
  })),
  "ClassroomCritiqueRubricPanel",
);

const LazyEducationInstitutionPanel = lazyRetry(() =>
  import("./EducationInstitutionPanel").then((m) => ({
    default: m.EducationInstitutionPanel,
  })),
  "EducationInstitutionPanel",
);

const LazyKaistoryLearningPlatformSection = lazyRetry(() =>
  import("./ContiLearningPlatformSection").then((m) => ({
    default: m.KaistoryLearningPlatformSection,
  })),
  "KaistoryLearningPlatformSection",
);

type ClassroomTab = "curriculum" | "assignments" | "roadmap";
const CLASSROOM_TABS: readonly ClassroomTab[] = ["curriculum", "assignments", "roadmap"];
const CLASSROOM_TAB_PREFIX = "classroom";
const MAX_WEEKS = 24;
const MAX_PLAN_FILE_BYTES = 250_000;

function browserStorage(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

function assignmentId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `assignment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function lessonUrl(id: string): string {
  return `/learn/lessons/${encodeURIComponent(id)}`;
}

export function LearningClassroomPage() {
  const bt = useBilingual("LearningClassroomPage");
  const locale = useI18n((state) => state.lang).startsWith("en") ? "en" : "ko";
  const [searchParams, setSearchParams] = useSearchParams();
  const [assignmentFilter, setAssignmentFilter] = useState<ClassroomAssignmentFilter>(() =>
    parseClassroomAssignmentFilterParam(searchParams.get("assignmentStatus")),
  );
  const [plan, setPlan] = useState<ClassroomPlan>(() => loadClassroomPlan(browserStorage()));
  const learningStore = useLearningProgress();
  const [warning, setWarning] = useState("");
  const [title, setTitle] = useState("");
  const [week, setWeek] = useState(1);
  const [lessonId, setLessonId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [notes, setNotes] = useState("");
  const [curriculumWeek, setCurriculumWeek] = useState(1);
  const [curriculumContent, setCurriculumContent] = useState("");
  const [openWeeks, setOpenWeeks] = useState<ReadonlySet<number>>(() => new Set([1]));
  const [builderOpen, setBuilderOpen] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const { value: activeTab, select: selectTab, isMounted } = useSiteTabs({ ids: CLASSROOM_TABS, fallback: "curriculum", param: "view" });

  useEffect(() => {
    document.title = locale === "en" ? "Classroom · ToonStudio Academy" : "클래스룸 · 툰스튜디오 아카데미";
  }, [locale]);

  const selectAssignmentFilter = (nextFilter: ClassroomAssignmentFilter) => {
    setAssignmentFilter(nextFilter);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextFilter === "all") next.delete("assignmentStatus");
        else next.set("assignmentStatus", nextFilter);
        return next;
      },
      { replace: true },
    );
  };

  const handleExportClassroomCsv = () => {
    const csv = buildClassroomPlanCsv(plan, assignmentFilter);
    downloadClassroomPlanCsv(`toonstudio-classroom-${plan.templateId}.csv`, csv);
  };

  const lessonById = useMemo(() => new Map(LESSONS.map((lesson) => [lesson.id, lesson])), []);
  const resourceById = useMemo(() => new Map(CURATED_LEARNING_RESOURCES.map((resource) => [resource.id, resource])), []);
  const template = CLASSROOM_TEMPLATES.find((candidate) => candidate.id === plan.templateId) ?? CLASSROOM_TEMPLATES[0];

  function persist(next: ClassroomPlan) {
    const stamped = { ...next, updatedAt: new Date().toISOString() };
    setPlan(stamped);
    setWarning(saveClassroomPlan(browserStorage(), stamped) ? "" : learnStatusText("learn.status.classroom.planSaveFailed", "이 기기에 수업 계획을 저장하지 못했어요. 내보내기로 사본을 보관하세요."));
  }

  function applyTemplate(templateId: ClassroomTemplateId) {
    const next = createClassroomPlan(templateId);
    const assignments = plan.assignments.map((assignment) => ({
      ...assignment,
      week: Math.min(assignment.week, next.weeks.length),
    }));
    persist({ ...next, assignments });
    setWeek(1);
    setCurriculumWeek(1);
    setLessonId("");
    setCurriculumContent("");
    setOpenWeeks(new Set([1]));
  }

  function setWeekOpen(weekNumber: number, open: boolean) {
    setOpenWeeks((current) => {
      if (current.has(weekNumber) === open) return current;
      const next = new Set(current);
      if (open) next.add(weekNumber);
      else next.delete(weekNumber);
      return next;
    });
  }

  function addWeek() {
    if (plan.weeks.length >= MAX_WEEKS) {
      setWarning(bt(`수업 계획은 최대 ${MAX_WEEKS}주까지 구성할 수 있어요.`, `A class plan can have up to ${MAX_WEEKS} weeks.`));
      return;
    }
    const nextWeek = plan.weeks.length + 1;
    persist({
      ...plan,
      weeks: [...plan.weeks, {
        week: nextWeek,
        title: bt(`새 학습 주차 ${nextWeek}`, `New week ${nextWeek}`),
        summary: bt("학습 목표와 실습 내용을 입력하세요.", "Add the learning goal and practice for this week."),
        lessonIds: [],
        resourceIds: [],
      }],
    });
    setCurriculumWeek(nextWeek);
    setWeek(nextWeek);
    setWeekOpen(nextWeek, true);
  }

  function addAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedTitle = title.normalize("NFKC").trim().slice(0, 160);
    if (!normalizedTitle) return;
    const assignment: ClassroomAssignment = {
      id: assignmentId(),
      title: normalizedTitle,
      week: Math.max(1, Math.min(plan.weeks.length, week)),
      lessonId: lessonId || null,
      dueDate: dueDate.slice(0, 20),
      notes: notes.slice(0, 1200),
      completed: false,
    };
    persist({ ...plan, assignments: [...plan.assignments, assignment] });
    setTitle("");
    setDueDate("");
    setNotes("");
  }

  function removeAssignment(id: string) {
    persist({ ...plan, assignments: plan.assignments.filter((assignment) => assignment.id !== id) });
  }

  function toggleAssignmentDone(id: string) {
    persist({
      ...plan,
      assignments: plan.assignments.map((assignment) => assignment.id === id
        ? { ...assignment, completed: !assignment.completed }
        : assignment),
    });
  }

  const assignmentsDone = plan.assignments.filter((assignment) => assignment.completed).length;
  const visibleAssignments = plan.assignments.filter((assignment) => {
    if (assignmentFilter === "done") return assignment.completed;
    if (assignmentFilter === "todo") return !assignment.completed;
    return true;
  });

  function addCurriculumContent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!curriculumContent) return;
    const [kind, rawId] = curriculumContent.split(":", 2);
    const id = rawId ?? "";
    const targetWeek = Math.max(1, Math.min(plan.weeks.length, curriculumWeek));
    const validLesson = kind === "lesson" && lessonById.has(id);
    const validResource = kind === "resource" && resourceById.has(id);
    if (!validLesson && !validResource) return;

    persist({
      ...plan,
      weeks: plan.weeks.map((item) => {
        if (item.week !== targetWeek) return item;
        if (validLesson) return { ...item, lessonIds: [...new Set([...item.lessonIds, id])] };
        return { ...item, resourceIds: [...new Set([...item.resourceIds, id])] };
      }),
    });
    setWeekOpen(targetWeek, true);
    setCurriculumContent("");
  }

  function removeCurriculumContent(weekNumber: number, kind: "lesson" | "resource", id: string) {
    persist({
      ...plan,
      weeks: plan.weeks.map((item) => item.week !== weekNumber ? item : {
        ...item,
        lessonIds: kind === "lesson" ? item.lessonIds.filter((candidate) => candidate !== id) : item.lessonIds,
        resourceIds: kind === "resource" ? item.resourceIds.filter((candidate) => candidate !== id) : item.resourceIds,
      }),
    });
  }

  async function importPlan(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (file.size > MAX_PLAN_FILE_BYTES) {
      setWarning(bt("수업 계획 파일이 너무 커요. 250KB 이하 JSON 파일을 사용하세요.", "The class plan file is too large. Use a JSON file of 250 KB or less."));
      return;
    }
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || (parsed as { version?: unknown }).version !== 1) {
        throw new Error("unsupported classroom plan");
      }
      const imported = parseClassroomPlan(raw);
      persist(imported);
      setWeek(1);
      setCurriculumWeek(1);
      setCurriculumContent("");
      setOpenWeeks(new Set([1]));
    } catch {
      setWarning(learnStatusText("learn.status.classroom.planImportFailed", "수업 계획을 가져오지 못했어요. ToonStudio Classroom JSON 형식을 확인하세요."));
    }
  }

  function exportPlan() {
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-classroom-${plan.templateId}.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const allWeeksOpen = plan.weeks.length > 0 && plan.weeks.every((item) => openWeeks.has(item.week));
  const tabs: readonly LearnUnderlineTabItem<ClassroomTab>[] = [
    { id: "curriculum", label: bt("수업 설계", "Plan"), count: bt(`${plan.weeks.length}주`, `${plan.weeks.length} wk`) },
    { id: "assignments", label: bt("과제", "Assignments"), count: plan.assignments.length ? `${assignmentsDone}/${plan.assignments.length}` : undefined },
    { id: "roadmap", label: bt("기관 확장", "Schools") },
  ];

  return (
    <div className="learn-page academy-classroom-page" lang={locale}>
      <LearnSceneHead
        scene="wall"
        title={bt("클래스룸", "Classroom")}
        action={{ label: bt("강좌 찾기", "Find lessons"), icon: Search, to: "/learn/resources" }}
        more={[
          { id: "classroom-import", label: bt("JSON 가져오기", "Import JSON"), icon: Upload, onSelect: () => importInputRef.current?.click() },
          { id: "classroom-export", label: bt("JSON 내보내기", "Export JSON"), icon: FileDown, onSelect: exportPlan },
          { id: "classroom-csv", label: bt("커리큘럼·과제 CSV", "Curriculum & assignments CSV"), icon: Download, onSelect: handleExportClassroomCsv },
          { id: "classroom-research", label: bt("리서치 데스크", "Research desk"), icon: Telescope, to: "/research" },
        ]}
      />
      <input
        ref={importInputRef}
        className="academy-hidden-file-input"
        type="file"
        accept="application/json,.json"
        aria-label={bt("수업 계획 JSON 가져오기", "Import class plan JSON")}
        onChange={(event) => void importPlan(event)}
      />

      <AtelierPageVisualHero
          testId="learning-classroom-visual-hero"
          imageSrc="/brand/atelier-page-heroes/hero-learn-classroom.webp"
          imageAlt={bt("주차별 웹툰 수업 커리큘럼과 과제를 정리하는 클래스룸 일러스트", "Classroom illustration of a weekly webtoon curriculum and assignments")}
          eyebrow={bt("교육기관용 클래스룸", "Classroom for schools")}
          title={bt("수업 설계부터 과제 실습까지", "From class design to hands-on assignments")}
          subtitle={bt("강좌·자료를 주차별로 묶고 바로 실습으로 이어가요.", "Group lessons and resources by week, then go straight to practice.")}
          chips={[
            { label: bt("과정 길이", "Length"), value: bt(`${plan.weeks.length}주`, `${plan.weeks.length} wk`) },
            { label: bt("과제 완료", "Assignments done"), value: `${assignmentsDone}/${plan.assignments.length}` },
            { label: bt("선택 템플릿", "Template"), value: template.title },
          ]}
          disclosureLabel={bt("클래스룸 운영 안내", "How the classroom works")}
          disclosureCount={2}
        >
          <p className="m-0">{bt("강좌와 외부 공식 자료를 주차별로 엮고, 학생이 툰스튜디오에서 바로 실습하게 만드는 교육기관 시범 기능이에요.", "A pilot for schools: combine lessons and official outside resources by week, and let students practice in ToonStudio right away.")}</p>
          <p className="m-0">{bt("기기 자동 저장 · 기관 반 서버 공유 지원(학교 학습관리시스템 연동 준비 중).", "Saves on this device automatically · school classes can be shared through the server (external LMS integration is in preparation).")}</p>
      </AtelierPageVisualHero>

      <PageExtra>
        <ClassroomProgressVisualHud weeks={plan.weeks} assignments={plan.assignments} templateTitle={template.title} />
      </PageExtra>

      {warning && <p className="learn-caution" role="status">{warning}</p>}

      <section className="academy-classroom-tabs" aria-label={bt("클래스룸 작업 영역", "Classroom workspace")}>
        <LearnUnderlineTabs tabs={tabs} value={activeTab} onChange={selectTab} label={bt("클래스룸 작업 영역", "Classroom workspace")} idPrefix={CLASSROOM_TAB_PREFIX} />

        <SiteTabPanel idPrefix={CLASSROOM_TAB_PREFIX} id="curriculum" active={activeTab === "curriculum"} mounted={isMounted("curriculum")} className="academy-tab-panel">
          <div className={activeTab === "curriculum" ? "ink-cascade" : undefined}>
          <section className="academy-template-picker" aria-labelledby="academy-template-title">
            <div className="learn-section-heading">
              <div><h2 id="academy-template-title">{bt("수업 고르기", "Choose a class")}</h2></div>
            </div>
            <SiteRail label={bt("수업 템플릿", "Class templates")} className="academy-template-rail" columns="sm:grid-cols-3" itemClassName="w-[min(78vw,17rem)]">
              {CLASSROOM_TEMPLATES.map((item) => (
                <button key={item.id} type="button" className="academy-template-card ink-frame min-h-11" aria-pressed={item.id === plan.templateId} onClick={() => applyTemplate(item.id)}>
                  <span className="tabular-nums">{bt(`${item.weeks.length}주 과정`, `${item.weeks.length}-week course`)}</span>
                  <strong>{item.title}</strong>
                </button>
              ))}
            </SiteRail>
            <details className="group mt-3 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <span className="inline-flex items-center gap-2">
                  <span>{bt("템플릿별 과정 설명 보기", "About each template")}</span>
                  <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">
                    {CLASSROOM_TEMPLATES.length}
                  </span>
                </span>
                <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <ul className="m-0 grid list-none gap-2 border-t border-line/70 py-3 p-0 text-xs leading-relaxed text-fg-2 sm:grid-cols-3">
                {CLASSROOM_TEMPLATES.map((item) => (
                  <li key={item.id} className="grid gap-0.5">
                    <strong className="font-semibold text-fg tabular-nums">{item.title} · {bt(`${item.weeks.length}주`, `${item.weeks.length} wk`)}</strong>
                    <p className="m-0 text-fg-2">{item.description}</p>
                  </li>
                ))}
              </ul>
            </details>
            <label className="academy-class-name" htmlFor="academy-class-name">{bt("수업 이름", "Class name")}
              <input
                id="academy-class-name"
                className="min-h-11"
                maxLength={160}
                value={plan.name}
                onChange={(event) => persist({ ...plan, name: event.currentTarget.value.slice(0, 160) })}
              />
            </label>
          </section>

          <section className="academy-week-section" aria-labelledby="academy-week-title">
            <div className="learn-section-heading">
              <div><h2 id="academy-week-title">{bt("주차별 흐름", "Weekly plan")}</h2></div>
              <div className="academy-week-heading-actions">
                <button type="button" className="min-h-11" onClick={addWeek} disabled={plan.weeks.length >= MAX_WEEKS}>{bt("주차 추가", "Add week")}</button>
                <button type="button" className="min-h-11" onClick={() => setOpenWeeks(allWeeksOpen ? new Set() : new Set(plan.weeks.map((item) => item.week)))}>
                  {allWeeksOpen ? bt("모두 접기", "Collapse all") : bt("모두 펼치기", "Expand all")}
                </button>
              </div>
            </div>
            <SiteDisclosure
              className="academy-builder-disclosure"
              icon={ListPlus}
              title={bt("수업 자료 배치", "Place class material")}
              summary={bt("자체 강좌와 검증된 외부 자료를 원하는 주차에 추가하세요.", "Add our lessons and verified outside resources to any week.")}
              open={builderOpen}
              onToggle={setBuilderOpen}
              bodyClassName="academy-builder-body"
            >
              <form className="academy-curriculum-builder" onSubmit={addCurriculumContent}>
                <label htmlFor="academy-curriculum-week">{bt("주차", "Week")}
                  <select id="academy-curriculum-week" className="min-h-11" value={curriculumWeek} onChange={(event) => setCurriculumWeek(Number(event.currentTarget.value))}>
                    {plan.weeks.map((item) => <option key={item.week} value={item.week}>{bt(`${item.week}주차`, `Week ${item.week}`)} · {item.title}</option>)}
                  </select>
                </label>
                <label htmlFor="academy-curriculum-content">{bt("강좌·자료", "Lesson or resource")}
                  <select id="academy-curriculum-content" className="min-h-11" required value={curriculumContent} onChange={(event) => setCurriculumContent(event.currentTarget.value)}>
                    <option value="">{bt("추가할 항목 선택", "Choose an item")}</option>
                    <optgroup label={bt("ToonStudio 자체 강좌", "ToonStudio lessons")}>
                      {LESSONS.map((lesson) => <option key={lesson.id} value={`lesson:${lesson.id}`}>{lesson.title}</option>)}
                    </optgroup>
                    <optgroup label={bt("큐레이션 학습 자료", "Curated resources")}>
                      {CURATED_LEARNING_RESOURCES.map((resource) => <option key={resource.id} value={`resource:${resource.id}`}>{resource.title}</option>)}
                    </optgroup>
                  </select>
                </label>
                <button type="submit" className="min-h-11" disabled={!curriculumContent}>{bt("주차에 추가", "Add to week")}</button>
              </form>
            </SiteDisclosure>
            <ol className="academy-week-list">
              {plan.weeks.map((item) => {
                const lessonsDone = item.lessonIds.filter((id) => getLessonState(learningStore.progress, id) === "completed").length;
                const weekAssignments = plan.assignments.filter((assignment) => assignment.week === item.week);
                const weekAssignmentsDone = weekAssignments.filter((assignment) => assignment.completed).length;
                return (
                  <li key={item.week}>
                    <details className="academy-week" open={openWeeks.has(item.week)} onToggle={(event) => setWeekOpen(item.week, event.currentTarget.open)}>
                      <summary className="min-h-11">
                        <span className="academy-week-index tabular-nums">{bt(`${item.week}주차`, `Week ${item.week}`)}</span>
                        <h3>{item.title}</h3>
                        <span className="academy-week-progress" role="status" aria-label={bt(`${item.week}주차 진행 현황`, `Week ${item.week} progress`)}>
                          {bt(
                            `연결 강좌 ${lessonsDone}/${item.lessonIds.length} 완료 · 과제 ${weekAssignmentsDone}/${weekAssignments.length} 완료`,
                            `Lessons ${lessonsDone}/${item.lessonIds.length} · Assignments ${weekAssignmentsDone}/${weekAssignments.length} done`,
                          )}
                        </span>
                      </summary>
                      <div className="academy-week-body">
                        <p>{item.summary}</p>
                        <div className="academy-week-links">
                          {item.lessonIds.map((id) => {
                            const lesson = lessonById.get(id);
                            return lesson ? (
                              <div className="academy-week-link-row" key={id}>
                                <Link className="inline-flex min-h-11 items-center" to={lessonUrl(id)}><span>{bt("자체 강좌", "Lesson")}</span>{lesson.title}</Link>
                                <button type="button" className="min-h-11" aria-label={bt(`${lesson.title} 제거`, `Remove ${lesson.title}`)} onClick={() => removeCurriculumContent(item.week, "lesson", id)}>{bt("제거", "Remove")}</button>
                              </div>
                            ) : null;
                          })}
                          {item.resourceIds.map((id) => {
                            const resource = resourceById.get(id);
                            if (!resource) return null;
                            return (
                              <div className="academy-week-link-row" key={id}>
                                {resource.external
                                  ? <a className="inline-flex min-h-11 items-center" href={resource.url} target="_blank" rel="noopener noreferrer"><span>{bt("외부 참고", "External")}</span>{resource.title} ↗</a>
                                  : <Link className="inline-flex min-h-11 items-center" to={resource.url}><span>{bt("학습 자료", "Resource")}</span>{resource.title}</Link>}
                                <button type="button" className="min-h-11" aria-label={bt(`${resource.title} 제거`, `Remove ${resource.title}`)} onClick={() => removeCurriculumContent(item.week, "resource", id)}>{bt("제거", "Remove")}</button>
                              </div>
                            );
                          })}
                          <a className="inline-flex min-h-11 items-center" href="/studio" target="_blank" rel="noopener noreferrer"><span>{bt("실습", "Practice")}</span>{bt("툰스튜디오에서 작업 ↗", "Work in ToonStudio ↗")}</a>
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ol>
          </section>
          </div>
        </SiteTabPanel>

        <SiteTabPanel idPrefix={CLASSROOM_TAB_PREFIX} id="assignments" active={activeTab === "assignments"} mounted={isMounted("assignments")} className="academy-tab-panel">
          <div className={activeTab === "assignments" ? "ink-cascade" : undefined}>
          <section className="academy-assignment-section" aria-labelledby="academy-assignment-title">
            <div className="learn-section-heading">
              <div><h2 id="academy-assignment-title">{bt("과제", "Assignments")}</h2></div>
              <p className="learn-small tabular-nums">{bt(`현재 기기에 자동 저장돼요 · 완료 ${assignmentsDone}/${plan.assignments.length}`, `Saved on this device · ${assignmentsDone}/${plan.assignments.length} done`)}</p>
            </div>
            {plan.assignments.length > 0 && (
              <div role="group" aria-label={bt("과제 완료 상태 필터", "Filter assignments by status")} className="mb-3 flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all" as const, label: bt("전체 과제", "All") },
                    { id: "todo" as const, label: bt("진행 대기", "To do") },
                    { id: "done" as const, label: bt("완료됨", "Done") },
                  ]
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={assignmentFilter === opt.id}
                    onClick={() => selectAssignmentFilter(opt.id)}
                    className={`min-h-11 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                      assignmentFilter === opt.id ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg-2 hover:text-fg"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            <div className="academy-assignment-layout">
              <SiteDisclosure
                className="academy-assignment-disclosure"
                title={bt("새 과제 추가", "New assignment")}
                summary={bt("이름·주차·마감일·연결 강좌를 정해 과제를 만들어요.", "Set a name, week, due date and linked lesson.")}
                defaultOpen={plan.assignments.length === 0}
                bodyClassName="academy-builder-body"
              >
                <form className="academy-assignment-form" onSubmit={addAssignment}>
                  <label htmlFor="academy-assignment-name">{bt("과제 이름", "Assignment name")}
                    <input id="academy-assignment-name" className="min-h-11" maxLength={160} required value={title} placeholder={bt("예: 3컷 콘티 완성", "e.g. 3-panel draft")} onChange={(event) => setTitle(event.currentTarget.value)} />
                  </label>
                  <div className="academy-assignment-row">
                    <label htmlFor="academy-assignment-week">{bt("주차", "Week")}
                      <select id="academy-assignment-week" className="min-h-11" value={week} onChange={(event) => setWeek(Number(event.currentTarget.value))}>
                        {plan.weeks.map((item) => <option key={item.week} value={item.week}>{bt(`${item.week}주차`, `Week ${item.week}`)} · {item.title}</option>)}
                      </select>
                    </label>
                    <label htmlFor="academy-assignment-due">{bt("마감일", "Due date")}
                      <input id="academy-assignment-due" className="min-h-11" type="date" value={dueDate} onChange={(event) => setDueDate(event.currentTarget.value)} />
                    </label>
                  </div>
                  <label htmlFor="academy-assignment-lesson">{bt("연결 강좌", "Linked lesson")}
                    <select id="academy-assignment-lesson" className="min-h-11" value={lessonId} onChange={(event) => setLessonId(event.currentTarget.value)}>
                      <option value="">{bt("연결하지 않음", "None")}</option>
                      {LESSONS.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
                    </select>
                  </label>
                  <label htmlFor="academy-assignment-notes">{bt("과제 안내", "Instructions")}
                    <textarea id="academy-assignment-notes" maxLength={1200} rows={4} value={notes} placeholder={bt("제출 조건, 확인할 포인트, 피드백 기준…", "What to submit, what to check, feedback criteria…")} onChange={(event) => setNotes(event.currentTarget.value)} />
                  </label>
                  <button type="submit" className="min-h-11" disabled={!title.trim()}>{bt("과제 추가", "Add assignment")}</button>
                </form>
              </SiteDisclosure>

              <div className="academy-assignment-list">
                {plan.assignments.length === 0 && <div className="learn-empty"><h3>{learnStatusText("learn.status.classroom.assignmentsEmpty", "아직 만든 과제가 없어요.")}</h3><p>{bt("주차와 연결 강좌를 정해 첫 실습 과제를 추가해 보세요.", "Pick a week and a linked lesson to add your first assignment.")}</p></div>}
                {plan.assignments.length > 0 && visibleAssignments.length === 0 && (
                  <div className="learn-empty">
                    <h3>{bt("선택한 상태의 과제가 없어요.", "No assignments match this filter.")}</h3>
                    <button type="button" className="min-h-11" onClick={() => selectAssignmentFilter("all")}>
                      {bt("전체 과제 보기", "Show all assignments")}
                    </button>
                  </div>
                )}
                {visibleAssignments.map((assignment) => {
                  const linkedLesson = assignment.lessonId ? lessonById.get(assignment.lessonId) : null;
                  return (
                    <article className="academy-assignment-card" data-completed={assignment.completed ? "true" : "false"} key={assignment.id}>
                      <div>
                        <span>{bt(`${assignment.week}주차`, `Week ${assignment.week}`)}{assignment.dueDate ? ` · ${bt(`${assignment.dueDate} 마감`, `Due ${assignment.dueDate}`)}` : ""}{assignment.completed ? ` · ${bt("완료", "Done")}` : ""}</span>
                        <span className="academy-assignment-top-actions">
                          <button
                            type="button"
                            className="min-h-11"
                            aria-pressed={assignment.completed}
                            onClick={() => toggleAssignmentDone(assignment.id)}
                          >
                            {assignment.completed ? bt("완료 취소", "Mark as not done") : bt("완료 표시", "Mark as done")}
                          </button>
                          <button type="button" className="min-h-11" aria-label={bt(`${assignment.title} 삭제`, `Delete ${assignment.title}`)} onClick={() => removeAssignment(assignment.id)}>{bt("삭제", "Delete")}</button>
                        </span>
                      </div>
                      <h3>{assignment.title}</h3>
                      {assignment.notes && <p>{assignment.notes}</p>}
                      <div className="academy-assignment-actions">
                        {linkedLesson && <Link className="inline-flex min-h-11 items-center" to={lessonUrl(linkedLesson.id)}>{bt("연결 강좌", "Linked lesson")} · {linkedLesson.title} →</Link>}
                        <a className="inline-flex min-h-11 items-center" href="/studio" target="_blank" rel="noopener noreferrer">{bt("실습 화면 열기 ↗", "Open Studio ↗")}</a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </section>
          </div>
        </SiteTabPanel>

        <SiteTabPanel idPrefix={CLASSROOM_TAB_PREFIX} id="roadmap" active={activeTab === "roadmap"} mounted={isMounted("roadmap")} className="academy-tab-panel">
          <div className={activeTab === "roadmap" ? "ink-cascade" : undefined}>
          <MotionReveal>
            <section className="academy-institution-roadmap" aria-labelledby="academy-institution-title">
              <div><h2 id="academy-institution-title">{bt("기관 연동", "School integration")}</h2></div>
              <details className="group mt-4 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  <span className="inline-flex items-center gap-2">
                    <span>{bt("4단계 기관 연동 로드맵 보기", "See the 4-step integration roadmap")}</span>
                    <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent tabular-nums">4</span>
                  </span>
                  <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="border-t border-line/70 py-3">
                  <MotionTimeline
                    items={[
                      { title: bt("학생·반 관리", "Students & classes"), description: bt("기관 반에서 학생·반·과제·성적을 서버로 관리해요. 아래 기관 반 관리에서 바로 시작할 수 있어요.", "Manage students, classes, assignments and grades on the server. Start in the school class section below."), meta: "01" },
                      { title: bt("원고 위 직접 피드백", "On-canvas feedback"), description: bt("제출본 위에 핀·화살표·직접 덧그리기·음성 피드백을 남기고 수정 이력을 비교해요.", "Leave pins, arrows, draw-overs and voice notes on submissions, and compare revisions."), meta: "02" },
                      { title: bt("채점 기준표 · 성적", "Rubrics & grades"), description: bt("콘티·작화·채색 등 평가 기준을 템플릿화하고 과제별 평가 기록을 남겨요.", "Turn storyboard, art and color criteria into templates and keep an evaluation record per assignment."), meta: "03" },
                      { title: bt("학교 학습 시스템 연동 (LTI 1.3)", "School LMS integration (LTI 1.3)"), description: bt("학교 학습관리시스템(LMS)에서 수업을 열고 향후 과제·성적을 주고받을 수 있는 연결 구조를 준비해요.", "Open classes from the school LMS, with groundwork for syncing assignments and grades later."), meta: "04" },
                    ]}
                  />
                </div>
              </details>
            </section>
          </MotionReveal>
          </div>
        </SiteTabPanel>
      </section>

      <details className="group my-5 rounded-2xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("기관 반 · 학생 관리 펼치기", "School classes & student roster")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/70 py-3">
          <Suspense fallback={null}>
            <LazyEducationInstitutionPanel localPlan={plan} onLoadServerPlan={(next) => persist(next)} />
          </Suspense>
        </div>
      </details>

      <details className="group my-5 rounded-2xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("원고 첨삭 · 5축 채점표 · 포트폴리오 펼치기", "Manuscript critique · 5-axis rubric · portfolio")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/70 py-3">
          <Suspense fallback={null}>
            <LazyClassroomCritiqueRubricPanel assignments={plan.assignments} classroomName={plan.name} />
          </Suspense>
        </div>
      </details>

      <details className="group my-5 rounded-2xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("학습 플랫폼 연계 구성 보기", "See learning platform connections")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/70 py-3">
          <Suspense fallback={null}>
            <LazyKaistoryLearningPlatformSection />
          </Suspense>
        </div>
      </details>

    </div>
  );
}
