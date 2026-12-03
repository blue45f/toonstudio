import { describe, expect, it } from "vitest";

import {
  EDUCATION_INVITE_CODE_ALPHABET,
  createEducationInviteCode,
  gradeRubricScores,
  hashEducationInviteCode,
  isEducationClassroomTemplateId,
  isEducationClassRole,
  isEducationInstitutionKind,
  normalizeEducationName,
  validateLessonPlanDocument,
  type EducationLessonPlanDocument,
} from "./education.policy";

function validPlan(): EducationLessonPlanDocument {
  return {
    version: 1,
    name: "웹툰 기초반",
    templateId: "webtoon-foundation",
    weeks: [
      {
        week: 1,
        title: "콘티의 기초",
        summary: "3컷 콘티를 그려 본다.",
        lessonIds: ["lesson-1"],
        resourceIds: [],
      },
      {
        week: 2,
        title: "연출과 구성",
        summary: "시선 흐름을 설계한다.",
        lessonIds: [],
        resourceIds: ["resource-1"],
      },
    ],
    assignments: [
      {
        id: "assignment-1",
        title: "3컷 콘티 완성",
        week: 1,
        lessonId: "lesson-1",
        dueDate: "2026-12-20",
        notes: "제출 조건을 확인하세요.",
        completed: false,
      },
    ],
    updatedAt: "2026-12-01T12:00:00.000Z",
  };
}

describe("교육 기관용 반·과제 관리 정책", () => {
  it("5축 만점은 합계 25점, 등급 S다", () => {
    const result = gradeRubricScores({
      "direction-composition": 5,
      "perspective-anatomy": 5,
      "lineart-pressure": 5,
      "balloon-readability": 5,
      "finish-polish": 5,
    });
    expect(result).toEqual({
      scores: {
        "direction-composition": 5,
        "perspective-anatomy": 5,
        "lineart-pressure": 5,
        "balloon-readability": 5,
        "finish-polish": 5,
      },
      totalScore: 25,
      grade: "S",
    });
  });

  it("등급 경계는 웹 평가 기준표와 같다 (S ≥ 23, A ≥ 19, B ≥ 15)", () => {
    const score = (total: number) => {
      // 합계가 total이 되도록 5축에 나눈다.
      const base = Math.floor(total / 5);
      const remainder = total - base * 5;
      const values = [base, base, base, base, base];
      for (let i = 0; i < remainder; i += 1) values[i] += 1;
      return gradeRubricScores({
        "direction-composition": values[0],
        "perspective-anatomy": values[1],
        "lineart-pressure": values[2],
        "balloon-readability": values[3],
        "finish-polish": values[4],
      });
    };
    expect(score(23)?.grade).toBe("S");
    expect(score(22)?.grade).toBe("A");
    expect(score(19)?.grade).toBe("A");
    expect(score(18)?.grade).toBe("B");
    expect(score(15)?.grade).toBe("B");
    expect(score(14)?.grade).toBe("C");
  });

  it("축이 하나라도 없거나 1–5 밖이면 null이다", () => {
    expect(
      gradeRubricScores({
        "direction-composition": 5,
        "perspective-anatomy": 5,
        "lineart-pressure": 5,
        "balloon-readability": 5,
      }),
    ).toBeNull();
    expect(
      gradeRubricScores({
        "direction-composition": 5,
        "perspective-anatomy": 5,
        "lineart-pressure": 5,
        "balloon-readability": 5,
        "finish-polish": 0,
      }),
    ).toBeNull();
    expect(
      gradeRubricScores({
        "direction-composition": 5,
        "perspective-anatomy": 5,
        "lineart-pressure": 5,
        "balloon-readability": 5,
        "finish-polish": 6,
      }),
    ).toBeNull();
    expect(
      gradeRubricScores({
        "direction-composition": 5,
        "perspective-anatomy": 5,
        "lineart-pressure": 5,
        "balloon-readability": 5,
        "finish-polish": 4.5,
      }),
    ).toBeNull();
    expect(gradeRubricScores(null)).toBeNull();
    expect(gradeRubricScores("S")).toBeNull();
  });

  it("초대 코드는 12자 읽기 쉬운 문자이며, 해시는 결정적이고 코드마다 다르다", () => {
    const code = createEducationInviteCode();
    expect(code).toHaveLength(12);
    expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{12}$/u);
    const other = createEducationInviteCode();
    expect(other).not.toBe(code);
    const hash = hashEducationInviteCode(code);
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(hashEducationInviteCode(code)).toBe(hash);
    expect(hashEducationInviteCode(other)).not.toBe(hash);
  });

  it("초대 코드 각 자리 문자는 알파벳 32자에 고르게 분포한다", () => {
    // 6,000개 코드(72,000자)를 뽑으면 문자당 기대 2,250자, 표준편차 약 47자다.
    // 경계 1,500–3,000자는 ±16σ라 우연히 벗어날 일이 사실상 없으면서
    // modulo 편향 같은 구조적 치우침은 잡아낸다.
    const counts = new Map<string, number>();
    for (const char of EDUCATION_INVITE_CODE_ALPHABET) counts.set(char, 0);
    for (let index = 0; index < 6_000; index += 1) {
      for (const char of createEducationInviteCode()) {
        counts.set(char, (counts.get(char) ?? 0) + 1);
      }
    }
    expect(counts.size).toBe(EDUCATION_INVITE_CODE_ALPHABET.length);
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(1_500);
      expect(count).toBeLessThan(3_000);
    }
  });

  it("기관 이름은 앞뒤 공백을 자르고, 비어 있거나 80자를 넘으면 null이다", () => {
    expect(normalizeEducationName("  서울 만화 학원 ")).toBe("서울 만화 학원");
    expect(normalizeEducationName("")).toBeNull();
    expect(normalizeEducationName("   ")).toBeNull();
    expect(normalizeEducationName("가".repeat(81))).toBeNull();
    expect(normalizeEducationName("가".repeat(80))).toBe("가".repeat(80));
    expect(normalizeEducationName(42)).toBeNull();
  });

  it("기관 종류·반 역할·수업 템플릿 식별자를 가린다", () => {
    expect(isEducationInstitutionKind("academy")).toBe(true);
    expect(isEducationInstitutionKind("university")).toBe(true);
    expect(isEducationInstitutionKind("company")).toBe(false);
    expect(isEducationClassRole("instructor")).toBe(true);
    expect(isEducationClassRole("student")).toBe(true);
    expect(isEducationClassRole("admin")).toBe(false);
    expect(isEducationClassroomTemplateId("webtoon-foundation")).toBe(true);
    expect(isEducationClassroomTemplateId("story-direction")).toBe(true);
    expect(isEducationClassroomTemplateId("visual-production")).toBe(true);
    expect(isEducationClassroomTemplateId("unknown")).toBe(false);
  });

  it("올바른 수업 계획 문서는 그대로 통과한다", () => {
    const result = validateLessonPlanDocument(validPlan());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.document.name).toBe("웹툰 기초반");
      expect(result.document.weeks).toHaveLength(2);
      expect(result.document.assignments).toHaveLength(1);
    }
  });

  it("수업 계획 문서가 아니면 이유와 함께 실패한다", () => {
    expect(validateLessonPlanDocument(null).ok).toBe(false);
    expect(validateLessonPlanDocument({ ...validPlan(), version: 2 }).ok).toBe(
      false,
    );
    expect(validateLessonPlanDocument({ ...validPlan(), name: "" }).ok).toBe(
      false,
    );
    expect(
      validateLessonPlanDocument({ ...validPlan(), templateId: "unknown" }).ok,
    ).toBe(false);
    expect(
      validateLessonPlanDocument({
        ...validPlan(),
        weeks: Array.from({ length: 25 }, (_, index) => ({
          week: index + 1,
          title: `주차 ${index + 1}`,
          summary: "",
          lessonIds: [],
          resourceIds: [],
        })),
      }).ok,
    ).toBe(false);
    expect(
      validateLessonPlanDocument({
        ...validPlan(),
        weeks: [
          { week: 2, title: "둘째 주", summary: "", lessonIds: [], resourceIds: [] },
        ],
      }).ok,
    ).toBe(false);
    expect(
      validateLessonPlanDocument({
        ...validPlan(),
        assignments: [
          {
            id: "assignment-1",
            title: "범위 밖 과제",
            week: 99,
            lessonId: null,
            dueDate: "",
            notes: "",
            completed: false,
          },
        ],
      }).ok,
    ).toBe(false);
    expect(
      validateLessonPlanDocument({
        ...validPlan(),
        assignments: [
          {
            id: "assignment-1",
            title: "가".repeat(161),
            week: 1,
            lessonId: null,
            dueDate: "",
            notes: "",
            completed: false,
          },
        ],
      }).ok,
    ).toBe(false);
  });
});
