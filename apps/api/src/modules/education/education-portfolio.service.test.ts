import { describe, expect, it } from "vitest";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationInstitutionService } from "./education-institution.service";
import { EducationPortfolioService } from "./education-portfolio.service";
import { InMemoryEducationStore } from "./education.store.memory";
import type { EducationAdminAccess } from "./education.store";

const OWNER = "44444444-4444-4444-8444-444444444444";
const INSTRUCTOR = "33333333-3333-4333-8333-333333333333";
const STUDENT_1 = "11111111-1111-4111-8111-111111111111";
const STUDENT_2 = "22222222-2222-4222-8222-222222222222";
const STRANGER = "55555555-5555-4555-8555-555555555555";

const adminAccess: EducationAdminAccess = {
  async isAdmin() {
    return false;
  },
};

function setup() {
  const store = new InMemoryEducationStore();
  const institutions = new EducationInstitutionService(store, adminAccess);
  const assignments = new EducationAssignmentService(store, adminAccess);
  const portfolio = new EducationPortfolioService(store, adminAccess);
  return { store, institutions, assignments, portfolio };
}

async function setupClassWithStudents(
  institutions: EducationInstitutionService,
) {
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

async function joinAs(
  store: InMemoryEducationStore,
  classId: string,
  userId: string,
  role: "instructor" | "student",
) {
  await store.createClassMember({
    id: `member-${classId}-${userId}`,
    classId,
    userId,
    role,
    status: "active",
    joinedAt: new Date(),
  });
}

async function waitForReady(
  portfolio: EducationPortfolioService,
  userId: string,
  exportId: string,
): Promise<string> {
  const deadline = Date.now() + 2000;
  for (;;) {
    const { export: current } = await portfolio.getExport(userId, exportId);
    if (current.status !== "pending") return current.status;
    if (Date.now() > deadline) return current.status;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("교육 포트폴리오 내보내기 서비스", () => {
  it("학생은 자기 포트폴리오를 요청하고 ready가 되면 ZIP을 내려받을 수 있다", async () => {
    const { store, institutions, assignments, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, INSTRUCTOR, "instructor");
    await joinAs(store, classRow.id, STUDENT_1, "student");
    const { assignment } = await assignments.createAssignment(
      INSTRUCTOR,
      classRow.id,
      { title: "3컷 콘티 완성", week: 1 },
    );
    await assignments.submitAssignment(STUDENT_1, assignment.id, {
      contentRef: "https://toonstudio.cloud/studio/work-1",
    });
    const submission = (
      await assignments.listSubmissions(INSTRUCTOR, assignment.id)
    ).items[0];
    if (!submission) throw new Error("test submission missing");
    await assignments.gradeSubmission(INSTRUCTOR, submission.id, {
      scores: {
        "direction-composition": 4,
        "perspective-anatomy": 4,
        "lineart-pressure": 3,
        "balloon-readability": 5,
        "finish-polish": 4,
      },
      feedback: "연출이 안정적이에요.",
    });

    const { export: job } = await portfolio.requestExport(
      STUDENT_1,
      classRow.id,
      { kind: "personal" },
    );
    expect(job.status).toBe("pending");
    expect(await waitForReady(portfolio, STUDENT_1, job.id)).toBe("ready");
    const { export: ready } = await portfolio.getExport(STUDENT_1, job.id);
    expect(ready.fileSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(ready.fileSizeBytes).toBeGreaterThan(0);
    expect(ready.expiresAt).not.toBeNull();

    const download = await portfolio.downloadExport(STUDENT_1, job.id);
    expect(download.fileName).toMatch(
      /^toonstudio-portfolio-personal-\d{12}\.zip$/u,
    );
    expect(download.bytes.subarray(0, 4)).toEqual(
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    );
    expect(download.sha256).toBe(ready.fileSha256);
    const text = download.bytes.toString("utf8");
    expect(text).toContain("portfolio.json");
    expect(text).toContain("3컷 콘티 완성");
    expect(text).toContain("연출이 안정적이에요.");
    expect(text).toContain("연출 · 구성");
  });

  it("강사는 반 전체 포트폴리오를 요청하면 학생별 폴더가 들어간 ZIP을 받는다", async () => {
    const { store, institutions, assignments, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, INSTRUCTOR, "instructor");
    await joinAs(store, classRow.id, STUDENT_1, "student");
    await joinAs(store, classRow.id, STUDENT_2, "student");
    const { assignment } = await assignments.createAssignment(
      INSTRUCTOR,
      classRow.id,
      { title: "3컷 콘티 완성", week: 2 },
    );
    await assignments.submitAssignment(STUDENT_1, assignment.id, {
      contentRef: "https://toonstudio.cloud/studio/work-1",
    });

    const { export: job } = await portfolio.requestExport(
      INSTRUCTOR,
      classRow.id,
      { kind: "class" },
    );
    expect(await waitForReady(portfolio, INSTRUCTOR, job.id)).toBe("ready");
    const download = await portfolio.downloadExport(INSTRUCTOR, job.id);
    const text = download.bytes.toString("utf8");
    expect(text).toContain("manifest.json");
    expect(text).toContain("README.md");
    expect(text).toContain(`students/${STUDENT_1}/portfolio.json`);
    expect(text).toContain(`students/${STUDENT_2}/portfolio.json`);
    expect(text).toContain("3컷 콘티 완성");
  });

  it("학생은 다른 학생의 포트폴리오를 요청할 수 없고 반 전체도 요청할 수 없다", async () => {
    const { store, institutions, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, STUDENT_1, "student");
    await joinAs(store, classRow.id, STUDENT_2, "student");
    await expect(
      portfolio.requestExport(STUDENT_1, classRow.id, {
        kind: "personal",
        studentId: STUDENT_2,
      }),
    ).rejects.toThrow("다른 학습자의 포트폴리오");
    await expect(
      portfolio.requestExport(STUDENT_1, classRow.id, { kind: "class" }),
    ).rejects.toThrow("강사 또는 기관 관리자만");
  });

  it("외부인은 내보내기를 요청·조회·다운로드할 수 없다", async () => {
    const { store, institutions, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, STUDENT_1, "student");
    await expect(
      portfolio.requestExport(STRANGER, classRow.id, { kind: "personal" }),
    ).rejects.toThrow("이 반의 구성원만");
    const { export: job } = await portfolio.requestExport(
      STUDENT_1,
      classRow.id,
      { kind: "personal" },
    );
    await expect(portfolio.getExport(STRANGER, job.id)).rejects.toThrow(
      "이 반의 구성원만",
    );
    await expect(portfolio.downloadExport(STRANGER, job.id)).rejects.toThrow(
      "이 반의 구성원만",
    );
  });

  it("없는 과제·뒤바뀐 주차·잘못된 종류는 거부한다", async () => {
    const { store, institutions, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, INSTRUCTOR, "instructor");
    await joinAs(store, classRow.id, STUDENT_1, "student");
    await expect(
      portfolio.requestExport(STUDENT_1, classRow.id, {
        kind: "personal",
        assignmentIds: ["no-such-assignment"],
      }),
    ).rejects.toThrow("반에 없는 과제");
    await expect(
      portfolio.requestExport(STUDENT_1, classRow.id, {
        kind: "personal",
        fromWeek: 5,
        toWeek: 2,
      }),
    ).rejects.toThrow("시작 주차가 끝 주차보다 늦어요");
    await expect(
      portfolio.requestExport(STUDENT_1, classRow.id, { kind: "whole" }),
    ).rejects.toThrow("personal 또는 class");
    await expect(
      portfolio.requestExport(INSTRUCTOR, classRow.id, {
        kind: "class",
        studentId: STUDENT_1,
      }),
    ).rejects.toThrow("학습자를 지정하지 않아요");
  });

  it("주차 범위로 과제를 골라 내보낼 수 있다", async () => {
    const { store, institutions, assignments, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, INSTRUCTOR, "instructor");
    await joinAs(store, classRow.id, STUDENT_1, "student");
    await assignments.createAssignment(INSTRUCTOR, classRow.id, {
      title: "1주차 과제",
      week: 1,
    });
    await assignments.createAssignment(INSTRUCTOR, classRow.id, {
      title: "3주차 과제",
      week: 3,
    });
    const { export: job } = await portfolio.requestExport(
      STUDENT_1,
      classRow.id,
      { kind: "personal", fromWeek: 3, toWeek: 3 },
    );
    expect(await waitForReady(portfolio, STUDENT_1, job.id)).toBe("ready");
    const download = await portfolio.downloadExport(STUDENT_1, job.id);
    const text = download.bytes.toString("utf8");
    expect(text).toContain("3주차 과제");
    expect(text).not.toContain("1주차 과제");
  });

  it("학생은 자기 내보내기 기록만 보고, 강사는 반 기록을 전부 본다", async () => {
    const { store, institutions, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, INSTRUCTOR, "instructor");
    await joinAs(store, classRow.id, STUDENT_1, "student");
    await joinAs(store, classRow.id, STUDENT_2, "student");
    await portfolio.requestExport(STUDENT_1, classRow.id, {
      kind: "personal",
    });
    await portfolio.requestExport(STUDENT_2, classRow.id, {
      kind: "personal",
    });
    const mine = await portfolio.listExports(STUDENT_1, classRow.id);
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0]?.studentId).toBe(STUDENT_1);
    const all = await portfolio.listExports(INSTRUCTOR, classRow.id);
    expect(all.items).toHaveLength(2);
  });

  it("아직 만드는 중인 내보내기는 다운로드할 수 없다", async () => {
    const { store, institutions, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, STUDENT_1, "student");
    const job = await store.createPortfolioExport({
      id: "export-pending-1",
      classId: classRow.id,
      studentId: STUDENT_1,
      requestedBy: STUDENT_1,
      kind: "personal",
      assignmentIds: null,
      fromWeek: null,
      toWeek: null,
      status: "pending",
      fileSha256: null,
      fileSizeBytes: null,
      fileBytes: null,
      error: "",
      expiresAt: null,
    });
    await expect(portfolio.downloadExport(STUDENT_1, job.id)).rejects.toThrow(
      "아직 만드는 중이에요",
    );
  });

  it("기한이 지난 내보내기는 만료 처리되고 다운로드할 수 없다", async () => {
    const { store, institutions, portfolio } = setup();
    const { classRow } = await setupClassWithStudents(institutions);
    await joinAs(store, classRow.id, STUDENT_1, "student");
    const job = await store.createPortfolioExport({
      id: "export-expired-1",
      classId: classRow.id,
      studentId: STUDENT_1,
      requestedBy: STUDENT_1,
      kind: "personal",
      assignmentIds: null,
      fromWeek: null,
      toWeek: null,
      status: "ready",
      fileSha256: "0".repeat(64),
      fileSizeBytes: 10,
      fileBytes: Buffer.from("0123456789", "utf8"),
      error: "",
      expiresAt: new Date(Date.now() - 1000),
    });
    await expect(portfolio.downloadExport(STUDENT_1, job.id)).rejects.toThrow(
      "다운로드 기한(24시간)이 지났어요",
    );
    const { export: after } = await portfolio.getExport(STUDENT_1, job.id);
    expect(after.status).toBe("expired");
  });

  it("없는 내보내기는 찾을 수 없다", async () => {
    const { portfolio } = setup();
    await expect(
      portfolio.getExport(STUDENT_1, "no-such-export"),
    ).rejects.toThrow("내보내기를 찾을 수 없어요");
  });
});
