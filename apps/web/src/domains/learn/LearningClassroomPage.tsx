import { ArrowRight, ChevronDown, Download, Link2, ListPlus } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SiteRail } from "@/domains/legal/public/site-rail";
import { SiteTabPanel } from "@/domains/legal/public/site-section-tabs";
import { useSiteTabs } from "@/domains/legal/public/site-tabs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { copyText } from "@/shared/lib/copy-text";
import { MotionTimeline, MotionReveal } from "@/shared/motion-assets";
import { ClassroomProgressVisualHud } from "./ClassroomProgressVisualHud";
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

const LazyClassroomCritiqueRubricPanel = lazy(() =>
  import("./ClassroomCritiqueRubricPanel").then((m) => ({
    default: m.ClassroomCritiqueRubricPanel,
  })),
);

const LazyEducationInstitutionPanel = lazy(() =>
  import("./EducationInstitutionPanel").then((m) => ({
    default: m.EducationInstitutionPanel,
  })),
);

const LazyKaistoryLearningPlatformSection = lazy(() =>
  import("./ContiLearningPlatformSection").then((m) => ({
    default: m.KaistoryLearningPlatformSection,
  })),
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
  const [searchParams, setSearchParams] = useSearchParams();
  const [assignmentFilter, setAssignmentFilter] = useState<ClassroomAssignmentFilter>(() =>
    parseClassroomAssignmentFilterParam(searchParams.get("assignmentStatus")),
  );
  const [copiedClassroomUrl, setCopiedClassroomUrl] = useState(false);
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

  useEffect(() => { document.title = "클래스룸 · 툰스튜디오 아카데미"; }, []);

  const selectAssignmentFilter = (nextFilter: ClassroomAssignmentFilter) => {
    setAssignmentFilter(nextFilter);
    setCopiedClassroomUrl(false);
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

  const handleCopyClassroomUrl = async () => {
    const query = searchParams.toString();
    const ok = await copyText(`${window.location.origin}/learn/classroom${query ? `?${query}` : ""}`);
    setCopiedClassroomUrl(ok);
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
      setWarning(`수업 계획은 최대 ${MAX_WEEKS}주까지 구성할 수 있어요.`);
      return;
    }
    const nextWeek = plan.weeks.length + 1;
    persist({
      ...plan,
      weeks: [...plan.weeks, {
        week: nextWeek,
        title: `새 학습 주차 ${nextWeek}`,
        summary: "학습 목표와 실습 내용을 입력하세요.",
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
      setWarning("수업 계획 파일이 너무 커요. 250KB 이하 JSON 파일을 사용하세요.");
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
    { id: "curriculum", label: "수업 설계", count: `${plan.weeks.length}주` },
    { id: "assignments", label: "과제", count: plan.assignments.length ? `${assignmentsDone}/${plan.assignments.length}` : undefined },
    { id: "roadmap", label: "기관 확장" },
  ];

  return (
    <div className="learn-page academy-classroom-page" lang="ko">
      <header className="academy-page-hero academy-classroom-hero [word-break:keep-all]">
        <div>
          <span className="learn-eyebrow">교육기관용 클래스룸</span>
          <h1>강의를 모으는 데서 끝내지 않고,<br />수업과 과제로 연결해요</h1>
          <div className="academy-hero-actions">
            <Link className="learn-primary ink-arrow min-h-11" to="/learn/resources">강좌·자료 찾기 <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="learn-secondary ink-arrow min-h-11" to="/research">리서치 데스크 <ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </div>
      </header>

      <div className="my-5">
        <AtelierPageVisualHero
          testId="learning-classroom-visual-hero"
          imageSrc="/brand/atelier-page-heroes/hero-learn-classroom.webp"
          imageAlt="주차별 웹툰 수업 커리큘럼과 과제를 정리하는 클래스룸 일러스트"
          eyebrow="교육기관용 클래스룸"
          title="수업 설계부터 과제 실습까지"
          subtitle="강좌·자료를 주차별로 묶고 바로 실습으로 이어가요."
          chips={[
            { label: "과정 길이", value: `${plan.weeks.length}주` },
            { label: "과제 완료", value: `${assignmentsDone}/${plan.assignments.length}` },
            { label: "선택 템플릿", value: template.title },
          ]}
          disclosureLabel="클래스룸 운영 안내"
          disclosureCount={2}
        >
          <p className="m-0">강좌와 외부 공식 자료를 주차별로 엮고, 학생이 툰스튜디오에서 바로 실습하게 만드는 교육기관용 파일럿이에요.</p>
          <p className="m-0">기기 자동 저장 · 기관 반 서버 공유 지원(외부 LMS 연동 준비 중).</p>
        </AtelierPageVisualHero>
      </div>

      <ClassroomProgressVisualHud
        weeks={plan.weeks}
        assignments={plan.assignments}
        templateTitle={template.title}
      />

      {warning && <p className="learn-caution" role="status">{warning}</p>}

      <section className="academy-classroom-tabs" aria-label="클래스룸 작업 영역">
        <LearnUnderlineTabs tabs={tabs} value={activeTab} onChange={selectTab} label="클래스룸 작업 영역" idPrefix={CLASSROOM_TAB_PREFIX} />

        <SiteTabPanel idPrefix={CLASSROOM_TAB_PREFIX} id="curriculum" active={activeTab === "curriculum"} mounted={isMounted("curriculum")} className="academy-tab-panel">
          <div className={activeTab === "curriculum" ? "ink-cascade" : undefined}>
          <section className="academy-template-picker" aria-labelledby="academy-template-title">
            <div className="learn-section-heading">
              <div><span className="learn-eyebrow">수업 템플릿</span><h2 id="academy-template-title">수업 목적에 맞는 시작점을 고르세요</h2></div>
              <div className="academy-plan-file-actions flex flex-wrap items-center gap-2">
                <button type="button" className="min-h-11" onClick={() => void handleCopyClassroomUrl()}>
                  <Link2 size={14} aria-hidden="true" /> {copiedClassroomUrl ? "클래스룸 주소 복사됨" : "클래스룸 주소 복사"}
                </button>
                <button type="button" className="min-h-11" onClick={handleExportClassroomCsv}>
                  <Download size={14} aria-hidden="true" /> 커리큘럼·과제 CSV
                </button>
                <button type="button" className="min-h-11" onClick={() => importInputRef.current?.click()}>JSON 가져오기</button>
                <button type="button" className="min-h-11" onClick={exportPlan}>JSON 내보내기</button>
                <input
                  ref={importInputRef}
                  className="academy-hidden-file-input"
                  type="file"
                  accept="application/json,.json"
                  aria-label="수업 계획 JSON 가져오기"
                  onChange={(event) => void importPlan(event)}
                />
              </div>
            </div>
            <SiteRail label="수업 템플릿" className="academy-template-rail" columns="sm:grid-cols-3" itemClassName="w-[min(78vw,17rem)]">
              {CLASSROOM_TEMPLATES.map((item) => (
                <button key={item.id} type="button" className="academy-template-card ink-frame min-h-11" aria-pressed={item.id === plan.templateId} onClick={() => applyTemplate(item.id)}>
                  <span className="tabular-nums">{item.weeks.length}주 과정</span>
                  <strong>{item.title}</strong>
                </button>
              ))}
            </SiteRail>
            <details className="group mt-3 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <span className="inline-flex items-center gap-2">
                  <span>템플릿별 과정 설명 보기</span>
                  <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
                    {CLASSROOM_TEMPLATES.length}
                  </span>
                </span>
                <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <ul className="m-0 grid list-none gap-2 border-t border-line/70 py-3 p-0 text-xs leading-relaxed text-fg-2 sm:grid-cols-3">
                {CLASSROOM_TEMPLATES.map((item) => (
                  <li key={item.id} className="grid gap-0.5">
                    <strong className="font-semibold text-fg tabular-nums">{item.title} · {item.weeks.length}주</strong>
                    <p className="m-0 text-fg-2">{item.description}</p>
                  </li>
                ))}
              </ul>
            </details>
            <label className="academy-class-name" htmlFor="academy-class-name">수업 이름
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
              <div><span className="learn-eyebrow">주차별 커리큘럼</span><h2 id="academy-week-title">강의 → 참고자료 → 실습의 한 흐름</h2></div>
              <div className="academy-week-heading-actions">
                <button type="button" className="min-h-11" onClick={addWeek} disabled={plan.weeks.length >= MAX_WEEKS}>주차 추가</button>
                <button type="button" className="min-h-11" onClick={() => setOpenWeeks(allWeeksOpen ? new Set() : new Set(plan.weeks.map((item) => item.week)))}>
                  {allWeeksOpen ? "모두 접기" : "모두 펼치기"}
                </button>
                <Link className="ink-arrow inline-flex min-h-11 items-center" to="/learn/resources">강좌·자료 더 찾기 <ArrowRight size={14} aria-hidden="true" /></Link>
              </div>
            </div>
            <SiteDisclosure
              className="academy-builder-disclosure"
              icon={ListPlus}
              title="수업 자료 배치"
              summary="자체 강좌와 검증된 외부 자료를 원하는 주차에 추가하세요."
              open={builderOpen}
              onToggle={setBuilderOpen}
              bodyClassName="academy-builder-body"
            >
              <form className="academy-curriculum-builder" onSubmit={addCurriculumContent}>
                <label htmlFor="academy-curriculum-week">주차
                  <select id="academy-curriculum-week" className="min-h-11" value={curriculumWeek} onChange={(event) => setCurriculumWeek(Number(event.currentTarget.value))}>
                    {plan.weeks.map((item) => <option key={item.week} value={item.week}>{item.week}주차 · {item.title}</option>)}
                  </select>
                </label>
                <label htmlFor="academy-curriculum-content">강좌·자료
                  <select id="academy-curriculum-content" className="min-h-11" required value={curriculumContent} onChange={(event) => setCurriculumContent(event.currentTarget.value)}>
                    <option value="">추가할 항목 선택</option>
                    <optgroup label="ToonStudio 자체 강좌">
                      {LESSONS.map((lesson) => <option key={lesson.id} value={`lesson:${lesson.id}`}>{lesson.title}</option>)}
                    </optgroup>
                    <optgroup label="큐레이션 학습 자료">
                      {CURATED_LEARNING_RESOURCES.map((resource) => <option key={resource.id} value={`resource:${resource.id}`}>{resource.title}</option>)}
                    </optgroup>
                  </select>
                </label>
                <button type="submit" className="min-h-11" disabled={!curriculumContent}>주차에 추가</button>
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
                        <span className="academy-week-index">W{String(item.week).padStart(2, "0")}</span>
                        <h3>{item.title}</h3>
                        <span className="academy-week-progress" role="status" aria-label={`${item.week}주차 진행 현황`}>
                          연결 강좌 {lessonsDone}/{item.lessonIds.length} 완료 · 과제 {weekAssignmentsDone}/{weekAssignments.length} 완료
                        </span>
                      </summary>
                      <div className="academy-week-body">
                        <p>{item.summary}</p>
                        <div className="academy-week-links">
                          {item.lessonIds.map((id) => {
                            const lesson = lessonById.get(id);
                            return lesson ? (
                              <div className="academy-week-link-row" key={id}>
                                <Link className="inline-flex min-h-11 items-center" to={lessonUrl(id)}><span>자체 강좌</span>{lesson.title}</Link>
                                <button type="button" className="min-h-11" onClick={() => removeCurriculumContent(item.week, "lesson", id)}>제거</button>
                              </div>
                            ) : null;
                          })}
                          {item.resourceIds.map((id) => {
                            const resource = resourceById.get(id);
                            if (!resource) return null;
                            return (
                              <div className="academy-week-link-row" key={id}>
                                {resource.external
                                  ? <a className="inline-flex min-h-11 items-center" href={resource.url} target="_blank" rel="noopener noreferrer"><span>외부 참고</span>{resource.title} ↗</a>
                                  : <Link className="inline-flex min-h-11 items-center" to={resource.url}><span>학습 자료</span>{resource.title}</Link>}
                                <button type="button" className="min-h-11" onClick={() => removeCurriculumContent(item.week, "resource", id)}>제거</button>
                              </div>
                            );
                          })}
                          <a className="inline-flex min-h-11 items-center" href="/studio" target="_blank" rel="noopener noreferrer"><span>실습</span>툰스튜디오에서 작업 ↗</a>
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
              <div><span className="learn-eyebrow">실습 과제</span><h2 id="academy-assignment-title">배운 내용을 바로 과제로 바꾸세요</h2></div>
              <p className="learn-small tabular-nums">현재 기기에 자동 저장돼요 · 완료 {assignmentsDone}/{plan.assignments.length}</p>
            </div>
            {plan.assignments.length > 0 && (
              <div role="group" aria-label="과제 완료 상태 필터" className="mb-3 flex flex-wrap gap-1.5">
                {(
                  [
                    { id: "all" as const, label: "전체 과제" },
                    { id: "todo" as const, label: "진행 대기" },
                    { id: "done" as const, label: "완료됨" },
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
                title="새 과제 추가"
                summary="이름·주차·마감일·연결 강좌를 정해 과제를 만들어요."
                defaultOpen={plan.assignments.length === 0}
                bodyClassName="academy-builder-body"
              >
                <form className="academy-assignment-form" onSubmit={addAssignment}>
                  <label htmlFor="academy-assignment-name">과제 이름
                    <input id="academy-assignment-name" className="min-h-11" maxLength={160} required value={title} placeholder="예: 3컷 콘티 완성" onChange={(event) => setTitle(event.currentTarget.value)} />
                  </label>
                  <div className="academy-assignment-row">
                    <label htmlFor="academy-assignment-week">주차
                      <select id="academy-assignment-week" className="min-h-11" value={week} onChange={(event) => setWeek(Number(event.currentTarget.value))}>
                        {plan.weeks.map((item) => <option key={item.week} value={item.week}>{item.week}주차 · {item.title}</option>)}
                      </select>
                    </label>
                    <label htmlFor="academy-assignment-due">마감일
                      <input id="academy-assignment-due" className="min-h-11" type="date" value={dueDate} onChange={(event) => setDueDate(event.currentTarget.value)} />
                    </label>
                  </div>
                  <label htmlFor="academy-assignment-lesson">연결 강좌
                    <select id="academy-assignment-lesson" className="min-h-11" value={lessonId} onChange={(event) => setLessonId(event.currentTarget.value)}>
                      <option value="">연결하지 않음</option>
                      {LESSONS.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
                    </select>
                  </label>
                  <label htmlFor="academy-assignment-notes">과제 안내
                    <textarea id="academy-assignment-notes" maxLength={1200} rows={4} value={notes} placeholder="제출 조건, 확인할 포인트, 피드백 기준…" onChange={(event) => setNotes(event.currentTarget.value)} />
                  </label>
                  <button type="submit" className="min-h-11">과제 추가</button>
                </form>
              </SiteDisclosure>

              <div className="academy-assignment-list">
                {plan.assignments.length === 0 && <div className="learn-empty"><h3>{learnStatusText("learn.status.classroom.assignmentsEmpty", "아직 만든 과제가 없어요.")}</h3><p>주차와 연결 강좌를 정해 첫 실습 과제를 추가해 보세요.</p></div>}
                {visibleAssignments.map((assignment) => {
                  const linkedLesson = assignment.lessonId ? lessonById.get(assignment.lessonId) : null;
                  return (
                    <article className="academy-assignment-card" data-completed={assignment.completed ? "true" : "false"} key={assignment.id}>
                      <div>
                        <span>{assignment.week}주차{assignment.dueDate ? ` · ${assignment.dueDate} 마감` : ""}{assignment.completed ? " · 완료" : ""}</span>
                        <span className="academy-assignment-top-actions">
                          <button
                            type="button"
                            className="min-h-11"
                            aria-pressed={assignment.completed}
                            onClick={() => toggleAssignmentDone(assignment.id)}
                          >
                            {assignment.completed ? "완료 취소" : "완료 표시"}
                          </button>
                          <button type="button" className="min-h-11" onClick={() => removeAssignment(assignment.id)}>삭제</button>
                        </span>
                      </div>
                      <h3>{assignment.title}</h3>
                      {assignment.notes && <p>{assignment.notes}</p>}
                      <div className="academy-assignment-actions">
                        {linkedLesson && <Link className="inline-flex min-h-11 items-center" to={lessonUrl(linkedLesson.id)}>연결 강좌 · {linkedLesson.title} →</Link>}
                        <a className="inline-flex min-h-11 items-center" href="/studio" target="_blank" rel="noopener noreferrer">실습 화면 열기 ↗</a>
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
              <div><span className="learn-eyebrow">기관 연동 로드맵</span><h2 id="academy-institution-title">교육기관으로 넓혀 갈 다음 연결점</h2></div>
              <details className="group mt-4 rounded-xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  <span className="inline-flex items-center gap-2">
                    <span>4단계 기관 연동 로드맵 보기</span>
                    <span className="rounded-md border border-line bg-card px-1.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">4</span>
                  </span>
                  <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <div className="border-t border-line/70 py-3">
                  <MotionTimeline
                    items={[
                      { title: "학생·반 관리", description: "기관 반에서 학생·반·과제·성적을 서버로 관리해요. 아래 기관 반 관리에서 바로 시작할 수 있어요.", meta: "01" },
                      { title: "Canvas 피드백", description: "제출본 위에 핀·화살표·드로오버·음성 피드백을 남기고 수정 이력을 비교해요.", meta: "02" },
                      { title: "Rubric · 성적", description: "콘티·작화·채색 등 평가 기준을 템플릿화하고 과제별 평가 기록을 남겨요.", meta: "03" },
                      { title: "LTI 1.3", description: "학교 LMS에서 수업을 열고 향후 과제·성적을 상호 연동할 수 있는 경계를 준비해요.", meta: "04" },
                    ]}
                  />
                </div>
              </details>
            </section>
          </MotionReveal>
          </div>
        </SiteTabPanel>
      </section>

      <Suspense fallback={null}>
        <LazyEducationInstitutionPanel localPlan={plan} onLoadServerPlan={(next) => persist(next)} />
      </Suspense>

      <Suspense fallback={null}>
        <LazyClassroomCritiqueRubricPanel assignments={plan.assignments} classroomName={plan.name} />
      </Suspense>

      <details className="group my-5 rounded-2xl border border-line bg-panel/70 px-3 py-1 [word-break:keep-all]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>학습 플랫폼 연계 구성 보기</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/70 py-3">
          <Suspense fallback={null}>
            <LazyKaistoryLearningPlatformSection />
          </Suspense>
        </div>
      </details>

      <section className="learn-banner [word-break:keep-all]">
        <div>
          <span className="learn-eyebrow">강좌·자료 연결</span>
          <h2>수업에 넣을 자료가 더 필요하신가요</h2>
          <details className="group mt-1">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden">
              <span>자료 라이브러리·리서치 연계 안내</span>
              <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
            </summary>
            <p className="m-0 text-sm text-fg-2">자체 실습 강좌와 공식 외부 교육 자료를 직군·제작 단계별로 찾아보세요. 장면 근거가 필요하면 리서치 데스크가 이어져요.</p>
          </details>
        </div>
        <Link className="learn-secondary ink-arrow inline-flex min-h-11 items-center" to="/learn/resources">강좌·자료 라이브러리 <ArrowRight size={15} aria-hidden="true" /></Link>
      </section>
    </div>
  );
}
