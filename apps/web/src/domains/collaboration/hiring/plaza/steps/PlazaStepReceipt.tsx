/**
 * 진행 5 · 확인 영수증: 컷 수·컷당 금액·권리 확인·3컷 시안 결과를 묶어 파일 지문(SHA-256)을 이 기기에서 계산한다.
 * 돈을 맡거나 옮기지 않는다 — 두 사람이 직접 정산할 때 같은 내용을 봤다는 확인용이다. 보너스·크레딧은 없다.
 */

import { Copy, FileCheck2 } from "lucide-react";
import { useState } from "react";

import { evaluateThreeCutTrialReadiness, generateMilestoneVerificationReceipt } from "../../plaza-global-sourcing-bridge";
import type { MilestoneVerificationReceipt } from "../../plaza-global-sourcing-bridge";
import { usePlazaCopy } from "../plaza-copy";
import { plazaPrimaryProps } from "../plaza-primary-action";

import { STEP_BUTTON, STEP_FIELD, STEP_LABEL, STEP_NOTE, STEP_QUIET_BUTTON, copyText } from "./plaza-step-ui";
import type { PlazaStepProps } from "./plaza-step-ui";

/** 지문을 계산한 내용 그대로(다시 계산하면 같은 지문이 나온다). */
function receiptJson(receipt: MilestoneVerificationReceipt): string {
  return JSON.stringify(
    {
      schema: receipt.schema,
      feePct: receipt.feePct,
      settlementMode: receipt.settlementMode,
      partyId: receipt.partyId,
      avatarId: receipt.avatarId,
      roleCode: receipt.roleCode,
      cutCount: receipt.cutCount,
      unitRateKrw: receipt.unitRateKrw,
      recommendedDirectBonusPct: receipt.recommendedDirectBonusPct,
      rightsBomVerified: receipt.rightsBomVerified,
      trialPassed: receipt.trialPassed,
      approvedAtIso: receipt.approvedAtIso,
      sha256: receipt.sha256Proof,
    },
    null,
    2,
  );
}

export function PlazaStepReceipt({ post, slot, assignee, primaryId, progress }: PlazaStepProps) {
  const { isKo, pc, krw } = usePlazaCopy();
  const L = (ko: string, en: string) => (isKo ? ko : en);
  const [cuts, setCuts] = useState(progress.record.brief?.cutCount ?? 0);
  const [rate, setRate] = useState(slot.budgetPerCutKrw);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<MilestoneVerificationReceipt | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const personId = assignee?.id ?? slot.filledIds[0] ?? null;
  const personName = assignee?.name ?? null;
  const trialPassed = evaluateThreeCutTrialReadiness(progress.record.trialChecked).ready;
  const ready = personId !== null && cuts > 0 && rate > 0;

  const make = async () => {
    if (!ready || busy || personId === null) return;
    setBusy(true);
    setNotice(null);
    try {
      const created = await generateMilestoneVerificationReceipt({
        partyId: post.postId,
        avatarId: personId,
        avatarNickname: personName ?? personId,
        roleCode: slot.roleCode,
        cutCount: cuts,
        unitRateKrw: rate,
        recommendedDirectBonusPct: 0,
        rightsBomVerified: rights,
        trialPassed,
      });
      setReceipt(created);
      progress.complete(5, { receiptSha: created.sha256Proof });
    } catch {
      setNotice(L("지문을 계산하지 못했어요. 이 브라우저가 SHA-256을 지원하는지 확인해 주세요.", "Couldn't compute the fingerprint. Check that this browser supports SHA-256."));
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!receipt) return;
    const ok = await copyText(receiptJson(receipt));
    setNotice(ok ? L("영수증을 복사했어요", "Receipt copied") : L("복사하지 못했어요. 글을 길게 눌러 직접 복사해 주세요.", "Couldn't copy. Select the text and copy it yourself."));
  };

  const id = `plaza-receipt-${post.postId}-${slot.slotId}`;
  const primary = plazaPrimaryProps(primaryId, "step-5");

  return (
    <div className="flex flex-col gap-3" data-testid="plaza-step-receipt">
      <p className={STEP_NOTE}>{pc("money")}</p>
      {personId === null ? <p className={STEP_NOTE}>{L("자리에 사람이 들어온 뒤에 만들 수 있어요.", "You can make this once someone is in the spot.")}</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={STEP_LABEL} htmlFor={`${id}-cuts`}>
          {L("확인한 컷 수", "Panels checked")}
          <input id={`${id}-cuts`} type="number" min={1} inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={cuts > 0 ? cuts : ""} onChange={(e) => setCuts(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </label>
        <label className={STEP_LABEL} htmlFor={`${id}-rate`}>
          {L("컷당 금액(원)", "Pay per panel (₩)")}
          <input id={`${id}-rate`} type="number" min={0} step={1000} inputMode="numeric" className={`${STEP_FIELD} tabular-nums`} value={rate} onChange={(e) => setRate(Math.max(0, Math.round(Number(e.target.value) || 0)))} />
        </label>
        <label htmlFor={`${id}-rights`} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-line bg-canvas px-3 text-sm text-fg transition-colors duration-150 focus-within:border-accent motion-reduce:transition-none sm:col-span-2 [word-break:keep-all]">
          <input id={`${id}-rights`} type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="size-5 shrink-0 accent-[var(--color-fg)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]" />
          {L("브러시·폰트·3D 소재가 상업용으로 쓸 수 있는 것인지 확인했어요", "I checked that brushes, fonts and 3D assets are cleared for commercial use")}
        </label>
      </div>
      <p className={STEP_NOTE}>{pc("step.receiptNote")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-testid="plaza-generate-sha256-receipt-btn" disabled={!ready || busy} className={`${STEP_BUTTON} ${primary.className}`} data-plaza-primary={primary["data-plaza-primary"]} onClick={() => void make()}>
          <FileCheck2 className="size-4" strokeWidth={1.5} aria-hidden="true" />
          {pc("step.receiptMake")}
        </button>
        {receipt ? (
          <button type="button" className={STEP_QUIET_BUTTON} onClick={() => void copy()}>
            <Copy className="size-4" strokeWidth={1.5} aria-hidden="true" />
            {L("영수증 복사", "Copy receipt")}
          </button>
        ) : null}
      </div>
      {receipt ? (
        <dl data-testid="plaza-sha256-receipt-output" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg border border-line bg-canvas p-3 text-xs tabular-nums">
          <dt className="text-fg-3">{L("받는 사람", "Worker")}</dt>
          <dd className="text-fg" data-user-content>{personName ?? pc("talk.noName")}</dd>
          <dt className="text-fg-3">{L("금액", "Amount")}</dt>
          <dd className="text-fg">
            {isKo
              ? `${receipt.cutCount}컷 × ${krw(receipt.unitRateKrw)}원 = ${krw(receipt.baseDirectAmountKrw)}원`
              : `${receipt.cutCount} panels × ₩${krw(receipt.unitRateKrw)} = ₩${krw(receipt.baseDirectAmountKrw)}`}
          </dd>
          <dt className="text-fg-3">{L("소재 권리", "Asset rights")}</dt>
          <dd className="text-fg">{receipt.rightsBomVerified ? L("확인함", "Checked") : L("확인 안 함", "Not checked")}</dd>
          <dt className="text-fg-3">{pc("step.3")}</dt>
          <dd className="text-fg">{receipt.trialPassed ? pc("step.trialPass") : pc("step.trialHold")}</dd>
          <dt className="text-fg-3">{L("파일 지문", "Fingerprint")}</dt>
          <dd className="break-all font-mono text-fg" data-plaza-receipt-sha>
            {receipt.sha256Proof}
          </dd>
        </dl>
      ) : null}
      {notice ? (
        <p role="status" className="text-xs text-fg-2">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
