import { useEffect, useState, type FormEvent } from "react";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import { formatI18nTemplate, getCurrentUiLocale, translateBilingualPair, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getApiErrorMessage } from "@/platform/api";
import {
  assignTeamSubscriptionTier,
  cancelTeamSubscription,
  getTeamSubscriptionStatus,
  listTeamSubscriptionCharges,
  listTeamSubscriptionTiers,
  recordTeamSubscriptionLedgerCharge,
  setTeamSubscriptionStatus,
  teamSubscriptionStatusMessage,
  teamSubscriptionTierSummary,
  type TeamSubscriptionCharge,
  type TeamSubscriptionStatus,
  type TeamSubscriptionStatusValue,
  type TeamSubscriptionTier,
  type TeamSubscriptionTierId,
} from "@/domains/monetization/public/team-subscription";
import { formatProductionSeoulDate } from "./production-format";
import { hubText } from "./production-hub-text";

const inputClass = "min-h-10 rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg";
const buttonClass = "min-h-10 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-on-accent disabled:opacity-50";
const outlineButtonClass = "min-h-10 rounded-lg border border-line bg-card px-3 py-2 text-sm text-fg disabled:opacity-50";

function formatKrw(amount: number): string {
  return `${amount.toLocaleString(getCurrentUiLocale())}${translateBilingualPair("TeamSubscriptionPanel", "원", " KRW")}`;
}

function formatLimit(value: number | null, unit: string): string {
  return value === null ? "별도 협의" : `${value}${unit}`;
}

export function TeamSubscriptionPanel({ organizationId, myRole }: { organizationId: string; myRole: OrganizationRole }) {
  const bt = useBilingual("TeamSubscriptionPanel");
  const canManage = myRole === "owner" || myRole === "admin";
  const [status, setStatus] = useState<TeamSubscriptionStatus | null>(null);
  const [charges, setCharges] = useState<readonly TeamSubscriptionCharge[]>([]);
  const [tiers, setTiers] = useState<readonly TeamSubscriptionTier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);

  const [selectedTier, setSelectedTier] = useState<TeamSubscriptionTierId | null>(null);
  const [studioSeatCount, setStudioSeatCount] = useState("");
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  const effectiveTier: TeamSubscriptionTierId = selectedTier ?? status?.tierId ?? "team5";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    Promise.all([
      getTeamSubscriptionStatus(organizationId),
      listTeamSubscriptionCharges(organizationId),
      listTeamSubscriptionTiers(),
    ]).then(([statusResult, chargeResult, tierResult]) => {
      if (!active) return;
      setStatus(statusResult);
      setCharges(chargeResult.charges);
      setTiers(tierResult.tiers);
    }).catch(async (caught: unknown) => {
      if (!active) return;
      setError(await getApiErrorMessage(caught, "팀 구독 정보를 불러오지 못했어요."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [organizationId, refresh]);

  async function runMutation(
    task: () => Promise<TeamSubscriptionStatus>,
    doneMessage: string,
  ): Promise<void> {
    setBusy(true);
    setNotice("");
    setError("");
    setConfirmingCancel(false);
    try {
      const next = await task();
      setStatus(next);
      setNotice(doneMessage);
      setRefresh((value) => value + 1);
    } catch (caught: unknown) {
      setError(await getApiErrorMessage(caught, "요청을 처리하지 못했어요."));
    } finally {
      setBusy(false);
    }
  }

  function submitTier(event: FormEvent): void {
    event.preventDefault();
    const seatCount = Number(studioSeatCount);
    const input: { tierId: TeamSubscriptionTierId; seatCount?: number } = { tierId: effectiveTier };
    if (effectiveTier === "studio" && Number.isInteger(seatCount) && seatCount >= 1 && seatCount <= 100) {
      input.seatCount = seatCount;
    }
    void runMutation(
      () => assignTeamSubscriptionTier(organizationId, input),
      bt("요금제를 바꿨어요.", "Subscription tier changed."),
    );
  }

  function recordCharge(): void {
    void runMutation(
      async () => {
        const { subscription } = await recordTeamSubscriptionLedgerCharge(organizationId);
        return subscription;
      },
      bt("월 이용료 장부 기록을 남겼어요.", "Monthly ledger charge recorded."),
    );
  }

  function changeStatus(next: "past_due" | "suspended" | "active"): void {
    void runMutation(
      () => setTeamSubscriptionStatus(organizationId, { status: next }),
      bt("정산 상태를 바꿨어요.", "Billing status changed."),
    );
  }

  function cancel(): void {
    if (!confirmingCancel) {
      setConfirmingCancel(true);
      return;
    }
    void runMutation(
      () => cancelTeamSubscription(organizationId),
      bt("팀 구독을 해지했어요. 이미 기록한 장부는 남아 있어요.", "Team subscription cancelled. Existing ledger records remain."),
    );
  }

  const statusLabels: Record<TeamSubscriptionStatusValue, string> = {
    none: bt("없음", "None"),
    active: bt("활성", "Active"),
    past_due: bt("연체", "Past due"),
    suspended: bt("중단", "Suspended"),
    cancelled: bt("해지", "Cancelled"),
  };

  const hasSubscription = status !== null && status.status !== "none" && status.status !== "cancelled";
  const paidMode = status?.billingMode === "paid";

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm leading-6 text-fg-2">
        {bt(
          "팀 구독은 장부 기록이에요. 실제 카드 결제나 PG 승인은 하지 않아요. 과금은 2027년 6월부터 시작하고, 금액은 부가세 별도예요. 유료 모드에서만 월 이용료 장부 기록을 남길 수 있어요.",
          "Team subscriptions are ledger records only — no real card charges or payment-provider approvals. Billing starts in June 2027 and prices exclude VAT. Monthly ledger charges can only be recorded in paid mode.",
        )}
      </p>

      {loading && <p className="text-sm text-fg-2">{bt("팀 구독 정보를 불러오는 중이에요.", "Loading team subscription…")}</p>}
      {error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger-soft/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-success/40 bg-success-soft/10 px-3 py-2 text-sm text-success">{notice}</p>}

      {status && (
        <section aria-label={bt("현재 구독", "Current subscription")}>
          <h3 className="mb-3 text-base font-bold">{bt("현재 구독", "Current subscription")}</h3>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("정산 상태", "Billing status")}</dt>
              <dd className="mt-1 text-lg font-bold">{statusLabels[status.status]}</dd>
              <dd className="mt-1 text-xs text-fg-3">{teamSubscriptionStatusMessage(status)}</dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("요금제", "Plan")}</dt>
              <dd className="mt-1 text-lg font-bold">{teamSubscriptionTierSummary(status)}</dd>
              <dd className="mt-1 text-xs text-fg-3">
                {bt("요금 모드", "Billing mode")}: {paidMode ? bt("유료", "Paid") : bt("무료", "Free")}
                {paidMode ? "" : bt(" — 무료 모드에서는 요금·한도를 적용하지 않아요.", " — prices and limits do not apply in free mode.")}
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("저장용량 한도", "Storage limit")}</dt>
              <dd className="mt-1 text-lg font-bold">{formatLimit(status.storageGb, "GB")}</dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("좌석", "Seats")}</dt>
              <dd className="mt-1 text-lg font-bold">
                {status.seatCount === null ? "-" : formatI18nTemplate(bt("구독 {v0}개", "{v0} subscribed"), { v0: status.seatCount })}
                {status.seatCap === null ? "" : ` / ${bt("상한", "cap")} ${status.seatCap}${bt("개", "")}`}
              </dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("다음 정산일", "Next billing date")}</dt>
              <dd className="mt-1 text-lg font-bold">{formatProductionSeoulDate(status.nextBillingAt)}</dd>
              <dd className="mt-1 text-xs text-fg-3">{bt("마지막 청구", "Last charge")}: {formatProductionSeoulDate(status.lastChargeAt)}</dd>
            </div>
            <div className="rounded-xl border border-line bg-raised p-4">
              <dt className="text-sm text-fg-2">{bt("연체", "Failed attempts")}</dt>
              <dd className="mt-1 text-lg font-bold">{status.failedAttempts}{bt("회", " attempts")}</dd>
              <dd className="mt-1 text-xs text-fg-3">{bt("다음 재시도", "Next retry")}: {formatProductionSeoulDate(status.nextRetryAt)}</dd>
              {status.cancelledAt && <dd className="mt-1 text-xs text-danger">{bt("해지일", "Cancelled")}: {formatProductionSeoulDate(status.cancelledAt)}</dd>}
            </div>
          </dl>
        </section>
      )}

      {canManage && (
        <section aria-label={bt("요금제 선택", "Choose a plan")}>
          <h3 className="mb-3 text-base font-bold">{bt("요금제 선택", "Choose a plan")}</h3>
          <form className="flex flex-col gap-3 rounded-xl border border-line bg-raised p-4" onSubmit={submitTier}>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold">{bt("사업계획서 요금제 (부가세 별도)", "Business-plan tiers (VAT excluded)")}</legend>
              {tiers.length === 0
                ? <p className="text-sm text-fg-2">{bt("요금제를 불러오는 중이에요.", "Loading tiers…")}</p>
                : tiers.map((tier) => (
                  <label key={tier.id} className="flex cursor-pointer flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
                    <input
                      type="radio"
                      name="team-subscription-tier"
                      value={tier.id}
                      checked={effectiveTier === tier.id}
                      onChange={() => setSelectedTier(tier.id)}
                      disabled={busy}
                    />
                    <span className="font-bold">{tier.name}</span>
                    <span>{formatKrw(tier.monthlyPriceKrw)}{bt("/월", "/month")}</span>
                    <span className="text-fg-2">{bt("저장용량", "Storage")} {formatLimit(tier.storageGb, "GB")}</span>
                    <span className="text-fg-2">{bt("좌석", "Seats")} {formatLimit(tier.seatCap, hubText("개"))}</span>
                    {status?.tierId === tier.id && <span className="rounded-full border px-2 py-0.5 text-xs font-bold">{bt("현재 요금제", "Current plan")}</span>}
                  </label>
                ))}
            </fieldset>
            {effectiveTier === "studio" && (
              <label className="flex flex-col gap-2 text-sm font-semibold">{bt("제작사 좌석 수 (1~100, 비우면 기존 값 유지)", "Studio seats (1–100; leave blank to keep the current value)")}
                <input
                  type="number"
                  min={1}
                  max={100}
                  className={inputClass}
                  value={studioSeatCount}
                  onChange={(event) => setStudioSeatCount(event.target.value)}
                  placeholder={status?.seatCount?.toString() ?? "1"}
                />
              </label>
            )}
            <p className="text-xs leading-5 text-fg-3">{bt("요금제를 바꾸면 구독이 활성 상태가 되고 다음 정산일이 1개월 뒤로 정해져요. 실제 결제는 하지 않아요.", "Changing the plan activates the subscription and sets the next billing date one month out. No real payment is charged.")}</p>
            <button type="submit" className={`${buttonClass} self-start`} disabled={busy}>{bt("요금제 적용", "Apply plan")}</button>
          </form>
        </section>
      )}

      {canManage && status && (
        <section aria-label={bt("장부 관리", "Ledger management")}>
          <h3 className="mb-3 text-base font-bold">{bt("장부 관리", "Ledger management")}</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              onClick={recordCharge}
              disabled={busy || !paidMode || !hasSubscription}
            >
              {bt("월 이용료 장부 기록", "Record monthly ledger charge")}
            </button>
            <button type="button" className={outlineButtonClass} onClick={() => changeStatus("active")} disabled={busy || !hasSubscription}>
              {bt("활성으로 바꾸기", "Mark active")}
            </button>
            <button type="button" className={outlineButtonClass} onClick={() => changeStatus("past_due")} disabled={busy || !hasSubscription}>
              {bt("연체로 기록", "Mark past due")}
            </button>
            <button type="button" className={outlineButtonClass} onClick={() => changeStatus("suspended")} disabled={busy || !hasSubscription}>
              {bt("중단으로 기록", "Mark suspended")}
            </button>
            <button type="button" className={outlineButtonClass} onClick={cancel} disabled={busy || status.status === "none" || status.status === "cancelled"}>
              {confirmingCancel ? bt("정말 해지할까요? 다시 누르면 해지돼요.", "Really cancel? Press again to confirm.") : bt("구독 해지", "Cancel subscription")}
            </button>
          </div>
          {!paidMode && (
            <p className="mt-2 text-xs leading-5 text-fg-3">{bt("무료 모드라 월 이용료 장부 기록을 만들 수 없어요. 유료 모드는 관리자가 AdminOps에서 켜요.", "Free mode cannot record monthly ledger charges. Paid mode is enabled by an admin in AdminOps.")}</p>
          )}
          {!hasSubscription && (
            <p className="mt-2 text-xs leading-5 text-fg-3">{bt("요금제를 먼저 선택해야 장부 기록과 상태 변경을 할 수 있어요.", "Choose a plan first to record charges or change status.")}</p>
          )}
        </section>
      )}

      <section aria-label={bt("청구 장부", "Charge ledger")}>
        <h3 className="mb-3 text-base font-bold">{bt("청구 장부", "Charge ledger")}</h3>
        {charges.length === 0
          ? <p className="text-sm text-fg-2">{bt("아직 월 이용료 장부 기록이 없어요.", "No monthly ledger charges yet.")}</p>
          : (
            <ul className="space-y-2">
              {charges.map((charge) => (
                <li key={charge.orderId} className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3 text-sm">
                  <span className="min-w-0 flex-1">{charge.orderName}</span>
                  <span className="font-bold">{formatKrw(charge.amount)}</span>
                  <span className="rounded-full border px-2 py-0.5 text-xs font-bold">{charge.status}</span>
                  <span className="text-xs text-fg-3">{charge.method}</span>
                  <span className="text-xs text-fg-3">{formatProductionSeoulDate(charge.approvedAt)}</span>
                  <span className="text-xs text-fg-3">{charge.orderId}</span>
                </li>
              ))}
            </ul>
          )}
      </section>
    </div>
  );
}
