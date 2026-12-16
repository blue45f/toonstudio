import { describe, expect, it } from "vitest";

import {
  applyStudioCandidateDecision,
  buildStudioCandidateComparison,
  buildStudioGenerationStatusView,
  buildStudioGenerationTrustSurface,
  formatStudioCredits,
} from "./generation-detail-model";

const CANDIDATES = [
  { id: "out-1", label: "후보 1" },
  { id: "out-2", label: "후보 2" },
  { id: "out-3", label: "후보 3" },
] as const;

describe("후보 비교·채택 모델", () => {
  it("채택은 하나만 남고 같은 결정을 다시 누르면 해제된다", () => {
    let decisions = applyStudioCandidateDecision({}, "out-1", "adopt");
    decisions = applyStudioCandidateDecision(decisions, "out-2", "adopt");
    expect(decisions).toEqual({ "out-2": "adopt" });
    decisions = applyStudioCandidateDecision(decisions, "out-2", "adopt");
    expect(decisions).toEqual({});
  });

  it("채택안이 있으면 승인 가능, 재생성만 남으면 재생성이 다음 행동이다", () => {
    const adopted = buildStudioCandidateComparison(CANDIDATES, {
      "out-1": "hold",
      "out-2": "adopt",
    });
    expect(adopted.approvalReady).toBe(true);
    expect(adopted.adoptedId).toBe("out-2");
    expect(adopted.nextAction).toBe("approve-adopted");
    expect(adopted.counts).toEqual({ adopt: 1, hold: 1, regenerate: 0, undecided: 1 });

    const regenerate = buildStudioCandidateComparison(CANDIDATES, {
      "out-1": "regenerate",
      "out-2": "hold",
      "out-3": "hold",
    });
    expect(regenerate.approvalReady).toBe(false);
    expect(regenerate.nextAction).toBe("regenerate");

    const undecided = buildStudioCandidateComparison(CANDIDATES, { "out-1": "regenerate" });
    expect(undecided.nextAction).toBe("decide");
  });

  it("중복 후보 id는 한 번만 센다", () => {
    const comparison = buildStudioCandidateComparison(
      [...CANDIDATES, { id: "out-1", label: "후보 1 사본" }],
      {},
    );
    expect(comparison.rows).toHaveLength(3);
  });
});

describe("생성 상태 표시 모델", () => {
  it("대기 중에는 진행률을 숫자로 보이지 않고, 생성 중에는 백분율을 보인다", () => {
    const queued = buildStudioGenerationStatusView({ status: "queued", progress: 0 });
    expect(queued.phase).toBe("waiting");
    expect(queued.progressPercent).toBeNull();
    expect(queued.canCancel).toBe(true);

    const running = buildStudioGenerationStatusView({ status: "running", progress: 0.654 });
    expect(running.phase).toBe("running");
    expect(running.progressPercent).toBe(65);
  });

  it("실패하면 이유와 자동 환불 안내를 함께 보인다", () => {
    const charged = buildStudioGenerationStatusView({
      status: "failed",
      progress: 0.4,
      error: { code: "TIMEOUT", message: "응답 시간이 초과됐어요." },
      estimatedCredits: 12,
      chargedCredits: 12,
    });
    expect(charged.failureReasonKo).toContain("TIMEOUT");
    expect(charged.refundNoticeKo).toBe("차감된 12 C · ₩120은 자동 환불돼요.");
    expect(charged.canRetry).toBe(true);

    const unknownCharge = buildStudioGenerationStatusView({
      status: "failed",
      progress: 0,
      error: { code: "PROVIDER", message: "생성에 실패했어요." },
      estimatedCredits: 12,
    });
    expect(unknownCharge.refundNoticeKo).toBe("차감된 크레딧이 있으면 자동 환불돼요.");

    const free = buildStudioGenerationStatusView({
      status: "failed",
      progress: 0,
      error: { code: "LOCAL", message: "기기 내 처리에 실패했어요." },
      estimatedCredits: 0,
      chargedCredits: 0,
    });
    expect(free.refundNoticeKo).toBe("차감된 크레딧이 없어요.");
  });

  it("취소·적용 완료는 다시 생성과 취소를 열지 않는다", () => {
    for (const status of ["cancelled", "applied"] as const) {
      const view = buildStudioGenerationStatusView({ status, progress: 1 });
      expect(view.canRetry).toBe(false);
      expect(view.canCancel).toBe(false);
      expect(view.refundNoticeKo).toBeNull();
    }
  });

  it("크레딧은 10원 단가로 금액을 함께 보인다", () => {
    expect(formatStudioCredits(0)).toBe("0 C · ₩0");
    expect(formatStudioCredits(150)).toBe("150 C · ₩1,500");
  });
});

describe("안전·신뢰 표면 모델", () => {
  it("점검·학습 미사용·출처 표시 세 가지를 한곳에 모은다", () => {
    const local = buildStudioGenerationTrustSurface({ privacy: "local" });
    expect(local.map((item) => item.id)).toEqual(["prompt-safety", "training", "provenance"]);
    expect(local[1].detailKo).toContain("기기 안에서");
    expect(local.every((item) => item.state === "ok")).toBe(true);

    const external = buildStudioGenerationTrustSurface({ privacy: "cloud-provider" });
    expect(external[1].detailKo).toContain("전송한 입력은 모델 학습에 쓰지 않아요");
    expect(external[1].state).toBe("notice");
    expect(external[2].detailKo).toContain("내보낼 때도 유지");
  });
});
