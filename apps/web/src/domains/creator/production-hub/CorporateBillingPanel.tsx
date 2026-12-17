import { ChevronLeft, ChevronRight, CreditCard, FileText, Receipt } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { CorporateSpendBreakdownBar } from "./ProductionVisualCharts";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { hubText } from "./production-hub-text";
import { getApiErrorMessage } from "@/platform/api";
import {
  corporatePaymentStatusTone,
  corporateTaxInvoiceStatusTone,
  createCorporatePayment,
  fetchCorporateBillingReport,
  fetchCorporatePayments,
  fetchCorporateTaxInvoices,
  formatCorporateBillingKrw,
  issueCorporateTaxInvoice,
  type CorporateBillingReport,
  type CorporatePayment,
  type CorporatePaymentMethod,
  type CorporateTaxInvoice,
  type CorporateTaxInvoiceSourceType,
} from "@/platform/corporate-billing-client";
import { formatProductionSeoulDate } from "./production-format";

const inputClass = "min-h-10 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-accent disabled:opacity-50";
const outlineButtonClass = "min-h-10 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";

function currentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function shiftPeriod(period: string, delta: number): string {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7));
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function CorporateBillingPanel({ organizationId, myRole }: { organizationId: string; myRole: OrganizationRole }) {
  const bt = useBilingual("CorporateBillingPanel");
  const canManage = myRole === "owner" || myRole === "admin";
  const [period, setPeriod] = useState(currentPeriod());
  const [report, setReport] = useState<CorporateBillingReport | null>(null);
  const [invoices, setInvoices] = useState<readonly CorporateTaxInvoice[]>([]);
  const [payments, setPayments] = useState<readonly CorporatePayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);

  const [sourceType, setSourceType] = useState<CorporateTaxInvoiceSourceType>("team_subscription_charge");
  const [sourceId, setSourceId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [businessNumber, setBusinessNumber] = useState("");
  const [representativeName, setRepresentativeName] = useState("");
  const [address, setAddress] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [businessCategory, setBusinessCategory] = useState("");

  const [payMethod, setPayMethod] = useState<CorporatePaymentMethod>("bank_transfer");
  const [payAmount, setPayAmount] = useState("");
  const [payPeriod, setPayPeriod] = useState(currentPeriod());
  const [payReference, setPayReference] = useState("");
  const [payBankName, setPayBankName] = useState("");
  const [payAccountHolder, setPayAccountHolder] = useState("");
  const [payAccountLast4, setPayAccountLast4] = useState("");
  const [payDueAt, setPayDueAt] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([
      fetchCorporateBillingReport(organizationId, period),
      fetchCorporateTaxInvoices(organizationId),
      fetchCorporatePayments(organizationId, { period }),
    ]).then(([reportResult, invoiceResult, paymentResult]) => {
      if (!active) return;
      setReport(reportResult);
      setInvoices(invoiceResult.items);
      setPayments(paymentResult.items);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "법인 정산 정보를 불러오지 못했어요."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [organizationId, period, refresh]);

  async function runMutation(
    task: () => Promise<unknown>,
    doneMessage: string,
  ): Promise<void> {
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await task();
      setNotice(doneMessage);
      setRefresh((value) => value + 1);
    } catch (caught: unknown) {
      setError(await getApiErrorMessage(caught, "요청을 처리하지 못했어요."));
    } finally {
      setBusy(false);
    }
  }

  function submitInvoice(event: FormEvent): void {
    event.preventDefault();
    void runMutation(async () => {
      const { invoice } = await issueCorporateTaxInvoice(organizationId, {
        sourceType,
        sourceId: sourceId.trim(),
        companyName: companyName.trim(),
        businessNumber: businessNumber.trim(),
        representativeName: representativeName.trim(),
        address: address.trim(),
        businessType: businessType.trim(),
        businessCategory: businessCategory.trim(),
      });
      setSourceId("");
      setBusinessNumber("");
      return invoice;
    }, bt("세금계산서를 발행했어요.", "Tax invoice issued."));
  }

  function submitPayment(event: FormEvent): void {
    event.preventDefault();
    const amount = Number(payAmount);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setError(bt("결제 금액은 1원 이상의 정수여야 해요.", "Payment amount must be a positive whole number of won."));
      return;
    }
    void runMutation(async () => {
      const { payment } = await createCorporatePayment(organizationId, {
        method: payMethod,
        amountKrw: amount,
        period: payPeriod,
        reference: payReference.trim(),
        bankName: payBankName.trim(),
        accountHolder: payAccountHolder.trim(),
        accountLast4: payAccountLast4.trim(),
        dueAt: payMethod === "postpaid" && payDueAt ? payDueAt : undefined,
      });
      setPayAmount("");
      setPayReference("");
      setPayAccountLast4("");
      setPayDueAt("");
      return payment;
    }, bt("법인 결제 기록을 남겼어요. 관리자가 확인한 뒤 정산에 반영돼요.", "Corporate payment recorded. It will count once an admin confirms it."));
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-6 text-fg-2">
        {bt(
          "법인 결제와 세금계산서는 장부 기록이에요. 실제 송금·카드 승인·국세청 전송은 하지 않아요. 사업자 등록 뒤 실제 결제 연동이 붙으면 이 기록이 그 근거가 돼요.",
          "Corporate payments and tax invoices are ledger records only — no real transfers, card charges, or tax-office filings yet. Once business registration and a payment provider are connected, these records become the basis.",
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`${outlineButtonClass} inline-flex items-center`} aria-label={bt("이전 달", "Previous month")} onClick={() => setPeriod((value) => shiftPeriod(value, -1))} disabled={loading}><ChevronLeft className="size-4" aria-hidden="true" /></button>
        <label className="flex items-center gap-2 text-sm font-semibold">
          {bt("보고 월", "Report month")}
          <input type="month" className={inputClass} value={period} onChange={(event) => { if (event.target.value) setPeriod(event.target.value); }} />
        </label>
        <button type="button" className={`${outlineButtonClass} inline-flex items-center`} aria-label={bt("다음 달", "Next month")} onClick={() => setPeriod((value) => shiftPeriod(value, 1))} disabled={loading}><ChevronRight className="size-4" aria-hidden="true" /></button>
        <button type="button" className={outlineButtonClass} onClick={() => setPeriod(currentPeriod())}>{bt("이번 달", "This month")}</button>
      </div>

      {loading && <p className="text-sm text-fg-2">{bt("법인 정산 정보를 불러오는 중이에요.", "Loading corporate billing…")}</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-success/40 bg-success-soft/10 px-3 py-2 text-sm text-success">{notice}</p>}

      {report && (
        <section aria-label={bt("월별 법인 정산 보고서", "Monthly corporate settlement report")}>
          <h3 className="mb-3 inline-flex items-center gap-1.5 text-base font-bold"><Receipt className="size-4 text-accent" aria-hidden="true" />{formatI18nTemplate(bt("{v0} 법인 정산 보고서", "{v0} corporate settlement report"), { v0: String(report.period) })}</h3>
          <CorporateSpendBreakdownBar
            teamAmount={report.teamCharges.totalAmountKrw}
            confirmedAmount={report.corporatePayments.confirmedAmountKrw}
            pendingAmount={report.corporatePayments.pendingAmountKrw}
            overdueAmount={report.postpaidOutstanding.overdueAmountKrw}
          />
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("팀 요금제 청구", "Team subscription charges")}</dt>
              <dd className="mt-1 text-lg font-bold">{formatCorporateBillingKrw(report.teamCharges.totalAmountKrw)} · {report.teamCharges.count}{bt("건", " items")}</dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("법인 결제 (확인됨)", "Corporate payments (confirmed)")}</dt>
              <dd className="mt-1 text-lg font-bold">{formatCorporateBillingKrw(report.corporatePayments.confirmedAmountKrw)} · {report.corporatePayments.count}{bt("건", " items")}</dd>
              <dd className="mt-1 text-xs text-fg-3">{bt("확인 대기", "Pending")}: {formatCorporateBillingKrw(report.corporatePayments.pendingAmountKrw)}</dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("세금계산서 발행 합계", "Tax invoices issued")}</dt>
              <dd className="mt-1 text-lg font-bold">{formatCorporateBillingKrw(report.taxInvoices.totalAmountKrw)} · {report.taxInvoices.count}{bt("건", " items")}</dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("후불 미결", "Postpaid outstanding")}</dt>
              <dd className="mt-1 text-lg font-bold">{formatCorporateBillingKrw(report.postpaidOutstanding.amountKrw)} · {report.postpaidOutstanding.count}{bt("건", " items")}</dd>
              <dd className="mt-1 text-xs text-danger">{bt("연체", "Overdue")}: {formatCorporateBillingKrw(report.postpaidOutstanding.overdueAmountKrw)}</dd>
            </div>
          </dl>
          {report.teamCharges.items.length > 0 && (
            <ul className="mt-3 space-y-2">
              {report.teamCharges.items.map((charge) => (
                <li key={charge.orderId} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
                  <span className="min-w-0 flex-1">{charge.orderName}</span>
                  <span className="font-bold">{formatCorporateBillingKrw(charge.amountKrw)}</span>
                  <span className="text-xs text-fg-3">{formatProductionSeoulDate(charge.approvedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section aria-label={bt("세금계산서", "Tax invoices")}>
        <h3 className="mb-3 inline-flex items-center gap-1.5 text-base font-bold"><FileText className="size-4 text-cool" aria-hidden="true" />{bt("세금계산서", "Tax invoices")}</h3>
        {canManage && (
          <form className="mb-4 flex flex-col gap-3 rounded-xl border border-line bg-raised p-4" onSubmit={submitInvoice}>
            <label className="flex flex-col gap-2 text-sm font-semibold">{bt("근거", "Source")}
              <select className={inputClass} value={sourceType} onChange={(event) => setSourceType(event.target.value as CorporateTaxInvoiceSourceType)}>
                <option value="team_subscription_charge">{bt("팀 요금제 청구", "Team subscription charge")}</option>
                <option value="corporate_payment">{bt("법인 결제", "Corporate payment")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-2 text-sm font-semibold">{bt("근거 번호 (청구 주문번호 또는 법인 결제 ID)", "Source ID (charge order ID or payment ID)")}
              <input className={inputClass} value={sourceId} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => setSourceId(event.target.value)} placeholder={sourceType === "team_subscription_charge" ? "TS_TEAM_LEDGER_…" : hubText("결제 ID")} required />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("상호", "Company name")}
                <input className={inputClass} value={companyName} autoComplete="organization" onChange={(event) => setCompanyName(event.target.value)} required />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("사업자등록번호 (10자리)", "Business registration number (10 digits)")}
                <input className={inputClass} value={businessNumber} inputMode="numeric" autoComplete="off" pattern="[0-9-]{10,12}" onChange={(event) => setBusinessNumber(event.target.value)} placeholder="123-45-67891" required />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("대표자명", "Representative")}
                <input className={inputClass} value={representativeName} onChange={(event) => setRepresentativeName(event.target.value)} required />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("주소", "Address")}
                <input className={inputClass} value={address} autoComplete="street-address" onChange={(event) => setAddress(event.target.value)} required />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("업태", "Business type")}
                <input className={inputClass} value={businessType} onChange={(event) => setBusinessType(event.target.value)} />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("종목", "Business category")}
                <input className={inputClass} value={businessCategory} onChange={(event) => setBusinessCategory(event.target.value)} />
              </label>
            </div>
            <button type="submit" className={`${buttonClass} self-start`} disabled={busy}>{bt("세금계산서 발행", "Issue tax invoice")}</button>
          </form>
        )}
        {invoices.length === 0
          ? <p className="text-sm text-fg-2">{bt("아직 발행한 세금계산서가 없어요.", "No tax invoices issued yet.")}</p>
          : (
            <ul className="space-y-2">
              {invoices.map((invoice) => (
                <li key={invoice.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
                  <span className="font-bold">{invoice.documentNumber}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${corporateTaxInvoiceStatusTone(invoice.status)}`}>{invoice.statusLabel}</span>
                  <span className="min-w-0 flex-1">{invoice.companyName} · {invoice.businessNumberMasked}</span>
                  <span className="font-bold">{formatCorporateBillingKrw(invoice.totalAmountKrw)}</span>
                  <span className="text-xs text-fg-3">{bt("공급가액", "Supply")}: {formatCorporateBillingKrw(invoice.supplyAmountKrw)} · {bt("부가세", "VAT")}: {formatCorporateBillingKrw(invoice.vatAmountKrw)}</span>
                  <span className="text-xs text-fg-3">{formatProductionSeoulDate(invoice.issuedAt)}</span>
                  {invoice.status === "cancelled" && invoice.cancelReason && <span className="text-xs text-danger">{bt("취소 사유", "Cancel reason")}: {invoice.cancelReason}</span>}
                </li>
              ))}
            </ul>
          )}
      </section>

      <section aria-label={bt("법인 결제", "Corporate payments")}>
        <h3 className="mb-3 inline-flex items-center gap-1.5 text-base font-bold"><CreditCard className="size-4 text-good" aria-hidden="true" />{bt("법인 결제", "Corporate payments")}</h3>
        {canManage && (
          <form className="mb-4 flex flex-col gap-3 rounded-xl border border-line bg-raised p-4" onSubmit={submitPayment}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("결제 방식", "Payment method")}
                <select className={inputClass} value={payMethod} onChange={(event) => setPayMethod(event.target.value as CorporatePaymentMethod)}>
                  <option value="card">{bt("법인카드", "Corporate card")}</option>
                  <option value="bank_transfer">{bt("계좌이체", "Bank transfer")}</option>
                  <option value="postpaid">{bt("후불", "Postpaid")}</option>
                </select>
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("금액 (원)", "Amount (KRW)")}
                <input type="number" min={1} step={1} inputMode="numeric" className={inputClass} value={payAmount} onChange={(event) => setPayAmount(event.target.value)} required />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("귀속 월", "Billing month")}
                <input type="month" className={inputClass} value={payPeriod} onChange={(event) => setPayPeriod(event.target.value)} required />
              </label>
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("참조 (입금자명·승인번호 등)", "Reference (depositor name, approval no.)")}
                <input className={inputClass} value={payReference} onChange={(event) => setPayReference(event.target.value)} />
              </label>
              {payMethod === "bank_transfer" && (
                <>
                  <label className="flex flex-col gap-2 text-sm font-semibold">{bt("은행명", "Bank name")}
                    <input className={inputClass} value={payBankName} onChange={(event) => setPayBankName(event.target.value)} required />
                  </label>
                  <label className="flex flex-col gap-2 text-sm font-semibold">{bt("예금주", "Account holder")}
                    <input className={inputClass} value={payAccountHolder} onChange={(event) => setPayAccountHolder(event.target.value)} required />
                  </label>
                  <label className="flex flex-col gap-2 text-sm font-semibold">{bt("계좌 뒤 4자리", "Last 4 digits of account")}
                    <input className={inputClass} value={payAccountLast4} onChange={(event) => setPayAccountLast4(event.target.value)} inputMode="numeric" autoComplete="off" pattern="[0-9]{4}" maxLength={4} placeholder="1234" required />
                  </label>
                </>
              )}
              {payMethod === "postpaid" && (
                <label className="flex flex-col gap-2 text-sm font-semibold">{bt("납부기한", "Due date")}
                  <input type="date" className={inputClass} value={payDueAt} onChange={(event) => setPayDueAt(event.target.value)} required />
                </label>
              )}
            </div>
            <p className="text-xs leading-5 text-fg-3">{bt("계좌번호 전체와 카드번호는 저장하지 않아요. 계좌이체는 뒤 4자리만, 법인카드는 승인번호만 남겨요.", "Full account and card numbers are never stored — only the last 4 digits for bank transfers and the approval reference for cards.")}</p>
            <button type="submit" className={`${buttonClass} self-start`} disabled={busy}>{bt("법인 결제 기록", "Record corporate payment")}</button>
          </form>
        )}
        {payments.length === 0
          ? <p className="text-sm text-fg-2">{bt("이 달 법인 결제 기록이 없어요.", "No corporate payments for this month.")}</p>
          : (
            <ul className="space-y-2">
              {payments.map((payment) => (
                <li key={payment.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
                  <span className="font-bold">{payment.methodLabel}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${corporatePaymentStatusTone(payment.status)}`}>{payment.statusLabel}</span>
                  {payment.isOverdue && <span className="rounded-full border border-danger/35 bg-danger-soft/15 px-2 py-0.5 text-xs font-bold text-danger">{bt("연체", "Overdue")}</span>}
                  <span className="min-w-0 flex-1">{payment.reference || payment.period}</span>
                  <span className="font-bold">{formatCorporateBillingKrw(payment.amountKrw)}</span>
                  {payment.method === "bank_transfer" && payment.accountLast4 && <span className="text-xs text-fg-3">{payment.bankName} ····{payment.accountLast4}</span>}
                  {payment.dueAt && <span className="text-xs text-fg-3">{bt("납부기한", "Due")}: {formatProductionSeoulDate(payment.dueAt)}</span>}
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
