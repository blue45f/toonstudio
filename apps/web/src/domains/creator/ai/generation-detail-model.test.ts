import { describe, expect, it } from "vitest";

import {
  applyStudioCandidateDecision,
  buildStudioCandidateComparison,
  buildStudioGenerationStatusView,
  buildStudioGenerationTrustSurface,
  formatStudioCredits,
  resolveStudioCandidatePreviewUrl,
  studioCandidateOptionsFromOutputRefs,
  studioSettlementFromBillingReceipt,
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

  it("후보 참조를 미리보기 이미지 URL로 해석하고 불투명 참조는 비워 둔다", () => {
    expect(resolveStudioCandidatePreviewUrl("asset-out-1")).toBeNull();
    expect(resolveStudioCandidatePreviewUrl("draft-job-1")).toBeNull();
    expect(resolveStudioCandidatePreviewUrl("https://cdn.example/out.png")).toBe(
      "https://cdn.example/out.png",
    );
    expect(resolveStudioCandidatePreviewUrl("/assets/out.png")).toBe("/assets/out.png");
    expect(resolveStudioCandidatePreviewUrl("data:image/png;base64,AAAA")).toBe(
      "data:image/png;base64,AAAA",
    );
    expect(resolveStudioCandidatePreviewUrl("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=")).toBeNull();
    expect(resolveStudioCandidatePreviewUrl("javascript:alert(1)")).toBeNull();
    expect(resolveStudioCandidatePreviewUrl("http://cdn.example/out.png", null, "https://app.example")).toBeNull();
    expect(
      resolveStudioCandidatePreviewUrl("asset-out-1", "https://cdn.example/thumb.png"),
    ).toBe("https://cdn.example/thumb.png");

    const options = studioCandidateOptionsFromOutputRefs(
      ["asset-out-1", "https://cdn.example/out-2.png", "asset-out-3"],
      {
        outputPreviewUrls: [null, null, "/assets/out-3.png"],
        previewUrlByRef: { "asset-out-1": "data:image/webp;base64,AAAA" },
      },
    );
    expect(options.map((option) => option.previewUrl)).toEqual([
      "data:image/webp;base64,AAAA",
      "https://cdn.example/out-2.png",
      "/assets/out-3.png",
    ]);
    expect(options.map((option) => option.label)).toEqual(["후보 1", "후보 2", "후보 3"]);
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
    expect(charged.refund).toEqual({
      credits: 12,
      krw: 120,
      state: "pending",
      labelKo: "환불 예정",
      amountKo: "12 C · ₩120",
    });
    expect(charged.canRetry).toBe(true);

    const refunded = buildStudioGenerationStatusView({
      status: "failed",
      progress: 0.4,
      error: { code: "TIMEOUT", message: "응답 시간이 초과됐어요." },
      estimatedCredits: 12,
      chargedCredits: 12,
      refundedCredits: 12,
    });
    expect(refunded.refundNoticeKo).toBe("12 C · ₩120을 돌려줬어요.");
    expect(refunded.refund).toEqual({
      credits: 12,
      krw: 120,
      state: "refunded",
      labelKo: "환불",
      amountKo: "12 C · ₩120",
    });

    const unknownCharge = buildStudioGenerationStatusView({
      status: "failed",
      progress: 0,
      error: { code: "PROVIDER", message: "생성에 실패했어요." },
      estimatedCredits: 12,
    });
    expect(unknownCharge.refundNoticeKo).toBe("차감된 크레딧이 있으면 자동 환불돼요.");
    // 정산 데이터가 없으면 예상값으로 환불 금액 숫자를 만들지 않는다.
    expect(unknownCharge.refund).toBeNull();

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

  it("취소는 실제로 돌려준 금액이 있을 때만 환불 숫자를 보인다", () => {
    const chargedOnly = buildStudioGenerationStatusView({
      status: "cancelled",
      progress: 0.5,
      chargedCredits: 30,
    });
    expect(chargedOnly.refund).toBeNull();
    expect(chargedOnly.refundNoticeKo).toBeNull();

    const refunded = buildStudioGenerationStatusView({
      status: "cancelled",
      progress: 0.5,
      chargedCredits: 30,
      refundedCredits: 30,
    });
    expect(refunded.refund?.amountKo).toBe("30 C · ₩300");
    expect(refunded.refundNoticeKo).toBe("30 C · ₩300을 돌려줬어요.");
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

describe("정산 영수증 변환", () => {
  it("캡처·해제·미청구·미확인을 구분한다", () => {
    expect(studioSettlementFromBillingReceipt({ status: "captured", reservedCredits: 8, chargedCredits: 8 }))
      .toEqual({ chargedCredits: 8, refundedCredits: 0 });
    expect(studioSettlementFromBillingReceipt({ status: "released", reservedCredits: 8, chargedCredits: 0 }))
      .toEqual({ chargedCredits: 0, refundedCredits: 8 });
    expect(studioSettlementFromBillingReceipt({ status: "not_charged", reservedCredits: 0, chargedCredits: 0 }))
      .toEqual({ chargedCredits: 0, refundedCredits: 0 });
    expect(studioSettlementFromBillingReceipt({ status: "unknown", reservedCredits: 8, chargedCredits: null }))
      .toEqual({ chargedCredits: null, refundedCredits: null });
    expect(studioSettlementFromBillingReceipt(undefined)).toBeUndefined();
  });
});
