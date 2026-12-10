import { GraduationCap } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { getAuthUserId } from "@/domains/auth/public/session/auth-session-store";
import {
  createEducationAssignment,
  fetchEducationAssignments,
  fetchEducationCanvasDeliveries,
  fetchEducationClassMembers,
  fetchEducationLessonPlan,
  fetchEducationSubmissions,
  gradeEducationSubmission,
  markEducationSubmissionPassed,
  postEducationLtiScore,
  saveEducationLessonPlan,
  sendEducationCanvasFeedback,
  submitEducationAssignment,
  type EducationAssignment,
  type EducationCanvasFeedbackDelivery,
  type EducationLessonPlan,
  type EducationSubmission,
} from "@/platform/education-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { FIVE_AXIS_RUBRIC_SPECS, type RubricAxisId } from "./classroom-critique-catalog";
import { EducationPortfolioExportSection } from "./EducationPortfolioExportSection";
import { EducationConversationSection } from "./EducationConversationSection";
import { FiveAxisRubricVisualizer } from "./LearnVisualDiagrams";
import { parseClassroomPlan, type ClassroomPlan } from "./learning-classroom";

function errorMessage(
  cause: unknown,
  fallback: string,
): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

/**
 * 반 과제·제출·채점·수업 계획 동기화 패널.
 *
 * 강사는 과제를 배포하고 5축 루브릭으로 채점한다. 학생은 과제를 제출하고
 * 피드백을 본다. 수업 계획은 반 공유 정본을 서버에 저장하고, 이 기기의
 * 로컬 계획을 서버 정본으로 덮어쓸 수 있다.
 * 권한은 서버가 최종적으로 가린다. 학생으로 확인되면 강사 전용 양식을
 * 숨기고, 반 구성원이 아니면(기관 소유자 등) 양식을 보여주고 서버
 * 응답으로 권한을 안내한다.
 */
export function EducationClassroomPanel({
  classId,
  className,
  rosterRevision,
  localPlan,
  onLoadServerPlan,
}: {
  readonly classId: string;
  readonly className: string;
  readonly rosterRevision?: number;
  readonly localPlan: ClassroomPlan;
  readonly onLoadServerPlan: (plan: ClassroomPlan) => void;
}) {
  const bt = useBilingual("EducationClassroomPanel");
  const [assignments, setAssignments] = useState<readonly EducationAssignment[]>([]);
  const [submissions, setSubmissions] = useState<readonly EducationSubmission[]>([]);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string | null>(null);
  const [serverPlan, setServerPlan] = useState<EducationLessonPlan | null>(null);
  const [myRole, setMyRole] = useState<"instructor" | "student" | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [assignmentTitle, setAssignmentTitle] = useState("");
  const [assignmentWeek, setAssignmentWeek] = useState(1);
  const [assignmentDueDate, setAssignmentDueDate] = useState("");
  const [assignmentNotes, setAssignmentNotes] = useState("");
  const [contentRef, setContentRef] = useState("");
  const [gradingSubmissionId, setGradingSubmissionId] = useState<string | null>(null);
  const [gradeScores, setGradeScores] = useState<Partial<Record<RubricAxisId, number>>>({});
  const [gradeFeedback, setGradeFeedback] = useState("");
  const [canvasFormSubmissionId, setCanvasFormSubmissionId] = useState<string | null>(null);
  const [canvasCourseId, setCanvasCourseId] = useState("");
  const [canvasAssignmentId, setCanvasAssignmentId] = useState("");
  const [canvasUserId, setCanvasUserId] = useState("");
  const [canvasDeliveries, setCanvasDeliveries] = useState<
    Record<string, readonly EducationCanvasFeedbackDelivery[]>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const isStudent = myRole === "student";
  const selectedAssignment = assignments.find(
    (assignment) => assignment.id === selectedAssignmentId,
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [assignmentList, plan, members] = await Promise.all([
        fetchEducationAssignments(classId),
        fetchEducationLessonPlan(classId),
        fetchEducationClassMembers(classId),
      ]);
      setAssignments(assignmentList.items);
      setServerPlan(plan.plan);
      const myId = getAuthUserId();
      const mine = members.items.find((member) => member.userId === myId);
      setMyRole(mine?.role ?? null);
      if (selectedAssignmentId) {
        const submissionList = await fetchEducationSubmissions(selectedAssignmentId);
        setSubmissions(submissionList.items);
      }
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("반 내용을 불러오지 못했어요.", "Could not load the class."),
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [bt, classId, selectedAssignmentId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function selectAssignment(assignmentId: string) {
    setSelectedAssignmentId(assignmentId);
    setSubmissions([]);
    setError(null);
    try {
      const list = await fetchEducationSubmissions(assignmentId);
      setSubmissions(list.items);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("제출 목록을 불러오지 못했어요.", "Could not load submissions."),
        ),
      );
    }
  }

  async function handleCreateAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const { assignment } = await createEducationAssignment(classId, {
        title: assignmentTitle,
        week: assignmentWeek,
        dueDate: assignmentDueDate || undefined,
        notes: assignmentNotes || undefined,
      });
      setAssignments((current) => [...current, assignment]);
      setAssignmentTitle("");
      setAssignmentDueDate("");
      setAssignmentNotes("");
      setMessage(bt("과제를 배포했어요.", "Assignment published."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("과제를 배포하지 못했어요.", "Could not publish the assignment."),
        ),
      );
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedAssignment) return;
    setError(null);
    setMessage(null);
    try {
      const { submission } = await submitEducationAssignment(
        selectedAssignment.id,
        { contentRef },
      );
      setSubmissions((current) =>
        current.some((row) => row.id === submission.id)
          ? current.map((row) => (row.id === submission.id ? submission : row))
          : [...current, submission],
      );
      setContentRef("");
      setMessage(
        submission.status === "revised"
          ? bt("수정 제출했어요.", "Revision submitted.")
          : bt("과제를 제출했어요.", "Assignment submitted."),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("과제를 제출하지 못했어요.", "Could not submit the assignment."),
        ),
      );
    }
  }

  async function handleGrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!gradingSubmissionId) return;
    const missing = FIVE_AXIS_RUBRIC_SPECS.filter(
      (axis) => gradeScores[axis.id] === undefined,
    );
    if (missing.length > 0) {
      setError(
        bt(
          "5축 점수를 모두 선택해 주세요.",
          "Please score all five axes.",
        ),
      );
      return;
    }
    setError(null);
    setMessage(null);
    setBusyId(gradingSubmissionId);
    try {
      const scores: Record<string, number> = {};
      for (const axis of FIVE_AXIS_RUBRIC_SPECS) {
        scores[axis.id] = gradeScores[axis.id] ?? 3;
      }
      const { submission } = await gradeEducationSubmission(
        gradingSubmissionId,
        { scores, feedback: gradeFeedback || undefined },
      );
      setSubmissions((current) =>
        current.map((row) => (row.id === submission.id ? submission : row)),
      );
      setGradingSubmissionId(null);
      setGradeScores({});
      setGradeFeedback("");
      setMessage(
        bt(
          `채점했어요. 합계 ${submission.grade?.totalScore ?? 0}점 · 등급 ${submission.grade?.grade ?? ""}`,
          `Graded. Total ${submission.grade?.totalScore ?? 0} · grade ${submission.grade?.grade ?? ""}`,
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("채점하지 못했어요.", "Could not grade the submission."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handlePass(submissionId: string) {
    setError(null);
    setMessage(null);
    setBusyId(submissionId);
    try {
      const { submission } = await markEducationSubmissionPassed(submissionId);
      setSubmissions((current) =>
        current.map((row) => (row.id === submission.id ? submission : row)),
      );
      setMessage(bt("통과 처리했어요.", "Marked as passed."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("통과 처리하지 못했어요.", "Could not mark as passed."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handlePostLtiScore(submissionId: string) {
    setError(null);
    setMessage(null);
    setBusyId(submissionId);
    try {
      const result = await postEducationLtiScore(submissionId);
      setMessage(
        bt(
          `LMS에 점수를 보냈어요. ${result.scoreGiven}점 / ${result.scoreMaximum}점`,
          `Sent the score to the LMS. ${result.scoreGiven} / ${result.scoreMaximum}`,
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("LMS에 점수를 보내지 못했어요.", "Could not send the score to the LMS."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function openCanvasForm(submissionId: string) {
    setCanvasFormSubmissionId(submissionId);
    setError(null);
    try {
      const { items } = await fetchEducationCanvasDeliveries(submissionId);
      setCanvasDeliveries((current) => ({ ...current, [submissionId]: items }));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("Canvas 전송 기록을 불러오지 못했어요.", "Could not load Canvas delivery history."),
        ),
      );
    }
  }

  async function handleCanvasSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canvasFormSubmissionId) return;
    setError(null);
    setMessage(null);
    setBusyId(canvasFormSubmissionId);
    try {
      const { delivery } = await sendEducationCanvasFeedback(
        canvasFormSubmissionId,
        {
          canvasCourseId,
          canvasAssignmentId,
          canvasUserId,
        },
      );
      setCanvasDeliveries((current) => ({
        ...current,
        [canvasFormSubmissionId]: [
          delivery,
          ...(current[canvasFormSubmissionId] ?? []),
        ],
      }));
      setCanvasFormSubmissionId(null);
      setCanvasCourseId("");
      setCanvasAssignmentId("");
      setCanvasUserId("");
      setMessage(bt("Canvas에 피드백을 보냈어요.", "Feedback sent to Canvas."));
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("Canvas에 보내지 못했어요.", "Could not send to Canvas."),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleSavePlan() {
    setError(null);
    setMessage(null);
    setBusyId("lesson-plan");
    try {
      const { plan } = await saveEducationLessonPlan(classId, localPlan);
      setServerPlan(plan);
      setMessage(
        bt(
          `수업 계획을 서버에 저장했어요. (개정 ${plan.revision})`,
          `Lesson plan saved to the server. (Revision ${plan.revision})`,
        ),
      );
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt(
            "수업 계획을 서버에 저장하지 못했어요.",
            "Could not save the lesson plan to the server.",
          ),
        ),
      );
    } finally {
      setBusyId(null);
    }
  }

  function handleLoadPlan() {
    if (!serverPlan) return;
    setError(null);
    setMessage(null);
    try {
      const parsed = parseClassroomPlan(JSON.stringify(serverPlan.document));
      onLoadServerPlan(parsed);
      setMessage(
        bt(
          "서버 수업 계획을 이 기기에 불러왔어요.",
          "Loaded the server lesson plan onto this device.",
        ),
      );
    } catch {
      setError(
        bt(
          "서버 수업 계획을 이 기기 형식으로 바꾸지 못했어요.",
          "Could not convert the server lesson plan.",
        ),
      );
    }
  }

  return (
    <section
      className="academy-education-classroom"
      aria-labelledby="academy-education-classroom-title"
    >
      <EducationConversationSection classId={classId} rosterRevision={rosterRevision} />
      <div className="mb-3 flex items-center gap-3 rounded-xl border border-line bg-panel p-2.5">
        <img
          src="/brand/illustrated-20260928/background-classroom-640.webp"
          alt={bt("웹툰 클래스룸 수업 배경 일러스트", "Webtoon classroom illustration")}
          loading="lazy" decoding="async"
          className="h-14 w-24 shrink-0 rounded-lg border border-line object-cover"
        />
        <div className="min-w-0 text-xs text-fg-2 [word-break:keep-all]">
          <strong className="inline-flex items-center gap-1.5 text-fg"><GraduationCap size={14} aria-hidden="true" />{bt("5축 루브릭 첨삭·과제 워크스페이스", "Five-axis rubric & assignment workspace")}</strong>
          <p className="mt-0.5">{bt("과제 배포, 제출 확인, 5축 채점과 수업 계획 동기화를 한 화면에서 이어가요.", "Manage assignments, submissions, 5-axis grading, and lesson sync together.")}</p>
        </div>
      </div>
      <div className="learn-section-heading">
        <div>
          <p className="learn-eyebrow">{bt("반 과제·채점", "Class assignments")}</p>
          <h3 id="academy-education-classroom-title">{className}</h3>
        </div>
        <button
          type="button"
          className={buttonClass({ variant: "outline", size: "sm" })}
          onClick={() => void refresh()}
          disabled={loading}
        >
          {bt("새로고침", "Refresh")}
        </button>
      </div>

      {loading && <p className="learn-small" role="status">{bt("불러오는 중…", "Loading…")}</p>}
      {error && <p className="learn-caution" role="alert">{error}</p>}
      {message && <p className="learn-small" role="status">{message}</p>}

      {!isStudent && (
        <form className="academy-assignment-form" onSubmit={handleCreateAssignment}>
          <h4>{bt("새 과제 배포", "Publish a new assignment")}</h4>
          <label htmlFor="academy-education-assignment-title">
            {bt("과제 이름", "Assignment title")}
            <input
              id="academy-education-assignment-title"
              maxLength={160}
              required
              value={assignmentTitle}
              placeholder={bt("예: 3컷 콘티 완성", "e.g. Finish a 3-panel storyboard")}
              onChange={(event) => setAssignmentTitle(event.currentTarget.value)}
            />
          </label>
          <div className="academy-assignment-row">
            <label htmlFor="academy-education-assignment-week">
              {bt("주차", "Week")}
              <input
                id="academy-education-assignment-week"
                type="number"
                min={1}
                max={24}
                required
                value={assignmentWeek}
                onChange={(event) => setAssignmentWeek(Number(event.currentTarget.value))}
              />
            </label>
            <label htmlFor="academy-education-assignment-due">
              {bt("마감일", "Due date")}
              <input
                id="academy-education-assignment-due"
                type="date"
                value={assignmentDueDate}
                onChange={(event) => setAssignmentDueDate(event.currentTarget.value)}
              />
            </label>
          </div>
          <label htmlFor="academy-education-assignment-notes">
            {bt("과제 안내", "Assignment notes")}
            <textarea
              id="academy-education-assignment-notes"
              maxLength={1200}
              rows={3}
              value={assignmentNotes}
              placeholder={bt("제출 조건, 확인할 포인트, 피드백 기준…", "Submission requirements, checkpoints, feedback criteria…")}
              onChange={(event) => setAssignmentNotes(event.currentTarget.value)}
            />
          </label>
          <button type="submit" className={buttonClass({ variant: "solid" })}>
            {bt("과제 배포", "Publish assignment")}
          </button>
        </form>
      )}

      <div className="academy-assignment-list">
        {assignments.length === 0 && !loading && (
          <div className="learn-empty">
            <h4>{bt("아직 배포된 과제가 없어요.", "No assignments published yet.")}</h4>
            <p>{bt("강사가 과제를 배포하면 학생에게 제출 행이 만들어져요.", "When an instructor publishes an assignment, each student gets a submission row.")}</p>
          </div>
        )}
        {assignments.map((assignment) => (
          <article className="academy-assignment-card" key={assignment.id}>
            <div>
              <span>
                {assignment.week}
                {bt("주차", "Week")}
                {assignment.dueDate ? ` · ${assignment.dueDate} ${bt("마감", "due")}` : ""}
              </span>
              <span className="academy-assignment-top-actions">
                <button
                  type="button"
                  aria-pressed={selectedAssignmentId === assignment.id}
                  onClick={() => void selectAssignment(assignment.id)}
                >
                  {bt("제출 보기", "View submissions")}
                </button>
              </span>
            </div>
            <h4>{assignment.title}</h4>
            {assignment.notes && <p>{assignment.notes}</p>}
          </article>
        ))}
      </div>

      {selectedAssignment && (
        <div className="academy-education-submissions">
          <h4>
            {selectedAssignment.title} · {bt("제출", "Submissions")}
          </h4>

          {myRole !== "instructor" && (
            <form className="academy-assignment-form" onSubmit={handleSubmit}>
              <label htmlFor="academy-education-content-ref">
                {bt("제출물 위치 (스튜디오 작품 링크·URL·설명)", "Submission location (Studio work link, URL, or notes)")}
                <input
                  id="academy-education-content-ref"
                  maxLength={1200}
                  required
                  value={contentRef}
                  placeholder="https://toonstudio.cloud/studio/…"
                  onChange={(event) => setContentRef(event.currentTarget.value)}
                />
              </label>
              <button type="submit" className={buttonClass({ variant: "solid" })}>
                {bt("과제 제출", "Submit assignment")}
              </button>
            </form>
          )}

          {submissions.length === 0 && (
            <p className="learn-small">{bt("아직 제출이 없어요.", "No submissions yet.")}</p>
          )}
          <ul className="academy-education-submission-list">
            {submissions.map((submission) => (
              <li key={submission.id} className="academy-assignment-card">
                <div>
                  <span>
                    {submission.studentId.slice(0, 8)} · {submission.statusLabel}
                    {submission.grade
                      ? ` · ${bt("합계", "Total")} ${submission.grade.totalScore}${bt("점", " pts")} · ${bt("등급", "Grade")} ${submission.grade.grade}`
                      : ""}
                  </span>
                  <span className="academy-assignment-top-actions">
                    {!isStudent && submission.status !== "assigned" && submission.status !== "passed" && (
                      <button
                        type="button"
                        onClick={() => {
                          setGradingSubmissionId(submission.id);
                          setGradeScores(submission.grade?.scores ?? {});
                          setGradeFeedback(submission.grade?.feedback ?? "");
                        }}
                      >
                        {submission.grade ? bt("다시 채점", "Re-grade") : bt("채점", "Grade")}
                      </button>
                    )}
                    {!isStudent && submission.grade && (submission.status === "critiqued" || submission.status === "revised") && (
                      <button
                        type="button"
                        disabled={busyId === submission.id}
                        onClick={() => void handlePass(submission.id)}
                      >
                        {bt("통과 처리", "Mark passed")}
                      </button>
                    )}
                    {!isStudent && submission.grade && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === submission.id}
                          onClick={() => void handlePostLtiScore(submission.id)}
                        >
                          {bt("LMS로 점수 보내기", "Send score to LMS")}
                        </button>
                        <button
                          type="button"
                          disabled={busyId === submission.id}
                          onClick={() => void openCanvasForm(submission.id)}
                        >
                          {bt("Canvas로 보내기", "Send to Canvas")}
                        </button>
                      </>
                    )}
                  </span>
                </div>
                {submission.contentRef && (
                  <p>
                    {submission.contentRef.startsWith("http") ? (
                      <a href={submission.contentRef} target="_blank" rel="noopener noreferrer">
                        {submission.contentRef} ↗
                      </a>
                    ) : (
                      submission.contentRef
                    )}
                  </p>
                )}
                {submission.grade?.feedback && (
                  <p>{bt("피드백: ", "Feedback: ")}{submission.grade.feedback}</p>
                )}
                {(canvasDeliveries[submission.id] ?? []).length > 0 && (
                  <p className="learn-small">
                    {(canvasDeliveries[submission.id] ?? []).some(
                      (delivery) => delivery.status === "sent",
                    )
                      ? bt("Canvas 전송됨", "Sent to Canvas")
                      : bt("Canvas 전송 실패", "Canvas delivery failed")}
                  </p>
                )}
                {canvasFormSubmissionId === submission.id && (
                  <form className="academy-assignment-form" onSubmit={handleCanvasSend}>
                    <h5>{bt("Canvas 피드백 전송", "Send feedback to Canvas")}</h5>
                    <p className="learn-small">
                      {bt(
                        "Canvas 과정·과제·사용자 식별자가 필요해요. LTI로 들어온 제출은 Canvas 식별자가 연결돼 있을 때만 보낼 수 있어요.",
                        "Canvas course, assignment, and user IDs are required. Submissions from an LTI launch can be sent only when Canvas IDs are linked.",
                      )}
                    </p>
                    <label htmlFor={`academy-canvas-course-${submission.id}`}>
                      {bt("Canvas 과정 ID", "Canvas course ID")}
                      <input
                        id={`academy-canvas-course-${submission.id}`}
                        inputMode="numeric"
                        maxLength={19}
                        required
                        value={canvasCourseId}
                        onChange={(event) => setCanvasCourseId(event.currentTarget.value)}
                      />
                    </label>
                    <label htmlFor={`academy-canvas-assignment-${submission.id}`}>
                      {bt("Canvas 과제 ID", "Canvas assignment ID")}
                      <input
                        id={`academy-canvas-assignment-${submission.id}`}
                        inputMode="numeric"
                        maxLength={19}
                        required
                        value={canvasAssignmentId}
                        onChange={(event) => setCanvasAssignmentId(event.currentTarget.value)}
                      />
                    </label>
                    <label htmlFor={`academy-canvas-user-${submission.id}`}>
                      {bt("Canvas 사용자 ID", "Canvas user ID")}
                      <input
                        id={`academy-canvas-user-${submission.id}`}
                        inputMode="numeric"
                        maxLength={19}
                        required
                        value={canvasUserId}
                        onChange={(event) => setCanvasUserId(event.currentTarget.value)}
                      />
                    </label>
                    <div className="academy-assignment-actions">
                      <button
                        type="submit"
                        className={buttonClass({ variant: "solid" })}
                        disabled={busyId === submission.id}
                      >
                        {bt("Canvas로 보내기", "Send to Canvas")}
                      </button>
                      <button
                        type="button"
                        className={buttonClass({ variant: "outline" })}
                        onClick={() => setCanvasFormSubmissionId(null)}
                      >
                        {bt("취소", "Cancel")}
                      </button>
                    </div>
                  </form>
                )}
                {gradingSubmissionId === submission.id && (
                  <form className="academy-assignment-form" onSubmit={handleGrade}>
                    <h5>{bt("5축 루브릭 채점", "Five-axis rubric grading")}</h5>
                    <FiveAxisRubricVisualizer scores={gradeScores} title={bt("5축 채점 균형", "Five-axis balance")} />
                    {FIVE_AXIS_RUBRIC_SPECS.map((axis) => (
                      <label key={axis.id} htmlFor={`academy-grade-${axis.id}-${submission.id}`}>
                        {axis.labelKo}
                        <select
                          id={`academy-grade-${axis.id}-${submission.id}`}
                          value={gradeScores[axis.id] ?? ""}
                          onChange={(event) => {
                            const value = Number(event.currentTarget.value);
                            setGradeScores((current) => ({
                              ...current,
                              [axis.id]: value,
                            }));
                          }}
                        >
                          <option value="">{bt("선택", "Select")}</option>
                          {[1, 2, 3, 4, 5].map((score) => (
                            <option key={score} value={score}>
                              {score}
                              {bt("점", " pts")}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <label htmlFor={`academy-grade-feedback-${submission.id}`}>
                      {bt("피드백", "Feedback")}
                      <textarea
                        id={`academy-grade-feedback-${submission.id}`}
                        maxLength={1200}
                        rows={3}
                        value={gradeFeedback}
                        onChange={(event) => setGradeFeedback(event.currentTarget.value)}
                      />
                    </label>
                    <div className="academy-assignment-actions">
                      <button
                        type="submit"
                        className={buttonClass({ variant: "solid" })}
                        disabled={busyId === submission.id}
                      >
                        {bt("채점 저장", "Save grade")}
                      </button>
                      <button
                        type="button"
                        className={buttonClass({ variant: "outline" })}
                        onClick={() => setGradingSubmissionId(null)}
                      >
                        {bt("취소", "Cancel")}
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="academy-education-plan-sync">
        <h4>{bt("수업 계획 서버 동기화", "Lesson plan server sync")}</h4>        <p className="learn-small">
          {serverPlan
            ? bt(
              `서버 계획: ${serverPlan.name} · 개정 ${serverPlan.revision} · ${serverPlan.updatedAt.slice(0, 10)}`,
              `Server plan: ${serverPlan.name} · revision ${serverPlan.revision} · ${serverPlan.updatedAt.slice(0, 10)}`,
            )
            : bt("이 반에는 아직 서버 수업 계획이 없어요.", "This class has no server lesson plan yet.")}
        </p>
        <p className="learn-small">
          {bt(
            "이 기기의 계획은 브라우저에만 저장돼요. 서버에 저장하면 반 구성원이 같은 계획을 볼 수 있어요.",
            "The plan on this device lives only in the browser. Save it to the server so class members see the same plan.",
          )}
        </p>
        <div className="academy-assignment-actions">
          {!isStudent && (
            <button
              type="button"
              className={buttonClass({ variant: "solid" })}
              disabled={busyId === "lesson-plan"}
              onClick={() => void handleSavePlan()}
            >
              {bt("이 기기의 계획을 서버에 저장", "Save this device's plan to the server")}
            </button>
          )}
          {serverPlan && (
            <button
              type="button"
              className={buttonClass({ variant: "outline" })}
              onClick={handleLoadPlan}
            >
              {bt("서버 계획을 이 기기에 불러오기", "Load the server plan onto this device")}
            </button>
          )}
        </div>
      </div>

      <EducationPortfolioExportSection
        classId={classId}
        isStudent={isStudent}
      />
    </section>
  );
}
