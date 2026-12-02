import { describe, expect, it } from "vitest";

import { CorporateQuotationService } from "./corporate-quotation.service";
import {
  InMemoryCorporateQuotationChargeSource,
  InMemoryCorporateQuotationStore,
  type CorporateQuotationAdminAccess,
  type CorporateQuotationOrgAccess,
  type CorporateQuotationOrgRole,
} from "./corporate-quotation.store";

const ADMIN = "admin-1";
const OWNER = "owner-1";
const MANAGER = "manager-1";
const MEMBER = "member-1";
const OUTSIDER = "outsider-1";
const ORG = "org-1";
const OTHER_ORG = "org-2";

const DAY_MS = 24 * 60 * 60 * 1_000;

const adminAccess: CorporateQuotationAdminAccess = {
  async isAdmin(userId: string) {
    return userId === ADMIN;
  },
};

const roles = new Map<string, CorporateQuotationOrgRole>([
  [`${OWNER}:${ORG}`, "owner"],
  [`${MANAGER}:${ORG}`, "manager"],
  [`${MEMBER}:${ORG}`, "member"],
  [`${OWNER}:${OTHER_ORG}`, "owner"],
]);

const orgAccess: CorporateQuotationOrgAccess = {
  async getRole(userId: string, organizationId: string) {
    return roles.get(`${userId}:${organizationId}`) ?? null;
  },
};

function futureValidUntil(days = 30): Date {
  return new Date(Date.now() + days * DAY_MS);
}

function createBody(overrides: Record<string, unknown> = {}) {
  return {
    companyName: "테스트 법인",
    businessNumber: "123-45-67891",
    representativeName: "김대표",
    address: "서울특별시 테스트구 테스트로 1",
    businessType: "서비스업",
    businessCategory: "소프트웨어",
    memo: "팀 5석 연간 견적",
    validUntil: futureValidUntil().toISOString(),
    items: [
      {
        kind: "team_subscription",
        description: "팀 5석 12개월",
        quantity: 12,
        unitPriceKrw: 29_000,
      },
      {
        kind: "institution_license",
        description: "일괄 이용권 100석",
        quantity: 100,
        unitPriceKrw: 5_000,
      },
    ],
    ...overrides,
  };
}

function createService() {
  const store = new InMemoryCorporateQuotationStore();
  const chargeSource = new InMemoryCorporateQuotationChargeSource();
  const service = new CorporateQuotationService(
    store,
    chargeSource,
    orgAccess,
    adminAccess,
  );
  return { store, chargeSource, service };
}

async function createDraft(
  service: CorporateQuotationService,
  overrides: Record<string, unknown> = {},
) {
  return service.createQuotation(OWNER, ORG, createBody(overrides));
}

async function createIssued(
  service: CorporateQuotationService,
  overrides: Record<string, unknown> = {},
) {
  const created = await createDraft(service, overrides);
  return service.issueQuotation(
    OWNER,
    ORG,
    created.quotation.id,
  );
}

async function createAccepted(
  service: CorporateQuotationService,
  overrides: Record<string, unknown> = {},
) {
  const issued = await createIssued(service, overrides);
  return service.acceptQuotation(
    OWNER,
    ORG,
    issued.quotation.id,
  );
}

describe("견적서 초안 작성", () => {
  it("품목 금액을 서버에서 계산하고 문서번호를 붙여 초안으로 만든다", async () => {
    const { service } = createService();
    const { quotation } = await createDraft(service);
    expect(quotation.status).toBe("draft");
    expect(quotation.effectiveStatus).toBe("draft");
    expect(quotation.documentNumber).toMatch(/^TS-QUO-\d{6}-[0-9a-f]{8}$/u);
    // 12×29,000 + 100×5,000 = 848,000원.
    expect(quotation.totalAmountKrw).toBe(848_000);
    expect(quotation.supplyAmountKrw).toBe(Math.floor(848_000 * 10 / 11));
    expect(quotation.vatAmountKrw).toBe(
      848_000 - Math.floor(848_000 * 10 / 11),
    );
    expect(quotation.items).toHaveLength(2);
    expect(quotation.items[0]?.amountKrw).toBe(348_000);
    expect(quotation.items[1]?.amountKrw).toBe(500_000);
    expect(quotation.businessNumberMasked).toBe("123-45-*****");
    expect(quotation.isExpired).toBe(false);
  });

  it("클라이언트가 보낸 합계는 신뢰하지 않는다", async () => {
    const { service } = createService();
    const { quotation } = await createDraft(service, { totalAmountKrw: 1 });
    expect(quotation.totalAmountKrw).toBe(848_000);
  });

  it("사업자등록번호 체크섬이 틀리면 거절한다", async () => {
    const { service } = createService();
    await expect(createDraft(service, { businessNumber: "123-45-67890" }))
      .rejects.toMatchObject({ status: 400 });
  });

  it("상호·대표자명·주소가 없으면 거절한다", async () => {
    const { service } = createService();
    await expect(createDraft(service, { companyName: "" }))
      .rejects.toMatchObject({ status: 400 });
    await expect(createDraft(service, { representativeName: "  " }))
      .rejects.toMatchObject({ status: 400 });
  });

  it("품목이 없거나 총액이 10억 원을 넘으면 거절한다", async () => {
    const { service } = createService();
    await expect(createDraft(service, { items: [] }))
      .rejects.toMatchObject({ status: 400 });
    await expect(createDraft(service, {
      items: [{
        kind: "other",
        description: "고가 품목",
        quantity: 1,
        unitPriceKrw: 1_000_000_001,
      }],
    })).rejects.toMatchObject({ status: 400 });
  });

  it("품목 종류·수량·단가가 잘못되면 거절한다", async () => {
    const { service } = createService();
    await expect(createDraft(service, {
      items: [{ kind: "unknown", description: "x", quantity: 1, unitPriceKrw: 1000 }],
    })).rejects.toMatchObject({ status: 400 });
    await expect(createDraft(service, {
      items: [{ kind: "other", description: "x", quantity: 0, unitPriceKrw: 1000 }],
    })).rejects.toMatchObject({ status: 400 });
  });

  it("유효기간이 지났거나 365일을 넘으면 거절한다", async () => {
    const { service } = createService();
    await expect(createDraft(service, {
      validUntil: new Date(Date.now() - DAY_MS).toISOString(),
    })).rejects.toMatchObject({ status: 400 });
    await expect(createDraft(service, {
      validUntil: new Date(Date.now() + 366 * DAY_MS).toISOString(),
    })).rejects.toMatchObject({ status: 400 });
  });

  it("소유자·관리자만 초안을 만들 수 있다", async () => {
    const { service } = createService();
    await expect(service.createQuotation(MEMBER, ORG, createBody()))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.createQuotation(MANAGER, ORG, createBody()))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.createQuotation(OUTSIDER, ORG, createBody()))
      .rejects.toMatchObject({ status: 404 });
    await expect(service.createQuotation(undefined, ORG, createBody()))
      .rejects.toMatchObject({ status: 403 });
  });
});

describe("견적서 조회", () => {
  it("조직 구성원은 목록과 단건을 볼 수 있다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    const list = await service.listQuotations(MEMBER, ORG, {});
    expect(list.items).toHaveLength(1);
    const one = await service.getQuotation(MEMBER, ORG, created.quotation.id);
    expect(one.quotation.id).toBe(created.quotation.id);
  });

  it("조직 밖에서는 찾을 수 없다고 나온다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    await expect(service.listQuotations(OUTSIDER, ORG, {}))
      .rejects.toMatchObject({ status: 404 });
    await expect(service.getQuotation(OWNER, OTHER_ORG, created.quotation.id))
      .rejects.toMatchObject({ status: 404 });
  });

  it("유효 상태로 목록을 거를 수 있다 (만료 포함)", async () => {
    const { service, store } = createService();
    const issued = await createIssued(service);
    // 유효기간을 과거로 바꿔 만료로 만든다.
    await store.updateQuotation(issued.quotation.id, {
      validUntil: new Date(Date.now() - DAY_MS),
    });
    const expired = await service.listQuotations(OWNER, ORG, { status: "expired" });
    expect(expired.items).toHaveLength(1);
    expect(expired.items[0]?.effectiveStatus).toBe("expired");
    const issuedList = await service.listQuotations(OWNER, ORG, { status: "issued" });
    expect(issuedList.items).toHaveLength(0);
  });
});

describe("견적서 초안 수정", () => {
  it("초안은 품목을 통째로 바꾸고 총액을 다시 계산한다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    const updated = await service.updateQuotation(OWNER, ORG, created.quotation.id, createBody({
      items: [{
        kind: "team_subscription",
        description: "팀 15석 12개월",
        quantity: 12,
        unitPriceKrw: 79_000,
      }],
    }));
    expect(updated.quotation.totalAmountKrw).toBe(948_000);
    expect(updated.quotation.items).toHaveLength(1);
    expect(updated.quotation.items[0]?.description).toBe("팀 15석 12개월");
    expect(updated.quotation.status).toBe("draft");
  });

  it("발행된 견적서는 수정할 수 없다", async () => {
    const { service } = createService();
    const issued = await createIssued(service);
    await expect(service.updateQuotation(OWNER, ORG, issued.quotation.id, createBody()))
      .rejects.toMatchObject({ status: 400 });
  });
});

describe("견적서 발행·수락·취소", () => {
  it("초안 → 발행 → 수락 순서로 진행한다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    const issued = await service.issueQuotation(OWNER, ORG, created.quotation.id);
    expect(issued.quotation.status).toBe("issued");
    expect(issued.quotation.issuedBy).toBe(OWNER);
    expect(issued.quotation.issuedAt).not.toBeNull();
    const accepted = await service.acceptQuotation(OWNER, ORG, created.quotation.id);
    expect(accepted.quotation.status).toBe("accepted");
    expect(accepted.quotation.acceptedBy).toBe(OWNER);
    expect(accepted.quotation.acceptedAt).not.toBeNull();
  });

  it("초안을 수락하거나 발행된 것을 다시 발행할 수 없다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    await expect(service.acceptQuotation(OWNER, ORG, created.quotation.id))
      .rejects.toMatchObject({ status: 400 });
    await service.issueQuotation(OWNER, ORG, created.quotation.id);
    await expect(service.issueQuotation(OWNER, ORG, created.quotation.id))
      .rejects.toMatchObject({ status: 400 });
  });

  it("만료된 견적서는 수락할 수 없다", async () => {
    const { service, store } = createService();
    const issued = await createIssued(service);
    await store.updateQuotation(issued.quotation.id, {
      validUntil: new Date(Date.now() - DAY_MS),
    });
    await expect(service.acceptQuotation(OWNER, ORG, issued.quotation.id))
      .rejects.toMatchObject({ status: 400 });
  });

  it("유효기간이 지난 초안은 발행할 수 없다", async () => {
    const { service, store } = createService();
    const created = await createDraft(service);
    await store.updateQuotation(created.quotation.id, {
      validUntil: new Date(Date.now() - DAY_MS),
    });
    await expect(service.issueQuotation(OWNER, ORG, created.quotation.id))
      .rejects.toMatchObject({ status: 400 });
  });

  it("초안·발행됨은 사유를 남기고 취소할 수 있고 수락됨은 취소할 수 없다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    await expect(service.cancelQuotation(OWNER, ORG, created.quotation.id, {}))
      .rejects.toMatchObject({ status: 400 });
    const cancelled = await service.cancelQuotation(
      OWNER,
      ORG,
      created.quotation.id,
      { reason: "구매 계획이 바뀌었어요." },
    );
    expect(cancelled.quotation.status).toBe("cancelled");
    expect(cancelled.quotation.cancelReason).toBe("구매 계획이 바뀌었어요.");
    const accepted = await createAccepted(service);
    await expect(service.cancelQuotation(OWNER, ORG, accepted.quotation.id, { reason: "x" }))
      .rejects.toMatchObject({ status: 400 });
  });

  it("일반 구성원은 발행·수락·취소를 할 수 없다", async () => {
    const { service } = createService();
    const created = await createDraft(service);
    await expect(service.issueQuotation(MEMBER, ORG, created.quotation.id))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.acceptQuotation(MEMBER, ORG, created.quotation.id))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.cancelQuotation(MEMBER, ORG, created.quotation.id, { reason: "x" }))
      .rejects.toMatchObject({ status: 403 });
  });
});

describe("견적서 전환", () => {
  it("수락된 견적서를 결제 완료된 팀 요금제 청구로 전환한다", async () => {
    const { service, chargeSource } = createService();
    chargeSource.setCharges([{
      orderId: "TS-ORDER-1",
      orderName: "팀 5석 연간",
      amountKrw: 348_000,
      method: "card",
      approvedAt: new Date(),
      organizationId: ORG,
    }]);
    const accepted = await createAccepted(service);
    const converted = await service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "team_subscription_charge", targetId: "TS-ORDER-1" },
    );
    expect(converted.quotation.convertedToType).toBe("team_subscription_charge");
    expect(converted.quotation.convertedToId).toBe("TS-ORDER-1");
    expect(converted.quotation.convertedAt).not.toBeNull();
  });

  it("다른 조직의 청구는 전환할 수 없다", async () => {
    const { service, chargeSource } = createService();
    chargeSource.setCharges([{
      orderId: "TS-ORDER-9",
      orderName: "다른 조직 청구",
      amountKrw: 348_000,
      method: "card",
      approvedAt: new Date(),
      organizationId: OTHER_ORG,
    }]);
    const accepted = await createAccepted(service);
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "team_subscription_charge", targetId: "TS-ORDER-9" },
    )).rejects.toMatchObject({ status: 404 });
  });

  it("확인된 법인 결제로 전환한다", async () => {
    const { service, chargeSource } = createService();
    chargeSource.setPayments([{
      id: "pay-123",
      organizationId: ORG,
      status: "confirmed",
    }]);
    const accepted = await createAccepted(service);
    const converted = await service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "corporate_payment", targetId: "pay-123" },
    );
    expect(converted.quotation.convertedToType).toBe("corporate_payment");
    expect(converted.quotation.convertedToId).toBe("pay-123");
    expect(converted.quotation.convertedAt).not.toBeNull();
  });

  it("존재하지 않는 법인 결제로는 전환할 수 없다", async () => {
    const { service } = createService();
    const accepted = await createAccepted(service);
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "corporate_payment", targetId: "pay-missing" },
    )).rejects.toMatchObject({ status: 404 });
  });

  it("다른 조직의 법인 결제로는 전환할 수 없다", async () => {
    const { service, chargeSource } = createService();
    chargeSource.setPayments([{
      id: "pay-999",
      organizationId: OTHER_ORG,
      status: "confirmed",
    }]);
    const accepted = await createAccepted(service);
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "corporate_payment", targetId: "pay-999" },
    )).rejects.toMatchObject({ status: 404 });
  });

  it("확인되지 않은 법인 결제로는 전환할 수 없다", async () => {
    const { service, chargeSource } = createService();
    for (const status of ["pending", "failed", "cancelled"] as const) {
      chargeSource.setPayments([{
        id: `pay-${status}`,
        organizationId: ORG,
        status,
      }]);
      const accepted = await createAccepted(service);
      await expect(service.convertQuotation(
        OWNER,
        ORG,
        accepted.quotation.id,
        { targetType: "corporate_payment", targetId: `pay-${status}` },
      )).rejects.toMatchObject({
        status: 409,
        response: { code: "corporate_quotation_conversion_target_not_confirmed" },
      });
    }
  });

  it("수락 전에는 전환할 수 없고 전환은 1번만 할 수 있다", async () => {
    const { service, chargeSource } = createService();
    chargeSource.setCharges([{
      orderId: "TS-ORDER-1",
      orderName: "팀 5석 연간",
      amountKrw: 348_000,
      method: "card",
      approvedAt: new Date(),
      organizationId: ORG,
    }]);
    const issued = await createIssued(service);
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      issued.quotation.id,
      { targetType: "team_subscription_charge", targetId: "TS-ORDER-1" },
    )).rejects.toMatchObject({ status: 400 });
    const accepted = await service.acceptQuotation(OWNER, ORG, issued.quotation.id);
    await service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "team_subscription_charge", targetId: "TS-ORDER-1" },
    );
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "team_subscription_charge", targetId: "TS-ORDER-1" },
    )).rejects.toMatchObject({ status: 400 });
  });

  it("전환 대상 종류·식별자가 잘못되면 거절한다", async () => {
    const { service } = createService();
    const accepted = await createAccepted(service);
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "unknown", targetId: "x" },
    )).rejects.toMatchObject({ status: 400 });
    await expect(service.convertQuotation(
      OWNER,
      ORG,
      accepted.quotation.id,
      { targetType: "team_subscription_charge", targetId: "" },
    )).rejects.toMatchObject({ status: 400 });
  });
});

describe("관리자 견적서 관리", () => {
  it("관리자는 모든 조직의 견적서를 볼 수 있다", async () => {
    const { service } = createService();
    await createDraft(service);
    const list = await service.listAdminQuotations(ADMIN, {});
    expect(list.items).toHaveLength(1);
  });

  it("관리자가 아니면 관리자 목록을 볼 수 없다", async () => {
    const { service } = createService();
    await expect(service.listAdminQuotations(OWNER, {}))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.listAdminQuotations(undefined, {}))
      .rejects.toMatchObject({ status: 403 });
  });

  it("관리자는 발행된 견적서를 사유를 남기고 무효화할 수 있다", async () => {
    const { service } = createService();
    const issued = await createIssued(service);
    const cancelled = await service.cancelAdminQuotation(
      ADMIN,
      issued.quotation.id,
      { reason: "요금제가 바뀌어 견적을 무효화합니다." },
    );
    expect(cancelled.quotation.status).toBe("cancelled");
    expect(cancelled.quotation.cancelReason).toBe("요금제가 바뀌어 견적을 무효화합니다.");
  });

  it("관리자가 아니면 무효화할 수 없고 사유 없이 무효화할 수 없다", async () => {
    const { service } = createService();
    const issued = await createIssued(service);
    await expect(service.cancelAdminQuotation(OWNER, issued.quotation.id, { reason: "x" }))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.cancelAdminQuotation(ADMIN, issued.quotation.id, {}))
      .rejects.toMatchObject({ status: 400 });
  });
});
