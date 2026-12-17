import { describe, expect, it } from "vitest";

import {
  buildSerialReleasePlan,
  contestSubmissionChecklist,
  readerMetricSlots,
} from "./serial-release-plan";

describe("연재·독자 발견 연결 골격", () => {
  const now = new Date("2026-12-17T00:00:00.000Z");

  it("지난 예약 시각은 잡지 않는다", () => {
    const plan = buildSerialReleasePlan({ scheduledAt: "2026-12-16T00:00:00.000Z", now });
    expect(plan.status).toBe("past");
    expect(plan.scheduledAt).toBeNull();
  });

  it("미래 시각이면 예약 계획으로 잡는다", () => {
    const plan = buildSerialReleasePlan({
      scheduledAt: "2026-12-20T00:00:00.000Z", now,
      packageReady: true, aiRecordAttached: true,
    });
    expect(plan.status).toBe("scheduled");
    expect(plan.checklist.find((item) => item.id === "schedule")?.done).toBe(true);
  });

  it("연결 전 독자 지표는 숫자를 지어내지 않는다", () => {
    const slots = readerMetricSlots();
    expect(slots.every((slot) => slot.value === null)).toBe(true);
    expect(readerMetricSlots({ views: 120 })[0]?.value).toBe(120);
  });

  it("공모전 패키지는 요강 규격 확인을 항상 남긴다", () => {
    const items = contestSubmissionChecklist({
      hasManuscriptFile: true, aiRecordAttached: true, rightsConfirmed: true,
    });
    expect(items.find((item) => item.id === "spec")?.done).toBe(false);
  });
});
