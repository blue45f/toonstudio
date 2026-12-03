// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LtiDeepLinkingPage } from "./LtiDeepLinkingPage";

const {
  fetchEducationLtiDeepLinkingLaunch,
  fetchEducationAssignments,
  createEducationAssignment,
  createEducationLtiDeepLinkingResponse,
  koOnly,
} = vi.hoisted(() => ({
  fetchEducationLtiDeepLinkingLaunch: vi.fn(),
  fetchEducationAssignments: vi.fn(),
  createEducationAssignment: vi.fn(),
  createEducationLtiDeepLinkingResponse: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({
  fetchEducationLtiDeepLinkingLaunch,
  fetchEducationAssignments,
  createEducationAssignment,
  createEducationLtiDeepLinkingResponse,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  // 실제 useBilingual처럼 호출마다 같은 함수를 돌려줘야 한다.
  // 매번 새 함수를 돌려주면 bt가 렌더마다 바뀌어 mount effect가 계속 다시 돈다.
  useBilingual: () => koOnly,
}));

const LAUNCH = {
  launch: {
    id: "launch-1",
    platformId: "platform-1",
    platformName: "우리 대학 Canvas",
    loginUrl: "https://toonstudio-api.example/api/education/lti/platforms/platform-1/login",
    returnUrl: "https://canvas.example.edu/courses/7/deep_linking",
    data: "round-trip-data",
    acceptTypes: ["ltiResourceLink"],
  },
  institutionId: "institution-1",
  classes: [
    { id: "class-1", name: "웹툰 기초 1반" },
    { id: "class-2", name: "웹툰 기초 2반" },
  ],
};

const ASSIGNMENTS = {
  items: [
    {
      id: "assignment-1",
      classId: "class-1",
      title: "1주차 과제",
      week: 1,
      lessonId: null,
      dueDate: "",
      notes: "",
      status: "open",
      createdBy: "teacher-1",
      createdAt: "2026-12-02T00:00:00.000Z",
      updatedAt: "2026-12-02T00:00:00.000Z",
    },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/learn/lti/deep-linking?launch=launch-1"]}>
      <LtiDeepLinkingPage />
    </MemoryRouter>,
  );
}

describe("LtiDeepLinkingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchEducationLtiDeepLinkingLaunch.mockResolvedValue(LAUNCH);
    fetchEducationAssignments.mockResolvedValue(ASSIGNMENTS);
    createEducationLtiDeepLinkingResponse.mockResolvedValue({
      returnUrl: "https://canvas.example.edu/courses/7/deep_linking",
      jwt: "signed.jwt.value",
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("반·과제를 보여주고 고른 과제를 LMS에 연결한다", async () => {
    // form.submit은 jsdom에서 구현되지 않아 조용히 무시한다.
    window.HTMLFormElement.prototype.submit = vi.fn();
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("우리 대학 Canvas")).not.toBeNull();
    });
    expect(fetchEducationLtiDeepLinkingLaunch).toHaveBeenCalledWith("launch-1");
    await waitFor(() => {
      expect(screen.getByText("1주차 과제")).not.toBeNull();
    });

    fireEvent.click(screen.getByRole("button", { name: "이 과제를 LMS에 연결" }));
    await waitFor(() => {
      expect(createEducationLtiDeepLinkingResponse).toHaveBeenCalledWith("launch-1", [
        {
          type: "ltiResourceLink",
          title: "1주차 과제",
          url: "https://toonstudio-api.example/api/education/lti/platforms/platform-1/login?assignment=assignment-1",
        },
      ]);
      expect(screen.getByText("LMS로 돌아가는 중…")).not.toBeNull();
    });
  });

  it("과제가 없으면 새로 만들어 연결할 수 있다", async () => {
    fetchEducationAssignments.mockResolvedValue({ items: [] });
    createEducationAssignment.mockResolvedValue({
      assignment: { ...ASSIGNMENTS.items[0], id: "assignment-2", title: "2주차 과제" },
    });
    renderPage();
    await waitFor(() => {
      expect(screen.getByText("아직 과제가 없어요. 아래에서 새로 만드세요.")).not.toBeNull();
    });

    fireEvent.change(screen.getByLabelText("과제 제목"), { target: { value: "2주차 과제" } });
    fireEvent.click(screen.getByRole("button", { name: "과제 만들기" }));
    await waitFor(() => {
      expect(createEducationAssignment).toHaveBeenCalledWith("class-1", {
        title: "2주차 과제",
        week: 1,
        notes: "LMS 딥 링킹으로 연결된 과제",
      });
    });
  });
});
