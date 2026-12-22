// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LtiDeepLinkingPage } from "./LtiDeepLinkingPage";
import {
  buildLtiAssignmentsCsv,
  escapeLtiDeepLinkingCsvCell,
  parseLtiAssignmentQueryParam,
} from "./lti-deep-linking-csv";

const mocks = vi.hoisted(() => ({
  fetchLaunch: vi.fn(),
  fetchAssignments: vi.fn(),
  koOnly: (ko: string) => ko,
}));

vi.mock("@/platform/education-client", () => ({
  fetchEducationLtiDeepLinkingLaunch: mocks.fetchLaunch,
  fetchEducationAssignments: mocks.fetchAssignments,
  createEducationAssignment: vi.fn(),
  createEducationLtiDeepLinkingResponse: vi.fn(),
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>()),
  useBilingual: () => mocks.koOnly,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fetchLaunch.mockResolvedValue({
    launch: {
      id: "secret-launch-id",
      platformId: "plat-1",
      platformName: "=대학 LMS",
      loginUrl: "/api/education/lti/platforms/plat-1/login",
      returnUrl: "/courses/7/deep_linking",
      data: "opaque",
      acceptTypes: ["ltiResourceLink"],
    },
    institutionId: "inst-1",
    classes: [{ id: "class-1", name: "웹툰 실기 1반" }],
  });
  mocks.fetchAssignments.mockResolvedValue({
    items: [
      {
        id: "asg-1",
        classId: "class-1",
        title: "1주차 콘티 과제",
        week: 1,
        lessonId: null,
        dueDate: "",
        notes: "",
        status: "open",
        createdBy: "t-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      {
        id: "asg-2",
        classId: "class-1",
        title: "2주차 선화 과제",
        week: 2,
        lessonId: null,
        dueDate: "",
        notes: "",
        status: "open",
        createdBy: "t-1",
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
    ],
  });
});

afterEach(() => {
  cleanup();
});

describe("LtiDeepLinkingPage query filter & non-secret CSV export", () => {
  it("escapes CSV formula cells and never includes launch credentials", () => {
    expect(parseLtiAssignmentQueryParam("선화")).toBe("선화");
    expect(escapeLtiDeepLinkingCsvCell("=LMS()")).toBe("'=LMS()");

    const csv = buildLtiAssignmentsCsv("=대학 LMS", "웹툰 실기 1반", [
      {
        id: "asg-1",
        classId: "class-1",
        title: "+1주차 콘티",
        week: 1,
        lessonId: null,
        dueDate: "",
        notes: "",
        status: "open",
        createdBy: "t-1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=대학 LMS");
    expect(csv).toContain("'+1주차 콘티");
    expect(csv).not.toContain("secret-launch-id");
  });

  it("filters assignments via q param while preserving launch param and exports CSV", async () => {
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:lti-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/learn/lti/deep-linking?launch=secret-launch-id&q=선화"]}>
        <LtiDeepLinkingPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("2주차 선화 과제")).toBeTruthy();
    expect(screen.queryByText("1주차 콘티 과제")).toBeNull();

    const exportBtn = screen.getByRole("button", { name: "반·과제 목록 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
