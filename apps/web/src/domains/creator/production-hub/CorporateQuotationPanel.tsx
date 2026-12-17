import { FileSpreadsheet, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { QuotationLifecycleStepper } from "./ProductionVisualCharts";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getApiErrorMessage } from "@/platform/api";
import {
  acceptCorporateQuotation,
  cancelCorporateQuotation,
  convertCorporateQuotation,
  corporateQuotationStatusTone,
  createCorporateQuotation,
  fetchCorporateQuotations,
  formatCorporateQuotationKrw,
  issueCorporateQuotation,
  updateCorporateQuotation,
  type CorporateQuotation,
  type CorporateQuotationConversionTargetType,
  type CorporateQuotationEffectiveStatus,
  type CorporateQuotationItemKind,
} from "@/platform/corporate-quotation-client";
import { formatProductionSeoulDate, productionSeoulDateIso } from "./production-format";
import { hubText } from "./production-hub-text";

const inputClass = "min-h-10 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-accent disabled:opacity-50";
const outlineButtonClass = "min-h-10 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";

function defaultValidUntil(): string {
  return productionSeoulDateIso(Date.now() + 30 * 24 * 60 * 60 * 1_000);
}

interface ItemDraft {
  kind: CorporateQuotationItemKind;
  description: string;
  quantity: string;
  unitPriceKrw: string;
}

function emptyItem(): ItemDraft {
  return { kind: "team_subscription", description: "", quantity: "1", unitPriceKrw: "" };
}

function itemTotal(item: ItemDraft): number {
  const quantity = Number(item.quantity);
  const unitPrice = Number(item.unitPriceKrw);
  if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(unitPrice)) return 0;
  return quantity * unitPrice;
}

export function CorporateQuotationPanel({ organizationId, myRole }: { organizationId: string; myRole: OrganizationRole }) {
  const bt = useBilingual("CorporateQuotationPanel");
  const canManage = myRole === "owner" || myRole === "admin";
  const [statusFilter, setStatusFilter] = useState<"" | CorporateQuotationEffectiveStatus>("");
  const [quotations, setQuotations] = useState<readonly CorporateQuotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);

  const [editing, setEditing] = useState<CorporateQuotation | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [businessNumber, setBusinessNumber] = useState("");
  const [representativeName, setRepresentativeName] = useState("");
  const [address, setAddress] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [businessCategory, setBusinessCategory] = useState("");
  const [memo, setMemo] = useState("");
  const [validUntil, setValidUntil] = useState(defaultValidUntil());
  const [items, setItems] = useState<ItemDraft[]>([emptyItem()]);

  const [actionQuotationId, setActionQuotationId] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [convertTargetType, setConvertTargetType] = useState<CorporateQuotationConversionTargetType>("team_subscription_charge");
  const [convertTargetId, setConvertTargetId] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetchCorporateQuotations(
      organizationId,
      statusFilter ? { status: statusFilter } : undefined,
    ).then((result) => {
      if (!active) return;
      setQuotations(result.items);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "견적서를 불러오지 못했어요."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [organizationId, statusFilter, refresh]);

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

  function resetForm(): void {
    setEditing(null);
    setCompanyName("");
    setBusinessNumber("");
    setRepresentativeName("");
    setAddress("");
    setBusinessType("");
    setBusinessCategory("");
    setMemo("");
    setValidUntil(defaultValidUntil());
    setItems([emptyItem()]);
  }

  function startEdit(quotation: CorporateQuotation): void {
    setEditing(quotation);
    setCompanyName(quotation.companyName);
    setBusinessNumber("");
    setRepresentativeName(quotation.representativeName);
    setAddress(quotation.address);
    setBusinessType(quotation.businessType);
    setBusinessCategory(quotation.businessCategory);
    setMemo(quotation.memo);
    setValidUntil(productionSeoulDateIso(Date.parse(quotation.validUntil)));
    setItems(quotation.items.map((item) => ({
      kind: item.kind,
      description: item.description,
      quantity: String(item.quantity),
      unitPriceKrw: String(item.unitPriceKrw),
    })));
  }

  function submitQuotation(event: FormEvent): void {
    event.preventDefault();
    const invalidItem = items.some((item) => {
      const quantity = Number(item.quantity);
      const unitPrice = Number(item.unitPriceKrw);
      return !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10_000
        || !Number.isSafeInteger(unitPrice) || unitPrice < 1
        || !Number.isSafeInteger(quantity * unitPrice);
    });
    if (invalidItem) {
      setError(bt("수량은 1~10,000개, 단가는 1원 이상의 정수여야 해요.", "Quantity must be 1-10,000 and unit price a positive whole number of won."));
      return;
    }
    const input = {
      companyName: companyName.trim(),
      businessNumber: businessNumber.trim(),
      representativeName: representativeName.trim(),
      address: address.trim(),
      businessType: businessType.trim(),
      businessCategory: businessCategory.trim(),
      memo: memo.trim(),
      validUntil: new Date(`${validUntil}T00:00:00+09:00`).toISOString(),
      items: items.map((item) => ({
        kind: item.kind,
        description: item.description.trim(),
        quantity: Number(item.quantity),
        unitPriceKrw: Number(item.unitPriceKrw),
      })),
    };
    if (editing) {
      void runMutation(async () => {
        await updateCorporateQuotation(organizationId, editing.id, input);
        resetForm();
      }, bt("견적서 초안을 수정했어요.", "Quotation draft updated."));
      return;
    }
    void runMutation(async () => {
      await createCorporateQuotation(organizationId, input);
      resetForm();
    }, bt("견적서 초안을 만들었어요. 발행하면 법인 고객이 수락할 수 있어요.", "Quotation draft created. Issue it so the customer can accept it."));
  }

  const draftTotal = items.reduce((sum, item) => sum + itemTotal(item), 0);

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-6 text-fg-2">
        {bt(
          "법인 견적서는 장부 기록이에요. 팀 요금제·스튜디오 서비스·일괄 이용권을 구매하기 전에 품목·금액·유효기간을 적어 초안을 만들고, 발행하면 법인 고객이 유효기간 안에 수락해요. 수락된 견적서는 팀 요금제 청구나 법인 결제로 전환할 수 있어요. 실제 결제는 하지 않아요.",
          "Corporate quotations are ledger records only. Before buying a team plan, studio service, or bulk license, draft the items, amounts, and validity period; once issued, the customer accepts within the validity period. An accepted quotation can convert into a team subscription charge or a corporate payment. No real payment is made.",
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-semibold">
          {bt("상태", "Status")}
          <select className={inputClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "" | CorporateQuotationEffectiveStatus)}>
            <option value="">{bt("전체", "All")}</option>
            <option value="draft">{bt("초안", "Draft")}</option>
            <option value="issued">{bt("발행됨", "Issued")}</option>
            <option value="accepted">{bt("수락됨", "Accepted")}</option>
            <option value="expired">{bt("만료됨", "Expired")}</option>
            <option value="cancelled">{bt("취소됨", "Cancelled")}</option>
          </select>
        </label>
      </div>

      <QuotationLifecycleStepper
        draftCount={quotations.filter((q) => q.effectiveStatus === "draft").length}
        issuedCount={quotations.filter((q) => q.effectiveStatus === "issued").length}
        acceptedCount={quotations.filter((q) => q.effectiveStatus === "accepted" && !q.convertedToId).length}
        convertedCount={quotations.filter((q) => Boolean(q.convertedToId)).length}
      />

      {loading && <p className="text-sm text-fg-2">{bt("견적서를 불러오는 중이에요.", "Loading quotations…")}</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-success/40 bg-success-soft/10 px-3 py-2 text-sm text-success">{notice}</p>}

      {canManage && (
        <form className="flex flex-col gap-3 rounded-xl border border-line bg-raised p-4" onSubmit={submitQuotation}>
          <h3 className="inline-flex items-center gap-1.5 text-base font-bold"><FileSpreadsheet className="size-4 text-accent" aria-hidden="true" />{editing ? bt("견적서 초안 수정", "Edit quotation draft") : bt("견적서 초안 만들기", "Create quotation draft")}</h3>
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
            <label className="flex flex-col gap-2 text-sm font-semibold">{bt("유효기간", "Valid until")}
              <input type="date" className={inputClass} value={validUntil} onChange={(event) => setValidUntil(event.target.value)} required />
            </label>
            <label className="flex flex-col gap-2 text-sm font-semibold">{bt("메모", "Memo")}
              <input className={inputClass} value={memo} onChange={(event) => setMemo(event.target.value)} />
            </label>
          </div>
          <p className="text-xs leading-5 text-fg-3">{editing ? bt("사업자등록번호를 다시 입력해야 수정할 수 있어요. (응답에서는 마스킹돼 보여요.)", "Enter the business registration number again to save changes. (It is masked in responses.)") : bt("사업자등록번호는 체크섬으로 검증하고 저장 뒤에는 마스킹돼 보여요.", "The business registration number is checksum-validated and masked after saving.")}</p>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold">{bt("품목", "Items")}</legend>
            <ul className="space-y-2">
              {items.map((item, index) => (
                <li key={index} className="grid gap-2 rounded-lg border border-line p-3 sm:grid-cols-[1fr_2fr_1fr_1fr_auto]">
                  <label className="flex flex-col gap-1 text-xs font-semibold">{bt("종류", "Kind")}
                    <select className={inputClass} value={item.kind} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, kind: event.target.value as CorporateQuotationItemKind } : row))}>
                      <option value="team_subscription">{bt("팀 요금제", "Team subscription")}</option>
                      <option value="studio_service">{bt("스튜디오 서비스", "Studio service")}</option>
                      <option value="institution_license">{bt("일괄 이용권", "Bulk license")}</option>
                      <option value="other">{bt("기타", "Other")}</option>
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">{bt("품목 설명", "Description")}
                    <input className={inputClass} value={item.description} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, description: event.target.value } : row))} placeholder={hubText("팀 5석 12개월")} required />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">{bt("수량", "Quantity")}
                    <input type="number" min={1} max={10000} step={1} inputMode="numeric" className={inputClass} value={item.quantity} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, quantity: event.target.value } : row))} required />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold">{bt("단가 (원)", "Unit price (KRW)")}
                    <input type="number" min={1} step={1} inputMode="numeric" className={inputClass} value={item.unitPriceKrw} onChange={(event) => setItems((rows) => rows.map((row, i) => i === index ? { ...row, unitPriceKrw: event.target.value } : row))} required />
                  </label>
                  <button type="button" className={`${outlineButtonClass} self-end`} onClick={() => setItems((rows) => rows.filter((_, i) => i !== index))} disabled={items.length <= 1}>{bt("삭제", "Remove")}</button>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="button" className={`${outlineButtonClass} inline-flex items-center gap-1`} onClick={() => setItems((rows) => [...rows, emptyItem()])} disabled={items.length >= 50}><Plus className="size-3.5" aria-hidden="true" />{bt("품목 추가", "Add item")}</button>
              <span className="text-sm font-bold">{bt("합계 미리보기", "Total preview")}: {formatCorporateQuotationKrw(draftTotal)}</span>
            </div>
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={buttonClass} disabled={busy}>{editing ? bt("초안 저장", "Save draft") : bt("견적서 초안 만들기", "Create quotation draft")}</button>
            {editing && <button type="button" className={outlineButtonClass} onClick={resetForm}>{bt("수정 취소", "Cancel editing")}</button>}
          </div>
        </form>
      )}

      {quotations.length === 0
        ? <p className="text-sm text-fg-2">{bt("아직 견적서가 없어요.", "No quotations yet.")}</p>
        : (
          <ul className="space-y-3">
            {quotations.map((quotation) => (
              <li key={quotation.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-bold">{quotation.documentNumber}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${corporateQuotationStatusTone(quotation.effectiveStatus)}`}>{quotation.statusLabel}</span>
                  <span className="min-w-0 flex-1">{quotation.companyName} · {quotation.businessNumberMasked}</span>
                  <span className="font-bold">{formatCorporateQuotationKrw(quotation.totalAmountKrw)}</span>
                  <span className="text-xs text-fg-3">{bt("공급가액", "Supply")}: {formatCorporateQuotationKrw(quotation.supplyAmountKrw)} · {bt("부가세", "VAT")}: {formatCorporateQuotationKrw(quotation.vatAmountKrw)}</span>
                  <span className="text-xs text-fg-3">{bt("유효기간", "Valid until")}: {formatProductionSeoulDate(quotation.validUntil)}</span>
                </div>
                <ul className="mt-3 space-y-1 text-sm">
                  {quotation.items.map((item) => (
                    <li key={item.id} className="flex flex-wrap gap-3">
                      <span className="text-fg-3">{item.kindLabel}</span>
                      <span className="min-w-0 flex-1">{item.description}</span>
                      <span>{item.quantity}{bt("개", "")} × {formatCorporateQuotationKrw(item.unitPriceKrw)}</span>
                      <span className="font-bold">{formatCorporateQuotationKrw(item.amountKrw)}</span>
                    </li>
                  ))}
                </ul>
                {quotation.convertedToId && (
                  <p className="mt-2 text-xs text-fg-3">{bt("전환됨", "Converted to")}: {quotation.convertedToTypeLabel} · {quotation.convertedToId}{quotation.convertedAt ? ` · ${formatProductionSeoulDate(quotation.convertedAt)}` : ""}</p>
                )}
                {quotation.status === "cancelled" && quotation.cancelReason && (
                  <p className="mt-2 text-xs text-danger">{bt("취소 사유", "Cancel reason")}: {quotation.cancelReason}</p>
                )}
                {canManage && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {quotation.status === "draft" && (
                      <>
                        <button type="button" className={outlineButtonClass} onClick={() => startEdit(quotation)} disabled={busy}>{bt("초안 수정", "Edit draft")}</button>
                        <button type="button" className={buttonClass} onClick={() => void runMutation(() => issueCorporateQuotation(organizationId, quotation.id), bt("견적서를 발행했어요.", "Quotation issued."))} disabled={busy}>{bt("발행", "Issue")}</button>
                      </>
                    )}
                    {quotation.status === "issued" && !quotation.isExpired && (
                      <button type="button" className={buttonClass} onClick={() => void runMutation(() => acceptCorporateQuotation(organizationId, quotation.id), bt("견적서를 수락했어요. 팀 요금제 청구나 법인 결제로 전환할 수 있어요.", "Quotation accepted. You can now convert it into a team subscription charge or a corporate payment."))} disabled={busy}>{bt("수락", "Accept")}</button>
                    )}
                    {quotation.status === "accepted" && !quotation.convertedToId && (
                      <button type="button" className={outlineButtonClass} onClick={() => setActionQuotationId(actionQuotationId === quotation.id ? "" : quotation.id)} disabled={busy}>{bt("전환", "Convert")}</button>
                    )}
                    {(quotation.status === "draft" || quotation.status === "issued") && (
                      <button type="button" className={outlineButtonClass} onClick={() => setActionQuotationId(actionQuotationId === quotation.id ? "" : quotation.id)} disabled={busy}>{bt("취소", "Cancel")}</button>
                    )}
                  </div>
                )}
                {canManage && actionQuotationId === quotation.id && quotation.status === "accepted" && !quotation.convertedToId && (
                  <form className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-line bg-raised p-3" onSubmit={(event) => {
                    event.preventDefault();
                    void runMutation(async () => {
                      await convertCorporateQuotation(organizationId, quotation.id, {
                        targetType: convertTargetType,
                        targetId: convertTargetId.trim(),
                      });
                      setConvertTargetId("");
                      setActionQuotationId("");
                    }, bt("견적서를 전환했어요.", "Quotation converted."));
                  }}>
                    <label className="flex flex-col gap-1 text-xs font-semibold">{bt("전환 대상", "Convert to")}
                      <select className={inputClass} value={convertTargetType} onChange={(event) => setConvertTargetType(event.target.value as CorporateQuotationConversionTargetType)}>
                        <option value="team_subscription_charge">{bt("팀 요금제 청구", "Team subscription charge")}</option>
                        <option value="corporate_payment">{bt("법인 결제", "Corporate payment")}</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-semibold">{bt("대상 번호 (청구 주문번호 또는 법인 결제 ID)", "Target ID (charge order ID or payment ID)")}
                      <input className={inputClass} value={convertTargetId} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(event) => setConvertTargetId(event.target.value)} placeholder={convertTargetType === "team_subscription_charge" ? "TS_TEAM_LEDGER_…" : hubText("결제 ID")} required />
                    </label>
                    <button type="submit" className={buttonClass} disabled={busy}>{bt("전환 기록", "Record conversion")}</button>
                  </form>
                )}
                {canManage && actionQuotationId === quotation.id && (quotation.status === "draft" || quotation.status === "issued") && (
                  <form className="mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-line bg-raised p-3" onSubmit={(event) => {
                    event.preventDefault();
                    void runMutation(async () => {
                      await cancelCorporateQuotation(organizationId, quotation.id, cancelReason.trim());
                      setCancelReason("");
                      setActionQuotationId("");
                    }, bt("견적서를 취소했어요.", "Quotation cancelled."));
                  }}>
                    <label className="flex flex-col gap-1 text-xs font-semibold">{bt("취소 사유", "Cancel reason")}
                      <input className={inputClass} value={cancelReason} onChange={(event) => setCancelReason(event.target.value)} required />
                    </label>
                    <button type="submit" className={buttonClass} disabled={busy}>{bt("취소 확정", "Confirm cancel")}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
