import { describe, expect, it } from "vitest";

import {
  planCharacterPurposeApply,
  type CharacterApplyPurpose,
} from "../character-platform/apply/character-purpose-apply-plan";
import { BG3D_HYBRID_DCC_CHARACTER_PASSES } from "./studio-bg3d-hybrid-dcc-character-passes";

const PURPOSES: readonly CharacterApplyPurpose[] = ["manuscript", "line-and-color", "ai-control", "review", "file-export"];

describe("하이브리드 DCC 패널의 캐릭터 패스 목록", () => {
  it("모든 목적의 필수 패스를 갖춰 '즉시 적용 가능'으로 보인다", () => {
    for (const purpose of PURPOSES) {
      const plan = planCharacterPurposeApply({ purpose, availablePasses: BG3D_HYBRID_DCC_CHARACTER_PASSES, replaceLinkedGroup: true });
      expect({ purpose, ready: plan.ready, blockers: plan.blockers }).toEqual({ purpose, ready: true, blockers: [] });
    }
  });

  it("기본 목적(선화와 색)에서 외곽선 · 내부선 · 3D 펜선을 모두 계획한다", () => {
    const plan = planCharacterPurposeApply({
      purpose: "line-and-color",
      availablePasses: BG3D_HYBRID_DCC_CHARACTER_PASSES,
      replaceLinkedGroup: true,
    });
    const planned = plan.passes.filter((pass) => pass.status === "planned").map((pass) => pass.pass);
    expect(planned).toEqual(expect.arrayContaining(["line-outer", "line-inner", "line-ink"]));
    expect(plan.passes.every((pass) => pass.status === "planned")).toBe(true);
  });
});
