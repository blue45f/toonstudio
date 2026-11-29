import { describe, expect, it } from "vitest";

import { STUDIO_AI_ASSIST_TOOLS } from "./studio-ai-assist-ux";
import {
  planStudioAiExecutionPreflight,
  STUDIO_AI_EXECUTION_COST_CATEGORIES,
} from "./studio-ai-execution-preflight";

describe("planStudioAiExecutionPreflight", () => {
  it("describes a configured background generation without inventing an exact price", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: true,
      textConfigured: false,
      connectionLabel: "이미지 API 연결됨",
      connectionOk: true,
    });

    expect(plan).toMatchObject({
      available: true,
      costCategory: "제공자 과금 가능",
      estimatedTimeCategory: "보통",
      externalTransfer: true,
      outputCount: 1,
      outputCountLabel: "배경 이미지 1개",
    });
    expect(plan.processingRoute).toContain("새 배경 이미지 요소");
    expect(plan.sourceNonDestructivePolicy).toContain("덮어쓰지 않고");
    expect(plan.costCategory).not.toMatch(/[₩$€¥]|\d+\.\d+/);
  });

  it("discloses reference-image transfer for character generation", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "character",
      imageConfigured: true,
      textConfigured: false,
      connectionLabel: "이미지 API 연결됨",
      connectionOk: true,
    });

    expect(plan.processingRoute).toContain("선택 참고 이미지");
    expect(plan.externalTransferLabel).toContain("선택한 참고 이미지");
    expect(plan.sourceNonDestructivePolicy).toContain("참고 이미지");
  });

  it("uses server quota for a server-provided text connection", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "composition",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: "DeepSeek 연결됨",
      connectionOk: true,
    });

    expect(plan.costCategory).toBe("공용 무료 쿼터");
    expect(plan.outputCountLabel).toBe("구도 제안 1세트");
  });

  it("uses provider billing disclosure for a personal text API connection", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "dialogue",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: "내 API 연결됨",
      connectionOk: true,
    });

    expect(plan.costCategory).toBe("제공자 과금 가능");
  });

  it("discloses a personal free-tier connection as cloud free instead of shared quota", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "composition",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: "내 무료 API 연결됨",
      connectionOk: true,
    });

    expect(plan.available).toBe(true);
    expect(plan.costCategory).toBe("클라우드 무료");
    expect(plan.costCategory).not.toBe("공용 무료 쿼터");
  });

  it("keeps a personal paid-possible BYOK connection as provider billable", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "dialogue",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: "내 BYOK 연결됨",
      connectionOk: true,
    });

    expect(plan.costCategory).toBe("제공자 과금 가능");
  });

  it("keeps image generation provider-billable even with a personal free text label", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: true,
      textConfigured: true,
      connectionLabel: "내 무료 API 연결됨",
      connectionOk: true,
    });

    expect(plan.costCategory).toBe("제공자 과금 가능");
  });

  it("does not treat an unconnected setup hint as a personal free route", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "palette",
      imageConfigured: false,
      textConfigured: false,
      connectionLabel: "무료 AI 준비 중 · 개인 키 연결 가능",
      connectionOk: false,
    });

    expect(plan.available).toBe(false);
    expect(plan.costCategory).toBe("제공자 과금 가능");
  });

  it("reports the relevant image connection as unavailable even when text is connected", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: "Z.ai 연결됨",
      connectionOk: true,
    });

    expect(plan.available).toBe(false);
    expect(plan.unavailableReason).toContain("이미지 API가 연결되지 않아");
  });

  it("lets background generation run on the free server image AI without a personal image key", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: false,
      freeImageConfigured: true,
      textConfigured: true,
      connectionLabel: "Z.ai 연결됨",
      connectionOk: true,
    });

    expect(plan.available).toBe(true);
    expect(plan.unavailableReason).toBeNull();
    expect(plan.costCategory).toBe("공용 무료 쿼터");
  });

  it("does not block the free background route on the text or personal connection label", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: false,
      freeImageConfigured: true,
      textConfigured: false,
      connectionLabel: "무료 AI 준비 중 · 개인 키 연결 가능",
      connectionOk: false,
    });

    expect(plan.available).toBe(true);
    expect(plan.unavailableReason).toBeNull();
  });

  it("keeps a personal image key on the provider-billable route even when free images are ready", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: true,
      freeImageConfigured: true,
      textConfigured: true,
      connectionLabel: "이미지 API 연결됨",
      connectionOk: true,
    });

    expect(plan.costCategory).toBe("제공자 과금 가능");
  });

  it("does not open reference-based character generation on the free text-only image route", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "character",
      imageConfigured: false,
      freeImageConfigured: true,
      textConfigured: true,
      connectionLabel: "Z.ai 연결됨",
      connectionOk: true,
    });

    expect(plan.available).toBe(false);
    expect(plan.unavailableReason).toContain("이미지 API가 연결되지 않아");
  });

  it("lets character generation run on the free reference route and names the real route", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "character",
      imageConfigured: false,
      freeImageConfigured: true,
      freeReferenceImageConfigured: true,
      textConfigured: false,
      connectionLabel: "무료 AI 준비 중 · 개인 키 연결 가능",
      connectionOk: false,
    });

    expect(plan.available).toBe(true);
    expect(plan.unavailableReason).toBeNull();
    expect(plan.costCategory).toBe("공용 무료 쿼터");
    expect(plan.processingRoute).toContain("Cloudflare Workers AI");
    expect(plan.externalTransferLabel).toContain("기준 캐릭터 이미지를 ToonStudio 서버를 거쳐 Cloudflare Workers AI에 전송");
    expect(plan.externalTransferLabel).toContain("텍스트 AI로 영어 번역");
  });

  it("names the free server route for keyless background generation", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "background",
      imageConfigured: false,
      freeImageConfigured: true,
      textConfigured: true,
      connectionLabel: "Z.ai 연결됨",
      connectionOk: true,
    });

    expect(plan.processingRoute).toContain("ToonStudio 서버");
    expect(plan.externalTransferLabel).toContain("Cloudflare Workers AI");
  });

  it("keeps a personal image key on the provider route for character generation even when free references are ready", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "character",
      imageConfigured: true,
      freeImageConfigured: true,
      freeReferenceImageConfigured: true,
      textConfigured: true,
      connectionLabel: "이미지 API 연결됨",
      connectionOk: true,
    });

    expect(plan.costCategory).toBe("제공자 과금 가능");
    expect(plan.processingRoute).toContain("연결된 외부 이미지 모델");
    expect(plan.externalTransferLabel).toContain("선택한 참고 이미지");
  });

  it("reports the relevant text connection as unavailable even when image is connected", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "palette",
      imageConfigured: true,
      textConfigured: false,
      connectionLabel: "이미지 API 연결됨",
      connectionOk: true,
    });

    expect(plan.available).toBe(false);
    expect(plan.unavailableReason).toContain("텍스트 AI가 연결되지 않아");
  });

  it("reports a failed connection check and bounds the displayed label", () => {
    const plan = planStudioAiExecutionPreflight({
      activeTool: "composition",
      imageConfigured: false,
      textConfigured: true,
      connectionLabel: `  연결   점검 중 ${"x".repeat(180)}  `,
      connectionOk: false,
    });

    expect(plan.available).toBe(false);
    expect(plan.connectionLabel.length).toBeLessThanOrEqual(120);
    expect(plan.connectionLabel).not.toContain("  ");
    expect(plan.unavailableReason).toContain(plan.connectionLabel);
    expect(plan.unavailableReason).toContain("정상으로 확인되지 않았습니다");
  });

  it("keeps every assist tool explicit, external, non-destructive, and manually retried", () => {
    for (const tool of STUDIO_AI_ASSIST_TOOLS) {
      const plan = planStudioAiExecutionPreflight({
        activeTool: tool.id,
        imageConfigured: true,
        textConfigured: true,
        connectionLabel: "연결됨",
        connectionOk: true,
      });

      expect(plan.processingRoute.length).toBeGreaterThan(10);
      expect(plan.externalTransfer).toBe(true);
      expect(plan.externalTransferLabel).toContain("실행 시");
      expect(plan.outputCount).toBe(1);
      expect(plan.outputCountLabel).toContain("1");
      expect(plan.fallbackRetryPolicy).toContain("자동 재시도 없음");
      if (["composition", "dialogue", "palette"].includes(tool.id)) {
        expect(plan.fallbackRetryPolicy).toContain("다음 무료 경로로 자동 전환");
      } else {
        expect(plan.fallbackRetryPolicy).toContain("자동 fallback");
      }
      expect(plan.sourceNonDestructivePolicy).toMatch(/자동 변경하지 않고|덮어쓰지 않고|바꾸지 않고/);
      expect(STUDIO_AI_EXECUTION_COST_CATEGORIES).toContain(plan.costCategory);
    }
  });

  it("defines the complete approved cost vocabulary", () => {
    expect(STUDIO_AI_EXECUTION_COST_CATEGORIES).toEqual([
      "클라우드 무료",
      "제공자 과금 가능",
      "공용 무료 쿼터",
    ]);
  });
});
