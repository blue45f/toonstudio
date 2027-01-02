import { describe, expect, it, vi } from "vitest";

import {
  auditCutConsistencyLocal,
  requestAiVisionCutCritique,
} from "./cut-consistency-qa-autofix";
import { CUT_PSD_FOLDERS, createCutRgbaBuffer, type CutProductionLayer } from "./cut-production-types";

function makeSolidLayer(
  id: string,
  role: CutProductionLayer["role"],
  rgba: readonly [number, number, number, number],
): CutProductionLayer {
  const buf = createCutRgbaBuffer(24, 24);
  for (let i = 0; i < buf.data.length; i += 4) buf.data.set(rgba, i);
  return {
    id,
    name: id,
    role,
    folder: CUT_PSD_FOLDERS.characterColor,
    rgba: buf,
    blendMode: "normal",
    opacity: 1,
    clipBelow: false,
    visible: true,
    source: { isServerAi: false },
  };
}

describe("cut-consistency-qa-autofix", () => {
  it("로컬 일관성 채점이 말풍선 밀집 컷에 밀도 완화 보정안을 제시한다", () => {
    const base = makeSolidLayer("base", "base-color", [62, 93, 130, 255]);
    const line = makeSolidLayer("line", "lineart", [30, 28, 36, 255]);
    const audit = auditCutConsistencyLocal({
      lockedDna: null,
      baseColorLayer: base,
      lineartLayer: line,
      currentLineWidth: 2.2,
      currentMood: "neutral-day",
      speechBubbleBoxes: [
        { x: 0, y: 0, width: 40, height: 20 },
        { x: 50, y: 0, width: 40, height: 20 },
        { x: 0, y: 50, width: 40, height: 20 },
        { x: 50, y: 50, width: 40, height: 20 },
        { x: 0, y: 100, width: 40, height: 20 },
      ],
    });
    expect(audit.score).toBeGreaterThan(0);
    expect(audit.score).toBeLessThanOrEqual(100);
    expect(audit.recommendedCrowdDensity).toBe("sparse");
    expect(audit.issues.some((i) => i.code === "bubble-clearance")).toBe(true);
  });

  it("AI 비전 검수는 성공 시 JSON을 파싱하고 실패 시 숨은 폴백 없이 오류를 돌려준다", async () => {
    const audit = auditCutConsistencyLocal({
      lockedDna: null,
      baseColorLayer: makeSolidLayer("base", "base-color", [62, 93, 130, 255]),
      lineartLayer: makeSolidLayer("line", "lineart", [30, 28, 36, 255]),
      currentLineWidth: 1.5,
      currentMood: "neutral-day",
    });

    const okRes = await requestAiVisionCutCritique(
      { audit, pose: "standing-front", mood: "neutral-day" },
      {
        completeText: vi.fn(async () => ({
          ok: true as const,
          data: {
            content: JSON.stringify({
              summaryKo: "외곽선 대비가 안정적이며 노을 림라이트가 잘 어울립니다.",
              suggestions: ["림라이트 강도를 10% 올려보세요."],
              recommendedMood: "warm-sunset",
              recommendedLineWidth: 1.8,
            }),
            provider: "cloudflare" as const,
            model: "@cf/google/gemma-4-26b-a4b-it",
          },
        })),
      },
    );
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.data.recommendedMood).toBe("warm-sunset");
      expect(okRes.data.recommendedLineWidth).toBe(1.8);
    }

    const failRes = await requestAiVisionCutCritique(
      { audit, pose: "standing-front", mood: "neutral-day" },
      {
        completeText: vi.fn(async () => ({
          ok: false as const,
          code: "login_required" as const,
          error: "로그인이 필요해요.",
        })),
      },
    );
    expect(failRes.ok).toBe(false);
    if (!failRes.ok) expect(failRes.message).toContain("로그인");

    const thrownRes = await requestAiVisionCutCritique(
      { audit, pose: "standing-front", mood: "neutral-day" },
      { completeText: vi.fn(async () => { throw new Error("연결 시간 초과"); }) },
    );
    expect(thrownRes).toEqual({
      ok: false,
      code: "network_error",
      message: "연결 시간 초과",
    });
  });

  it("손상 버퍼를 RangeError로 차단하고 NaN 입력에서 유한한 점수를 반환한다", () => {
    const base = makeSolidLayer("base", "base-color", [62, 93, 130, 255]);
    const line = makeSolidLayer("line", "lineart", [30, 28, 36, 255]);
    const badBase = {
      ...base,
      rgba: { width: 8, height: 8, data: new Uint8ClampedArray(4) },
    };
    expect(() => auditCutConsistencyLocal({
      lockedDna: null,
      baseColorLayer: badBase,
      lineartLayer: line,
      currentLineWidth: 2,
      currentMood: "neutral-day",
    })).toThrow(RangeError);

    const nanAudit = auditCutConsistencyLocal({
      lockedDna: null,
      baseColorLayer: base,
      lineartLayer: line,
      currentLineWidth: Number.NaN,
      currentMood: "neutral-day",
    });
    expect(Number.isFinite(nanAudit.score)).toBe(true);
    expect(Number.isFinite(nanAudit.lineScore)).toBe(true);
    expect(Number.isFinite(nanAudit.contrastScore)).toBe(true);
    expect(Number.isFinite(nanAudit.recommendedLineWidth)).toBe(true);
  });
});
