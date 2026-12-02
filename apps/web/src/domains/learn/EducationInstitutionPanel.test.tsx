// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationInstitutionPanel } from "./EducationInstitutionPanel";
import type { ClassroomPlan } from "./learning-classroom";

const {
  fetchMyEducationInstitutions,
  fetchMyEducationClasses,
  createEducationInstitution,
  fetchEducationClasses,
  createEducationClass,
  createEducationClassInvite,
  fetchEducationClassInvites,
  joinEducationClass,
  fetchEducationClassMembers,
  fetchEducationLicenses,
  recordEducationLicense,
  voidEducationLicense,
  fetchEducationLtiPlatforms,
  registerEducationLtiPlatform,
  deleteEducationLtiPlatform,
} = vi.hoisted(() => ({
  fetchMyEducationInstitutions: vi.fn(),
  fetchMyEducationClasses: vi.fn(),
  createEducationInstitution: vi.fn(),
  fetchEducationClasses: vi.fn(),
  createEducationClass: vi.fn(),
  createEducationClassInvite: vi.fn(),
  fetchEducationClassInvites: vi.fn(),
  joinEducationClass: vi.fn(),
  fetchEducationClassMembers: vi.fn(),
  fetchEducationLicenses: vi.fn(),
  recordEducationLicense: vi.fn(),
  voidEducationLicense: vi.fn(),
  fetchEducationLtiPlatforms: vi.fn(),
  registerEducationLtiPlatform: vi.fn(),
  deleteEducationLtiPlatform: vi.fn(),
}));

vi.mock("@/platform/education-client", () => ({
  fetchMyEducationInstitutions,
  fetchMyEducationClasses,
  createEducationInstitution,
  fetchEducationClasses,
  createEducationClass,
  createEducationClassInvite,
  fetchEducationClassInvites,
  joinEducationClass,
  fetchEducationClassMembers,
  fetchEducationLicenses,
  recordEducationLicense,
  voidEducationLicense,
  fetchEducationLtiPlatforms,
  registerEducationLtiPlatform,
  deleteEducationLtiPlatform,
  formatEducationKrw: (amount: number) => `${amount.toLocaleString("ko-KR")}원`,
}));

const { koOnly } = vi.hoisted(() => ({
  koOnly: (ko: string) => ko,
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  // 실제 useBilingual처럼 호출마다 같은 함수를 돌려줘야 한다.
  // 매번 새 함수를 돌려주면 bt가 렌더마다 바뀌어 mount effect가 계속 다시 돈다.
  useBilingual: () => koOnly,
}));

vi.mock("./EducationClassroomPanel", () => ({
  EducationClassroomPanel: () => <div>클래스룸 패널</div>,
}));

vi.mock("./EducationLtiPanel", () => ({
  EducationLtiPanel: () => <div>LTI 패널</div>,
}));

vi.mock("./EducationCanvasConnectionPanel", () => ({
  EducationCanvasConnectionPanel: () => <div>Canvas 연결 패널</div>,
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

const INSTITUTION = {
  id: "institution-1",
  name: "서울 만화 학원",
  kind: "academy",
  kindLabel: "학원",
  region: "서울",
  contactEmail: "academy@example.kr",
  ownerId: "owner-1",
  status: "active",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const CLASS_ROW = {
  id: "class-1",
  institutionId: "institution-1",
  name: "웹툰 기초 1반",
  templateId: "webtoon-foundation",
  description: "",
  status: "active",
  createdBy: "owner-1",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function renderPanel() {
  return render(
    <EducationInstitutionPanel
      localPlan={LOCAL_PLAN}
      onLoadServerPlan={() => undefined}
    />,
  );
}

describe("EducationInstitutionPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchMyEducationInstitutions.mockResolvedValue({ items: [] });
    fetchMyEducationClasses.mockResolvedValue({ items: [] });
    fetchEducationClasses.mockResolvedValue({ items: [] });
    fetchEducationLicenses.mockResolvedValue({ items: [] });
    fetchEducationClassMembers.mockResolvedValue({ items: [] });
    fetchEducationClassInvites.mockResolvedValue({ items: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("기관이 없을 때 빈 상태를 보여주고, 기관을 만들면 목록에 나타난다", async () => {
    createEducationInstitution.mockResolvedValue({ institution: INSTITUTION });
    renderPanel();

    await waitFor(() =>
      expect(
        screen.getByText("아직 만든 기관이 없어요."),
      ).not.toBeNull(),
    );

    fireEvent.change(screen.getByLabelText("기관 이름"), {
      target: { value: "서울 만화 학원" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "기관 계정 만들기" }),
    );

    await waitFor(() =>
      expect(createEducationInstitution).toHaveBeenCalledWith({
        name: "서울 만화 학원",
        kind: "academy",
        region: undefined,
        contactEmail: undefined,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("서울 만화 학원")).not.toBeNull(),
    );
  });

  it("초대 코드로 반에 들어가면 내가 속한 반에 나타난다", async () => {
    const member = {
      id: "member-1",
      classId: "class-1",
      userId: "student-1",
      role: "student",
      roleLabel: "학생",
      status: "active",
      joinedAt: "2026-12-01T00:00:00.000Z",
    };
    joinEducationClass.mockResolvedValue({ class: CLASS_ROW, member });
    fetchMyEducationClasses.mockResolvedValueOnce({ items: [] });
    fetchMyEducationClasses.mockResolvedValueOnce({
      items: [
        {
          class: CLASS_ROW,
          institutionName: "서울 만화 학원",
          role: "student",
        },
      ],
    });
    renderPanel();

    await waitFor(() =>
      expect(
        screen.getByText("초대 코드로 반 들어가기"),
      ).not.toBeNull(),
    );

    fireEvent.change(screen.getByLabelText("초대 코드"), {
      target: { value: "abcd1234efgh" },
    });
    fireEvent.click(screen.getByRole("button", { name: "반 들어가기" }));

    await waitFor(() =>
      expect(joinEducationClass).toHaveBeenCalledWith("ABCD1234EFGH"),
    );
    await waitFor(() =>
      expect(screen.getByText("내가 속한 반")).not.toBeNull(),
    );
    expect(screen.getByText("웹툰 기초 1반")).not.toBeNull();
  });

  it("기관을 선택하면 반을 개설하고 초대 코드를 한 번 보여준다", async () => {
    fetchMyEducationInstitutions.mockResolvedValue({
      items: [INSTITUTION],
    });
    fetchEducationClasses.mockResolvedValue({ items: [] });
    createEducationClass.mockResolvedValue({ class: CLASS_ROW });
    createEducationClassInvite.mockResolvedValue({
      invite: {
        id: "invite-1",
        classId: "class-1",
        role: "student",
        roleLabel: "학생",
        expiresAt: "2026-12-31T00:00:00.000Z",
        maxUses: 100,
        usedCount: 0,
        revokedAt: null,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
      code: "STUDENT12345",
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("서울 만화 학원")).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "반 보기" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "반 개설" }),
      ).not.toBeNull(),
    );
    fireEvent.change(screen.getByLabelText("반 이름"), {
      target: { value: "웹툰 기초 1반" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "반 개설" }),
    );

    await waitFor(() =>
      expect(createEducationClass).toHaveBeenCalledWith("institution-1", {
        name: "웹툰 기초 1반",
        templateId: "webtoon-foundation",
        description: undefined,
      }),
    );

    fetchEducationClasses.mockResolvedValue({ items: [CLASS_ROW] });
    await waitFor(() =>
      expect(screen.getByText("웹툰 기초 1반")).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "반 관리" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "초대 코드 만들기" }),
      ).not.toBeNull(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "초대 코드 만들기" }),
    );

    await waitFor(() =>
      expect(createEducationClassInvite).toHaveBeenCalledWith("class-1", {
        role: "student",
      }),
    );
    await waitFor(() =>
      expect(screen.getByText(/초대 코드: STUDENT12345/)).not.toBeNull(),
    );
  });

  it("기관 일괄 이용권을 장부에 기록하고 취소할 수 있다", async () => {
    fetchMyEducationInstitutions.mockResolvedValue({
      items: [INSTITUTION],
    });
    const license = {
      id: "license-1",
      institutionId: "institution-1",
      seats: 30,
      amountKrw: 990_000,
      currency: "KRW",
      status: "recorded",
      note: "2026년 2학기",
      recordedBy: "owner-1",
      recordedAt: "2026-12-01T00:00:00.000Z",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    };
    recordEducationLicense.mockResolvedValue({ license });
    voidEducationLicense.mockResolvedValue({
      license: { ...license, status: "voided" },
    });
    renderPanel();

    await waitFor(() =>
      expect(screen.getByText("서울 만화 학원")).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "반 보기" }));

    await waitFor(() =>
      expect(screen.getByText("기관 일괄 이용권 (장부)")).not.toBeNull(),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "이용권 장부에 기록" }),
    );

    await waitFor(() =>
      expect(recordEducationLicense).toHaveBeenCalledWith("institution-1", {
        seats: 30,
        amountKrw: 990_000,
        note: undefined,
      }),
    );
    await waitFor(() =>
      expect(screen.getByText("2026년 2학기")).not.toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "취소" }));

    await waitFor(() =>
      expect(voidEducationLicense).toHaveBeenCalledWith(
        "institution-1",
        "license-1",
      ),
    );
  });
});
