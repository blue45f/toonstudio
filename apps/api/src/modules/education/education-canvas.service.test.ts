import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EducationAssignmentService } from "./education-assignment.service";
import { EducationCanvasService } from "./education-canvas.service";
import { EducationInstitutionService } from "./education-institution.service";
import { InMemoryEducationStore } from "./education.store.memory";
import type { EducationAdminAccess } from "./education.store";

const OWNER = "owner-1";
const INSTRUCTOR = "instructor-1";
const STUDENT_1 = "student-1";
const STRANGER = "stranger-1";

const TEST_KEY_BASE64 = Buffer.alloc(32, 7).toString("base64");

const adminAccess: EducationAdminAccess = {
  async isAdmin() {
    return false;
  },
};

function canvasOkResponse() {
  return new Response(
    JSON.stringify({
      id: 56,
      submission_comments: [{ id: 789, comment: "[ToonStudio 피드백]" }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function setup(fetchImpl?: typeof fetch) {
  const store = new InMemoryEducationStore();
  const institutions = new EducationInstitutionService(store, adminAccess);
  const assignments = new EducationAssignmentService(store, adminAccess);
  const canvas = new EducationCanvasService(store, adminAccess, fetchImpl);
  return { store, institutions, assignments, canvas };
}

async function setupGradedSubmission(
  institutions: EducationInstitutionService,
  assignments: EducationAssignmentService,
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
  const instructorInvite = await institutions.createInvite(OWNER, classRow.id, {
    role: "instructor",
  });
  await institutions.joinClassWithInvite(INSTRUCTOR, {
    code: instructorInvite.code,
  });
  const studentInvite = await institutions.createInvite(OWNER, classRow.id, {
    role: "student",
  });
  await institutions.joinClassWithInvite(STUDENT_1, {
    code: studentInvite.code,
  });
  const { assignment } = await assignments.createAssignment(OWNER, classRow.id, {
    title: "1주차 콘티",
    week: 1,
    dueDate: "2026-12-10",
  });
  await assignments.submitAssignment(STUDENT_1, assignment.id, {
    contentRef: "https://toonstudio.example/works/1",
  });
  const { items } = await assignments.listSubmissions(
    INSTRUCTOR,
    assignment.id,
  );
  const submission = items.find((row) => row.studentId === STUDENT_1);
  if (!submission) throw new Error("test setup failed: submission not found");
  await assignments.gradeSubmission(INSTRUCTOR, submission.id, {
    scores: {
      "direction-composition": 4,
      "perspective-anatomy": 4,
      "lineart-pressure": 5,
      "balloon-readability": 4,
      "finish-polish": 4,
    },
    feedback: "컷 간 여백을 더 넓혀 보세요.",
  });
  return { institution, classRow, assignment, submission };
}

const CANVAS_IDS = {
  canvasCourseId: "12",
  canvasAssignmentId: "34",
  canvasUserId: "56",
};

describe("교육 Canvas 피드백 연동 서비스", () => {
  beforeEach(() => {
    process.env.EDUCATION_CANVAS_ENCRYPTION_KEY = TEST_KEY_BASE64;
  });

  afterEach(() => {
    delete process.env.EDUCATION_CANVAS_ENCRYPTION_KEY;
  });

  it("기관 소유자가 아니면 Canvas 연결을 등록할 수 없다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await expect(
      canvas.connectCanvas(STRANGER, institution.id, {
        canvasBaseUrl: "https://school.instructure.com",
        apiToken: "token-1",
      }),
    ).rejects.toThrow("기관 관리자만 할 수 있어요.");
  });

  it("http 주소는 Canvas 연결로 등록할 수 없다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await expect(
      canvas.connectCanvas(OWNER, institution.id, {
        canvasBaseUrl: "http://school.instructure.com",
        apiToken: "token-1",
      }),
    ).rejects.toThrow("Canvas 주소는 https 호스트만");
  });

  it("연결을 등록하면 토큰은 노출되지 않고 주소·상태만 보인다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    const { connection } = await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "secret-token-1",
    });
    expect(connection.canvasBaseUrl).toBe("https://school.instructure.com");
    expect(connection.status).toBe("active");
    expect(JSON.stringify(connection)).not.toContain("secret-token-1");
    const read = await canvas.getCanvasConnection(OWNER, institution.id);
    expect(read.connection?.canvasBaseUrl).toBe(
      "https://school.instructure.com",
    );
    expect(JSON.stringify(read)).not.toContain("secret-token-1");
  });

  it("다시 등록하면 토큰·주소가 갱신된다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    const { connection } = await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://other.instructure.com",
      apiToken: "token-2",
    });
    expect(connection.canvasBaseUrl).toBe("https://other.instructure.com");
    expect(connection.status).toBe("active");
  });

  it("강사는 연결 상태를 볼 수 있고 학생은 볼 수 없다", async () => {
    const { institutions, assignments, canvas } = setup();
    const { institution } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    const read = await canvas.getCanvasConnection(INSTRUCTOR, institution.id);
    expect(read.connection).not.toBeNull();
    await expect(
      canvas.getCanvasConnection(STUDENT_1, institution.id),
    ).rejects.toThrow("Canvas 연결을 찾을 수 없어요.");
  });

  it("암호화 키가 없으면 연결 등록이 안 된다", async () => {
    delete process.env.EDUCATION_CANVAS_ENCRYPTION_KEY;
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await expect(
      canvas.connectCanvas(OWNER, institution.id, {
        canvasBaseUrl: "https://school.instructure.com",
        apiToken: "token-1",
      }),
    ).rejects.toThrow("EDUCATION_CANVAS_ENCRYPTION_KEY");
  });

  it("채점 기록이 없으면 Canvas 전송을 거부한다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    const { class: classRow } = await institutions.createClass(
      OWNER,
      institution.id,
      { name: "웹툰 기초 1반", templateId: "webtoon-foundation" },
    );
    const studentInvite = await institutions.createInvite(OWNER, classRow.id, {
      role: "student",
    });
    await institutions.joinClassWithInvite(STUDENT_1, {
      code: studentInvite.code,
    });
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    const { assignment } = await assignments.createAssignment(
      OWNER,
      classRow.id,
      { title: "1주차 콘티", week: 1, dueDate: "2026-12-10" },
    );
    await assignments.submitAssignment(STUDENT_1, assignment.id, {
      contentRef: "https://toonstudio.example/works/1",
    });
    // 기관 소유자는 강사와 같은 권한으로 제출을 보고 Canvas 전송을 할 수 있다.
    const ownerItems = await assignments.listSubmissions(OWNER, assignment.id);
    const submission = ownerItems.items.find(
      (row) => row.studentId === STUDENT_1,
    );
    expect(submission).toBeDefined();
    if (!submission) return;
    await expect(
      canvas.sendCanvasFeedback(OWNER, submission.id, CANVAS_IDS),
    ).rejects.toThrow("채점 기록이 없는 제출이에요.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("채점된 피드백을 Canvas에 보내고 전송 기록이 남는다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    const { delivery } = await canvas.sendCanvasFeedback(
      INSTRUCTOR,
      submission.id,
      CANVAS_IDS,
    );
    expect(delivery.status).toBe("sent");
    expect(delivery.canvasCommentId).toBe("789");
    expect(delivery.canvasCourseId).toBe("12");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit & { body: URLSearchParams },
    ];
    expect(url).toBe(
      "https://school.instructure.com/api/v1/courses/12/assignments/34/submissions/56",
    );
    expect(init.body.get("comment[text_comment]")).toContain(
      "[ToonStudio 피드백] 등급 A · 합계 21/25점",
    );
    expect(init.body.get("comment[text_comment]")).toContain(
      "컷 간 여백을 더 넓혀 보세요.",
    );
    expect(init.body.toString()).not.toContain("token-1");
    const { items } = await canvas.listCanvasDeliveries(
      INSTRUCTOR,
      submission.id,
    );
    expect(items).toHaveLength(1);
    expect(items[0]?.status).toBe("sent");
  });

  it("같은 내용의 피드백은 두 번 보내지 않는다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS);
    await expect(
      canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS),
    ).rejects.toThrow("이미 Canvas에 전송한 피드백이에요.");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("재채점하면 바뀐 내용으로 다시 보낼 수 있다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS);
    await assignments.gradeSubmission(INSTRUCTOR, submission.id, {
      scores: {
        "direction-composition": 5,
        "perspective-anatomy": 5,
        "lineart-pressure": 5,
        "balloon-readability": 5,
        "finish-polish": 5,
      },
      feedback: "완벽해요.",
    });
    const { delivery } = await canvas.sendCanvasFeedback(
      INSTRUCTOR,
      submission.id,
      CANVAS_IDS,
    );
    expect(delivery.status).toBe("sent");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("Canvas 식별자가 없으면 전송을 거부한다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await expect(
      canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, {
        canvasCourseId: "12",
      }),
    ).rejects.toThrow("Canvas 과정·과제·사용자 식별자가 없어요.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("Canvas 연결이 없으면 전송을 거부한다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await expect(
      canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS),
    ).rejects.toThrow("Canvas 연동이 설정되지 않았어요.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("학생은 Canvas 전송을 할 수 없다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await expect(
      canvas.sendCanvasFeedback(STUDENT_1, submission.id, CANVAS_IDS),
    ).rejects.toThrow("강사 또는 기관 관리자만 할 수 있어요.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("Canvas가 거절하면 실패 기록이 남고 다시 보낼 수 있다", async () => {
    const fetchImpl = vi
      .fn(async () => canvasOkResponse())
      .mockImplementationOnce(
        async () => new Response("not found", { status: 404 }),
      );
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await expect(
      canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS),
    ).rejects.toThrow("Canvas가 요청을 거절했어요.");
    const failed = await canvas.listCanvasDeliveries(INSTRUCTOR, submission.id);
    expect(failed.items).toHaveLength(1);
    expect(failed.items[0]?.status).toBe("failed");
    expect(failed.items[0]?.errorMessage).toContain("HTTP 404");
    const { delivery } = await canvas.sendCanvasFeedback(
      INSTRUCTOR,
      submission.id,
      CANVAS_IDS,
    );
    expect(delivery.status).toBe("sent");
  });

describe("교육 Canvas 루브릭 매핑", () => {
  beforeEach(() => {
    process.env.EDUCATION_CANVAS_ENCRYPTION_KEY = TEST_KEY_BASE64;
  });

  afterEach(() => {
    delete process.env.EDUCATION_CANVAS_ENCRYPTION_KEY;
  });

  const MAPPING_BODY = {
    canvasCourseId: "12",
    canvasAssignmentId: "34",
    mappings: [
      {
        axis: "direction-composition",
        criterionId: "crit-1",
        pointsPossible: 5,
      },
      {
        axis: "perspective-anatomy",
        criterionId: "crit-2",
        pointsPossible: 10,
      },
    ],
  };

  it("기관 소유자가 루브릭 매핑을 저장하고 조회할 수 있다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    const { mappings } = await canvas.setCanvasRubricMappings(
      OWNER,
      institution.id,
      MAPPING_BODY,
    );
    expect(mappings).toHaveLength(2);
    expect(mappings[0]).toMatchObject({
      axis: "direction-composition",
      criterionId: "crit-1",
      pointsPossible: 5,
    });
    expect(mappings[1]).toMatchObject({
      axis: "perspective-anatomy",
      criterionId: "crit-2",
      pointsPossible: 10,
    });
    const listed = await canvas.listCanvasRubricMappings(
      OWNER,
      institution.id,
      "12",
      "34",
    );
    expect(listed.mappings).toHaveLength(2);
    expect(listed.mappings.map((row) => row.axis)).toEqual([
      "direction-composition",
      "perspective-anatomy",
    ]);
  });

  it("같은 축을 다시 저장하면 기준 식별자·만점이 갱신된다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await canvas.setCanvasRubricMappings(OWNER, institution.id, MAPPING_BODY);
    const { mappings } = await canvas.setCanvasRubricMappings(
      OWNER,
      institution.id,
      {
        canvasCourseId: "12",
        canvasAssignmentId: "34",
        mappings: [
          {
            axis: "direction-composition",
            criterionId: "crit-9",
            pointsPossible: 10,
          },
        ],
      },
    );
    expect(mappings).toHaveLength(1);
    expect(mappings[0]).toMatchObject({
      axis: "direction-composition",
      criterionId: "crit-9",
      pointsPossible: 10,
    });
    const listed = await canvas.listCanvasRubricMappings(
      OWNER,
      institution.id,
      "12",
      "34",
    );
    expect(listed.mappings).toHaveLength(2);
  });

  it("기준 식별자를 비우면 해당 축 매핑이 지워진다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await canvas.setCanvasRubricMappings(OWNER, institution.id, MAPPING_BODY);
    await canvas.setCanvasRubricMappings(OWNER, institution.id, {
      canvasCourseId: "12",
      canvasAssignmentId: "34",
      mappings: [{ axis: "direction-composition", criterionId: "" }],
    });
    const listed = await canvas.listCanvasRubricMappings(
      OWNER,
      institution.id,
      "12",
      "34",
    );
    expect(listed.mappings).toHaveLength(1);
    expect(listed.mappings[0]?.axis).toBe("perspective-anatomy");
  });

  it("학생은 루브릭 매핑을 관리할 수 없다", async () => {
    const { institutions, assignments, canvas } = setup();
    const { institution } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await expect(
      canvas.setCanvasRubricMappings(STUDENT_1, institution.id, MAPPING_BODY),
    ).rejects.toThrow("Canvas 연결을 찾을 수 없어요.");
    await expect(
      canvas.listCanvasRubricMappings(STUDENT_1, institution.id, "12", "34"),
    ).rejects.toThrow("Canvas 연결을 찾을 수 없어요.");
  });

  it("잘못된 축·기준 식별자·만점은 거부한다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    await expect(
      canvas.setCanvasRubricMappings(OWNER, institution.id, {
        canvasCourseId: "12",
        canvasAssignmentId: "34",
        mappings: [{ axis: "unknown-axis", criterionId: "crit-1" }],
      }),
    ).rejects.toThrow("루브릭 축이 올바르지 않거나 중복됐어요.");
    await expect(
      canvas.setCanvasRubricMappings(OWNER, institution.id, {
        canvasCourseId: "12",
        canvasAssignmentId: "34",
        mappings: [
          { axis: "direction-composition", criterionId: "a b" },
        ],
      }),
    ).rejects.toThrow("Canvas 기준 식별자는 공백 없는 문자열로 입력해 주세요.");
    await expect(
      canvas.setCanvasRubricMappings(OWNER, institution.id, {
        canvasCourseId: "12",
        canvasAssignmentId: "34",
        mappings: [
          {
            axis: "direction-composition",
            criterionId: "crit-1",
            pointsPossible: 0,
          },
        ],
      }),
    ).rejects.toThrow("기준 만점은 0.5~100 사이의 숫자로 입력해 주세요.");
    await expect(
      canvas.setCanvasRubricMappings(OWNER, institution.id, {
        canvasCourseId: "abc",
        canvasAssignmentId: "34",
        mappings: [
          { axis: "direction-composition", criterionId: "crit-1" },
        ],
      }),
    ).rejects.toThrow("Canvas 과정·과제 식별자는 숫자여야 해요.");
  });

  it("매핑을 삭제할 수 있고 다른 기관 매핑은 지울 수 없다", async () => {
    const { institutions, canvas } = setup();
    const { institution } = await institutions.createInstitution(OWNER, {
      name: "서울 만화 학원",
      kind: "academy",
    });
    const { institution: other } = await institutions.createInstitution(
      OWNER,
      { name: "부산 만화 학원", kind: "academy" },
    );
    const { mappings } = await canvas.setCanvasRubricMappings(
      OWNER,
      institution.id,
      MAPPING_BODY,
    );
    const target = mappings[0];
    if (!target) throw new Error("test setup failed: mapping not found");
    await expect(
      canvas.deleteCanvasRubricMapping(OWNER, other.id, target.id),
    ).rejects.toThrow("Canvas 루브릭 매핑을 찾을 수 없어요.");
    const { deleted } = await canvas.deleteCanvasRubricMapping(
      OWNER,
      institution.id,
      target.id,
    );
    expect(deleted).toBe(true);
    const listed = await canvas.listCanvasRubricMappings(
      OWNER,
      institution.id,
      "12",
      "34",
    );
    expect(listed.mappings).toHaveLength(1);
  });

  it("매핑이 있으면 코멘트와 rubric_assessment를 같은 호출로 보낸다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await canvas.setCanvasRubricMappings(OWNER, institution.id, MAPPING_BODY);
    const { delivery } = await canvas.sendCanvasFeedback(
      INSTRUCTOR,
      submission.id,
      CANVAS_IDS,
    );
    expect(delivery.status).toBe("sent");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [, init] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit & { body: URLSearchParams },
    ];
    expect(init.body.get("comment[text_comment]")).toContain(
      "[ToonStudio 피드백] 등급 A · 합계 21/25점",
    );
    expect(init.body.get("rubric_assessment[crit-1][points]")).toBe("4");
    expect(init.body.get("rubric_assessment[crit-1][comments]")).toBe(
      "연출 · 구성 4/5",
    );
    // 만점 10인 기준은 4/5점을 8점으로 환산한다.
    expect(init.body.get("rubric_assessment[crit-2][points]")).toBe("8");
    expect(init.body.get("rubric_assessment[crit-2][comments]")).toBe(
      "투시 · 인체 4/5",
    );
    // 매핑되지 않은 축은 보내지 않는다.
    expect(init.body.toString()).not.toContain("finish-polish");
  });

  it("매핑이 없으면 코멘트만 보낸다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS);
    const [, init] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit & { body: URLSearchParams },
    ];
    expect(init.body.toString()).not.toContain("rubric_assessment");
  });

  it("매핑을 바꾼 뒤에는 같은 채점을 다시 보낼 수 있다", async () => {
    const fetchImpl = vi.fn(async () => canvasOkResponse());
    const { institutions, assignments, canvas } = setup(
      fetchImpl as unknown as typeof fetch,
    );
    const { institution, submission } = await setupGradedSubmission(
      institutions,
      assignments,
    );
    await canvas.connectCanvas(OWNER, institution.id, {
      canvasBaseUrl: "https://school.instructure.com",
      apiToken: "token-1",
    });
    await canvas.sendCanvasFeedback(INSTRUCTOR, submission.id, CANVAS_IDS);
    await canvas.setCanvasRubricMappings(OWNER, institution.id, MAPPING_BODY);
    const { delivery } = await canvas.sendCanvasFeedback(
      INSTRUCTOR,
      submission.id,
      CANVAS_IDS,
    );
    expect(delivery.status).toBe("sent");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
});
