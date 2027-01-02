import "./production-hub-i18n";
import { Boxes, BriefcaseBusiness, Coins, FileKey2, ShieldCheck } from "lucide-react";

import {
  preflightCreditManifest,
  type ContractMilestone,
  type CreditManifest,
  type DeliveryRevision,
  type ProcurementProposal,
  type ProductionAgreement,
  type ProductionInvoice,
  type ProductionProjectAggregate,
  type RightsInterest,
  type RightsInterestType,
  type ScopePackage,
} from "@toonstudio/contracts/production";

import { hubText } from "./production-hub-text";
import type { BilingualLabel, ProductionLocalize } from "./production-labels";
import { formatProductionDay } from "./production-format";
import { ProductionOutsourcingSettlementGuardSuite } from "./ProductionOutsourcingSettlementGuardSuite";
import { DESK_ART } from "./production-desk-art";
import { DeskRoad, RightsArt } from "./ProductionDeskArt";
import { ProductionDesk, type DeskPanel, type DeskTone } from "./ProductionDesk";
import { ProductionEmptyState, ProductionPill } from "./production-ui";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { LazyContractReviewChecklist } from "@/shared/components/contract-review/LazyContractReviewChecklist";
import { getCurrentUiLocale, formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const LazySharedResourcePriorityBoard = lazyRetry(
  () => import("./SharedResourcePriorityBoard").then((m) => ({ default: m.SharedResourcePriorityBoard })),
  "SharedResourcePriorityBoard",
);

function label<K extends string>(map: Readonly<Record<K, BilingualLabel>>, key: K, localize: ProductionLocalize): string {
  const entry = map[key];
  return entry ? localize(entry.ko, entry.en) : key;
}

const SCOPE_PACKAGE_STATUS: Readonly<Record<ScopePackage["status"], BilingualLabel>> = {
  draft: { ko: "초안", en: "Draft" },
  published: { ko: "공개됨", en: "Published" },
  superseded: { ko: "대체됨", en: "Superseded" },
  cancelled: { ko: "취소", en: "Cancelled" },
};

const PROPOSAL_STATUS: Readonly<Record<ProcurementProposal["status"], BilingualLabel>> = {
  draft: { ko: "작성 중", en: "Draft" },
  submitted: { ko: "접수됨", en: "Submitted" },
  clarification: { ko: "확인 질문", en: "Clarifying" },
  shortlisted: { ko: "후보", en: "Shortlisted" },
  selected: { ko: "선정", en: "Selected" },
  rejected: { ko: "미선정", en: "Not selected" },
  withdrawn: { ko: "철회", en: "Withdrawn" },
  expired: { ko: "만료", en: "Expired" },
};

const AGREEMENT_STATUS: Readonly<Record<ProductionAgreement["status"], BilingualLabel>> = {
  draft: { ko: "초안", en: "Draft" },
  "party-review": { ko: "당사자 검토", en: "Party review" },
  signed: { ko: "서명됨", en: "Signed" },
  active: { ko: "진행 중", en: "Active" },
  paused: { ko: "일시 중지", en: "Paused" },
  completed: { ko: "완료", en: "Completed" },
  terminated: { ko: "해지", en: "Terminated" },
  superseded: { ko: "대체됨", en: "Superseded" },
};

const MILESTONE_STATUS: Readonly<Record<ContractMilestone["status"], BilingualLabel>> = {
  "pending-input": { ko: "입력 대기", en: "Waiting for input" },
  ready: { ko: "시작 가능", en: "Ready" },
  "in-progress": { ko: "작업 중", en: "In progress" },
  submitted: { ko: "납품됨", en: "Submitted" },
  "changes-requested": { ko: "수정 요청", en: "Changes requested" },
  accepted: { ko: "검수 통과", en: "Accepted" },
  invoiced: { ko: "청구됨", en: "Invoiced" },
  paid: { ko: "지급 기록", en: "Paid" },
  cancelled: { ko: "취소", en: "Cancelled" },
};

const DELIVERY_STATUS: Readonly<Record<DeliveryRevision["status"], BilingualLabel>> = {
  draft: { ko: "초안", en: "Draft" },
  submitted: { ko: "제출됨", en: "Submitted" },
  "changes-requested": { ko: "수정 요청", en: "Changes requested" },
  accepted: { ko: "수락", en: "Accepted" },
  superseded: { ko: "대체됨", en: "Superseded" },
};

const INVOICE_STATUS: Readonly<Record<ProductionInvoice["status"], BilingualLabel>> = {
  draft: { ko: "초안", en: "Draft" },
  issued: { ko: "발행됨", en: "Issued" },
  verified: { ko: "확인됨", en: "Verified" },
  disputed: { ko: "이의 제기", en: "Disputed" },
  void: { ko: "무효", en: "Void" },
  settled: { ko: "정산 완료", en: "Settled" },
};

const CREDIT_STATUS: Readonly<Record<CreditManifest["status"], BilingualLabel>> = {
  draft: { ko: "초안", en: "Draft" },
  review: { ko: "검토 중", en: "In review" },
  approved: { ko: "승인됨", en: "Approved" },
  superseded: { ko: "대체됨", en: "Superseded" },
};

const RIGHTS_STATUS: Readonly<Record<RightsInterest["status"], BilingualLabel>> = {
  asserted: { ko: "주장됨", en: "Asserted" },
  "under-review": { ko: "검토 중", en: "Under review" },
  verified: { ko: "확인됨", en: "Verified" },
  disputed: { ko: "분쟁", en: "Disputed" },
  expired: { ko: "만료", en: "Expired" },
};

const RIGHTS_TYPE: Readonly<Record<RightsInterestType, BilingualLabel>> = {
  "authorship-claim": { ko: "저작자 표시", en: "Authorship" },
  "copyright-share": { ko: "저작권 지분", en: "Copyright share" },
  "publication-license": { ko: "연재 이용 허락", en: "Publication license" },
  "adaptation-license": { ko: "2차 저작 허락", en: "Adaptation license" },
  "secondary-use-consent": { ko: "부가 사용 동의", en: "Secondary use" },
  "portfolio-license": { ko: "포트폴리오 사용", en: "Portfolio use" },
  "ai-processing-consent": { ko: "AI 처리 동의", en: "AI processing consent" },
  "ai-training-consent": { ko: "AI 학습 동의", en: "AI training consent" },
};

export function ProductionProcurementSurface({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const bt = useBilingual("ProductionProcurementSurface");
  const t = useT();
  const pendingPayments = aggregate.paymentRecords.filter((entry) => entry.status === "recorded-pending-verification");
  const activeAgreements = aggregate.agreements.filter((entry) => entry.status === "active" || entry.status === "signed");
  const published = aggregate.scopePackages.filter((entry) => entry.status === "published").length;
  const selected = aggregate.proposals.filter((entry) => entry.status === "selected").length;
  const accepted = aggregate.deliveryRevisions.filter((entry) => entry.status === "accepted").length;
  const contractIds = new Set(activeAgreements.map((entry) => entry.id));
  const milestones = aggregate.contractMilestones.filter((entry) => contractIds.has(entry.agreementId));
  const closedMilestones = milestones.filter((entry) => entry.status === "paid" || entry.status === "accepted" || entry.status === "invoiced").length;
  const step = (total: number, done: number): DeskTone => (total === 0 ? "none" : done > 0 ? "good" : "wait");
  const payTone: DeskTone = pendingPayments.length ? "wait" : aggregate.paymentRecords.length ? "good" : "none";

  const panels: readonly DeskPanel[] = [
    {
      id: "scope", label: bt("맡길 일", "Scope"), picture: DESK_ART.panels, value: String(aggregate.scopePackages.length), tone: step(aggregate.scopePackages.length, published), wide: true,
      content: () => aggregate.scopePackages.length ? aggregate.scopePackages.map((scopePackage) => (
          <section key={`${scopePackage.id}:${scopePackage.revision}`} className="space-y-4 pb-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-fg">{formatI18nTemplate(bt("외주 범위 · {v0}번째 버전", "Outsourcing scope · version {v0}"), { v0: scopePackage.revision })}</h3>
              <ProductionPill tone={scopePackage.status === "published" ? "success" : "neutral"}>{label(SCOPE_PACKAGE_STATUS, scopePackage.status, bt)}</ProductionPill>
            </div>
            <div className="grid gap-4 lg:grid-cols-[0.85fr_0.85fr_1.3fr]">
              <div><p className="text-xs font-bold text-fg">{hubText("산출물")}</p><ul className="mt-2 space-y-1.5 text-xs leading-5 text-fg-2">{scopePackage.deliverableSpecifications.map((entry) => <li key={entry}>• {entry}</li>)}</ul></div>
              <div><p className="text-xs font-bold text-fg">{hubText("완료 기준")}</p><ul className="mt-2 space-y-1.5 text-xs leading-5 text-fg-2">{scopePackage.acceptanceCriteria.map((entry) => <li key={entry}>• {entry}</li>)}</ul></div>
              <div className="rounded-xl border border-line bg-panel p-3"><p className="text-xs font-bold text-fg">{hubText("일정·조건")}</p><dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-fg-2"><div><dt className="text-fg-3">{hubText("시작")}</dt><dd className="mt-1 font-semibold text-fg">{formatProductionDay(scopePackage.schedule.startsAt, bt("미정", "TBD"))}</dd></div><div><dt className="text-fg-3">{hubText("납기")}</dt><dd className="mt-1 font-semibold text-fg">{formatProductionDay(scopePackage.schedule.deliveryDueAt, bt("미정", "TBD"))}</dd></div><div><dt className="text-fg-3">{hubText("검수 SLA")}</dt><dd className="mt-1 font-semibold text-fg">{scopePackage.schedule.reviewResponseHours}h</dd></div><div><dt className="text-fg-3">{hubText("수정")}</dt><dd className="mt-1 font-semibold text-fg">{scopePackage.includedRevisionRounds}{hubText("회")}</dd></div></dl></div>
            </div>
            <p className="text-xs text-fg-3">{formatI18nTemplate(bt("내용이 바뀌면 새 버전으로 다시 공개해요 · 확인값 {v0}…", "Changes are published as a new version · checksum {v0}…"), { v0: String(scopePackage.digest.slice(0, 18)) })}</p>
          </section>
      )) : <ProductionEmptyState title={bt("맡길 일이 아직 없어요", "No scope yet")} description={bt("외주 범위를 공개하면 여기에 모여요.", "Published scopes collect here.")} />,
    },
    {
      id: "proposals", label: bt("받은 제안", "Proposals"), picture: DESK_ART.send, value: String(aggregate.proposals.length), tone: step(aggregate.proposals.length, selected),
      content: () => aggregate.scopePackages.length ? aggregate.scopePackages.map((scopePackage) => {
        const proposals = aggregate.proposals.filter((entry) => entry.scopePackageId === scopePackage.id && entry.scopePackageRevision === scopePackage.revision);
        return (
          <div key={`${scopePackage.id}:${scopePackage.revision}`} className="grid gap-3 pb-4">
            {proposals.map((proposal) => (
              <article key={proposal.id} className="rounded-xl border border-line bg-panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs text-fg-3">{aggregate.parties.find((party) => party.id === proposal.proposerPartyId)?.publicDisplayName ?? proposal.proposerPartyId}</p><h3 className="mt-1 font-bold text-fg">{proposal.totalAmountMinor.toLocaleString(getCurrentUiLocale())} {proposal.currency}</h3></div><ProductionPill tone={proposal.status === "selected" ? "success" : proposal.status === "rejected" ? "danger" : "warning"}>{label(PROPOSAL_STATUS, proposal.status, bt)}</ProductionPill></div>
                <p className="mt-3 text-xs leading-5 text-fg-2">{proposal.understanding}</p>
                <div className="mt-3 space-y-1.5">{proposal.milestoneDrafts.map((milestone) => <div key={milestone.title} className="flex justify-between rounded-lg bg-raised px-3 py-2 text-xs"><span className="text-fg-2">{milestone.title}</span><span className="font-semibold text-fg">{milestone.amountMinor.toLocaleString(getCurrentUiLocale())}{hubText("원")}</span></div>)}</div>
              </article>
            ))}
            {proposals.length === 0 ? <ProductionEmptyState title={t("productionHub.status.commercialEmptyProposals", "제안서가 없어요")} description={hubText("범위 revision에 고정된 제안서를 접수해 가격, 일정, 수정 조건을 비교하세요.")} /> : null}
          </div>
        );
      }) : <ProductionEmptyState title={t("productionHub.status.commercialEmptyProposals", "제안서가 없어요")} description={hubText("범위 revision에 고정된 제안서를 접수해 가격, 일정, 수정 조건을 비교하세요.")} />,
    },
    {
      id: "contracts", label: bt("계약", "Contracts"), title: hubText("계약·마일스톤"), picture: DESK_ART.contract, value: milestones.length ? `${closedMilestones}/${milestones.length}` : "0", tone: step(aggregate.agreements.length, activeAgreements.length),
      content: () => (
        <>
          <div className="space-y-3">
            {activeAgreements.map((agreement) => {
              const milestones = aggregate.contractMilestones.filter((entry) => entry.agreementId === agreement.id).sort((a, b) => a.sequence - b.sequence);
              return (
                <article key={agreement.id} className="rounded-xl border border-line bg-panel p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs text-fg-3">{formatI18nTemplate(bt("계약 {v0}번째 버전", "Contract version {v0}"), { v0: agreement.revision })}</p><h3 className="mt-1 font-bold text-fg">{agreement.totalAmountMinor.toLocaleString(getCurrentUiLocale())} {agreement.currency}</h3></div><ProductionPill tone="success">{label(AGREEMENT_STATUS, agreement.status, bt)}</ProductionPill></div>
                  <div className="mt-4 space-y-2">{milestones.map((milestone) => <div key={milestone.id} className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-raised p-3"><div className="flex size-8 items-center justify-center rounded-full bg-panel font-bold text-accent">{milestone.sequence}</div><div><p className="text-xs font-semibold text-fg">{milestone.title}</p><p className="mt-1 text-xs text-fg-3">{formatProductionDay(milestone.dueAt, bt("미정", "TBD"))} · {milestone.amountMinor.toLocaleString(getCurrentUiLocale())}{hubText("원")}</p></div><ProductionPill tone={milestone.status === "paid" || milestone.status === "accepted" ? "success" : milestone.status === "changes-requested" ? "danger" : "warning"}>{label(MILESTONE_STATUS, milestone.status, bt)}</ProductionPill></div>)}</div>
                </article>
              );
            })}
          </div>
          {activeAgreements.length === 0 ? <ProductionEmptyState title={bt("진행 중인 계약이 없어요", "No active contracts")} description={hubText("선택한 제안과 외주 범위 버전을 계약 내용으로 확정해요.")} /> : null}
        </>
      ),
    },
    {
      id: "delivery", label: bt("납품", "Deliveries"), picture: DESK_ART.publish, value: String(aggregate.deliveryRevisions.length), tone: step(aggregate.deliveryRevisions.length, accepted),
      content: () => (
        <div className="space-y-2">
            {aggregate.deliveryRevisions.map((delivery) => <div key={delivery.id} className="rounded-xl border border-line bg-panel p-3"><div className="flex items-center justify-between gap-2"><p className="text-xs font-bold text-fg">{formatI18nTemplate(bt("납품 {v0}차", "Delivery {v0}"), { v0: delivery.revision })}</p><ProductionPill tone={delivery.status === "accepted" ? "success" : "warning"}>{label(DELIVERY_STATUS, delivery.status, bt)}</ProductionPill></div><p className="mt-2 text-xs text-fg-3">{formatI18nTemplate(bt("제출물 {v0} · 라이선스 증빙 {v1} · AI 사용 기록 {v2}", "Submissions {v0} · license evidence {v1} · AI receipts {v2}"), { v0: delivery.submissionIds.length, v1: delivery.licenseEvidenceRefs.length, v2: delivery.aiUseReceiptRefs.length })}</p></div>)}
            {aggregate.deliveryRevisions.length === 0 ? <p className="text-sm text-fg-2">{bt("받은 납품이 없어요.", "No deliveries yet.")}</p> : null}
        </div>
      ),
    },
    {
      id: "payments", label: bt("청구·지급", "Invoices & payments"), title: hubText("납품, 청구, 지급 증빙"), picture: DESK_ART.coins, value: String(aggregate.paymentRecords.length), tone: payTone,
      content: () => (
        <div className="space-y-2">
          <p className="text-sm text-fg-2">{hubText("외부 결제의 참조와 증빙이 확인되기 전에는 지급 완료로 표시하지 않아요.")}</p>
            {aggregate.invoices.map((invoice) => {
              const payment = aggregate.paymentRecords.find((entry) => entry.invoiceId === invoice.id);
              return <div key={invoice.id} className="rounded-xl border border-line bg-panel p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-bold text-fg">{hubText("청구 ")}{invoice.amountMinor.toLocaleString(getCurrentUiLocale())} {invoice.currency}</p><p className="mt-1 text-xs text-fg-3">{invoice.externalInvoiceRef ?? hubText("외부 청구 참조 없음")}</p></div><ProductionPill tone={invoice.status === "settled" ? "success" : "warning"}>{label(INVOICE_STATUS, invoice.status, bt)}</ProductionPill></div>{payment ? <div className={cn("mt-3 rounded-lg border p-2.5 text-xs", payment.status === "verified-paid" ? "border-good/30 bg-good/10" : "border-warn/30 bg-warn/10")}><p className="font-semibold text-fg">{payment.status === "verified-paid" ? hubText("지급 검증 완료") : hubText("지급 기록 · 검증 대기")}</p><p className="mt-1 text-fg-2">{payment.externalPaymentRef ?? hubText("외부 결제 참조와 증빙이 아직 없어요.")}</p></div> : null}</div>;
            })}
        </div>
      ),
    },
    ...(aggregate.projectId === "sample-project"
      ? [{ id: "guard", label: bt("정산 점검 (샘플)", "Settlement check (sample)"), icon: ShieldCheck, wide: true, content: () => <ProductionOutsourcingSettlementGuardSuite /> }]
      : []),
    { id: "shared", label: bt("공유 자원 나누기", "Shared resources"), title: bt("공유 자원 부하 · 우선순위 배분 게시판", "Shared resource load · Priority allocation board"), icon: Boxes, wide: true, content: () => <LazySharedResourcePriorityBoard /> },
  ];

  const stops = panels.slice(0, 5).map((panel) => ({
    id: panel.id, label: panel.label, picture: panel.picture ?? DESK_ART.panels, tone: panel.tone ?? "none", mark: panel.id === "contracts" ? undefined : panel.value === "0" ? undefined : panel.tone === "good" ? undefined : panel.value,
  }));
  const firstOpen = panels.slice(0, 5).find((panel) => panel.tone === "wait");
  return (
    <ProductionDesk
      label={bt("외주", "Outsourcing")}
      art={panels.slice(0, 5).every((panel) => panel.value === "0")
        ? <ScenePanel scene="handshake" ratio="photo" decorative className="w-full max-w-lg" />
        : <DeskRoad label={bt("맡길 일에서 지급까지", "From scope to payment")} stops={stops} />}
      action={pendingPayments.length
        ? { label: formatI18nTemplate(bt("지급 증빙 {v0}건 확인", "Check {v0} payment(s)"), { v0: pendingPayments.length }), icon: Coins, panel: "payments" }
        : firstOpen
          ? { label: formatI18nTemplate(bt("{v0} 확인", "Check {v0}"), { v0: firstOpen.label }), icon: BriefcaseBusiness, panel: firstOpen.id }
          : { label: bt("맡길 일 보기", "See the scope"), icon: BriefcaseBusiness, panel: "scope" }}
      panels={panels}
    />
  );
}

const RIGHTS_TONE: Readonly<Record<RightsInterest["status"], DeskTone>> = {
  asserted: "wait", "under-review": "wait", verified: "good", disputed: "bad", expired: "bad",
};
const RIGHTS_ART: Readonly<Partial<Record<RightsInterestType, string>>> = {
  "authorship-claim": DESK_ART.stamp, "copyright-share": DESK_ART.contract, "publication-license": DESK_ART.publish,
  "adaptation-license": DESK_ART.translate, "secondary-use-consent": DESK_ART.suitcase, "portfolio-license": DESK_ART.mirror,
  "ai-processing-consent": DESK_ART.layers, "ai-training-consent": DESK_ART.glasses,
};
const RIGHTS_SHORT: Readonly<Partial<Record<RightsInterestType, BilingualLabel>>> = {
  "authorship-claim": { ko: "저작자", en: "Author" }, "copyright-share": { ko: "저작권", en: "Copyright" },
  "publication-license": { ko: "연재", en: "Publish" }, "adaptation-license": { ko: "2차 저작", en: "Adapt" },
  "secondary-use-consent": { ko: "부가 사용", en: "Reuse" }, "portfolio-license": { ko: "포트폴리오", en: "Portfolio" },
  "ai-processing-consent": { ko: "AI 처리", en: "AI use" }, "ai-training-consent": { ko: "AI 학습", en: "AI training" },
};
/** 도식에 세우는 칸 수. 나머지는 권리 줄을 눌러 본다. */
const ART_COLUMNS = 3;
const ART_ROWS = 4;

export function ProductionRightsSurface({ aggregate }: { readonly aggregate: ProductionProjectAggregate }) {
  const bt = useBilingual("ProductionRightsSurface");
  const t = useT();
  const manifest = aggregate.creditManifests[0] ?? null;
  const preflight = preflightCreditManifest({
    manifest,
    contentRevisionRefs: manifest?.contentRevisionRefs ?? [],
    contributions: aggregate.contributions,
    rightsInterests: aggregate.rightsInterests,
    requiredApproverAssignmentIds: ["assignment-story", "assignment-art"],
  });
  const plan = aggregate.compensationPlans[0];
  const partyName = (partyId: string) => aggregate.parties.find((party) => party.id === partyId)?.publicDisplayName ?? partyId;
  const verifiedCount = aggregate.rightsInterests.filter((entry) => entry.status === "verified").length;
  const openInterests = aggregate.rightsInterests.filter((entry) => entry.status !== "verified");
  const disputed = openInterests.some((entry) => RIGHTS_TONE[entry.status] === "bad");
  const types = [...new Set(aggregate.rightsInterests.map((entry) => entry.type))].slice(0, ART_COLUMNS);
  const people = [...new Set(aggregate.rightsInterests.map((entry) => entry.partyId))].slice(0, ART_ROWS);
  const cellTone = (partyId: string, type: RightsInterestType): DeskTone => {
    const tones = aggregate.rightsInterests.filter((entry) => entry.partyId === partyId && entry.type === type).map((entry) => RIGHTS_TONE[entry.status]);
    return tones.find((tone) => tone === "bad") ?? tones.find((tone) => tone === "wait") ?? tones[0] ?? "none";
  };
  const toneLabel = (tone: DeskTone) => tone === "good" ? bt("확인됨", "Verified") : tone === "wait" ? bt("확인 필요", "To check") : tone === "bad" ? bt("문제 있음", "Problem") : bt("해당 없음", "None");

  const panels: readonly DeskPanel[] = [
    {
      id: "ledger", label: bt("권리·동의", "Rights & consent"), title: hubText("권리·동의 원장"), picture: DESK_ART.stamp, value: `${verifiedCount}/${aggregate.rightsInterests.length}`,
      tone: disputed ? "bad" : openInterests.length ? "wait" : aggregate.rightsInterests.length ? "good" : "none",
      content: () => (
        <>
          <div className="space-y-2">
            {aggregate.rightsInterests.map((interest) => (
              <div key={interest.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel p-3 text-xs">
                <ProductionPill tone={interest.status === "verified" ? "success" : interest.status === "disputed" ? "danger" : "warning"}>{label(RIGHTS_STATUS, interest.status, bt)}</ProductionPill>
                <span className="font-semibold text-fg">{label(RIGHTS_TYPE, interest.type, bt)}</span>
                <span className="text-fg-2">{aggregate.parties.find((party) => party.id === interest.partyId)?.publicDisplayName ?? interest.partyId}</span>
                <span className="ml-auto text-fg-3">{hubText("증빙 ")}{interest.evidenceRefs.length}</span>
              </div>
            ))}
          </div>
        </>
      ),
    },
    {
      id: "credits", label: bt("공개 크레딧", "Public credits"), picture: DESK_ART.mirror, value: manifest ? String(manifest.entries.length) : "—", tone: preflight.passed ? "good" : "wait",
      content: () => (
        <>
          {manifest ? <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-panel p-3"><div><p className="text-xs text-fg-3">{hubText("상태")}</p><p className="mt-1 font-bold text-fg">{label(CREDIT_STATUS, manifest.status, bt)} · v{manifest.revision}</p></div><ProductionPill tone={preflight.passed ? "success" : "warning"}>{preflight.passed ? hubText("공개 준비 완료") : formatI18nTemplate(hubText("막힌 항목 {v0}"), { v0: String(preflight.blockers.length) })}</ProductionPill></div>
            {[...manifest.entries].sort((a, b) => a.order - b.order).map((entry) => <div key={entry.id} className="flex items-center gap-3 rounded-xl border border-line bg-panel p-3"><div className="flex size-9 items-center justify-center rounded-full bg-raised font-bold text-accent">{entry.order}</div><div><p className="text-sm font-semibold text-fg">{entry.publicName}</p><p className="text-xs text-fg-2">{entry.roleLabel} · {entry.media.join(", ")}</p></div></div>)}
            {preflight.blockers.map((entry) => <p key={entry} className="rounded-xl border border-bad/30 bg-bad/10 p-3 text-xs text-fg">{entry}</p>)}
            {preflight.warnings.map((entry) => <p key={entry} className="rounded-xl border border-warn/30 bg-warn/10 p-3 text-xs text-fg">{entry}</p>)}
          </div> : <ProductionEmptyState title={t("productionHub.status.commercialEmptyCredits", "공개 크레딧 목록이 없어요")} description={hubText("기여 기록과 계약 버전을 근거로 작성하세요.")} />}
        </>
      ),
    },
    {
      id: "shares", label: bt("수익 배분", "Revenue split"), title: hubText("보상·수익 배분"), picture: DESK_ART.coins, value: plan ? String(plan.revenueShareRules.length) : "—", tone: plan ? "none" : "wait",
      content: () => (
        <div className="space-y-3">
          <p className="text-sm text-fg-2">{hubText("기여 기록만으로 배분율이 바뀌지 않으며, 계약 버전에서만 확정돼요.")}</p>
          {plan ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {plan.revenueShareRules.map((rule) => (
              <div key={rule.id} className="rounded-xl border border-line bg-panel p-3">
                <div className="flex items-center justify-between gap-2"><p className="text-sm font-bold text-fg">{rule.revenueSource}</p><ProductionPill>{rule.basis}</ProductionPill></div>
                <div className="mt-3 space-y-2">
                  {Object.entries(rule.partySharesBasisPoints).map(([partyId, value]) => <div key={partyId} className="flex justify-between text-xs"><span className="text-fg-2">{aggregate.parties.find((party) => party.id === partyId)?.publicDisplayName ?? partyId}</span><span className="font-semibold text-fg">{(value / 100).toFixed(1)}%</span></div>)}
                </div>
                {rule.deductions.length ? <p className="mt-3 text-xs leading-5 text-fg-3">{hubText("공제: ")}{rule.deductions.join(", ")}</p> : null}
              </div>
            ))}
          </div> : <ProductionEmptyState title={t("productionHub.status.commercialEmptyCompensation", "활성 보상 계획이 없어요")} description={hubText("고정 대가와 수익원별 배분 기준을 계약 버전에 연결하세요.")} />}
        </div>
      ),
    },
    {
      id: "contract-review", label: bt("계약서 점검", "Contract check"), title: bt("계약서 검토 체크리스트", "Contract review checklist"), picture: DESK_ART.contract, anchor: "production-contract-review", wide: true,
      content: () => <LazyContractReviewChecklist headingLevel={3} />,
    },
  ];

  return (
    <ProductionDesk
      label={bt("권리", "Rights")}
      art={people.length ? (
        <RightsArt
          columns={types.map((type) => ({ id: type, label: RIGHTS_SHORT[type] ? bt(RIGHTS_SHORT[type].ko, RIGHTS_SHORT[type].en) : label(RIGHTS_TYPE, type, bt), picture: RIGHTS_ART[type] ?? DESK_ART.stamp }))}
          rows={people.map((partyId) => ({ id: partyId, name: partyName(partyId), cells: types.map((type) => cellTone(partyId, type)) }))}
          toneLabel={toneLabel}
        />
      ) : <ScenePanel scene="vaultdoor" ratio="photo" decorative className="w-full max-w-lg" />}
      action={openInterests.length
        ? { label: formatI18nTemplate(bt("확인할 권리 {v0}개 보기", "Review {v0} open right(s)"), { v0: openInterests.length }), icon: FileKey2, panel: "ledger" }
        : preflight.passed
          ? { label: bt("계약서 점검하기", "Check a contract"), icon: FileKey2, panel: "contract-review" }
          : { label: bt("크레딧 막힌 곳 보기", "See credit blockers"), icon: FileKey2, panel: "credits" }}
      panels={panels}
    />
  );
}
