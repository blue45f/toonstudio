import { describe, expect, it, vi } from "vitest";

import {
  applyBranchingProposal,
  generateBranchingProposal,
} from "./branching-ai-proposal";
import { validateBranchingCuttoon, type BranchingCuttoonGraph } from "./model";

function baseGraph(): BranchingCuttoonGraph {
  return {
    title: "옥상",
    startNodeId: "start",
    cuts: [{ id: "k1", caption: "빗소리" }],
    nodes: [
      { id: "start", kind: "start", title: "시작", cutIds: ["k1"], choices: [] },
    ],
  };
}

describe("branching-ai-proposal 동의·마스킹·병합 가드", () => {
  it("외부 전송 동의가 없으면 AI를 호출하지 않고 차단한다", async () => {
    const completeText = vi.fn();
    const res = await generateBranchingProposal({
      source: { kind: "script", text: "연락처 010-1234-5678로 전화한다." },
      consentGranted: false,
      completeText,
    });
    expect(res).toEqual({ ok: false, code: "consent-required", redactedCount: 0 });
    expect(completeText).not.toHaveBeenCalled();
  });

  it("민감 정보를 마스킹한 뒤 호출하고, 채택 시 원본을 변경하지 않으며 유효한 그래프를 만든다", async () => {
    const completeText = vi.fn(async (_system: string, user: string) => {
      expect(user).not.toContain("010-1234-5678");
      return {
        ok: true as const,
        data: {
          content: JSON.stringify({
            forkTitle: "수상한 전화",
            forkCaption: "휴대폰이 울린다.",
            options: [
              { choiceLabel: "받는다", targetTitle: "정체 확인", targetSummary: "낮익은 목소리가 들린다.", moodTag: "tension" },
              { choiceLabel: "끊는다", targetTitle: "침묵 속 추적", targetSummary: "문 밖 발소리가 가까워진다.", moodTag: "mystery" },
            ],
          }),
        },
      };
    });

    const res = await generateBranchingProposal({
      source: { kind: "continuation-tail", tailContext: "연락처 010-1234-5678가 화면에 뜬다." },
      consentGranted: true,
      completeText,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.redactedCount).toBeGreaterThanOrEqual(1);

    const original = baseGraph();
    const merged = applyBranchingProposal(original, res.proposal, "start");
    expect(merged).not.toBeNull();
    expect(original.nodes).toHaveLength(1);
    expect(merged?.nodes).toHaveLength(4);
    expect(merged && validateBranchingCuttoon(merged).valid).toBe(true);
  });
});
