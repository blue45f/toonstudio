import { Download } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";

import {
  createEducationAssignment,
  createEducationLtiDeepLinkingResponse,
  fetchEducationAssignments,
  fetchEducationLtiDeepLinkingLaunch,
  type EducationAssignment,
  type EducationLtiDeepLinkingLaunch,
} from "@/platform/education-client";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildLtiAssignmentsCsv,
  downloadLtiAssignmentsCsv,
  parseLtiAssignmentQueryParam,
} from "./lti-deep-linking-csv";

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

type AssignmentList = {
  classId: string;
  items: readonly EducationAssignment[];
  selectedId: string;
};
const EMPTY_ASSIGNMENTS: readonly EducationAssignment[] = [];

export function LtiDeepLinkingPage() {
  const bt = useBilingual("LtiDeepLinkingPage");
  const [params, setParams] = useSearchParams();
  const launchId = params.get("launch") ?? "";
  const [assignmentQuery, setAssignmentQuery] = useState<string>(() =>
    parseLtiAssignmentQueryParam(params.get("q")),
  );
  const [launch, setLaunch] = useState<EducationLtiDeepLinkingLaunch | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [assignmentList, setAssignmentList] = useState<AssignmentList | null>(null);
  const [failedClassId, setFailedClassId] = useState<string | null>(null);
  const [newAssignmentTitle, setNewAssignmentTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [response, setResponse] = useState<{ returnUrl: string; jwt: string } | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const updateAssignmentQuery = (nextQuery: string) => {
    const trimmed = nextQuery.slice(0, 100);
    setAssignmentQuery(trimmed);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (!trimmed.trim()) next.delete("q");
        else next.set("q", trimmed);
        return next;
      },
      { replace: true },
    );
  };

  useEffect(() => {
    if (!launchId) {
      setError(bt("딥 링킹 정보가 없어요. LMS에서 다시 열어 주세요.", "Deep linking info is missing. Please reopen it from the LMS."));
      return;
    }
    setLoading(true);
    setError(null);
    fetchEducationLtiDeepLinkingLaunch(launchId)
      .then((result) => {
        setLaunch(result);
        if (result.classes.length > 0) setSelectedClassId(result.classes[0].id);
      })
      .catch((cause: unknown) => {
        setError(
          errorMessage(
            cause,
            bt("딥 링킹 정보를 불러오지 못했어요.", "Could not load deep linking info."),
          ),
        );
      })
      .finally(() => setLoading(false));
  }, [bt, launchId]);

  useEffect(() => {
    if (!selectedClassId) return;
    let active = true;
    fetchEducationAssignments(selectedClassId)
      .then(({ items }) => {
        if (!active) return;
        setAssignmentList({
          classId: selectedClassId,
          items,
          selectedId: items[0]?.id ?? "",
        });
      })
      .catch(() => {
        if (active) setFailedClassId(selectedClassId);
      });
    return () => { active = false; };
  }, [selectedClassId]);

  useEffect(() => {
    if (response && formRef.current) {
      formRef.current.submit();
    }
  }, [response]);

  const selectedClass = launch?.classes.find((row) => row.id === selectedClassId);
  const currentList = assignmentList?.classId === selectedClassId ? assignmentList : null;
  const assignments = currentList?.items ?? EMPTY_ASSIGNMENTS;
  const assignmentsReady = !!selectedClass && !!currentList;
  const assignmentLoadFailed = failedClassId === selectedClassId;

  const visibleAssignments = useMemo(() => {
    const q = assignmentQuery.trim().toLowerCase();
    if (!q) return assignments;
    return assignments.filter((item) => item.title.toLowerCase().includes(q));
  }, [assignmentQuery, assignments]);

  const selectedAssignment = visibleAssignments.find((item) => item.id === currentList?.selectedId);

  function selectAssignment(id: string) {
    setAssignmentList((current) => current?.classId === selectedClassId
      ? { ...current, selectedId: id }
      : current);
  }

  const handleExportAssignmentsCsv = () => {
    if (!launch || !selectedClass || !assignmentsReady) return;
    const csv = buildLtiAssignmentsCsv(launch.launch.platformName, selectedClass.name, visibleAssignments);
    downloadLtiAssignmentsCsv("toonstudio-lti-assignments.csv", csv);
  };

  async function handleCreateAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assignmentsReady || !newAssignmentTitle.trim()) return;
    setError(null);
    try {
      const { assignment } = await createEducationAssignment(selectedClassId, {
        title: newAssignmentTitle.trim(),
        week: 1,
        notes: "LMS 딥 링킹으로 연결된 과제",
      });
      setAssignmentList((current) => current?.classId === selectedClassId
        ? { ...current, items: [...current.items, assignment], selectedId: assignment.id }
        : current);
      setNewAssignmentTitle("");
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("과제를 만들지 못했어요.", "Could not create the assignment."),
        ),
      );
    }
  }

  async function handleConfirm() {
    if (!launch || !assignmentsReady || !selectedAssignment || submitting) return;
    const assignment = selectedAssignment;
    setError(null);
    setSubmitting(true);
    try {
      const result = await createEducationLtiDeepLinkingResponse(launch.launch.id, [
        {
          type: "ltiResourceLink",
          title: assignment.title,
          url: `${launch.launch.loginUrl}?assignment=${encodeURIComponent(assignment.id)}`,
        },
      ]);
      setResponse(result);
    } catch (cause) {
      setError(
        errorMessage(
          cause,
          bt("LMS로 돌아가지 못했어요.", "Could not return to the LMS."),
        ),
      );
      setSubmitting(false);
    }
  }

  return (
    <section className="learn-section" aria-labelledby="lti-deep-linking-title">
      <header className="learn-hero">
        <p className="learn-eyebrow">{bt("LMS 연동", "LMS integration")}</p>
        <h1 id="lti-deep-linking-title">{bt("LMS에 연결할 과제 고르기", "Choose an assignment to link in the LMS")}</h1>
        <p className="learn-intro">
          {bt("선택한 과제를 LMS 강좌의 바로가기 링크로 연결해요.", "Links the selected assignment directly into your LMS course.")}
        </p>
      </header>

      {loading && <p className="learn-small">{bt("불러오는 중…", "Loading…")}</p>}
      {error && (
        <p className="learn-caution" role="alert">
          {error}
        </p>
      )}
      {response && (
        <form ref={formRef} method="POST" action={response.returnUrl}>
          <input type="hidden" name="JWT" value={response.jwt} />
          <p className="learn-small" role="status">
            {bt("LMS로 돌아가는 중…", "Returning to the LMS…")}
          </p>
          <button type="submit" className={buttonClass({ variant: "solid", className: "min-h-11" })}>
            {bt("LMS로 돌아가기", "Return to the LMS")}
          </button>
        </form>
      )}

      {launch && !response && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="learn-small">
              {bt("플랫폼: ", "Platform: ")}
              <strong>{launch.launch.platformName}</strong>
            </p>
            <button
              type="button"
              disabled={!assignmentsReady}
              onClick={handleExportAssignmentsCsv}
              className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5" })}
            >
              <Download className="size-4" aria-hidden="true" />
              {bt("반·과제 목록 CSV", "Export assignments CSV")}
            </button>
          </div>
          <SurfaceTelemetryAudioHud
            testId="lti-deep-linking-telemetry-hud"
            audioButtonTestId="lti-deep-linking-audio-btn"
            locale={bt("ko", "en") === "en" ? "en" : "ko"}
            className="my-3"
            title={bt("LMS 딥링킹 반·과제 현황", "LMS class & assignment status")}
            summaryBadge={bt(`${launch.classes.length}개 반`, `${launch.classes.length} classes`)}
            segments={[
              { id: "classes", label: bt("개설 반", "Classes"), value: launch.classes.length, tone: "accent" },
              { id: "assignments", label: bt("표시 과제", "Assignments"), value: visibleAssignments.length, tone: "good" },
              { id: "selected", label: bt("연결 선택", "Selected"), value: selectedAssignment ? 1 : 0, tone: "cool" },
            ]}
          />
          <label htmlFor="lti-deep-linking-class">
            {bt("반", "Class")}
            <select
              id="lti-deep-linking-class"
              className="min-h-11"
              value={selectedClassId}
              onChange={(event) => {
                setAssignmentList(null);
                setFailedClassId(null);
                setSelectedClassId(event.currentTarget.value);
              }}
            >
              {launch.classes.map((classRow) => (
                <option key={classRow.id} value={classRow.id}>
                  {classRow.name}
                </option>
              ))}
            </select>
          </label>
          {launch.classes.length === 0 && (
            <p className="learn-small">
              {bt("연결할 반이 없어요. 먼저 기관에서 반을 개설하세요.", "No class to link yet. Open a class in the institution first.")}
            </p>
          )}
          {selectedClassId && (
            <>
              <label htmlFor="lti-deep-linking-filter">
                {bt("과제 검색", "Filter assignments")}
                <input
                  id="lti-deep-linking-filter"
                  type="search"
                  className="min-h-11"
                  maxLength={100}
                  value={assignmentQuery}
                  placeholder={bt("과제 제목으로 좁히기", "Filter by assignment title")}
                  onChange={(event) => updateAssignmentQuery(event.currentTarget.value)}
                />
              </label>
              <label htmlFor="lti-deep-linking-assignment">
                {bt("과제", "Assignment")}
                <select
                  id="lti-deep-linking-assignment"
                  className="min-h-11"
                  value={selectedAssignment?.id ?? ""}
                  disabled={!assignmentsReady}
                  onChange={(event) => selectAssignment(event.currentTarget.value)}
                >
                  <option value="" disabled>{bt("과제 선택", "Choose an assignment")}</option>
                  {visibleAssignments.map((assignment) => (
                    <option key={assignment.id} value={assignment.id}>
                      {assignment.title}
                    </option>
                  ))}
                </select>
              </label>
              {assignmentLoadFailed && (
                <p className="learn-caution" role="alert">
                  {bt("반의 과제를 불러오지 못했어요.", "Could not load assignments for this class.")}
                </p>
              )}
              {assignmentsReady && assignments.length === 0 && (
                <p className="learn-small">{bt("아직 과제가 없어요. 아래에서 새로 만드세요.", "No assignments yet. Create one below.")}</p>
              )}
              <form className="academy-assignment-form" onSubmit={handleCreateAssignment}>
                <h4>{bt("새 과제 만들기", "Create a new assignment")}</h4>
                <label htmlFor="lti-deep-linking-new-assignment">
                  {bt("과제 제목", "Assignment title")}
                  <input
                    id="lti-deep-linking-new-assignment"
                    className="min-h-11"
                    maxLength={200}
                    required
                    value={newAssignmentTitle}
                    onChange={(event) => setNewAssignmentTitle(event.currentTarget.value)}
                  />
                </label>
                <button type="submit" disabled={!assignmentsReady} className={buttonClass({ variant: "outline", className: "min-h-11" })}>
                  {bt("과제 만들기", "Create assignment")}
                </button>
              </form>
              <button
                type="button"
                className={buttonClass({ variant: "solid", className: "min-h-11" })}
                disabled={!assignmentsReady || !selectedAssignment || submitting}
                onClick={() => void handleConfirm()}
              >
                {submitting
                  ? bt("LMS로 돌아가는 중…", "Returning to the LMS…")
                  : bt("이 과제를 LMS에 연결", "Link this assignment in the LMS")}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
