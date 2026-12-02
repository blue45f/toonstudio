// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationClassroomPanel } from "./EducationClassroomPanel";
import type { ClassroomPlan } from "./learning-classroom";

const {
  fetchEducationAssignments,
  fetchEducationLessonPlan,
  fetchEducationClassMembers,
  fetchEducationSubmissions,
  createEducationAssignment,
  submitEducationAssignment,
  gradeEducationSubmission,
  markEducationSubmissionPassed,
  fetchEducationCanvasDeliveries,
  sendEducationCanvasFeedback,
  saveEducationLessonPlan,
  postEducationLtiScore,
  fetchEducationPortfolioExports,
  requestEducationPortfolioExport,
  downloadEducationPortfolioExport,
  saveEducationPortfolioFile,
  getAuthUserId,
  koOnly,
} = vi.hoisted(() => ({
  fetchEducationAssignments: vi.fn(),
  fetchEducationLessonPlan: vi.fn(),
  fetchEducationClassMembers: vi.fn(),
  fetchEducationSubmissions: vi.fn(),
  createEducationAssignment: vi.fn(),
  submitEducationAssignment: vi.fn(),
  gradeEducationSubmission: vi.fn(),
  markEducationSubmissionPassed: vi.fn(),
  fetchEducationCanvasDeliveries: vi.fn(),
  sendEducationCanvasFeedback: vi.fn(),
  saveEducationLessonPlan: vi.fn(),
  postEducationLtiScore: vi.fn(),
  fetchEducationPortfolioExports: vi.fn(),
  requestEducationPortfolioExport: vi.fn(),
  downloadEducationPortfolioExport: vi.fn(),
  saveEducationPortfolioFile: vi.fn(),
  getAuthUserId: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({
  fetchEducationAssignments,
  fetchEducationLessonPlan,
  fetchEducationClassMembers,
  fetchEducationSubmissions,
  createEducationAssignment,
  submitEducationAssignment,
  gradeEducationSubmission,
  markEducationSubmissionPassed,
  fetchEducationCanvasDeliveries,
  sendEducationCanvasFeedback,
  saveEducationLessonPlan,
  postEducationLtiScore,
  fetchEducationPortfolioExports,
  requestEducationPortfolioExport,
  downloadEducationPortfolioExport,
  saveEducationPortfolioFile,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  // 실제 useBilingual처럼 호출마다 같은 함수를 돌려줘야 한다.
  // 매번 새 함수를 돌려주면 bt가 렌더마다 바뀌어 mount effect가 계속 다시 돈다.
  useBilingual: () => koOnly,
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  getAuthUserId,
}));

const LOCAL_PLAN: ClassroomPlan = {
  version: 1,
  name: "웹툰 기초반",
  templateId: "webtoon-foundation",
  weeks: [
    {
      week: 1,
      title: "콘티의 기초",
      summary: "",
      lessonIds: [],
      resourceIds: [],
    },
  ],
  assignments: [],
  updatedAt: "2026-12-01T12:00:00.000Z",
};

const ASSIGNMENT = {
  id: "assignment-1",
  classId: "class-1",
  title: "3컷 콘티 완성",
  week: 1,
  lessonId: null,
  dueDate: "2026-12-20",
  notes: "제출 조건을 확인하세요.",
  status: "open",
  createdBy: "instructor-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const SUBMISSION = {
  id: "submission-1",
  assignmentId: "assignment-1",
  studentId: "student-1",
  status: "submitted",
  statusLabel: "제출됨",
  contentRef: "https://toonstudio.example/works/abc",
  submittedAt: "2026-12-01T10:00:00.000Z",
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  grade: null,
};

const GRADED_SUBMISSION = {
  ...SUBMISSION,
  status: "critiqued",
  statusLabel: "피드백 완료",
  grade: {
    id: "grade-1",
    submissionId: "submission-1",
    graderId: "instructor-1",
    scores: {
      "direction-composition": 5,
      "perspective-anatomy": 5,
      "lineart-pressure": 5,
      "balloon-readability": 5,
      "finish-polish": 4,
    },
    totalScore: 24,
    grade: "S",
    feedback: "말풍선 여백만 다듬으면 돼요.",
    gradedAt: "2026-12-01T11:00:00.000Z",
  },
};

function member(userId: string, role: "instructor" | "student") {
  return {
    id: `member-${userId}`,
    classId: "class-1",
    userId,
    role,
    roleLabel: role === "instructor" ? "강사" : "학생",
    status: "active",
    joinedAt: "2026-12-01T00:00:00.000Z",
  };
}

function renderPanel(onLoadServerPlan: () => void = () => undefined) {
  return render(
    <EducationClassroomPanel
      classId="class-1"
      className="웹툰 기초 1반"
      localPlan={LOCAL_PLAN}
      onLoadServerPlan={onLoadServerPlan}
    />,
  );
}

describe("EducationClassroomPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchEducationAssignments.mockResolvedValue({ items: [ASSIGNMENT] });
    fetchEducationLessonPlan.mockResolvedValue({ plan: null });
    fetchEducationSubmissions.mockResolvedValue({ items: [SUBMISSION] });
    fetchEducationPortfolioExports.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("학생은 과제 배포 양식이 없고, 제출 양식으로 과제를 제출할 수 있다", async () => {
    getAuthUserId.mockReturnValue("student-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("student-1", "student")],
    });
    submitEducationAssignment.mockResolvedValue({
      submission: { ...SUBMISSION, status: "submitted" },
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("3컷 콘티 완성")).not.toBeNull(),
    );
    expect(screen.queryByText("새 과제 배포")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "제출 보기" }));
    await waitFor(() =>
      expect(
        screen.getByText("제출물 위치 (스튜디오 작품 링크·URL·설명)"),
      ).not.toBeNull(),
    );

    fireEvent.change(
      screen.getByLabelText("제출물 위치 (스튜디오 작품 링크·URL·설명)"),
      { target: { value: "https://toonstudio.example/works/abc" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "과제 제출" }));

    await waitFor(() =>
      expect(submitEducationAssignment).toHaveBeenCalledWith("assignment-1", {
        contentRef: "https://toonstudio.example/works/abc",
      }),
    );
  });

  it("강사는 과제를 배포하고 5축 루브릭으로 채점한 뒤 통과 처리할 수 있다", async () => {
    getAuthUserId.mockReturnValue("instructor-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("instructor-1", "instructor")],
    });
    createEducationAssignment.mockResolvedValue({
      assignment: { ...ASSIGNMENT, id: "assignment-2", title: "새 과제" },
    });
    gradeEducationSubmission.mockResolvedValue({
      submission: {
        ...SUBMISSION,
        status: "critiqued",
        statusLabel: "피드백 완료",
        grade: {
          id: "grade-1",
          submissionId: "submission-1",
          graderId: "instructor-1",
          scores: {
            "direction-composition": 5,
            "perspective-anatomy": 5,
            "lineart-pressure": 5,
            "balloon-readability": 5,
            "finish-polish": 4,
          },
          totalScore: 24,
          grade: "S",
          feedback: "말풍선 여백만 다듬으면 돼요.",
          gradedAt: "2026-12-01T11:00:00.000Z",
        },
      },
    });
    markEducationSubmissionPassed.mockResolvedValue({
      submission: {
        ...SUBMISSION,
        status: "passed",
        statusLabel: "통과",
        grade: {
          id: "grade-1",
          submissionId: "submission-1",
          graderId: "instructor-1",
          scores: {
            "direction-composition": 5,
            "perspective-anatomy": 5,
            "lineart-pressure": 5,
            "balloon-readability": 5,
            "finish-polish": 4,
          },
          totalScore: 24,
          grade: "S",
          feedback: "말풍선 여백만 다듬으면 돼요.",
          gradedAt: "2026-12-01T11:00:00.000Z",
        },
      },
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("새 과제 배포")).not.toBeNull(),
    );

    fireEvent.change(screen.getByLabelText("과제 이름"), {
      target: { value: "새 과제" },
    });
    fireEvent.click(screen.getByRole("button", { name: "과제 배포" }));

    await waitFor(() =>
      expect(createEducationAssignment).toHaveBeenCalledWith("class-1", {
        title: "새 과제",
        week: 1,
        dueDate: undefined,
        notes: undefined,
      }),
    );

    fireEvent.click(
      screen.getAllByRole("button", { name: "제출 보기" })[0],
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "채점" })).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "채점" }));

    await waitFor(() =>
      expect(screen.getByText("5축 루브릭 채점")).not.toBeNull(),
    );
    for (const label of [
      "연출 · 구성",
      "투시 · 인체",
      "선화 · 필압",
      "말풍선 · 가독성",
      "마감 · 완성도",
    ]) {
      fireEvent.change(screen.getByLabelText(label), {
        target: { value: "5" },
      });
    }
    fireEvent.change(screen.getByLabelText("피드백"), {
      target: { value: "말풍선 여백만 다듬으면 돼요." },
    });
    fireEvent.click(screen.getByRole("button", { name: "채점 저장" }));

    await waitFor(() =>
      expect(gradeEducationSubmission).toHaveBeenCalledWith("submission-1", {
        scores: {
          "direction-composition": 5,
          "perspective-anatomy": 5,
          "lineart-pressure": 5,
          "balloon-readability": 5,
          "finish-polish": 5,
        },
        feedback: "말풍선 여백만 다듬으면 돼요.",
      }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "통과 처리" }),
      ).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "통과 처리" }));

    await waitFor(() =>
      expect(markEducationSubmissionPassed).toHaveBeenCalledWith(
        "submission-1",
      ),
    );
  });

  it("강사는 채점한 제출의 점수를 LMS로 보낼 수 있다", async () => {
    getAuthUserId.mockReturnValue("instructor-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("instructor-1", "instructor")],
    });
    fetchEducationSubmissions.mockResolvedValue({
      items: [
        {
          ...SUBMISSION,
          status: "critiqued",
          statusLabel: "피드백 완료",
          grade: {
            id: "grade-1",
            submissionId: "submission-1",
            graderId: "instructor-1",
            scores: {
              "direction-composition": 4,
              "perspective-anatomy": 4,
              "lineart-pressure": 4,
              "balloon-readability": 4,
              "finish-polish": 4,
            },
            totalScore: 20,
            grade: "A",
            feedback: "구도·마무리 좋아요.",
            gradedAt: "2026-12-01T11:00:00.000Z",
          },
        },
      ],
    });
    postEducationLtiScore.mockResolvedValue({
      scoreGiven: 80,
      scoreMaximum: 100,
      lineitemUrl: "https://canvas.example.edu/api/lti/courses/7/line_items/9",
      postedAt: "2026-12-02T00:00:00.000Z",
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("새 과제 배포")).not.toBeNull(),
    );
    fireEvent.click(
      screen.getAllByRole("button", { name: "제출 보기" })[0],
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "LMS로 점수 보내기" })).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "LMS로 점수 보내기" }));
    await waitFor(() => {
      expect(postEducationLtiScore).toHaveBeenCalledWith("submission-1");
      expect(screen.getByText("LMS에 점수를 보냈어요. 80점 / 100점")).not.toBeNull();
    });
  });

  it("학생은 자기 포트폴리오만 요청할 수 있고, 만드는 중인 작업이 보인다", async () => {
    getAuthUserId.mockReturnValue("student-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("student-1", "student")],
    });
    const pendingJob = {
      id: "export-1",
      classId: "class-1",
      studentId: "student-1",
      requestedBy: "student-1",
      kind: "personal",
      assignmentIds: null,
      fromWeek: null,
      toWeek: null,
      status: "pending",
      fileSha256: null,
      fileSizeBytes: null,
      error: "",
      expiresAt: null,
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    requestEducationPortfolioExport.mockResolvedValue({ export: pendingJob });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("포트폴리오 서버 내보내기")).not.toBeNull(),
    );
    expect(
      screen.queryByRole("option", { name: "반 전체" }),
    ).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "포트폴리오 내보내기 요청" }),
    );

    await waitFor(() =>
      expect(requestEducationPortfolioExport).toHaveBeenCalledWith("class-1", {
        kind: "personal",
        fromWeek: undefined,
        toWeek: undefined,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("만드는 중…")).not.toBeNull(),
    );
  });

  it("강사는 반 전체 포트폴리오를 주차 범위로 요청하고 준비되면 ZIP을 내려받는다", async () => {
    getAuthUserId.mockReturnValue("instructor-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("instructor-1", "instructor")],
    });
    const readyJob = {
      id: "export-2",
      classId: "class-1",
      studentId: null,
      requestedBy: "instructor-1",
      kind: "class",
      assignmentIds: null,
      fromWeek: 2,
      toWeek: 4,
      status: "ready",
      fileSha256: "a".repeat(64),
      fileSizeBytes: 1234,
      error: "",
      expiresAt: "2026-12-03T00:00:00.000Z",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    };
    const pendingJob = { ...readyJob, status: "pending", expiresAt: null };
    requestEducationPortfolioExport.mockResolvedValue({ export: pendingJob });
    const blob = new Blob(["PK"], { type: "application/zip" });
    downloadEducationPortfolioExport.mockResolvedValue({
      fileName: "toonstudio-portfolio-class-20261202.zip",
      blob,
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("포트폴리오 서버 내보내기")).not.toBeNull(),
    );

    fireEvent.change(screen.getByLabelText("내보내기 범위"), {
      target: { value: "class" },
    });
    fireEvent.change(screen.getByLabelText("시작 주차"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("끝 주차"), {
      target: { value: "4" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "포트폴리오 내보내기 요청" }),
    );

    await waitFor(() =>
      expect(requestEducationPortfolioExport).toHaveBeenCalledWith("class-1", {
        kind: "class",
        fromWeek: 2,
        toWeek: 4,
      }),
    );

    fetchEducationPortfolioExports.mockResolvedValue({ items: [readyJob] });
    await waitFor(
      () =>
        expect(screen.getByRole("button", { name: "ZIP 내려받기" })).not.toBeNull(),
      { timeout: 5_000 },
    );
    fireEvent.click(screen.getByRole("button", { name: "ZIP 내려받기" }));

    await waitFor(() =>
      expect(downloadEducationPortfolioExport).toHaveBeenCalledWith("export-2"),
    );
    await waitFor(() =>
      expect(saveEducationPortfolioFile).toHaveBeenCalledWith(
        "toonstudio-portfolio-class-20261202.zip",
        blob,
      ),
    );
  });

  it("준비된 내보내기가 있으면 처음부터 내려받기 버튼이 보인다", async () => {
    getAuthUserId.mockReturnValue("student-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("student-1", "student")],
    });
    fetchEducationPortfolioExports.mockResolvedValue({
      items: [
        {
          id: "export-3",
          classId: "class-1",
          studentId: "student-1",
          requestedBy: "student-1",
          kind: "personal",
          assignmentIds: null,
          fromWeek: null,
          toWeek: null,
          status: "ready",
          fileSha256: "b".repeat(64),
          fileSizeBytes: 999,
          error: "",
          expiresAt: "2026-12-03T00:00:00.000Z",
          createdAt: "2026-12-02T00:00:00.000Z",
          updatedAt: "2026-12-02T00:00:00.000Z",
        },
      ],
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "ZIP 내려받기" })).not.toBeNull(),
    );
    expect(screen.getByText(/준비됨/)).not.toBeNull();
  });

  it("수업 계획을 서버에 저장하고 서버 계획을 이 기기에 불러올 수 있다", async () => {
    getAuthUserId.mockReturnValue("instructor-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("instructor-1", "instructor")],
    });
    const serverPlan = {
      id: "plan-1",
      classId: "class-1",
      ownerId: "instructor-1",
      name: "웹툰 기초반",
      templateId: "webtoon-foundation",
      document: LOCAL_PLAN,
      revision: 2,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T12:00:00.000Z",
    };
    fetchEducationLessonPlan.mockResolvedValue({ plan: serverPlan });
    saveEducationLessonPlan.mockResolvedValue({
      plan: { ...serverPlan, revision: 3 },
    });
    const onLoadServerPlan = vi.fn();
    renderPanel(onLoadServerPlan);

    await waitFor(() =>
      expect(screen.getByText("수업 계획 서버 동기화")).not.toBeNull(),
    );
    expect(screen.getByText(/서버 계획: 웹툰 기초반 · 개정 2/)).not.toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "이 기기의 계획을 서버에 저장" }),
    );
    await waitFor(() =>
      expect(saveEducationLessonPlan).toHaveBeenCalledWith(
        "class-1",
        LOCAL_PLAN,
      ),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "서버 계획을 이 기기에 불러오기" }),
    );
    await waitFor(() =>
      expect(onLoadServerPlan).toHaveBeenCalledWith(
        expect.objectContaining({ name: "웹툰 기초반" }),
      ),
    );
  });

  it("강사는 채점된 제출의 피드백을 Canvas 식별자와 함께 보낼 수 있다", async () => {
    getAuthUserId.mockReturnValue("instructor-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("instructor-1", "instructor")],
    });
    fetchEducationSubmissions.mockResolvedValue({
      items: [GRADED_SUBMISSION],
    });
    fetchEducationCanvasDeliveries.mockResolvedValue({ items: [] });
    sendEducationCanvasFeedback.mockResolvedValue({
      delivery: {
        id: "delivery-1",
        gradeId: "grade-1",
        submissionId: "submission-1",
        canvasCourseId: "12",
        canvasAssignmentId: "34",
        canvasUserId: "56",
        feedbackHash: "hash",
        status: "sent",
        canvasCommentId: "comment-1",
        errorMessage: null,
        attemptedAt: "2026-12-02T00:00:00.000Z",
        sentAt: "2026-12-02T00:00:00.000Z",
      },
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("3컷 콘티 완성")).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "제출 보기" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Canvas로 보내기" }),
      ).not.toBeNull(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Canvas로 보내기" }));
    await waitFor(() =>
      expect(fetchEducationCanvasDeliveries).toHaveBeenCalledWith(
        "submission-1",
      ),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Canvas 과정 ID")).not.toBeNull(),
    );

    fireEvent.change(screen.getByLabelText("Canvas 과정 ID"), {
      target: { value: "12" },
    });
    fireEvent.change(screen.getByLabelText("Canvas 과제 ID"), {
      target: { value: "34" },
    });
    fireEvent.change(screen.getByLabelText("Canvas 사용자 ID"), {
      target: { value: "56" },
    });
    fireEvent.click(
      screen.getAllByRole("button", { name: "Canvas로 보내기" })[1],
    );

    await waitFor(() =>
      expect(sendEducationCanvasFeedback).toHaveBeenCalledWith(
        "submission-1",
        {
          canvasCourseId: "12",
          canvasAssignmentId: "34",
          canvasUserId: "56",
        },
      ),
    );
    await waitFor(() =>
      expect(screen.getByText("Canvas에 피드백을 보냈어요.")).not.toBeNull(),
    );
  });

  it("학생은 Canvas 전송 버튼을 볼 수 없다", async () => {
    getAuthUserId.mockReturnValue("student-1");
    fetchEducationClassMembers.mockResolvedValue({
      items: [member("student-1", "student")],
    });
    fetchEducationSubmissions.mockResolvedValue({
      items: [GRADED_SUBMISSION],
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("3컷 콘티 완성")).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "제출 보기" }));
    await waitFor(() =>
      expect(screen.getByText(/합계 24점 · 등급 S/)).not.toBeNull(),
    );
    expect(
      screen.queryByRole("button", { name: "Canvas로 보내기" }),
    ).toBeNull();
  });
});
