// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppApiError } from "@/platform/api-error";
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
  fetchEducationEnrollment,
  removeEducationStudent,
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
  fetchEducationEnrollment: vi.fn(),
  removeEducationStudent: vi.fn(),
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
  fetchEducationEnrollment,
  removeEducationStudent,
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

vi.mock("./EducationClassroomPanel", async () => {
  const { EducationConversationSection } = await import("./EducationConversationSection");
  return {
    EducationClassroomPanel: (props: { classId: string; rosterRevision: number }) => <div>
      <input aria-label="과제 초안" />
      <span>{props.classId}</span>
      <EducationConversationSection {...props} />
    </div>,
  };
});

vi.mock("./EducationConversationReviewPanel", () => ({
  EducationConversationReviewPanel: () => <div>공유 대화 목록</div>,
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

  it.each([403, 404])("구성원 갱신에서 %s이면 반 상세와 내 반 목록에서 이전 접근을 지운다", async (status) => {
    fetchMyEducationClasses.mockResolvedValue({ items: [{ class: CLASS_ROW, institutionName: INSTITUTION.name, role: "student" }] });
    renderPanel();
    fireEvent.click(await screen.findByRole("button", { name: "반 열기" }));
    await screen.findByText(CLASS_ROW.id);
    fetchEducationClassMembers.mockRejectedValueOnce(new AppApiError("반 접근 종료", {
      kind: status === 403 ? "forbidden" : "not_found", status,
    }));
    fireEvent.click(screen.getByRole("button", { name: "구성원 새로고침" }));
    await screen.findByText("반 접근 종료");
    expect(screen.queryByText(CLASS_ROW.id)).toBeNull();
    expect(screen.queryByText(CLASS_ROW.name)).toBeNull();
    expect(screen.queryByLabelText("과제 초안")).toBeNull();
  });

  it("반을 바꾸면 과제 입력을 분리하고 이전 반의 늦은 403을 무시한다", async () => {
    const second = { ...CLASS_ROW, id: "class-2", name: "두 번째 반" };
    fetchMyEducationClasses.mockResolvedValue({ items: [CLASS_ROW, second].map((row) => ({
      class: row, institutionName: INSTITUTION.name, role: "student",
    })) });
    const pending = Promise.withResolvers<never>();
    fetchEducationClassMembers.mockReturnValueOnce(pending.promise);
    renderPanel();
    const buttons = await screen.findAllByRole("button", { name: "반 열기" });
    fireEvent.click(buttons[0]);
    fireEvent.change(await screen.findByLabelText("과제 초안"), { target: { value: "첫 반 초안" } });
    fireEvent.click(buttons[1]);
    await screen.findByText(second.id);
    await act(async () => {
      pending.reject(new AppApiError("이전 반 접근 종료", { kind: "forbidden", status: 403 }));
      await pending.promise.catch(() => undefined);
    });
    expect(screen.queryByText("이전 반 접근 종료")).toBeNull();
    expect(screen.getByLabelText("과제 초안")).toHaveProperty("value", "");
    expect(screen.getByText(second.id)).toBeDefined();
  });

  it("기관 집계를 확인하고 두 번 확인한 학생만 반에서 제외한다", async () => {
    const student = {
      id: "member-1", classId: CLASS_ROW.id, userId: "student-1", role: "student", roleLabel: "학생",
      status: "active", canRemove: true, joinedAt: "2026-12-01T00:00:00.000Z",
    };
    fetchMyEducationInstitutions.mockResolvedValue({ items: [INSTITUTION] });
    fetchEducationClasses.mockResolvedValue({ items: [CLASS_ROW] });
    fetchEducationClassMembers.mockResolvedValue({ items: [student, {
      ...student, userId: "teacher-1", id: "member-2", canRemove: false, role: "instructor", roleLabel: "강사",
    }] });
    fetchEducationEnrollment.mockResolvedValue({ institutionId: INSTITUTION.id, students: 1, memberships: 2, recordedSeats: 3 });
    removeEducationStudent.mockResolvedValue({ member: { ...student, status: "removed", canRemove: false } });
    renderPanel();
    const click = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
    await click("반 보기");
    await click("반 관리");
    const remove = await screen.findByRole("button", { name: "student-1 학생 반에서 제외" });
    expect(screen.getAllByRole("button", { name: /학생 반에서 제외/ })).toHaveLength(1);
    await click("기관 재학 현황 확인");
    expect(await screen.findByText("재학생 1명 · 장부 3석")).toBeDefined();
    expect(screen.queryByText("공유 대화 목록")).toBeNull();
    await click("선택한 대화 검토·철회");
    const before = screen.getByText("공유 대화 목록");
    fireEvent.change(screen.getByLabelText("과제 초안"), { target: { value: "작성 중" } });
    fireEvent.click(remove);
    expect(screen.getByText(/연결된 LMS 강좌/)).toBeDefined();
    await click("유지");
    expect(removeEducationStudent).not.toHaveBeenCalled();
    await click("student-1 학생 반에서 제외");
    await click("제외 확정");
    expect(await screen.findByText(/제외됨/)).toBeDefined();
    expect(removeEducationStudent).toHaveBeenCalledWith(student, expect.any(AbortSignal));
    expect(screen.queryByText("재학생 1명 · 장부 3석")).toBeNull();
    expect(screen.queryByRole("button", { name: /학생 반에서 제외/ })).toBeNull();
    const after = screen.getByText("공유 대화 목록");
    expect(after).not.toBe(before);
    expect(screen.getByLabelText("과제 초안")).toHaveProperty("value", "작성 중");
    await click("구성원 새로고침");
    await waitFor(() => expect(screen.getByText("공유 대화 목록")).not.toBe(after));
    expect(screen.getByLabelText("과제 초안")).toHaveProperty("value", "작성 중");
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
