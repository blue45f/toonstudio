import { describe, expect, it } from "vitest";
import { buildDeliveryPackagePlan, DELIVERY_PRESETS } from "./platform-delivery-package";

describe("플랫폼별 출고 패키지", () => {
  it("미확인 규격은 숫자로 적지 않고 확인 필요로 표시한다", () => {
    const plan = buildDeliveryPackagePlan({
      presetId: "global-canvas", documentWidthPx: 800, documentHeightPx: 12800,
      aiUsage: "generated", aiDisclosure: "",
    });
    expect(plan.sliceStatus).toBe("needs-confirmation");
    expect(plan.thumbnailLabelKo).toContain("확인 필요");
    expect(plan.aiRecordAttached).toBe(false);
    expect(plan.checklist.find((item) => item.id === "ai-record")?.done).toBe(false);
  });

  it("프리셋 이름은 일반 명칭만 쓴다", () => {
    expect(DELIVERY_PRESETS.map((preset) => preset.labelKo)).toEqual([
      "국내 도전 연재", "글로벌 캔버스 연재", "글로벌 독립 연재",
    ]);
  });

  it("AI 고지가 있으면 사용 기록 첨부로 본다", () => {
    const plan = buildDeliveryPackagePlan({
      presetId: "domestic-challenge", documentWidthPx: 800, documentHeightPx: 4000,
      aiUsage: "assisted", aiDisclosure: "배경 일부를 AI로 만들었어요.",
    });
    expect(plan.aiRecordAttached).toBe(true);
  });
});
