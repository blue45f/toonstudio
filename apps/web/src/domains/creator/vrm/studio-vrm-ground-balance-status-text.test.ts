import { afterEach, describe, expect, it, vi } from "vitest";

import { groundBalanceStatusText } from "./studio-vrm-ground-balance-status-text";

const language = vi.hoisted(() => ({ current: "ko" }));
vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...await importOriginal<object>(), getLang: () => language.current,
}));
afterEach(() => { language.current = "ko"; });

const still = { floorM: 0, balanceM: 0, limited: false, balanced: true };

describe("「발 접지·균형 맞춤」을 누른 뒤의 안내", () => {
  it.each([
    ["고칠 것이 없을 때", still, "현재 자세는 이미 바닥에 접지되어 있고 무게중심도 지지 범위 안에 있어요."],
    ["몸만 내렸을 때", { ...still, floorM: -0.2 }, "발 접지와 무게중심 보정을 적용했어요. 발 높이를 200mm 맞췄어요."],
    ["상체를 옮겼을 때", { ...still, balanceM: 0.0321, limited: true },
      "발 접지와 무게중심 보정을 적용했어요. 상체 무게중심을 32mm 지지 범위 쪽으로 옮겼어요. 관절 이동 안전 범위 안에서 가능한 만큼만 적용했어요."],
  ])("%s", (_when, moved, text) => { expect(groundBalanceStatusText(moved)).toBe(text); });

  it("균형을 맞추지 못했으면 맞췄다고 말하지 않는다", () => {
    for (const floorM of [0, 0.04]) {
      const text = groundBalanceStatusText({ ...still, floorM, balanced: false });
      expect(text).toContain("균형을 맞출 수 없어요");
      expect(text).not.toMatch(/범위 안에 있어요|무게중심 보정을 적용했어요/u);
      expect(text.includes("발 높이를 40mm 맞췄어요.")).toBe(floorM > 0);
    }
  });

  it("영어 화면에는 영어로 안내한다", () => {
    language.current = "en";
    for (const moved of [still, { floorM: 0.04, balanceM: 0.02, limited: true, balanced: true }, { ...still, floorM: 0.04, balanced: false }]) {
      expect(groundBalanceStatusText(moved)).not.toMatch(/[가-힣{}]/u);
    }
  });
});
