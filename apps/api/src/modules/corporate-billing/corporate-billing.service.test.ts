import { describe, expect, it } from "vitest";

import {
  corporateBillingPeriodFor,
  corporateBillingPeriodRange,
} from "./corporate-billing.policy";import { CorporateBillingService } from "./corporate-billing.service";
import {
  InMemoryCorporateBillingChargeSource,
  InMemoryCorporateBillingStore,
  type CorporateBillingAdminAccess,
  type CorporateBillingOrgAccess,
  type CorporateBillingOrgRole,
} from "./corporate-billing.store";

const ORG = "org-1";
const OTHER_ORG = "org-2";
const OWNER = "owner-1";
const ORG_ADMIN = "org-admin-1";
const MEMBER = "member-1";
const OUTSIDER = "outsider-1";
const SYSADMIN = "sysadmin-1";

const DAY_MS = 24 * 60 * 60 * 1_000;

/** 테스트용 사업자등록번호 (검증 예시 번호, 실제 사업자가 아니다). */
const BUSINESS_NUMBER = "123-45-67891";

const roles: Record<string, CorporateBillingOrgRole> = {
  [OWNER]: "owner",
  [ORG_ADMIN]: "admin",
  [MEMBER]: "member",
};

const orgAccess: CorporateBillingOrgAccess = {
  async getRole(userId: string, organizationId: string) {
    if (organizationId !== ORG) return null;
    return roles[userId] ?? null;
  },
};

const adminAccess: CorporateBillingAdminAccess = {
  async isAdmin(userId: string) {
    return userId === SYSADMIN;
  },
};

function createService() {
  const store = new InMemoryCorporateBillingStore();
  const chargeSource = new InMemoryCorporateBillingChargeSource();
  const service = new CorporateBillingService(
    store,
    chargeSource,
    orgAccess,
    adminAccess,
  );
  return { store, chargeSource, service };
}

function midMonthDate(period: string): Date {
  const { from, to } = corporateBillingPeriodRange(period);
  return new Date(Math.floor((from.getTime() + to.getTime()) / 2));
}

function businessInfo() {
  return {
    companyName: "테스트 스튜디오",
    businessNumber: BUSINESS_NUMBER,
    representativeName: "홍길동",
    address: "서울특별시 테스트구 테스트로 1",
    businessType: "서비스업",
    businessCategory: "웹툰 제작",
  };
}

function paymentInput(overrides: Record<string, unknown> = {}) {
  return {
    method: "bank_transfer",
    amountKrw: 29_000,
    period: corporateBillingPeriodFor(new Date()),
    reference: "홍길동",
    bankName: "테스트은행",
    accountHolder: "테스트 스튜디오",
    accountLast4: "1234",
    ...overrides,
  };
}

describe("법인 결제·세금계산서 장부 서비스", () => {
  it("결제 완료된 팀 요금제 청구를 근거로 세금계산서를 발행한다", async () => {
    const { chargeSource, service } = createService();
    chargeSource.addCharge({
      organizationId: ORG,
      orderId: "TS_TEAM_LEDGER_abc",
      orderName: "ToonStudio 팀 요금제 월 이용료(장부)",
      amountKrw: 11_000,
      method: "ledger",
      approvedAt: new Date(),
    });

    const { invoice } = await service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
    });

    expect(invoice.status).toBe("issued");
    expect(invoice.documentNumber).toMatch(/^TS-TAX-\d{6}-[0-9a-f]{8}$/u);
    expect(invoice.period).toBe(corporateBillingPeriodFor(new Date()));
    expect(invoice.supplyAmountKrw).toBe(10_000);
    expect(invoice.vatAmountKrw).toBe(1_000);
    expect(invoice.totalAmountKrw).toBe(11_000);
    expect(invoice.businessNumberMasked).toBe("123-45-*****");
    expect(invoice.issuedBy).toBe(OWNER);
  });

  it("같은 근거로는 세금계산서를 두 번 발행할 수 없다", async () => {
    const { chargeSource, service } = createService();
    chargeSource.addCharge({
      organizationId: ORG,
      orderId: "TS_TEAM_LEDGER_abc",
      orderName: "팀 요금제 월 이용료",
      amountKrw: 11_000,
      method: "ledger",
      approvedAt: new Date(),
    });
    await service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
    });

    await expect(service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
    })).rejects.toThrow("이미 세금계산서를 발행했어요");
  });

  it("사업자등록번호 검사 숫자가 틀리면 발행하지 않는다", async () => {
    const { chargeSource, service } = createService();
    chargeSource.addCharge({
      organizationId: ORG,
      orderId: "TS_TEAM_LEDGER_abc",
      orderName: "팀 요금제 월 이용료",
      amountKrw: 11_000,
      method: "ledger",
      approvedAt: new Date(),
    });

    await expect(service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
      businessNumber: "123-45-67892",
    })).rejects.toThrow("사업자등록번호를 확인해 주세요");
  });

  it("확인되지 않은 법인 결제는 세금계산서 근거가 되지 않는다", async () => {
    const { service } = createService();
    const { payment } = await service.createCorporatePayment(
      OWNER,
      ORG,
      paymentInput(),
    );

    await expect(service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "corporate_payment",
      sourceId: payment.id,
      ...businessInfo(),
    })).rejects.toThrow("확인된 법인 결제만 세금계산서를 발행할 수 있어요");
  });

  it("관리자가 확인한 법인 결제를 근거로 세금계산서를 발행한다", async () => {
    const { service } = createService();
    const { payment } = await service.createCorporatePayment(
      OWNER,
      ORG,
      paymentInput({ amountKrw: 110_000 }),
    );
    await service.confirmCorporatePayment(SYSADMIN, payment.id, { note: "입금 확인" });

    const { invoice } = await service.issueTaxInvoice(ORG_ADMIN, ORG, {
      sourceType: "corporate_payment",
      sourceId: payment.id,
      ...businessInfo(),
    });

    expect(invoice.totalAmountKrw).toBe(110_000);
    expect(invoice.supplyAmountKrw).toBe(100_000);
    expect(invoice.vatAmountKrw).toBe(10_000);
  });

  it("다른 조직의 청구는 세금계산서 근거가 되지 않는다", async () => {
    const { chargeSource, service } = createService();
    chargeSource.addCharge({
      organizationId: OTHER_ORG,
      orderId: "TS_TEAM_LEDGER_other",
      orderName: "팀 요금제 월 이용료",
      amountKrw: 11_000,
      method: "ledger",
      approvedAt: new Date(),
    });

    await expect(service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_other",
      ...businessInfo(),
    })).rejects.toThrow("청구를 찾을 수 없어요");
  });

  it("일반 구성원은 세금계산서를 발행할 수 없고 조회는 할 수 있다", async () => {
    const { chargeSource, service } = createService();
    chargeSource.addCharge({
      organizationId: ORG,
      orderId: "TS_TEAM_LEDGER_abc",
      orderName: "팀 요금제 월 이용료",
      amountKrw: 11_000,
      method: "ledger",
      approvedAt: new Date(),
    });

    await expect(service.issueTaxInvoice(MEMBER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
    })).rejects.toThrow("소유자나 관리자만");

    const { invoice } = await service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
    });
    const found = await service.getTaxInvoice(MEMBER, ORG, invoice.id);
    expect(found.invoice.id).toBe(invoice.id);
  });

  it("조직원이 아니면 조회도 할 수 없고 로그인 없이는 아무것도 할 수 없다", async () => {
    const { service } = createService();

    await expect(service.listTaxInvoices(OUTSIDER, ORG, {})).rejects.toThrow(
      "접근 가능한 조직이 없습니다",
    );
    await expect(service.listTaxInvoices(undefined, ORG, {})).rejects.toThrow(
      "로그인이 필요합니다",
    );
  });

  it("관리자는 사유를 남겨 세금계산서를 취소하고, 두 번 취소할 수 없다", async () => {
    const { chargeSource, service } = createService();
    chargeSource.addCharge({
      organizationId: ORG,
      orderId: "TS_TEAM_LEDGER_abc",
      orderName: "팀 요금제 월 이용료",
      amountKrw: 11_000,
      method: "ledger",
      approvedAt: new Date(),
    });
    const { invoice } = await service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "team_subscription_charge",
      sourceId: "TS_TEAM_LEDGER_abc",
      ...businessInfo(),
    });

    await expect(service.cancelTaxInvoice(SYSADMIN, invoice.id, {}))
      .rejects.toThrow("취소 사유를 입력해 주세요");
    await expect(service.cancelTaxInvoice(OWNER, invoice.id, { reason: "오발행" }))
      .rejects.toThrow("관리자 권한이 필요해요");

    const { invoice: cancelled } = await service.cancelTaxInvoice(
      SYSADMIN,
      invoice.id,
      { reason: "오발행" },
    );
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelReason).toBe("오발행");

    await expect(service.cancelTaxInvoice(SYSADMIN, invoice.id, { reason: "재취소" }))
      .rejects.toThrow("취소할 수 없어요");
  });

  it("계좌이체 기록에는 은행명·예금주·계좌 뒤 4자리가 필수다", async () => {
    const { service } = createService();

    await expect(service.createCorporatePayment(OWNER, ORG, paymentInput({
      bankName: "",
    }))).rejects.toThrow("은행명·예금주·계좌 뒤 4자리");
    await expect(service.createCorporatePayment(OWNER, ORG, paymentInput({
      accountLast4: "123",
    }))).rejects.toThrow("은행명·예금주·계좌 뒤 4자리");

    const { payment } = await service.createCorporatePayment(
      OWNER,
      ORG,
      paymentInput(),
    );
    expect(payment.status).toBe("pending");
    expect(payment.methodLabel).toBe("계좌이체");
    expect(payment.accountLast4).toBe("1234");
  });

  it("후불 기록에는 납부기한이 필수이고 기한이 지나면 연체로 본다", async () => {
    const { service } = createService();
    const now = new Date();

    await expect(service.createCorporatePayment(OWNER, ORG, paymentInput({
      method: "postpaid",
      dueAt: undefined,
    }))).rejects.toThrow("납부기한을 입력해 주세요");

    const { payment } = await service.createCorporatePayment(OWNER, ORG, paymentInput({
      method: "postpaid",
      dueAt: new Date(now.getTime() - DAY_MS).toISOString(),
    }));
    expect(payment.isOverdue).toBe(true);

    const { payment: upcoming } = await service.createCorporatePayment(OWNER, ORG, paymentInput({
      method: "postpaid",
      dueAt: new Date(now.getTime() + 30 * DAY_MS).toISOString(),
      amountKrw: 50_000,
    }));
    expect(upcoming.isOverdue).toBe(false);
  });

  it("다음 달 이후 귀속 결제와 0원 결제는 기록하지 않는다", async () => {
    const { service } = createService();
    const nextMonth = corporateBillingPeriodFor(
      new Date(Date.now() + 40 * DAY_MS),
    );

    await expect(service.createCorporatePayment(OWNER, ORG, paymentInput({
      period: nextMonth,
    }))).rejects.toThrow("다음 달 이후 귀속 결제는 기록할 수 없어요");
    await expect(service.createCorporatePayment(OWNER, ORG, paymentInput({
      amountKrw: 0,
    }))).rejects.toThrow("결제 금액을 확인해 주세요");
  });

  it("관리자는 법인 결제를 확인·실패·취소하고, 확인된 건은 다시 바꿀 수 없다", async () => {
    const { service } = createService();
    const { payment } = await service.createCorporatePayment(
      OWNER,
      ORG,
      paymentInput(),
    );

    await expect(service.confirmCorporatePayment(OWNER, payment.id, {}))
      .rejects.toThrow("관리자 권한이 필요해요");
    await expect(service.failCorporatePayment(SYSADMIN, payment.id, {}))
      .rejects.toThrow("실패 사유를 입력해 주세요");

    const { payment: failed } = await service.failCorporatePayment(
      SYSADMIN,
      payment.id,
      { reason: "입금자명 불일치" },
    );
    expect(failed.status).toBe("failed");
    await expect(service.confirmCorporatePayment(SYSADMIN, payment.id, {}))
      .rejects.toThrow("바꿀 수 없어요");

    const { payment: second } = await service.createCorporatePayment(
      OWNER,
      ORG,
      paymentInput({ amountKrw: 50_000 }),
    );
    const { payment: confirmed, paymentNote } = await service.confirmCorporatePayment(
      SYSADMIN,
      second.id,
      { note: "입금 확인" },
    );
    expect(confirmed.status).toBe("confirmed");
    expect(paymentNote).toContain("장부 확인 기록");
    const { payment: cancelled } = await service.cancelCorporatePayment(
      SYSADMIN,
      (await service.createCorporatePayment(OWNER, ORG, paymentInput({ amountKrw: 60_000 }))).payment.id,
      {},
    );
    expect(cancelled.status).toBe("cancelled");
  });

  it("월별 법인 정산 보고서는 팀 청구·법인 결제·세금계산서·후불 미결을 집계한다", async () => {
    const { chargeSource, service } = createService();
    const now = new Date();
    const lastMonth = corporateBillingPeriodFor(new Date(now.getTime() - 35 * DAY_MS));
    chargeSource.addCharge({
      organizationId: ORG,
      orderId: "TS_TEAM_LEDGER_last",
      orderName: "팀 요금제 월 이용료",
      amountKrw: 29_000,
      method: "ledger",
      approvedAt: midMonthDate(lastMonth),
    });
    const { payment: confirmedPayment } = await service.createCorporatePayment(
      OWNER,
      ORG,
      paymentInput({ amountKrw: 110_000, period: lastMonth }),
    );
    await service.confirmCorporatePayment(SYSADMIN, confirmedPayment.id, {});
    await service.createCorporatePayment(OWNER, ORG, paymentInput({
      method: "postpaid",
      amountKrw: 79_000,
      period: lastMonth,
      dueAt: new Date(now.getTime() - DAY_MS).toISOString(),
    }));
    await service.issueTaxInvoice(OWNER, ORG, {
      sourceType: "corporate_payment",
      sourceId: confirmedPayment.id,
      ...businessInfo(),
    });

    const report = await service.getReport(OWNER, ORG, lastMonth);

    expect(report.period).toBe(lastMonth);
    expect(report.teamCharges).toMatchObject({ count: 1, totalAmountKrw: 29_000 });
    expect(report.corporatePayments).toMatchObject({
      count: 2,
      confirmedAmountKrw: 110_000,
      pendingAmountKrw: 79_000,
    });
    expect(report.taxInvoices).toMatchObject({ count: 1, totalAmountKrw: 110_000 });
    expect(report.postpaidOutstanding).toMatchObject({
      count: 1,
      amountKrw: 79_000,
      overdueAmountKrw: 79_000,
    });
  });

  it("보고서 기간 형식이 틀리면 오류를 낸다", async () => {
    const { service } = createService();
    await expect(service.getReport(OWNER, ORG, "2026-13")).rejects.toThrow(
      "YYYY-MM 형식",
    );
  });
});
