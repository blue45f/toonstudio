import { describe, expect, it } from "vitest";

import { DEVELOPER_TOOL_SLOTS, buildDeveloperAccessPlan } from "./developer-access-plan";

describe("API·MCP 개방 골격", () => {
  it("활성화 전에는 열지 않고 한도를 지어내지 않는다", () => {
    const plan = buildDeveloperAccessPlan({
      operatorActivated: false, billingDecided: false, abusePolicyReady: false,
    });
    expect(plan.status).toBe("not-ready");
    expect(plan.rateLimitPerMinute).toBeNull();
    expect(plan.blockersKo).toContain("운영자 활성화");
  });

  it("쓰기·생성 도구는 승인 필요로 표시한다", () => {
    for (const tool of DEVELOPER_TOOL_SLOTS) {
      expect(tool.requiresApproval).toBe(tool.kind !== "read");
    }
  });

  it("조건이 갖춰져도 활성화 대기 상태까지만 간다", () => {
    const plan = buildDeveloperAccessPlan({
      operatorActivated: true, billingDecided: true, abusePolicyReady: true,
      rateLimitPerMinute: 60,
    });
    expect(plan.status).toBe("ready-for-activation");
  });
});
