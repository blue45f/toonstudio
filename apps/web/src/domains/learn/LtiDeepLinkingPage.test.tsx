// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>()),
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

  it("검색 결과에서 가려진 과제를 LMS에 연결하지 않는다", async () => {
    fetchEducationAssignments.mockResolvedValue({
      items: [
        ASSIGNMENTS.items[0],
        { ...ASSIGNMENTS.items[0], id: "assignment-2", title: "선화 과제" },
      ],
    });
    renderPage();
    await screen.findByRole("option", { name: "1주차 과제" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "선화" } });

    const link = screen.getByRole("button", { name: "이 과제를 LMS에 연결" });
    const select = screen.getByRole("combobox", { name: "과제" });
    expect(select).toHaveProperty("value", "");
    expect(link).toHaveProperty("disabled", true);
    fireEvent.click(link);
    expect(createEducationLtiDeepLinkingResponse).not.toHaveBeenCalled();
    fireEvent.change(select, { target: { value: "assignment-2" } });
    expect(link).toHaveProperty("disabled", false);
  });

  it("반을 바꾸면 이전 요청이 늦게 끝나도 새 반의 과제와 내보내기만 유지한다", async () => {
    let resolveFirst!: (result: typeof ASSIGNMENTS) => void;
    let resolveSecond!: (result: typeof ASSIGNMENTS) => void;
    fetchEducationAssignments
      .mockReturnValueOnce(new Promise<typeof ASSIGNMENTS>((resolve) => { resolveFirst = resolve; }))
      .mockReturnValueOnce(new Promise<typeof ASSIGNMENTS>((resolve) => { resolveSecond = resolve; }));
    renderPage();

    const classSelect = await screen.findByRole("combobox", { name: "반" });
    await waitFor(() => expect(fetchEducationAssignments).toHaveBeenCalledWith("class-1"));
    fireEvent.change(classSelect, { target: { value: "class-2" } });
    const exportButton = screen.getByRole("button", { name: "반·과제 목록 CSV" });
    const link = screen.getByRole("button", { name: "이 과제를 LMS에 연결" });
    expect(exportButton).toHaveProperty("disabled", true);
    expect(link).toHaveProperty("disabled", true);

    await act(async () => {
      resolveSecond({
        items: [{ ...ASSIGNMENTS.items[0], id: "assignment-2", classId: "class-2", title: "2반 과제" }],
      });
    });
    await screen.findByRole("option", { name: "2반 과제" });
    await act(async () => { resolveFirst(ASSIGNMENTS); });
    expect(screen.queryByRole("option", { name: "1주차 과제" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "과제" })).toHaveProperty("value", "assignment-2");
    expect(exportButton).toHaveProperty("disabled", false);
    expect(link).toHaveProperty("disabled", false);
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
