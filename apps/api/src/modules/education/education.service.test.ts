import { describe, expect, it } from "vitest";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationLicenseService } from "./education-license.service";
import { InMemoryEducationStore } from "./education.store.memory";
import type { EducationAdminAccess } from "./education.store";

const OWNER = "owner-1";
const INSTRUCTOR = "instructor-1";
const STUDENT_1 = "student-1";
const STUDENT_2 = "student-2";
const STRANGER = "stranger-1";
const ADMIN = "admin-1";

const adminAccess: EducationAdminAccess = {
  async isAdmin(userId: string) {
    return userId === ADMIN;
  },
};

function setup() {
  const store = new InMemoryEducationStore();
  const institutions = new EducationInstitutionService(store, adminAccess);
  const assignments = new EducationAssignmentService(store, adminAccess);
  const licenses = new EducationLicenseService(store, adminAccess);
  return { store, institutions, assignments, licenses };
}

function validPlanDocument() {
  return {
    version: 1,
    name: "웹툰 기초반",
    templateId: "webtoon-foundation",
    weeks: [
      {
        week: 1,
        title: "콘티의 기초",
        summary: "3컷 콘티를 그려 본다.",
        lessonIds: [],
        resourceIds: [],
      },
    ],
    assignments: [],
    updatedAt: "2026-12-01T12:00:00.000Z",
  };
}

async function setupClass(institutions: EducationInstitutionService) {
  const { institution } = await institutions.createInstitution(OWNER, {
    name: "서울 만화 학원",
    kind: "academy",
    region: "서울",
    contactEmail: "academy@example.kr",
  });
  const { class: classRow } = await institutions.createClass(
    OWNER,
    institution.id,
    { name: "웹툰 기초 1반", templateId: "webtoon-foundation" },
  );
  return { institution, classRow };
}

describe("교육 기관용 반·과제 관리 서비스", () => {
  it("로그인하지 않으면 기관을 만들 수 없다", async () => {
    const { institutions } = setup();
    await expect(
      institutions.createInstitution(undefined, { name: "학원", kind: "academy" }),
    ).rejects.toThrow("로그인이 필요해요.");
  });

  it("기관 종류가 올바르지 않으면 기관을 만들 수 없다", async () => {
    const { institutions } = setup();
    await expect(
      institutions.createInstitution(OWNER, { name: "학원", kind: "company" }),
    ).rejects.toThrow("기관 종류가 올바르지 않아요.");
  });

  it("기관 소유자가 아니면 반을 개설할 수 없다", async () => {
    const { institutions } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await expect(
      institutions.createClass(STRANGER, institution.id, { name: "1반" }),
    ).rejects.toThrow("기관 관리자만 할 수 있어요.");
  });

  it("기관 소유자는 반 목록을 전부 보고, 외부인은 소속 반만 본다", async () => {
    const { institutions } = setup();
    const { institution, classRow } = await setupClass(institutions);
    const ownerList = await institutions.listClasses(OWNER, institution.id);
    expect(ownerList.items).toHaveLength(1);
    const strangerList = await institutions.listClasses(STRANGER, institution.id);
    expect(strangerList.items).toHaveLength(0);
    const { invite, code } = await institutions.createInvite(
      OWNER,
      classRow.id,
      { role: "student" },
    );
    expect(invite.role).toBe("student");
    expect(code).toHaveLength(12);
    await institutions.joinClassWithInvite(STUDENT_1, { code });
    const studentList = await institutions.listClasses(STUDENT_1, institution.id);
    expect(studentList.items).toHaveLength(1);
  });

  it("초대 코드가 틀리면 합류할 수 없고, 같은 코드로 다시 들어와도 사용 횟수가 늘지 않는다", async () => {
    const { institutions } = setup();
    const { classRow } = await setupClass(institutions);
    const { invite, code } = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    expect(invite.usedCount).toBe(0);
    await expect(
      institutions.joinClassWithInvite(STUDENT_1, { code: "틀린코드0000" }),
    ).rejects.toThrow("초대 코드를 찾을 수 없어요.");
    const first = await institutions.joinClassWithInvite(STUDENT_1, { code });
    expect(first.member.role).toBe("student");
    const again = await institutions.joinClassWithInvite(STUDENT_1, { code });
    expect(again.member.id).toBe(first.member.id);
    const invites = await institutions.listInvites(OWNER, classRow.id);
    expect(invites.items[0]?.usedCount).toBe(1);
  });

  it("반 관리자만 학생 일회용 초대를 한꺼번에 발급하고 목록에는 원문을 남기지 않는다", async () => {
    const { institutions, store } = setup();
    const { classRow } = await setupClass(institutions);
    for (const body of [{ count: 0 }, { count: 51 }, { count: 1.5 }, { count: "1" }, { count: 1, role: "instructor" }]) {
      await expect(institutions.createStudentInvites(OWNER, classRow.id, body)).rejects.toMatchObject({ status: 400 });
    }
    for (const actor of [undefined, STRANGER]) {
      await expect(institutions.createStudentInvites(actor, classRow.id, { count: 1 })).rejects.toMatchObject({ status: 403 });
    }
    expect(await store.listInvitesByClass(classRow.id)).toHaveLength(0);
    const { items } = await institutions.createStudentInvites(OWNER, classRow.id, { count: 5 });
    expect(new Set(items.map((it) => it.code)).size).toBe(5);
    const list = await institutions.listInvites(OWNER, classRow.id);
    expect(list.items).toHaveLength(5);
    for (const entry of items) {
      expect(entry.invite).toMatchObject({ maxUses: 1, usedCount: 0, role: "student" });
      expect(JSON.stringify(list)).not.toContain(entry.code);
      expect(JSON.stringify(await store.listInvitesByClass(classRow.id))).not.toContain(entry.code);
    }
    const [first, second] = items;
    if (!first || !second) throw new Error("학생 코드가 부족합니다.");
    const other = await setupClass(institutions);
    await expect(institutions.revokeInvite(OWNER, other.classRow.id, first.invite.id)).rejects.toMatchObject({ status: 404 });
    await expect(institutions.revokeInvite(STRANGER, classRow.id, first.invite.id)).rejects.toMatchObject({ status: 403 });
    const revoked = await institutions.revokeInvite(OWNER, classRow.id, first.invite.id);
    expect(revoked.invite.revokedAt).toBeTruthy();
    expect(await institutions.revokeInvite(OWNER, classRow.id, first.invite.id)).toEqual(revoked);
    await expect(institutions.joinClassWithInvite(STUDENT_1, first)).rejects.toMatchObject({ status: 409 });
    const joins = await Promise.allSettled([STUDENT_1, STUDENT_2].map((user) => institutions.joinClassWithInvite(user, second)));
    expect(joins.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await store.listClassMembers(classRow.id)).toHaveLength(1);
  });

  it("기관 관리자는 중복 수강생을 한 명으로 세고 취소된 장부 좌석과 다른 기관은 제외한다", async () => {
    const { institutions, licenses } = setup();
    const { institution, classRow } = await setupClass(institutions);
    const other = await setupClass(institutions);
    const second = await institutions.createClass(OWNER, institution.id, { name: "심화반" });
    for (const group of [classRow, second.class, other.classRow]) {
      const { code } = await institutions.createInvite(OWNER, group.id, { role: "student" });
      await institutions.joinClassWithInvite(STUDENT_1, { code });
      if (group.id !== second.class.id) await institutions.joinClassWithInvite(STUDENT_2, { code });
    }
    const teacher = await institutions.createInvite(OWNER, classRow.id, { role: "instructor" });
    await institutions.joinClassWithInvite(INSTRUCTOR, teacher);
    const entry = await licenses.recordLicense(OWNER, institution.id, { seats: 5, amountKrw: 20 });
    await licenses.recordLicense(OWNER, institution.id, { seats: 1, amountKrw: 0 });
    await licenses.voidLicense(OWNER, institution.id, entry.license.id);
    await licenses.recordLicense(OWNER, other.institution.id, { seats: 15, amountKrw: 10 });
    expect(await institutions.enrollment(OWNER, institution.id)).toEqual({
      institutionId: institution.id, students: 2, memberships: 3, recordedSeats: 1,
    });
    for (const actor of [undefined, STRANGER, INSTRUCTOR, STUDENT_1]) {
      await expect(institutions.enrollment(actor, institution.id)).rejects.toMatchObject({ status: 403 });
    }
  });

  it("학생 제외는 현재 반과 참여 세대에만 적용하고 재등록과 강사를 보호한다", async () => {
    const { institutions, store } = setup();
    const { institution, classRow } = await setupClass(institutions);
    const other = await setupClass(institutions);
    const student = await institutions.createInvite(OWNER, classRow.id, { role: "student" });
    const { member } = await institutions.joinClassWithInvite(STUDENT_1, student);
    const invite = await institutions.createInvite(OWNER, classRow.id, { role: "instructor" });
    const teacher = await institutions.joinClassWithInvite(INSTRUCTOR, invite);
    const body = { joinedAt: member.joinedAt, studentId: STUDENT_1 };
    const remove = (actor: string | undefined) => institutions.removeStudent(actor, classRow.id, member.id, body);
    for (const actor of [undefined, STRANGER, STUDENT_1]) {
      await expect(remove(actor)).rejects.toMatchObject({ status: 403 });
    }
    await expect(institutions.removeStudent(OWNER, classRow.id, member.id, { ...body, joinedAt: "?" }))
      .rejects.toMatchObject({ status: 400 });
    await expect(institutions.removeStudent(OWNER, other.classRow.id, member.id, body))
      .rejects.toMatchObject({ status: 409 });
    await expect(institutions.removeStudent(OWNER, classRow.id, teacher.member.id,
      { studentId: INSTRUCTOR, joinedAt: teacher.member.joinedAt })).rejects.toMatchObject({ status: 409 });
    const rows = await institutions.listClassMembers(INSTRUCTOR, classRow.id);
    expect(rows.items.filter((item) => item.canRemove).map((item) => item.id)).toEqual([member.id]);
    expect((await institutions.listClassMembers(STUDENT_1, classRow.id)).items.every((row) => !row.canRemove)).toBe(true);
    expect((await remove(INSTRUCTOR)).member.status).toBe("removed");
    expect(await institutions.enrollment(OWNER, institution.id)).toMatchObject({ students: 0, memberships: 0 });
    await expect(institutions.listClassMembers(STUDENT_1, classRow.id)).rejects.toMatchObject({ status: 403 });
    await institutions.joinClassWithInvite(STUDENT_1, student);
    await expect(remove(OWNER)).rejects.toMatchObject({ status: 409 });
    expect((await store.findClassMember(classRow.id, STUDENT_1))?.status).toBe("active");
  });

  it("만료·취소·횟수 소진된 초대 코드는 쓸 수 없다", async () => {
    const { store, institutions } = setup();
    const { classRow } = await setupClass(institutions);
    const expired = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    await store.updateInvite(expired.invite.id, {
      expiresAt: new Date(Date.now() - 1000),
    });
    await expect(
      institutions.joinClassWithInvite(STUDENT_1, { code: expired.code }),
    ).rejects.toThrow("만료된 초대 코드예요.");

    const revoked = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    await store.updateInvite(revoked.invite.id, { revokedAt: new Date() });
    await expect(
      institutions.joinClassWithInvite(STUDENT_1, { code: revoked.code }),
    ).rejects.toThrow("취소된 초대 코드예요.");

    const once = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
      maxUses: 1,
    });
    await institutions.joinClassWithInvite(STUDENT_1, { code: once.code });
    await expect(
      institutions.joinClassWithInvite(STUDENT_2, { code: once.code }),
    ).rejects.toThrow("사용 횟수를 다 쓴 초대 코드예요.");
  });

  it("과제 배포·제출·채점·수정 제출·통과가 5축 루브릭으로 이어진다", async () => {
    const { institutions, assignments } = setup();
    const { classRow } = await setupClass(institutions);
    const studentInvite = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    const instructorInvite = await institutions.createInvite(OWNER, classRow.id, {
      role: "instructor",
    });
    await institutions.joinClassWithInvite(STUDENT_1, {
      code: studentInvite.code,
    });
    await institutions.joinClassWithInvite(INSTRUCTOR, {
      code: instructorInvite.code,
    });

    // 학생은 과제를 배포할 수 없다.
    await expect(
      assignments.createAssignment(STUDENT_1, classRow.id, {
        title: "학생 과제",
        week: 1,
      }),
    ).rejects.toThrow("강사 또는 기관 관리자만 할 수 있어요.");

    const { assignment } = await assignments.createAssignment(
      INSTRUCTOR,
      classRow.id,
      {
        title: "3컷 콘티 완성",
        week: 1,
        lessonId: "lesson-1",
        dueDate: "2026-12-20",
        notes: "제출 조건을 확인하세요.",
      },
    );

    // 배포하면 학생에게 assigned 제출 행이 먼저 생긴다.
    const beforeSubmit = await assignments.listSubmissions(OWNER, assignment.id);
    expect(beforeSubmit.items).toHaveLength(1);
    expect(beforeSubmit.items[0]?.status).toBe("assigned");
    expect(beforeSubmit.items[0]?.studentId).toBe(STUDENT_1);

    // 아직 제출되지 않은 과제는 채점할 수 없다.
    const assignedId = beforeSubmit.items[0]?.id ?? "";
    await expect(
      assignments.gradeSubmission(INSTRUCTOR, assignedId, {
        scores: {
          "direction-composition": 5,
          "perspective-anatomy": 5,
          "lineart-pressure": 5,
          "balloon-readability": 5,
          "finish-polish": 5,
        },
        feedback: "좋아요.",
      }),
    ).rejects.toThrow("아직 제출되지 않은 과제는 채점할 수 없어요.");

    // 제출물 위치가 비어 있으면 제출할 수 없다.
    await expect(
      assignments.submitAssignment(STUDENT_1, assignment.id, { contentRef: "" }),
    ).rejects.toThrow("제출물 위치(링크·설명)를 입력해 주세요.");

    const submitted = await assignments.submitAssignment(STUDENT_1, assignment.id, {
      contentRef: "https://toonstudio.example/works/abc",
    });
    expect(submitted.submission.status).toBe("submitted");
    expect(submitted.submission.submittedAt).not.toBeNull();

    // 학생은 자기 제출만 본다. 강사는 전부 본다.
    const studentView = await assignments.listSubmissions(STUDENT_1, assignment.id);
    expect(studentView.items).toHaveLength(1);
    const instructorView = await assignments.listSubmissions(
      INSTRUCTOR,
      assignment.id,
    );
    expect(instructorView.items).toHaveLength(1);

    // 점수가 하나라도 빠지면 채점할 수 없다.
    await expect(
      assignments.gradeSubmission(INSTRUCTOR, submitted.submission.id, {
        scores: {
          "direction-composition": 5,
          "perspective-anatomy": 5,
          "lineart-pressure": 5,
          "balloon-readability": 5,
        },
        feedback: "좋아요.",
      }),
    ).rejects.toThrow("5축 점수는 각 1–5점 정수로 모두 입력해야 해요.");

    // 학생은 채점할 수 없다.
    await expect(
      assignments.gradeSubmission(STUDENT_1, submitted.submission.id, {
        scores: {
          "direction-composition": 5,
          "perspective-anatomy": 5,
          "lineart-pressure": 5,
          "balloon-readability": 5,
          "finish-polish": 5,
        },
        feedback: "자기 채점",
      }),
    ).rejects.toThrow("강사 또는 기관 관리자만 할 수 있어요.");

    const graded = await assignments.gradeSubmission(
      INSTRUCTOR,
      submitted.submission.id,
      {
        scores: {
          "direction-composition": 5,
          "perspective-anatomy": 5,
          "lineart-pressure": 5,
          "balloon-readability": 5,
          "finish-polish": 4,
        },
        feedback: "말풍선 여백만 다듬으면 돼요.",
      },
    );
    expect(graded.submission.status).toBe("critiqued");
    expect(graded.submission.grade?.totalScore).toBe(24);
    expect(graded.submission.grade?.grade).toBe("S");
    expect(graded.submission.grade?.feedback).toBe(
      "말풍선 여백만 다듬으면 돼요.",
    );

    // 피드백 뒤 다시 제출하면 revised가 된다.
    const revised = await assignments.submitAssignment(STUDENT_1, assignment.id, {
      contentRef: "https://toonstudio.example/works/abc-v2",
    });
    expect(revised.submission.status).toBe("revised");

    // 채점 전에는 통과 처리할 수 없다 (이미 critiqued/revised인 제출은 가능).
    const passed = await assignments.markSubmissionPassed(
      INSTRUCTOR,
      revised.submission.id,
    );
    expect(passed.submission.status).toBe("passed");
    await expect(
      assignments.markSubmissionPassed(INSTRUCTOR, revised.submission.id),
    ).rejects.toThrow("이미 통과 처리된 제출이에요.");
    await expect(
      assignments.submitAssignment(STUDENT_1, assignment.id, {
        contentRef: "https://toonstudio.example/works/abc-v3",
      }),
    ).rejects.toThrow("이미 통과한 과제는 다시 제출할 수 없어요.");
  });

  it("합류한 학생은 내가 속한 반 목록에서 반을 다시 찾을 수 있다", async () => {
    const { institutions } = setup();
    const { classRow } = await setupClass(institutions);
    const { code } = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    const before = await institutions.listMyClasses(STUDENT_1);
    expect(before.items).toHaveLength(0);
    await institutions.joinClassWithInvite(STUDENT_1, { code });
    const after = await institutions.listMyClasses(STUDENT_1);
    expect(after.items).toHaveLength(1);
    expect(after.items[0]?.class.id).toBe(classRow.id);
    expect(after.items[0]?.institutionName).toBe("서울 만화 학원");
    expect(after.items[0]?.role).toBe("student");
  });

  it("수업 계획은 강사가 서버에 저장하고 학생은 읽을 수 있으며, 저장할 때마다 revision이 오른다", async () => {
    const { institutions, licenses } = setup();
    const { classRow } = await setupClass(institutions);
    const studentInvite = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    const instructorInvite = await institutions.createInvite(OWNER, classRow.id, {
      role: "instructor",
    });
    await institutions.joinClassWithInvite(STUDENT_1, {
      code: studentInvite.code,
    });
    await institutions.joinClassWithInvite(INSTRUCTOR, {
      code: instructorInvite.code,
    });

    const empty = await licenses.getLessonPlan(STUDENT_1, classRow.id);
    expect(empty.plan).toBeNull();

    // 학생은 수업 계획을 저장할 수 없다.
    await expect(
      licenses.saveLessonPlan(STUDENT_1, classRow.id, {
        document: validPlanDocument(),
      }),
    ).rejects.toThrow("강사 또는 기관 관리자만 할 수 있어요.");

    // 올바르지 않은 문서는 저장할 수 없다.
    await expect(
      licenses.saveLessonPlan(INSTRUCTOR, classRow.id, {
        document: { ...validPlanDocument(), version: 2 },
      }),
    ).rejects.toThrow("지원하지 않는 수업 계획 버전이에요.");

    const first = await licenses.saveLessonPlan(INSTRUCTOR, classRow.id, {
      document: validPlanDocument(),
    });
    expect(first.plan.revision).toBe(1);
    expect(first.plan.name).toBe("웹툰 기초반");

    const read = await licenses.getLessonPlan(STUDENT_1, classRow.id);
    expect(read.plan?.revision).toBe(1);
    expect(
      (read.plan?.document as { name?: unknown } | null)?.name,
    ).toBe("웹툰 기초반");

    const second = await licenses.saveLessonPlan(INSTRUCTOR, classRow.id, {
      document: { ...validPlanDocument(), name: "웹툰 기초반 2기" },
    });
    expect(second.plan.revision).toBe(2);
    expect(second.plan.name).toBe("웹툰 기초반 2기");
  });

  it("기관 일괄 이용권은 장부 기록만 하고, 소유자만 기록·조회·취소할 수 있다", async () => {
    const { institutions, licenses } = setup();
    const { institution } = await setupClass(institutions);

    await expect(
      licenses.recordLicense(STRANGER, institution.id, {
        seats: 30,
        amountKrw: 990_000,
      }),
    ).rejects.toThrow("기관 관리자만 할 수 있어요.");

    await expect(
      licenses.recordLicense(OWNER, institution.id, {
        seats: 0,
        amountKrw: 990_000,
      }),
    ).rejects.toThrow("이용권 좌석은 1–10000석 사이여야 해요.");

    const { license } = await licenses.recordLicense(OWNER, institution.id, {
      seats: 30,
      amountKrw: 990_000,
      note: "2026년 2학기 일괄 이용권 (실결제 아님, 장부 기록)",
    });
    expect(license.status).toBe("recorded");
    expect(license.currency).toBe("KRW");

    const mine = await licenses.listLicenses(OWNER, institution.id);
    expect(mine.items).toHaveLength(1);

    await expect(
      licenses.listLicenses(STRANGER, institution.id),
    ).rejects.toThrow("기관 관리자만 할 수 있어요.");

    const voided = await licenses.voidLicense(
      OWNER,
      institution.id,
      license.id,
    );
    expect(voided.license.status).toBe("voided");
    await expect(
      licenses.voidLicense(OWNER, institution.id, license.id),
    ).rejects.toThrow("이미 취소된 이용권 기록이에요.");
  });

  it("플랫폼 관리자만 전체 이용권 장부를 볼 수 있다", async () => {
    const { institutions, licenses } = setup();
    const { institution } = await setupClass(institutions);
    await licenses.recordLicense(OWNER, institution.id, {
      seats: 10,
      amountKrw: 100_000,
    });
    await expect(licenses.listAdminLicenses(OWNER, "50")).rejects.toThrow(
      "관리자만 볼 수 있어요.",
    );
    const adminList = await licenses.listAdminLicenses(ADMIN, "50");
    expect(adminList.items).toHaveLength(1);
    expect(adminList.items[0]?.institutionId).toBe(institution.id);
  });
});
